// Nazar front end. All text from the server is inserted with textContent (no HTML injection).
const $ = (id) => document.getElementById(id);
const I18N = window.NAZAR_I18N;
const LANG_KEY = "nazar.language";

// ---------------- language ----------------
function lang() { return $("language").value; }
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

function applyLanguage() {
  document.documentElement.lang = dict().htmlLang;
  for (const node of document.querySelectorAll("[data-i18n]")) node.textContent = t(node.dataset.i18n);
  for (const node of document.querySelectorAll("[data-i18n-placeholder]")) node.placeholder = t(node.dataset.i18nPlaceholder);
  renderFooter();
  renderScenarios();
  if (lastVerdict) renderVerdict(lastVerdict);
  if (current) $("chat-title").textContent = scenarioText(scenarioMap[current.id]).title;
  if (lastScore) renderScore(lastScore);
  stopSpeaking();
}

function renderFooter() {
  const parts = t("footer").split(/(\{helpline\}|\{portal\})/);
  $("footer-help").replaceChildren(...parts.map((p) => {
    if (p === "{helpline}") return el("a", { href: "tel:1930" }, el("b", {}, "1930"));
    if (p === "{portal}") return el("a", { href: "https://cybercrime.gov.in", target: "_blank", rel: "noopener" }, "cybercrime.gov.in");
    return p;
  }));
  if (modelName) $("model-name").textContent = t("powered", { model: modelName });
}

try {
  const saved = localStorage.getItem(LANG_KEY);
  if (saved && I18N[saved]) $("language").value = saved;
} catch { /* storage unavailable: keep default */ }
$("language").addEventListener("change", () => {
  try { localStorage.setItem(LANG_KEY, lang()); } catch { /* ignore */ }
  applyLanguage();
});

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
function speak(text, btn) {
  if (!("speechSynthesis" in window)) return alert(t("no_voice"));
  if (speakingBtn === btn) return stopSpeaking();
  stopSpeaking();
  const code = dict().speechLang;
  const voice = speechSynthesis.getVoices().find((v) => v.lang.replace("_", "-").toLowerCase().startsWith(code.slice(0, 2)));
  if (!voice && code !== "en-IN") return alert(t("no_voice"));
  const u = new SpeechSynthesisUtterance(text);
  u.lang = code;
  if (voice) u.voice = voice;
  u.rate = 0.95;
  u.onend = u.onerror = () => { if (speakingBtn === btn) stopSpeaking(); };
  speakingBtn = btn;
  btn.textContent = t("stop");
  speechSynthesis.speak(u);
}
if ("speechSynthesis" in window) speechSynthesis.getVoices(); // warm up the voice list

// ---------------- tabs ----------------
function showView(name) {
  for (const btn of document.querySelectorAll(".tabs button")) {
    btn.setAttribute("aria-selected", String(btn.dataset.view === name));
  }
  $("view-check").hidden = name !== "check";
  $("view-train").hidden = name !== "train";
  stopSpeaking();
}
for (const btn of document.querySelectorAll(".tabs button")) {
  btn.addEventListener("click", () => showView(btn.dataset.view));
}

// ---------------- CHECK ----------------
let pendingImage = null;
let lastVerdict = null;
const MAX_UPLOAD = 4 * 1024 * 1024;

// Big phone photos are shrunk to at most 1600px before upload (faster, cheaper, same result).
function shrinkImage(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function setImage(file) {
  if (!file) return;
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return alert(t("image_only"));
  const reader = new FileReader();
  reader.onload = async () => {
    let url = reader.result;
    if (file.size > 1.5 * 1024 * 1024) url = (await shrinkImage(url)) || url;
    const [head, data] = url.split(",");
    if (data.length * 0.75 > MAX_UPLOAD) return alert(t("image_big"));
    pendingImage = { mime_type: head.slice(5, head.indexOf(";")), data_base64: data };
    $("drop-img").src = url;
    $("drop-img").hidden = false;
    $("drop-text").hidden = true;
    $("remove-image").hidden = false;
  };
  reader.readAsDataURL(file);
}
function clearImage() {
  pendingImage = null;
  $("file").value = "";
  $("drop-img").hidden = true;
  $("drop-text").hidden = false;
  $("remove-image").hidden = true;
}
$("file").addEventListener("change", () => setImage($("file").files[0]));
$("remove-image").addEventListener("click", clearImage);
const drop = $("drop");
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  drop.classList.remove("over");
  setImage(e.dataTransfer.files[0]);
});
document.addEventListener("paste", (e) => {
  if ($("view-check").hidden) return;
  const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
  if (item) setImage(item.getAsFile());
});

