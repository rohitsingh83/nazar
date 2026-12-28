// Nazar front end. All text from the server is inserted with textContent (no HTML injection).
const $ = (id) => document.getElementById(id);
const all = (selector) => document.querySelectorAll(selector);
const I18N = window.NAZAR_I18N;
const LANG_KEY = "nazar.language", SIZE_KEY = "nazar.largeText", BEST_KEY = "nazar.best";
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
  stopSpeaking();
  renderSamples();
  renderFooter();
  renderScenarios();
  renderHelp();
  if (lastVerdict) renderVerdict(lastVerdict);
  if (current) renderChatHead();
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

// ---------------- the eye: one place that shows what is happening ----------------
let checking = false;
function updateHero() {
  let state = "idle", title = t("hero_idle"), sub = t("hero_idle_sub");
  if (view === "help") [state, title, sub] = ["help", t("hero_help"), t("hero_help_sub")];
  else if (view === "train") {
    [state, title, sub] = ["train", t("hero_train"), t("hero_train_sub")];
    if (lastScore) {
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
  document.body.dataset.state = state;
  $("hero-title").textContent = title;
  $("hero-sub").textContent = sub;
  if (state !== "idle" && state !== "train") $("iris").style.transform = "";
}
function lookAt(x, y) {
  if (!["idle", "train"].includes(document.body.dataset.state)) return;
  const r = $("eye").getBoundingClientRect();
  const dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2);
  const far = Math.hypot(dx, dy) || 1, move = Math.min(20, far / 9);
  $("iris").style.transform = `translate(${(dx / far) * move}px, ${(dy / far) * move}px)`;
}
document.addEventListener("pointermove", (e) => lookAt(e.clientX, e.clientY), { passive: true });
document.addEventListener("pointerdown", (e) => lookAt(e.clientX, e.clientY), { passive: true });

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

// ---------------- read aloud (browser speech, no extra service) ----------------
let speakingBtn = null;
function stopSpeaking() {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  if (speakingBtn) speakingBtn.textContent = t("listen");
  speakingBtn = null;
}
function findVoice() {
  if (!("speechSynthesis" in window)) return null;
  const code = dict().speechLang;
  const tag = (v) => v.lang.replace("_", "-").toLowerCase();
  const voices = speechSynthesis.getVoices();
  return voices.find((v) => tag(v) === code.toLowerCase()) || voices.find((v) => tag(v).startsWith(code.slice(0, 2))) || null;
}
/** Reads text aloud. Returns false when the device has no voice for the language. */
function say(text, { rate = 0.95, onend = () => {} } = {}) {
  const voice = findVoice();
  if (!voice) return false;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = dict().speechLang;
  u.voice = voice;
  u.rate = rate;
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
if ("speechSynthesis" in window) speechSynthesis.getVoices(); // warm up the voice list
function listenButton(getText, cls = "ghost") {
  const btn = el("button", { class: cls, type: "button" }, t("listen"));
  btn.addEventListener("click", () => speak(getText(), btn));
  return btn;
}

// ---------------- tabs ----------------
let view = "check";
function showView(name) {
  view = name;
  for (const btn of all(".tabs button")) btn.setAttribute("aria-selected", String(btn.dataset.view === name));
  for (const id of ["check", "train", "help"]) $(`view-${id}`).hidden = id !== name;
  stopSpeaking();
  $("toast").hidden = true;
  updateHero();
  window.scrollTo({ top: 0 });
}
for (const btn of all(".tabs button")) btn.addEventListener("click", () => showView(btn.dataset.view));

// ---------------- CHECK ----------------
let pendingImage = null; // {mime_type, data_base64, url}
let lastVerdict = null;
let checked = { text: "", image: null }; // what the last verdict is about
const MAX_UPLOAD = 4 * 1024 * 1024;

// Shrink phone screenshots to 1024px before upload (much faster upload + Gemini OCR).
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
const syncClear = () => { $("clear-text").hidden = !$("check-text").value; };
$("check-text").addEventListener("input", syncClear);
$("clear-text").addEventListener("click", () => { $("check-text").value = ""; syncClear(); $("check-text").focus(); });
$("file").addEventListener("change", () => setImage($("file").files[0]));
$("remove-image").addEventListener("click", clearImage);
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
  setImage(e.dataTransfer.files[0]);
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
  $("sample-chips").replaceChildren(photo, ...dict().samples.map(([label, text]) =>
    el("button", { class: "chip", type: "button", onclick: () => {
      clearImage();
      $("check-text").value = text;
      syncClear();
    } }, label)));
}

function resetCheck() {
  stopSpeaking();
  lastVerdict = null;
  clearImage();
  $("check-text").value = "";
  syncClear();
  $("verdict").hidden = true;
  $("check-form").hidden = $("samples").hidden = false;
  updateHero();
  window.scrollTo({ top: 0 });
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

/** The user's own message with every trick marked: words are highlighted, screenshots get numbered boxes. */
function renderTrap(v) {
  const marks = v.marks || [];
  const number = (i) => el("span", { class: "num" }, String(i + 1));
  let shown = [], picture = null;
  if (checked.image) {
    shown = marks.filter((m) => m.box?.length === 4);
    if (!shown.length) return null;
    picture = el("div", { class: "trap-img" }, el("img", { src: checked.image, alt: "" }));
    shown.forEach((m, i) => {
      const [y1, x1, y2, x2] = m.box.map((n) => n / 10);
      const box = el("div", { class: "trap-box" }, number(i));
      box.style.cssText = `top:calc(${y1}% - 5px);left:calc(${x1}% - 5px);height:calc(${y2 - y1}% + 10px);width:calc(${x2 - x1}% + 10px);animation-delay:${i * 0.25 + 0.3}s`;
      picture.append(box);
    });
  } else {
    const text = checked.text, lower = text.toLowerCase(), spans = [];
    for (const m of marks) {
      const at = lower.indexOf(m.quote.toLowerCase());
      if (at < 0 || spans.some((s) => at < s.end && at + m.quote.length > s.at)) continue;
      spans.push({ at, end: at + m.quote.length, m });
    }
    if (!spans.length) return null;
    spans.sort((a, b) => a.at - b.at);
    shown = spans.map((s) => s.m);
    picture = el("p", { class: "trap-text" });
    let from = 0;
    spans.forEach((s, i) => {
      picture.append(text.slice(from, s.at), el("mark", {}, number(i), text.slice(s.at, s.end)));
      from = s.end;
    });
    picture.append(text.slice(from));
  }
  return el("section", { class: "panel" }, el("h2", {}, t("trap_title")), picture,
    el("div", { class: "legend" }, ...shown.map((m, i) => el("div", {}, number(i),
      el("span", {}, el("b", {}, m.trick), ...(checked.image ? [" ", el("q", {}, m.quote)] : []))))));
}

function verdictSpeech(v) {
  return [t(`word_${v.risk}`), v.scam_type + ".", v.summary, ...(v.red_flags || []), ...(v.next_steps || [])].join(" ");
}
const itemList = (items) => el("ul", {}, ...items.map((x) => el("li", {}, x)));

function renderVerdict(v) {
  lastVerdict = v;
  const bad = v.risk !== "safe";
  const parts = [];
  if (bad) parts.push(renderTrap(v));
  if (v.red_flags?.length) {
    parts.push(el("section", { class: `panel ${bad ? (v.risk === "suspicious" ? "sus" : "") : "ok"}` },
      el("h2", {}, t(!bad ? "looks_normal" : v.risk === "scam" ? "red_flags" : "red_flags_sus")), itemList(v.red_flags)));
  }
  if (v.next_steps?.length) parts.push(el("section", { class: "panel ok" }, el("h2", {}, t("what_to_do")), itemList(v.next_steps)));
  const links = renderLinks(v);
  if (links) parts.push(links);

  const scenario = scenarioMap[v.practice_scenario];
  if (bad && scenario) {
    const receivedScam = `${v.scam_type}. ${v.summary}`.slice(0, 780);
    const go = (call) => () => { showView("train"); (call ? ringCall : startScenario)(scenario.id, { case: receivedScam }); };
    parts.push(el("section", { class: "beat" }, el("h2", {}, t("beat_title")), el("p", {}, t("beat_text")),
      el("div", { class: "row" },
        el("button", { class: "light", type: "button", onclick: go(false) }, t("beat_chat")),
        el("button", { class: "light alt", type: "button", onclick: go(true) }, t("beat_call")))));
  }
  parts.push(el("div", { class: "row" },
    listenButton(() => verdictSpeech(v)),
    bad ? el("button", { class: "ghost", type: "button", onclick: () => shareVerdict(v) }, t("share")) : null,
    bad ? el("button", { class: "ghost paid", type: "button", onclick: () => showView("help") }, t("i_paid")) : null,
    el("button", { class: "ghost", type: "button", onclick: resetCheck }, t("check_another"))));
  $("verdict").replaceChildren(...parts.filter(Boolean));
  $("verdict").hidden = false;
}

$("check-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = $("check-text").value.trim();
  if (checking) return;
  if (!text && !pendingImage) return toast(t("need_input"));
  const image = pendingImage && { mime_type: pendingImage.mime_type, data_base64: pendingImage.data_base64 };
  checked = { text, image: pendingImage?.url || null };
  $("check-btn").disabled = true;
  $("check-btn").textContent = t("hero_scanning");
  $("verdict").hidden = true;
  stopSpeaking();
  lastVerdict = null;
  checking = true;
  updateHero();
  window.scrollTo({ top: 0, behavior: "smooth" });
  try {
    renderVerdict(await postJSON("/api/check", { text: text || null, image, language: lang() }));
    $("check-form").hidden = $("samples").hidden = true;
  } catch (err) {
    $("verdict").replaceChildren(el("p", { class: "error", role: "alert" }, errorMessage(err)));
    $("verdict").hidden = false;
  } finally {
    checking = false;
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
  for (const [r, color] of [[110, "#0B1F8A"], [75, "#fff"], [50, "#5CB8F2"], [24, "#070B1F"]]) disc(W - pad - 110, 190, r, color);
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

// ---------------- PRACTISE ----------------
let scenarioMap = {};
let scenarioList = [];
let current = null; // {id, case, call}
let history = [];   // [{role: "user"|"model", text}]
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

// Incoming call: ring, then answer or decline
let ringing = null;
let ringSound = null;
function ringCall(id, options = {}) {
  if (!scenarioMap[id] || busy) return;
  ringing = { id, options, from: document.activeElement };
  $("call-claim").textContent = t("call_claim", { title: scenarioText(scenarioMap[id]).title });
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
function stopRinging() {
  $("call-screen").hidden = true;
  navigator.vibrate?.(0);
  ringSound?.close().catch(() => {});
  ringSound = null;
}
$("call-accept").addEventListener("click", () => {
  const { id, options } = ringing;
  stopRinging();
  if (!findVoice()) toast(t("no_voice_call"));
  startScenario(id, { ...options, call: true });
});
$("call-decline").addEventListener("click", () => {
  stopRinging();
  ringing.from?.focus?.();
  toast(t("call_declined"));
});
$("call-screen").addEventListener("keydown", (e) => {
  if (e.key === "Escape") $("call-decline").click();
  if (e.key === "Tab") { // keep focus on the two buttons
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
  bubble.scrollIntoView({ behavior: "smooth", block: "nearest" });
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
    if (current.call) say(answer.replace(/\[[^\]]*\]/g, ""), { rate: 1.05 });
    if (answer.includes("[Scam ended]")) {
      addBubble("note", t("scam_ended"));
      body.classList.remove("typing");
      await scoreChat();
    }
  } catch (err) {
    body.parentElement.className = "bubble note";
    body.textContent = errorMessage(err);
    if (message && userBubble) {
      // the reply wasn't delivered: take it back out of the chat so the user can resend it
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
  $("train-chat").scrollIntoView({ behavior: "smooth", block: "start" });
}

const SENSITIVE = /\d[\d\s-]{2,}\d/;
function sendPracticeReply(rawText) {
  const text = (rawText || "").trim();
  if (!text || busy) return;
  // 1930 and 112 are public helplines, not private numbers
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

// Speak instead of typing (uses the browser's own speech recognition, where it exists)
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
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (err) {
    $("scorecard").replaceChildren(el("p", { class: "error", role: "alert" }, errorMessage(err)),
      el("button", { class: "ghost", type: "button", onclick: () => showTrainPart("chat") }, t("back_to_chat")));
  } finally {
    setBusy(false);
  }
}

function gauge(score, color) {
  const box = el("div", { class: "gauge" });
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  for (const cls of ["t", "v"]) {
    const ring = document.createElementNS(svg.namespaceURI, "circle");
    for (const [k, v] of Object.entries({ class: cls, cx: 50, cy: 50, r: 43, pathLength: 100 })) ring.setAttribute(k, v);
    if (cls === "v") {
      ring.style.strokeDashoffset = 100;
      ring.style.visibility = score ? "visible" : "hidden";
      setTimeout(() => { ring.style.strokeDashoffset = 100 - score; }, 60);
    }
    svg.append(ring);
  }
  box.style.setProperty("--g", color);
  box.append(svg, el("b", {}, String(score)));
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
}

// ---------------- I ALREADY PAID ----------------
function renderHelp() {
  $("help-steps").replaceChildren(...t("steps").map(([title, text]) => {
    const [before, after] = text.split("cybercrime.gov.in");
    return el("li", {}, el("b", {}, title), el("span", {}, before, after !== undefined ? portalLink() : null, after ?? null));
  }));
  const old = [...all("#notes-fields input")].map((i) => i.value); // keep what was typed when the language changes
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
