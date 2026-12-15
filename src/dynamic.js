// CSS that depends on data in the page:
//   every theme: each channel's recipient-bar colors for the theme's mode
//   discord:     the avatar of the other person on each 1:1 DM row
//   notion:      a stable color for each channel folder
//
// This file only reads Zulip's DOM. Its output is one <style> element of
// our own in <head>; no Zulip element is added to, moved or changed, so
// Zulip's re-rendering can never conflict with it. It watches only the
// left sidebar: rows being added, and channel colors changing.
const zrDynamic = {
  layout: null,
  observer: null,
  style: null,
  queued: false,
  rules: new Map(),

  update(site) {
    const layout = site ? site.layout : null;
    if (layout === this.layout) return;
    this.stop();
    this.layout = layout;
    if (!layout) return;
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => this.start(layout), { once: true });
    } else {
      this.start(layout);
    }
  },

  start(layout) {
    if (this.layout !== layout || this.observer) return;
    const sidebar = document.getElementById("left-sidebar");
    if (!sidebar) {
      // Zulip renders the app with JS after the page loads; wait for it.
      // Pages without a sidebar (login and the like) just keep waiting.
      this.observer = new MutationObserver(() => {
        if (!document.getElementById("left-sidebar")) return;
        this.observer.disconnect();
        this.observer = null;
        this.start(layout);
      });
      this.observer.observe(document.body, { childList: true, subtree: true });
      return;
    }
    this.style = document.createElement("style");
    this.style.id = "zr-dynamic";
    document.head.append(this.style);
    this.observer = new MutationObserver(() => this.schedule());
    this.observer.observe(sidebar, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
    this.scan();
  },

  stop() {
    this.observer?.disconnect();
    this.observer = null;
    this.style?.remove();
    this.style = null;
    this.rules.clear();
  },

  schedule() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      if (this.observer) this.scan();
    });
  },

  // The style text is rewritten only when a rule is new or has changed.
  scan() {
    let changed = false;
    const set = (key, rule) => {
      if (this.rules.get(key) === rule) return;
      this.rules.set(key, rule);
      changed = true;
    };

    for (const li of document.querySelectorAll("#stream_filters li.narrow-filter[data-stream-id]")) {
      const id = li.dataset.streamId;
      const color = zrChannelColor(li.querySelector(".stream-privacy"));
      if (/^\d+$/.test(id) && color) set(`c${id}`, zrRecipientBarRules(id, color));
    }
    if (this.layout === "discord") {
      for (const box of document.querySelectorAll('#left-sidebar .dm-box[data-is-group="false"]')) {
        const id = box.dataset.userIdsString;
        if (!/^\d+$/.test(id || "")) continue;
        set(
          `u${id}`,
          `html[data-zr-layout="discord"] .dm-box[data-user-ids-string="${id}"] .conversation-partners-icon` +
            ` { background-image: url("/avatar/${id}"); }`,
        );
      }
    }
    if (this.layout === "notion") {
      for (const section of document.querySelectorAll("#stream_filters .stream-list-section-container[data-section-id]")) {
        const id = section.dataset.sectionId;
        if (!/^\d+$/.test(id)) continue;
        // Golden-angle steps keep neighbouring folder ids far apart in hue.
        const hue = Math.round((Number(id) * 137.508) % 360);
        set(`f${id}`, `html[data-zr-layout="notion"] .stream-list-section-container[data-section-id="${id}"] { --zr-folder-hue: ${hue}; }`);
      }
    }
    if (changed && this.style) this.style.textContent = [...this.rules.values()].join("\n");
  },
};

// A channel's own color, as Zulip writes it on its sidebar icon (inline, or
// in the variable its icon code uses). Only plain color syntax gets through,
// since it goes into a stylesheet.
function zrChannelColor(icon) {
  const value = (icon?.style.color || icon?.style.getPropertyValue("--privacy-icon-color-original") || "").trim();
  return /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%/]+\))$/i.test(value) ? value : null;
}

// Zulip's code colors each recipient bar, the inbox's channel headers and
// the channel icon on a bar from the channel color, for the mode picked in
// Zulip's settings (stream_color.ts), and writes it inline. A theme shows
// its own mode (src/scheme.js), so these redo that math in CSS for it:
// the color's LCH lightness held to 20-75, mixed in Lab with #f9f9f9 (22%
// color) for light or black (38%) for dark; the icon 12 points darker in
// light mode. !important beats the inline style; :where() keeps the rules
// weaker than any layout's own (the Discord and Notion bars are flat).
function zrRecipientBarRules(id, color) {
  const corrected = `lch(from ${color} clamp(20, l, 75) c h)`;
  const bar = {
    light: `color-mix(in lab, #f9f9f9 78%, ${corrected})`,
    dark: `color-mix(in lab, #000000 62%, ${corrected})`,
  };
  const icon = { light: `hsl(from ${corrected} h s calc(l - 12))`, dark: corrected };
  return ["light", "dark"]
    .map((mode) => {
      const on = `html[data-zr-scheme="${mode}"]`;
      return (
        `:where(${on} .message_header_stream[data-stream-id="${id}"] .message-header-contents, ${on} #inbox-stream-header-${id})` +
        ` { background-color: ${bar[mode]} !important; }\n` +
        `:where(${on} .stream-privacy-modified-color-${id}) { color: ${icon[mode]} !important; }`
      );
    })
    .join("\n");
}
