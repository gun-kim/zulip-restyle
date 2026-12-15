// Shared pieces of the layout shells (src/shell-discord.js,
// src/shell-notion.js): building elements, reading Zulip's hidden sidebars,
// loading the account, waiting for the app, making a shadow root.
//
// The shells never change Zulip's DOM. They read Zulip's left sidebar and
// user list, which stay in the page (hidden with CSS) and keep updating,
// and draw their own UI in shadow roots under <html>.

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

// Stable hue per folder id (golden angle).
function zrHueOf(id) {
  const n = /^\d+$/.test(id) ? Number(id) : [...String(id)].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 0);
  return Math.round((n * 137.508) % 360);
}

// A shadow root with the shell icons and the given stylesheet.
function zrShadow(host, css) {
  const root = host.attachShadow({ mode: "open" }); // open so tests can measure it
  for (const file of ["styles/shell-icons.css", css]) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = chrome.runtime.getURL(file);
    root.append(link);
  }
  return root;
}

// Calls back once Zulip has rendered its app (it does so with JS after the
// page loads). Returns a function that cancels the wait.
function zrWhenApp(callback) {
  const ready = () => document.getElementById("left-sidebar") && document.getElementById("stream_filters");
  let observer = null;
  let cancelled = false;
  const go = () => {
    if (cancelled) return;
    if (ready()) return callback();
    observer = new MutationObserver(() => {
      if (!ready()) return;
      observer.disconnect();
      observer = null;
      if (!cancelled) callback();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go, { once: true });
  else go();
  return () => {
    cancelled = true;
    observer?.disconnect();
  };
}

// The signed-in user and the organization, once per page.
let zrAccountPromise = null;
function zrLoadAccount() {
  zrAccountPromise ||= Promise.all([
    fetch("/json/users/me").then((r) => r.json()),
    fetch("/api/v1/server_settings").then((r) => r.json()),
  ])
    .then(([me, server]) => {
      // Only an icon the organization uploaded: the default is an outside
      // gravatar URL, which a closed network can't load.
      const icon = String(server.realm_icon || "");
      return {
        me: { id: me.user_id, name: me.full_name },
        realm: { name: server.realm_name, icon: icon.startsWith("/") ? icon : null },
      };
    })
    .catch(() => ({ me: null, realm: null }));
  return zrAccountPromise;
}

// ---------- Reading Zulip's left sidebar ----------

function zrReadSidebar(myId) {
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
      const privacy = li.querySelector(".stream-privacy");
      channels.push({
        id: li.dataset.streamId,
        name: text(li.querySelector(".stream-name")),
        href: href(li.querySelector("a.subscription_block")),
        unread: count(li.querySelector(".channel-header .unread_count")),
        mention: Boolean(text(li.querySelector(".channel-header .unread_mention_info"))),
        private: Boolean(privacy?.querySelector(".zulip-icon-lock")),
        // The channel's own color, as Zulip paints its icon.
        color: privacy ? getComputedStyle(privacy).color : null,
        muted: li.classList.contains("out_of_home_view"),
        // In a topic view Zulip marks the topic row, not the channel row.
        active: li.classList.contains("active-filter") || Boolean(li.querySelector(".topic-list-item.active-sub-filter")),
        topics: [...li.querySelectorAll("li.topic-list-item:not(.show-more-topics)")]
          .map((t) => {
            const name = text(t.querySelector(".sidebar-topic-name-inner"));
            return {
              name,
              // The topic's real name (Zulip shows "" as "general chat"),
              // to match it with topics from the API.
              key: (t.dataset.topicName ?? name).toLowerCase(),
              resolved: Boolean(text(t.querySelector(".sidebar-topic-check"))),
              href: href(t.querySelector("a.topic-box")),
              unread: count(t.querySelector(".unread_count")),
              active: t.classList.contains("active-sub-filter"),
            };
          })
          .filter((t) => t.name && t.href),
        // Zulip lists only a channel's recent topics, those with unread
        // messages and the open one, then a "Show all topics" row that
        // counts the unread messages in the topics it left out.
        more: (() => {
          const row = li.querySelector("li.topic-list-item.show-more-topics");
          if (!row) return null;
          return { unread: count(row.querySelector(".unread_count")), mention: Boolean(text(row.querySelector(".unread_mention_info"))) };
        })(),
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
  const views = [...document.querySelectorAll("#left-sidebar-navigation-list > li")]
    .filter(shown)
    .map((li) => ({
      name: text(li.querySelector(".left-sidebar-navigation-label")),
      href: href(li.querySelector("a")),
      icon: [...(li.querySelector(".filter-icon i")?.classList || [])].find((c) => c.startsWith("zulip-icon-"))?.slice(11),
      unread: count(li.querySelector(".unread_count")),
      active: li.matches(".top-left-active-filter, .active-filter"),
    }))
    .filter((v) => v.name && v.href);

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
  const myIcon = myId && document.querySelector(`.user_sidebar_entry[data-user-id="${myId}"] .user-circle`);
  const myPresence = ["active", "idle", "offline"].find((p) => myIcon?.classList.contains(`user-circle-${p}`)) || "active";

  return { folders, views, dms, myPresence };
}

// ---------- Reading Zulip's user list ----------

// People in Zulip's user list for the current view. In a channel or a
// conversation the "others" group (people outside it) is left out; in
// views with no such context (all DMs, inbox) Zulip puts everyone there,
// so all are kept. Rows Zulip's own filter has hidden stay hidden.
function zrReadMembers() {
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
}

// ---------- Topics beyond Zulip's short list ----------
//
// Zulip's sidebar lists only some of a channel's topics (see zrReadSidebar).
// The shells reach the others with "더보기", from Zulip's API.

const ZR_MORE_TOPICS = 20; // topics each "더보기" adds

// A channel's topics from the API, newest first. One request per channel
// at a time; a cached list stays readable while a fresh one loads.
const zrTopics = {
  lists: new Map(), // channel id -> [{ name, max_id }]
  loading: new Map(), // channel id -> the request's promise

  get(id) {
    return this.lists.get(id);
  },

  // Resolves once the list is there (at once if it is cached and no fresh
  // one is wanted). Never rejects: a failed request leaves an empty list,
  // or the cached one.
  load(id, { refresh = false } = {}) {
    if (this.loading.has(id)) return this.loading.get(id);
    if (this.lists.has(id) && !refresh) return Promise.resolve();
    const request = fetch(`/json/users/me/${encodeURIComponent(id)}/topics?allow_empty_topic_name=true`)
      .then((res) => res.json())
      .then((json) => {
        if (json.result !== "success") throw new Error(json.msg);
        this.lists.set(id, json.topics.sort((a, b) => b.max_id - a.max_id));
      })
      .catch(() => {
        if (!this.lists.has(id)) this.lists.set(id, []);
      })
      .finally(() => this.loading.delete(id));
    this.loading.set(id, request);
    return request;
  },
};

// A topic from the API, shaped like one read from Zulip's sidebar. The API
// gives no unread counts; the count on "더보기" stands for them.
function zrApiTopic(channel, t) {
  const resolved = t.name.startsWith("✔ ");
  const bare = resolved ? t.name.slice(2) : t.name;
  // Zulip shows the empty topic under a name of the organization's.
  const name = bare || document.querySelector("#left-sidebar .empty-topic-display")?.textContent.trim() || "general chat";
  const href = channel.href ? `${channel.href}/topic/${zrHashEncode(t.name)}` : null;
  return { name, key: t.name.toLowerCase(), resolved, href, unread: 0, active: false };
}

// The topics "더보기" has added below `listed` (the topics already shown):
// the first `added` of the channel's other topics, and whether any are
// left. null while the list loads.
function zrExtraTopics(channel, listed, added) {
  const list = zrTopics.get(channel.id);
  if (!list) return null;
  const shown = new Set(listed.map((t) => t.key));
  const rest = list.filter((t) => !shown.has(t.name.toLowerCase()));
  return { topics: rest.slice(0, added).map((t) => zrApiTopic(channel, t)), left: rest.length > added };
}

// A topic's label: Zulip draws a resolved topic's check apart from its name.
function zrTopicLabel(t) {
  return t.resolved && !t.name.startsWith("✔") ? `✔ ${t.name}` : t.name;
}

// Zulip's URL encoding for narrow operands: encodeURIComponent with "%"
// written as "." (and "." itself escaped first).
function zrHashEncode(text) {
  return encodeURIComponent(text).replace(/\./g, "%2E").replace(/%/g, ".");
}

// ---------- Redrawing ----------

const ZR_FOCUS_KEYS = ["data-more", "data-less", "data-toggle", "data-folder", "data-menu-stream", "data-user-id", "data-action", "data-href"];

// Replaces a container's rows, keeping the keyboard on the row it was on
// (the new row with the same data-* key). When the last "더보기" is gone,
// its "접기" takes the focus.
function zrReplaceKeepingFocus(container, nodes) {
  const focused = container.getRootNode().activeElement;
  const inside = focused && container.contains(focused);
  const key = inside && ZR_FOCUS_KEYS.find((a) => focused.hasAttribute(a));
  const value = key && focused.getAttribute(key);
  container.replaceChildren(...nodes);
  if (!value) return;
  const again = [...container.querySelectorAll(`[${key}]`)].find((n) => n.getAttribute(key) === value);
  const stand = key === "data-more" ? container.querySelector(`[data-less="${CSS.escape(value)}"]`) : null;
  (again || stand)?.focus({ preventScroll: true });
}
