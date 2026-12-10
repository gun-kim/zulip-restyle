// CSS that depends on data in the page, for the layout presets:
//   discord: the avatar of the other person on each 1:1 DM row
//   notion:  a stable color for each channel folder
//
// This file only reads Zulip's DOM. Its output is one <style> element of
// our own in <head>; no Zulip element is added to, moved or changed, so
// Zulip's re-rendering can never conflict with it. It watches only the
// left sidebar, and only for rows being added.
const zrDynamic = {
  layout: null,
  observer: null,
  style: null,
  queued: false,
  rules: new Map(),

  update(site) {
    const layout = site?.layout === "discord" || site?.layout === "notion" ? site.layout : null;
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
    this.observer.observe(sidebar, { childList: true, subtree: true });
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

  // Rules only ever get added (ids don't change meaning), so the style text
  // is rewritten only when a new id shows up.
  scan() {
    const before = this.rules.size;
    if (this.layout === "discord") {
      for (const box of document.querySelectorAll('#left-sidebar .dm-box[data-is-group="false"]')) {
        const id = box.dataset.userIdsString;
        if (!/^\d+$/.test(id || "") || this.rules.has(`u${id}`)) continue;
        this.rules.set(
          `u${id}`,
          `html[data-zr-layout="discord"] .dm-box[data-user-ids-string="${id}"] .conversation-partners-icon` +
            ` { background-image: url("/avatar/${id}"); }`,
        );
      }
    }
    if (this.layout === "notion") {
      for (const section of document.querySelectorAll("#stream_filters .stream-list-section-container[data-section-id]")) {
        const id = section.dataset.sectionId;
        if (!/^\d+$/.test(id) || this.rules.has(`f${id}`)) continue;
        // Golden-angle steps keep neighbouring folder ids far apart in hue.
        const hue = Math.round((Number(id) * 137.508) % 360);
        this.rules.set(
          `f${id}`,
          `html[data-zr-layout="notion"] .stream-list-section-container[data-section-id="${id}"]` +
            ` { --zr-folder-hue: ${hue}; }`,
        );
      }
    }
    if (this.rules.size !== before && this.style) {
      this.style.textContent = [...this.rules.values()].join("\n");
    }
  },
};
