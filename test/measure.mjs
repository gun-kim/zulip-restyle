// In-page measurement, run through page.evaluate. Elements get a stable id
// on first sight (kept in a WeakMap on window), so two captures of the same
// page, before and after switching the theme, can be compared element by
// element even if Zulip inserted or removed nodes in between.
export function capture() {
  const SKELETON = [
    "#navbar-fixed-container",
    ".app-main .column-left",
    ".app-main .column-middle",
    ".app-main .column-right",
    "#message_feed_container",
    ".message-list",
    "#compose",
    "#compose-content",
    "#inbox-main",
    "#recent_view_table",
    "#settings_page",
  ];
  const EDGES = {
    shell: "zr-discord-shell, zr-notion-sidebar",
    members: "zr-discord-members",
    pageHead: "zr-notion-page",
    navMiddle: ".header-main .column-middle",
    left: "#left-sidebar",
    middle: ".app-main .column-middle",
    right: "#right-sidebar",
    messages: ".message-list",
    compose: "#compose-content",
  };
  const ids = (window.__zrIds ||= { map: new WeakMap(), next: 0 });
  const idOf = (el) => {
    let id = ids.map.get(el);
    if (id === undefined) ids.map.set(el, (id = ids.next++));
    return id;
  };

  const ctx = (window.__zrCtx ||= (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    return c.getContext("2d", { willReadFrequently: true });
  })());
  const rgba = (css) => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "rgba(0,0,0,0)";
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (top, bottom) => {
    const a = top[3] + bottom[3] * (1 - top[3]);
    if (a === 0) return [0, 0, 0, 0];
    const mix = (i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a;
    return [mix(0), mix(1), mix(2), a];
  };
  const lum = ([r, g, b]) => {
    const f = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const hex = (c) => "#" + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const describe = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${el.id}`;
    const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 3) : [];
    if (cls.length && cls[0]) s += "." + cls.join(".");
    return s;
  };
  const path = (el) => {
    const parts = [];
    for (let e = el; e && e !== document.body && parts.length < 4; e = e.parentElement) parts.unshift(describe(e));
    return parts.join(" > ");
  };

  // Background behind an element: composite translucent layers upward
  // until an opaque one. Gradients and images make it unknowable.
  const backgroundOf = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.backgroundImage !== "none" && !cs.backgroundImage.startsWith("url(")) return null;
      const c = rgba(cs.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 0.999) break;
    }
    let result = rgba(getComputedStyle(document.documentElement).backgroundColor);
    if (result[3] < 1) result = over(result, [255, 255, 255, 1]);
    for (let i = layers.length - 1; i >= 0; i--) result = over(layers[i], result);
    return result;
  };
  const opacityOf = (el) => {
    let o = 1;
    for (let e = el; e; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity);
    return o;
  };

  const vw = innerWidth;
  const vh = innerHeight;
  const geom = [];
  const text = [];
  for (const el of document.body.querySelectorAll("*")) {
    if (el.closest("svg") && el.tagName !== "svg") continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const id = idOf(el);
    geom.push([id, Math.round(r.x * 2) / 2, Math.round(r.y * 2) / 2, Math.round(r.width * 2) / 2, Math.round(r.height * 2) / 2]);

    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    if (r.right <= 0 || r.bottom <= 0 || r.left >= vw || r.top >= vh) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility !== "visible") continue;
    const fg = rgba(cs.color);
    fg[3] *= opacityOf(el);
    if (fg[3] < 0.1) continue;
    const bg = backgroundOf(el);
    if (!bg) continue;
    const shown = over(fg, bg);
    const [l1, l2] = [lum(shown), lum(bg)].sort((a, b) => b - a);
    const ratio = (l1 + 0.05) / (l2 + 0.05);
    const sample = el.textContent.trim().replace(/\s+/g, " ").slice(0, 40);
    text.push([id, Math.round(ratio * 100) / 100, sample, hex(shown), hex(bg), path(el)]);
  }
  // Overflow clipping: text cut off at the bottom (vclip) or at the end
  // (hclip, usually an intended ellipsis).
  const vclip = [];
  const hclip = [];
  for (const el of document.body.querySelectorAll("*")) {
    if (!el.firstChild || el.closest("svg")) continue;
    const cs = getComputedStyle(el);
    const ox = cs.overflowX;
    const oy = cs.overflowY;
    if (ox === "visible" && oy === "visible") continue;
    if (el.clientHeight === 0 || !el.textContent.trim()) continue;
    const r = el.getBoundingClientRect();
    if (r.right <= 0 || r.bottom <= 0 || r.left >= vw || r.top >= vh) continue;
    // Scrollable boxes are meant to overflow; only hidden/clip cuts text.
    if (/hidden|clip/.test(oy) && el.scrollHeight > el.clientHeight + 1) vclip.push(idOf(el));
    if (/hidden|clip/.test(ox) && el.scrollWidth > el.clientWidth + 1) hclip.push(idOf(el));
  }

  // Layout skeleton: these boxes keep their horizontal position and width
  // under every option except the ones meant to change them.
  const skeleton = {};
  for (const sel of SKELETON) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const b = el.getBoundingClientRect();
    if (!b.width) continue;
    skeleton[sel] = [Math.round(b.x), Math.round(b.width)];
  }

  // Column edges, for the alignment rules in compare().
  const edges = {};
  for (const [key, sel] of Object.entries(EDGES)) {
    const el = document.querySelector(sel);
    const b = el?.getBoundingClientRect();
    if (b && b.width > 0 && b.right > 0 && b.left < vw) edges[key] = [b.left, b.right];
  }

  // Text drawn by a layout shell (shadow DOM outside <body>). There is no
  // stock counterpart to compare with, so it is held to absolute minimums.
  const shellText = [];
  for (const host of document.querySelectorAll("zr-discord-shell, zr-discord-members, zr-notion-sidebar, zr-notion-page")) {
    if (!host.shadowRoot || getComputedStyle(host).display === "none") continue;
    const up = (e) => e.parentElement || e.getRootNode().host || null;
    const bgOf = (el) => {
      const layers = [];
      for (let e = el; e; e = up(e)) {
        const c = rgba(getComputedStyle(e).backgroundColor);
        if (c[3] > 0) layers.push(c);
        if (c[3] >= 0.999) break;
      }
      let result = [255, 255, 255, 1];
      for (let i = layers.length - 1; i >= 0; i--) result = over(layers[i], result);
      return result;
    };
    for (const el of host.shadowRoot.querySelectorAll("*")) {
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!own || el.closest('[aria-hidden="true"]')) continue; // decorative
      const r = el.getBoundingClientRect();
      if (!r.width || r.bottom <= 0 || r.top >= vh) continue;
      const cs = getComputedStyle(el);
      const fg = rgba(cs.color);
      let o = 1;
      for (let e = el; e; e = up(e)) o *= parseFloat(getComputedStyle(e).opacity);
      fg[3] *= o;
      const bg = bgOf(el);
      const shown = over(fg, bg);
      const [l1, l2] = [lum(shown), lum(bg)].sort((a, b) => b - a);
      const weak = Boolean(el.closest(".category, .row:not(.active, .bold), .muted, .member-status, .section-label, .crumb:not(:last-child), .page-desc, .sub-empty, .sidebar .count"));
      shellText.push([Math.round(((l1 + 0.05) / (l2 + 0.05)) * 100) / 100, el.textContent.trim().slice(0, 30), weak, hex(shown), hex(bg), host.localName + " " + (el.className || el.tagName)]);
    }
  }

  const rightHidden = document.body.classList.contains("hide-right-sidebar");
  return { geom, text, vclip, hclip, skeleton, edges, shellText, rightHidden, scrollWidth: document.documentElement.scrollWidth, vw };
}

// Paths for a few ids, for readable reports.
export function pathsFor(idList) {
  const out = {};
  const want = new Set(idList);
  for (const el of document.body.querySelectorAll("*")) {
    const id = window.__zrIds?.map.get(el);
    if (!want.has(id)) continue;
    const parts = [];
    for (let e = el; e && e !== document.body && parts.length < 4; e = e.parentElement) {
      let s = e.tagName.toLowerCase();
      if (e.id) s += `#${e.id}`;
      const cls = typeof e.className === "string" ? e.className.trim().split(/\s+/).slice(0, 2) : [];
      if (cls.length && cls[0]) s += "." + cls.join(".");
      parts.unshift(s);
    }
    out[id] = parts.join(" > ");
  }
  return out;
}

