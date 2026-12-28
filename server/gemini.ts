/** All Gemini calls live here. Same behaviour as app/gemini.py. */
import { GoogleGenAI, Type, type Content, type GenerateContentConfig, type Schema } from "@google/genai";
import { TRAIN_START, checkPrompt, scorePrompt, trainPrompt, type TrainOptions } from "./prompts";
import { SCENARIOS, type Scenario } from "./scenarios";

export interface Turn { role: "user" | "model"; text: string }
export interface ImageInput { mimeType: string; dataBase64: string }
export interface Mark { quote: string; trick: string; box: number[] }
export interface Verdict {
  risk: "scam" | "suspicious" | "safe"; scam_type: string; summary: string;
  red_flags: string[]; next_steps: string[]; practice_scenario: string; links: string[]; marks: Mark[];
}
export interface Scorecard {
  score: number; outcome: "safe" | "tricked" | "unfinished"; summary: string;
  tricks: { trick: string; spotted: boolean; explanation: string }[]; tips: string[];
}

/** Gemini returned an empty, blocked or invalid response. */
export class GeminiResponseError extends Error {}

const CHECK_MAX_TOKENS = 2048;
const TRAIN_MAX_TOKENS = 1024;
const SCORE_MAX_TOKENS = 2048;
const FIRST_TIMEOUT_MS = 15_000; // while another model is still left to try
const LAST_TIMEOUT_MS = 40_000; // for the last model
const TOTAL_TIMEOUT_MS = 75_000; // for the whole request
const FAST_FAILURE_MS = 3_000; // only a quick failure is worth retrying on the same model
const THINKING_LEVELS = ["minimal", "low", "medium", "high"];

const text = (description?: string): Schema => ({ type: Type.STRING, description });
const list = (items: Schema, description?: string): Schema => ({ type: Type.ARRAY, items, description });

const VERDICT_SCHEMA: Schema = {
  type: Type.OBJECT,
  propertyOrdering: ["risk", "scam_type", "summary", "red_flags", "next_steps", "practice_scenario", "links", "marks"],
  properties: {
    risk: { type: Type.STRING, enum: ["scam", "suspicious", "safe"] },
    scam_type: text("Short label, e.g. 'Fake KYC update'"),
    summary: text("One or two sentences explaining the verdict"),
    red_flags: list(text()),
    next_steps: list(text()),
    practice_scenario: text("Closest training scenario id, or 'none'"),
    links: list(text(), "Every web address visible in the message, exactly as written"),
    marks: list({
      type: Type.OBJECT,
      properties: {
        quote: text("Exact words from the message"),
        trick: text("Short label, e.g. 'False urgency'"),
        box: list({ type: Type.INTEGER }, "[ymin, xmin, ymax, xmax] from 0 to 1000 for a screenshot, else empty"),
      },
      required: ["quote", "trick"],
    }, "Pieces of the message that give the trick away"),
  },
  required: ["risk", "scam_type", "summary", "red_flags", "next_steps", "practice_scenario"],
};
const SCORECARD_SCHEMA: Schema = {
  type: Type.OBJECT,
  propertyOrdering: ["score", "outcome", "summary", "tricks", "tips"],
  properties: {
    score: { type: Type.INTEGER, description: "0 to 100" },
    outcome: { type: Type.STRING, enum: ["safe", "tricked", "unfinished"] },
    summary: text(),
    tricks: list({
      type: Type.OBJECT,
      properties: { trick: text(), spotted: { type: Type.BOOLEAN }, explanation: text() },
      required: ["trick", "spotted", "explanation"],
    }),
    tips: list(text()),
  },
  required: ["score", "outcome", "summary", "tricks", "tips"],
};

const status = (err: unknown) => (err as { status?: number })?.status;
const message = (err: unknown) => String((err as Error)?.message ?? err).toLowerCase();
const isUnavailable = (err: unknown) => [404, 429].includes(status(err) ?? 0);
const isRetryable = (err: unknown) => [429, 500, 503, 504].includes(status(err) ?? 0);
const isOverloaded = (err: unknown) => [500, 503].includes(status(err) ?? 0);
const isThinkingRejected = (err: unknown) => status(err) === 400 && message(err).includes("thinking");
const cooldownMs = (err: unknown) =>
  status(err) === 404 ? 6 * 3600_000
    : /per ?day|daily/.test(message(err)) ? 3600_000
    : isOverloaded(err) ? 8_000 // usually over in seconds, so come back soon
    : 60_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Hide digit runs (OTPs, PINs, card and phone numbers) before they leave the server. */