function verdictSpeech(v) {
  return [t(`risk_${v.risk}`).replace(/^[^\p{L}]+/u, ""), v.scam_type + ".", v.summary,
    ...(v.red_flags || []), ...(v.next_steps || [])].join(" ");
}

function shareVerdict(v) {
  const text = [
    `${t("share_intro")}: ${v.scam_type}`,
    v.summary,
    ...(v.red_flags || []).map((f) => `• ${f}`),
    "",
    t("share_footer"),
  ].join("\n");
  if (navigator.share) {
    navigator.share({ text }).catch(() => {});
  } else {
    window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
  }
}

function renderLinks(v) {
  if (v.safe_browsing === "off" || v.safe_browsing === "no_links") return null;
  const box = el("div", { class: "links" }, el("h3", {}, t("links_title")));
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

function renderVerdict(v) {
  lastVerdict = v;
  const box = $("verdict");
  const card = el("div", { class: `verdict ${v.risk}` },
    el("span", { class: "badge" }, t(`risk_${v.risk}`)),
    el("h2", {}, v.scam_type),
    el("p", {}, v.summary),
  );
  if (v.red_flags?.length) {
    card.append(el("h3", {}, v.risk === "safe" ? t("looks_normal") : t("red_flags")),
      el("ul", {}, ...v.red_flags.map((f) => el("li", {}, f))));
  }
  if (v.next_steps?.length) {
    card.append(el("h3", {}, t("what_to_do")), el("ul", {}, ...v.next_steps.map((s) => el("li", {}, s))));
  }
  const links = renderLinks(v);
  if (links) card.append(links);

  const actions = el("div", { class: "actions" });
  const listenBtn = el("button", { class: "ghost", type: "button" }, t("listen"));
  listenBtn.addEventListener("click", () => speak(verdictSpeech(v), listenBtn));
  actions.append(listenBtn);
  if (v.risk !== "safe") {
    actions.append(el("button", { class: "ghost", type: "button", onclick: () => shareVerdict(v) }, t("share")));
  }
  card.append(actions);

  if (v.practice_scenario && v.practice_scenario !== "none" && scenarioMap[v.practice_scenario]) {
    const title = scenarioText(scenarioMap[v.practice_scenario]).title;
    card.append(el("button", {
      class: "secondary practise", type: "button",
      onclick: () => { showView("train"); startScenario(v.practice_scenario); },
    }, t("practise_this", { title })));
  }
  box.replaceChildren(card);
  box.hidden = false;
}

$("check-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = $("check-text").value.trim();
  if (!text && !pendingImage) return alert(t("need_input"));
  const btn = $("check-btn");
  btn.disabled = true;
  stopSpeaking();
  lastVerdict = null;
  $("verdict").hidden = false;
  $("verdict").replaceChildren(el("p", { class: "loading" }, t("checking")));
  try {
    const verdict = await postJSON("/api/check", { text: text || null, image: pendingImage, language: lang() });
    renderVerdict(verdict);
    $("verdict").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    $("verdict").replaceChildren(el("p", { class: "error" }, t("error_prefix") + errorMessage(err)));
  } finally {
    btn.disabled = false;
  }
});

// ---------------- TRAIN ----------------
let scenarioMap = {};
let scenarioList = [];
let current = null; // {id}
let history = [];   // [{role: "user"|"model", text}]
let lastScore = null;
let busy = false;

