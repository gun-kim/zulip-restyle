// Fills the test server with channels, topics and messages that exercise
// most of Zulip's message rendering: code, tables, quotes, spoilers, math,
// mentions, polls, reactions, edits, DMs and group DMs.
//
// Usage: node test/seed.mjs [base-url]   (default https://zulip.localhost)
// Safe to run more than once; it skips the work if the marker topic exists.

const BASE = process.argv[2] || "https://zulip.localhost";
const PASSWORD = "testpass123";

// The local test server uses a self-signed certificate.
if (new URL(BASE).hostname.endsWith(".localhost")) process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

const USERS = {
  admin: "admin@example.com",
  kim: "kim@example.com",
  lee: "lee@example.com",
  park: "park@example.com",
  choi: "choi@example.com",
  jung: "jung@example.com",
  kang: "kang@example.com",
};

const keys = {};

async function call(who, method, path, params = {}) {
  const auth = Buffer.from(`${USERS[who]}:${keys[who]}`).toString("base64");
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    body.set(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  const url = new URL(`/api/v1/${path}`, BASE);
  if (method === "GET") url.search = body.toString();
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Basic ${auth}` },
    body: method === "GET" ? undefined : body,
  });
  const json = await res.json();
  if (json.result !== "success") throw new Error(`${method} ${path}: ${json.msg}`);
  return json;
}

async function login(who) {
  const res = await fetch(new URL("/api/v1/fetch_api_key", BASE), {
    method: "POST",
    body: new URLSearchParams({ username: USERS[who], password: PASSWORD }),
  });
  const json = await res.json();
  if (json.result !== "success") throw new Error(`login ${who}: ${json.msg}`);
  keys[who] = json.api_key;
  return json.user_id;
}

const ids = {};
for (const who of Object.keys(USERS)) ids[who] = await login(who);

// Match the test browser's time zone so Zulip doesn't show its banner.
for (const who of Object.keys(USERS)) await call(who, "PATCH", "settings", { timezone: "UTC" });

const send = (who, channel, topic, content) =>
  call(who, "POST", "messages", { type: "stream", to: channel, topic, content });
const dm = (who, to, content) =>
  call(who, "POST", "messages", { type: "direct", to: to.map((u) => ids[u]), content });

// Skip if already seeded.
const existing = await call("admin", "GET", "messages", {
  anchor: "newest",
  num_before: 1,
  num_after: 0,
  narrow: [{ operator: "topic", operand: "시드 완료" }],
});
if (existing.messages.length) {
  console.log("already seeded");
  process.exit(0);
}

// Channel folders (Zulip 11+). Optional: older servers just skip them.
const folders = {};
for (const name of ["작전", "지원"]) {
  try {
    const r = await call("admin", "POST", "channel_folders/create", { name, description: `${name} 관련 채널` });
    folders[name] = r.channel_folder_id;
  } catch (e) {
    console.warn("channel folder:", e.message);
  }
}

const everyone = Object.keys(USERS).map((u) => ids[u]);
const CHANNELS = [
  { name: "작전과", description: "작전 계획과 일일 보고", folder: "작전" },
  { name: "정보과", description: "정보 공유", folder: "작전" },
  { name: "행정반", description: "휴가, 외출, 행정 문의", folder: "지원" },
  { name: "개발팀", description: "내부 시스템 개발 (비공개)", private: true },
  { name: "공지", description: "공지 전용 채널" },
  { name: "잡담", description: "자유롭게 이야기하는 곳" },
];
for (const c of CHANNELS) {
  const params = {
    subscriptions: [{ name: c.name, description: c.description }],
    principals: everyone,
    invite_only: Boolean(c.private),
  };
  if (c.folder && folders[c.folder]) params.folder_id = folders[c.folder];
  try {
    await call("admin", "POST", "users/me/subscriptions", params);
  } catch (e) {
    if (!params.folder_id) throw e;
    delete params.folder_id; // server without folder support on subscribe
    await call("admin", "POST", "users/me/subscriptions", params);
  }
}

const LONG =
  "오늘 오전 회의에서 나온 내용을 정리합니다. 다음 주 훈련 일정은 화요일부터 목요일까지이고, " +
  "각 소대는 월요일 17시까지 인원 현황을 제출해 주세요. 차량 배차는 수송부와 따로 협의가 필요합니다. " +
  "This line mixes English to check wrapping of long Latin words like internationalization and Supercalifragilistic.";

await send("park", "작전과", "주간 훈련 계획", "**다음 주 훈련 계획** 공유드립니다.\n\n" + LONG);
await send("kim", "작전과", "주간 훈련 계획", "확인했습니다. 인원 현황은 엑셀로 올리면 될까요?");
await send("park", "작전과", "주간 훈련 계획", "@**상병 김민준** 네, 아래 양식으로 부탁해요.\n\n| 소대 | 인원 | 비고 |\n| --- | ---: | --- |\n| 1소대 | 32 | 휴가 2 |\n| 2소대 | 30 | |\n| 3소대 | 31 | 입실 1 |");
await send("lee", "작전과", "주간 훈련 계획", "> 차량 배차는 수송부와 따로 협의가 필요합니다.\n\n제가 수송부에 연락해 둘게요. :+1:");
await send("jung", "작전과", "일일 보고", "금일 특이사항 없음.");
await send("choi", "작전과", "일일 보고", "@**all** 내일 06시 집합입니다.");

await send("kang", "개발팀", "배포 스크립트", "Deploy script draft:\n\n```bash\n#!/bin/bash\nset -euo pipefail\nfor host in web1 web2; do\n  ssh \"$host\" 'sudo systemctl restart zulip'\ndone\n```\n\nInline `code` and a very long line: `" + "x".repeat(160) + "`");
await send("kim", "개발팀", "배포 스크립트", "```python\ndef rank_of(name: str) -> str:\n    first = name.split()[0]\n    return RANKS.get(first, \"\")\n```");
await send("kang", "개발팀", "수식 테스트", "Inline math $$e^{i\\pi} + 1 = 0$$ and block:\n\n```math\n\\int_0^1 x^2\\,dx = \\frac{1}{3}\n```");
await send("lee", "개발팀", "스포일러", "```spoiler 정답 보기\n정답은 **42**입니다.\n```");

await send("admin", "공지", "휴가 규정 변경", "### 휴가 규정 변경 안내\n\n1. 신청은 3일 전까지\n2. 승인은 중대장\n   - 예외: 경조사\n3. 문의는 #**행정반**");
await send("park", "행정반", "외출 신청", "/poll 이번 주 외출 희망일\n토요일\n일요일\n둘 다");
await send("choi", "행정반", "외출 신청", "저는 토요일 희망합니다. https://zulip.com 링크도 하나.");
await send("jung", "정보과", "자료 공유", "참고 자료 공유합니다.\n\n- [x] 1차 검토\n- [ ] 2차 검토\n\n~~취소된 내용~~ 그리고 *기울임*.");
await send("kim", "잡담", "점심 메뉴", "오늘 점심 뭐예요? :thinking:");
await send("lee", "잡담", "점심 메뉴", "제육볶음이요 :tada: :tada:");
await send("kang", "잡담", "점심 메뉴", "Nice! @*everyone* lunch at 12.");

// Many short messages so the feed scrolls.
for (let i = 1; i <= 25; i++) {
  const who = ["kim", "lee", "choi", "jung"][i % 4];
  await send(who, "잡담", "긴 토픽", `스크롤 테스트 메시지 ${i}번입니다.`);
}

// A resolved topic.
const r = await send("jung", "작전과", "장비 점검", "점검 완료했습니다.");
await call("jung", "PATCH", `messages/${r.id}`, { topic: "✔ 장비 점검", propagate_mode: "change_all" });

// An edited message.
const e = await send("kim", "정보과", "자료 공유", "수정 전 내용");
await call("kim", "PATCH", `messages/${e.id}`, { content: "수정된 내용입니다." });

// Reactions on the table message.
const table = await call("admin", "GET", "messages", {
  anchor: "newest",
  num_before: 10,
  num_after: 0,
  narrow: [{ operator: "channel", operand: "작전과" }, { operator: "topic", operand: "주간 훈련 계획" }],
});
const target = table.messages.at(-1).id;
for (const who of ["kim", "lee", "choi"]) {
  await call(who, "POST", `messages/${target}/reactions`, { emoji_name: "thumbs_up" });
}
await call("park", "POST", `messages/${target}/reactions`, { emoji_name: "heart" });

// Direct messages to the admin (who is the user the tests log in as).
await dm("kim", ["admin"], "관리자님, 계정 권한 요청드립니다.");
await dm("admin", ["kim"], "확인했어요. 오늘 중으로 처리할게요.");
await dm("lee", ["admin", "park"], "그룹 DM 테스트입니다. @**관리자** 확인 부탁드립니다.");
await dm("kang", ["admin"], "Hey, quick question about the deploy.");

// Statuses shown in the buddy list.
await call("kim", "POST", "users/me/status", { status_text: "훈련 중", emoji_name: "runner" });
await call("park", "POST", "users/me/status", { status_text: "회의", emoji_name: "calendar" });

// Starred message and muted topic for the admin.
await call("admin", "POST", "messages/flags", { messages: [target], op: "add", flag: "starred" });
await call("admin", "POST", "user_topics", {
  stream_id: (await call("admin", "GET", "get_stream_id", { stream: "개발팀" })).stream_id,
  topic: "스포일러",
  visibility_policy: 1,
});

await send("admin", "잡담", "시드 완료", "테스트 데이터 준비 완료.");
console.log("seeded");
