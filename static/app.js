// Nazar front end. All text from the server is inserted with textContent (no HTML injection).
const $ = (id) => document.getElementById(id);
const all = (selector) => document.querySelectorAll(selector);
const I18N = window.NAZAR_I18N;
const LANG_KEY = "nazar.language", SIZE_KEY = "nazar.largeText", BEST_KEY = "nazar.best", WARMUP_KEY = "nazar.warmupBest";
const REDUCED = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* storage unavailable */ } },
};
let currentLang = I18N[store.get(LANG_KEY)] ? store.get(LANG_KEY) : "English";
let modelName = "";
let largeText = store.get(SIZE_KEY) === "true";

// ---------------- language & text size ----------------
function lang() { return currentLang; }
function dict() { return I18N[lang()] || I18N.English; }
function t(key, vars = {}) {
  let s = dict()[key] ?? I18N.English[key] ?? key;
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}
function scenarioText(s) {
  const tr = dict().scenarios?.[s.id];
  return tr ? { title: tr[0], teaser: tr[1] } : { title: s.title, teaser: s.teaser };
}

function applyTextSize() {
  document.documentElement.classList.toggle("large-text", largeText);
  $("size-toggle").setAttribute("aria-pressed", String(largeText));
}

function applyLanguage() {
  document.documentElement.lang = dict().htmlLang;
  for (const btn of all(".lang-btn")) btn.setAttribute("aria-pressed", String(btn.dataset.lang === currentLang));
  for (const node of all("[data-i18n]")) node.textContent = t(node.dataset.i18n);
  for (const node of all("[data-i18n-placeholder]")) node.placeholder = t(node.dataset.i18nPlaceholder);
  for (const node of all("[data-i18n-label]")) node.setAttribute("aria-label", t(node.dataset.i18nLabel));
  $("mic-btn").setAttribute("aria-label", t("speak"));
  $("record-btn").setAttribute("aria-label", t("record"));
  $("stop-record").setAttribute("aria-label", t("stop_recording"));
  stopSpeaking();
  renderSamples();
  renderFooter();
  renderScenarios();
  renderHelp();
  if (lastVerdict) renderVerdict(lastVerdict);
  if (current) renderChatHead();
  if (warmupState.active) renderWarmupCard();
  if (pendingAudio?.cut) {
    $("audio-note").textContent = t("audio_cut");
    $("audio-note").hidden = false;
  }
  for (const node of all(".bubble.model .who")) node.textContent = t("who_scammer");
  for (const node of all(".bubble.user .who")) node.textContent = t("who_you");
  for (const btn of all(".bubble-listen")) btn.textContent = t("listen");
  if (lastScore) renderScore(lastScore);
  updateHero();
}

function renderFooter() {
  const parts = t("footer").split(/(\{helpline\}|\{portal\})/);
  $("footer-help").replaceChildren(...parts.map((p) => {
    if (p === "{helpline}") return el("a", { href: "tel:1930" }, el("b", {}, "1930"));
    if (p === "{portal}") return portalLink();
    return p;
  }));
  if (modelName) $("model-name").textContent = t("powered", { model: modelName });
}
const portalLink = () => el("a", { href: "https://cybercrime.gov.in", target: "_blank", rel: "noopener" }, "cybercrime.gov.in");

for (const btn of all(".lang-btn")) {
  btn.addEventListener("click", () => {
    if (btn.dataset.lang === currentLang) return;
    currentLang = btn.dataset.lang;
    store.set(LANG_KEY, currentLang);
    applyLanguage();
  });
}
$("size-toggle").addEventListener("click", () => {
  largeText = !largeText;
  store.set(SIZE_KEY, String(largeText));
  applyTextSize();
});

// ---------------- the eye: alive, calm, responsive ----------------
let checking = false;
let prevHeroState = "idle";
let rippleTimer = null;

function triggerHeroRipple(state) {
  if (REDUCED() || !["scam", "suspicious", "safe"].includes(state)) return;
  const ripple = $("hero-ripple");
  const eye = $("eye").getBoundingClientRect();
  const hero = document.querySelector(".hero").getBoundingClientRect();
  const cx = eye.left - hero.left + eye.width / 2;
  const cy = eye.top - hero.top + eye.height / 2;
  ripple.style.setProperty("--rx", `${cx}px`);
  ripple.style.setProperty("--ry", `${cy}px`);
  ripple.dataset.color = state;
  ripple.classList.remove("expand");
  void ripple.offsetWidth;
  ripple.classList.add("expand");
  clearTimeout(rippleTimer);
  rippleTimer = setTimeout(() => ripple.classList.remove("expand"), 520);
}

function updateHero() {
  let state = "idle", title = t("hero_idle"), sub = t("hero_idle_sub");
  if (view === "help") [state, title, sub] = ["help", t("hero_help"), t("hero_help_sub")];
  else if (view === "train") {
    [state, title, sub] = ["train", t("hero_train"), t("hero_train_sub")];
    if (warmupState.active && warmupState.feedback) {
      const f = warmupState.feedback;
      state = f.trap ? "scam" : "safe";
      title = t(f.titleKey);
      sub = f.reason;
    } else if (lastScore) {
      state = { safe: "safe", tricked: "scam", unfinished: "suspicious" }[lastScore.outcome];
      title = t(`outcome_${lastScore.outcome}`);
      sub = lastScore.summary;
    }
  } else if (checking) [state, title, sub] = ["scanning", t("hero_scanning"), t("hero_scanning_sub")];
  else if (lastVerdict) {
    state = lastVerdict.risk;
    title = t(`word_${state}`);
    sub = `${lastVerdict.scam_type}. ${lastVerdict.summary}`;
  }
  const changedToResult = state !== prevHeroState && ["scam", "suspicious", "safe"].includes(state);
  prevHeroState = state;
  document.body.dataset.state = state;
  $("hero-title").textContent = title;
  $("hero-sub").textContent = sub;
  if (changedToResult) triggerHeroRipple(state);
  if (state !== "idle" && state !== "train") $("iris").style.transform = "";
}

function lookAt(x, y) {
  if (!["idle", "train"].includes(document.body.dataset.state)) return;
  const r = $("eye").getBoundingClientRect();
  if (!r.width) return;
  const dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2);
  const far = Math.hypot(dx, dy) || 1;
  const nx = (dx / far) * Math.min(1, far / 160);
  const ny = (dy / far) * Math.min(1, far / 160);
  $("iris").style.transform = `translate(${nx * 12.5}px, ${ny * 5.2}px)`;
}
function lookAtElement(node) {
  if (!node) return;
  const r = node.getBoundingClientRect();
  if (r.width) lookAt(r.left + r.width / 2, r.top + Math.min(r.height / 2, 60));
}
document.addEventListener("pointermove", (e) => lookAt(e.clientX, e.clientY), { passive: true });
document.addEventListener("pointerdown", (e) => lookAt(e.clientX, e.clientY), { passive: true });
$("check-text").addEventListener("focus", () => lookAtElement($("drop")));
$("drop").addEventListener("focusin", (e) => { if (e.target !== $("check-text")) lookAtElement($("drop")); });

// Occasional natural blink in idle/train state
let blinkTimer = null;
function scheduleBlink() {
  clearTimeout(blinkTimer);
  blinkTimer = setTimeout(() => {
    if (!REDUCED() && ["idle", "train"].includes(document.body.dataset.state) && !document.hidden) {
      $("eye").classList.add("blink");
      setTimeout(() => $("eye").classList.remove("blink"), 190);
    }
    scheduleBlink();
  }, 3600 + Math.random() * 3400);
}
scheduleBlink();

let toastTimer;
function toast(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, 4200);
}

// ---------------- helpers ----------------
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c != null) node.append(c);
  return node;
}

function httpError(status, detail) {
  if (status === 429) return new Error(t("error_429"));
  if (status === 502 || status === 503) return new Error(t("error_502"));
  return new Error(typeof detail === "string" ? detail : t("generic_error"));
}

function errorMessage(err) {
  if (err && err.name === "TypeError") return t("error_network");
  return err?.message || t("generic_error");
}

