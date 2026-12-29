/** Runs without an API key: a fake Gemini client stands in for the real one. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createApp, settingsFromEnv } from "./app";
import { GeminiService, isDailyQuotaError, nextPacificMidnightMs, redactNumbers, shortenForSpeech, wrapPcmAsWav, type AudioClient } from "./gemini";
import { extractUrls } from "./links";
import { CHECK_PROMPT, SCORE_PROMPT, TRAIN_CALL, TRAIN_CASE, TRAIN_PROMPT, TRAIN_START } from "./prompts";
import { SCENARIOS } from "./scenarios";

const VERDICT = {
  risk: "scam", scam_type: "Fake KYC update", summary: "s", red_flags: ["a"], next_steps: ["b"],
  practice_scenario: "kyc_update", links: ["http://bnb-kyc-update.example.com/verify"],
};
const CARD = { score: 90, outcome: "tricked", summary: "s", tricks: [{ trick: "t", spotted: true, explanation: "e" }], tips: ["x"] };
const PNG = { mime_type: "image/png", data_base64: Buffer.from("png").toString("base64") };
const apiError = (status: number, message = "error") => Object.assign(new Error(message), { status });

type Reply = unknown | ((request: any) => unknown);
function fakeGemini(...replies: Reply[]) {
  const calls: any[] = [];
  const next = (request: any) => {
    calls.push(request);
    const reply = replies.length > 1 ? replies.shift() : replies[0];
    if (reply instanceof Error) throw reply;
    return reply;
  };
  const models = {
    generateContent: async (request: any) => {
      const reply = next(request);
      return { text: typeof reply === "string" ? reply : JSON.stringify(reply) };
    },
    generateContentStream: async (request: any) => {
      const pieces = next(request) as unknown[];
      return (async function* () {
        for (const piece of pieces) {
          if (piece instanceof Error) throw piece;
          yield { text: piece };
        }
      })();
    },
  };
  return { calls, client: { models } as any };
}

async function run(
  fake: ReturnType<typeof fakeGemini>,
  use: (call: (path: string, body?: unknown) => Promise<{ status: number; text: string; json: any; headers: Headers; buffer: Buffer }>) => Promise<void>,
  env = {},
  audioClient?: AudioClient,
) {
  const settings = settingsFromEnv({ GEMINI_API_KEY: "test", RATE_LIMIT_REQUESTS: "0", ...env });
  const server = createApp(settings, new GeminiService({ ...settings, client: fake.client, audioClient, retryDelayMs: 1 })).listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await use(async (path, body) => {
      const res = await fetch(base + path, body === undefined ? {} : {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const buffer = Buffer.from(await res.arrayBuffer());
      const text = buffer.toString("utf8");
      let json: any = null;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: res.status, text, json, headers: res.headers, buffer };
    });
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test("prompts and scenarios match the Python version", (t) => {
  if (!existsSync("app/prompts.py") || !existsSync("app/scenarios.py")) {
    t.skip("Python app/ reference files not present in this workspace");
    return;
  }
  const prompts = readFileSync("app/prompts.py", "utf8");
  for (const prompt of [CHECK_PROMPT, TRAIN_PROMPT, TRAIN_CASE, TRAIN_CALL, TRAIN_START, SCORE_PROMPT]) assert.ok(prompts.includes(prompt));
  const scenarios = readFileSync("app/scenarios.py", "utf8");
  for (const s of SCENARIOS) for (const value of Object.values(s)) assert.ok(scenarios.includes(value), value);
});

test("page, health, config and scenarios", () => run(fakeGemini(), async (call) => {
  assert.match((await call("/")).text, /<h1 id="app-name">Nazar/);
  assert.equal((await call("/static/i18n.js")).status, 200);
  const health = await call("/api/health");
  assert.equal(health.json.api_key_configured, true);
  assert.equal(health.json.score_model, "gemini-4-helium");
  assert.deepEqual(health.json.fallback_models, ["gemini-3.1-flash-lite", "gemini-3.5-flash", "gemini-4-helium"]);
  assert.equal(health.json.tts_model, "gemini-3.8-flash-lite-tts");
  assert.deepEqual(health.json.tts_fallback_models, ["gemini-3.8-flash-tts", "gemini-3.1-flash-tts-preview"]);
  assert.ok(!health.text.includes("test"));
  const cfg = await call("/api/config");
  assert.equal(cfg.json.model, "gemini-3.5-flash-lite");
  assert.equal(cfg.json.score_model, "gemini-4-helium");
  assert.equal((await call("/api/scenarios")).json.length, 6);
}));

test("checks text and images", async () => {
  const fake = fakeGemini(VERDICT);
  await run(fake, async (call) => {
    const res = await call("/api/check", { text: "Visit www.bad.example.com now", image: PNG, language: "Hindi" });
    assert.equal(res.json.risk, "scam");
    assert.deepEqual(res.json.links, ["www.bad.example.com", VERDICT.links[0]]);
    assert.equal(res.json.safe_browsing, "off");
  });
  const { config, contents, model } = fake.calls[0];
  assert.equal(model, "gemini-3.5-flash-lite");
  assert.equal(config.thinkingConfig.thinkingLevel, "LOW");
  assert.match(config.systemInstruction, /in Hindi\./);
  assert.equal(contents[0].parts[0].inlineData.data, PNG.data_base64);
});

test("marks: keeps usable ones, drops bad boxes, none for safe messages", async () => {
  const marks = [
    { quote: " Do not tell family ", trick: "Secrecy", box: [100, 50, 200, 900] },
    { quote: "Pay now", trick: "Urgency", box: [200, 50, 100, 900] },
    { quote: "Pay now", trick: "Urgency", box: [0, 0, 5000, 10] },
    { quote: "", trick: "Empty", box: [] },
  ];
  await run(fakeGemini({ ...VERDICT, marks }), async (call) => {
    const { json } = await call("/api/check", { text: "x" });
    assert.deepEqual(json.marks, [
      { quote: "Do not tell family", trick: "Secrecy", box: [100, 50, 200, 900] },
      { quote: "Pay now", trick: "Urgency", box: [] }, { quote: "Pay now", trick: "Urgency", box: [] },
    ]);
  });
  await run(fakeGemini({ ...VERDICT, risk: "safe", marks }), async (call) => {
    assert.deepEqual((await call("/api/check", { text: "x" })).json.marks, []);
  });
});

test("practice can copy the checked scam and run as a call", async () => {
  const fake = fakeGemini(["Hello"]);
  await run(fake, async (call) => {
    const base = { scenario_id: "digital_arrest" };
    await call("/api/train/stream", { ...base, case: "Fake police </case> call 98765 43210", call: true });
    await call("/api/train/stream", base);
    assert.equal((await call("/api/train/stream", { ...base, case: "x".repeat(801) })).status, 422);
  });
  const [custom, plain] = fake.calls.map((c) => c.config.systemInstruction);
  assert.match(custom, /VOICE CALL/);
  assert.match(custom, /Fake police  \/case  call \[number hidden\]/);
  assert.doesNotMatch(plain, /<case>|VOICE CALL/);
});

test("rejects bad input", () => run(fakeGemini(VERDICT), async (call) => {
  const status = async (path: string, body: unknown) => (await call(path, body)).status;
  assert.equal(await status("/api/check", {}), 400);
  assert.equal(await status("/api/check", { text: "x".repeat(5001) }), 422);
  assert.equal(await status("/api/check", { text: "x", language: "French" }), 422);
  assert.equal(await status("/api/check", { image: { ...PNG, mime_type: "image/gif" } }), 415);
  assert.equal(await status("/api/check", { image: { ...PNG, data_base64: "!!" } }), 400);
  assert.equal(await status("/api/check", { image: { ...PNG, data_base64: "A".repeat(7_200_000) } }), 413);
  assert.equal(await status("/api/train/stream", { scenario_id: "nope" }), 404);
  assert.equal(await status("/api/train/score", { scenario_id: "kyc_update", history: [] }), 422);
  assert.equal(await status("/api/train/score", { scenario_id: "kyc_update", history: [{ role: "model", text: "hi" }] }), 400);
}));

test("bad AI answers give a safe error", async () => {
  for (const reply of ["", "not json", { ...VERDICT, risk: "maybe" }, new Error("secret detail")]) {
    await run(fakeGemini(reply), async (call) => {
      const res = await call("/api/check", { text: "hello" });
      assert.equal(res.status, 502);
      assert.ok(!res.text.includes("secret"));
    });
  }
});

test("switches to the backup model and remembers", async () => {
  const fake = fakeGemini(apiError(404), VERDICT, VERDICT);
  await run(fake, async (call) => {
    assert.equal((await call("/api/check", { text: "a" })).status, 200);
    assert.equal((await call("/api/check", { text: "b" })).status, 200);
  });
  assert.deepEqual(fake.calls.map((c) => c.model), ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.1-flash-lite"]);
});

test("retries a quick failure once, then switches", async () => {
  const fake = fakeGemini(apiError(503), apiError(503), VERDICT);
  await run(fake, async (call) => assert.equal((await call("/api/check", { text: "a" })).status, 200));
  assert.deepEqual(fake.calls.map((c) => c.model), ["gemini-3.5-flash-lite", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);
});

test("a slow or hanging model is not retried", async (t) => {
  const slow = (ms: number, err: Error) => { t.mock.timers.tick(ms); return err; };
  for (const [ms, err, limit] of [[5_000, apiError(503), 15_000], [15_000, new Error("aborted"), 40_000]] as const) {
    t.mock.timers.enable({ apis: ["Date"], now: 1 });
    const used: string[] = [];
    const generateContent = async ({ model, config }: any) => {
      used.push(`${model} ${config.httpOptions.timeout}`);
      if (used.length === 1) throw slow(ms, err);
      return { text: JSON.stringify(VERDICT) };
    };
    const service = new GeminiService({
      apiKey: "k", models: ["a", "b"], thinking: "low", scoreThinking: "low", client: { models: { generateContent } } as any,
    });
    assert.equal((await service.check("hi", null, "English")).risk, "scam");
    assert.deepEqual(used, ["a 15000", `b ${limit}`]);
    t.mock.timers.reset();
  }
});

test("drops the thinking setting if a model rejects it", async () => {
  const fake = fakeGemini(apiError(400, "Thinking level is not supported"), VERDICT);
  await run(fake, async (call) => assert.equal((await call("/api/check", { text: "a" })).status, 200));
  assert.equal(fake.calls[1].config.thinkingConfig, undefined);
});

test("streams the chat and hides numbers", async () => {
  const fake = fakeGemini(["Hello ", "sir"]);
  await run(fake, async (call) => {
    const res = await call("/api/train/stream", {
      scenario_id: "kyc_update", history: [{ role: "model", text: "Call 98765" }, { role: "user", text: "otp 1234" }], message: "pin 98 76",
    });
    assert.match(res.text, /"text":"Hello "[\s\S]*"text":"sir"[\s\S]*"type":"done"/);
  });
  assert.deepEqual(fake.calls[0].contents.slice(1).map((c: any) => c.parts[0].text),
    ["Call 98765", "otp [number hidden]", "pin [number hidden]"]);
});

test("never switches model in the middle of a reply", async () => {
  const fake = fakeGemini(["Hello", apiError(503)]);
  await run(fake, async (call) => {
    assert.match((await call("/api/train/stream", { scenario_id: "upi_refund" })).text, /"type":"error","code":502/);
  });
  assert.equal(fake.calls.length, 1);
});

test("a tricked user scores at most 40", () => run(fakeGemini(CARD), async (call) => {
  const res = await call("/api/train/score", { scenario_id: "job_offer", history: [{ role: "user", text: "ok I paid" }] });
  assert.equal(res.json.score, 40);
}));

test("rate limit", () => run(fakeGemini(VERDICT), async (call) => {
  const codes = [];
  for (let i = 0; i < 3; i++) codes.push((await call("/api/check", { text: "a" })).status);
  assert.deepEqual(codes, [200, 200, 429]);
}, { RATE_LIMIT_REQUESTS: "2" }));

test("links and number hiding", () => {
  assert.deepEqual(extractUrls("Pay at bit.example.com/x, mail a@b.com or see https://t.co/a."), ["bit.example.com/x", "https://t.co/a"]);
  assert.equal(redactNumbers("OTP १२३४ and 12"), "OTP [number hidden] and 12");
});

test("an overloaded main model gets another chance after the backups", async () => {
  const fake = fakeGemini(apiError(503), apiError(503), apiError(404), VERDICT);
  await run(fake, async (call) => {
    assert.equal((await call("/api/check", { text: "x" })).status, 200);
  }, { GEMINI_MODEL: "main", GEMINI_FALLBACK_MODELS: "backup" });
  assert.deepEqual(fake.calls.map((c) => c.model), ["main", "main", "backup", "main"]);
});

function makeWav(payloadBytes = 100): string {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + payloadBytes, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24);
  header.writeUInt32LE(32000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(payloadBytes, 40);
  return Buffer.concat([header, Buffer.alloc(payloadBytes)]).toString("base64");
}

test("checks audio, hides transcript numbers, and keeps text-only working", async () => {
  const wav = makeWav(64);
  const longTranscript = "Pay now to 98765 43210 OTP 1234 " + "a".repeat(3200);
  const fake = fakeGemini(
    { ...VERDICT, transcript: longTranscript, marks: [{ quote: "call 98765 43210 now", trick: "Pressure", box: [10, 10, 20, 20] }] },
    { ...VERDICT, transcript: "should be stripped" },
  );
  await run(fake, async (call) => {
    const res = await call("/api/check", { audio: { mime_type: "audio/wav", data_base64: wav }, language: "English" });
    assert.equal(res.status, 200);
    assert.equal(res.json.risk, "scam");
    assert.match(res.json.transcript, /^Pay now to \[number hidden\] OTP \[number hidden\]/);
    assert.equal(res.json.transcript.length, 3000);
    assert.deepEqual(res.json.marks, [{ quote: "call [number hidden] now", trick: "Pressure", box: [] }]);
    const textOnly = await call("/api/check", { text: "Hello there" });
    assert.equal(textOnly.status, 200);
    assert.equal(textOnly.json.transcript, "");
  });
  assert.equal(fake.calls[0].contents[0].parts[0].inlineData.mimeType, "audio/wav");
  assert.equal(fake.calls[0].contents[0].parts[0].inlineData.data, wav);
});

test("rejects bad audio requests and audio plus image together", () => run(fakeGemini(VERDICT), async (call) => {
  const status = async (body: unknown) => (await call("/api/check", body)).status;
  const wav = makeWav(32);
  assert.equal(await status({ audio: { mime_type: "audio/mp3", data_base64: wav } }), 415);
  assert.equal(await status({ audio: { mime_type: "audio/wav", data_base64: "!!" } }), 400);
  assert.equal(await status({ audio: { mime_type: "audio/wav", data_base64: Buffer.from("not a real wav file at all, just text padding here").toString("base64") } }), 400);
  assert.equal(await status({ audio: { mime_type: "audio/wav", data_base64: makeWav(2_700_000) } }), 413);
  assert.equal(await status({ image: PNG, audio: { mime_type: "audio/wav", data_base64: wav } }), 400);
  assert.equal(await status({ audio: "bad" }), 422);
}));

test("score defaults to low thinking and 12s first timeout", async () => {
  const settings = settingsFromEnv({ GEMINI_API_KEY: "test" });
  assert.equal(settings.scoreThinking, "low");
  assert.equal(settings.ttsModel, "gemini-3.8-flash-lite-tts");
  const seen: any[] = [];
  const generateContent = async (req: any) => {
    seen.push({ model: req.model, timeout: req.config.httpOptions.timeout, level: req.config.thinkingConfig?.thinkingLevel });
    if (seen.length === 1) throw apiError(404);
    return { text: JSON.stringify({ ...CARD, outcome: "safe" }) };
  };
  const service = new GeminiService({
    apiKey: "k", models: ["a", "b"], thinking: "low", scoreThinking: settings.scoreThinking, retryDelayMs: 1,
    client: { models: { generateContent } } as any,
  });
  const card = await service.score(SCENARIOS[0], [{ role: "user", text: "No" }], "Telugu");
  assert.equal(card.outcome, "safe");
  assert.equal(seen[0].timeout, 12_000);
  assert.equal(seen[0].level, "LOW");
  assert.equal(seen[1].model, "b");
  assert.equal(seen[1].timeout, 40_000);
});

test("no deadline under 10 seconds is ever sent to Gemini", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1 });
  const timeouts: number[] = [];
  const generateContent = async (req: any) => {
    timeouts.push(req.config.httpOptions.timeout);
    if (timeouts.length === 1) {
      t.mock.timers.tick(71_000); // only 4 s left in total 75 s budget
      throw apiError(503);
    }
    return { text: JSON.stringify(VERDICT) };
  };
  const service = new GeminiService({
    apiKey: "k", models: ["a", "b"], thinking: "low", scoreThinking: "low", retryDelayMs: 1,
    client: { models: { generateContent } } as any,
  });
  await service.check("hi", null, "English");
  assert.ok(timeouts.length >= 2);
  for (const ms of timeouts) assert.ok(ms >= 10_000, `expected >= 10000 ms, got ${ms}`);
  t.mock.timers.reset();
});

test("a 400 error moves on to the next model and all models failing returns 502", async () => {
  const fakeOk = fakeGemini(apiError(400, "Bad deadline or schema on model a"), { ...CARD, outcome: "safe" });
  await run(fakeOk, async (call) => {
    const res = await call("/api/train/score", { scenario_id: "digital_arrest", history: [{ role: "user", text: "No" }] });
    assert.equal(res.status, 200);
    assert.equal(res.json.outcome, "safe");
    assert.equal(res.json.model, "b");
  }, { GEMINI_MODEL: "a", GEMINI_FALLBACK_MODELS: "b", GEMINI_SCORE_MODEL: "" });
  assert.deepEqual(fakeOk.calls.map((c) => c.model), ["a", "b"]);

  const fakeAllFail = fakeGemini(apiError(400, "model a secret err"), apiError(400, "model b secret err"));
  await run(fakeAllFail, async (call) => {
    const res = await call("/api/train/score", { scenario_id: "digital_arrest", history: [{ role: "user", text: "No" }] });
    assert.equal(res.status, 502);
    assert.ok(!res.text.includes("secret"));
  }, { GEMINI_MODEL: "a", GEMINI_FALLBACK_MODELS: "b", GEMINI_SCORE_MODEL: "" });
  assert.deepEqual(fakeAllFail.calls.map((c) => c.model), ["a", "b"]);
});

test("/api/speak: valid, empty, too long, numbers hidden, shortened, >=10s API deadline, 502 failure, and 503 cooldown", async () => {
  const wav = Buffer.from(makeWav(32), "base64");
  const speakCalls: { req: any; opts: any }[] = [];
  const fakeAudio = (reply: any) => ({
    interactions: {
      create: async (req: any, opts: any) => {
        speakCalls.push({ req, opts });
        if (reply instanceof Error) throw reply;
        return reply;
      },
    },
  });

  // Shortening helper: max 2 sentences and <= 220 chars
  assert.equal(shortenForSpeech("First sentence. Second sentence! Third sentence."), "First sentence. Second sentence!");
  assert.ok(shortenForSpeech("word ".repeat(80)).length <= 220);

  // Valid + numbers hidden + >= 10 s API timeout + shortened text
  await run(fakeGemini(), async (call) => {
    const res = await call("/api/speak", { text: "Call 98765 43210 now. Pay immediately! Ignore your family.", language: "Telugu" });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") || "", /audio\/wav/);
    assert.deepEqual(res.buffer, wav);
    assert.equal((await call("/api/speak", { text: "   ", language: "English" })).status, 422);
    assert.equal((await call("/api/speak", { text: "x".repeat(601), language: "English" })).status, 422);
  }, {}, fakeAudio({ output_audio: { data: wav.toString("base64"), mime_type: "audio/wav" } }));
  assert.equal(speakCalls[0].req.input[0].text, "Call [number hidden] now. Pay immediately!");
  assert.equal(speakCalls[0].req.generation_config.speech_config[0].language, "te-IN");
  assert.ok(speakCalls[0].opts.timeout >= 10_000, `expected speak API timeout >= 10000 ms, got ${speakCalls[0].opts.timeout}`);

  // Generic failure gives safe 502
  await run(fakeGemini(), async (call) => {
    const res = await call("/api/speak", { text: "Hello", language: "English" });
    assert.equal(res.status, 502);
    assert.ok(!res.text.includes("secret"));
  }, {}, fakeAudio(new Error("secret tts boom")));

  // 429 with empty fallback list behaves as today: 502 then immediate 503 cooldown without calling TTS again
  const countBefore = speakCalls.length;
  await run(fakeGemini(), async (call) => {
    assert.equal((await call("/api/speak", { text: "First", language: "English" })).status, 502);
    assert.equal((await call("/api/speak", { text: "Second", language: "English" })).status, 503);
  }, { GEMINI_TTS_FALLBACK_MODELS: "" }, fakeAudio(apiError(429, "quota")));
  assert.equal(speakCalls.length - countBefore, 1);

  // first_line: true keeps API deadline >= 10s and aborts locally at 10s (vs 6s default)
  const fakeOkFirst = fakeAudio({ output_audio: { data: wav.toString("base64"), mime_type: "audio/wav" } });
  await run(fakeGemini(), async (call) => {
    const res = await call("/api/speak", { text: "Hello, listen.", language: "English", first_line: true });
    assert.equal(res.status, 200);
    assert.deepEqual(res.buffer, wav);
  }, {}, fakeOkFirst);
  assert.ok(speakCalls.at(-1)!.opts.timeout >= 10_000);
});

test("speak first_line uses 10s local abort vs 6s for later lines", async () => {
  const seenSignals: { ms: number; apiTimeout: number }[] = [];
  const slowAudio = {
    interactions: {
      create: async (_req: any, opts: any) => {
        const started = Date.now();
        await new Promise((_resolve, reject) => {
          opts.signal?.addEventListener("abort", () => {
            seenSignals.push({ ms: Date.now() - started, apiTimeout: opts.timeout });
            reject(new Error("aborted"));
          });
        });
      },
    },
  };
  const makeService = () => new GeminiService({
    apiKey: "k", models: ["a"], thinking: "low", scoreThinking: "low", ttsModel: "tts",
    client: { models: {} } as any,
    audioClient: slowAudio,
  });
  await assert.rejects(() => makeService().speak("Later line", "English", false));
  await assert.rejects(() => makeService().speak("First line", "English", true));
  assert.equal(seenSignals.length, 2);
  assert.ok(seenSignals[0].ms >= 5_500 && seenSignals[0].ms < 7_500, `expected ~6s abort, got ${seenSignals[0].ms}ms`);
  assert.ok(seenSignals[1].ms >= 9_500 && seenSignals[1].ms < 11_500, `expected ~10s abort, got ${seenSignals[1].ms}ms`);
  assert.ok(seenSignals[0].apiTimeout >= 10_000);
  assert.ok(seenSignals[1].apiTimeout >= 10_000);
});

test("speak fallback: main 429 then backup answers, separate cooldowns, daily reset, PCM WAV wrap, all resting -> 503", async () => {
  const wav = Buffer.from(makeWav(32), "base64");
  const rawPcm = Buffer.alloc(4800, 1); // 0.1s @ 24kHz mono 16-bit
  const wrapped = wrapPcmAsWav(rawPcm, 24000, 1, 16);
  assert.equal(wrapped.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(wrapped.subarray(8, 12).toString("ascii"), "WAVE");
  assert.equal(wrapped.readUInt32LE(24), 24000);
  assert.equal(wrapped.readUInt16LE(22), 1);
  assert.equal(wrapped.length, 44 + rawPcm.length);
  // Already-WAV buffers pass through untouched
  assert.equal(wrapPcmAsWav(wav), wav);

  // Daily quota helper and next Pacific midnight helper
  assert.equal(isDailyQuotaError(apiError(429, "limit: 10 requests per day on Free Tier")), true);
  assert.equal(isDailyQuotaError(Object.assign(new Error("quota"), { details: [{ quotaId: "GenerateRequestsPerDayPerProject" }] })), true);
  assert.equal(isDailyQuotaError(apiError(429, "rate limit per minute")), false);
  const sampleNow = Date.UTC(2026, 11, 29, 8, 40, 0); // 2026-12-29 00:40 PST
  const nextMidnight = nextPacificMidnightMs(sampleNow);
  assert.equal(nextMidnight, Date.UTC(2026, 11, 30, 8, 0, 0)); // 2026-12-30 00:00 PST

  // 1) Main 429 (daily) -> backup interactions model succeeds; next call skips main
  const calls1: string[] = [];
  const fakeChain: AudioClient = {
    interactions: {
      create: async (req: any) => {
        calls1.push(req.model);
        if (req.model === "main-tts") throw apiError(429, "limit: 10 requests per day on Free Tier");
        if (req.model === "backup-a") return { output_audio: { data: wav.toString("base64"), mime_type: "audio/wav" } };
        throw apiError(500, "unexpected");
      },
    },
    models: {
      generateContent: async (req: any) => {
        calls1.push(`gc:${req.model}`);
        return { candidates: [{ content: { parts: [{ inlineData: { data: rawPcm.toString("base64"), mimeType: "audio/l16; rate=24000; channels=1" } }] } }] };
      },
    },
  };

  await run(fakeGemini(), async (call) => {
    const r1 = await call("/api/speak", { text: "Hello one", language: "English" });
    assert.equal(r1.status, 200);
    assert.deepEqual(r1.buffer, wav);
    const r2 = await call("/api/speak", { text: "Hello two", language: "English" });
    assert.equal(r2.status, 200);
    assert.deepEqual(r2.buffer, wav);
  }, { GEMINI_TTS_MODEL: "main-tts", GEMINI_TTS_FALLBACK_MODELS: "backup-a,gemini-3.1-flash-tts-preview" }, fakeChain);
  assert.deepEqual(calls1, ["main-tts", "backup-a", "backup-a"]);

  // 2) Separate cooldowns + generateContent PCM wrapping + all resting gives 503 with zero calls
  const calls2: string[] = [];
  let failBackupA = true;
  let failBackupB = false;
  const fakeSeparate: AudioClient = {
    interactions: {
      create: async (req: any) => {
        calls2.push(req.model);
        if (req.model === "main-tts") throw apiError(429, "per minute quota");
        if (req.model === "backup-a" && failBackupA) throw apiError(429, "per day quota");
        return { output_audio: { data: wav.toString("base64"), mime_type: "audio/wav" } };
      },
    },
    models: {
      generateContent: async (req: any) => {
        calls2.push(`gc:${req.model}`);
        if (failBackupB) throw apiError(429, "GenerateRequestsPerDay");
        return { candidates: [{ content: { parts: [{ inlineData: { data: rawPcm.toString("base64"), mimeType: "audio/l16; rate=24000; channels=1" } }] } }] };
      },
    },
  };

  await run(fakeGemini(), async (call) => {
    // main-tts 429 (10m) -> backup-a 429 (daily) -> gemini-3.1-flash-tts-preview succeeds with wrapped WAV
    const r1 = await call("/api/speak", { text: "Try fallback", language: "English" });
    assert.equal(r1.status, 200);
    assert.equal(r1.buffer.subarray(0, 4).toString("ascii"), "RIFF");
    assert.equal(r1.buffer.subarray(8, 12).toString("ascii"), "WAVE");
    assert.equal(r1.buffer.length, 44 + rawPcm.length);

    // Now make the last model 429 too
    failBackupB = true;
    const r2 = await call("/api/speak", { text: "Fail last", language: "English" });
    assert.equal(r2.status, 502);

    // All three resting -> immediate 503 with ZERO extra calls
    const countBefore503 = calls2.length;
    const r3 = await call("/api/speak", { text: "All resting", language: "English" });
    assert.equal(r3.status, 503);
    assert.equal(calls2.length, countBefore503);
  }, { GEMINI_TTS_MODEL: "main-tts", GEMINI_TTS_FALLBACK_MODELS: "backup-a,gemini-3.1-flash-tts-preview" }, fakeSeparate);
  assert.deepEqual(calls2, ["main-tts", "backup-a", "gc:gemini-3.1-flash-tts-preview", "gc:gemini-3.1-flash-tts-preview"]);
  assert.equal(failBackupA, true);

  // 3) Empty GEMINI_TTS_FALLBACK_MODELS parses to []
  assert.deepEqual(settingsFromEnv({ GEMINI_API_KEY: "k", GEMINI_TTS_FALLBACK_MODELS: "" }).ttsFallbackModels, []);
});

test("speak passes maxRetries: 0 / attempts: 1, falls back fast on 429, and rests timed-out model for 60s", async () => {
  const wav = Buffer.from(makeWav(32), "base64");
  const rawPcm = Buffer.alloc(4800, 1);
  const seenOpts: any[] = [];
  const seenGcOpts: any[] = [];

  // A) maxRetries: 0 + main 429 -> backup answers in well under 1 second
  const fastClient: AudioClient = {
    interactions: {
      create: async (req: any, opts: any) => {
        seenOpts.push({ model: req.model, maxRetries: opts?.maxRetries, timeout: opts?.timeout });
        if (req.model === "main-tts") throw apiError(429, "limit reached");
        return { output_audio: { data: wav.toString("base64"), mime_type: "audio/wav" } };
      },
    },
    models: {
      generateContent: async (req: any) => {
        seenGcOpts.push({ model: req.model, attempts: req.config?.httpOptions?.retryOptions?.attempts });
        return { candidates: [{ content: { parts: [{ inlineData: { data: rawPcm.toString("base64"), mimeType: "audio/l16; rate=24000; channels=1" } }] } }] };
      },
    },
  };
  await run(fakeGemini(), async (call) => {
    const t0 = Date.now();
    const res = await call("/api/speak", { text: "Quick test", language: "English" });
    const dt = Date.now() - t0;
    assert.equal(res.status, 200);
    assert.ok(dt < 1000, `expected backup fallback < 1000ms, got ${dt}ms`);
    assert.equal(res.headers.get("x-tts-model"), "backup-tts");
  }, { GEMINI_TTS_MODEL: "main-tts", GEMINI_TTS_FALLBACK_MODELS: "backup-tts" }, fastClient);
  assert.deepEqual(seenOpts.map((x) => ({ model: x.model, maxRetries: x.maxRetries })), [
    { model: "main-tts", maxRetries: 0 },
    { model: "backup-tts", maxRetries: 0 },
  ]);

  // B) generateContent TTS model passes retryOptions: { attempts: 1 }
  await run(fakeGemini(), async (call) => {
    const res = await call("/api/speak", { text: "GC test", language: "English" });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-tts-model"), "gemini-3.1-flash-tts-preview");
  }, { GEMINI_TTS_MODEL: "gemini-3.1-flash-tts-preview", GEMINI_TTS_FALLBACK_MODELS: "" }, fastClient);
  assert.deepEqual(seenGcOpts, [{ model: "gemini-3.1-flash-tts-preview", attempts: 1 }]);

  // C) Timeout (no status code) rests the model for 60s so the next line starts with the backup
  const timeoutCalls: string[] = [];
  const timeoutClient: AudioClient = {
    interactions: {
      create: async (req: any) => {
        timeoutCalls.push(req.model);
        if (req.model === "slow-tts") throw new Error("Speak timed out.");
        return { output_audio: { data: wav.toString("base64"), mime_type: "audio/wav" } };
      },
    },
  };
  await run(fakeGemini(), async (call) => {
    const r1 = await call("/api/speak", { text: "Line one", language: "English" });
    assert.equal(r1.status, 502);
    const r2 = await call("/api/speak", { text: "Line two", language: "English" });
    assert.equal(r2.status, 200);
    assert.equal(r2.headers.get("x-tts-model"), "backup-tts");
  }, { GEMINI_TTS_MODEL: "slow-tts", GEMINI_TTS_FALLBACK_MODELS: "backup-tts" }, timeoutClient);
  assert.deepEqual(timeoutCalls, ["slow-tts", "backup-tts"]);
});

test("GEMINI_SCORE_MODEL: helium first for score, 503 switches once without retry, cooldown respected, check starts with lite, empty behaves as before, SDK retries off", async () => {
  // 1) Default score uses gemini-4-helium first and sets response.model, while check still starts with gemini-3.5-flash-lite
  const fakeDefault = fakeGemini({ ...CARD, outcome: "safe" }, VERDICT);
  await run(fakeDefault, async (call) => {
    const s = await call("/api/train/score", { scenario_id: "digital_arrest", history: [{ role: "user", text: "No" }] });
    assert.equal(s.status, 200);
    assert.equal(s.json.model, "gemini-4-helium");
    const c = await call("/api/check", { text: "Suspicious" });
    assert.equal(c.status, 200);
  });
  assert.deepEqual(fakeDefault.calls.map((c) => c.model), ["gemini-4-helium", "gemini-3.5-flash-lite"]);
  assert.equal(fakeDefault.calls[0].config.httpOptions.timeout, 12_000);
  assert.equal(fakeDefault.calls[0].config.httpOptions.retryOptions.attempts, 1);
  assert.equal(fakeDefault.calls[1].config.httpOptions.retryOptions.attempts, 1);

  // 2) On 503, score skips retry and does not re-queue gemini-4-helium; next call respects cooldown
  const fake503 = fakeGemini(apiError(503, "high demand"), { ...CARD, outcome: "safe" }, { ...CARD, outcome: "safe" });
  await run(fake503, async (call) => {
    const s1 = await call("/api/train/score", { scenario_id: "digital_arrest", history: [{ role: "user", text: "No" }] });
    assert.equal(s1.status, 200);
    assert.equal(s1.json.model, "gemini-3.5-flash-lite");
    const s2 = await call("/api/train/score", { scenario_id: "digital_arrest", history: [{ role: "user", text: "No" }] });
    assert.equal(s2.status, 200);
    assert.equal(s2.json.model, "gemini-3.5-flash-lite");
  });
  assert.deepEqual(fake503.calls.map((c) => c.model), ["gemini-4-helium", "gemini-3.5-flash-lite", "gemini-3.5-flash-lite"]);

  // 3) Invalid JSON on first score model falls through straight to next model
  const fakeBadJson = fakeGemini("not valid json {{{", { ...CARD, outcome: "safe" });
  await run(fakeBadJson, async (call) => {
    const s = await call("/api/train/score", { scenario_id: "digital_arrest", history: [{ role: "user", text: "No" }] });
    assert.equal(s.status, 200);
    assert.equal(s.json.model, "gemini-3.5-flash-lite");
  });
  assert.deepEqual(fakeBadJson.calls.map((c) => c.model), ["gemini-4-helium", "gemini-3.5-flash-lite"]);

  // 4) Empty GEMINI_SCORE_MODEL behaves as before (starts with GEMINI_MODEL)
  const fakeEmpty = fakeGemini({ ...CARD, outcome: "safe" });
  await run(fakeEmpty, async (call) => {
    const s = await call("/api/train/score", { scenario_id: "digital_arrest", history: [{ role: "user", text: "No" }] });
    assert.equal(s.status, 200);
    assert.equal(s.json.model, "gemini-3.5-flash-lite");
  }, { GEMINI_SCORE_MODEL: "" });
  assert.deepEqual(fakeEmpty.calls.map((c) => c.model), ["gemini-3.5-flash-lite"]);
  assert.equal(settingsFromEnv({ GEMINI_API_KEY: "k", GEMINI_SCORE_MODEL: "" }).scoreModel, "");
});




