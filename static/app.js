// Nazar front end. All text from the server is inserted with textContent (no HTML injection).
const $ = (id) => document.getElementById(id);
const all = (selector) => document.querySelectorAll(selector);
const I18N = window.NAZAR_I18N;
const CROOKS = window.NAZAR_CROOKS;
const LANG_KEY = "nazar.language", SIZE_KEY = "nazar.largeText", BEST_KEY = "nazar.best", WARMUP_KEY = "nazar.warmupBest", STEPS_KEY = "nazar.paidSteps";
const REDUCED = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const buzz = (pattern) => {
  if (REDUCED() || !navigator.vibrate) return;
  try { navigator.vibrate(pattern); } catch { /* ignore */ }
};
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* storage unavailable */ } },
};
let currentLang = I18N[store.get(LANG_KEY)] ? store.get(LANG_KEY) : "English";
let modelName = "";
let scoreModelName = "";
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
  if (!s) return { title: "", teaser: "" };
  const tr = dict().scenarios?.[s.id];
  return tr ? { title: tr[0], teaser: tr[1] } : { title: s.title, teaser: s.teaser };
}
function crookName(id) {
  return dict().crooks?.[id] || scenarioText(scenarioMap[id]).title || id;
}

function applyTextSize() {
  document.documentElement.classList.toggle("large-text", largeText);
  $("size-toggle").setAttribute("aria-pressed", String(largeText));
  if (typeof syncHeroCrooksLayout === "function") syncHeroCrooksLayout();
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
  $("call-kb-btn").setAttribute("aria-label", t($("call-kb-btn").getAttribute("aria-expanded") === "true" ? "hide_keyboard" : "type_reply"));
  stopSpeaking();
  renderSamples();
  renderLiveExample(true);
  renderFooter();
  renderCallBannerPortrait();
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
  refreshHeroCrookLabels();
  updateHero();
}

function renderFooter() {
  const parts = t("footer").split(/(\{helpline\}|\{portal\})/);
  $("footer-help").replaceChildren(...parts.map((p) => {
    if (p === "{helpline}") return el("a", { href: "tel:1930" }, el("b", {}, "1930"));
    if (p === "{portal}") return portalLink();
    return p;
  }));
  if (modelName) {
    const label = scoreModelName && scoreModelName !== modelName
      ? t("and_join", { a: modelName, b: scoreModelName })
      : modelName;
    $("model-name").textContent = t("powered", { model: label });
  }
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
  syncHeroCrooksLayout(state);
}

// ---------------- THE CROOKS ARE WATCHING (hero bottom edge >=900px + phone example heads) ----------------
const CROOK_IDS = ["digital_arrest", "kyc_update", "job_offer", "courier_parcel", "upi_refund", "investment_tip"];
const PEEK_SIZES = ["clamp(114px, 10.5vw, 152px)", "clamp(132px, 12.2vw, 174px)", "clamp(108px, 10vw, 146px)"];
let heroPeekButtons = {};
let heroPeekGroup = 0; // 0 = first 3, 1 = last 3
let heroPeekSwapTimer = null;
let heroPeekRotateTimer = null;
let heroPeekDuckTimers = {};
let heroPeekCanShow = false;
let heroPeekState = "idle";

function buildHeroCrooks() {
  const host = $("hero-crooks");
  if (!host || !CROOKS || host.childElementCount) return;
  for (const id of CROOK_IDS) {
    const portrait = CROOKS.createPortrait(id, { cutout: true });
    const stamp = el("span", { class: "peek-caught-stamp", "aria-hidden": "true" }, t("caught_stamp"));
    const btn = el("button", {
      type: "button",
      class: "peek-btn",
      "data-crook": id,
      "aria-label": t("peek_open_label", { name: crookName(id) }),
      onclick: () => openCrookCard(id),
    }, el("span", { class: "peek-frame" }, portrait), stamp);
    heroPeekButtons[id] = btn;
    host.append(btn);
  }
  applyPeekGroup(0, false);
  buildExampleCrooks();
  syncHeroCrooksLayout();
  schedulePeekRotate();
}

function buildExampleCrooks() {
  const host = $("example-crooks");
  if (!host || !CROOKS || host.childElementCount) return;
  for (const id of ["digital_arrest", "kyc_update", "upi_refund"]) {
    host.append(el("span", { class: "example-peek" }, CROOKS.createPortrait(id, { cutout: true })));
  }
}

function refreshHeroCrookLabels() {
  for (const id of CROOK_IDS) {
    const btn = heroPeekButtons[id];
    if (!btn) continue;
    btn.setAttribute("aria-label", t("peek_open_label", { name: crookName(id) }));
    const stamp = btn.querySelector(".peek-caught-stamp");
    if (stamp) stamp.textContent = t("caught_stamp");
  }
}

function openCrookCard(id) {
  showView("train");
  if (!busy) {
    clearHangUpTimer();
    scoringInFlight = false;
    scoredThisRun = false;
    current = lastScore = null;
    stopSpeaking();
    showTrainPart("pick");
    updateHero();
  }
  requestAnimationFrame(() => {
    const card = document.querySelector(`.scenario[data-scenario-id="${id}"]`);
    if (card) {
      card.scrollIntoView({ behavior: REDUCED() ? "auto" : "smooth", block: "center" });
      card.querySelector("button")?.focus({ preventScroll: true });
    }
  });
}

function applyPeekGroup(groupIdx, animate = true) {
  heroPeekGroup = groupIdx;
  const activeIds = groupIdx === 0 ? CROOK_IDS.slice(0, 3) : CROOK_IDS.slice(3, 6);
  const showActive = () => {
    CROOK_IDS.forEach((id) => {
      const btn = heroPeekButtons[id];
      if (!btn) return;
      const slot = activeIds.indexOf(id);
      if (slot >= 0) {
        btn.hidden = false;
        btn.style.setProperty("--peek-size", PEEK_SIZES[slot]);
        btn.classList.remove("is-swapping", "is-hidden");
      } else {
        btn.hidden = true;
        btn.classList.remove("is-ducked", "is-worried", "is-caught", "is-swapping", "is-hidden");
        const svg = btn.querySelector(".crook-svg");
        if (svg) svg.classList.remove("is-worried");
      }
    });
  };
  if (!animate || REDUCED()) {
    showActive();
    return;
  }
  for (const id of CROOK_IDS) heroPeekButtons[id]?.classList.add("is-swapping");
  clearTimeout(heroPeekSwapTimer);
  heroPeekSwapTimer = setTimeout(() => {
    if (heroPeekState !== "idle" && heroPeekState !== "train") return;
    showActive();
  }, 320);
}

function schedulePeekRotate() {
  clearInterval(heroPeekRotateTimer);
  heroPeekRotateTimer = setInterval(() => {
    if (REDUCED() || document.hidden || !heroPeekCanShow) return;
    if (heroPeekState !== "idle" && heroPeekState !== "train") return;
    applyPeekGroup(heroPeekGroup === 0 ? 1 : 0, true);
  }, 7000);
}

function resetCaughtFit(btn) {
  if (!btn) return;
  btn.style.removeProperty("--caught-y");
  btn.style.removeProperty("--caught-scale");
}

function fitCaughtCrook(btn) {
  const hero = document.querySelector(".hero");
  const ht = document.querySelector(".hero-text");
  const stamp = btn?.querySelector(".peek-caught-stamp");
  if (!hero || !ht || !btn || !stamp) return;
  const free = hero.getBoundingClientRect().bottom - ht.getBoundingClientRect().bottom;
  if (free < 110) {
    resetCaughtFit(btn);
    heroPeekCanShow = false;
    $("hero-crooks")?.classList.remove("can-show");
    $("hero-spotlight")?.classList.remove("on");
    return;
  }
  const baseH = btn.offsetHeight;
  if (!baseH) return;
  const rad = (9 * Math.PI) / 180;
  const stampH = stamp.offsetHeight * Math.cos(rad) + stamp.offsetWidth * Math.sin(rad);
  const stampCenterY = stamp.offsetTop + stamp.offsetHeight / 2;
  const stampTopFromBtnTop = stampCenterY - stampH / 2;
  const unscaledVisualH = baseH - Math.min(0, stampTopFromBtnTop);
  const defaultY = 0.04 * baseH;
  const defaultScale = 1.12;
  const defaultRestingH = defaultScale * unscaledVisualH - defaultY;
  const available = free - 16;

  if (defaultRestingH <= available) {
    resetCaughtFit(btn);
    return;
  }
  const extraDropMax = Math.min(18, baseH * 0.10);
  const yPx = Math.min(defaultY + extraDropMax, Math.max(defaultY, defaultRestingH - available + defaultY));
  const targetScale = Math.min(defaultScale, Math.max(0.56, (available + yPx) / unscaledVisualH));
  let finalYPx = yPx;
  if (targetScale * unscaledVisualH - finalYPx > available) {
    finalYPx = Math.ceil(targetScale * unscaledVisualH - available);
  }
  btn.style.setProperty("--caught-y", `${finalYPx.toFixed(1)}px`);
  btn.style.setProperty("--caught-scale", targetScale.toFixed(3));
}

function syncHeroCrooksLayout(nextState) {
  const host = $("hero-crooks");
  const hero = document.querySelector(".hero");
  const ht = document.querySelector(".hero-text");
  if (!host || !hero || !ht) return;
  const state = nextState || document.body.dataset.state || "idle";
  const wide = matchMedia("(min-width: 900px)").matches;
  const free = hero.getBoundingClientRect().bottom - ht.getBoundingClientRect().bottom;
  const minFree = state === "scam" ? 110 : 120;
  heroPeekCanShow = wide && free >= minFree;
  host.classList.toggle("can-show", heroPeekCanShow);
  if (heroPeekCanShow) {
    syncHeroCrooksState(state);
  } else {
    heroPeekState = state;
    $("hero-spotlight")?.classList.remove("on");
  }
}