// Compares a stock capture with a themed one.
export function compare(stock, themed, { geometry = true, skeletonIgnore = [] } = {}) {
  const issues = [];
  if (geometry) {
    const before = new Map(stock.geom.map(([id, ...r]) => [id, r]));
    const moved = [];
    for (const [id, ...r] of themed.geom) {
      const b = before.get(id);
      if (!b) continue;
      if (r.some((v, i) => Math.abs(v - b[i]) > 0.5)) moved.push({ id, before: b, after: r });
    }
    if (moved.length) issues.push({ kind: "geometry", count: moved.length, examples: moved.slice(0, 5) });
  }
  if (themed.scrollWidth > themed.vw + 1 && stock.scrollWidth <= stock.vw + 1) {
    issues.push({ kind: "horizontal-scroll", count: 1, examples: [{ scrollWidth: themed.scrollWidth }] });
  }

  const base = new Map(stock.text.map(([id, ratio]) => [id, ratio]));
  const worse = [];
  for (const [id, ratio, sample, fg, bg, where] of themed.text) {
    const r0 = base.get(id);
    if (r0 === undefined) continue;
    // Worse than stock by more than 10%, measured against AA (4.5) when
    // stock is above it: muted text stays muted, but nothing gets harder
    // to read than Zulip made it.
    const floor = Math.min(4.5, r0) * 0.9;
    if (ratio < floor) worse.push({ id, ratio, stock: r0, sample, fg, bg, where });
  }
  worse.sort((a, b) => a.ratio / a.stock - b.ratio / b.stock);
  if (worse.length) issues.push({ kind: "contrast", count: worse.length, examples: worse.slice(0, 6) });

  const skeletonMoved = [];
  for (const [sel, box] of Object.entries(themed.skeleton)) {
    if (skeletonIgnore.includes(sel) || skeletonIgnore.includes("*")) continue;
    const b = stock.skeleton[sel];
    if (b && (Math.abs(b[0] - box[0]) > 1 || Math.abs(b[1] - box[1]) > 1)) {
      skeletonMoved.push({ selector: sel, before: b, after: box });
    }
  }
  if (skeletonMoved.length) issues.push({ kind: "layout", count: skeletonMoved.length, examples: skeletonMoved });

  // Zulip lines the navbar, message list and compose box up with the
  // middle column, and the sidebars meet it edge to edge. Report a rule
  // only if stock Zulip kept it and the themed page breaks it.
  const rules = (e) => {
    const broken = [];
    const near = (a, b) => Math.abs(a - b) <= 2;
    const same = (k) => e[k] && e.middle && near(e[k][0], e.middle[0]) && near(e[k][1], e.middle[1]);
    if (e.navMiddle && e.middle && !same("navMiddle")) broken.push("navbar column != middle column");
    if (e.messages && e.middle && !same("messages")) broken.push("message list != middle column");
    if (e.compose && e.middle && !same("compose")) broken.push("compose box != middle column");
    if (e.left && e.middle && e.left[1] > e.middle[0] + 1) broken.push("left sidebar overlaps middle");
    if (e.right && e.middle && e.middle[1] > e.right[0] + 1) broken.push("middle overlaps right sidebar");
    if (e.shell && e.middle && Math.abs(e.shell[1] - e.middle[0]) > 2) broken.push("shell edge != middle column start");
    if (e.members && e.middle && e.middle[1] > e.members[0] + 2) broken.push("middle overlaps member list");
    if (e.pageHead && e.middle && (Math.abs(e.pageHead[0] - e.middle[0]) > 2 || Math.abs(e.pageHead[1] - e.middle[1]) > 2)) broken.push("page header != middle column");
    return broken;
  };
  const stockRules = new Set(rules(stock.edges));
  // A layout may start with Zulip's user list hidden (Notion). With the
  // list hidden Zulip widens the middle column but not the navbar's middle
  // part (stock Zulip does the same: see the sidebars-hidden screen), so
  // that rule says nothing about the layout then.
  if (themed.rightHidden && !stock.rightHidden) stockRules.add("navbar column != middle column");
  const misaligned = rules(themed.edges).filter((r) => !stockRules.has(r));
  if (misaligned.length) {
    issues.push({ kind: "alignment", count: misaligned.length, examples: misaligned.map((rule) => ({ rule, edges: themed.edges })) });
  }

  // Shell text: AA (4.5) for names and headings, 3.0 for muted labels
  // (categories, read channels), the large-text minimum.
  const weakShell = (themed.shellText || []).filter(([ratio, , weak]) => ratio < (weak ? 3 : 4.5));
  if (weakShell.length) {
    issues.push({
      kind: "shell-contrast",
      count: weakShell.length,
      examples: weakShell.slice(0, 5).map(([ratio, sample, weak, fg, bg, where]) => ({ ratio, sample, weak, fg, bg, where })),
    });
  }

  const wasClipped = new Set(stock.vclip);
  const clipped = themed.vclip.filter((id) => !wasClipped.has(id)).map((id) => ({ id }));
  if (clipped.length) issues.push({ kind: "clipped", count: clipped.length, examples: clipped.slice(0, 5) });

  // New ellipsis truncation is reported but not a failure: a different
  // font can make a long channel name one word shorter.
  const wasTruncated = new Set(stock.hclip);
  const truncated = themed.hclip.filter((id) => !wasTruncated.has(id)).map((id) => ({ id }));
  const warnings = truncated.length ? [{ kind: "truncated", count: truncated.length, examples: truncated.slice(0, 5) }] : [];

  const minThemed = themed.text.reduce((m, t) => Math.min(m, t[1]), Infinity);
  return { issues, warnings, textCount: themed.text.length, minContrast: minThemed };
}
