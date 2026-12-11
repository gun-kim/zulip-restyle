// Discord layout shell: does the navigation it draws actually work?
//   node test/shell.mjs
import assert from "node:assert/strict";
import { launch, login, setSite, waitForTheme, BASE } from "./lib.mjs";

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // local test server
const SITE = { enabled: true, theme: "midnight", layout: "discord", icons: "regular", font: "hangul", avatars: "square", width: "full" };

const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(`PASS ${name}`);
  } catch (e) {
    results.push(`FAIL ${name}: ${e.message.split("\n")[0]}`);
  }
};

// Sends a message as another test user, through the API.
async function sendAs(email, channel, topic, content) {
  const key = (await (await fetch(new URL("/api/v1/fetch_api_key", BASE), {
    method: "POST",
    body: new URLSearchParams({ username: email, password: "testpass123" }),
  })).json()).api_key;
  const res = await fetch(new URL("/api/v1/messages", BASE), {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(`${email}:${key}`).toString("base64") },
    body: new URLSearchParams({ type: "stream", to: channel, topic, content }),
  });
  assert.equal((await res.json()).result, "success");
}

const env = await launch({ width: 1400 });
await setSite(env, SITE);
const page = await login(env);
await waitForTheme(page, "midnight");

const shell = () => page.locator("zr-discord-shell");
// Reads what the shell shows (its shadow root is open).
const view = () =>
  page.evaluate(() => {
    const root = document.querySelector("zr-discord-shell")?.shadowRoot;
    if (!root) return null;
    const text = (n) => n?.textContent.trim() || "";
    return {
      rail: [...root.querySelectorAll(".rail-item")].map((b) => ({ folder: b.dataset.folder, title: b.title, current: b.getAttribute("aria-current") === "true" })),
      head: text(root.querySelector(".panel-head")),
      rows: [...root.querySelectorAll(".row")].map((r) => ({
        label: text(r.querySelector(".label")),
        count: text(r.querySelector(".count")),
        active: r.classList.contains("active"),
        topic: r.classList.contains("topic"),
        dm: r.classList.contains("dm"),
        href: r.dataset.href,
      })),
      user: text(root.querySelector(".user-name")),
    };
  });
const click = (selector) =>
  page.evaluate((s) => {
    const n = document.querySelector("zr-discord-shell").shadowRoot.querySelector(s);
    if (!n) throw new Error(`no ${s}`);
    n.click();
  }, selector);
const clickRow = (label) =>
  page.evaluate((l) => {
    const rows = [...document.querySelector("zr-discord-shell").shadowRoot.querySelectorAll(".row")];
    const r = rows.find((x) => x.querySelector(".label")?.textContent.trim() === l);
    if (!r) throw new Error(`no row ${l}`);
    r.click();
  }, label);
const zulipTitle = () => page.evaluate(() => document.querySelector("#message_view_header")?.textContent.replace(/\s+/g, " ").trim());

await check("shell is drawn, and Zulip's own left sidebar is hidden behind it", async () => {
  await shell().waitFor({ state: "visible" });
  const hidden = await page.evaluate(() => getComputedStyle(document.getElementById("left-sidebar")).visibility);
  assert.equal(hidden, "hidden");
  await page.waitForFunction(() => document.querySelector("zr-discord-shell").shadowRoot.querySelector(".user-name")?.textContent.trim());
});

await check("rail: home plus one icon per channel folder in Zulip's sidebar", async () => {
  const sections = await page.evaluate(() =>
    [...document.querySelectorAll("#stream_filters .stream-list-section-container[data-section-id]")]
      .filter((s) => s.querySelector("li.narrow-filter"))
      .map((s) => s.dataset.sectionId),
  );
  const v = await view();
  assert.deepEqual(v.rail.map((r) => r.folder), ["home", ...sections]);
  assert.equal(v.user, "관리자");
});

await check("home: Zulip's views and the DM list, with avatars", async () => {
  await click('.rail-item[data-folder="home"]');
  await page.waitForTimeout(200);
  const v = await view();
  assert.ok(v.rows.some((r) => r.href === "#inbox"), "inbox row");
  assert.ok(v.rows.filter((r) => r.dm).length >= 3, "dm rows");
  assert.ok(!v.rows.some((r) => /scheduled/i.test(r.label)), "hidden views stay hidden");
});

await check("choosing a folder shows only its channels", async () => {
  await click('.rail-item[data-folder="2"]');
  await page.waitForTimeout(200);
  const v = await view();
  assert.equal(v.head, "지원");
  assert.deepEqual(v.rows.map((r) => r.label), ["행정반"]);
  assert.ok(v.rail.find((r) => r.folder === "2").current);
});