async function postJSON(url, body) {
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new Error(errorMessage(err));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw httpError(res.status, data.detail);
  return data;
}

// ---------------- read aloud & real Gemini voice for practice calls ----------------
let speakingBtn = null;
let callAudioCtx = null, callAudioSource = null, callAudioAbort = null, callAudioRaf = null, callAudioSeq = 0;

function unlockCallAudio() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!callAudioCtx || callAudioCtx.state === "closed") callAudioCtx = new AudioCtx();
    if (callAudioCtx.state === "suspended") callAudioCtx.resume().catch(() => {});
  } catch { /* ignore */ }
}

function stopCallAudio() {
  callAudioSeq += 1;
  if (callAudioAbort) { callAudioAbort.abort(); callAudioAbort = null; }
  if (callAudioRaf) { cancelAnimationFrame(callAudioRaf); callAudioRaf = null; }
  if (callAudioSource) {
    try { callAudioSource.onended = null; callAudioSource.stop(); } catch { /* ignore */ }
    callAudioSource = null;
  }
  const wave = $("call-wave");
  if (wave) wave.classList.remove("live");
  setCallWave(false);
}

function stopSpeaking() {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  if (speakingBtn) speakingBtn.textContent = t("listen");
  speakingBtn = null;
  stopCallAudio();
}
function setCallWave(on, live = false) {
  const wave = $("call-wave");
  if (!wave) return;
  wave.hidden = !(on && current?.call && !$("train-chat").hidden);
  wave.classList.toggle("active", on);
  wave.classList.toggle("live", on && live);
  if (!on) {
    for (const bar of all("#call-wave .wave-bars i")) bar.style.transform = "";
  }
}

async function speakCallLine(rawText) {
  const clean = (rawText || "").replace(/\[[^\]]*\]/g, "").trim().slice(0, 600);
  if (!clean || !current?.call) return;
  stopSpeaking();
  const seq = callAudioSeq;
  const ac = new AbortController();
  callAudioAbort = ac;
  const timer = setTimeout(() => ac.abort(), 9200);
  const fallbackToBrowser = () => {
    if (seq !== callAudioSeq || !current?.call) return;
    const ok = say(clean, {
      rate: 1.05,
      onstart: () => { if (seq === callAudioSeq) setCallWave(true, false); },
      onend: () => { if (seq === callAudioSeq) setCallWave(false, false); },
    });
    if (!ok) toast(t("no_voice_call"));
  };
  try {
    const res = await fetch("/api/speak", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: clean, language: lang() }),
      signal: ac.signal,
    });
    if (seq !== callAudioSeq || !current?.call) return;
    if (!res.ok) return fallbackToBrowser();
    const buf = await res.arrayBuffer();
    if (seq !== callAudioSeq || !current?.call) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return fallbackToBrowser();
    if (!callAudioCtx || callAudioCtx.state === "closed") callAudioCtx = new AudioCtx();
    if (callAudioCtx.state === "suspended") await callAudioCtx.resume().catch(() => {});
    const decoded = await callAudioCtx.decodeAudioData(buf);
    if (seq !== callAudioSeq || !current?.call) return;
    const src = callAudioCtx.createBufferSource();
    src.buffer = decoded;
    const analyser = callAudioCtx.createAnalyser();
    analyser.fftSize = 64;
    src.connect(analyser);
    analyser.connect(callAudioCtx.destination);
    callAudioSource = src;
    setCallWave(true, true);
    const bins = new Uint8Array(analyser.frequencyBinCount);
    const bars = [...all("#call-wave .wave-bars i")];
    const tick = () => {
      if (seq !== callAudioSeq || !callAudioSource) return;
      analyser.getByteFrequencyData(bins);
      for (let i = 0; i < bars.length; i++) {
        const v = (bins[i % bins.length] || 0) / 255;
        bars[i].style.transform = `scaleY(${Math.max(0.18, v).toFixed(2)})`;
      }
      callAudioRaf = requestAnimationFrame(tick);
    };
    src.onended = () => {
      if (seq !== callAudioSeq) return;
      callAudioSource = null;
      if (callAudioRaf) { cancelAnimationFrame(callAudioRaf); callAudioRaf = null; }
      setCallWave(false, false);
    };
    src.start(0);
    tick();
  } catch {
    fallbackToBrowser();
  } finally {
    clearTimeout(timer);
    if (callAudioAbort === ac) callAudioAbort = null;
  }
}
function findVoice() {
  if (!("speechSynthesis" in window)) return null;
  const code = dict().speechLang;
  const tag = (v) => v.lang.replace("_", "-").toLowerCase();
  const voices = speechSynthesis.getVoices();
  return voices.find((v) => tag(v) === code.toLowerCase()) || voices.find((v) => tag(v).startsWith(code.slice(0, 2))) || null;
}
function say(text, { rate = 0.95, onstart = () => {}, onend = () => {} } = {}) {
  const voice = findVoice();
  if (!voice) return false;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = dict().speechLang;
  u.voice = voice;
  u.rate = rate;
  u.onstart = onstart;
  u.onend = u.onerror = onend;
  speechSynthesis.speak(u);
  return true;
}
function speak(text, btn) {
  if (speakingBtn === btn) return stopSpeaking();
  stopSpeaking();
  if (!say(text, { onend: () => { if (speakingBtn === btn) stopSpeaking(); } })) return toast(t("no_voice"));
  speakingBtn = btn;
  btn.textContent = t("stop");
}
if ("speechSynthesis" in window) speechSynthesis.getVoices();
function listenButton(getText, cls = "ghost") {
  const btn = el("button", { class: cls, type: "button" }, t("listen"));
  btn.addEventListener("click", () => speak(getText(), btn));
  return btn;
}

// ---------------- tabs ----------------
let view = "check";
function showView(name) {
  if (name !== "check") stopRecording();
  if (name !== "train" && warmupState.active) closeWarmup(false);
  view = name;
  for (const btn of all(".tabs button")) btn.setAttribute("aria-selected", String(btn.dataset.view === name));
  for (const id of ["check", "train", "help"]) $(`view-${id}`).hidden = id !== name;
  stopSpeaking();
  $("toast").hidden = true;
  updateHero();
  window.scrollTo({ top: 0 });
}
for (const btn of all(".tabs button")) btn.addEventListener("click", () => showView(btn.dataset.view));

// ---------------- CHECK (text, screenshot, voice note, recording) ----------------
let pendingImage = null; // {mime_type, data_base64, url}
let pendingAudio = null; // {mime_type: "audio/wav", data_base64, url, cut, duration}
let lastVerdict = null;
let checked = { text: "", image: null, audio: false };
const MAX_UPLOAD = 4 * 1024 * 1024;
const MAX_AUDIO_BYTES = Math.floor(2.5 * 1024 * 1024);
const MAX_AUDIO_SECONDS = 60;
const TARGET_SAMPLE_RATE = 16000;

function shrinkImage(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.80));
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function setImage(file) {
  if (!file) return Promise.resolve();
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { toast(t("image_only")); return Promise.resolve(); }
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = async () => {
      let url = reader.result;
      if (file.size > 400 * 1024) url = (await shrinkImage(url)) || url;
      const [head, data] = url.split(",");
      if (data.length * 0.75 > MAX_UPLOAD) { toast(t("image_big")); return resolve(); }
      if (pendingAudio) { clearAudio(); toast(t("image_with_audio")); }
      stopRecording();
      pendingImage = { mime_type: head.slice(5, head.indexOf(";")), data_base64: data, url };
      $("drop-img").src = url;
      $("preview-wrap").hidden = false;
      resolve();
    };
    reader.readAsDataURL(file);
  });
}
function clearImage() {
  pendingImage = null;
  $("file").value = "";
  $("preview-wrap").hidden = true;
}

