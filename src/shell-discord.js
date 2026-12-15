// Discord layout: a navigation shell the extension draws itself.
//
//   [rail: home, one icon per channel folder] [channel list] [Zulip's feed]
//
// Zulip's own left sidebar stays in the page, hidden with CSS
// (visibility: hidden, so it keeps its layout and keeps updating). The
// shell only reads it: channels, folders, topics, DMs, unread counts and
// which row is active all come from there, so they are always as live as
// Zulip's own. Clicks navigate with Zulip's own URLs (location.hash), so
// back/forward and keyboard shortcuts keep working. The shell lives in a
// shadow root on an element of its own under <html>, outside the tree
// Zulip renders, so neither side's styles or re-renders reach the other.
// The root is open so the tests can measure it.
//
// Choosing a folder on the rail shows only that folder's channels in the
// shell. Zulip's own collapse state is never touched. The open channel's
// topics are Zulip's short list; "더보기" adds the older ones from Zulip's
// API (zrTopics in src/shell-common.js).
//
// The member list on the right works the same way: Zulip's user list stays
// hidden and live, and <zr-discord-members> draws its people grouped by
// presence (online, idle, offline). Its search box types into Zulip's own
// user filter, so filtering is Zulip's.

const zrDiscordShell = {
  active: false,
  host: null,
  root: null,
  observer: null,
  cancelWait: null,
  queued: false,
  folder: null, // "home" or a folder section id
  extra: new Map(), // channel id -> how many topics "더보기" has added
  lastHash: null,
  lastActive: null,
  me: null,
  realm: null,

  update(site) {
    const on = site?.layout === "discord";
    if (on === this.active) return;
    if (on) this.start();
    else this.stop();
  },

  start() {
    this.active = true;
    this.cancelWait = zrWhenApp(() => {
      if (this.active && !this.host) this.mount();
    });
  },

  stop() {
    this.active = false;
    this.cancelWait?.();
    this.observer?.disconnect();
    this.observer = null;
    window.removeEventListener("hashchange", this.onHash);
    this.host?.remove();
    this.host = null;
    this.root = null;
    this.membersHost?.remove();
    this.membersHost = null;
    this.membersRoot = null;
  },

  shadow(host) {
    return zrShadow(host, "styles/shell-discord.css");
  },

  mount() {
    this.host = document.createElement("zr-discord-shell");
    this.root = this.shadow(this.host);
    this.rail = zrEl("nav", { class: "rail", "aria-label": "Folders" });
    this.panel = zrEl("div", { class: "panel" });
    this.root.append(this.rail, this.panel);
    this.root.addEventListener("click", (e) => this.onClick(e));
    document.documentElement.append(this.host);

    const right = document.getElementById("right-sidebar");
    if (right) {
      this.membersHost = document.createElement("zr-discord-members");
      this.membersRoot = this.shadow(this.membersHost);
      this.memberSearch = zrEl("input", { class: "member-search", type: "search", placeholder: "멤버 검색", "aria-label": "멤버 검색" });
      this.memberSearch.addEventListener("input", () => this.filterMembers(this.memberSearch.value));
      this.memberList = zrEl("div", { class: "member-list" });
      this.membersRoot.append(zrEl("div", { class: "members" }, zrEl("div", { class: "member-head" }, this.memberSearch), this.memberList));
      this.membersRoot.addEventListener("click", (e) => this.onMemberClick(e));
      document.documentElement.append(this.membersHost);
    }

    this.observer = new MutationObserver(() => this.schedule());
    const watch = { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class"] };
    this.observer.observe(document.getElementById("left-sidebar"), watch);
    if (right) this.observer.observe(right, watch);
    this.onHash = () => this.schedule();
    window.addEventListener("hashchange", this.onHash);
    this.loadAccount();
    this.render();
  },

  async loadAccount() {
    const { me, realm } = await zrLoadAccount();
    this.me = me;
    this.realm = realm;
    this.schedule();
  },

  schedule() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      if (this.host) this.render();
    });
  },

  read() {
    return zrReadSidebar(this.me?.id);
  },

  // ---------- Rendering ----------

  render() {
    const data = this.read();
    const hash = location.hash;
    // Follow navigation: when Zulip marks another channel active, select
    // its folder; opening a DM selects home. Zulip updates the active row
    // a moment after the URL changes, hence watching the row, not the URL.
    const owner = data.folders.find((f) => f.channels.some((c) => c.active));
    const activeId = owner?.channels.find((c) => c.active).id ?? null;
    if (activeId && activeId !== this.lastActive) this.folder = owner.id;
    this.lastActive = activeId;
    if (hash !== this.lastHash) {
      this.lastHash = hash;
      // Views that aren't one channel (inbox, recent, combined feed,
      // mentions, DMs, searches) belong to home, as DMs do in Discord.
      // Overlays (#settings, #channels, #drafts ...) keep the selection.
      const view = hash === "" || /^#(inbox|recent|feed|all_messages)\b/.test(hash) ||
        (hash.startsWith("#narrow/") && !/^#narrow\/(channel|stream)\//.test(hash));
      if (view) this.folder = "home";
    }
    if (this.folder === null) this.folder = owner ? owner.id : "home";
    if (this.folder !== "home" && !data.folders.some((f) => f.id === this.folder)) this.folder = "home";

    zrReplaceKeepingFocus(this.rail, this.renderRail(data));
    if (this.memberList) zrReplaceKeepingFocus(this.memberList, this.renderMembers(this.readMembers()));
    zrReplaceKeepingFocus(this.panel, [...(this.folder === "home" ? this.renderHome(data) : this.renderFolder(data)), this.renderUser(data)]);
  },

  renderRail(data) {
    const dmUnread = data.dms.reduce((n, d) => n + d.unread, 0);
    const home = zrEl(
      "button",
      { class: "rail-item home", "data-folder": "home", title: "다이렉트 메시지", "aria-current": this.folder === "home" },
      this.realm?.icon ? zrEl("img", { src: this.realm.icon, alt: "" }) : zrEl("span", { class: "icon", style: "--icon: var(--zr-s-chat)" }),
      dmUnread ? zrEl("span", { class: "badge" }, String(dmUnread)) : null,
      zrEl("span", { class: "pill" }),
    );
    const items = [home, zrEl("div", { class: "rail-sep" })];
    for (const f of data.folders) {
      items.push(
        zrEl(
          "button",
          {
            class: "rail-item" + (f.unread ? " unread" : ""),
            "data-folder": f.id,
            title: f.name,
            "aria-current": this.folder === f.id,
            style: `--hue: ${zrHueOf(f.id)}`,
          },
          zrEl("span", { class: "initials" }, zrInitials(f.name)),
          f.mention ? zrEl("span", { class: "badge" }, "@") : null,
          zrEl("span", { class: "pill" }),
        ),
      );
    }
    return items;
  },

  renderHome(data) {
    const list = zrEl("div", { class: "list" });
    for (const v of data.views) {
      list.append(
        zrRow({ href: v.href, active: v.active, unread: v.unread, bold: v.unread > 0 }, zrEl("span", { class: "icon", style: `--icon: var(--zr-s-${v.icon || "chat"})` }), v.name),
      );
    }
    list.append(zrEl("div", { class: "category" }, zrEl("span", {}, "다이렉트 메시지")));
    for (const d of data.dms) {
      const avatar = d.group
        ? zrEl("span", { class: "avatar group" }, zrEl("span", { class: "icon", style: "--icon: var(--zr-s-dm-groups-3)" }))
        : zrEl(
            "span",
            { class: "avatar" },
            /^\d+$/.test(d.ids) ? zrEl("img", { src: `/avatar/${d.ids}`, alt: "" }) : null,
            d.presence ? zrEl("span", { class: `presence ${d.presence}` }) : null,
          );
      list.append(zrRow({ href: d.href, active: d.active, unread: d.unread, bold: d.unread > 0, cls: "dm" }, avatar, d.name));
    }
    return [zrEl("header", { class: "panel-head" }, zrEl("span", {}, this.realm?.name || "Zulip")), list];
  },

  renderFolder(data) {
    const folder = data.folders.find((f) => f.id === this.folder);
    const list = zrEl("div", { class: "list" });
    list.append(zrEl("div", { class: "category" }, zrEl("span", {}, "채팅 채널")));
    for (const c of folder.channels) {
      const icon = c.private ? "lock" : "hashtag";
      const r = zrRow(
        { href: c.href, active: c.active, unread: c.unread, bold: c.unread > 0 && !c.muted, muted: c.muted, mention: c.mention },
        zrEl("span", { class: "icon", style: `--icon: var(--zr-s-${icon})` }),
        c.name,
      );
      r.append(zrEl("button", { class: "row-menu", "data-menu-stream": c.id, title: "채널 메뉴", "aria-label": "채널 메뉴" }, zrEl("span", { class: "icon", style: "--icon: var(--zr-s-dots)" })));
      list.append(r);
      if (c.active) list.append(...this.renderTopics(c));
    }
    return [zrEl("header", { class: "panel-head" }, zrEl("span", {}, folder.name)), list];
  },

  // The open channel's topics, as threads: Zulip's own short list (with
  // unread counts), then, when Zulip left topics out, "더보기", which adds
  // the older ones from the API a page at a time, and "접기".
  renderTopics(c) {
    const out = c.topics.map((t) => this.topicRow(t));
    const added = this.extra.get(c.id) || 0;
    if (!added) {
      if (c.more) out.push(this.moreRow(c.id, c.more));
      return out;
    }
    const extra = zrExtraTopics(c, c.topics, added);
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
      { href: t.href, active: t.active, unread: t.unread, bold: t.unread > 0, cls: "topic" },
      zrEl("span", { class: "icon", style: "--icon: var(--zr-s-thread)" }),
      zrTopicLabel(t),
    );
  },

  moreRow(id, hidden, { busy = false } = {}) {
    return zrEl(
      "button",
      { class: "row topic more", "data-more": id, "aria-disabled": busy, "aria-busy": busy },
      zrEl("span", { class: "icon", style: "--icon: var(--zr-s-dots)" }),
      zrEl("span", { class: "label" }, busy ? "불러오는 중…" : "더보기"),
      hidden?.unread ? zrEl("span", { class: "count" + (hidden.mention ? " mention" : "") }, String(hidden.unread)) : null,
    );
  },

  lessRow(id) {
    return zrEl(
      "button",
      { class: "row topic more", "data-less": id },
      zrEl("span", { class: "icon less", style: "--icon: var(--zr-s-chevron-down)" }),
      zrEl("span", { class: "label" }, "접기"),
    );
  },

  renderUser(data) {
    const me = this.me;
    return zrEl(
      "footer",
      { class: "user" },
      zrEl("span", { class: "avatar" }, me ? zrEl("img", { src: `/avatar/${me.id}`, alt: "" }) : null, zrEl("span", { class: `presence ${data.myPresence}` })),
      zrEl("span", { class: "user-name" }, me?.name || ""),
      zrEl("button", { class: "user-button", "data-href": "#settings/profile", title: "설정", "aria-label": "설정" }, zrEl("span", { class: "icon", style: "--icon: var(--zr-s-gear)" })),
    );
  },

  // ---------- Member list ----------

  readMembers() {
    return zrReadMembers();
  },

  renderMembers(people) {
    const groups = [
      ["active", "온라인"],
      ["idle", "자리 비움"],
      ["offline", "오프라인"],
    ];
    const out = [];
    for (const [presence, label] of groups) {
      const list = people.filter((p) => p.presence === presence);
      if (!list.length) continue;
      out.push(zrEl("div", { class: "category" }, zrEl("span", {}, `${label} — ${list.length}`)));
      for (const p of list) {
        out.push(
          zrEl(
            "button",
            { class: `member ${presence}` + (presence === "offline" ? " muted" : ""), "data-user-id": p.id, title: p.name },
            zrEl(
              "span",
              { class: "avatar" },
              /^\d+$/.test(p.id) ? zrEl("img", { src: `/avatar/${p.id}`, alt: "" }) : null,
              zrEl("span", { class: `presence ${presence}` }),
            ),
            zrEl("span", { class: "member-text" }, zrEl("span", { class: "label" }, p.name), p.status ? zrEl("span", { class: "member-status" }, p.status) : null),
          ),
        );
      }
    }
    if (!out.length) out.push(zrEl("p", { class: "empty" }, "표시할 멤버가 없습니다."));
    return out;
  },

  // Zulip's own filter does the matching; its list re-renders and so do we.
  filterMembers(text) {
    const input = document.querySelector("#right-sidebar .user-list-filter");
    if (!input) return;
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  },

  // Clicking a member opens Zulip's user card, as clicking a member opens
  // a profile in Discord. It is anchored on the hidden row in the same
  // column, so it appears next to the list.
  onMemberClick(e) {
    const member = e.composedPath().find((n) => n instanceof Element && n.dataset?.userId);
    if (!member) return;
    e.preventDefault();
    const id = CSS.escape(member.dataset.userId);
    const row = document.querySelector(`#buddy_list_wrapper .user_sidebar_entry[data-user-id="${id}"]`);
    // Zulip opens the card from the picture itself; a click elsewhere on
    // the row opens a DM instead.
    row?.querySelector(".user-profile-picture img, .user-profile-picture")?.click();
  },

  onClick(e) {
    const target = e.composedPath().find(
      (n) => n instanceof Element && (n.dataset?.href || n.dataset?.folder || n.dataset?.menuStream || n.dataset?.more || n.dataset?.less),
    );
    if (!target) return;
    e.preventDefault();
    if (target.dataset.more) {
      if (target.getAttribute("aria-disabled") === "true") return;
      const id = target.dataset.more;
      const added = this.extra.get(id) || 0;
      // The first press asks for a fresh list, so new topics show up.
      if (!added && !zrTopics.loading.has(id)) zrTopics.load(id, { refresh: true }).then(() => this.schedule());
      this.extra.set(id, added + ZR_MORE_TOPICS);
      this.render();
      return;
    }
    if (target.dataset.less) {
      this.extra.delete(target.dataset.less);
      this.render();
      return;
    }
    if (target.dataset.menuStream) {
      // Zulip's own channel menu, opened from its hidden sidebar row.
      const id = target.dataset.menuStream;
      document.querySelector(`#stream_filters li[data-stream-id="${CSS.escape(id)}"] .stream-sidebar-menu-icon`)?.click();
      return;
    }
    if (target.dataset.folder) {
      this.folder = target.dataset.folder;
      this.render();
      return;
    }
    const href = target.dataset.href;
    if (href?.startsWith("#")) location.hash = href.slice(1);
  },
};
