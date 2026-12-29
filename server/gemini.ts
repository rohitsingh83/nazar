/** All Gemini calls live here. Same behaviour as app/gemini.py. */
import { GoogleGenAI, Type, type Content, type GenerateContentConfig, type Schema } from "@google/genai";
import { TRAIN_START, checkPrompt, scorePrompt, trainPrompt, type TrainOptions } from "./prompts";
import { SCENARIOS, type Scenario } from "./scenarios";

export interface Turn { role: "user" | "model"; text: string }
export interface ImageInput { mimeType: string; dataBase64: string }
export interface AudioInput { mimeType: string; dataBase64: string }
export interface Mark { quote: string; trick: string; box: number[] }
export interface Verdict {
  risk: "scam" | "suspicious" | "safe"; scam_type: string; summary: string;
  red_flags: string[]; next_steps: string[]; practice_scenario: string; links: string[]; marks: Mark[];
  transcript: string;
}
export interface Scorecard {
  score: number; outcome: "safe" | "tricked" | "unfinished"; summary: string;
  tricks: { trick: string; spotted: boolean; explanation: string }[]; tips: string[];
  model?: string;
}

/** Gemini returned an empty, blocked or invalid response. */
export class GeminiResponseError extends Error {}
/** Gemini voice synthesis is cooling down after a 429 error. */
export class SpeakCooldownError extends Error {}

const CHECK_MAX_TOKENS = 2048;
const TRAIN_MAX_TOKENS = 1024;
const SCORE_MAX_TOKENS = 2048;
const MIN_API_TIMEOUT_MS = 10_000; // Gemini API / proxies can reject deadlines under 10 s
const FIRST_TIMEOUT_MS = 15_000; // while another model is still left to try
const SCORE_FIRST_TIMEOUT_MS = 12_000; // first attempts at scoring
const LAST_TIMEOUT_MS = 40_000; // for the last model
const TOTAL_TIMEOUT_MS = 75_000; // for the whole request
const SPEAK_TIMEOUT_MS = 6_000; // local limit for later call lines so browser fallback starts sooner
const SPEAK_FIRST_TIMEOUT_MS = 10_000; // local limit for the first line while the greeting clip plays
const SPEAK_API_TIMEOUT_MS = 12_000; // deadline sent to Gemini (>= 10 s)
const SPEAK_MIN_REMAINING_MS = 3_000; // never start a backup voice model with less than 3 s left
const SPEAK_MAX_CHARS = 220; // speak at most the first two sentences / 220 chars
const SPEAK_COOLDOWN_MS = 10 * 60_000; // stop calling a TTS model for 10 min after a normal 429
const SPEAK_TIMEOUT_COOLDOWN_MS = 60_000; // rest a timed-out TTS model for 60 s so the next line uses a backup
const FAST_FAILURE_MS = 3_000; // only a quick failure is worth retrying on the same model
const THINKING_LEVELS = ["minimal", "low", "medium", "high"];
const DEFAULT_TTS_MODEL = "gemini-3.8-flash-lite-tts";
export const DEFAULT_TTS_FALLBACK_MODELS = ["gemini-3.8-flash-tts", "gemini-3.1-flash-tts-preview"];
const GENERATE_CONTENT_TTS_MODELS = new Set([
  "gemini-3.1-flash-tts-preview",
  "gemini-2.5-flash-preview-tts",
  "gemini-2.5-pro-preview-tts",
]);

/** True when a 429 error indicates a daily quota exhaustion (PerDay / per day / daily). */
export function isDailyQuotaError(err: unknown): boolean {
  const parts: string[] = [message(err)];
  const e = err as Record<string, unknown> | null;
  if (e?.details) parts.push(JSON.stringify(e.details));
  if (e?.error) parts.push(JSON.stringify(e.error));
  return /per\s*day|PerDay|daily/i.test(parts.join(" "));
}