// ---------- audio encoding: decodeAudioData -> OfflineAudioContext 16 kHz mono -> 16-bit PCM WAV ----------
function bytesToBase64(bytes) {
  let out = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(out);
}
function encodeWav16kMono(samples, sampleRate = TARGET_SAMPLE_RATE) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buffer);
}
async function decodeToWav16k(arrayBuffer) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) throw new Error(t("audio_invalid"));
  const ctx = new AudioCtx();
  let decoded;
  try {
    decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    ctx.close().catch(() => {});
  }
  const cut = decoded.duration > MAX_AUDIO_SECONDS;
  const duration = Math.min(decoded.duration, MAX_AUDIO_SECONDS);
  const targetLen = Math.max(1, Math.floor(duration * TARGET_SAMPLE_RATE));
  const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OfflineCtx) throw new Error(t("audio_invalid"));
  const offline = new OfflineCtx(1, targetLen, TARGET_SAMPLE_RATE);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start(0, 0, duration);
  const rendered = await offline.startRendering();
  const wavBytes = encodeWav16kMono(rendered.getChannelData(0), TARGET_SAMPLE_RATE);
  if (wavBytes.length > MAX_AUDIO_BYTES) throw new Error(t("audio_big"));
  return { wavBytes, cut, duration };
}

function setPendingWav(wavBytes, { cut = false, duration = 0 } = {}) {
  if (wavBytes.length > MAX_AUDIO_BYTES) { toast(t("audio_big")); return; }
  if (pendingImage) { clearImage(); toast(t("audio_with_image")); }
  if (pendingAudio?.url) URL.revokeObjectURL(pendingAudio.url);
  const blob = new Blob([wavBytes], { type: "audio/wav" });
  const url = URL.createObjectURL(blob);
  pendingAudio = { mime_type: "audio/wav", data_base64: bytesToBase64(wavBytes), url, cut, duration };
  $("audio-player").src = url;
  $("audio-note").textContent = cut ? t("audio_cut") : "";
  $("audio-note").hidden = !cut;
  $("audio-wrap").hidden = false;
  if (cut) toast(t("audio_cut"));
}

async function setAudioFile(file) {
  if (!file) return;
  stopRecording();
  try {
    const buf = await file.arrayBuffer();
    const { wavBytes, cut, duration } = await decodeToWav16k(buf);
    setPendingWav(wavBytes, { cut, duration });
  } catch (err) {
    toast(err?.message || t("audio_invalid"));
  }
}

function clearAudio() {
  if (pendingAudio?.url) URL.revokeObjectURL(pendingAudio.url);
  pendingAudio = null;
  $("audio-file").value = "";
  $("audio-player").pause();
  $("audio-player").removeAttribute("src");
  $("audio-player").load();
  $("audio-note").hidden = true;
  $("audio-wrap").hidden = true;
}

// ---------- live microphone recording ----------
const CAN_RECORD = Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
$("record-btn").hidden = !CAN_RECORD;
let recorder = null, recStream = null, recChunks = [], recTimer = null, recAudioCtx = null, recRaf = null;

function stopRecording() {
  if (recRaf) cancelAnimationFrame(recRaf);
  recRaf = null;
  clearInterval(recTimer);
  recTimer = null;
  if (recorder && recorder.state !== "inactive") {
    try { recorder.stop(); } catch { /* ignore */ }
  }
  if (recStream) {
    for (const track of recStream.getTracks()) track.stop();
    recStream = null;
  }
  if (recAudioCtx) {
    recAudioCtx.close().catch(() => {});
    recAudioCtx = null;
  }
  recorder = null;
  $("record-wrap").hidden = true;
  $("record-btn").disabled = false;
}

async function startRecording() {
  if (!CAN_RECORD || recorder) return;
  if (pendingImage) { clearImage(); toast(t("audio_with_image")); }
  clearAudio();
  stopSpeaking();
  $("record-btn").disabled = true;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    $("record-btn").disabled = false;
    toast(err?.name === "NotAllowedError" ? t("mic_denied") : t("audio_failed"));
    return;
  }
  recStream = stream;
  recChunks = [];
  let mr;
  try {
    mr = new MediaRecorder(stream);
  } catch {
    stopRecording();
    toast(t("audio_failed"));
    return;
  }
  recorder = mr;
  mr.ondataavailable = (e) => { if (e.data && e.data.size) recChunks.push(e.data); };
  mr.onstop = async () => {
    const chunks = recChunks;
    recChunks = [];
    const blob = new Blob(chunks, { type: mr.mimeType || "audio/webm" });
    if (!blob.size) return;
    try {
      const buf = await blob.arrayBuffer();
      const { wavBytes, cut, duration } = await decodeToWav16k(buf);
      setPendingWav(wavBytes, { cut, duration });
    } catch {
      toast(t("audio_invalid"));
    }
  };
  mr.start();
  $("record-wrap").hidden = false;
  const started = Date.now();
  $("record-timer").textContent = "0:00";
  recTimer = setInterval(() => {
    const sec = Math.min(MAX_AUDIO_SECONDS, Math.floor((Date.now() - started) / 1000));
    $("record-timer").textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    if (sec >= MAX_AUDIO_SECONDS) stopRecording();
  }, 250);

  // Live level bars using transform: scaleY
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    recAudioCtx = new AudioCtx();
    const src = recAudioCtx.createMediaStreamSource(stream);
    const analyser = recAudioCtx.createAnalyser();
    analyser.fftSize = 64;
    src.connect(analyser);
    const bins = new Uint8Array(analyser.frequencyBinCount);
    const bars = [...all("#level-bars i")];
    const tick = () => {
      analyser.getByteFrequencyData(bins);
      for (let i = 0; i < bars.length; i++) {
        const v = (bins[i % bins.length] || 0) / 255;
        bars[i].style.transform = `scaleY(${Math.max(0.16, v).toFixed(2)})`;
      }
      recRaf = requestAnimationFrame(tick);
    };
    tick();
  } catch { /* fallback: CSS idle pulse only */ }
}

const syncClear = () => { $("clear-text").hidden = !$("check-text").value; };
$("check-text").addEventListener("input", syncClear);
$("clear-text").addEventListener("click", () => { $("check-text").value = ""; syncClear(); $("check-text").focus(); });
$("file").addEventListener("change", () => setImage($("file").files[0]));
$("audio-file").addEventListener("change", () => setAudioFile($("audio-file").files[0]));
$("remove-image").addEventListener("click", clearImage);
$("remove-audio").addEventListener("click", clearAudio);
$("record-btn").addEventListener("click", startRecording);
$("stop-record").addEventListener("click", stopRecording);
$("paste-btn").addEventListener("click", async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (!text) throw new Error("empty");
    $("check-text").value = text.slice(0, 5000);
    syncClear();
  } catch {
    $("check-text").focus();
    toast(t("paste_blocked"));
  }
});
const drop = $("drop");
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  drop.classList.remove("over");
  const file = e.dataTransfer.files[0];
  if (file?.type?.startsWith("audio/")) setAudioFile(file);
  else setImage(file);
});
document.addEventListener("paste", (e) => {
  if (view !== "check") return;
  const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
  if (item) setImage(item.getAsFile());
});

function renderSamples() {
  const photo = el("button", { class: "chip", type: "button", onclick: async () => {
    const blob = await fetch("/static/samples/police-whatsapp.jpg").then((r) => r.blob()).catch(() => null);
    if (!blob) return toast(t("error_network"));
    $("check-text").value = "";
    syncClear();
    await setImage(blob);
  } }, t("sample_photo"));
  const audioSample = el("button", { class: "chip", type: "button", onclick: async () => {
    const res = await fetch("/static/samples/scam-call.wav").catch(() => null);
    if (!res || !res.ok) return toast(t("error_network"));
    const bytes = new Uint8Array(await res.arrayBuffer());
    $("check-text").value = "";
    syncClear();
    clearImage();
    setPendingWav(bytes, { cut: false, duration: 0 });
  } }, t("sample_audio"));
  $("sample-chips").replaceChildren(photo, audioSample, ...dict().samples.map(([label, text]) =>
    el("button", { class: "chip", type: "button", onclick: () => {
      clearImage();
      clearAudio();
      $("check-text").value = text;
      syncClear();
    } }, label)));
}