function syncHeroCrooksState(state) {
  heroPeekState = state;
  const spot = $("hero-spotlight");
  if (!spot || !CROOK_IDS.length || !Object.keys(heroPeekButtons).length) return;
  clearTimeout(heroPeekSwapTimer);
  spot.classList.remove("on");

  if (state === "scam") {
    const targetId = lastVerdict?.practice_scenario && heroPeekButtons[lastVerdict.practice_scenario]
      ? lastVerdict.practice_scenario
      : null;
    for (const id of CROOK_IDS) {
      const btn = heroPeekButtons[id];
      const svg = btn.querySelector(".crook-svg");
      if (svg) svg.classList.remove("is-worried");
      const pupils = btn.querySelector(".crook-pupils");
      if (pupils) pupils.style.transform = "";
      btn.classList.remove("is-ducked", "is-swapping");
      if (id === targetId) {
        btn.hidden = false;
        btn.style.setProperty("--peek-size", "clamp(132px, 12.2vw, 174px)");
        btn.classList.remove("is-hidden");
        btn.classList.add("is-caught");
      } else {
        resetCaughtFit(btn);
        btn.classList.remove("is-caught");
        btn.classList.add("is-hidden");
        btn.hidden = true;
      }
    }
    if (targetId && heroPeekCanShow) {
      const targetBtn = heroPeekButtons[targetId];
      fitCaughtCrook(targetBtn);
      if (heroPeekCanShow) {
        requestAnimationFrame(() => {
          if (!heroPeekCanShow || heroPeekState !== "scam") return;
          const heroRect = document.querySelector(".hero").getBoundingClientRect();
          const btnRect = targetBtn.getBoundingClientRect();
          if (heroRect.width) {
            spot.style.setProperty("--spot-x", `${btnRect.left - heroRect.left + btnRect.width / 2}px`);
          }
          spot.classList.add("on");
        });
      }
    }
    return;
  }

  if (state === "safe" || state === "help") {
    for (const id of CROOK_IDS) {
      const btn = heroPeekButtons[id];
      resetCaughtFit(btn);
      btn.classList.remove("is-caught", "is-worried", "is-ducked", "is-swapping");
      btn.querySelector(".crook-svg")?.classList.remove("is-worried");
      btn.classList.add("is-hidden");
    }
    return;
  }

  // Restore current trio for idle / train / scanning / help / suspicious
  applyPeekGroup(heroPeekGroup, false);
  const eyeRect = $("eye")?.getBoundingClientRect();
  for (const id of CROOK_IDS) {
    const btn = heroPeekButtons[id];
    const svg = btn.querySelector(".crook-svg");
    const pupils = btn.querySelector(".crook-pupils");
    resetCaughtFit(btn);
    btn.classList.remove("is-caught", "is-hidden");
    if (state === "scanning") {
      if (svg) svg.classList.add("is-worried");
      if (pupils && eyeRect && !btn.hidden) {
        const r = btn.getBoundingClientRect();
        const dx = eyeRect.left + eyeRect.width / 2 - (r.left + r.width / 2);
        const dy = eyeRect.top + eyeRect.height / 2 - (r.top + r.height / 2);
        const dist = Math.hypot(dx, dy) || 1;
        pupils.style.transform = `translate(${((dx / dist) * 2.2).toFixed(2)}px, ${((dy / dist) * 2.2).toFixed(2)}px)`;
      }
    } else {
      if (svg) svg.classList.remove("is-worried");
    }
  }
}

function updateHeroCrooksPointer(x, y) {
  if (!heroPeekCanShow || REDUCED()) return;
  if (heroPeekState !== "idle" && heroPeekState !== "train") return;
  const heroRect = document.querySelector(".hero")?.getBoundingClientRect();
  if (!heroRect) return;
  for (const id of CROOK_IDS) {
    const btn = heroPeekButtons[id];
    if (!btn || btn.hidden || btn.classList.contains("is-swapping")) continue;
    const r = btn.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const restCy = heroRect.bottom - r.height * 0.38;
    const dist = Math.hypot(x - cx, y - restCy);
    if (dist < 90 && !btn.classList.contains("is-ducked")) {
      btn.classList.add("is-ducked");
      clearTimeout(heroPeekDuckTimers[id]);
      heroPeekDuckTimers[id] = setTimeout(() => {
        btn.classList.remove("is-ducked");
      }, 1500);
    }
    const pupils = btn.querySelector(".crook-pupils");
    if (pupils) {
      const d = dist || 1;
      const nx = ((x - cx) / d) * Math.min(1, d / 160);
      const ny = ((y - restCy) / d) * Math.min(1, d / 160);
      pupils.style.transform = `translate(${(nx * 2.6).toFixed(2)}px, ${(ny * 1.8).toFixed(2)}px)`;
    }
  }
}

window.addEventListener("resize", () => {
  syncHeroCrooksLayout();
  drawExampleLines();
}, { passive: true });
document.fonts?.ready?.then(() => {
  syncHeroCrooksLayout();
  drawExampleLines();
});

function lookAt(x, y) {
  updateHeroCrooksPointer(x, y);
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

function makeWatchEye() {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 200 200");
  svg.setAttribute("class", "wait-eye");
  svg.setAttribute("aria-hidden", "true");
  const add = (tag, attrs) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    svg.append(n);
    return n;
  };
  add("path", { d: "M100 16C126 16 148 25 166 36C172 40 175 46 175 53V94C175 138 148 168 106 186C102 188 98 188 94 186C52 168 25 138 25 94V53C25 46 28 40 34 36C52 25 74 16 100 16Z", fill: "#1236C9" });
  add("path", { d: "M46 95C61 71 79 60 100 60C121 60 139 71 154 95C139 119 121 130 100 130C79 130 61 119 46 95Z", fill: "#FFFFFF" });
  const g = document.createElementNS(NS, "g");
  g.setAttribute("class", "we-pupil");
  const iris = document.createElementNS(NS, "circle");
  iris.setAttribute("cx", "100"); iris.setAttribute("cy", "95"); iris.setAttribute("r", "24"); iris.setAttribute("fill", "#5CB8F2");
  const pupil = document.createElementNS(NS, "circle");
  pupil.setAttribute("cx", "100"); pupil.setAttribute("cy", "95"); pupil.setAttribute("r", "12"); pupil.setAttribute("fill", "#070B1F");
  const glint = document.createElementNS(NS, "circle");
  glint.setAttribute("cx", "94"); glint.setAttribute("cy", "88"); glint.setAttribute("r", "4"); glint.setAttribute("fill", "#FFFFFF");
  g.append(iris, pupil, glint);
  svg.append(g);
  return svg;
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

// ---------------- HOME LIVE LOOPING EXAMPLE (drawn example, never an AI result) ----------------
let exIndex = 0;
let exTimers = [];
let exInView = true;
let exMarkEls = [];
let exLabelEls = [];

function isExamplePaused() {
  return (
    REDUCED() ||
    !exInView ||
    document.hidden ||
    view !== "check" ||
    $("check-extras").hidden ||
    checking ||
    Boolean(lastVerdict) ||
    Boolean($("check-text").value.trim()) ||
    Boolean(pendingImage) ||
    Boolean(pendingAudio) ||
    Boolean(recorder)
  );
}

function clearExTimers() {
  for (const id of exTimers) clearTimeout(id);
  exTimers = [];
}

function drawExampleLines(litCount = exLabelEls.length) {
  const svg = $("ex-lines");
  const grid = $("ex-grid");
  if (!svg || !grid || !exMarkEls.length || !exLabelEls.length) return;
  const gRect = grid.getBoundingClientRect();
  if (!gRect.width || getComputedStyle(svg).display === "none") {
    svg.replaceChildren();
    return;
  }
  svg.setAttribute("viewBox", `0 0 ${gRect.width} ${gRect.height}`);
  const NS = "http://www.w3.org/2000/svg";
  const paths = [];
  for (let i = 0; i < Math.min(exMarkEls.length, exLabelEls.length); i++) {
    const rects = exMarkEls[i].getClientRects();
    const mRect = rects[rects.length - 1] || exMarkEls[i].getBoundingClientRect();
    const lRect = exLabelEls[i].getBoundingClientRect();
    if (!mRect.width || !lRect.width) continue;
    const x1 = mRect.right - gRect.left + 2;
    const y1 = mRect.top + mRect.height / 2 - gRect.top;
    const x2 = lRect.left - gRect.left - 3;
    const y2 = lRect.top + lRect.height / 2 - gRect.top;
    const cx = x1 + (x2 - x1) * 0.55;
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", `M${x1.toFixed(1)} ${y1.toFixed(1)} C${cx.toFixed(1)} ${y1.toFixed(1)} ${cx.toFixed(1)} ${y2.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`);
    if (i < litCount || exLabelEls[i].classList.contains("on")) path.classList.add("on");
    paths.push(path);
  }
  svg.replaceChildren(...paths);
}

function populateExampleDOM(item) {
  $("ex-sender").textContent = item.sender;
  const textNode = $("ex-text");
  const labelsNode = $("ex-labels");
  const text = item.text;
  const spans = [];
  for (let i = 0; i < item.marks.length; i++) {
    const [phrase, label] = item.marks[i];
    const at = text.toLowerCase().indexOf(phrase.toLowerCase());
    if (at >= 0) spans.push({ at, end: at + phrase.length, label, i });
  }
  spans.sort((a, b) => a.at - b.at);

  const pieces = [];
  exMarkEls = [];
  exLabelEls = [];
  let cursor = 0;
  spans.forEach((s, idx) => {
    if (s.at < cursor) return;
    if (s.at > cursor) pieces.push(text.slice(cursor, s.at));
    const mk = el("mark", { class: "ex-mark" }, text.slice(s.at, s.end));
    exMarkEls.push(mk);
    pieces.push(mk);
    cursor = s.end;

    const li = el("li", { class: "ex-label" },
      el("span", { class: "dot-num", "aria-hidden": "true" }, String(idx + 1)),
      el("span", {}, s.label));
    exLabelEls.push(li);
  });
  if (cursor < text.length) pieces.push(text.slice(cursor));
  textNode.replaceChildren(...pieces);
  labelsNode.replaceChildren(...exLabelEls);
  const verdict = $("ex-verdict");
  if (verdict) verdict.classList.remove("on");
  const doLine = $("ex-verdict-do");
  if (doLine) doLine.textContent = dict().example_do?.[exIndex] || "";
}

function renderLiveExample(reset = false) {
  clearExTimers();
  const list = dict().live_examples || [];
  if (!list.length) return;
  if (reset) exIndex = exIndex % list.length;
  const item = list[exIndex];
  const phone = $("ex-phone");
  phone.classList.remove("fading");
  populateExampleDOM(item);
  const verdict = $("ex-verdict");

  // Reduced motion or paused: show final state statically, zero loop
  if (REDUCED() || isExamplePaused()) {
    for (const mk of exMarkEls) mk.classList.add("on");
    for (const lb of exLabelEls) lb.classList.add("on");
    if (verdict) verdict.classList.add("on");
    requestAnimationFrame(() => drawExampleLines(exLabelEls.length));
    return;
  }

  requestAnimationFrame(() => drawExampleLines(0));

  const scan = $("ex-scan");
  scan.classList.remove("sweeping");
  void scan.offsetWidth;
  scan.classList.add("sweeping");

  exMarkEls.forEach((mk, idx) => {
    exTimers.push(setTimeout(() => {
      if (isExamplePaused()) return;
      mk.classList.add("on");
      exLabelEls[idx]?.classList.add("on");
      drawExampleLines(idx + 1);
      if (document.body.dataset.state === "idle") lookAtElement(mk);
    }, 950 + idx * 920));
  });

  const verdictAt = 950 + exMarkEls.length * 920 + 220;
  exTimers.push(setTimeout(() => {
    if (isExamplePaused()) return;
    if (verdict) verdict.classList.add("on");
  }, verdictAt));

  const holdAt = verdictAt + 2700;
  exTimers.push(setTimeout(() => {
    if (isExamplePaused()) return;
    phone.classList.add("fading");
    exTimers.push(setTimeout(() => {
      if (isExamplePaused()) return;
      exIndex = (exIndex + 1) % list.length;
      renderLiveExample(false);
    }, 420));
  }, holdAt));
}

function syncExampleLoop() {
  if (isExamplePaused()) {
    clearExTimers();
    $("ex-scan").classList.remove("sweeping");
  } else {
    renderLiveExample(false);
  }
}

if ("IntersectionObserver" in window) {
  const obs = new IntersectionObserver((entries) => {
    exInView = entries[0]?.isIntersecting ?? true;
    syncExampleLoop();
  }, { threshold: 0.15 });
  obs.observe($("live-example"));
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopSpeaking();
  syncExampleLoop();
});

