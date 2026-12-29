// Six original flat SVG scammer portraits from one shared family.
// Pure createElementNS DOM building (no innerHTML), no outlines, no gradients, no real logos or uniforms.
(function () {
  const NS = "http://www.w3.org/2000/svg";

  // Harmonious palette paired with Nazar's deep blue (#1236C9 / #0A1238).
  // Dark text (#0A1238) on mustard, white text on all other backdrops >= 4.5:1.
  const CROOKS = {
    digital_arrest: {
      id: "digital_arrest",
      bg: "#A62C2B",      // brick red
      inkOnBg: "#FFFFFF",
      skin: "#E8B89A",
      shirt: "#3A4454",
      accent: "#1F2633",
      prop: "#F2C94C",
      hair: "#1E222E",
    },
    kyc_update: {
      id: "kyc_update",
      bg: "#D49A1A",      // mustard
      inkOnBg: "#0A1238",
      skin: "#DFAA88",
      shirt: "#F4F6FA",
      accent: "#1B3568",
      prop: "#20273B",
      hair: "#2A1F1D",
    },
    job_offer: {
      id: "job_offer",
      bg: "#0E6E71",      // teal
      inkOnBg: "#FFFFFF",
      skin: "#E9B996",
      shirt: "#1D283A",
      accent: "#F5C542",
      prop: "#2FA866",
      hair: "#1C1F2B",
    },
    courier_parcel: {
      id: "courier_parcel",
      bg: "#612F66",      // plum
      inkOnBg: "#FFFFFF",
      skin: "#C9906F",
      shirt: "#2C354A",
      accent: "#C98D57",
      prop: "#F0DEC4",
      hair: "#1E1926",
    },
    upi_refund: {
      id: "upi_refund",
      bg: "#4E6227",      // olive
      inkOnBg: "#FFFFFF",
      skin: "#DFAD8D",
      shirt: "#252B3B",
      accent: "#171C28",
      prop: "#FFFFFF",
      hair: "#201E28",
    },
    investment_tip: {
      id: "investment_tip",
      bg: "#AE4117",      // burnt orange
      inkOnBg: "#FFFFFF",
      skin: "#EAB998",
      shirt: "#1C243D",
      accent: "#FFFFFF",
      prop: "#34D399",
      hair: "#1B1E2E",
    },
  };

  function node(tag, attrs = {}) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v != null) el.setAttribute(k, String(v));
    }
    return el;
  }

  function addShouldersAndHead(root, c, sil, full = false, cutout = false) {
    const f = (hex) => (sil ? sil : hex);
    const uid = Math.random().toString(36).slice(2, 7);
    const clipId = `cr-clip-${c.id}-${uid}`;
    const defs = node("defs");
    const cp = node("clipPath", { id: clipId });
    const bx = cutout ? 12 : full ? -8 : 0;
    const by = cutout ? 2 : full ? -6 : 0;
    const bw = cutout ? 96 : full ? 136 : 120;
    const bh = cutout ? 92 : full ? 132 : 120;
    cp.append(node("rect", { x: bx, y: by, width: bw, height: bh, rx: 0 }));
    defs.append(cp);

    let filterId = null;
    if (cutout && !sil) {
      filterId = `cr-sticker-${c.id}-${uid}`;
      const flt = node("filter", {
        id: filterId,
        filterUnits: "userSpaceOnUse",
        x: "6",
        y: "0",
        width: "108",
        height: "104",
      });
      flt.append(node("feMorphology", { in: "SourceAlpha", operator: "dilate", radius: "2.4", result: "dilated" }));
      flt.append(node("feFlood", { "flood-color": "#FFFFFF", "flood-opacity": "0.96", result: "flood" }));
      flt.append(node("feComposite", { in: "flood", in2: "dilated", operator: "in", result: "outline" }));
      const merge = node("feMerge");
      merge.append(node("feMergeNode", { in: "outline" }));
      merge.append(node("feMergeNode", { in: "SourceGraphic" }));
      flt.append(merge);
      defs.append(flt);
    }
    root.append(defs);

    const outer = node("g", { "clip-path": `url(#${clipId})` });
    root.append(outer);
    const g = filterId ? node("g", { filter: `url(#${filterId})` }) : outer;
    if (filterId) outer.append(g);

    // Flat background disc/square (omitted in cutout and silhouette modes)
    if (!sil && !cutout) {
      g.append(node("rect", { x: bx, y: by, width: bw, height: bh, fill: c.bg }));
      // Quiet tonal arc behind bust for figure-ground separation
      g.append(node("circle", { cx: 60, cy: 112, r: 62, fill: "#FFFFFF", opacity: "0.09" }));
    }

    // Back hoodie for Refund Trickster
    if (c.id === "upi_refund") {
      g.append(node("path", { d: "M24 70C24 30 40 16 60 16C80 16 96 30 96 70L98 124H22Z", fill: f(c.shirt) }));
    }

    // Shoulders
    g.append(node("path", { d: "M12 126C14 96 34 86 60 86C86 86 106 96 108 126Z", fill: f(c.shirt) }));

    // Neck
    g.append(node("rect", { x: 50, y: 74, width: 20, height: 22, rx: 8, fill: f(c.skin) }));

    // Ears
    g.append(node("circle", { cx: 34, cy: 58, r: 7.5, fill: f(c.skin) }));
    g.append(node("circle", { cx: 86, cy: 58, r: 7.5, fill: f(c.skin) }));

    // Shared head shape
    g.append(node("rect", { x: 35, y: 26, width: 50, height: 58, rx: 24, fill: f(c.skin) }));

    // Slight chin shadow for structure (no outline, no gradient)
    if (!sil) {
      g.append(node("path", { d: "M50 76Q60 82 70 76V84Q60 88 50 84Z", fill: "#000000", opacity: "0.10" }));
    }

    // Shared face features (skip inner details in pure silhouette mode)
    if (!sil) {
      // Half-closed sly eyes (skip eyes behind sunglasses on job_offer, keep glasses moving subtly)
      if (c.id !== "job_offer") {
        const eyeGroup = node("g", { class: "crook-eyes" });
        // Whites (half-closed almond)
        eyeGroup.append(node("path", { d: "M44 54Q50 51 56 54Q50 61 44 54Z", fill: "#FFFFFF" }));
        eyeGroup.append(node("path", { d: "M64 54Q70 51 76 54Q70 61 64 54Z", fill: "#FFFFFF" }));
        // Movable pupils
        const pupils = node("g", { class: "crook-pupils" });
        pupils.append(node("circle", { cx: 51, cy: 55.5, r: 3.1, fill: "#0A1238" }));
        pupils.append(node("circle", { cx: 71, cy: 55.5, r: 3.1, fill: "#0A1238" }));
        pupils.append(node("circle", { cx: 52.1, cy: 54.4, r: 1, fill: "#FFFFFF" }));
        pupils.append(node("circle", { cx: 72.1, cy: 54.4, r: 1, fill: "#FFFFFF" }));
        eyeGroup.append(pupils);
        // Heavy flat upper eyelids (sly look)
        eyeGroup.append(node("path", { d: "M43 52.5Q50 50.5 57 52.5L57 54.8Q50 53 43 54.8Z", fill: c.skin }));
        eyeGroup.append(node("path", { d: "M63 52.5Q70 50.5 77 52.5L77 54.8Q70 53 63 54.8Z", fill: c.skin }));
        g.append(eyeGroup);
      }

      // Movable eyebrows (lower on call refusal / anger)
      const brows = node("g", { class: "crook-brows" });
      brows.append(node("rect", { x: 43, y: 45, width: 13, height: 3.6, rx: 1.8, fill: c.hair, transform: "rotate(-6 49.5 46.8)" }));
      brows.append(node("rect", { x: 64, y: 45, width: 13, height: 3.6, rx: 1.8, fill: c.hair, transform: "rotate(9 70.5 46.8)" }));
      g.append(brows);

      // Simple flat nose
      g.append(node("path", { d: "M60 55L57.5 64.5H62.5Z", fill: "#000000", opacity: "0.12" }));

      // Shared crooked smile
      g.append(node("path", { d: "M50 70.5Q60 75 72 67.5Q69 75.5 52 73.5Z", fill: "#0A1238" }));
    }

    return g;
  }

  function decorate(g, c, sil, cutout = false) {
    const f = (hex) => (sil ? sil : hex);

    if (c.id === "digital_arrest") {
      // Peaked cap (generic flat geometric cap — no real badge or insignia)
      g.append(node("path", { d: "M27 36L32 16Q60 9 88 16L93 36Z", fill: f(c.shirt) }));
      g.append(node("rect", { x: 30, y: 31, width: 60, height: 7, rx: 3, fill: f(c.accent) }));
      g.append(node("rect", { x: 49, y: 21, width: 22, height: 5, rx: 2.5, fill: f(c.prop) }));
      // Cap visor
      g.append(node("path", { d: "M30 35Q60 44 90 35L87 41Q60 47 33 41Z", fill: f(c.accent) }));
      // Big handlebar moustache
      g.append(node("path", { d: "M60 66.5C52 62 42 66 39 73C45 72 52 70 60 69C68 70 75 72 81 73C78 66 68 62 60 66.5Z", fill: f(c.hair) }));
      // Collar flaps
      if (!sil) {
        g.append(node("path", { d: "M46 86L60 100L50 104L39 90Z", fill: c.accent }));
        g.append(node("path", { d: "M74 86L60 100L70 104L81 90Z", fill: c.accent }));
        g.append(node("rect", { x: 56, y: 98, width: 8, height: 26, fill: c.accent }));
      }
    } else if (c.id === "kyc_update") {
      // Neat hair cap
      g.append(node("path", { d: "M34 44C32 23 48 16 65 18C81 20 88 29 86 44C77 32 51 29 34 44Z", fill: f(c.hair) }));
      // Collar & tie
      if (!sil) {
        g.append(node("path", { d: "M47 86L60 100L73 86L60 112Z", fill: "#FFFFFF" }));
        g.append(node("path", { d: "M56 93H64L66 122H54Z", fill: c.accent }));
        g.append(node("path", { d: "M54 90H66L63 97H57Z", fill: c.accent }));
      }
      // Office headset arc, earcup & mic boom
      g.append(node("path", { d: "M29 56C29 18 91 18 91 56", fill: "none", stroke: f(c.prop), "stroke-width": "5", "stroke-linecap": "round" }));
      g.append(node("rect", { x: 24, y: 48, width: 12, height: 20, rx: 6, fill: f(c.prop) }));
      g.append(node("rect", { x: 84, y: 48, width: 12, height: 20, rx: 6, fill: f(c.prop) }));
      g.append(node("path", { d: "M31 63Q36 74 52 73", fill: "none", stroke: f(c.prop), "stroke-width": "3.5", "stroke-linecap": "round" }));
      g.append(node("circle", { cx: 52, cy: 73, r: 3.6, fill: f(c.prop) }));
    } else if (c.id === "job_offer") {
      // Slick wavy hair
      g.append(node("path", { d: "M34 43C32 22 48 14 68 18C84 21 89 31 86 43C74 30 50 30 34 43Z", fill: f(c.hair) }));
      // Bold flat sunglasses (pupil glints shift inside lens via .crook-pupils)
      const glasses = node("g", { class: "crook-pupils" });
      glasses.append(node("rect", { x: 38, y: 48, width: 20, height: 14, rx: 6, fill: f("#0A1238") }));
      glasses.append(node("rect", { x: 62, y: 48, width: 20, height: 14, rx: 6, fill: f("#0A1238") }));
      glasses.append(node("rect", { x: 56, y: 52, width: 8, height: 3.5, rx: 1.5, fill: f("#0A1238") }));
      if (!sil) {
        glasses.append(node("path", { d: "M41 51L48 51L43 59L40 59Z", fill: "#FFFFFF", opacity: "0.28" }));
        glasses.append(node("path", { d: "M65 51L72 51L67 59L64 59Z", fill: "#FFFFFF", opacity: "0.28" }));
      }
      g.append(glasses);
      // Chunky flat gold chain
      if (!sil) {
        g.append(node("path", { d: "M41 88Q60 112 79 88", fill: "none", stroke: c.accent, "stroke-width": "7", "stroke-linecap": "round" }));
        g.append(node("circle", { cx: 60, cy: 103, r: 5.5, fill: c.accent }));
      }
      // Crisp banknote fanned near shoulder (omitted in cutout bust mode)
      if (!cutout) {
        const note = node("g", { transform: "rotate(-16 94 100)" });
        note.append(node("rect", { x: 78, y: 88, width: 32, height: 18, rx: 3, fill: f(c.prop) }));
        if (!sil) {
          note.append(node("circle", { cx: 94, cy: 97, r: 5, fill: "#DDF5E7" }));
        }
        g.append(note);
      }
    } else if (c.id === "courier_parcel") {
      // Delivery cap with forward bill
      g.append(node("path", { d: "M34 40C34 19 86 19 86 40Z", fill: f(c.shirt) }));
      g.append(node("path", { d: "M32 37Q60 31 94 37L98 43Q64 42 32 42Z", fill: f(c.accent) }));
      if (!sil) {
        g.append(node("circle", { cx: 60, cy: 29, r: 4.5, fill: c.prop }));
      }
      // Taped cardboard parcel box (omitted in cutout bust mode)
      if (!cutout) {
        g.append(node("rect", { x: 66, y: 82, width: 42, height: 34, rx: 4, fill: f(c.accent) }));
        if (!sil) {
          g.append(node("rect", { x: 83, y: 82, width: 8, height: 34, fill: c.prop }));
          g.append(node("rect", { x: 66, y: 95, width: 42, height: 5, fill: c.prop, opacity: "0.55" }));
        }
      }
    } else if (c.id === "upi_refund") {
      // Pulled-up hoodie framing the face
      g.append(node("path", { d: "M24 64C24 27 38 15 60 15C82 15 96 27 96 64C92 42 82 28 60 28C38 28 28 42 24 64Z", fill: f(c.shirt) }));
      if (!sil) {
        // Hoodie drawstrings
        g.append(node("rect", { x: 46, y: 88, width: 3.5, height: 22, rx: 1.7, fill: "#7C8AA8" }));
        g.append(node("rect", { x: 70.5, y: 88, width: 3.5, height: 22, rx: 1.7, fill: "#7C8AA8" }));
      }
      // Phone held up showing a QR-like square grid (omitted in cutout bust mode)
      if (!cutout) {
        const phone = node("g", { transform: "rotate(10 92 98)" });
        phone.append(node("rect", { x: 76, y: 76, width: 28, height: 42, rx: 5, fill: f(c.accent) }));
        if (!sil) {
          phone.append(node("rect", { x: 80, y: 82, width: 20, height: 28, rx: 2, fill: c.prop }));
          // Flat 3x3 QR-like pattern
          const q = [
            [82, 84], [88, 84], [94, 84],
            [82, 90], [94, 90],
            [82, 96], [88, 96], [94, 96],
            [88, 102], [94, 102],
          ];
          for (const [qx, qy] of q) {
            phone.append(node("rect", { x: qx, y: qy, width: 4, height: 4, fill: "#0A1238" }));
          }
        }
        g.append(phone);
      }
    } else if (c.id === "investment_tip") {
      // Swept-back slick hair
      g.append(node("path", { d: "M33 45C31 21 50 13 70 16C86 19 91 31 87 45C80 31 54 27 33 45Z", fill: f(c.hair) }));
      g.append(node("path", { d: "M38 25Q58 17 78 24", fill: "none", stroke: sil ? sil : "#3B425B", "stroke-width": "3", "stroke-linecap": "round" }));
      // Suit lapels & pocket square
      if (!sil) {
        g.append(node("path", { d: "M48 86L60 112L72 86Z", fill: c.accent }));
        g.append(node("path", { d: "M58 92L60 120L62 92Z", fill: "#C8102E" }));
        g.append(node("path", { d: "M28 106L34 100L40 106Z", fill: c.accent }));
      }
      // Rising arrow graphic beside shoulder (omitted in cutout bust mode)
      if (!cutout) {
        const arrow = node("g");
        arrow.append(node("path", { d: "M76 108L88 94L95 100L106 84", fill: "none", stroke: f(c.prop), "stroke-width": "5", "stroke-linecap": "round", "stroke-linejoin": "round" }));
        arrow.append(node("path", { d: "M96 84H108V96Z", fill: f(c.prop) }));
        g.append(arrow);
      }
    }
  }

  function createCrookPortrait(id, options = {}) {
    const c = CROOKS[id] || CROOKS.digital_arrest;
    const {
      silhouette = false,
      beaten = false,
      angry = false,
      worried = false,
      full = false,
      cutout = false,
      size = null,
      cls = "",
      label = "",
    } = options;
    const svg = node("svg", {
      viewBox: cutout ? "12 2 96 92" : full ? "-8 -6 136 132" : "0 0 120 120",
      class: ["crook-svg", beaten ? "is-beaten" : "", angry ? "is-angry" : "", worried ? "is-worried" : "", silhouette ? "is-silhouette" : "", cutout ? "is-cutout" : "", cls]
        .filter(Boolean)
        .join(" "),
      role: label ? "img" : "presentation",
      "aria-hidden": label ? null : "true",
      "aria-label": label || null,
    });
    if (size) {
      svg.setAttribute("width", String(size));
      svg.setAttribute("height", String(size));
    }
    const silColor = silhouette === true ? "#0F1B44" : (typeof silhouette === "string" ? silhouette : null);
    const g = addShouldersAndHead(svg, c, silColor, full, cutout);
    decorate(g, c, silColor, cutout);
    return svg;
  }

  function createCrookMiniHead(id, beaten = false) {
    const c = CROOKS[id] || CROOKS.digital_arrest;
    const svg = node("svg", {
      viewBox: "0 0 40 40",
      class: `progress-head-svg ${beaten ? "is-beaten" : ""}`,
      "aria-hidden": "true",
    });
    svg.append(node("circle", { cx: 20, cy: 20, r: 19, fill: beaten ? c.bg : "#D6DFF2" }));
    // Tiny silhouette head
    svg.append(node("circle", { cx: 20, cy: 16, r: 7, fill: beaten ? "#FFFFFF" : "#8D9EC4" }));
    svg.append(node("path", { d: "M9 32C11 25 15 23 20 23C25 23 29 25 31 32Z", fill: beaten ? "#FFFFFF" : "#8D9EC4" }));
    if (beaten) {
      svg.append(node("circle", { cx: 30, cy: 30, r: 8, fill: "#0B7A43" }));
      svg.append(node("path", { d: "M26.3 30L28.8 32.5L33.7 27.3", fill: "none", stroke: "#FFFFFF", "stroke-width": "2.4", "stroke-linecap": "round", "stroke-linejoin": "round" }));
    }
    return svg;
  }

  function crookToDataUrl(id, options = {}) {
    const svg = createCrookPortrait(id, options);
    svg.setAttribute("xmlns", NS);
    const xml = new XMLSerializer().serializeToString(svg);
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
  }

  window.NAZAR_CROOKS = {
    CROOKS,
    createPortrait: createCrookPortrait,
    createMiniHead: createCrookMiniHead,
    toDataUrl: crookToDataUrl,
    getMeta: (id) => CROOKS[id] || CROOKS.digital_arrest,
  };
})();