function resetCheck() {
  stopSpeaking();
  stopRecording();
  lastVerdict = null;
  clearImage();
  clearAudio();
  $("check-text").value = "";
  syncClear();
  $("verdict").hidden = true;
  $("check-stage").hidden = true;
  $("check-form").hidden = $("samples").hidden = false;
  updateHero();
  window.scrollTo({ top: 0 });
}

// ---------- honest scan animation ----------
let scanTimer = null;
function startScanStage(text, imageUrl, isAudio) {
  const media = $("scan-media");
  if (imageUrl) {
    media.replaceChildren(el("img", { src: imageUrl, alt: t("scan_preview_alt") }));
  } else if (isAudio) {
    const wave = el("div", { class: "scan-wave", "aria-hidden": "true" },
      ...Array.from({ length: 16 }, () => el("i")));
    media.replaceChildren(wave);
  } else {
    media.replaceChildren(el("p", { class: "scan-snippet" }, text.slice(0, 180)));
  }
  $("scan-status").textContent = t(isAudio ? "scan_stage_audio" : "scan_stage_read");
  $("check-stage").hidden = false;
  clearTimeout(scanTimer);
  scanTimer = setTimeout(() => {
    if (checking) $("scan-status").textContent = t("scan_stage_tricks");
  }, 1600);
}
function stopScanStage() {
  clearTimeout(scanTimer);
  $("check-stage").hidden = true;
}

function renderLinks(v) {
  if (v.safe_browsing === "off" || v.safe_browsing === "no_links") return null;
  const box = el("section", { class: "panel" }, el("h2", {}, t("links_title")));
  if (v.safe_browsing === "unavailable") {
    box.append(el("p", { class: "link-note" }, t("links_unavailable")));
    return box;
  }
  for (const c of v.link_checks || []) {
    const bad = c.status === "dangerous";
    box.append(el("div", { class: `link ${bad ? "bad" : "ok"}` },
      el("code", {}, c.url),
      el("span", {}, bad ? `⚠ ${t("link_dangerous")}` : t("link_not_listed"))));
  }
  return box;
}

/** Interactive message / screenshot / transcript panel with two-way mark highlighting. */
function renderTrap(v) {
  const marks = v.marks || [];
  const hasTranscript = Boolean(checked.audio && v.transcript);
  const sourceText = hasTranscript ? v.transcript : checked.text;
  const titleText = hasTranscript ? t("transcript_title") : t("trap_title");

  if (checked.audio && !v.transcript) {
    return el("section", { class: "panel" }, el("h2", {}, t("transcript_title")),
      el("p", { class: "fine" }, t("transcript_empty")));
  }

  let shown = [], picture = null;
  const markEls = [], legendEls = [];
  const setActive = (idx) => {
    for (let j = 0; j < markEls.length; j++) markEls[j].classList.toggle("active", j === idx);
    for (let j = 0; j < legendEls.length; j++) legendEls[j].classList.toggle("active", j === idx);
  };
  const numBadge = (i) => el("span", { class: "num", "aria-hidden": "true" }, String(i + 1));

  if (checked.image) {
    shown = marks.filter((m) => m.box?.length === 4);
    if (!shown.length) return null;
    picture = el("div", { class: "trap-img" }, el("img", { src: checked.image, alt: t("scan_preview_alt") }));
    shown.forEach((m, i) => {
      const [y1, x1, y2, x2] = m.box.map((n) => n / 10);
      const box = el("div", {
        class: "trap-box",
        tabindex: "0",
        role: "button",
        "aria-label": t("warmup_mark_label", { n: i + 1, trick: m.trick }),
        onclick: () => { setActive(i); legendEls[i]?.scrollIntoView({ behavior: REDUCED() ? "auto" : "smooth", block: "nearest" }); },
        onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setActive(i); } },
      }, numBadge(i));
      box.style.top = `calc(${y1}% - 5px)`;
      box.style.left = `calc(${x1}% - 5px)`;
      box.style.height = `calc(${y2 - y1}% + 10px)`;
      box.style.width = `calc(${x2 - x1}% + 10px)`;
      box.style.animationDelay = `${i * 0.14 + 0.12}s`;
      markEls.push(box);
      picture.append(box);
    });
  } else {
    const lower = sourceText.toLowerCase(), spans = [];
    for (const m of marks) {
      const at = lower.indexOf(m.quote.toLowerCase());
      if (at < 0 || spans.some((s) => at < s.end && at + m.quote.length > s.at)) continue;
      spans.push({ at, end: at + m.quote.length, m });
    }
    if (!spans.length) {
      if (!hasTranscript) return null;
      return el("section", { class: "panel" }, el("h2", {}, titleText), el("p", { class: "trap-text" }, sourceText));
    }
    spans.sort((a, b) => a.at - b.at);
    shown = spans.map((s) => s.m);
    picture = el("p", { class: "trap-text" });
    let from = 0;
    spans.forEach((s, i) => {
      const mk = el("mark", {
        class: "trap-mark",
        tabindex: "0",
        role: "button",
        "aria-label": t("warmup_mark_label", { n: i + 1, trick: s.m.trick }),
        onclick: () => { setActive(i); legendEls[i]?.scrollIntoView({ behavior: REDUCED() ? "auto" : "smooth", block: "nearest" }); },
        onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setActive(i); } },
      }, numBadge(i), sourceText.slice(s.at, s.end));
      mk.style.animationDelay = `${i * 0.14 + 0.1}s`;
      markEls.push(mk);
      picture.append(sourceText.slice(from, s.at), mk);
      from = s.end;
    });
    picture.append(sourceText.slice(from));
  }

  const legend = el("div", { class: "legend" }, ...shown.map((m, i) => {
    const row = el("button", {
      type: "button",
      class: "legend-item",
      onclick: () => { setActive(i); markEls[i]?.scrollIntoView({ behavior: REDUCED() ? "auto" : "smooth", block: "nearest" }); },
    }, el("span", { class: "num", "aria-hidden": "true" }, String(i + 1)),
      el("span", {}, el("b", {}, m.trick), " ", el("q", {}, m.quote)));
    legendEls.push(row);
    return row;
  }));

  return el("section", { class: "panel trap-panel" }, el("h2", {}, titleText), picture, legend);
}

function verdictSpeech(v) {
  return [t(`word_${v.risk}`), v.scam_type + ".", v.summary, v.transcript || "", ...(v.red_flags || []), ...(v.next_steps || [])].filter(Boolean).join(" ");
}
const itemList = (items) => el("ul", {}, ...items.map((x) => el("li", {}, x)));

function renderVerdict(v) {
  lastVerdict = v;
  const bad = v.risk !== "safe";
  const trap = (bad || (checked.audio && v.transcript)) ? renderTrap(v) : (checked.audio ? renderTrap(v) : null);
  const details = [];
  if (v.red_flags?.length) {
    details.push(el("section", { class: `panel ${bad ? (v.risk === "suspicious" ? "sus" : "") : "ok"}` },
      el("h2", {}, t(!bad ? "looks_normal" : v.risk === "scam" ? "red_flags" : "red_flags_sus")), itemList(v.red_flags)));
  }
  if (v.next_steps?.length) details.push(el("section", { class: "panel ok" }, el("h2", {}, t("what_to_do")), itemList(v.next_steps)));
  const links = renderLinks(v);
  if (links) details.push(links);

  const scenario = scenarioMap[v.practice_scenario];
  let beatCard = null;
  if (bad && scenario) {
    const receivedScam = (v.transcript ? v.transcript : `${v.scam_type}. ${v.summary}`).slice(0, 780);
    const go = (call) => () => { showView("train"); (call ? ringCall : startScenario)(scenario.id, { case: receivedScam }); };
    beatCard = el("section", { class: "beat" }, el("h2", {}, t("beat_title")), el("p", {}, t("beat_text")),
      el("div", { class: "row" },
        el("button", { class: "light", type: "button", onclick: go(false) }, t("beat_chat")),
        el("button", { class: "light alt", type: "button", onclick: go(true) }, t("beat_call"))));
  }
  const leftNodes = trap ? [trap] : [];
  if (checked.audio && trap && beatCard) leftNodes.push(beatCard);
  else if (beatCard) details.push(beatCard);

  const actions = el("div", { class: "row verdict-actions" },
    listenButton(() => verdictSpeech(v)),
    bad ? el("button", { class: "ghost", type: "button", onclick: () => shareVerdict(v) }, t("share")) : null,
    bad ? el("button", { class: "ghost paid", type: "button", onclick: () => showView("help") }, t("i_paid")) : null,
    el("button", { class: "ghost", type: "button", onclick: resetCheck }, t("check_another")));

  const grid = trap
    ? el("div", { class: "verdict-grid" }, el("div", { class: "verdict-col-main" }, ...leftNodes), el("div", { class: "verdict-col-side" }, ...details))
    : el("div", { class: "verdict-single" }, ...details);
  $("verdict").replaceChildren(grid, actions);
  $("verdict").hidden = false;
}

