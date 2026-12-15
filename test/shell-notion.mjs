// Notion layout shell: does the page tree and page header actually work?
//   node test/shell-notion.mjs
import assert from "node:assert/strict";
import { launch, login, setSite, waitForTheme, overlaysCovered, BASE, EMAIL } from "./lib.mjs";

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // local test server
const SITE = { enabled: true, theme: "paper", layout: "notion", icons: "thin", font: "hangul", avatars: "square", width: "full" };

const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(`PASS ${name}`);
  } catch (e) {
    results.push(`FAIL ${name}: ${e.message.split("\n")[0]}`);
  }
};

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
await waitForTheme(page, "paper");

const side = (fn, arg) => page.evaluate(new Function("arg", `const root = document.querySelector("zr-notion-sidebar").shadowRoot; ${fn}`), arg);
const rows = () =>
  side(`return [...root.querySelectorAll(".row")].map((r) => ({
    label: r.querySelector(".label")?.textContent.trim() || "",
    count: r.querySelector(".count")?.textContent.trim() || "",
    active: r.classList.contains("active"),
    sub: r.classList.contains("sub"),
    page: r.classList.contains("page"),
  }));`);
const clickRow = (label) =>
  side(`const r = [...root.querySelectorAll(".row")].find((x) => x.querySelector(".label")?.textContent.trim() === arg);
    if (!r) throw new Error("no row " + arg); r.click();`, label);
const clickCaret = (label) =>
  side(`const r = [...root.querySelectorAll(".row.page")].find((x) => x.querySelector(".label")?.textContent.trim() === arg);
    if (!r) throw new Error("no page " + arg); r.querySelector(".caret").click();`, label);
const pageHead = () =>
  page.evaluate(() => {
    const root = document.querySelector("zr-notion-page").shadowRoot;
    return {
      title: root.querySelector(".page-title")?.textContent.trim(),
      desc: root.querySelector(".page-desc")?.textContent.trim() || "",
      crumbs: [...root.querySelectorAll(".crumb")].map((c) => c.textContent.trim()),
    };
  });
const waitTitle = (title) =>
  page.waitForFunction((t) => document.querySelector("zr-notion-page")?.shadowRoot.querySelector(".page-title")?.textContent.trim() === t, title, { timeout: 10000 });
const streams = await page.evaluate(async () =>
  Object.fromEntries((await (await fetch("/json/streams")).json()).streams.map((s) => [s.name, s.stream_id])),
);

await check("sidebar and page header are drawn; Zulip's sidebar and header text are hidden", async () => {
  await page.locator("zr-notion-sidebar").waitFor({ state: "visible" });
  await page.locator("zr-notion-page").waitFor({ state: "visible" });
  const vis = await page.evaluate(() => [
    getComputedStyle(document.getElementById("left-sidebar")).visibility,
    getComputedStyle(document.getElementById("message_view_header")).visibility,
  ]);
  assert.deepEqual(vis, ["hidden", "hidden"]);
});

await check("one section per channel folder, with Zulip's channels as pages", async () => {
  const zulip = await page.evaluate(() =>
    [...document.querySelectorAll("#stream_filters .stream-list-section-container[data-section-id]")]
      .map((s) => ({
        name: s.querySelector(".left-sidebar-title")?.textContent.trim(),
        channels: [...s.querySelectorAll("li.narrow-filter .stream-name")].map((n) => n.textContent.trim()),
      }))
      .filter((s) => s.channels.length),
  );
  const shell = await side(`return [...root.querySelectorAll("section.group")].map((g) => ({
    name: g.querySelector(".section-label")?.textContent.trim(),
    channels: [...g.querySelectorAll(".row.page:not(.sub)")].map((r) => r.querySelector(".label").textContent.trim()),
  })).filter((g) => g.name !== "개인 메시지");`);
  assert.deepEqual(shell, zulip);
});

await check("clicking a channel opens it: title, description and breadcrumb follow", async () => {
  await clickRow("작전과");
  await waitTitle("작전과");
  const h = await pageHead();
  assert.deepEqual(h.crumbs, ["테스트 부대", "작전", "작전과"]);
  assert.equal(h.desc, "작전 계획과 일일 보고");
});

await check("the open channel shows its topics as sub-pages", async () => {
  await page.waitForFunction(() =>
    [...document.querySelector("zr-notion-sidebar").shadowRoot.querySelectorAll(".row.sub .label")].some((l) => l.textContent.trim() === "주간 훈련 계획"),
  );
});