function renderScenarios() {
  if (!scenarioList.length) return;
  $("scenario-grid").replaceChildren(...scenarioList.map((s) => {
    const { title, teaser } = scenarioText(s);
    return el("button", { class: "scenario", type: "button", onclick: () => startScenario(s.id) },
      el("b", {}, title), el("span", {}, teaser));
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
}

function addBubble(role, text = "") {
  const who = role === "model" ? t("who_scammer") : role === "user" ? t("who_you") : null;
  const body = el("span", {}, text);
  const bubble = el("div", { class: `bubble ${role}` }, who ? el("span", { class: "who" }, who) : null, body);
  $("chat").append(bubble);
  bubble.scrollIntoView({ behavior: "smooth", block: "end" });
  return body;
}

function setBusy(v) {
  busy = v;
  $("reply-btn").disabled = v;
  $("reply").disabled = v;
  $("end-btn").disabled = v;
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
      body: JSON.stringify({ scenario_id: current.id, history, message, language: lang() }),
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
    if (answer.includes("[Scam ended]")) {
      addBubble("note", t("scam_ended"));
      body.classList.remove("typing");
      await scoreChat();
    }
  } catch (err) {
    body.parentElement.className = "bubble note";
    body.textContent = t("error_prefix") + errorMessage(err);
    if (message && userBubble) {
      // the reply wasn't delivered: take it back out of the chat so the user can resend it
      userBubble.parentElement.remove();
      $("reply").value = message;
    }
  } finally {
    body.classList.remove("typing");
    setBusy(false);
    if (!$("train-chat").hidden) $("reply").focus();
  }
}

function startScenario(id) {
  if (!scenarioMap[id] || busy) return;
  current = { id };
  history = [];
  lastScore = null;
  $("chat").replaceChildren();
  $("chat-title").textContent = scenarioText(scenarioMap[id]).title;
  showTrainPart("chat");
  streamScammer(null);
}

const SENSITIVE = /\d[\d\s-]{2,}\d/;
$("reply-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("reply").value.trim();
  if (!text || busy) return;
  if (SENSITIVE.test(text) && !confirm(t("numbers_confirm"))) return;
  $("reply").value = "";
  $("reply").style.height = "auto";
  streamScammer(text, addBubble("user", text));
});
$("reply").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("reply-form").requestSubmit(); }
});
$("reply").addEventListener("input", () => {
  $("reply").style.height = "auto";
  $("reply").style.height = $("reply").scrollHeight + "px";
});
$("back").addEventListener("click", () => { if (!busy) showTrainPart("pick"); });
$("end-btn").addEventListener("click", () => {
  if (busy) return;
  if (!history.some((h) => h.role === "user")) return alert(t("reply_first"));
  scoreChat();
});

async function scoreChat() {
  setBusy(true);
  const box = $("scorecard");
  box.replaceChildren(el("p", { class: "loading" }, t("scoring")));
  showTrainPart("score");
  try {
    const card = await postJSON("/api/train/score", { scenario_id: current.id, history, language: lang() });
    renderScore(card);
  } catch (err) {
    box.replaceChildren(el("p", { class: "error" }, t("error_prefix") + errorMessage(err)),
      el("button", { class: "secondary", type: "button", onclick: () => showTrainPart("chat") }, t("back_to_chat")));
  } finally {
    setBusy(false);
  }
}

function renderScore(c) {
  lastScore = c;
  const title = scenarioText(scenarioMap[current.id]).title;
  const listenBtn = el("button", { class: "ghost", type: "button" }, t("listen"));
  listenBtn.addEventListener("click", () => speak(
    [t(`outcome_${c.outcome}`), `${c.score}/100.`, c.summary,
      ...c.tricks.map((x) => `${x.trick}: ${x.explanation}`), ...c.tips].join(" "), listenBtn));
  $("scorecard").replaceChildren(el("div", { class: "score" },
    el("div", { class: "score-top" },
      el("div", { class: "score-num" }, String(c.score)),
      el("div", {}, el("div", { class: `outcome ${c.outcome}` }, t(`outcome_${c.outcome}`)),
        el("div", {}, t("score_of", { title })))),
    el("p", {}, c.summary),
    el("h3", {}, t("tricks_used")),
    ...c.tricks.map((x) => el("div", { class: "trick" },
      el("b", {}, x.trick),
      el("span", { class: `mark ${x.spotted ? "yes" : "no"}` }, x.spotted ? t("spotted") : t("missed")),
      el("span", {}, x.explanation))),
    el("h3", {}, t("tips")),
    el("ul", {}, ...c.tips.map((tip) => el("li", {}, tip))),
    el("div", { class: "score-actions" },
      el("button", { class: "primary", type: "button", onclick: () => startScenario(current.id) }, t("try_again")),
      el("button", { class: "secondary", type: "button", onclick: () => { lastScore = null; showTrainPart("pick"); } }, t("another")),
      listenBtn),
  ));
}

// ---------------- init ----------------
let modelName = "";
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