$("check-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  stopRecording();
  const text = $("check-text").value.trim();
  if (checking) return;
  if (!text && !pendingImage && !pendingAudio) return toast(t("need_input"));
  const image = pendingImage && { mime_type: pendingImage.mime_type, data_base64: pendingImage.data_base64 };
  const audio = pendingAudio && { mime_type: pendingAudio.mime_type, data_base64: pendingAudio.data_base64 };
  checked = { text, image: pendingImage?.url || null, audio: Boolean(audio) };
  $("check-btn").disabled = true;
  $("check-btn").textContent = t("hero_scanning");
  $("verdict").hidden = true;
  $("check-form").hidden = $("samples").hidden = true;
  stopSpeaking();
  lastVerdict = null;
  checking = true;
  startScanStage(text, pendingImage?.url || null, Boolean(audio));
  updateHero();
  window.scrollTo({ top: 0, behavior: REDUCED() ? "auto" : "smooth" });
  try {
    renderVerdict(await postJSON("/api/check", { text: text || null, image, audio, language: lang() }));
  } catch (err) {
    $("verdict").replaceChildren(el("p", { class: "error", role: "alert" }, errorMessage(err)));
    $("verdict").hidden = false;
    $("check-form").hidden = $("samples").hidden = false;
  } finally {
    checking = false;
    stopScanStage();
    $("check-btn").disabled = false;
    $("check-btn").textContent = t("check_btn");
    updateHero();
  }
});

// ---------------- warning picture for the family group ----------------
async function warningPicture(v) {
  const W = 1080, pad = 80, family = '"Nazar Display", "Nazar Indic", system-ui, sans-serif';
  const words = [t(`word_${v.risk}`), v.scam_type, ...v.red_flags, t("card_help")].join(" ");
  await document.fonts?.load(`700 60px "Nazar Display"`, words).catch(() => {});
  const canvas = document.createElement("canvas");
  const c = canvas.getContext("2d");
  const wrap = (text, font, width) => {
    c.font = font;
    const lines = [""];
    for (const word of text.split(/\s+/)) {
      const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
      if (c.measureText(next).width > width && lines.at(-1)) lines.push(word); else lines[lines.length - 1] = next;
    }
    return lines;
  };
  const big = `700 130px ${family}`, mid = `700 62px ${family}`, body = `400 42px "Nazar Indic", system-ui, sans-serif`;
  const type = wrap(v.scam_type, mid, W - 2 * pad);
  const flags = v.red_flags.slice(0, 3).map((f) => wrap(f, body, W - 2 * pad - 60));
  const help = wrap(t("card_help"), mid, W - 2 * pad);
  canvas.width = W;
  canvas.height = 470 + type.length * 74 + flags.reduce((h, f) => h + f.length * 56 + 26, 0) + help.length * 72 + 170;
  c.fillStyle = v.risk === "scam" ? "#C8102E" : "#A86300";
  c.fillRect(0, 0, W, canvas.height);
  const disc = (x, y, r, color) => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = color; c.fill(); };
  c.save();
  c.translate(W - pad - 210, 82);
  c.scale(1.05, 1.05);
  c.beginPath();
  c.moveTo(100, 16);
  c.bezierCurveTo(126, 16, 148, 25, 166, 36);
  c.bezierCurveTo(172, 40, 175, 46, 175, 53);
  c.lineTo(175, 94);
  c.bezierCurveTo(175, 138, 148, 168, 106, 186);
  c.bezierCurveTo(102, 188, 98, 188, 94, 186);
  c.bezierCurveTo(52, 168, 25, 138, 25, 94);
  c.lineTo(25, 53);
  c.bezierCurveTo(25, 46, 28, 40, 34, 36);
  c.bezierCurveTo(52, 25, 74, 16, 100, 16);
  c.closePath();
  c.fillStyle = v.risk === "scam" ? "#7A0418" : "#5E3500";
  c.fill();
  c.beginPath();
  c.moveTo(46, 95);
  c.bezierCurveTo(61, 71, 79, 60, 100, 60);
  c.bezierCurveTo(121, 60, 139, 71, 154, 95);
  c.bezierCurveTo(139, 119, 121, 130, 100, 130);
  c.bezierCurveTo(79, 130, 61, 119, 46, 95);
  c.closePath();
  c.fillStyle = "#fff";
  c.fill();
  c.clip();
  disc(100, 95, 25, v.risk === "scam" ? "#FF8A96" : "#FFC867");
  disc(100, 95, 12, "#070B1F");
  disc(94, 88.5, 4.4, "#fff");
  disc(106, 101.5, 1.9, "rgba(255,255,255,0.76)");
  c.restore();
  const write = (lines, font, x, y, step, color = "#fff") => {
    c.font = font; c.fillStyle = color;
    for (const line of lines) { c.fillText(line, x, y); y += step; }
    return y;
  };
  write([t(`word_${v.risk}`)], big, pad, 235, 0);
  let y = write(type, mid, pad, 380, 74) + 14;
  for (const f of flags) { disc(pad + 14, y - 14, 11, "#fff"); y = write(f, body, pad + 60, y, 56) + 26; }
  const top = y - 10;
  c.fillStyle = "#0A1238";
  c.fillRect(0, top, W, canvas.height - top);
  y = write(help, mid, pad, top + 100, 72);
  write([t("card_by")], body, pad, y + 10, 0, "#C9D6FF");
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

