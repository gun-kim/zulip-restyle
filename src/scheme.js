// A color theme is light or dark of its own (themes/themes.json "mode"),
// whatever the person picked in Zulip's settings.
//
// Zulip switches to dark with classes on <html>, which its own styles key
// on: "dark-theme" when dark is picked, "color-scheme-automatic" when it
// follows the OS, none for light. Its dark-only rules (code highlighting,
// keyboard keys and more) hang off those classes, not off color variables,
// so the only faithful way to show one mode is to set them. zrScheme sets
// them to the theme's mode, puts them back when Zulip's code changes them
// (its setting was changed), and restores Zulip's own when the theme is
// turned off. Like the Notion layout's hidden user list (hideUserList in
// src/shell-notion.js), it uses a class of Zulip's own, and undoes it.
//
// A few colors Zulip's code still computes from its own setting (recipient
// bars, inbox channel headers); src/dynamic.js redraws those for the mode
// shown, keyed on data-zr-scheme (src/content.js).
const zrScheme = {
  mode: null, // "light" | "dark" while a theme is on
  zulip: null, // Zulip's own class: "dark-theme", "color-scheme-automatic" or ""
  observer: null,

  update(site) {
    const mode = (site?.enabled && ZR_THEME_MODES[site.theme]) || null; // src/theme-modes.js
    if (mode === this.mode) return;
    this.mode = mode;
    if (mode) this.start();
    else this.stop();
  },

  start() {
    const root = document.documentElement;
    if (!this.observer) {
      this.zulip = this.read();
      // Zulip's code rewrites the class when its setting changes; note its
      // choice for later, then show the theme's mode again.
      this.observer = new MutationObserver(() => {
        const now = this.read();
        if (now === this.wanted()) return;
        this.zulip = now;
        this.write(this.wanted());
      });
      this.observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    }
    this.write(this.wanted());
  },

  stop() {
    if (!this.observer) return;
    this.observer.disconnect();
    this.observer = null;
    this.write(this.zulip);
    this.zulip = null;
  },

  wanted() {
    return this.mode === "dark" ? "dark-theme" : "";
  },

  read() {
    const list = document.documentElement.classList;
    if (list.contains("dark-theme")) return "dark-theme";
    if (list.contains("color-scheme-automatic")) return "color-scheme-automatic";
    return "";
  },

  // Leaves exactly `name` (or neither) of Zulip's two classes.
  write(name) {
    const list = document.documentElement.classList;
    for (const c of ["dark-theme", "color-scheme-automatic"]) {
      if (list.contains(c) !== (c === name)) list.toggle(c, c === name);
    }
  },
};
