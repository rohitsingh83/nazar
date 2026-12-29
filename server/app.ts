/** Nazar's web server in Node.js. Same endpoints and page as the Python version in app/. */
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { DEFAULT_TTS_FALLBACK_MODELS, GeminiResponseError, GeminiService, SpeakCooldownError, redactNumbers, type AudioInput, type ImageInput, type Turn } from "./gemini";
import { MAX_LINKS, extractUrls, safeBrowsingCheck } from "./links";
import { SCENARIOS, findScenario } from "./scenarios";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_AUDIO_BYTES = Math.floor(2.5 * 1024 * 1024);
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/heic", "image/heif"];
const AUDIO_TYPES = ["audio/wav"];
const SPEAK_LIMIT = 8;
const SPEAK_WINDOW_MS = 10 * 60_000;
const LANGUAGES = ["English", "Hindi", "Telugu"];
const UNAVAILABLE = "AI service is temporarily unavailable. Please try again.";

class HttpError extends Error {
  constructor(public code: number, message: string) { super(message); }
}

export interface Settings {
  apiKey: string; safeBrowsingKey: string; models: string[]; scoreModel: string;
  ttsModel: string; ttsFallbackModels: string[];
  thinking: string; scoreThinking: string;
  rateLimit: number; rateWindowMs: number;
}

export function settingsFromEnv(env = process.env): Settings {
  const number = (value: string | undefined, fallback: number) =>
    value && Number.isFinite(Number(value)) ? Number(value) : fallback;
  const backups = (env.GEMINI_FALLBACK_MODELS ?? "gemini-3.1-flash-lite,gemini-3.5-flash,gemini-4-helium").split(",").map((m) => m.trim()).filter(Boolean);
  const scoreModel = env.GEMINI_SCORE_MODEL === undefined ? "gemini-4-helium" : env.GEMINI_SCORE_MODEL.trim();
  const ttsBackups = (env.GEMINI_TTS_FALLBACK_MODELS ?? DEFAULT_TTS_FALLBACK_MODELS.join(",")).split(",").map((m) => m.trim()).filter(Boolean);
  return {
    apiKey: env.GEMINI_API_KEY ?? "",
    safeBrowsingKey: env.SAFE_BROWSING_API_KEY ?? "",
    models: [env.GEMINI_MODEL || "gemini-3.5-flash-lite", ...backups],
    scoreModel,
    ttsModel: env.GEMINI_TTS_MODEL || "gemini-3.8-flash-lite-tts",
    ttsFallbackModels: ttsBackups,
    thinking: env.GEMINI_THINKING ?? "low",
    scoreThinking: env.GEMINI_THINKING_SCORE ?? "low",
    rateLimit: number(env.RATE_LIMIT_REQUESTS, 30),
    rateWindowMs: number(env.RATE_LIMIT_WINDOW_SECONDS, 60) * 1000,
  };
}

// ---------- input checks ----------
type Body = Record<string, unknown>;