async function shareVerdict(v) {
  const text = [`${t("share_intro")}: ${v.scam_type}`, v.summary, ...(v.red_flags || []).map((f) => `• ${f}`), "", t("share_footer")].join("\n");
  const blob = await warningPicture(v).catch(() => null);
  const file = blob && new File([blob], "nazar-warning.png", { type: "image/png" });
  if (file && navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file], text }).catch(() => {});
  if (navigator.share) return navigator.share({ text }).catch(() => {});
  if (blob) {
    const url = URL.createObjectURL(blob);
    el("a", { href: url, download: "nazar-warning.png" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast(t("picture_saved"));
  }
  window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
}

// ---------------- TRAP OR SAFE? 60-SECOND WARM-UP (no AI calls) ----------------
const ROUND_SIZE = 8;
const warmupState = { active: false, deck: [], index: 0, score: 0, missed: [], feedback: null };

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
function warmupBest() {
  const raw = Number(store.get(WARMUP_KEY));
  return Number.isFinite(raw) && raw >= 0 ? raw : 0;
}
function pickWarmupDeck() {
  const indexed = dict().warmup_cards.map((c, idx) => ({ ...c, idx }));
  const traps = shuffle(indexed.filter((c) => c.trap));
  const safes = shuffle(indexed.filter((c) => !c.trap));
  return shuffle([...traps.slice(0, 4), ...safes.slice(0, 4)]);
}
function startWarmup() {
  stopSpeaking();
  warmupState.active = true;
  warmupState.deck = pickWarmupDeck();
  warmupState.index = 0;
  warmupState.score = 0;
  warmupState.missed = [];
  warmupState.feedback = null;
  showTrainPart("warmup");
  $("warmup-play").hidden = false;
  $("warmup-end").hidden = true;
  renderWarmupCard();
  updateHero();
}
function closeWarmup(update = true) {
  warmupState.active = false;
  warmupState.feedback = null;
  resetCardPosition();
  if (update) { showTrainPart("pick"); updateHero(); }
}
function resetCardPosition() {
  const card = $("warmup-card");
  card.style.transform = "";
  card.classList.remove("dragging", "tint-trap", "tint-safe", "answered-trap", "answered-safe");
  card.querySelector(".swipe-stamp.trap").style.opacity = "0";
  card.querySelector(".swipe-stamp.safe").style.opacity = "0";
}
function renderWarmupCard() {
  if (warmupState.index >= warmupState.deck.length) return renderWarmupEnd();
  const item = warmupState.deck[warmupState.index];
  const cardData = dict().warmup_cards[item.idx] || item;
  const card = $("warmup-card");
  $("warmup-progress").textContent = t("warmup_progress", { n: warmupState.index + 1, total: warmupState.deck.length });
  $("warmup-channel").textContent = cardData.channel;
  $("warmup-sender").textContent = cardData.sender;
  $("warmup-text").textContent = cardData.text;
  $("warmup-actions").hidden = Boolean(warmupState.feedback);
  $("warmup-feedback").hidden = !warmupState.feedback;
  if (warmupState.feedback) {
    const f = warmupState.feedback;
    card.style.transform = "";
    card.classList.remove("dragging", "tint-trap", "tint-safe", "answered-trap", "answered-safe");
    card.classList.add(f.trap ? "answered-trap" : "answered-safe");
    card.querySelector(".swipe-stamp.trap").style.opacity = f.trap ? "1" : "0";
    card.querySelector(".swipe-stamp.safe").style.opacity = f.trap ? "0" : "1";
    $("warmup-verdict").textContent = t(f.titleKey);
    $("warmup-verdict").className = `warmup-verdict ${f.trap ? "bad" : "ok"}`;
    $("warmup-reason").textContent = cardData.reason;
    f.reason = cardData.reason;
  } else {
    resetCardPosition();
  }
}
function answerWarmup(guessedTrap) {
  if (!warmupState.active || warmupState.feedback || warmupState.index >= warmupState.deck.length) return;
  const item = warmupState.deck[warmupState.index];
  const cardData = dict().warmup_cards[item.idx] || item;
  const ok = guessedTrap === cardData.trap;
  if (ok) warmupState.score += 1;
  else warmupState.missed.push(item.idx);
  const titleKey = cardData.trap
    ? (ok ? "warmup_res_right_trap" : "warmup_res_wrong_trap")
    : (ok ? "warmup_res_right_safe" : "warmup_res_wrong_safe");
  warmupState.feedback = { ok, trap: cardData.trap, titleKey, reason: cardData.reason };
  renderWarmupCard();
  updateHero();
  $("warmup-next").focus();
}
function nextWarmupCard() {
  if (!warmupState.active) return;
  warmupState.feedback = null;
  warmupState.index += 1;
  resetCardPosition();
  renderWarmupCard();
  updateHero();
}
function renderWarmupEnd() {
  $("warmup-play").hidden = true;
  $("warmup-end").hidden = false;
  $("warmup-progress").textContent = t("warmup_done");
  const prevBest = warmupBest();
  const best = Math.max(prevBest, warmupState.score);
  if (best !== prevBest || store.get(WARMUP_KEY) === null) store.set(WARMUP_KEY, String(best));
  const missedNodes = warmupState.missed.map((idx) => {
    const c = dict().warmup_cards[idx];
    const hasScenario = c.trap && c.scenario && scenarioMap[c.scenario];
    return el("div", { class: "warmup-miss" },
      el("div", { class: "warmup-miss-meta" }, el("strong", {}, `${c.channel} · ${c.sender}`), el("span", { class: c.trap ? "miss-pill trap" : "miss-pill safe" }, t(c.trap ? "warmup_trap" : "warmup_safe"))),
      el("p", { class: "warmup-miss-text" }, c.text),
      el("p", { class: "fine" }, c.reason),
      hasScenario ? el("button", {
        type: "button",
        class: "ghost",
        onclick: () => { closeWarmup(false); startScenario(c.scenario, { case: c.text }); },
      }, t("warmup_practise")) : null);
  });
  $("warmup-end").replaceChildren(
    el("section", { class: "panel warmup-summary" },
      el("h2", {}, t("warmup_done")),
      el("p", { class: "warmup-score" }, t("warmup_score", { n: warmupState.score, total: ROUND_SIZE })),
      el("p", { class: "fine" }, t("warmup_best", { n: best, total: ROUND_SIZE }))),
    warmupState.missed.length
      ? el("section", { class: "panel" }, el("h2", {}, t("warmup_missed_title")), ...missedNodes)
      : el("section", { class: "panel ok" }, el("p", {}, t("warmup_all_right"))),
    el("div", { class: "row" },
      el("button", { type: "button", class: "primary", onclick: startWarmup }, t("warmup_play_again")),
      el("button", { type: "button", class: "ghost", onclick: () => closeWarmup(true) }, t("warmup_back"))));
  if (warmupState.score >= 7) burstEyeCharms();
}

// Pointer drag with axis lock: horizontal swipe tilts & tints, vertical scroll stays smooth
let dragStart = null;
const wCard = $("warmup-card");
wCard.addEventListener("pointerdown", (e) => {
  if (warmupState.feedback || !warmupState.active) return;
  dragStart = { x: e.clientX, y: e.clientY, id: e.pointerId, axis: null };
});
wCard.addEventListener("pointermove", (e) => {
  if (!dragStart || e.pointerId !== dragStart.id) return;
  const dx = e.clientX - dragStart.x;
  const dy = e.clientY - dragStart.y;
  if (!dragStart.axis) {
    if (Math.hypot(dx, dy) < 8) return;
    if (Math.abs(dy) > Math.abs(dx)) { dragStart = null; return; }
    dragStart.axis = "x";
    wCard.setPointerCapture?.(e.pointerId);
    wCard.classList.add("dragging");
  }
  const rot = Math.max(-12, Math.min(12, dx / 16));
  wCard.style.transform = `translate3d(${dx}px, ${dy * 0.15}px, 0) rotate(${rot}deg)`;
  const strength = Math.min(1, Math.abs(dx) / 90);
  wCard.classList.toggle("tint-trap", dx < -18);
  wCard.classList.toggle("tint-safe", dx > 18);
  wCard.querySelector(".swipe-stamp.trap").style.opacity = dx < -18 ? String(strength) : "0";
  wCard.querySelector(".swipe-stamp.safe").style.opacity = dx > 18 ? String(strength) : "0";
});
const finishDrag = (e) => {
  if (!dragStart || e.pointerId !== dragStart.id) return;
  const wasHorizontal = dragStart.axis === "x";
  const dx = e.clientX - dragStart.x;
  dragStart = null;
  wCard.classList.remove("dragging");
  if (!wasHorizontal) return;
  if (dx < -70) answerWarmup(true);
  else if (dx > 70) answerWarmup(false);
  else resetCardPosition();
};
wCard.addEventListener("pointerup", finishDrag);
wCard.addEventListener("pointercancel", finishDrag);

$("warmup-banner").addEventListener("click", startWarmup);
$("warmup-back").addEventListener("click", () => closeWarmup(true));
$("warmup-btn-trap").addEventListener("click", () => answerWarmup(true));
$("warmup-btn-safe").addEventListener("click", () => answerWarmup(false));
$("warmup-next").addEventListener("click", nextWarmupCard);

document.addEventListener("keydown", (e) => {
  if (view !== "train" || !warmupState.active || $("warmup-play").hidden) return;
  if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
  if (e.key === "ArrowLeft") { e.preventDefault(); answerWarmup(true); }
  else if (e.key === "ArrowRight") { e.preventDefault(); answerWarmup(false); }
  else if ((e.key === "Enter" || e.key === " ") && warmupState.feedback && e.target !== $("warmup-next")) {
    e.preventDefault();
    nextWarmupCard();
  }
});

// ---------------- PRACTISE (AI scenarios & ringing call) ----------------
let scenarioMap = {};
let scenarioList = [];
let current = null;
let history = [];
let lastScore = null;
let busy = false;
let callTimer = null;

function bestScores() {
  try { return JSON.parse(store.get(BEST_KEY)) || {}; } catch { return {}; }
}
function renderScenarios() {
  if (!scenarioList.length) return;
  const best = bestScores();
  const beaten = scenarioList.filter((s) => best[s.id] >= 70).length;
  $("progress-text").textContent = t("progress", { n: beaten });
  $("progress-bar").style.width = `${(beaten / scenarioList.length) * 100}%`;
  $("scenario-grid").replaceChildren(...scenarioList.map((s) => {
    const { title, teaser } = scenarioText(s);
    return el("article", { class: "scenario" },
      el("div", {}, el("h3", {}, title, best[s.id] != null ? el("span", { class: "best" }, t("best", { n: best[s.id] })) : null), el("p", {}, teaser)),
      el("div", { class: "row" },
        el("button", { type: "button", "aria-label": `${t("chat_btn")}: ${title}`, onclick: () => startScenario(s.id) }, t("chat_btn")),
        el("button", { type: "button", "aria-label": `${t("call_btn")}: ${title}`, onclick: () => ringCall(s.id) }, t("call_btn"))));
  }));
}
async function loadScenarios() {
  scenarioList = await fetch("/api/scenarios").then((r) => r.json());
  scenarioMap = Object.fromEntries(scenarioList.map((s) => [s.id, s]));
  renderScenarios();
}

function showTrainPart(part) {
  $("train-pick").hidden = part !== "pick";
  $("warmup-view").hidden = part !== "warmup";
  $("train-chat").hidden = part !== "chat";
  $("scorecard").hidden = part !== "score";
  if (part !== "chat") endCall();
}
function backToPick() {
  if (busy) return;
  current = lastScore = null;
  stopSpeaking();
  showTrainPart("pick");
  updateHero();
}

let ringing = null;
let ringSound = null;
function ringCall(id, options = {}) {
  if (!scenarioMap[id] || busy) return;
  ringing = { id, options, from: document.activeElement };
  $("call-claim").textContent = t("call_claim", { title: scenarioText(scenarioMap[id]).title });
  $("call-screen").classList.remove("closing");
  $("call-screen").hidden = false;
  $("call-accept").focus();
  navigator.vibrate?.([500, 300, 500, 300, 500]);
  try {
    const audio = new (window.AudioContext || window.webkitAudioContext)();
    const tone = audio.createOscillator(), wobble = audio.createOscillator(), depth = audio.createGain(), volume = audio.createGain();
    tone.frequency.value = 440; wobble.frequency.value = 20; depth.gain.value = 60; volume.gain.value = 0;
    wobble.connect(depth).connect(tone.frequency);
    tone.connect(volume).connect(audio.destination);
    for (let i = 0; i < 12; i++) { volume.gain.setValueAtTime(0.09, audio.currentTime + i * 2.4); volume.gain.setValueAtTime(0, audio.currentTime + i * 2.4 + 1.1); }
    tone.start(); wobble.start();
    ringSound = audio;
  } catch { /* no sound: the screen is enough */ }
}
function stopRinging(smooth = false) {
  navigator.vibrate?.(0);
  ringSound?.close().catch(() => {});
  ringSound = null;
  if (smooth && !REDUCED()) {
    $("call-screen").classList.add("closing");
    setTimeout(() => { $("call-screen").hidden = true; $("call-screen").classList.remove("closing"); }, 280);
  } else {
    $("call-screen").hidden = true;
    $("call-screen").classList.remove("closing");
  }
}
$("call-accept").addEventListener("click", () => {
  unlockCallAudio();
  const { id, options } = ringing;
  stopRinging(true);
  startScenario(id, { ...options, call: true });
});
$("call-decline").addEventListener("click", () => {
  stopRinging(true);
  ringing.from?.focus?.();
  toast(t("call_declined"));
});
$("call-screen").addEventListener("keydown", (e) => {
  if (e.key === "Escape") $("call-decline").click();
  if (e.key === "Tab") {
    e.preventDefault();
    (document.activeElement === $("call-accept") ? $("call-decline") : $("call-accept")).focus();
  }
});
$("call-banner").addEventListener("click", () => ringCall("digital_arrest"));

function beginCall() {
  const started = Date.now();
  clearInterval(callTimer);
  $("call-timer").textContent = "0:00";
  callTimer = setInterval(() => {
    const s = Math.floor((Date.now() - started) / 1000);
    $("call-timer").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }, 1000);
}
function endCall() {
  clearInterval(callTimer);
  stopCallAudio();
  recognition?.abort();
}

function renderChatHead() {
  $("chat-title").textContent = scenarioText(scenarioMap[current.id]).title;
  $("case-note").hidden = !current.case;
  $("call-timer").hidden = !current.call;
  $("train-chat").classList.toggle("is-call", Boolean(current.call));
  $("end-btn").textContent = t(current.call ? "hang_up" : "end_btn");
  $("quick-chips").replaceChildren(...(dict().quick[current.id] || []).map((text) =>
    el("button", { class: "chip", type: "button", ...(busy ? { disabled: "" } : {}), onclick: () => sendPracticeReply(text) }, text)));
}

function addBubble(role, text = "") {
  const body = el("span", {}, text);
  let head = null;
  if (role === "model") head = el("div", { class: "bubble-head" }, el("span", { class: "who" }, t("who_scammer")), listenButton(() => body.textContent, "bubble-listen"));
  if (role === "user") head = el("div", { class: "who" }, t("who_you"));
  const bubble = el("div", { class: `bubble ${role}` }, head, body);
  $("chat").append(bubble);
  bubble.scrollIntoView({ behavior: REDUCED() ? "auto" : "smooth", block: "nearest" });
  return body;
}

function setBusy(v) {
  busy = v;
  for (const id of ["reply-btn", "reply", "end-btn", "mic-btn", "back"]) $(id).disabled = v;
  for (const btn of all("#quick-chips button")) btn.disabled = v;
}

async function streamScammer(message, userBubble = null) {
  setBusy(true);
  const body = addBubble("model");
  body.classList.add("typing");
  let answer = "";
  try {
    const res = await fetch("/api/train/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario_id: current.id, history, message, language: lang(), case: current.case || null, call: Boolean(current.call) }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw httpError(res.status, err.detail);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split("\n\n");
      buffer = events.pop();
      for (const evt of events) {
        if (!evt.startsWith("data: ")) continue;
        const data = JSON.parse(evt.slice(6));
        if (data.type === "chunk") {
          answer += data.text;
          body.textContent = answer.replace("[Scam ended]", "").trim();
        } else if (data.type === "error") {
          throw httpError(data.code || 502, data.message);
        }
      }
    }
    if (message) history.push({ role: "user", text: message });
    history.push({ role: "model", text: answer });
    if (current.call) {
      speakCallLine(answer);
    }
    if (answer.includes("[Scam ended]")) {
      addBubble("note", t("scam_ended"));
      body.classList.remove("typing");
      await scoreChat();
    }
  } catch (err) {
    body.parentElement.className = "bubble note";
    body.textContent = errorMessage(err);
    if (message && userBubble) {
      userBubble.parentElement.remove();
      $("reply").value = message;
    }
  } finally {
    body.classList.remove("typing");
    setBusy(false);
    if (!$("train-chat").hidden && !current.call && matchMedia("(pointer: fine)").matches) $("reply").focus();
  }
}

function startScenario(id, options = {}) {
  if (!scenarioMap[id] || busy) return;
  current = { id, case: options.case || null, call: Boolean(options.call) };
  history = [];
  lastScore = null;
  $("chat").replaceChildren();
  showTrainPart("chat");
  if (current.call) beginCall();
  renderChatHead();
  updateHero();
  streamScammer(null);
  $("train-chat").scrollIntoView({ behavior: REDUCED() ? "auto" : "smooth", block: "start" });
}

const SENSITIVE = /\d[\d\s-]{2,}\d/;
function sendPracticeReply(rawText) {
  const text = (rawText || "").trim();
  if (!text || busy) return;
  if (SENSITIVE.test(text.replace(/\b(1930|112)\b/g, "")) && !confirm(t("numbers_confirm"))) return;
  stopSpeaking();
  $("reply").value = "";
  $("reply").style.height = "auto";
  streamScammer(text, addBubble("user", text));
}
$("reply-form").addEventListener("submit", (e) => { e.preventDefault(); sendPracticeReply($("reply").value); });
$("reply").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("reply-form").requestSubmit(); }
});
$("reply").addEventListener("input", () => {
  $("reply").style.height = "auto";
  $("reply").style.height = $("reply").scrollHeight + "px";
});
$("back").addEventListener("click", backToPick);
$("end-btn").addEventListener("click", () => {
  if (busy) return;
  if (!history.some((h) => h.role === "user")) return toast(t("reply_first"));
  stopSpeaking();
  scoreChat();
});

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
$("mic-btn").hidden = !Recognition;
$("mic-btn").addEventListener("click", () => {
  if (recognition) return recognition.stop();
  stopSpeaking();
  recognition = new Recognition();
  recognition.lang = dict().speechLang;
  recognition.onresult = (e) => { $("reply").value = e.results[0][0].transcript; $("reply").dispatchEvent(new Event("input")); $("reply").focus(); };
  recognition.onerror = (e) => { if (e.error !== "aborted") toast(t("mic_failed")); };
  recognition.onend = () => { recognition = null; $("mic-btn").classList.remove("on"); };
  $("mic-btn").classList.add("on");
  recognition.start();
});