/** Returns the Unix ms timestamp of the next midnight (00:00:00) in America/Los_Angeles. */
export function nextPacificMidnightMs(nowMs = Date.now()): number {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  });
  const parts = (ms: number) => Object.fromEntries(
    fmt.formatToParts(new Date(ms)).filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]),
  );
  const now = parts(nowMs);
  const hour = now.hour === 24 ? 0 : now.hour;
  const asUtc = Date.UTC(now.year, now.month - 1, now.day, hour, now.minute, now.second);
  const offsetMs = asUtc - nowMs;
  const tomorrowMidnightUtc = Date.UTC(now.year, now.month - 1, now.day + 1, 0, 0, 0);
  let candidate = tomorrowMidnightUtc - offsetMs;
  const check = parts(candidate);
  const checkHour = check.hour === 24 ? 0 : check.hour;
  const checkAsUtc = Date.UTC(check.year, check.month - 1, check.day, checkHour, check.minute, check.second);
  candidate = tomorrowMidnightUtc - (checkAsUtc - candidate);
  if (candidate <= nowMs) candidate += 3600_000;
  return candidate;
}

/** Wraps raw little-endian 16-bit PCM bytes in a RIFF/WAVE header unless already a WAV file. */
export function wrapPcmAsWav(pcm: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer {
  if (pcm.length >= 12 && pcm.subarray(0, 4).toString("ascii") === "RIFF" && pcm.subarray(8, 12).toString("ascii") === "WAVE") {
    return pcm;
  }
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function parsePcmMime(mimeType: string | undefined): { sampleRate: number; channels: number } {
  const rateMatch = mimeType?.match(/rate=(\d+)/i);
  const chMatch = mimeType?.match(/channels=(\d+)/i);
  return {
    sampleRate: rateMatch ? Number(rateMatch[1]) || 24000 : 24000,
    channels: chMatch ? Number(chMatch[1]) || 1 : 1,
  };
}

const text = (description?: string): Schema => ({ type: Type.STRING, description });
const list = (items: Schema, description?: string): Schema => ({ type: Type.ARRAY, items, description });

const VERDICT_SCHEMA: Schema = {
  type: Type.OBJECT,
  propertyOrdering: ["risk", "scam_type", "summary", "red_flags", "next_steps", "practice_scenario", "links", "transcript", "marks"],
  properties: {
    risk: { type: Type.STRING, enum: ["scam", "suspicious", "safe"] },
    scam_type: text("Short label, e.g. 'Fake KYC update'"),
    summary: text("One or two sentences explaining the verdict"),
    red_flags: list(text()),
    next_steps: list(text()),
    practice_scenario: text("Closest training scenario id, or 'none'"),
    links: list(text(), "Every web address visible in the message, exactly as written"),
    transcript: text("Exact word-for-word transcription of speech in its own language when audio is given, else empty string"),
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

/** Keep at most the first two sentences and `maxChars` characters for fast TTS playback. */
export function shortenForSpeech(raw: string, maxChars = SPEAK_MAX_CHARS): string {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const parts = clean.match(/[^.!?।॥]+(?:[.!?।॥]+|$)/gu) ?? [clean];
  let out = parts.slice(0, 2).map((p) => p.trim()).filter(Boolean).join(" ") || clean;
  if (out.length > maxChars) {
    const slice = out.slice(0, maxChars);
    const lastSpace = slice.lastIndexOf(" ");
    out = (lastSpace >= Math.floor(maxChars * 0.5) ? slice.slice(0, lastSpace) : slice).trim();
  }
  return out;
}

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

function toVerdict(v: Record<string, unknown>, hasAudio = false): Verdict {
  const links = v.links ?? [];
  if (!["scam", "suspicious", "safe"].includes(v.risk as string) || !isText(v.scam_type) || !isText(v.summary) ||
      !isTextList(v.red_flags) || !isTextList(v.next_steps) || !isText(v.practice_scenario) || !isTextList(links)) {
    throw unreadable();
  }
  const known = SCENARIOS.some((s) => s.id === v.practice_scenario);
  const rawTranscript = hasAudio && isText(v.transcript) ? v.transcript.trim() : "";
  const transcript = rawTranscript ? redactNumbers(rawTranscript).slice(0, 3000) : "";
  const marks = cleanMarks(v.marks, v.risk).map((m) => hasAudio ? { ...m, quote: redactNumbers(m.quote), box: [] } : m);
  return {
    risk: v.risk as Verdict["risk"], scam_type: v.scam_type, summary: v.summary, red_flags: v.red_flags,
    next_steps: v.next_steps, practice_scenario: known ? v.practice_scenario : "none", links,
    transcript, marks,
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

export type AudioClient = {
  interactions: { create: (req: any, opts?: any) => Promise<any> };
  models?: { generateContent: (req: any) => Promise<any> };
};

export interface GeminiOptions {
  apiKey: string; models: string[]; scoreModel?: string; thinking: string; scoreThinking: string;
  ttsModel?: string; ttsFallbackModels?: string[]; retryDelayMs?: number;
  client?: Pick<GoogleGenAI, "models">;
  audioClient?: AudioClient;
}

/** Calls the main model first. If its quota runs out (429) or it is missing (404), moves to the next one. */
export class GeminiService {
  private client: Pick<GoogleGenAI, "models">;
  private audioClient?: AudioClient;
  private models: string[];
  private scoreModel: string;
  private ttsModel: string;
  private ttsModels: string[];
  private skipUntil = new Map<string, number>();
  private speakSkipUntil = new Map<string, number>();
  private noThinking = new Set<string>();
  private ttsUseGenerateContent = new Set<string>(GENERATE_CONTENT_TTS_MODELS);
  lastSpeakModel = "";

  constructor(private options: GeminiOptions) {
    this.models = [...new Set(options.models)];
    this.scoreModel = (options.scoreModel ?? "").trim();
    this.ttsModel = options.ttsModel || DEFAULT_TTS_MODEL;
    this.ttsModels = [...new Set([this.ttsModel, ...(options.ttsFallbackModels ?? [])].filter(Boolean))];
    this.client = options.client ??
      new GoogleGenAI({ apiKey: options.apiKey });
    this.audioClient = options.audioClient;
  }

  private getAudioClient() {
    if (!this.audioClient) {
      this.audioClient = new GoogleGenAI({
        apiKey: this.options.apiKey,
        apiVersion: "v1beta",
        httpOptions: { headers: { "User-Agent": "aistudio-build" } },
      });
    }
    return this.audioClient;
  }

  private modelsToTry(preferredFirst?: string): string[] {
    const ordered = preferredFirst ? [...new Set([preferredFirst, ...this.models])] : this.models;
    const ready = ordered.filter((m) => (this.skipUntil.get(m) ?? 0) <= Date.now());
    return ready.length ? ready : ordered;
  }

  private thinkingConfig(model: string, level: string): Pick<GenerateContentConfig, "thinkingConfig"> {
    const value = level.trim().toLowerCase();
    if (!THINKING_LEVELS.includes(value) || this.noThinking.has(model)) return {};
    return { thinkingConfig: { thinkingLevel: value.toUpperCase() as never } };
  }

  /** Runs `call` on each model until one answers. Always disables SDK auto-retries so our
   *  backup list runs quickly. When `singleAttemptPerModel` is true (scoring), every error
   *  moves straight to the next model and no model is tried twice in one request. */
  private async withModels<T>(
    call: (model: string, httpOptions: { timeout: number; retryOptions: { attempts: number } }, abortSignal: AbortSignal) => Promise<T>,
    canSwitch = () => true,
    firstTimeoutMs = FIRST_TIMEOUT_MS,
    opts: { preferredFirst?: string; singleAttemptPerModel?: boolean; switchOnBadResponse?: boolean } = {},
  ): Promise<{ value: T; model: string }> {
    const deadline = Date.now() + TOTAL_TIMEOUT_MS;
    const models = [...this.modelsToTry(opts.preferredFirst)];
    let last: unknown;
    for (const [index, model] of models.entries()) {
      let retried = false;
      for (;;) {
        const started = Date.now();
        const limit = index < models.length - 1 ? firstTimeoutMs : LAST_TIMEOUT_MS;
        const localTimeout = Math.min(limit, deadline - started);
        if (localTimeout < 1000) throw last ?? new GeminiResponseError("AI took too long to answer. Please try again.");
        const apiTimeout = Math.max(MIN_API_TIMEOUT_MS, localTimeout);
        const ac = new AbortController();
        const abortTimer = setTimeout(() => ac.abort(new Error("Request timed out.")), localTimeout);
        try {
          const value = await call(model, { timeout: apiTimeout, retryOptions: { attempts: 1 } }, ac.signal);
          return { value, model };
        } catch (err) {
          const elapsed = Date.now() - started;
          const errStatus = status(err);
          const timedOut = errStatus === undefined && (ac.signal.aborted || elapsed >= localTimeout - 100);
          if (!canSwitch()) throw err;
          if (!this.noThinking.has(model) && isThinkingRejected(err)) {
            this.noThinking.add(model); // try this model again without the thinking setting
            continue;
          }
          if (!opts.singleAttemptPerModel && isRetryable(err) && !retried && elapsed < FAST_FAILURE_MS) {
            retried = true;
            await sleep(this.options.retryDelayMs ?? 800);
            continue;
          }
          const isBadRequest = errStatus === 400;
          const isBadResponse = opts.switchOnBadResponse && err instanceof GeminiResponseError;
          if (!timedOut && !isUnavailable(err) && !isRetryable(err) && !isBadRequest && !isBadResponse) throw err;
          this.skipUntil.set(model, Date.now() + cooldownMs(err));
          const rawMsg = String((err as Error)?.message ?? err);
          const safeMsg = (this.options.apiKey ? rawMsg.split(this.options.apiKey).join("[redacted]") : rawMsg)
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 200);
          console.warn(`model ${model} unavailable (${timedOut ? "timeout" : isBadResponse ? "bad_json" : errStatus}, ${elapsed} ms): ${redactNumbers(safeMsg)}`);
          last = err;
          // The main model was only overloaded: give it one more chance after the backups (unless single-attempt mode).
          if (!opts.singleAttemptPerModel && index === 0 && models.length > 1 && isOverloaded(err)) models.push(model);
          break;
        } finally {
          clearTimeout(abortTimer);
        }
      }
    }
    throw last ?? new GeminiResponseError("No Gemini models available.");
  }

  private async json(
    system: string, schema: Schema, maxOutputTokens: number, thinking: string, contents: Content[],
    firstTimeoutMs = FIRST_TIMEOUT_MS,
  ) {
    const { value: response } = await this.withModels((model, httpOptions, abortSignal) =>
      this.client.models.generateContent({
        model,
        contents,
        config: {
          httpOptions,
          abortSignal,
          systemInstruction: system,
          responseMimeType: "application/json",
          responseSchema: schema,
          maxOutputTokens,
          ...this.thinkingConfig(model, thinking),
        },
      }), () => true, firstTimeoutMs);
    return parseJson(response.text);
  }

  async check(message: string | null, image: ImageInput | null, language: string, audio: AudioInput | null = null): Promise<Verdict> {
    const prompt = audio
      ? (message ? `Check this voice recording and message.\nMessage to check:\n${message}` : "Check the speech in this voice recording. Transcribe it word for word in its own language into transcript, then judge it.")
      : (message ? `Message to check:\n${message}` : "Check the message in this image.");
    const parts = [
      ...(image ? [{ inlineData: { mimeType: image.mimeType, data: image.dataBase64 } }] : []),
      ...(audio ? [{ inlineData: { mimeType: audio.mimeType, data: audio.dataBase64 } }] : []),
      { text: prompt },
    ];
    return toVerdict(await this.json(
      checkPrompt(language), VERDICT_SCHEMA, CHECK_MAX_TOKENS, this.options.thinking, [{ role: "user", parts }]), Boolean(audio));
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
    await this.withModels(async (model, httpOptions, abortSignal) => {
      const stream = await this.client.models.generateContentStream({
        model,
        contents,
        config: {
          httpOptions,
          abortSignal,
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
    const contents: Content[] = [{ role: "user", parts: [{ text: `Practice chat:\n${transcript}` }] }];
    const { value: card, model } = await this.withModels(
      async (m, httpOptions, abortSignal) => {
        const response = await this.client.models.generateContent({
          model: m,
          contents,
          config: {
            httpOptions,
            abortSignal,
            systemInstruction: scorePrompt(scenario, language),
            responseMimeType: "application/json",
            responseSchema: SCORECARD_SCHEMA,
            maxOutputTokens: SCORE_MAX_TOKENS,
            ...this.thinkingConfig(m, this.options.scoreThinking),
          },
        });
        return toScorecard(parseJson(response.text));
      },
      () => true,
      SCORE_FIRST_TIMEOUT_MS,
      {
        preferredFirst: this.scoreModel || undefined,
        singleAttemptPerModel: true,
        switchOnBadResponse: true,
      },
    );
    return { ...card, model };
  }

  private async speakWithModel(
    model: string, speechText: string, speechLang: string, signal: AbortSignal, remainingMs: number,
  ): Promise<Buffer> {
    const audioClient = this.getAudioClient();
    const apiTimeout = Math.max(MIN_API_TIMEOUT_MS, SPEAK_API_TIMEOUT_MS);
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const runCall = async (): Promise<Buffer> => {
        if (this.ttsUseGenerateContent.has(model) && audioClient.models?.generateContent) {
          const r = await audioClient.models.generateContent({
            model,
            contents: [{ role: "user", parts: [{ text: `Say in a stern, impatient caller tone on a phone call: ${speechText}` }] }],
            config: {
              responseModalities: ["AUDIO"],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Charon" } } },
              abortSignal: signal,
              httpOptions: { timeout: apiTimeout, retryOptions: { attempts: 1 } },
            },
          });
          const part = r?.candidates?.[0]?.content?.parts?.find((p: any) => p?.inlineData?.data);
          const data = part?.inlineData?.data;
          if (!data || typeof data !== "string") throw new GeminiResponseError("AI returned no voice audio.");
          const { sampleRate, channels } = parsePcmMime(part.inlineData.mimeType);
          return wrapPcmAsWav(Buffer.from(data, "base64"), sampleRate, channels, 16);
        }
        const interaction = await audioClient.interactions.create(
          {
            model,
            input: [
              {
                type: "text",
                text: speechText,
                annotations: [{ type: "speech_metadata", style: "Stern, impatient caller on a phone call" }],
              },
            ],
            response_format: { type: "audio" },
            generation_config: {
              speech_config: [{ language: speechLang, voice: "Charon" }],
            },
            store: false,
          },
          { signal, timeout: apiTimeout, maxRetries: 0 },
        );
        const data = interaction?.output_audio?.data;
        if (!data || typeof data !== "string") throw new GeminiResponseError("AI returned no voice audio.");
        return Buffer.from(data, "base64");
      };
      return await Promise.race([
        runCall(),
        new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(() => reject(new Error("Speak timed out.")), remainingMs);
        }),
      ]);
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  }

  /** Generates a single WAV clip for practice calls only, trying backup TTS models on 429/404/400/5xx inside the same time limit. */
  async speak(text: string, language: string, firstLine = false): Promise<Buffer> {
    const now = Date.now();
    const candidates = this.ttsModels.filter((m) => now >= (this.speakSkipUntil.get(m) ?? 0));
    if (!candidates.length) throw new SpeakCooldownError("Voice is cooling down.");
    const speechText = shortenForSpeech(text, SPEAK_MAX_CHARS);
    if (!speechText) throw new GeminiResponseError("AI returned no voice audio.");
    const speechLang = language === "Hindi" ? "hi-IN" : language === "Telugu" ? "te-IN" : "en-US";
    const deadline = now + (firstLine ? SPEAK_FIRST_TIMEOUT_MS : SPEAK_TIMEOUT_MS);

    let lastErr: unknown = null;
    for (const model of candidates) {
      const remaining = deadline - Date.now();
      if (remaining < SPEAK_MIN_REMAINING_MS) break;
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), remaining);
      const attemptStart = Date.now();
      try {
        const wav = await this.speakWithModel(model, speechText, speechLang, ac.signal, remaining);
        this.lastSpeakModel = model;
        console.log(`speak model ${model} ok (${Date.now() - attemptStart} ms)`);
        return wav;
      } catch (err) {
        lastErr = err;
        const code = status(err);
        const msg = message(err);
        console.error(`speak model ${model} unavailable (${code ?? "err"}, ${Date.now() - attemptStart} ms):`, msg.slice(0, 160));
        if (code === 429) {
          const until = isDailyQuotaError(err) ? nextPacificMidnightMs() : Date.now() + SPEAK_COOLDOWN_MS;
          this.speakSkipUntil.set(model, until);
        } else if (code == null && (ac.signal.aborted || /timeout|timed out|abort/i.test(msg))) {
          this.speakSkipUntil.set(model, Date.now() + SPEAK_TIMEOUT_COOLDOWN_MS);
        }
        if (code === 429 || code === 404 || code === 400 || (code != null && code >= 500)) {
          continue;
        }
        break;
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr ?? new GeminiResponseError("AI returned no voice audio.");
  }
}
