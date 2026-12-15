// Notion layout: navigation and page header the extension draws itself.
//
//   <zr-notion-sidebar>  workspace (with "«" to fold the sidebar away) and
//                        views, then each channel folder as a section of
//                        pages: channels are pages, their topics are
//                        sub-pages (toggle with the caret), then private
//                        messages. Pinned at the bottom: search, and the
//                        account bar with Zulip's top-bar buttons.
//   <zr-notion-page>     over the middle column: a breadcrumb in the top
//                        bar (workspace / folder / channel / topic) and,
//                        under it, the page icon, title and description.
//
// Like the Discord shell (see src/shell-common.js) it only reads Zulip's
// hidden sidebar and header, navigates with Zulip's own URLs, and never
// changes Zulip's DOM, with one exception: Notion has no member list, so
// the right sidebar starts hidden through Zulip's own class (see
// hideUserList). Topics of a channel that isn't open come from Zulip's
// API (zrTopics), fetched when its caret is opened, and so do the older
// topics that Zulip's short list leaves out, when "더보기" is pressed.

const ZR_FIRST_TOPICS = 8; // topics shown for a channel expanded by hand

// The shell's buttons that stand for Zulip's own top-bar buttons. With the
// sidebar open those sit, hidden, under the shell's bottom bar
// (styles/layout-notion.css), so the menus they open appear next to it.
const ZR_NOTION_BUTTONS = {
  collapse: ".header-main .column-left .left-sidebar-toggle-button",
  personal: "#personal-menu .header-button",
  help: "#help-menu .header-button",
  gear: "#settings-dropdown",
  userlist: "#userlist-toggle-button",
};