// ---------------- circular waveform ring for active call ----------------
const RING_BARS = 36;
function buildRingWave() {
  const svg = $("call-ring-wave");
  if (!svg || svg.childElementCount) return;
  const NS = "http://www.w3.org/2000/svg";
  const cx = 130, cy = 130, r = 98;
  for (let i = 0; i < RING_BARS; i++) {
    const angle = (i / RING_BARS) * Math.PI * 2 - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    const deg = (angle * 180) / Math.PI + 90;
    const rect = document.createElementNS(NS, "rect");
    rect.setAttribute("x", (x - 2.2).toFixed(2));
    rect.setAttribute("y", (y - 20).toFixed(2));
    rect.setAttribute("width", "4.4");
    rect.setAttribute("height", "20");
    rect.setAttribute("rx", "2.2");
    rect.setAttribute("transform", `rotate(${deg.toFixed(1)} ${x.toFixed(2)} ${y.toFixed(2)})`);
    rect.style.transform = "scaleY(0.24)";
    svg.append(rect);
  }
}
buildRingWave();

// ---------------- subtitles in step with the sound ----------------
let subtitleTimer = null;
function splitSubtitleChunks(rawText) {
  const clean = (rawText || "").replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const words = clean.split(" ");
  const chunks = [];
  let buf = [];
  for (const w of words) {
    buf.push(w);
    const len = buf.join(" ").length;
    if (len >= 68 || (/[.!?।]$/.test(w) && buf.length >= 4)) {
      chunks.push(buf.join(" "));
      buf = [];
    }
  }
  if (buf.length) chunks.push(buf.join(" "));
  return chunks.length ? chunks : [clean];
}

function clearSubtitleTimer() {
  clearInterval(subtitleTimer);
  subtitleTimer = null;
}

function playSubtitles(fullText, durationSec = 0) {
  clearSubtitleTimer();
  const box = $("call-subtitle");
  const chunks = splitSubtitleChunks(fullText);
  if (!chunks.length) {
    box.textContent = "";
    return;
  }
  box.textContent = chunks[0];
  if (chunks.length <= 1) return;
  const estTotalMs = durationSec > 0
    ? durationSec * 1000
    : Math.max(2400, Math.min(18000, fullText.length * 62));
  const stepMs = Math.max(1500, estTotalMs / chunks.length);
  let idx = 0;
  subtitleTimer = setInterval(() => {
    if (!current?.call) return clearSubtitleTimer();
    idx += 1;
    if (idx >= chunks.length) return clearSubtitleTimer();
    box.textContent = chunks[idx];
  }, stepMs);
}

// ---------------- read aloud & real Gemini voice for practice calls ----------------
const GREETING_FILES = {
  English: "call-hello-en.wav",
  Hindi: "call-hello-hi.wav",
  Telugu: "call-hello-te.wav",
};
// Populated once greeting clips are present in static/samples/ (avoids 404 console noise when absent)
const AVAILABLE_GREETINGS = new Set(["call-hello-en.wav", "call-hello-hi.wav", "call-hello-te.wav"]);

let speakingBtn = null;
let callAudioCtx = null, callAudioSource = null, callAudioAbort = null, callAudioRaf = null, callAudioSeq = 0;
let callGreetingSource = null, callGreetingActive = false, callFirstPrefetch = null;
let fallbackWaveTimer = null;

function unlockCallAudio() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!callAudioCtx || callAudioCtx.state === "closed") callAudioCtx = new AudioCtx();
    if (callAudioCtx.state === "suspended") callAudioCtx.resume().catch(() => {});
  } catch { /* ignore */ }
}

function resetRingBars() {
  const stage = $("call-ring-stage");
  if (stage) stage.classList.remove("speaking");
  for (const bar of all("#call-ring-wave rect")) bar.style.transform = "scaleY(0.24)";
  for (const ring of all("#call-ambient-rings i")) {
    ring.style.transform = "";
    ring.style.opacity = "";
  }
}

function clearFirstPrefetch() {
  if (!callFirstPrefetch) return;
  clearTimeout(callFirstPrefetch.timer);
  try { callFirstPrefetch.ac.abort(); } catch { /* ignore */ }
  callFirstPrefetch = null;
}

function stopCallAudio() {
  callAudioSeq += 1;
  clearFirstPrefetch();
  callGreetingActive = false;
  clearSubtitleTimer();
  clearInterval(fallbackWaveTimer);
  fallbackWaveTimer = null;
  if (callAudioAbort) { callAudioAbort.abort(); callAudioAbort = null; }
  if (callAudioRaf) { cancelAnimationFrame(callAudioRaf); callAudioRaf = null; }
  if (callGreetingSource) {
    try { callGreetingSource.onended = null; callGreetingSource.stop(); } catch { /* ignore */ }
    callGreetingSource = null;
  }
  if (callAudioSource) {
    try { callAudioSource.onended = null; callAudioSource.stop(); } catch { /* ignore */ }
    callAudioSource = null;
  }
  const wave = $("call-wave");
  if (wave) wave.classList.remove("live");
  resetRingBars();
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
  const stage = $("call-ring-stage");
  if (stage) stage.classList.toggle("speaking", Boolean(on && current?.call));
  if (!on) {
    for (const bar of all("#call-wave .wave-bars i")) bar.style.transform = "";
    resetRingBars();
  }
}

function driveWaveFromBuffer(decoded, seq, onEnded) {
  if (!callAudioCtx) return;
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
  const ringBars = [...all("#call-ring-wave rect")];
  const ambientRings = [...all("#call-ambient-rings i")];
  const tick = () => {
    if (seq !== callAudioSeq || !callAudioSource) return;
    analyser.getByteFrequencyData(bins);
    let sum = 0;
    for (let i = 0; i < bins.length; i++) sum += bins[i];
    const avg = bins.length ? sum / (bins.length * 255) : 0;
    for (let i = 0; i < bars.length; i++) {
      const v = (bins[i % bins.length] || 0) / 255;
      bars[i].style.transform = `scaleY(${Math.max(0.18, v).toFixed(2)})`;
    }
    for (let i = 0; i < ringBars.length; i++) {
      const v = (bins[i % bins.length] || 0) / 255;
      ringBars[i].style.transform = `scaleY(${(0.22 + v * 1.15).toFixed(2)})`;
    }
    if (!REDUCED()) {
      for (let i = 0; i < ambientRings.length; i++) {
        const boost = avg * (0.08 + i * 0.045);
        ambientRings[i].style.transform = `translate(-50%, -50%) scale(${(1 + boost).toFixed(3)})`;
        ambientRings[i].style.opacity = (0.38 + avg * 0.5).toFixed(2);
      }
    }
    callAudioRaf = requestAnimationFrame(tick);
  };
  src.onended = () => {
    if (seq !== callAudioSeq) return;
    callAudioSource = null;
    if (callAudioRaf) { cancelAnimationFrame(callAudioRaf); callAudioRaf = null; }
    setCallWave(false, false);
    if (onEnded) onEnded();
  };
  src.start(0);
  tick();
}

function speakBrowserFallback(clean, seq) {
  if (seq !== callAudioSeq || !current?.call) return;
  const ok = say(clean, {
    rate: 1.05,
    onstart: () => {
      if (seq !== callAudioSeq) return;
      setCallWave(true, false);
      clearInterval(fallbackWaveTimer);
      if (!REDUCED()) {
        const ringBars = [...all("#call-ring-wave rect")];
        const ambientRings = [...all("#call-ambient-rings i")];
        fallbackWaveTimer = setInterval(() => {
          if (seq !== callAudioSeq || !current?.call) return clearInterval(fallbackWaveTimer);
          let sum = 0;
          for (let i = 0; i < ringBars.length; i++) {
            const s = 0.25 + Math.random() * 0.72;
            sum += s;
            ringBars[i].style.transform = `scaleY(${s.toFixed(2)})`;
          }
          const avg = ringBars.length ? sum / ringBars.length : 0.4;
          for (let i = 0; i < ambientRings.length; i++) {
            const boost = (avg - 0.25) * (0.045 + i * 0.025);
            ambientRings[i].style.transform = `translate(-50%, -50%) scale(${(1 + boost).toFixed(3)})`;
            ambientRings[i].style.opacity = (0.36 + avg * 0.34).toFixed(2);
          }
        }, 120);
      }
    },
    onend: () => {
      if (seq !== callAudioSeq) return;
      clearInterval(fallbackWaveTimer);
      fallbackWaveTimer = null;
      setCallWave(false, false);
    },
  });
  if (!ok) toast(t("no_voice_call"));
}