export const redactNumbers = (value: string) =>
  value.replace(/\p{Nd}[\p{Nd}\s-]{2,}\p{Nd}/gu, (run) =>
    (run.match(/\p{Nd}/gu) ?? []).length >= 4 ? "[number hidden]" : run);

const isText = (v: unknown): v is string => typeof v === "string";
const isTextList = (v: unknown): v is string[] => Array.isArray(v) && v.every(isText);

function parseJson(raw: string | undefined): Record<string, unknown> {
  if (!raw?.trim()) throw new GeminiResponseError("AI returned an empty or blocked response. Please try again.");
  try {
    const value = JSON.parse(raw);
    if (value && typeof value === "object") return value;
  } catch { /* handled below */ }
  throw unreadable();
}
const unreadable = () => new GeminiResponseError("AI returned an unreadable response. Please try again.");

/** Keeps at most 5 usable marks, and drops boxes that aren't valid 0-1000 rectangles. */
function cleanMarks(value: unknown, risk: unknown): Mark[] {
  if (risk === "safe" || !Array.isArray(value)) return [];
  return value
    .filter((m) => m && isText(m.quote) && isText(m.trick) && m.quote.trim() && m.trick.trim() && m.quote.trim().length <= 300)
    .slice(0, 5)
    .map((m) => {
      const b = m.box;
      const valid = Array.isArray(b) && b.length === 4 && b.every((n) => Number.isInteger(n) && n >= 0 && n <= 1000) &&
        b[0] < b[2] && b[1] < b[3];
      return { quote: m.quote.trim(), trick: m.trick.trim(), box: valid ? b : [] };
    });
}

function toVerdict(v: Record<string, unknown>): Verdict {
  const links = v.links ?? [];
  if (!["scam", "suspicious", "safe"].includes(v.risk as string) || !isText(v.scam_type) || !isText(v.summary) ||
      !isTextList(v.red_flags) || !isTextList(v.next_steps) || !isText(v.practice_scenario) || !isTextList(links)) {
    throw unreadable();
  }
  const known = SCENARIOS.some((s) => s.id === v.practice_scenario);
  return {
    risk: v.risk as Verdict["risk"], scam_type: v.scam_type, summary: v.summary, red_flags: v.red_flags,
    next_steps: v.next_steps, practice_scenario: known ? v.practice_scenario : "none", links,
    marks: cleanMarks(v.marks, v.risk),
  };
}

function toScorecard(v: Record<string, unknown>): Scorecard {
  const tricks = v.tricks as Scorecard["tricks"];
  if (!Number.isInteger(v.score) || !["safe", "tricked", "unfinished"].includes(v.outcome as string) ||
      !isText(v.summary) || !isTextList(v.tips) || !Array.isArray(tricks) ||
      !tricks.every((t) => t && isText(t.trick) && typeof t.spotted === "boolean" && isText(t.explanation))) {
    throw unreadable();
  }
  const score = Math.max(0, Math.min(v.outcome === "tricked" ? 40 : 100, v.score as number));
  return {
    score, outcome: v.outcome as Scorecard["outcome"], summary: v.summary,
    tricks: tricks.map(({ trick, spotted, explanation }) => ({ trick, spotted, explanation })), tips: v.tips,
  };
}

export interface GeminiOptions {
  apiKey: string; models: string[]; thinking: string; scoreThinking: string; retryDelayMs?: number;
  client?: Pick<GoogleGenAI, "models">;
}

/** Calls the main model first. If its quota runs out (429) or it is missing (404), moves to the next one. */
export class GeminiService {
  private client: Pick<GoogleGenAI, "models">;
  private models: string[];
  private skipUntil = new Map<string, number>();
  private noThinking = new Set<string>();

  constructor(private options: GeminiOptions) {
    this.models = [...new Set(options.models)];
    this.client = options.client ??
      new GoogleGenAI({ apiKey: options.apiKey });
  }

  private modelsToTry(): string[] {
    const ready = this.models.filter((m) => (this.skipUntil.get(m) ?? 0) <= Date.now());
    return ready.length ? ready : this.models;
  }

  private thinkingConfig(model: string, level: string): Pick<GenerateContentConfig, "thinkingConfig"> {
    const value = level.trim().toLowerCase();
    if (!THINKING_LEVELS.includes(value) || this.noThinking.has(model)) return {};
    return { thinkingConfig: { thinkingLevel: value.toUpperCase() as never } };
  }