await check("clicking a sub-page opens the topic; the title is the topic", async () => {
  await clickRow("주간 훈련 계획");
  await waitTitle("주간 훈련 계획");
  const h = await pageHead();
  assert.deepEqual(h.crumbs, ["테스트 부대", "작전", "작전과", "주간 훈련 계획"]);
  assert.match(h.desc, /^# 작전과/);
  assert.ok((await rows()).find((r) => r.label === "주간 훈련 계획").active);
});

await check("the caret collapses the open channel's sub-pages and opens them again", async () => {
  await clickCaret("작전과");
  await page.waitForTimeout(200);
  assert.ok(!(await rows()).some((r) => r.sub && r.label === "주간 훈련 계획"));
  await clickCaret("작전과");
  await page.waitForTimeout(200);
  assert.ok((await rows()).some((r) => r.sub && r.label === "주간 훈련 계획"));
});

await check("the caret on another channel loads its topics from Zulip's API", async () => {
  await clickCaret("행정반");
  await page.waitForFunction(() =>
    [...document.querySelector("zr-notion-sidebar").shadowRoot.querySelectorAll(".row.sub .label")].some((l) => l.textContent.trim() === "외출 신청"),
  );
  await clickRow("외출 신청");
  await waitTitle("외출 신청");
  // Zulip's own channel links are "#narrow/channel/<id>", with or without a name.
  assert.match(await page.evaluate(() => location.hash), new RegExp(`^#narrow/channel/${streams["행정반"]}[-/]`));
});

await check("a channel with many topics: 더보기 adds the older ones once each, 접기 goes back", async () => {
  // Zulip lists a channel's 6 most recent topics, more only if they have
  // unread messages; these are the account's own, so they are read.
  for (let i = 1; i <= 12; i++) await sendAs(EMAIL, "공지", `더보기 확인 ${i}`, "토픽 목록 확인용");
  await clickRow("공지");
  await waitTitle("공지");
  await page.waitForFunction(() => document.querySelector("zr-notion-sidebar").shadowRoot.querySelector("[data-more]"), null, { timeout: 15000 });
  assert.ok(!(await rows()).some((r) => r.label === "더보기 확인 1"), "the oldest topic is listed before 더보기");
  await side(`root.querySelector("[data-more]").click();`);
  await page.waitForFunction(() =>
    [...document.querySelector("zr-notion-sidebar").shadowRoot.querySelectorAll(".row.sub .label")].some((l) => l.textContent.trim() === "더보기 확인 1"),
  );
  const labels = (await rows()).filter((r) => r.sub).map((r) => r.label);
  assert.equal(labels.length, new Set(labels).size, `a topic is listed twice: ${labels.join(", ")}`);
  await side(`root.querySelector("[data-less]").click();`);
  await page.waitForTimeout(200);
  assert.ok(!(await rows()).some((r) => r.label === "더보기 확인 1"), "접기 left the older topics");
  assert.ok(await side(`return Boolean(root.querySelector("[data-more]"));`), "no 더보기 after 접기");
});

await check("a private message page opens the DM", async () => {
  await clickRow("Alex Kang");
  await page.waitForFunction(() => location.hash.startsWith("#narrow/dm/"));
  await page.waitForFunction(() => document.querySelector("zr-notion-page").shadowRoot.querySelector(".page-title")?.textContent.includes("Alex Kang"));
});

await check("views open with their own title (Inbox)", async () => {
  await clickRow("Inbox");
  await page.waitForFunction(() => location.hash === "#inbox");
  await waitTitle("Inbox");
});

await check("unread counts update live when a message arrives", async () => {
  const before = Number((await rows()).find((r) => r.label === "정보과")?.count || 0);
  await sendAs("lee@example.com", "정보과", "노션 실시간 테스트", "노션 셸 안 읽은 수 확인용");
  await page.waitForFunction(
    (b) => {
      const r = [...document.querySelector("zr-notion-sidebar").shadowRoot.querySelectorAll(".row")].find((x) => x.querySelector(".label")?.textContent.trim() === "정보과");
      return Number(r?.querySelector(".count")?.textContent || 0) === b + 1;
    },
    before,
    { timeout: 15000 },
  );
});

await check("the page header lines up with the middle column, the breadcrumb clears the search box", async () => {
  const geo = await page.evaluate(() => {
    const host = document.querySelector("zr-notion-page");
    const root = host.shadowRoot;
    const middle = document.querySelector(".app-main .column-middle").getBoundingClientRect();
    const head = root.querySelector(".page-head").getBoundingClientRect();
    const crumbs = root.querySelector(".crumbs").getBoundingClientRect();
    const search = document.querySelector("#searchbox_form").getBoundingClientRect();
    const firstFeed = document.querySelector("#message_feed_container, #inbox-main, .recipient_row")?.getBoundingClientRect();
    const offset = parseFloat(getComputedStyle(document.querySelector(".app-main .column-left .left-sidebar") || document.body).paddingTop);
    return { mid: [middle.left, middle.width], head: [head.left, head.width, head.bottom], crumbsRight: crumbs.right, searchLeft: search.left };
  });
  assert.ok(Math.abs(geo.head[0] - geo.mid[0]) <= 1 && Math.abs(geo.head[1] - geo.mid[1]) <= 1, JSON.stringify(geo));
  assert.ok(geo.crumbsRight <= geo.searchLeft, JSON.stringify(geo));
});

await check("the search row opens Zulip's search, and the page header steps out of its way", async () => {
  await clickRow("검색");
  await page.waitForFunction(() => document.activeElement?.id === "search_query" || document.activeElement?.closest?.("#searchbox"));
  await page.keyboard.type("훈련");
  await page.waitForSelector("#searchbox_form.expanded");
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("zr-notion-page")).visibility), "hidden");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
});