async function playAudioResult(clean, buf, seq) {
  if (seq !== callAudioSeq || !current?.call) return false;
  if (!buf) return false;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return false;
  if (!callAudioCtx || callAudioCtx.state === "closed") callAudioCtx = new AudioCtx();
  if (callAudioCtx.state === "suspended") await callAudioCtx.resume().catch(() => {});
  const decoded = await callAudioCtx.decodeAudioData(buf);
  if (seq !== callAudioSeq || !current?.call) return false;
  // Re-sync subtitle pacing to actual Gemini audio duration
  playSubtitles(clean, decoded.duration);
  driveWaveFromBuffer(decoded, seq);
  return true;
}

function flushPrefetchedFirstLine(seq) {
  if (seq !== callAudioSeq || !current?.call || !callFirstPrefetch || callFirstPrefetch.seq !== seq) return;
  const pf = callFirstPrefetch;
  callFirstPrefetch = null;
  callAudioAbort = pf.ac;
  playSubtitles(pf.text, 0);
  pf.promise
    .then((res) => {
      if (pf.seq !== callAudioSeq || !current?.call) return;
      if (res?.buf) return playAudioResult(pf.text, res.buf, pf.seq).then((ok) => {
        if (!ok) speakBrowserFallback(pf.text, pf.seq);
      });
      speakBrowserFallback(pf.text, pf.seq);
    })
    .catch(() => {
      speakBrowserFallback(pf.text, pf.seq);
    })
    .finally(() => {
      clearTimeout(pf.timer);
      if (callAudioAbort === pf.ac) callAudioAbort = null;
    });
}

function prefetchFirstCallLine(clean, seq) {
  clearFirstPrefetch();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 11000);
  const promise = fetch("/api/speak", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: clean, language: lang(), first_line: true }),
    signal: ac.signal,
  })
    .then(async (res) => {
      if (!res.ok) return { buf: null };
      const buf = await res.arrayBuffer();
      return { buf };
    })
    .catch(() => ({ buf: null }))
    .finally(() => {
      clearTimeout(timer);
    });
  callFirstPrefetch = { seq, text: clean, ac, timer, promise };
}

async function playCallGreeting() {
  const file = GREETING_FILES[lang()];
  if (!file || !AVAILABLE_GREETINGS.has(file) || !current?.call) return false;
  const greetingText = t("call_hello_text");
  const seq = callAudioSeq;
  callGreetingActive = true;
  try {
    const res = await fetch(`/static/samples/${file}`);
    if (!res.ok || seq !== callAudioSeq || !current?.call) {
      if (seq === callAudioSeq) { callGreetingActive = false; flushPrefetchedFirstLine(seq); }
      return false;
    }
    const buf = await res.arrayBuffer();
    if (seq !== callAudioSeq || !current?.call) {
      if (seq === callAudioSeq) { callGreetingActive = false; flushPrefetchedFirstLine(seq); }
      return false;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      if (seq === callAudioSeq) { callGreetingActive = false; flushPrefetchedFirstLine(seq); }
      return false;
    }
    if (!callAudioCtx || callAudioCtx.state === "closed") callAudioCtx = new AudioCtx();
    if (callAudioCtx.state === "suspended") await callAudioCtx.resume().catch(() => {});
    const decoded = await callAudioCtx.decodeAudioData(buf);
    if (seq !== callAudioSeq || !current?.call) {
      if (seq === callAudioSeq) { callGreetingActive = false; flushPrefetchedFirstLine(seq); }
      return false;
    }

    // Record greeting in history/transcript so scoring sees what the caller said
    history.unshift({ role: "model", text: greetingText });
    playSubtitles(greetingText, decoded.duration);

    driveWaveFromBuffer(decoded, seq, () => {
      callGreetingSource = null;
      callGreetingActive = false;
      flushPrefetchedFirstLine(seq);
    });
    callGreetingSource = callAudioSource;
    return true;
  } catch {
    if (seq === callAudioSeq) {
      callGreetingActive = false;
      flushPrefetchedFirstLine(seq);
    }
    return false;
  }
}

async function speakCallLine(rawText, { firstLine = false } = {}) {
  const clean = (rawText || "").replace(/\[[^\]]*\]/g, "").trim().slice(0, 600);
  if (!clean || !current?.call) return;
  if (firstLine && callGreetingActive) {
    // Request voice right away in parallel while the greeting is still playing
    prefetchFirstCallLine(clean, callAudioSeq);
    return;
  }
  stopSpeaking();
  const seq = callAudioSeq;
  const ac = new AbortController();
  callAudioAbort = ac;
  const waitMs = firstLine ? 11000 : 6500;
  const timer = setTimeout(() => ac.abort(), waitMs);
  playSubtitles(clean, 0);

  try {
    const res = await fetch("/api/speak", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: clean, language: lang(), ...(firstLine ? { first_line: true } : {}) }),
      signal: ac.signal,
    });
    if (seq !== callAudioSeq || !current?.call) return;
    if (!res.ok) return speakBrowserFallback(clean, seq);
    const buf = await res.arrayBuffer();
    if (seq !== callAudioSeq || !current?.call) return;
    const ok = await playAudioResult(clean, buf, seq);
    if (!ok) speakBrowserFallback(clean, seq);
  } catch {
    speakBrowserFallback(clean, seq);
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
  if (name !== "train" && current?.call) endCall();
  view = name;
  for (const btn of all(".tabs button")) btn.setAttribute("aria-selected", String(btn.dataset.view === name));
  for (const id of ["check", "train", "help"]) $(`view-${id}`).hidden = id !== name;
  stopSpeaking();
  $("toast").hidden = true;
  updateHero();
  syncExampleLoop();
  window.scrollTo({ top: 0 });
}
for (const btn of all(".tabs button")) btn.addEventListener("click", () => showView(btn.dataset.view));

// ---------------- CHECK (text, screenshot, voice note, recording) ----------------
let pendingImage = null;
let pendingAudio = null;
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
      syncExampleLoop();
      resolve();
    };
    reader.readAsDataURL(file);
  });
}
function clearImage() {
  pendingImage = null;
  $("file").value = "";
  $("preview-wrap").hidden = true;
  syncExampleLoop();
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
  const viewData = new DataView(buffer);
  const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) viewData.setUint8(off + i, str.charCodeAt(i)); };
  writeStr(0, "RIFF");
  viewData.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  viewData.setUint32(16, 16, true);
  viewData.setUint16(20, 1, true);
  viewData.setUint16(22, 1, true);
  viewData.setUint32(24, sampleRate, true);
  viewData.setUint32(28, sampleRate * 2, true);
  viewData.setUint16(32, 2, true);
  viewData.setUint16(34, 16, true);
  writeStr(36, "data");
  viewData.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    viewData.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buffer);
}
function downsamplePeaks(channelData, bars = 120) {
  const len = channelData.length;
  if (!len) return [];
  const step = Math.max(1, Math.floor(len / bars));
  const out = [];
  for (let i = 0; i < bars; i++) {
    const start = i * step;
    if (start >= len) break;
    const end = Math.min(len, start + step);
    let max = 0;
    for (let j = start; j < end; j++) {
      const a = Math.abs(channelData[j]);
      if (a > max) max = a;
    }
    out.push(max);
  }
  const peak = Math.max(0.05, ...out);
  return out.map((v) => v / peak);
}

function peaksFromWavBytes(bytes, bars = 120) {
  if (!bytes || bytes.length < 48) return [];
  try {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let pos = 12;
    let dataOff = 44, dataLen = bytes.length - 44;
    while (pos + 8 <= bytes.length) {
      const id = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
      const sz = dv.getUint32(pos + 4, true);
      if (id === "data") { dataOff = pos + 8; dataLen = Math.min(sz, bytes.length - dataOff); break; }
      pos += 8 + sz + (sz % 2);
    }
    const sampleCount = Math.floor(dataLen / 2);
    if (sampleCount < 4) return [];
    const floats = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) floats[i] = dv.getInt16(dataOff + i * 2, true) / 0x8000;
    return downsamplePeaks(floats, bars);
  } catch { return []; }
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
  const mono = rendered.getChannelData(0);
  const wavBytes = encodeWav16kMono(mono, TARGET_SAMPLE_RATE);
  if (wavBytes.length > MAX_AUDIO_BYTES) throw new Error(t("audio_big"));
  return { wavBytes, cut, duration, samples: downsamplePeaks(mono, 120) };
}

function setPendingWav(wavBytes, { cut = false, duration = 0, samples = null } = {}) {
  if (wavBytes.length > MAX_AUDIO_BYTES) { toast(t("audio_big")); return; }
  if (pendingImage) { clearImage(); toast(t("audio_with_image")); }
  if (pendingAudio?.url) URL.revokeObjectURL(pendingAudio.url);
  const blob = new Blob([wavBytes], { type: "audio/wav" });
  const url = URL.createObjectURL(blob);
  const peaks = Array.isArray(samples) && samples.length ? samples : peaksFromWavBytes(wavBytes, 120);
  pendingAudio = { mime_type: "audio/wav", data_base64: bytesToBase64(wavBytes), url, cut, duration, samples: peaks };
  $("audio-player").src = url;
  $("audio-note").textContent = cut ? t("audio_cut") : "";
  $("audio-note").hidden = !cut;
  $("audio-wrap").hidden = false;
  if (cut) toast(t("audio_cut"));
  syncExampleLoop();
}