  /** Runs `call` on each model until one answers. A quick failure gets one retry; a slow failure or a
   *  timeout moves straight to the next model. `canSwitch` stops a change in the middle of a reply. */
  private async withModels<T>(
    call: (model: string, httpOptions: { timeout: number }) => Promise<T>, canSwitch = () => true,
  ): Promise<T> {
    const deadline = Date.now() + TOTAL_TIMEOUT_MS;
    const models = [...this.modelsToTry()];
    let last: unknown;
    for (const [index, model] of models.entries()) {
      let retried = false;
      for (;;) {
        const started = Date.now();
        const limit = index < models.length - 1 ? FIRST_TIMEOUT_MS : LAST_TIMEOUT_MS;
        const timeout = Math.min(limit, deadline - started);
        if (timeout < 1000) throw last ?? new GeminiResponseError("AI took too long to answer. Please try again.");
        try {
          return await call(model, { timeout });
        } catch (err) {
          const elapsed = Date.now() - started;
          const timedOut = status(err) === undefined && elapsed >= timeout - 100;
          if (!canSwitch()) throw err;
          if (!this.noThinking.has(model) && isThinkingRejected(err)) {
            this.noThinking.add(model); // try this model again without the thinking setting
            continue;
          }
          if (isRetryable(err) && !retried && elapsed < FAST_FAILURE_MS) {
            retried = true;
            await sleep(this.options.retryDelayMs ?? 800);
            continue;
          }
          if (!timedOut && !isUnavailable(err) && !isRetryable(err)) throw err;
          this.skipUntil.set(model, Date.now() + cooldownMs(err));
          console.warn(`model ${model} unavailable (${timedOut ? "timeout" : status(err)}, ${elapsed} ms)`);
          last = err;
          // The main model was only overloaded: give it one more chance after the backups.
          if (index === 0 && models.length > 1 && isOverloaded(err)) models.push(model);
          break;
        }
      }
    }
    throw last ?? new GeminiResponseError("No Gemini models available.");
  }

  private async json(system: string, schema: Schema, maxOutputTokens: number, thinking: string, contents: Content[]) {
    const response = await this.withModels((model, httpOptions) =>
      this.client.models.generateContent({
        model,
        contents,
        config: {
          httpOptions,
          systemInstruction: system,
          responseMimeType: "application/json",
          responseSchema: schema,
          maxOutputTokens,
          ...this.thinkingConfig(model, thinking),
        },
      }));
    return parseJson(response.text);
  }

  async check(message: string | null, image: ImageInput | null, language: string): Promise<Verdict> {
    const parts = [
      ...(image ? [{ inlineData: { mimeType: image.mimeType, data: image.dataBase64 } }] : []),
      { text: message ? `Message to check:\n${message}` : "Check the message in this image." },
    ];
    return toVerdict(await this.json(
      checkPrompt(language), VERDICT_SCHEMA, CHECK_MAX_TOKENS, this.options.thinking, [{ role: "user", parts }]));
  }

  /** Streams the scammer's next message, piece by piece, through `onText`. */
  async trainStream(
    scenario: Scenario, history: Turn[], reply: string | null, language: string, onText: (piece: string) => void,
    options: TrainOptions = {},
  ): Promise<void> {
    const turns: Turn[] = [{ role: "user", text: TRAIN_START }, ...history];
    if (reply) turns.push({ role: "user", text: reply });
    const contents = turns.map((t) => ({ role: t.role, parts: [{ text: t.text }] }));
    let sent = false;
    await this.withModels(async (model, httpOptions) => {
      const stream = await this.client.models.generateContentStream({
        model,
        contents,
        config: {
          httpOptions,
          systemInstruction: trainPrompt(scenario, language, options),
          maxOutputTokens: TRAIN_MAX_TOKENS,
          ...this.thinkingConfig(model, this.options.thinking),
        },
      });
      for await (const chunk of stream) {
        if (chunk.text) {
          sent = true;
          onText(chunk.text);
        }
      }
    }, () => !sent);
    if (!sent) throw new GeminiResponseError("AI returned an empty response. Please try again.");
  }

  async score(scenario: Scenario, history: Turn[], language: string): Promise<Scorecard> {
    const transcript = history.map((t) => `${t.role === "model" ? "Scammer" : "User"}: ${t.text}`).join("\n");
    return toScorecard(await this.json(
      scorePrompt(scenario, language), SCORECARD_SCHEMA, SCORE_MAX_TOKENS, this.options.scoreThinking,
      [{ role: "user", parts: [{ text: `Practice chat:\n${transcript}` }] }]));
  }
}