await check("the settings row opens Zulip's settings", async () => {
  await clickRow("설정");
  await page.waitForSelector("#settings_page", { state: "visible" });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
});

await check("the user list starts hidden through Zulip's class, and Zulip's button opens it", async () => {
  assert.ok(await page.evaluate(() => document.body.classList.contains("hide-right-sidebar")), "not hidden at start");
  await page.click("#userlist-toggle-button");
  await page.waitForFunction(() => !document.body.classList.contains("hide-right-sidebar"));
  assert.ok((await page.locator("#right-sidebar").boundingBox()).width > 100, "list not shown after the button");
  await page.click("#userlist-toggle-button");
  await page.waitForFunction(() => document.body.classList.contains("hide-right-sidebar"));
});

await check("Zulip's full-window screens (settings, channels, drafts, profile) are not covered", async () => {
  assert.deepEqual(await overlaysCovered(page), []);
});

await check("collapsing the left sidebar: sidebar steps aside, the page header follows the column", async () => {
  await page.evaluate(() => document.querySelector(".left-sidebar-toggle-button").click());
  await page.waitForFunction(() => document.body.classList.contains("hide-left-sidebar"));
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => ({
    side: getComputedStyle(document.querySelector("zr-notion-sidebar")).display,
    head: document.querySelector("zr-notion-page").shadowRoot.querySelector(".page-head").getBoundingClientRect().left,
    mid: document.querySelector(".app-main .column-middle").getBoundingClientRect().left,
  }));
  assert.equal(r.side, "none");
  assert.ok(Math.abs(r.head - r.mid) <= 1, JSON.stringify(r));
  // The breadcrumb must leave Zulip's toggle uncovered, or the sidebar
  // could not be reopened: use a real click.
  await page.click(".left-sidebar-toggle-button");
  await page.waitForFunction(() => !document.body.classList.contains("hide-left-sidebar"));
});

await check("narrow window: both step aside for Zulip's own sidebar and header", async () => {
  await page.setViewportSize({ width: 700, height: 900 });
  await page.waitForTimeout(500);
  const d = await page.evaluate(() => [
    getComputedStyle(document.querySelector("zr-notion-sidebar")).display,
    getComputedStyle(document.querySelector("zr-notion-page")).display,
    getComputedStyle(document.getElementById("message_view_header")).visibility,
  ]);
  assert.deepEqual(d, ["none", "none", "visible"]);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.waitForTimeout(500);
});

await check("switching to another layout removes the shell", async () => {
  await setSite(env, { ...SITE, layout: "zulip" });
  await page.waitForFunction(() => !document.querySelector("zr-notion-sidebar") && !document.querySelector("zr-notion-page"));
  const vis = await page.evaluate(() => [
    getComputedStyle(document.getElementById("left-sidebar")).visibility,
    getComputedStyle(document.getElementById("message_view_header")).visibility,
  ]);
  assert.deepEqual(vis, ["visible", "visible"]);
});

await check("leaving the layout gives the user list back, unless the user has chosen", async () => {
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.endsWith("__right-sidebar")) localStorage.removeItem(k);
    document.body.classList.remove("hide-right-sidebar");
  });
  await setSite(env, { ...SITE, layout: "notion" });
  await page.waitForFunction(() => document.body.classList.contains("hide-right-sidebar"));
  await setSite(env, { ...SITE, layout: "zulip" });
  await page.waitForFunction(() => !document.body.classList.contains("hide-right-sidebar"));
});

await check("no page errors", async () => {
  assert.deepEqual(env.errors.filter((e) => !/favicon|Failed to load resource/.test(e)), []);
});

await env.context.close();
console.log(results.join("\n"));
process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