await check("clicking a channel opens it in Zulip and lists its topics", async () => {
  await clickRow("행정반");
  await page.waitForFunction(() => /행정반/.test(document.querySelector("#message_view_header")?.textContent || ""));
  await page.waitForFunction(() =>
    [...document.querySelector("zr-discord-shell").shadowRoot.querySelectorAll(".row.topic")].length > 0,
  );
  const v = await view();
  assert.ok(v.rows.find((r) => r.label === "행정반").active);
  assert.ok(v.rows.some((r) => r.topic && r.label === "외출 신청"));
});

await check("clicking a topic narrows to it", async () => {
  await clickRow("외출 신청");
  await page.waitForFunction(() => /외출/.test(decodeURIComponent(location.hash.replace(/\./g, "%"))));
  await page.waitForFunction(() =>
    [...document.querySelector("zr-discord-shell").shadowRoot.querySelectorAll(".row.topic.active")].some((r) => r.textContent.includes("외출 신청")),
  );
});

await check("navigating elsewhere follows: a channel in another folder selects that folder", async () => {
  const id = await page.evaluate(async () => (await (await fetch("/json/streams")).json()).streams.find((s) => s.name === "작전과").stream_id);
  await page.evaluate((i) => (location.hash = `#narrow/channel/${i}-x`), id);
  await page.waitForFunction(() => document.querySelector("zr-discord-shell").shadowRoot.querySelector(".panel-head")?.textContent.trim() === "작전");
});

await check("a DM opened from home navigates and selects home", async () => {
  await click('.rail-item[data-folder="home"]');
  await page.waitForTimeout(200);
  await clickRow("Alex Kang");
  await page.waitForFunction(() => location.hash.startsWith("#narrow/dm/"));
  const v = await view();
  assert.ok(v.rail.find((r) => r.folder === "home").current);
  assert.ok(v.rows.find((r) => r.label === "Alex Kang").active);
});

await check("unread counts update live when a message arrives", async () => {
  await click('.rail-item[data-folder="1"]');
  await page.waitForTimeout(200);
  const before = Number((await view()).rows.find((r) => r.label === "정보과")?.count || 0);
  await sendAs("kim@example.com", "정보과", "실시간 테스트", "셸 안 읽은 수 확인용 메시지");
  await page.waitForFunction(
    (b) => {
      const rows = [...document.querySelector("zr-discord-shell").shadowRoot.querySelectorAll(".row")];
      const r = rows.find((x) => x.querySelector(".label")?.textContent.trim() === "정보과");
      return Number(r?.querySelector(".count")?.textContent || 0) === b + 1;
    },
    before,
    { timeout: 15000 },
  );
});

await check("the channel menu button opens Zulip's own channel menu", async () => {
  await page.evaluate(() => {
    const root = document.querySelector("zr-discord-shell").shadowRoot;
    const row = [...root.querySelectorAll(".row")].find((x) => x.querySelector(".label")?.textContent.trim() === "작전과");
    row.querySelector(".row-menu").click();
  });
  await page.waitForSelector("[data-tippy-root]", { state: "visible", timeout: 5000 });
  await page.keyboard.press("Escape");
});

await check("the settings button opens Zulip's settings", async () => {
  await click(".user-button");
  await page.waitForSelector("#settings_page", { state: "visible" });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
});

await check("collapsing the left sidebar steps the shell aside for Zulip's layout", async () => {
  // Zulip's toggle sits under the shell; use Zulip's own body class path.
  await page.evaluate(() => document.querySelector(".left-sidebar-toggle-button").click());
  await page.waitForFunction(() => document.body.classList.contains("hide-left-sidebar"));
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("zr-discord-shell")).display), "none");
  await page.evaluate(() => document.querySelector(".left-sidebar-toggle-button").click());
  await page.waitForFunction(() => !document.body.classList.contains("hide-left-sidebar"));
});

await check("narrow window: shell hidden, Zulip's sidebar back", async () => {
  await page.setViewportSize({ width: 700, height: 900 });
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("zr-discord-shell")).display), "none");
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.waitForTimeout(500);
});

await check("switching to another layout removes the shell and shows Zulip's sidebar", async () => {
  await setSite(env, { ...SITE, layout: "zulip" });
  await page.waitForFunction(() => !document.querySelector("zr-discord-shell"));
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("left-sidebar")).visibility), "visible");
  assert.equal(await zulipTitle() !== "", true);
});

await check("no page errors", async () => {
  assert.deepEqual(env.errors.filter((e) => !/favicon|Failed to load resource/.test(e)), []);
});

await env.context.close();
console.log(results.join("\n"));
process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