const zrNotionShell = {
  active: false,
  sidebarHost: null,
  pageHost: null,
  observer: null,
  resize: null,
  cancelWait: null,
  queued: false,
  me: null,
  realm: null,
  open: new Set(), // channel ids expanded by the user
  closed: new Set(), // active channels the user collapsed
  extra: new Map(), // channel id -> how many topics "더보기" has added

  update(site) {
    const on = site?.layout === "notion";
    if (on === this.active) return;
    if (on) this.start();
    else this.stop();
  },

  start() {
    this.active = true;
    this.cancelWait = zrWhenApp(() => {
      if (this.active && !this.sidebarHost) this.mount();
    });
  },

  stop() {
    this.active = false;
    this.cancelWait?.();
    this.observer?.disconnect();
    this.observer = null;
    this.resize?.disconnect();
    this.resize = null;
    window.removeEventListener("hashchange", this.onHash);
    window.removeEventListener("resize", this.onHash);
    this.sidebarHost?.remove();
    this.pageHost?.remove();
    this.sidebarHost = this.pageHost = null;
    this.restoreUserList();
  },

  // Zulip hides its user list with body.hide-right-sidebar, the class its
  // own user-list button toggles, and remembers the user's choice in
  // localStorage once they press that button. Until they have chosen, the
  // Notion layout starts with the list hidden; leaving the layout puts it
  // back unless they have chosen since.
  userListChosen() {
    return Object.keys(localStorage).some((k) => k.endsWith("__right-sidebar"));
  },

  hideUserList() {
    if (this.userListChosen() || document.body.classList.contains("hide-right-sidebar")) return;
    document.body.classList.add("hide-right-sidebar");
    this.hidUserList = true;
  },

  restoreUserList() {
    if (!this.hidUserList) return;
    this.hidUserList = false;
    if (!this.userListChosen()) document.body.classList.remove("hide-right-sidebar");
  },

  mount() {
    this.sidebarHost = document.createElement("zr-notion-sidebar");
    const sideRoot = zrShadow(this.sidebarHost, "styles/shell-notion.css");
    this.sidebar = zrEl("nav", { class: "sidebar", "aria-label": "Pages" });
    // Pinned under the page tree: search, then the account bar.
    this.bottom = zrEl("div", { class: "bottom" });
    sideRoot.append(this.sidebar, this.bottom);
    sideRoot.addEventListener("click", (e) => this.onClick(e));

    this.pageHost = document.createElement("zr-notion-page");
    const pageRoot = zrShadow(this.pageHost, "styles/shell-notion.css");
    this.crumbs = zrEl("div", { class: "crumbs" });
    this.header = zrEl("div", { class: "page-head" });
    pageRoot.append(this.crumbs, this.header);
    pageRoot.addEventListener("click", (e) => this.onClick(e));

    document.documentElement.append(this.sidebarHost, this.pageHost);
    this.hideUserList();

    this.observer = new MutationObserver(() => this.schedule());
    const watch = { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class"] };
    this.observer.observe(document.getElementById("left-sidebar"), watch);
    const header = document.getElementById("message_view_header");
    if (header) this.observer.observe(header, watch);
    this.onHash = () => this.schedule();
    window.addEventListener("hashchange", this.onHash);
    window.addEventListener("resize", this.onHash);
    // The page header follows the middle column, which moves when Zulip's
    // sidebars open or close.
    const middle = document.querySelector(".app-main .column-middle");
    if (middle) {
      this.resize = new ResizeObserver(() => this.schedule());
      this.resize.observe(middle);
    }
    zrLoadAccount().then(({ me, realm }) => {
      this.me = me;
      this.realm = realm;
      this.schedule();
    });
    this.render();
  },

  schedule() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      if (this.sidebarHost) this.render();
    });
  },

  // ---------- Rendering ----------

  render() {
    const data = zrReadSidebar(this.me?.id);
    zrReplaceKeepingFocus(this.sidebar, this.renderSidebar(data));
    zrReplaceKeepingFocus(this.bottom, this.renderBottom(data));
    this.placePage();
    this.renderPage(data);
  },

  isOpen(c) {
    return (c.active && !this.closed.has(c.id)) || this.open.has(c.id);
  },

  renderSidebar(data) {
    const out = [];
    const realm = this.realm?.name || "Zulip";
    out.push(
      zrEl(
        "div",
        { class: "workspace" },
        this.realm?.icon
          ? zrEl("img", { class: "ws-icon", src: this.realm.icon, alt: "" })
          : zrEl("span", { class: "ws-icon", style: `--hue: ${zrHueOf(realm)}` }, zrInitials(realm).slice(0, 1)),
        zrEl("span", { class: "ws-name" }, realm),
        // Notion's "«": shows on hover, folds the sidebar away.
        zrEl("button", { class: "ws-collapse", "data-action": "collapse", title: "사이드바 접기", "aria-label": "사이드바 접기" }, zrEl("span", { class: "icon", style: "--icon: var(--zr-n-collapse)" })),
      ),
    );

    const quick = zrEl("div", { class: "group" });
    for (const v of data.views) {
      quick.append(zrRow({ href: v.href, active: v.active, unread: v.unread }, zrEl("span", { class: "icon", style: `--icon: var(--zr-s-${v.icon || "chat"})` }), v.name));
    }
    out.push(quick);

    for (const f of data.folders) {
      const group = zrEl("section", { class: "group" }, zrEl("div", { class: "section-label" }, zrEl("span", {}, f.name)));
      for (const c of f.channels) {
        const open = this.isOpen(c);
        const row = zrRow(
          { href: c.href, active: c.active && !c.topics.some((t) => t.active), unread: c.unread, bold: c.unread > 0 && !c.muted, muted: c.muted, cls: "page" },
          zrEl(
            "button",
            { class: "caret" + (open ? " open" : ""), "data-toggle": c.id, "aria-label": open ? "하위 페이지 접기" : "하위 페이지 펼치기", "aria-expanded": open },
            zrEl("span", { class: "icon", style: "--icon: var(--zr-s-chevron-right)" }),
          ),
          zrEl("span", { class: "page-icon", style: c.color ? `--tint: ${c.color}` : "" }, zrEl("span", { class: "icon", style: `--icon: var(--zr-s-${c.private ? "lock" : "hashtag"})` })),
          c.name,
        );
        group.append(row);
        if (open) group.append(...this.renderTopics(c));
      }
      out.push(group);
    }

    if (data.dms.length) {
      const dms = zrEl("section", { class: "group" }, zrEl("div", { class: "section-label" }, zrEl("span", {}, "개인 메시지")));
      for (const d of data.dms) {
        const icon = d.group
          ? zrEl("span", { class: "page-icon" }, zrEl("span", { class: "icon", style: "--icon: var(--zr-s-dm-groups-3)" }))
          : zrEl("span", { class: "page-icon avatar" }, /^\d+$/.test(d.ids) ? zrEl("img", { src: `/avatar/${d.ids}`, alt: "" }) : null);
        dms.append(zrRow({ href: d.href, active: d.active, unread: d.unread, bold: d.unread > 0, cls: "page" }, zrEl("span", { class: "caret-space" }), icon, d.name));
      }
      out.push(dms);
    }
    return out;
  },

  // The bar pinned at the bottom: Zulip's search, then the account row
  // with Zulip's top-bar buttons (help, gear menu, user list). Each opens
  // Zulip's own; see ZR_NOTION_BUTTONS and styles/layout-notion.css.
  renderBottom(data) {
    const me = this.me;
    const button = (action, label, icon) =>
      zrEl("button", { class: "bar-button", "data-action": action, title: label, "aria-label": label }, zrEl("span", { class: "icon", style: `--icon: var(--zr-s-${icon})` }));
    return [
      zrEl("button", { class: "row search-row", "data-action": "search" }, zrEl("span", { class: "icon", style: "--icon: var(--zr-s-search)" }), zrEl("span", { class: "label" }, "검색")),
      zrEl(
        "div",
        { class: "account" },
        zrEl(
          "button",
          { class: "me", "data-action": "personal", title: "개인 메뉴", "aria-label": "개인 메뉴" },
          zrEl("span", { class: "me-avatar" }, me ? zrEl("img", { src: `/avatar/${me.id}`, alt: "" }) : null, zrEl("span", { class: `presence ${data.myPresence}` })),
          zrEl("span", { class: "me-name" }, me?.name || ""),
        ),
        button("help", "도움말", "help-bigger"),
        button("gear", "설정 메뉴", "gear"),
        button("userlist", "사용자 목록", "user-list"),
      ),
    ];
  },

  // Sub-pages. The open channel starts with Zulip's own short topic list
  // (with unread counts); a channel expanded by hand with its most recent
  // topics from the API. When there are more, a "더보기" row adds the
  // older ones from the API below them, a page at a time, and "접기" goes
  // back to the short list.
  renderTopics(c) {
    const fetched = zrTopics.get(c.id);
    let base = c.topics;
    if (!base.length) {
      if (!fetched) {
        this.loadTopics(c.id);
        return [this.subNote("불러오는 중…")];
      }
      base = fetched.slice(0, ZR_FIRST_TOPICS).map((t) => zrApiTopic(c, t));
      if (!base.length) return [this.subNote("하위 페이지 없음")];
    }
    const out = base.map((t) => this.topicRow(t));

    const added = this.extra.get(c.id) || 0;
    if (!added) {
      // Zulip's row says whether it left topics out; for a channel
      // expanded by hand, the API list does.
      const hidden = c.topics.length ? c.more : fetched.length > base.length ? { unread: 0, mention: false } : null;
      if (hidden) out.push(this.moreRow(c.id, hidden));
      return out;
    }
    const extra = zrExtraTopics(c, base, added);
    if (!extra) {
      // The same row, busy, so the keyboard stays on it.
      out.push(this.moreRow(c.id, null, { busy: true }));
      return out;
    }
    out.push(...extra.topics.map((t) => this.topicRow(t)));
    if (extra.left) out.push(this.moreRow(c.id, null));
    out.push(this.lessRow(c.id));
    return out;
  },

  topicRow(t) {
    return zrRow(
      { href: t.href, active: t.active, unread: t.unread, bold: t.unread > 0, cls: "page sub" },
      zrEl("span", { class: "caret-space" }),
      zrEl("span", { class: "page-icon plain" }, zrEl("span", { class: "icon", style: "--icon: var(--zr-s-topic)" })),
      zrTopicLabel(t),
    );
  },

  moreRow(id, hidden, { busy = false } = {}) {
    return zrEl(
      "button",
      { class: "row page sub more", "data-more": id, "aria-disabled": busy, "aria-busy": busy },
      zrEl("span", { class: "caret-space" }),
      zrEl("span", { class: "page-icon plain" }, zrEl("span", { class: "icon", style: "--icon: var(--zr-s-dots)" })),
      zrEl("span", { class: "label" }, busy ? "불러오는 중…" : "더보기"),
      hidden?.unread ? zrEl("span", { class: "count" + (hidden.mention ? " mention" : "") }, String(hidden.unread)) : null,
    );
  },

  lessRow(id) {
    return zrEl(
      "button",
      { class: "row page sub more", "data-less": id },
      zrEl("span", { class: "caret-space" }),
      zrEl("span", { class: "page-icon plain" }, zrEl("span", { class: "icon less", style: "--icon: var(--zr-s-chevron-down)" })),
      zrEl("span", { class: "label" }, "접기"),
    );
  },

  subNote(text) {
    return zrEl("div", { class: "sub-empty" }, text);
  },

  // Opening a channel again or pressing "더보기" asks for a fresh list,
  // so topics started since show up; the cached one stays meanwhile.
  loadTopics(id, options) {
    if (zrTopics.loading.has(id)) return;
    zrTopics.load(id, options).then(() => this.schedule());
  },

  // ---------- Page header ----------

  // Lines the page header up with Zulip's middle column and keeps the
  // breadcrumb clear of Zulip's search box in the same bar.
  placePage() {
    const middle = document.querySelector(".app-main .column-middle")?.getBoundingClientRect();
    // #searchbox spans the whole bar; the field itself is the form.
    const search = document.querySelector("#searchbox_form")?.getBoundingClientRect();
    if (!middle) return;
    const style = this.pageHost.style;
    style.setProperty("--page-left", `${middle.left}px`);
    style.setProperty("--page-width", `${middle.width}px`);
    // Zulip sizes its bar in em at its own font size; measure it instead
    // of resolving that em against the shell's.
    const bar = document.querySelector("#header-container .header")?.getBoundingClientRect();
    if (bar?.height) style.setProperty("--bar-height", `${bar.height}px`);
    // The breadcrumb starts where Zulip's bar starts its middle part, so it
    // never covers the bar's own buttons on the left (the sidebar toggle,
    // which reopens a collapsed sidebar), and ends before the search box
    // when that is in the bar (with the sidebar open it sits under the
    // shell's bottom bar instead).
    const nav = document.querySelector("#navbar-middle")?.getBoundingClientRect();
    const crumbStart = Math.max(middle.left, nav?.left ?? middle.left);
    const inBar = search && search.width && bar && search.top < bar.bottom;
    const crumbEnd = inBar ? search.left - 8 : middle.right;
    style.setProperty("--crumbs-offset", `${crumbStart - middle.left}px`);
    style.setProperty("--crumbs-width", `${Math.max(0, crumbEnd - crumbStart)}px`);
  },

  renderPage(data) {
    const zulipHeader = document.getElementById("message_view_header");
    const text = (sel) => zulipHeader?.querySelector(sel)?.textContent.replace(/\s+/g, " ").trim() || "";
    const folder = data.folders.find((f) => f.channels.some((c) => c.active));
    const channel = folder?.channels.find((c) => c.active);
    const topic = channel?.topics.find((t) => t.active);
    const description = text(".narrow_description");
    const viewIcon = [...(zulipHeader?.querySelector(".navbar-icon, i.zulip-icon")?.classList || [])].find((c) => c.startsWith("zulip-icon-"))?.slice(11);

    const crumbs = [{ label: this.realm?.name || "Zulip" }];
    let title;
    let icon;
    if (channel) {
      crumbs.push({ label: folder.name });
      crumbs.push({ label: channel.name, href: channel.href });
      if (topic) crumbs.push({ label: topic.name, href: topic.href });
      title = topic ? topic.name : channel.name;
      icon = zrEl("span", { class: "page-icon big", style: channel.color ? `--tint: ${channel.color}` : "" }, zrEl("span", { class: "icon", style: `--icon: var(--zr-s-${topic ? "topic" : channel.private ? "lock" : "hashtag"})` }));
    } else {
      title = text(".message-header-navbar-title") || zulipHeader?.textContent.replace(/\s+/g, " ").trim().split(" ")[0] || "";
      // Zulip's header text for views (Inbox, Direct message feed ...) is
      // its whole first part; the description follows separately.
      const full = zulipHeader?.textContent.replace(/\s+/g, " ").trim() || "";
      if (!text(".message-header-navbar-title") && description && full.endsWith(description)) title = full.slice(0, -description.length).trim();
      crumbs.push({ label: title });
      icon = zrEl("span", { class: "page-icon big plain" }, zrEl("span", { class: "icon", style: `--icon: var(--zr-s-${viewIcon || "chat"})` }));
    }

    this.crumbs.replaceChildren(
      ...crumbs.flatMap((c, i) => [
        i ? zrEl("span", { class: "sep", "aria-hidden": "true" }, "/") : null,
        c.href ? zrEl("a", { class: "crumb", href: c.href, "data-href": c.href }, c.label) : zrEl("span", { class: "crumb" }, c.label),
      ]).filter(Boolean),
    );
    const sub = topic ? `# ${channel.name}${description ? ` · ${description}` : ""}` : description;
    this.header.replaceChildren(icon, zrEl("div", { class: "page-text" }, zrEl("h1", { class: "page-title" }, title), sub ? zrEl("p", { class: "page-desc" }, sub) : null));
  },

  // ---------- Clicks ----------

  onClick(e) {
    const target = e.composedPath().find(
      (n) => n instanceof Element && (n.dataset?.href !== undefined || n.dataset?.toggle || n.dataset?.action || n.dataset?.more || n.dataset?.less),
    );
    if (!target) return;
    e.preventDefault();
    if (target.dataset.toggle) {
      const id = target.dataset.toggle;
      const channel = zrReadSidebar().folders.flatMap((f) => f.channels).find((c) => c.id === id);
      if (this.isOpen(channel || { id })) {
        this.open.delete(id);
        this.extra.delete(id);
        if (channel?.active) this.closed.add(id);
      } else {
        this.open.add(id);
        this.closed.delete(id);
        if (!channel?.topics.length) this.loadTopics(id, { refresh: true });
      }
      this.render();
      return;
    }
    if (target.dataset.more) {
      if (target.getAttribute("aria-disabled") === "true") return;
      const id = target.dataset.more;
      const added = this.extra.get(id) || 0;
      if (!added) this.loadTopics(id, { refresh: true });
      this.extra.set(id, added + ZR_MORE_TOPICS);
      this.render();
      return;
    }
    if (target.dataset.less) {
      this.extra.delete(target.dataset.less);
      this.render();
      return;
    }
    if (target.dataset.action === "search") {
      // Zulip's own search, as clicking its search box would.
      document.querySelector("#searchbox-input-container, #search_query")?.click();
      document.querySelector("#search_query")?.focus();
      return;
    }
    if (ZR_NOTION_BUTTONS[target.dataset.action]) {
      // Zulip's own button, which opens its menu (or folds the sidebar,
      // or shows the user list) just as a click on it in the top bar would.
      document.querySelector(ZR_NOTION_BUTTONS[target.dataset.action])?.click();
      return;
    }
    const href = target.dataset.href;
    if (href?.startsWith("#")) location.hash = href.slice(1);
  },
};