async function scoreChat() {
  setBusy(true);
  $("scorecard").replaceChildren(el("p", { class: "loading" }, t("scoring")));
  showTrainPart("score");
  try {
    const card = await postJSON("/api/train/score", { scenario_id: current.id, history, language: lang() });
    const best = bestScores();
    if (card.outcome !== "unfinished" && !(best[current.id] >= card.score)) {
      best[current.id] = card.score;
      store.set(BEST_KEY, JSON.stringify(best));
      renderScenarios();
    }
    renderScore(card);
    updateHero();
    window.scrollTo({ top: 0, behavior: REDUCED() ? "auto" : "smooth" });
  } catch (err) {
    $("scorecard").replaceChildren(el("p", { class: "error", role: "alert" }, errorMessage(err)),
      el("button", { class: "ghost", type: "button", onclick: () => showTrainPart("chat") }, t("back_to_chat")));
  } finally {
    setBusy(false);
  }
}

// One short burst of small SVG eye charms on a big win (score >= 80)
function burstEyeCharms() {
  if (REDUCED()) return;
  const host = $("eye-burst");
  host.replaceChildren();
  const count = 12;
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
    const dist = 70 + Math.random() * 85;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "charm");
    const outer = document.createElementNS(svg.namespaceURI, "path");
    outer.setAttribute("d", "M2 12C5 7 8.5 5 12 5s7 2 10 7c-3 5-6.5 7-10 7s-7-2-10-7Z");
    outer.setAttribute("fill", i % 2 ? "#0B7A43" : "#1236C9");
    const dot = document.createElementNS(svg.namespaceURI, "circle");
    dot.setAttribute("cx", "12"); dot.setAttribute("cy", "12"); dot.setAttribute("r", "3.2"); dot.setAttribute("fill", "#fff");
    const pupil = document.createElementNS(svg.namespaceURI, "circle");
    pupil.setAttribute("cx", "12"); pupil.setAttribute("cy", "12"); pupil.setAttribute("r", "1.5"); pupil.setAttribute("fill", "#070B1F");
    svg.append(outer, dot, pupil);
    svg.style.setProperty("--tx", `${Math.cos(angle) * dist}px`);
    svg.style.setProperty("--ty", `${Math.sin(angle) * dist - 20}px`);
    host.append(svg);
  }
  setTimeout(() => host.replaceChildren(), 900);
}

