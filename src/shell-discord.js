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
// shell. Zulip's own collapse state is never touched.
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
  waiter: null,
  queued: false,
  folder: null, // "home" or a folder section id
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
    const ready = () => document.getElementById("left-sidebar") && document.getElementById("stream_filters");
    const go = () => {
      if (!this.active || this.host) return;
      if (ready()) return this.mount();
      // Zulip renders the app with JS after load; wait for its sidebar.
      this.waiter = new MutationObserver(() => {
        if (!ready()) return;
        this.waiter.disconnect();
        this.waiter = null;
        if (this.active) this.mount();
      });
      this.waiter.observe(document.body, { childList: true, subtree: true });
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go, { once: true });
    else go();
  },

  stop() {
    this.active = false;
    this.waiter?.disconnect();
    this.waiter = null;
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

  // A shadow root with the shell's stylesheets.
  shadow(host) {
    const root = host.attachShadow({ mode: "open" });
    for (const file of ["styles/shell-icons.css", "styles/shell-discord.css"]) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = chrome.runtime.getURL(file);
      root.append(link);
    }
    return root;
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
    try {
      const [me, server] = await Promise.all([
        fetch("/json/users/me").then((r) => r.json()),
        fetch("/api/v1/server_settings").then((r) => r.json()),
      ]);
      this.me = { id: me.user_id, name: me.full_name };
      // Only an icon the organization uploaded: the default is an outside
      // gravatar URL, which a closed network can't load.
      const icon = String(server.realm_icon || "");
      this.realm = { name: server.realm_name, icon: icon.startsWith("/") ? icon : null };
      this.schedule();
    } catch {
      // The panel just shows less; navigation still works.
    }
  },

  schedule() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      if (this.host) this.render();
    });
  },

  // ---------- Reading Zulip's sidebar ----------

  read() {
    const count = (node) => {
      const n = parseInt(node?.textContent.trim() || "0", 10);
      return Number.isFinite(n) ? n : 0;
    };
    const text = (node) => node?.textContent.replace(/\s+/g, " ").trim() || "";
    const href = (node) => {
      const h = node?.getAttribute("href") || "";
      return h.startsWith("#") ? h : null;
    };

    const folders = [];
    for (const sec of document.querySelectorAll("#stream_filters .stream-list-section-container[data-section-id]")) {
      const channels = [];
      for (const li of sec.querySelectorAll("li.narrow-filter[data-stream-id]")) {
        const link = li.querySelector("a.subscription_block");
        channels.push({
          id: li.dataset.streamId,
          name: text(li.querySelector(".stream-name")),
          href: href(link),
          unread: count(li.querySelector(".channel-header .unread_count")),
          mention: Boolean(text(li.querySelector(".channel-header .unread_mention_info"))),
          private: Boolean(li.querySelector(".stream-privacy .zulip-icon-lock")),
          muted: li.classList.contains("out_of_home_view"),
          // In a topic view Zulip marks the topic row, not the channel row.
          active: li.classList.contains("active-filter") || Boolean(li.querySelector(".topic-list-item.active-sub-filter")),
          topics: [...li.querySelectorAll("li.topic-list-item")].map((t) => ({
            name: text(t.querySelector(".sidebar-topic-name-inner")),
            href: href(t.querySelector("a.topic-box")),
            unread: count(t.querySelector(".unread_count")),
            active: t.classList.contains("active-sub-filter"),
          })).filter((t) => t.name && t.href), // skip Zulip's "more topics" rows
        });
      }
      if (!channels.length) continue;
      folders.push({
        id: sec.dataset.sectionId,
        name: text(sec.querySelector(".left-sidebar-title")),
        unread: channels.reduce((n, c) => n + (c.muted ? 0 : c.unread), 0),
        mention: channels.some((c) => c.mention),
        channels,
      });
    }

    // Zulip hides some views until they have content (scheduled messages,
    // reminders); the hidden sidebar still computes display for them.
    const shown = (node) => getComputedStyle(node).display !== "none";
    const views = [...document.querySelectorAll("#left-sidebar-navigation-list > li")].filter(shown).map((li) => ({
      name: text(li.querySelector(".left-sidebar-navigation-label")),
      href: href(li.querySelector("a")),
      icon: [...(li.querySelector(".filter-icon i")?.classList || [])].find((c) => c.startsWith("zulip-icon-"))?.slice(11),
      unread: count(li.querySelector(".unread_count")),
      active: li.matches(".top-left-active-filter, .active-filter"),
    })).filter((v) => v.name && v.href);

    const dms = [...document.querySelectorAll("#left-sidebar .dm-list-item")].filter(shown).map((li) => {
      const box = li.querySelector(".dm-box");
      const icon = box?.querySelector(".conversation-partners-icon");
      const presence = ["active", "idle", "offline"].find((p) => icon?.classList.contains(`user-circle-${p}`)) || null;
      return {
        ids: box?.dataset.userIdsString || "",
        group: box?.dataset.isGroup === "true",
        name: text(li.querySelector(".conversation-partners-list")),
        href: href(box),
        unread: count(li.querySelector(".unread_count")),
        presence,
        active: li.classList.contains("active-sub-filter"),
      };
    });

    // My own presence, from my row in Zulip's user list.
    const myIcon = this.me && document.querySelector(`.user_sidebar_entry[data-user-id="${this.me.id}"] .user-circle`);
    const myPresence = ["active", "idle", "offline"].find((p) => myIcon?.classList.contains(`user-circle-${p}`)) || "active";

    return { folders, views, dms, myPresence };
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

    this.rail.replaceChildren(...this.renderRail(data));
    if (this.memberList) this.memberList.replaceChildren(...this.renderMembers(this.readMembers()));
    this.panel.replaceChildren(...(this.folder === "home" ? this.renderHome(data) : this.renderFolder(data)), this.renderUser(data));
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
      if (c.active) {
        for (const t of c.topics) {
          list.append(
            zrRow({ href: t.href, active: t.active, unread: t.unread, bold: t.unread > 0, cls: "topic" }, zrEl("span", { class: "icon", style: "--icon: var(--zr-s-thread)" }), t.name),
          );
        }
      }
    }
    return [zrEl("header", { class: "panel-head" }, zrEl("span", {}, folder.name)), list];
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

  // People in Zulip's user list for the current view. In a channel or a
  // conversation the "others" group (people outside it) is left out, as
  // Discord lists only the channel's members; in views with no such
  // context (all DMs, inbox) Zulip puts everyone there, so all are shown.
  // Rows Zulip's own filter has hidden stay hidden.
  readMembers() {
    const people = [];
    const rows = [...document.querySelectorAll("#buddy_list_wrapper .user_sidebar_entry[data-user-id]")];
    const scoped = rows.filter((li) => !li.closest("#buddy-list-other-users-container"));
    for (const li of scoped.length ? scoped : rows) {
      if (getComputedStyle(li).display === "none") continue;
      const id = li.dataset.userId;
      if (people.some((p) => p.id === id)) continue;
      const circle = li.querySelector(".user-circle");
      people.push({
        id,
        name: li.querySelector(".user-name")?.textContent.trim() || li.dataset.name || "",
        status: li.querySelector(".status-text")?.textContent.trim() || "",
        presence: ["active", "idle", "offline"].find((p) => circle?.classList.contains(`user-circle-${p}`)) || "offline",
      });
    }
    return people;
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
    const target = e.composedPath().find((n) => n instanceof Element && (n.dataset?.href || n.dataset?.folder || n.dataset?.menuStream));
    if (!target) return;
    e.preventDefault();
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

// ---------- helpers ----------

// Builds elements without innerHTML: names come from users.
function zrEl(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    node.setAttribute(k, v === true ? "true" : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined) node.append(c);
  return node;
}

function zrRow({ href, active, unread, bold, muted, mention, cls }, ...content) {
  const r = zrEl(
    "a",
    {
      class: ["row", cls, active && "active", bold && "bold", muted && "muted"].filter(Boolean).join(" "),
      href: href || "#",
      "data-href": href || "",
      "aria-current": active ? "page" : false,
    },
    ...content.map((c) => (typeof c === "string" ? zrEl("span", { class: "label" }, c) : c)),
  );
  if (unread) r.append(zrEl("span", { class: "count" + (mention ? " mention" : "") }, String(unread)));
  return r;
}

function zrInitials(name) {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  if (/^\p{Script=Hangul}/u.test(words[0])) return words[0].slice(0, 2);
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return words.slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}

// Stable hue per folder id (golden angle), same as the Notion layout.
function zrHueOf(id) {
  const n = /^\d+$/.test(id) ? Number(id) : [...String(id)].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 0);
  return Math.round((n * 137.508) % 360);
}
