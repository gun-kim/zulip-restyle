// The Zulip screens the visual check walks through. Each entry opens a
// screen from a settled state (no overlay open, Escape pressed).
// `core` screens are also checked at narrow widths.

async function streamIds(page) {
  return page.evaluate(async () => {
    const res = await fetch("/json/streams");
    const { streams } = await res.json();
    return Object.fromEntries(streams.map((s) => [s.name, s.stream_id]));
  });
}

// Zulip's hash encoding: encodeURIComponent with % turned into '.'.
const enc = (text) => encodeURIComponent(text).replace(/\./g, "%2E").replace(/%/g, ".");

async function go(page, hash, ready) {
  await page.evaluate((h) => (window.location.hash = h), hash);
  if (ready) await page.waitForSelector(ready, { state: "visible", timeout: 15000 });
  await page.waitForTimeout(700);
}

async function reset(page) {
  for (let i = 0; i < 3; i++) await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
}

// Selects the newest message in the current narrow and opens something on it.
async function onLastMessage(page, key, ready) {
  await page.keyboard.press("End");
  await page.waitForTimeout(300);
  await page.keyboard.press(key);
  await page.waitForSelector(ready, { state: "visible", timeout: 5000 });
  await page.waitForTimeout(400);
}

export function screens() {
  let ids;
  let rightWasHidden = false;
  const channel = async (page, name, topic) => {
    ids ||= await streamIds(page);
    const hash = `#narrow/channel/${ids[name]}-${enc(name)}` + (topic ? `/topic/${enc(topic)}` : "");
    await go(page, hash, ".message-list .message_row");
  };

  return [
    { id: "inbox", core: true, open: (p) => go(p, "#inbox", "#inbox-main") },
    { id: "recent", core: true, open: (p) => go(p, "#recent", "#recent_view_table") },
    { id: "feed", core: true, open: (p) => go(p, "#feed", ".message-list .message_row") },
    { id: "channel", core: true, open: (p) => channel(p, "작전과") },
    { id: "topic-table", open: (p) => channel(p, "작전과", "주간 훈련 계획") },
    { id: "channel-code", open: (p) => channel(p, "개발팀") },
    { id: "channel-poll", open: (p) => channel(p, "행정반") },
    { id: "dms", core: true, open: (p) => go(p, "#narrow/is/dm", ".message-list .message_row") },
    { id: "mentions", open: (p) => go(p, "#narrow/is/mentioned", ".message-list .message_row") },
    {
      id: "compose",
      core: true,
      open: async (p) => {
        await channel(p, "작전과", "주간 훈련 계획");
        await p.keyboard.press("r");
        await p.waitForSelector("#compose-textarea", { state: "visible" });
        await p.fill("#compose-textarea", "답장 작성 중입니다. **굵게** `코드`");
        await p.waitForTimeout(300);
      },
    },
    {
      id: "mention-typeahead",
      open: async (p) => {
        await channel(p, "작전과", "주간 훈련 계획");
        await p.keyboard.press("r");
        await p.waitForSelector("#compose-textarea", { state: "visible" });
        await p.fill("#compose-textarea", "");
        await p.type("#compose-textarea", "@상");
        // Search keeps its own (hidden) suggestion list in the page; wait
        // for a visible item, i.e. the compose box's.
        await p.locator(".typeahead.dropdown-menu li:visible").first().waitFor();
        await p.waitForTimeout(400);
      },
    },
    {
      id: "message-menu",
      open: async (p) => {
        await channel(p, "작전과", "주간 훈련 계획");
        await onLastMessage(p, "i", ".popover-menu, [data-tippy-root]");
      },
    },
    {
      id: "user-card",
      open: async (p) => {
        await channel(p, "작전과", "주간 훈련 계획");
        await onLastMessage(p, "u", ".user-card-popover-title, #user-card-popover, [data-tippy-root]");
      },
    },
    {
      id: "emoji-picker",
      open: async (p) => {
        await channel(p, "잡담", "점심 메뉴");
        await onLastMessage(p, ":", "#emoji-picker, .emoji-picker-popover");
      },
    },
    {
      id: "search",
      open: async (p) => {
        await go(p, "#inbox", "#inbox-main");
        await p.keyboard.press("/");
        await p.keyboard.type("훈련");
        await p.waitForTimeout(800);
      },
    },
    {
      id: "shortcuts-modal",
      open: async (p) => {
        await go(p, "#inbox", "#inbox-main");
        await p.keyboard.press("?");
        await p.waitForSelector(".informational-overlays, #keyboard-shortcuts", { state: "visible" });
        await p.waitForTimeout(400);
      },
    },
    {
      // A modal: the logged-in user's profile.
      id: "user-profile",
      open: async (p) => {
        const me = await p.evaluate(async () => (await (await fetch("/json/users/me")).json()).user_id);
        await go(p, `#user/${me}`, "#user-profile-modal .modal__container");
      },
    },
    { id: "settings-profile", open: (p) => go(p, "#settings/profile", "#settings_page") },
    // The extension hides Zulip's theme and font size settings here
    // (styles/settings.css), so the rows below them move up on purpose.
    { id: "settings-preferences", geometry: false, open: (p) => go(p, "#settings/preferences", "#settings_page") },
    { id: "org-settings", open: (p) => go(p, "#organization/organization-profile", "#settings_page") },
    { id: "channel-settings", open: (p) => go(p, "#channels/subscribed", "#add_new_subscription") },
    {
      // Both sidebars collapsed by the user (wide screens only).
      id: "sidebars-hidden",
      widths: (w) => w >= 1200,
      // A layout may start with the user list hidden already (Notion).
      open: async (p) => {
        await channel(p, "작전과");
        rightWasHidden = await p.evaluate(() => document.body.classList.contains("hide-right-sidebar"));
        await p.click(".left-sidebar-toggle-button");
        if (!rightWasHidden) await p.click("#userlist-toggle-button");
        await p.waitForFunction(() => document.body.matches(".hide-left-sidebar.hide-right-sidebar"));
        await p.waitForTimeout(500);
      },
      close: async (p) => {
        await p.click(".left-sidebar-toggle-button");
        if (!rightWasHidden) await p.click("#userlist-toggle-button");
        await p.waitForFunction((hidden) => !document.body.matches(".hide-left-sidebar") && document.body.matches(".hide-right-sidebar") === hidden, rightWasHidden);
      },
    },
    {
      // Narrow screens hide the left sidebar; the toggle opens it over
      // the feed.
      id: "left-overlay",
      widths: (w) => w < 768,
      open: async (p) => {
        await channel(p, "작전과");
        // At this width Zulip puts #streamlist-toggle over the button.
        await p.click("#streamlist-toggle");
        await p.waitForSelector(".column-left.expanded #left-sidebar", { state: "visible" });
        await p.waitForTimeout(500);
      },
      close: async (p) => {
        await p.click("#streamlist-toggle");
        await p.waitForFunction(() => !document.querySelector(".column-left.expanded"));
      },
    },
  ].map((s) => ({ ...s, reset }));
}