async function setAudioFile(file) {
  if (!file) return;
  stopRecording();
  try {
    const buf = await file.arrayBuffer();
    const { wavBytes, cut, duration, samples } = await decodeToWav16k(buf);
    setPendingWav(wavBytes, { cut, duration, samples });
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
  syncExampleLoop();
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
  syncExampleLoop();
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
      const { wavBytes, cut, duration, samples } = await decodeToWav16k(buf);
      setPendingWav(wavBytes, { cut, duration, samples });
    } catch {
      toast(t("audio_invalid"));
    }
  };
  mr.start();
  $("record-wrap").hidden = false;
  syncExampleLoop();
  const started = Date.now();
  $("record-timer").textContent = "0:00";
  recTimer = setInterval(() => {
    const sec = Math.min(MAX_AUDIO_SECONDS, Math.floor((Date.now() - started) / 1000));
    $("record-timer").textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    if (sec >= MAX_AUDIO_SECONDS) stopRecording();
  }, 250);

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
  } catch { /* fallback */ }
}

const syncClear = () => {
  $("clear-text").hidden = !$("check-text").value;
  syncExampleLoop();
};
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

function sampleKindIcon(kind) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  const add = (tag, attrs) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    svg.append(n);
  };
  if (kind === "image") {
    add("rect", { x: "3", y: "5", width: "18", height: "14", rx: "2.5" });
    add("circle", { cx: "8.5", cy: "10", r: "1.5" });
    add("path", { d: "m21 16-5-5-7 7" });
  } else if (kind === "audio") {
    add("path", { d: "M4 12v1M8 9v7M12 6v12M16 9v7M20 11v3" });
  } else {
    add("path", { d: "M4 5h16v11H10l-5 4v-4H4z" });
    add("path", { d: "M8 9h8M8 12h5" });
  }
  return svg;
}

function makeSampleButton({ kind, title, startHere = false, onclick }) {
  const kindLabel = t(kind === "image" ? "sample_kind_image" : kind === "audio" ? "sample_kind_audio" : "sample_kind_text");
  return el("button", { class: `sample-btn${startHere ? " is-start" : ""}`, type: "button", onclick },
    el("span", { class: `sample-icon ${kind}` }, sampleKindIcon(kind)),
    el("span", { class: "sample-copy" },
      el("strong", {}, title),
      el("small", {}, kindLabel)),
    startHere ? el("span", { class: "sample-start" }, t("sample_start_here")) : null);
}

function renderSamples() {
  const photo = makeSampleButton({
    kind: "image",
    title: t("sample_photo"),
    startHere: true,
    onclick: async () => {
      const blob = await fetch("/static/samples/police-whatsapp.jpg").then((r) => r.blob()).catch(() => null);
      if (!blob) return toast(t("error_network"));
      $("check-text").value = "";
      syncClear();
      await setImage(blob);
    },
  });
  const audioSample = makeSampleButton({
    kind: "audio",
    title: t("sample_audio"),
    onclick: async () => {
      const res = await fetch("/static/samples/scam-call.wav").catch(() => null);
      if (!res || !res.ok) return toast(t("error_network"));
      const bytes = new Uint8Array(await res.arrayBuffer());
      $("check-text").value = "";
      syncClear();
      clearImage();
      setPendingWav(bytes, { cut: false, duration: 0 });
    },
  });
  $("sample-chips").replaceChildren(
    photo,
    audioSample,
    ...dict().samples.map(([label, text]) => makeSampleButton({
      kind: "text",
      title: label,
      onclick: () => {
        clearImage();
        clearAudio();
        $("check-text").value = text;
        syncClear();
      },
    })));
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
  $("check-form").hidden = $("check-extras").hidden = false;
  updateHero();
  syncExampleLoop();
  window.scrollTo({ top: 0 });
}

// ---------- honest scan animation ----------
let scanTimer = null;
let scanChecksTimer = null;
let scanCheckIdx = 0;

function drawScanWaveform(canvas, samples) {
  if (!canvas || !samples?.length) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(280, canvas.clientWidth || 520);
  const h = Math.max(120, canvas.clientHeight || 160);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);
  const n = Math.min(samples.length, Math.max(48, Math.floor(w / 6)));
  const gap = 2.5;
  const barW = Math.max(2, (w - gap * (n - 1)) / n);
  const mid = h / 2;
  ctx.fillStyle = "#1236C9";
  for (let i = 0; i < n; i++) {
    const srcIdx = Math.floor((i / n) * samples.length);
    const amp = Math.max(0.08, samples[srcIdx] || 0);
    const barH = amp * (h * 0.84);
    const x = i * (barW + gap);
    const y = mid - barH / 2;
    ctx.beginPath();
    ctx.roundRect(x, y, barW, barH, barW / 2);
    ctx.fill();
  }
}

function startScanStage(text, imageUrl, isAudio) {
  const media = $("scan-media");
  if (imageUrl) {
    media.replaceChildren(el("img", { src: imageUrl, alt: t("scan_preview_alt") }));
  } else if (isAudio) {
    const samples = pendingAudio?.samples;
    if (samples?.length) {
      const canvas = el("canvas", { class: "scan-wave-canvas", "aria-hidden": "true" });
      media.replaceChildren(canvas);
      requestAnimationFrame(() => drawScanWaveform(canvas, samples));
    } else {
      const wave = el("div", { class: "scan-wave", "aria-hidden": "true" },
        ...Array.from({ length: 16 }, () => el("i")));
      media.replaceChildren(wave);
    }
  } else {
    media.replaceChildren(el("p", { class: "scan-snippet-bubble" }, text.slice(0, 420)));
  }
  const checks = dict().scan_checks || [];
  const checkEls = checks.map((label, idx) => el("li", { class: idx === 0 ? "is-lit" : "" }, label));
  $("scan-checks").replaceChildren(...checkEls);
  scanCheckIdx = 0;
  clearInterval(scanChecksTimer);
  if (!REDUCED() && checkEls.length > 1) {
    scanChecksTimer = setInterval(() => {
      if (!checking) return clearInterval(scanChecksTimer);
      scanCheckIdx = (scanCheckIdx + 1) % checkEls.length;
      checkEls.forEach((li, idx) => li.classList.toggle("is-lit", idx === scanCheckIdx));
    }, 1100);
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
  clearInterval(scanChecksTimer);
  scanChecksTimer = null;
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
      const topPct = Math.max(0, y1 - 1);
      const heightPct = Math.min(100 - topPct, y2 - y1 + 1.5);
      box.style.top = `calc(${topPct}% - 5px)`;
      box.style.left = `calc(${x1}% - 5px)`;
      box.style.height = `calc(${heightPct}% + 10px)`;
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
  let peekNode = null;
  if (bad && scenario) {
    const receivedScam = (v.transcript ? v.transcript : `${v.scam_type}. ${v.summary}`).slice(0, 780);
    const go = (call) => () => { showView("train"); (call ? ringCall : startScenario)(scenario.id, { case: receivedScam }); };
    peekNode = CROOKS ? el("div", { class: "beat-peek", "aria-hidden": "true" }, CROOKS.createPortrait(scenario.id, { cutout: true })) : null;
    beatCard = el("div", { class: "beat-wrap" },
      peekNode,
      el("section", { class: "beat" },
        el("h2", {}, t("beat_title")),
        el("p", {}, t("beat_text")),
        el("div", { class: "row" },
          el("button", { class: "light", type: "button", onclick: go(false) }, t("beat_chat")),
          el("button", { class: "light alt", type: "button", onclick: go(true) }, t("beat_call")))));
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

  if (peekNode) {
    if (REDUCED() || !("IntersectionObserver" in window)) {
      peekNode.classList.add("popped");
    } else {
      const target = peekNode.closest(".beat-wrap") || peekNode;
      const r = target.getBoundingClientRect();
      if (r.top < window.innerHeight && r.bottom > 0) {
        requestAnimationFrame(() => peekNode.classList.add("popped"));
      } else {
        const obs = new IntersectionObserver((entries) => {
          if (entries[0]?.isIntersecting) {
            obs.disconnect();
            requestAnimationFrame(() => peekNode.classList.add("popped"));
          }
        }, { threshold: 0.05 });
        obs.observe(target);
      }
    }
  }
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
  $("check-form").hidden = $("check-extras").hidden = true;
  stopSpeaking();
  lastVerdict = null;
  checking = true;
  clearExTimers();
  startScanStage(text, pendingImage?.url || null, Boolean(audio));
  updateHero();
  window.scrollTo({ top: 0, behavior: REDUCED() ? "auto" : "smooth" });
  let scanFromRect = null;
  try {
    const verdict = await postJSON("/api/check", { text: text || null, image, audio, language: lang() });
    if (checked.image) {
      const sImg = $("scan-media")?.querySelector("img");
      const r = sImg?.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0) scanFromRect = r;
    }
    checking = false;
    stopScanStage();
    renderVerdict(verdict);
    if (verdict.risk === "scam") buzz([40]);
    if (scanFromRect && !REDUCED()) {
      requestAnimationFrame(() => {
        const tImg = $("verdict").querySelector(".trap-img img");
        if (!tImg) return;
        const toRect = tImg.getBoundingClientRect();
        if (!toRect.width || !toRect.height) return;
        const dx = scanFromRect.left - toRect.left;
        const dy = scanFromRect.top - toRect.top;
        const sx = scanFromRect.width / toRect.width;
        const sy = scanFromRect.height / toRect.height;
        tImg.style.transformOrigin = "top left";
        tImg.style.transition = "none";
        tImg.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
        void tImg.offsetWidth;
        tImg.style.transition = "transform 0.42s cubic-bezier(.16, 1, .3, 1)";
        tImg.style.transform = "none";
        setTimeout(() => {
          tImg.style.transition = "";
          tImg.style.transform = "";
          tImg.style.transformOrigin = "";
        }, 460);
      });
    }
  } catch (err) {
    $("verdict").replaceChildren(el("p", { class: "error", role: "alert" }, errorMessage(err)));
    $("verdict").hidden = false;
    $("check-form").hidden = $("check-extras").hidden = false;
  } finally {
    checking = false;
    stopScanStage();
    $("check-btn").disabled = false;
    $("check-btn").textContent = t("check_btn");
    updateHero();
    syncExampleLoop();
  }
});