function gauge(score, color) {
  const box = el("div", { class: "gauge" });
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  for (const cls of ["t", "v"]) {
    const ring = document.createElementNS(svg.namespaceURI, "circle");
    for (const [k, v] of Object.entries({ class: cls, cx: 50, cy: 50, r: 43, pathLength: 100 })) ring.setAttribute(k, v);
    if (cls === "v") {
      ring.style.strokeDashoffset = REDUCED() ? 100 - score : 100;
      ring.style.visibility = score ? "visible" : "hidden";
      if (!REDUCED()) setTimeout(() => { ring.style.strokeDashoffset = 100 - score; }, 60);
    }
    svg.append(ring);
  }
  const num = el("b", {}, REDUCED() ? String(score) : "0");
  if (!REDUCED() && score > 0) {
    const started = performance.now();
    const dur = 480;
    const step = (now) => {
      const p = Math.min(1, (now - started) / dur);
      num.textContent = String(Math.round(score * (1 - (1 - p) ** 2)));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  box.style.setProperty("--g", color);
  box.append(svg, num);
  return box;
}

function renderScore(c) {
  lastScore = c;
  const title = scenarioText(scenarioMap[current.id]).title;
  const color = { safe: "var(--safe)", tricked: "var(--scam)", unfinished: "var(--sus)" }[c.outcome];
  const again = current;
  $("scorecard").replaceChildren(
    el("section", { class: "panel" },
      el("div", { class: "score-top" }, gauge(c.score, color), el("div", {}, el("h2", {}, t(`outcome_${c.outcome}`)), el("p", {}, t("score_of", { title }))))),
    el("section", { class: "panel" }, el("h2", {}, t("tricks_used")),
      ...c.tricks.map((x) => el("div", { class: "trick" },
        el("span", { class: `mark ${x.spotted ? "" : "no"}`, "aria-hidden": "true" }, x.spotted ? "✓" : "✗"),
        el("div", {}, el("b", {}, x.trick), " ", el("span", { class: `mark ${x.spotted ? "" : "no"}` }, t(x.spotted ? "spotted" : "missed").replace(/^[✓✗]\s*/, ""))),
        el("p", {}, x.explanation)))),
    el("section", { class: "panel ok" }, el("h2", {}, t("tips")), itemList(c.tips)),
    el("div", { class: "row" },
      el("button", { class: "primary", type: "button", onclick: () => (again.call ? ringCall : startScenario)(again.id, { case: again.case }) }, t("try_again")),
      el("button", { class: "ghost", type: "button", onclick: backToPick }, t("another")),
      listenButton(() => [t(`outcome_${c.outcome}`), `${c.score}/100.`, c.summary, ...c.tricks.map((x) => `${x.trick}: ${x.explanation}`), ...c.tips].join(" "))));
  if (c.score >= 80) burstEyeCharms();
}

// ---------------- I ALREADY PAID ----------------
function renderHelp() {
  $("help-steps").replaceChildren(...t("steps").map(([title, text]) => {
    const [before, after] = text.split("cybercrime.gov.in");
    return el("li", {}, el("b", {}, title), el("span", {}, before, after !== undefined ? portalLink() : null, after ?? null));
  }));
  const old = [...all("#notes-fields input")].map((i) => i.value);
  $("notes-fields").replaceChildren(...t("notes").map((label, i) => {
    const input = el("input", { type: "text", autocomplete: "off", maxlength: "120" });
    input.value = old[i] || "";
    return el("label", {}, label, input);
  }));
}
$("notes-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = [...all("#notes-fields label")].map((l) => `${l.firstChild.textContent}: ${l.querySelector("input").value || "-"}`).join("\n");
  try {
    await navigator.clipboard.writeText(text);
    toast(t("notes_copied"));
  } catch { toast(t("generic_error")); }
});

// ---------------- init ----------------
applyTextSize();
applyLanguage();
fetch("/api/config").then((r) => r.json()).then((cfg) => {
  $("app-name").textContent = cfg.app_name;
  document.title = cfg.app_name;
  modelName = cfg.model;
  renderFooter();
}).catch(() => {});
loadScenarios().catch(() => {
  $("scenario-grid").replaceChildren(el("p", { class: "error" }, t("scenarios_error")));
});