function optionalText(body: Body, field: string, max: number): string | null {
  const value = body[field] ?? null;
  if (value !== null && (typeof value !== "string" || value.length > max)) throw new HttpError(422, `Invalid ${field}.`);
  return value as string | null;
}
function language(body: Body): string {
  const value = body.language ?? "English";
  if (!LANGUAGES.includes(value as string)) throw new HttpError(422, "Invalid language.");
  return value as string;
}
function scenario(body: Body) {
  if (typeof body.scenario_id !== "string") throw new HttpError(422, "Invalid scenario_id.");
  const found = findScenario(body.scenario_id);
  if (!found) throw new HttpError(404, `Unknown scenario: ${body.scenario_id}`);
  return found;
}
/** Validates the chat history and hides numbers the user typed. */
function history(body: Body, minimum: number): Turn[] {
  const turns = body.history ?? (minimum ? null : []);
  if (!Array.isArray(turns) || turns.length < minimum || turns.length > 40 ||
      !turns.every((t) => t && ["user", "model"].includes(t.role) && typeof t.text === "string" && t.text.length <= 4000)) {
    throw new HttpError(422, "Invalid history.");
  }
  return turns.map((t) => ({ role: t.role, text: t.role === "user" ? redactNumbers(t.text) : t.text }));
}
function image(body: Body): ImageInput | null {
  if (body.image == null) return null;
  if (typeof body.image !== "object") throw new HttpError(422, "Invalid image.");
  const { mime_type: mimeType, data_base64: data } = body.image as Record<string, unknown>;
  if (typeof mimeType !== "string" || typeof data !== "string") throw new HttpError(422, "Invalid image.");
  if (!IMAGE_TYPES.includes(mimeType)) throw new HttpError(415, `Unsupported image type: ${mimeType}`);
  if (data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) throw new HttpError(400, "Image is not valid base64.");
  if (Buffer.byteLength(data, "base64") > MAX_IMAGE_BYTES) throw new HttpError(413, "Image is too large (max 5 MB).");
  return { mimeType, dataBase64: data };
}
function audio(body: Body): AudioInput | null {
  if (body.audio == null) return null;
  if (typeof body.audio !== "object") throw new HttpError(422, "Invalid audio.");
  const { mime_type: mimeType, data_base64: data } = body.audio as Record<string, unknown>;
  if (typeof mimeType !== "string" || typeof data !== "string") throw new HttpError(422, "Invalid audio.");
  if (!AUDIO_TYPES.includes(mimeType)) throw new HttpError(415, `Unsupported audio type: ${mimeType}`);
  if (!data || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) throw new HttpError(400, "Audio is not valid base64.");
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > MAX_AUDIO_BYTES) throw new HttpError(413, "Audio is too large (max 2.5 MB).");
  if (bytes.length < 44 || bytes.subarray(0, 4).toString("ascii") !== "RIFF" || bytes.subarray(8, 12).toString("ascii") !== "WAVE") {
    throw new HttpError(400, "Audio must be a valid WAV file.");
  }
  return { mimeType, dataBase64: data };
}

/** Turns any failure of a Gemini call into a safe 502; details go to the log only. */
function aiError(where: string, err: unknown): HttpError {
  console.error(`${where} failed:`, (err as Error)?.message ?? err);
  return new HttpError(502, err instanceof GeminiResponseError ? err.message : UNAVAILABLE);
}