// ---------------- warning picture for the family group ----------------
function drawNazarShield(c, x, y, scale, rimColor, irisColor) {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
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
  c.fillStyle = rimColor;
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
  const disc = (cx, cy, r, color) => { c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fillStyle = color; c.fill(); };
  disc(100, 95, 25, irisColor);
  disc(100, 95, 12, "#070B1F");
  disc(94, 88.5, 4.4, "#fff");
  disc(106, 101.5, 1.9, "rgba(255,255,255,0.76)");
  c.restore();
}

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
  drawNazarShield(c, W - pad - 210, 82, 1.05, v.risk === "scam" ? "#7A0418" : "#5E3500", v.risk === "scam" ? "#FF8A96" : "#FFC867");
  const disc = (x, y, r, color) => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = color; c.fill(); };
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

// ---------------- share my win (1080x1080 canvas, zero personal data) ----------------
async function winPicture(score, scenarioId) {
  const W = 1080, H = 1080;
  const name = crookName(scenarioId);
  const heading = t("win_heading", { name });
  const sub = t("win_sub", { n: score });
  const stampText = t("beaten_stamp");
  const urlText = t("win_url");
  const family = '"Nazar Display", "Nazar Indic", system-ui, sans-serif';
  await document.fonts?.load(`700 68px "Nazar Display"`, `${heading} ${stampText}`).catch(() => {});

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d");

  // Calm deep blue backdrop
  c.fillStyle = "#1236C9";
  c.fillRect(0, 0, W, H);
  // Decorative subtle rings
  c.strokeStyle = "rgba(255,255,255,0.12)";
  c.lineWidth = 4;
  for (const r of [280, 390, 500]) {
    c.beginPath();
    c.arc(W / 2, 410, r, 0, Math.PI * 2);
    c.stroke();
  }

  // Portrait frame (rounded square)
  const px = W / 2 - 190, py = 190, ps = 380;
  c.save();
  c.beginPath();
  c.roundRect(px, py, ps, ps, 48);
  c.clip();
  c.fillStyle = CROOKS ? CROOKS.getMeta(scenarioId).bg : "#3A4454";
  c.fillRect(px, py, ps, ps);
  if (CROOKS) {
    const img = new Image();
    img.src = CROOKS.toDataUrl(scenarioId);
    await new Promise((resolve) => {
      img.onload = () => resolve();
      img.onerror = () => resolve();
    });
    if (img.complete && img.naturalWidth > 0) {
      c.filter = "grayscale(0.8) sepia(0.18) hue-rotate(175deg) saturate(0.75) brightness(0.94)";
      c.drawImage(img, px, py, ps, ps);
      c.filter = "none";
    }
  }
  c.restore();

  // White frame border around portrait
  c.strokeStyle = "rgba(255,255,255,0.28)";
  c.lineWidth = 8;
  c.beginPath();
  c.roundRect(px, py, ps, ps, 48);
  c.stroke();

  // Angled "Beaten" stamp
  c.save();
  c.translate(px + ps - 46, py + 76);
  c.rotate(-0.18);
  c.font = `700 48px ${family}`;
  const sw = c.measureText(stampText).width + 48;
  c.fillStyle = "#FFFFFF";
  c.strokeStyle = "#0B7A43";
  c.lineWidth = 8;
  c.beginPath();
  c.roundRect(-sw / 2, -40, sw, 78, 16);
  c.fill();
  c.stroke();
  c.fillStyle = "#0B7A43";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(stampText, 0, 1);
  c.restore();

  // Big score pill
  c.fillStyle = "#0B7A43";
  c.beginPath();
  c.roundRect(W / 2 - 110, py + ps - 34, 220, 74, 37);
  c.fill();
  c.fillStyle = "#FFFFFF";
  c.font = `700 46px ${family}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(`${score} / 100`, W / 2, py + ps + 4);

  // Heading & sub
  c.fillStyle = "#FFFFFF";
  c.font = `700 66px ${family}`;
  c.textBaseline = "alphabetic";
  const words = heading.split(/\s+/);
  const lines = [""];
  for (const w of words) {
    const next = lines.at(-1) ? `${lines.at(-1)} ${w}` : w;
    if (c.measureText(next).width > W - 120 && lines.at(-1)) lines.push(w);
    else lines[lines.length - 1] = next;
  }
  let ty = 710;
  for (const line of lines) { c.fillText(line, W / 2, ty); ty += 76; }
  c.fillStyle = "#D4DEFF";
  c.font = `400 36px "Nazar Indic", system-ui, sans-serif`;
  c.fillText(sub, W / 2, ty + 6);

  // Bottom bar with Nazar logo & URL
  c.fillStyle = "#0A1238";
  c.fillRect(0, H - 148, W, 148);
  drawNazarShield(c, 58, H - 124, 0.5, "#0B1F8A", "#5CB8F2");
  c.fillStyle = "#FFFFFF";
  c.font = `700 44px ${family}`;
  c.textAlign = "left";
  c.fillText("Nazar", 162, H - 60);
  c.fillStyle = "#9CC5FF";
  c.font = `400 32px "Nazar Indic", system-ui, sans-serif`;
  c.textAlign = "right";
  c.fillText(urlText, W - 64, H - 62);

  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

async function shareWin(score, scenarioId) {
  const text = `${t("win_heading", { name: crookName(scenarioId) })} (${score}/100) · ${t("win_url")}`;
  const blob = await winPicture(score, scenarioId).catch(() => null);
  const file = blob && new File([blob], "nazar-win.png", { type: "image/png" });
  if (file && navigator.canShare?.({ files: [file] })) {
    return navigator.share({ files: [file], text }).catch(() => {});
  }
  if (blob) {
    const url = URL.createObjectURL(blob);
    el("a", { href: url, download: "nazar-win.png" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast(t("win_saved"));
  }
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
  buzz([12]);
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

// ---------------- PRACTISE (six scammer characters & full-screen call) ----------------
let scenarioMap = {};
let scenarioList = [];
let current = null;
let history = [];
let lastScore = null;
let busy = false;
let scoringInFlight = false;
let scoredThisRun = false;
let hangUpTimer = null;
function clearHangUpTimer() {
  if (hangUpTimer !== null) {
    clearTimeout(hangUpTimer);
    hangUpTimer = null;
  }
}
let callTimer = null;
let callTension = 0;

function bestScores() {
  try { return JSON.parse(store.get(BEST_KEY)) || {}; } catch { return {}; }
}

function renderCallBannerPortrait() {
  const host = $("call-banner-portrait");
  if (!host || !CROOKS) return;
  host.replaceChildren(CROOKS.createPortrait("digital_arrest"));
}

function attachEyeFollow(cardEl, portraitHost) {
  if (REDUCED()) return;
  cardEl.addEventListener("pointermove", (e) => {
    const pupils = portraitHost.querySelector(".crook-pupils");
    if (!pupils) return;
    const r = portraitHost.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    const dist = Math.hypot(dx, dy) || 1;
    const nx = (dx / dist) * Math.min(1, dist / 140);
    const ny = (dy / dist) * Math.min(1, dist / 140);
    pupils.style.transform = `translate(${(nx * 2.6).toFixed(2)}px, ${(ny * 1.8).toFixed(2)}px)`;
  }, { passive: true });
  cardEl.addEventListener("pointerleave", () => {
    const pupils = portraitHost.querySelector(".crook-pupils");
    if (pupils) pupils.style.transform = "";
  });
}

function renderScenarios() {
  if (!scenarioList.length) return;
  const best = bestScores();
  const beatenCount = scenarioList.filter((s) => best[s.id] >= 80).length;
  $("progress-text").textContent = t("progress", { n: beatenCount });
  $("progress-bar").style.width = `${(beatenCount / scenarioList.length) * 100}%`;
  if (CROOKS) {
    $("progress-heads").replaceChildren(...scenarioList.map((s) => CROOKS.createMiniHead(s.id, best[s.id] >= 80)));
  }

  $("scenario-grid").replaceChildren(...scenarioList.map((s) => {
    const { title, teaser } = scenarioText(s);
    const cName = crookName(s.id);
    const isBeaten = best[s.id] >= 80;
    const meta = CROOKS ? CROOKS.getMeta(s.id) : { bg: "#E1E9FA" };
    const portraitBox = el("div", { class: "scenario-portrait" },
      CROOKS ? CROOKS.createPortrait(s.id, { beaten: isBeaten, full: true, label: cName }) : null);
    const speech = dict().crook_lines?.[s.id]
      ? el("div", { class: "scenario-speech", "aria-hidden": "true" }, dict().crook_lines[s.id])
      : null;
    const stage = el("div", { class: "scenario-stage" },
      portraitBox,
      speech,
      isBeaten ? el("span", { class: "scenario-stamp" }, t("beaten_stamp")) : null);
    stage.style.setProperty("--crook-bg", meta.bg);

    const card = el("article", { class: `scenario ${isBeaten ? "is-beaten" : ""}`, "data-scenario-id": s.id },
      stage,
      el("div", { class: "scenario-body" },
        el("div", { class: "scenario-head" },
          el("h3", {}, cName),
          best[s.id] != null ? el("span", { class: "best" }, t("best", { n: best[s.id] })) : null),
        el("span", { class: "scenario-kicker" }, title),
        el("p", {}, teaser)),
      el("div", { class: "row" },
        el("button", { type: "button", "aria-label": `${t("chat_btn")}: ${cName}`, onclick: () => startScenario(s.id) }, t("chat_btn")),
        el("button", { type: "button", class: "call-btn-card", "aria-label": `${t("call_btn")}: ${cName}`, onclick: () => ringCall(s.id) }, t("call_btn"))));

    attachEyeFollow(card, portraitBox);
    return card;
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
  clearHangUpTimer();
  scoringInFlight = false;
  scoredThisRun = false;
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
  if (CROOKS) {
    $("ring-portrait").replaceChildren(CROOKS.createPortrait(id, { silhouette: "#0A1238" }));
  }
  $("call-claim").textContent = t("call_claim", { title: crookName(id) });
  $("call-screen").classList.remove("closing");
  $("call-screen").hidden = false;
  $("call-accept").focus();
  buzz([500, 300, 500, 300, 500]);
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
  callTension = 0;
  $("call-heat").style.opacity = "0";
  $("train-chat").classList.remove("hanging-up");
  $("call-timer").textContent = "0:00";
  document.body.classList.add("call-locked");
  callTimer = setInterval(() => {
    const s = Math.floor((Date.now() - started) / 1000);
    $("call-timer").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }, 1000);
}
function endCall() {
  clearHangUpTimer();
  clearInterval(callTimer);
  stopCallAudio();
  recognition?.abort();
  document.body.classList.remove("call-locked");
  $("call-transcript-drawer").hidden = true;
  $("train-chat").classList.remove("hanging-up");
  $("call-heat").style.opacity = "0";
  // Return mic button to reply form when exiting call mode
  if ($("mic-btn").parentElement !== $("reply-form")) {
    $("reply-form").prepend($("mic-btn"));
  }
  $("reply-form").hidden = false;
}

function setCallKeyboardOpen(open) {
  $("reply-form").hidden = !open;
  $("train-chat").classList.toggle("kb-open", Boolean(open && current?.call));
  $("call-kb-btn").setAttribute("aria-expanded", String(open));
  $("call-kb-btn").setAttribute("aria-label", t(open ? "hide_keyboard" : "type_reply"));
  if (open) setTimeout(() => $("reply").focus(), 40);
}

$("call-kb-btn").addEventListener("click", () => {
  const isOpen = $("call-kb-btn").getAttribute("aria-expanded") === "true";
  setCallKeyboardOpen(!isOpen);
});

$("call-read-all").addEventListener("click", () => {
  const items = history.map((turn) =>
    el("div", { class: `bubble ${turn.role}` },
      el("div", { class: "who" }, t(turn.role === "model" ? "who_scammer" : "who_you")),
      el("span", {}, turn.text.replace("[Scam ended]", "").trim())));
  $("call-transcript-list").replaceChildren(...(items.length ? items : [el("p", { class: "fine" }, t("call_waiting"))]));
  $("call-transcript-drawer").hidden = false;
  $("call-transcript-close").focus();
});
$("call-transcript-close").addEventListener("click", () => {
  $("call-transcript-drawer").hidden = true;
  $("call-read-all").focus();
});
$("call-transcript-drawer").addEventListener("click", (e) => {
  if (e.target === $("call-transcript-drawer")) $("call-transcript-close").click();
});

// Focus trap inside full-screen active call view
$("train-chat").addEventListener("keydown", (e) => {
  if (!current?.call || $("train-chat").hidden) return;
  if (e.key === "Escape") {
    if (!$("call-transcript-drawer").hidden) { e.preventDefault(); $("call-transcript-close").click(); return; }
    if (!$("reply-form").hidden) { e.preventDefault(); setCallKeyboardOpen(false); $("call-kb-btn").focus(); return; }
  }
  if (e.key === "Tab") {
    const scope = $("call-transcript-drawer").hidden ? $("train-chat") : $("call-transcript-drawer");
    const focusables = [...scope.querySelectorAll("button, textarea, input, [tabindex]:not([tabindex='-1'])")]
      .filter((n) => !n.disabled && n.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0], last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});

function renderChatHead() {
  const isCall = Boolean(current.call);
  const cName = crookName(current.id);
  const sTitle = scenarioText(scenarioMap[current.id]).title;
  $("chat-title").textContent = cName;
  $("chat-scam-type").textContent = sTitle;
  $("case-note").hidden = !current.case;
  $("call-timer").hidden = !isCall;
  $("train-chat").classList.toggle("is-call", isCall);
  $("call-ring-stage").hidden = !isCall;
  $("call-caller-meta").hidden = !isCall;
  $("call-caller-name").textContent = cName;
  $("call-scam-type").textContent = sTitle;
  $("call-subtitle-box").hidden = !isCall;
  $("call-kb-btn").hidden = !isCall;
  $("call-error-bar").hidden = true;
  $("end-btn").textContent = t(isCall ? "hang_up_short" : "end_btn");

  if (CROOKS) {
    $("chat-portrait").replaceChildren(CROOKS.createPortrait(current.id));
    $("chat-portrait").classList.add("has-crook");
    if (isCall) {
      $("call-portrait").replaceChildren(CROOKS.createPortrait(current.id, { angry: callTension > 0, label: cName }));
    }
  }

  if (isCall) {
    if ($("mic-btn").parentElement !== $("call-controls-bar")) {
      $("call-controls-bar").prepend($("mic-btn"));
    }
    setCallKeyboardOpen(false);
  } else {
    if ($("mic-btn").parentElement !== $("reply-form")) {
      $("reply-form").prepend($("mic-btn"));
    }
    $("reply-form").hidden = false;
  }

  $("quick-chips").replaceChildren(...(dict().quick[current.id] || []).map((text, idx) =>
    el("button", { class: "chip", type: "button", ...(busy ? { disabled: "" } : {}), onclick: () => sendPracticeReply(text, idx === 2) }, text)));
}

function addBubble(role, text = "") {
  const body = el("span", {}, text);
  let head = null;
  if (role === "model") head = el("div", { class: "bubble-head" }, el("span", { class: "who" }, t("who_scammer")), listenButton(() => body.textContent, "bubble-listen"));
  if (role === "user") head = el("div", { class: "who" }, t("who_you"));
  const bubble = el("div", { class: `bubble ${role}` }, head, body);

  if (role === "model" && CROOKS && current && !current.call) {
    const avatar = el("span", { class: "bubble-avatar", "aria-hidden": "true" }, CROOKS.createPortrait(current.id));
    const row = el("div", { class: "bubble-row model" }, avatar, bubble);
    $("chat").append(row);
    row.scrollIntoView({ behavior: REDUCED() ? "auto" : "smooth", block: "nearest" });
  } else {
    const row = el("div", { class: `bubble-row ${role}` }, bubble);
    $("chat").append(row);
    row.scrollIntoView({ behavior: REDUCED() ? "auto" : "smooth", block: "nearest" });
  }
  return body;
}

const REFUSAL_RE = /hang\s*up|no\s*thanks|won['’]?t\s*(share|pay|send)|never|official\s*(app|letter|station)|police\s*never|real\s*jobs|sebi|not\s*paying|नहीं|काट|असली|कभी\s*नहीं|నమ్మ|కట్|నిజమైన|వద్దు/i;
function raiseCallTensionIfRefused(text, isDefiantChip) {
  if (!current?.call) return;
  if (isDefiantChip || REFUSAL_RE.test(text)) {
    callTension = Math.min(3, callTension + 1);
    const svg = $("call-portrait").querySelector(".crook-svg");
    if (svg) svg.classList.add("is-angry");
    $("call-heat").style.opacity = [0, 0.24, 0.44, 0.64][callTension];
  }
}

function setBusy(v) {
  busy = v;
  for (const id of ["reply-btn", "reply", "end-btn", "mic-btn", "back", "call-kb-btn"]) {
    if ($(id)) $(id).disabled = v;
  }
  for (const btn of all("#quick-chips button")) btn.disabled = v;
}

async function streamScammer(message, userBubble = null) {
  setBusy(true);
  let body = null;
  let waitPlaceholder = null;
  if (current.call) {
    $("call-error-bar").hidden = true;
    $("call-subtitle").textContent = t(message ? "scammer_thinking" : "call_waiting");
  } else {
    body = addBubble("model");
    waitPlaceholder = el("div", { class: "chat-wait", "aria-label": t("scammer_thinking") },
      el("span", { class: "skel-bar w85" }),
      el("span", { class: "skel-bar w60" }));
    body.replaceChildren(waitPlaceholder);
  }
  let answer = "";
  let gotFirstChunk = false;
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
          const cleanText = answer.replace("[Scam ended]", "").trim();
          if (!gotFirstChunk) {
            gotFirstChunk = true;
            if (body) body.classList.add("typing");
          }
          if (current.call) {
            if (!callGreetingActive) $("call-subtitle").textContent = cleanText;
          } else if (body) {
            body.textContent = cleanText;
          }
        } else if (data.type === "error") {
          throw httpError(data.code || 502, data.message);
        }
      }
    }
    if (message) history.push({ role: "user", text: message });
    history.push({ role: "model", text: answer });
    if (current.call) {
      speakCallLine(answer, { firstLine: !message });
    }
    if (answer.includes("[Scam ended]")) {
      if (current.call) toast(t("scam_ended"));
      else addBubble("note", t("scam_ended"));
      if (body) body.classList.remove("typing");
      await scoreChat();
    }
  } catch (err) {
    if (current.call) {
      $("call-error-bar").textContent = errorMessage(err);
      $("call-error-bar").hidden = false;
      $("call-subtitle").textContent = t("call_listening");
    } else if (body) {
      body.parentElement.className = "bubble note";
      body.textContent = errorMessage(err);
    }
    if (message && userBubble) {
      userBubble.closest(".bubble-row")?.remove();
      $("reply").value = message;
    }
    if (message && current.call) {
      $("reply").value = message;
      setCallKeyboardOpen(true);
    }
  } finally {
    if (body) body.classList.remove("typing");
    setBusy(false);
    if (!$("train-chat").hidden && !current.call && matchMedia("(pointer: fine)").matches) $("reply").focus();
  }
}

function startScenario(id, options = {}) {
  if (!scenarioMap[id] || busy) return;
  clearHangUpTimer();
  scoringInFlight = false;
  scoredThisRun = false;
  current = { id, case: options.case || null, call: Boolean(options.call) };
  history = [];
  lastScore = null;
  $("chat").replaceChildren();
  $("call-last-user").hidden = true;
  $("call-subtitle").textContent = "";
  showTrainPart("chat");
  if (current.call) beginCall();
  renderChatHead();
  updateHero();
  if (current.call) playCallGreeting();
  streamScammer(null);
  if (current.call) {
    $("end-btn").focus();
  } else {
    $("train-chat").scrollIntoView({ behavior: REDUCED() ? "auto" : "smooth", block: "start" });
  }
}

const SENSITIVE = /\d[\d\s-]{2,}\d/;
function sendPracticeReply(rawText, isDefiantChip = false) {
  const text = (rawText || "").trim();
  if (!text || busy) return;
  if (SENSITIVE.test(text.replace(/\b(1930|112)\b/g, "")) && !confirm(t("numbers_confirm"))) return;
  stopSpeaking();
  $("reply").value = "";
  $("reply").style.height = "auto";
  if (current.call) {
    $("call-last-user").textContent = `${t("you_said")}: ${text}`;
    $("call-last-user").hidden = false;
    setCallKeyboardOpen(false);
    raiseCallTensionIfRefused(text, isDefiantChip);
    streamScammer(text, null);
  } else {
    streamScammer(text, addBubble("user", text));
  }
}
$("reply-form").addEventListener("submit", (e) => { e.preventDefault(); sendPracticeReply($("reply").value, false); });
$("reply").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("reply-form").requestSubmit(); }
});
$("reply").addEventListener("input", () => {
  $("reply").style.height = "auto";
  $("reply").style.height = $("reply").scrollHeight + "px";
});
$("back").addEventListener("click", backToPick);
$("end-btn").addEventListener("click", () => {
  if (busy || scoringInFlight || scoredThisRun || hangUpTimer !== null) return;
  if (!history.some((h) => h.role === "user")) return toast(t("reply_first"));
  stopSpeaking();
  if (current?.call && !REDUCED()) {
    $("train-chat").classList.add("hanging-up");
    clearHangUpTimer();
    hangUpTimer = setTimeout(() => {
      hangUpTimer = null;
      scoreChat();
    }, 380);
  } else {
    scoreChat();
  }
});

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
$("mic-btn").hidden = !Recognition;
$("mic-btn").addEventListener("click", () => {
  if (recognition) return recognition.stop();
  stopSpeaking();
  recognition = new Recognition();
  recognition.lang = dict().speechLang;
  recognition.onresult = (e) => {
    const spoken = e.results[0][0].transcript;
    if (current?.call) {
      sendPracticeReply(spoken, false);
    } else {
      $("reply").value = spoken;
      $("reply").dispatchEvent(new Event("input"));
      $("reply").focus();
    }
  };
  recognition.onerror = (e) => { if (e.error !== "aborted") toast(t("mic_failed")); };
  recognition.onend = () => { recognition = null; $("mic-btn").classList.remove("on"); };
  $("mic-btn").classList.add("on");
  recognition.start();
});

function renderScoreWaiting() {
  return el("div", { class: "wait-panel", role: "status", "aria-live": "polite" },
    el("div", { class: "wait-head" },
      makeWatchEye(),
      el("span", { class: "wait-label" }, t("score_waiting"))),
    el("div", { class: "skel-score-row" },
      el("div", { class: "skel-ring" }),
      el("div", { class: "skel-lines" },
        el("div", { class: "skel-bar lg w60" }),
        el("div", { class: "skel-bar w45" }))),
    el("div", { class: "skel-row" },
      el("div", { class: "skel-bar w45" }),
      el("div", { class: "skel-bar w85" })),
    el("div", { class: "skel-row" },
      el("div", { class: "skel-bar w60" }),
      el("div", { class: "skel-bar w85" })));
}

async function scoreChat({ retry = false } = {}) {
  clearHangUpTimer();
  if (scoringInFlight || (scoredThisRun && !retry) || !current) return;
  scoringInFlight = true;
  setBusy(true);
  $("scorecard").replaceChildren(renderScoreWaiting());
  showTrainPart("score");
  try {
    let card;
    try {
      card = await postJSON("/api/train/score", { scenario_id: current.id, history, language: lang() });
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      card = await postJSON("/api/train/score", { scenario_id: current.id, history, language: lang() });
    }
    scoredThisRun = true;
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
    $("scorecard").replaceChildren(
      el("p", { class: "error", role: "alert" }, errorMessage(err)),
      el("div", { class: "row" },
        el("button", { class: "primary", type: "button", onclick: () => scoreChat({ retry: true }) }, t("try_again")),
        el("button", { class: "ghost", type: "button", onclick: () => showTrainPart("chat") }, t("back_to_chat"))));
  } finally {
    scoringInFlight = false;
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
  const won = c.score >= 80;
  const crookWrap = CROOKS
    ? el("div", { class: "score-crook-wrap" },
        CROOKS.createPortrait(again.id, { beaten: won, label: crookName(again.id) }),
        won ? el("span", { class: "score-crook-stamp" }, t("beaten_stamp")) : null)
    : null;

  $("scorecard").replaceChildren(
    el("section", { class: "panel" },
      el("div", { class: "score-top" },
        crookWrap,
        gauge(c.score, color),
        el("div", { class: "score-meta" },
          el("h2", {}, t(`outcome_${c.outcome}`)),
          el("p", { class: "score-crook-name" }, crookName(again.id)),
          el("p", { class: "score-sub" }, t("score_of", { title }))))),
    el("section", { class: "panel" }, el("h2", {}, t("tricks_used")),
      ...c.tricks.map((x) => el("div", { class: "trick" },
        el("span", { class: `mark ${x.spotted ? "" : "no"}`, "aria-hidden": "true" }, x.spotted ? "✓" : "✗"),
        el("div", {}, el("b", {}, x.trick), " ", el("span", { class: `mark ${x.spotted ? "" : "no"}` }, t(x.spotted ? "spotted" : "missed").replace(/^[✓✗]\s*/, ""))),
        el("p", {}, x.explanation)))),
    el("section", { class: "panel ok" }, el("h2", {}, t("tips")), itemList(c.tips)),
    el("div", { class: "row" },
      won ? el("button", { id: "share-win-btn", class: "primary", type: "button", onclick: () => shareWin(c.score, again.id) }, t("share_win")) : null,
      el("button", { class: won ? "ghost" : "primary", type: "button", onclick: () => (again.call ? ringCall : startScenario)(again.id, { case: again.case }) }, t("try_again")),
      el("button", { class: "ghost", type: "button", onclick: backToPick }, t("another")),
      listenButton(() => [t(`outcome_${c.outcome}`), `${c.score}/100.`, c.summary, ...c.tricks.map((x) => `${x.trick}: ${x.explanation}`), ...c.tips].join(" "))));
  if (won) burstEyeCharms();
}

// ---------------- I ALREADY PAID ----------------
function loadPaidSteps() {
  try {
    const raw = JSON.parse(store.get(STEPS_KEY) || "[]");
    return new Set(Array.isArray(raw) ? raw.filter((n) => Number.isInteger(n)) : []);
  } catch { return new Set(); }
}
function savePaidSteps(set) {
  store.set(STEPS_KEY, JSON.stringify([...set]));
}
let paidDone = loadPaidSteps();

function formattedNotesText() {
  return [...all("#notes-fields .notes-field")].map((f) => {
    const label = f.querySelector("label")?.textContent || "";
    const val = f.querySelector("input")?.value || "-";
    return `${label}: ${val}`;
  }).join("\n");
}

function renderHelp() {
  const steps = t("steps");
  const currentIdx = steps.findIndex((_, i) => !paidDone.has(i));
  $("steps-progress").textContent = t("step_done_count", { n: paidDone.size, total: steps.length });
  $("help-steps").replaceChildren(...steps.map(([title, text], i) => {
    const isDone = paidDone.has(i);
    const isCurrent = !isDone && i === currentIdx;
    const [before, after] = text.split("cybercrime.gov.in");
    const doneBtn = el("button", {
      type: "button",
      class: "step-done-btn",
      "aria-pressed": String(isDone),
      onclick: () => {
        if (paidDone.has(i)) paidDone.delete(i);
        else paidDone.add(i);
        savePaidSteps(paidDone);
        renderHelp();
        const nextLi = $("help-steps").querySelector("li.is-current");
        if (nextLi && paidDone.has(i)) nextLi.scrollIntoView({ behavior: REDUCED() ? "auto" : "smooth", block: "nearest" });
      },
    }, t("step_done"));
    return el("li", { class: `${isDone ? "is-done" : ""}${isCurrent ? " is-current" : ""}`.trim() },
      el("div", { class: "step-copy" },
        el("b", {}, title),
        el("span", {}, before, after !== undefined ? portalLink() : null, after ?? null)),
      doneBtn);
  }));

  const old = [...all("#notes-fields input")].map((i) => i.value);
  const wideSet = new Set([4]);
  $("notes-fields").replaceChildren(...t("notes").map((label, i) => {
    const id = `note-input-${i}`;
    const input = el("input", {
      id,
      type: "text",
      autocomplete: "off",
      inputmode: i === 0 ? "decimal" : "text",
      maxlength: "120",
    });
    input.value = old[i] || "";
    const rowChildren = [input];
    if (i === 1) {
      rowChildren.push(el("button", {
        type: "button",
        class: "now-btn",
        onclick: () => {
          input.value = new Date().toLocaleString(dict().htmlLang || undefined, { dateStyle: "medium", timeStyle: "short" });
          input.focus();
        },
      }, t("notes_now")));
    }
    return el("div", { class: `notes-field${wideSet.has(i) ? " is-wide" : ""}` },
      el("label", { for: id }, label),
      el("div", { class: "notes-input-row" }, ...rowChildren));
  }));

  $("notes-share").hidden = typeof navigator.share !== "function";
}

$("steps-reset").addEventListener("click", () => {
  paidDone = new Set();
  savePaidSteps(paidDone);
  renderHelp();
});
$("notes-share").addEventListener("click", () => {
  if (typeof navigator.share !== "function") return;
  navigator.share({ text: formattedNotesText() }).catch(() => {});
});
$("notes-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = formattedNotesText();
  try {
    await navigator.clipboard.writeText(text);
    toast(t("notes_copied"));
  } catch { toast(t("generic_error")); }
});

// ---------------- init ----------------
buildHeroCrooks();
applyTextSize();
applyLanguage();
fetch("/api/config").then((r) => r.json()).then((cfg) => {
  $("app-name").textContent = cfg.app_name;
  document.title = cfg.app_name;
  modelName = cfg.model || "";
  scoreModelName = cfg.score_model || "";
  renderFooter();
}).catch(() => {});
loadScenarios().catch(() => {
  $("scenario-grid").replaceChildren(el("p", { class: "error" }, t("scenarios_error")));
});