export function createApp(settings: Settings, injected?: GeminiService) {
  const app = express();
  let service = injected;
  const gemini = () => {
    if (service) return service;
    if (!settings.apiKey) throw new HttpError(503, "GEMINI_API_KEY is not configured on the server.");
    return (service = new GeminiService(settings));
  };

  // Simple in-memory limit per visitor. Google's proxy adds the real address last in X-Forwarded-For.
  const hits = new Map<string, number[]>();
  const speakHits = new Map<string, number[]>();
  const visitorOf = (req: Request) => req.get("x-forwarded-for")?.split(",").pop()?.trim() || req.socket.remoteAddress || "unknown";
  const rateLimit = (req: Request, _res: Response, next: NextFunction) => {
    if (settings.rateLimit <= 0) return next();
    const visitor = visitorOf(req);
    const now = Date.now();
    const recent = (hits.get(visitor) ?? []).filter((t) => now - t <= settings.rateWindowMs);
    if (recent.length >= settings.rateLimit) {
      throw new HttpError(429, "Too many requests. Please wait a minute and try again.");
    }
    if (hits.size > 5000) hits.clear();
    hits.set(visitor, [...recent, now]);
    next();
  };
  const speakRateLimit = (req: Request) => {
    const visitor = visitorOf(req);
    const now = Date.now();
    const recent = (speakHits.get(visitor) ?? []).filter((t) => now - t <= SPEAK_WINDOW_MS);
    if (recent.length >= SPEAK_LIMIT) {
      throw new HttpError(429, "Too many voice requests right now. Please read the call.");
    }
    if (speakHits.size > 5000) speakHits.clear();
    speakHits.set(visitor, [...recent, now]);
  };

  app.disable("x-powered-by");
  app.use("/api", (req, res, next) => (req.method === "POST" ? rateLimit(req, res, next) : next()));
  app.use(express.json({ limit: "8mb" }));
  const root = path.join(process.cwd(), "static");
  app.use("/static", express.static(root));
  app.get("/", (_req, res) => res.sendFile(path.join(root, "index.html")));

  // Cloud Run can reserve paths ending in "z", so /api/health is the address to use on a live service.
  app.get(["/api/health", "/healthz"], (_req, res) => {
    res.json({
      status: "ok",
      model: settings.models[0],
      fallback_models: settings.models.slice(1),
      score_model: settings.scoreModel,
      tts_model: settings.ttsModel,
      tts_fallback_models: settings.ttsFallbackModels,
      api_key_configured: Boolean(settings.apiKey),
      safe_browsing_configured: Boolean(settings.safeBrowsingKey),
    });
  });
  app.get("/api/config", (_req, res) => {
    res.json({ app_name: "Nazar", model: settings.models[0], score_model: settings.scoreModel });
  });
  app.get("/api/scenarios", (_req, res) => { res.json(SCENARIOS.map(({ id, title, teaser }) => ({ id, title, teaser }))); });

  app.post("/api/check", async (req, res) => {
    const body: Body = req.body ?? {};
    const text = optionalText(body, "text", 5000)?.trim() || null;
    const lang = language(body);
    const picture = image(body);
    const clip = audio(body);
    if (picture && clip) throw new HttpError(400, "Send either a screenshot or a voice note, not both.");
    if (!text && !picture && !clip) throw new HttpError(400, "Add a screenshot, a voice note, or paste the message to check.");
    const ai = gemini();
    const verdict = await ai.check(text, picture, lang, clip).catch((err) => { throw aiError("check", err); });

    // Links typed by the user plus links Gemini read from the screenshot
    const links = extractUrls(text);
    for (const link of verdict.links) if (!links.includes(link) && links.length < MAX_LINKS) links.push(link);

    const checks = settings.safeBrowsingKey && links.length ? await safeBrowsingCheck(settings.safeBrowsingKey, links) : [];
    const dangerous = checks?.some((c) => c.status === "dangerous");
    res.json({
      ...verdict,
      risk: dangerous ? "scam" : verdict.risk, // a known-dangerous link settles it
      links,
      link_checks: checks ?? [],
      safe_browsing: !settings.safeBrowsingKey ? "off" : !links.length ? "no_links" : checks ? "checked" : "unavailable",
    });
  });

  app.post("/api/train/stream", async (req, res) => {
    const body: Body = req.body ?? {};
    const chosen = scenario(body);
    const turns = history(body, 0);
    const reply = optionalText(body, "message", 1000);
    const lang = language(body);
    const receivedScam = optionalText(body, "case", 800); // the scam the user just checked
    const options = { case: receivedScam && redactNumbers(receivedScam), call: body.call === true };
    if (turns.length && !reply) throw new HttpError(400, "Type a reply to continue the practice chat.");
    const ai = gemini();
    res.set({ "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" });
    res.flushHeaders();
    const send = (event: object) => res.write(`data: ${JSON.stringify(event)}\n\n`);
    try {
      await ai.trainStream(chosen, turns, reply && redactNumbers(reply), lang,
        (piece) => send({ type: "chunk", text: piece }), options);
      send({ type: "done" });
    } catch (err) {
      const { code, message } = aiError("train stream", err);
      send({ type: "error", code, message });
    }
    res.end();
  });

  app.post("/api/train/score", async (req, res) => {
    const body: Body = req.body ?? {};
    const chosen = scenario(body);
    const turns = history(body, 1);
    const lang = language(body);
    if (!turns.some((t) => t.role === "user")) throw new HttpError(400, "Reply to the scammer at least once before scoring.");
    const ai = gemini();
    res.json(await ai.score(chosen, turns, lang).catch((err) => { throw aiError("score", err); }));
  });

  app.post("/api/speak", async (req, res) => {
    const body: Body = req.body ?? {};
    const raw = optionalText(body, "text", 600);
    const text = raw?.trim() || "";
    if (!text) throw new HttpError(422, "Text must be 1 to 600 characters.");
    const lang = language(body);
    const firstLine = body.first_line === true;
    speakRateLimit(req);
    const ai = gemini();
    try {
      const wav = await ai.speak(redactNumbers(text), lang, firstLine);
      const headers: Record<string, string> = { "Content-Type": "audio/wav", "Cache-Control": "no-store" };
      if (ai.lastSpeakModel) headers["X-TTS-Model"] = ai.lastSpeakModel;
      res.set(headers).send(wav);
    } catch (err) {
      if (err instanceof SpeakCooldownError) throw new HttpError(503, UNAVAILABLE);
      throw aiError("speak", err);
    }
  });

  app.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    const code = err instanceof HttpError ? err.code : err.status && err.status < 500 ? err.status : 500;
    if (code === 500) console.error(err);
    const detail = err instanceof HttpError ? err.message : code === 413 ? "Image is too large (max 5 MB)." : "Invalid request.";
    res.status(code).json({ detail });
  });
  return app;
}
