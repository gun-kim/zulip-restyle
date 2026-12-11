# Restyle for Zulip

자체 호스팅한 Zulip에 테마를 입히는 크롬 확장입니다. 팝업에서 도메인을 등록하면 그 도메인에만 적용되고, 서버는 건드리지 않습니다.

**Zulip Server 12.5 기준**으로 만들었고, 실제 12.5 서버를 띄워 화면마다 자동으로 검사합니다.

![라이트 모드 테마](docs/themes-light.png)
![다크 모드 테마](docs/themes-dark.png)

## 설치 (개발자 모드)

1. 이 저장소를 내려받습니다.
2. 크롬에서 `chrome://extensions`를 열고 오른쪽 위 **개발자 모드**를 켭니다.
3. **압축해제된 확장 프로그램을 로드합니다**를 누르고 이 폴더를 선택합니다.

크롬 123 이상이 필요합니다. Edge, Whale 같은 크로미움 기반 브라우저도 됩니다.

## 사용법

1. Zulip 탭에서 확장 아이콘을 누르고 **이 사이트에 적용**을 누릅니다. 주소를 직접 입력해도 됩니다(`zulip.example.com`, URL 전체, `*.example.com` 모두 가능).
2. 크롬이 사이트 접근 권한을 물으면 허용합니다.
3. 테마와 옵션을 고르면 열린 탭에 바로 반영됩니다.

설정은 `chrome.storage.sync`에 저장되어 같은 계정의 다른 PC 크롬에도 따라갑니다.

## 테마

| 테마 | 설명 |
| --- | --- |
| 차분한 뉴트럴 | 푸른빛이 도는 회색과 남색 포인트. 순정과 가장 가까움 |
| 종이 | 미색 바탕, 따뜻한 회색, 차분한 파랑 포인트 |
| 숲 | 초록빛 회색과 녹색 포인트 |
| 한밤 | 다크 모드에서 깊은 남색 바탕과 하늘색 포인트 |

모든 테마는 **Zulip의 라이트/다크 설정을 그대로 따릅니다.** 다크 모드는 Zulip 개인 설정 → 환경 설정 → 테마에서 고릅니다.

## 레이아웃

색 테마와 따로 고릅니다. 예를 들어 "한밤 색 + 디스코드 레이아웃"처럼 조합할 수 있습니다.

| 레이아웃 | 바뀌는 것 |
| --- | --- |
| Zulip 기본 | 없음 |
| 노션 | **확장이 직접 그리는 페이지 트리와 페이지 머리말**: 왼쪽은 워크스페이스 이름, 검색과 보기 목록, 폴더별 섹션 아래 채널 페이지(채널 색 아이콘)와 토픽 하위 페이지(▸로 펼침, 열지 않은 채널은 Zulip API로 토픽을 가져옴), 개인 메시지, 설정. 위쪽은 경로(워크스페이스 / 폴더 / 채널 / 토픽)와 큰 아이콘·제목·설명. 본문은 테두리 없는 흰 페이지에 토픽 소제목, 이름 옆 시간, 댓글 상자 같은 입력창. 화면 전체 폭 |
| 디스코드 | **확장이 직접 그리는 탐색 화면과 멤버 목록**: 맨 왼쪽 폴더 레일(폴더를 누르면 그 폴더 채널만 표시, 맨 위는 DM 홈), 서버 이름이 붙은 채널 목록(열린 채널 아래 토픽을 스레드처럼 표시), 아래쪽 내 프로필과 설정 버튼. 오른쪽 멤버 목록은 "온라인 — 3 / 자리 비움 / 오프라인"으로 묶고, 누르면 Zulip 사용자 카드. 메시지는 테두리 없이 이어지고 시간은 이름 옆. 입력창은 ⊕가 붙은 둥근 막대와 새 대화·새 DM 아이콘 버튼. 검색창과 상단 아이콘도 디스코드식. 원형 아바타, 멘션 왼쪽 금색 띠, 화면 전체 폭 |

노션과 디스코드 레이아웃의 탐색 화면은 Zulip 사이드바를 대신합니다. Zulip 사이드바는 지우지 않고 숨겨 두며, 탐색 화면은 그 사이드바를 읽어서 채널, 토픽, DM, 안 읽은 수를 실시간으로 보여 줍니다. 누르면 Zulip 자체 주소로 이동하므로 뒤로 가기와 단축키가 그대로 동작합니다. 채널 행의 `⋯`는 Zulip의 채널 메뉴를 엽니다. 창이 좁거나(768px 미만) Zulip에서 왼쪽 사이드바를 접으면 Zulip 원래 사이드바로 돌아갑니다. 멤버 목록도 같은 방식이라, 숨긴 Zulip 사용자 목록을 읽고 검색은 Zulip 자체 사용자 검색에 넘깁니다. 1200px 미만이거나 Zulip에서 오른쪽 사이드바를 접으면 Zulip 원래 동작으로 돌아갑니다. 아바타는 Zulip 서버의 `/avatar/<사용자ID>`에서 가져오므로 외부망이 없어도 됩니다.

## 옵션

| 옵션 | 값 | 설명 |
| --- | --- | --- |
| 아이콘 | Zulip 기본 / 얇은 선 / 보통 선(기본값) / 굵은 선 | Zulip 아이콘 91종을 [Phosphor Icons](https://phosphoricons.com)(MIT)로 바꿉니다. 크기와 위치는 Zulip 그대로입니다 |
| 글꼴 | Zulip 기본 / 한글만 Pretendard(기본값) / 전체 Pretendard | "한글만"은 한글 글자에만 Pretendard를 써서 영문 레이아웃이 그대로입니다. 글꼴은 확장에 들어 있어서 외부망이 막혀도 됩니다 |
| 아바타 | Zulip 기본 / 원형 | 모서리만 바뀌고 크기와 위치는 그대로입니다 |
| 본문 폭 | Zulip 기본 / 좁게 | 넓은 화면에서 메시지 영역을 좁히고 가운데로 모읍니다 |

상단 로고는 Zulip 조직 설정(조직 → 조직 프로필 → 로고)에서 바꿉니다. 글자 크기와 줄 간격은 Zulip 자체 설정(개인 설정 → 환경 설정)을 씁니다. 같은 기능을 확장이 따로 하면 Zulip 설정과 충돌하므로 넣지 않았습니다.

## UI를 깨뜨리지 않기 위한 설계

이전 버전은 확장을 켜면 UI가 깨지는 곳이 많았습니다. 원인은 세 가지였고, 각각 이렇게 막았습니다.

1. **Zulip DOM에 요소를 끼워 넣지 않습니다.** 콘텐츠 스크립트는 `<html>`에 `data-zr-*` 속성만 붙이고, 모든 스타일은 그 속성 아래에 있습니다. 속성을 지우면 즉시 순정으로 돌아갑니다. 폴더 색이나 DM 아바타처럼 페이지 데이터가 필요한 규칙은 `src/dynamic.js`가 사이드바를 읽기만 해서 `<head>`의 확장 전용 `<style>` 하나에 씁니다.
2. **색은 Zulip 변수에서 생성합니다.** Zulip 12.5에는 색 변수가 약 600개 있습니다. 이걸 손으로 고르지 않고, 실행 중인 서버에서 전부 뽑아 OKLCH로 변환합니다. 그다음 역할별로 바꿉니다.
   - 회색 계열: 테마 색조를 입힙니다.
   - Zulip 브랜드색(보라/남색): 테마 강조색으로 바꿉니다.
   - 의미색(위험, 경고, 성공, 멘션, DM): 그대로 둡니다.

   **밝기는 바꾸지 않으므로** 글자 대비가 Zulip이 맞춰 둔 그대로입니다. 팝오버, 모달, 설정 화면까지 빠짐없이 같은 톤이 됩니다. `color-scheme`을 강제하지 않고, 다크 전용 변수는 Zulip과 같은 선택자로만 덮어씁니다.
3. **레이아웃은 Zulip의 계산을 이용합니다.** 본문 폭은 Zulip이 모든 열의 폭을 계산하는 변수(`--message-area-max-width`) 하나만 바꿉니다. 여백을 직접 덮어쓰지 않습니다.

## 구조

```
manifest.json
src/background.js      등록한 도메인에 콘텐츠 스크립트를 동적으로 등록
src/content.js         <html>에 data-zr-* 속성만 설정 (첫 화면 깜빡임 방지 캐시 포함)
src/sites.js           도메인 매칭, 기본 설정
src/dynamic.js         페이지 데이터로 만드는 CSS (폴더 색, DM 아바타). 읽기 전용
src/shell-common.js    탐색 화면 공통 코드 (Zulip 사이드바·사용자 목록 읽기, 요소 만들기)
src/shell-discord.js   디스코드 레이아웃의 탐색 화면과 멤버 목록 (shadow DOM)
src/shell-notion.js    노션 레이아웃의 페이지 트리와 페이지 머리말 (shadow DOM)
popup/                 도메인 추가, 테마와 옵션 선택
themes/themes.json     테마 정의 (회색 색조, 강조색, 필요하면 변수별 고정값)
styles/themes.css      생성 파일. 직접 고치지 말 것
styles/polish.css      글꼴, 아바타
styles/icons.css       생성 파일. 아이콘 교체
styles/layout.css      본문 폭
styles/layout-*.css    노션, 디스코드 레이아웃
styles/shell-*.css     탐색 화면 스타일과 아이콘 (shell-icons.css는 생성 파일)
zulip/12.5/colors.json Zulip 12.5 색 변수 스냅샷
tools/                 변수 추출, 테마/아이콘 생성, 버전 비교
third_party/           Phosphor Icons 라이선스
test/                  테스트용 Zulip 서버, 시드, Playwright 검사
```

## 테마 고치기

`themes/themes.json`에서 테마를 고치거나 추가한 뒤 생성합니다.

```bash
node tools/build-themes.mjs
```

```json
"forest": {
  "name": "숲",
  "description": "팝업에 보이는 설명",
  "neutral": { "hue": 165, "chroma": { "light": 0.026, "dark": 0.022 }, "floor": 0.2 },
  "accent": { "hue": 160, "chroma": 0.75 },
  "overrides": { "--color-background": { "light": "#f3f7f4", "dark": "#18201c" } }
}
```

- `neutral.hue`, `neutral.chroma`: 회색에 입힐 OKLCH 색조와 채도(라이트/다크 따로)
- `neutral.floor`: 흰색 표면에도 남길 색의 비율(0~1). 종이 테마의 미색 본문이 이것입니다
- `accent.hue`, `accent.chroma`: 브랜드색을 옮길 색조와 채도 배율
- `overrides`: 특정 변수를 직접 고정할 때. 없는 변수 이름이면 생성이 실패합니다

## 아이콘 고치기

`tools/icon-map.json`에서 Zulip 아이콘 이름과 Phosphor 아이콘 이름을 짝지은 뒤 생성합니다. 굵기를 고정하려면 `["star", "fill"]`처럼 씁니다.

```bash
npm pack @phosphor-icons/core && tar -xzf phosphor-icons-core-*.tgz
```

```bash
node tools/build-icons.mjs package
```

## 테스트

테스트는 실제 Zulip 12.5 서버를 띄워서 확장을 켜고 끄며 비교합니다. Docker와 PostgreSQL, Redis, memcached, RabbitMQ가 있는 리눅스(우분투 24.04에서 확인)가 필요합니다. 비밀번호가 고정된 테스트 전용 서버라 운영 환경에서 쓰면 안 됩니다.

```bash
sudo test/zulip/start.sh
```

```bash
node test/seed.mjs
```

전체 테스트는 한 번에 돌립니다. 전체는 한 시간쯤 걸리고, `--quick`은 몇 분입니다.

```bash
test/all.sh
```

```bash
test/all.sh --quick
```

| 테스트 | 확인하는 것 |
| --- | --- |
| `unit-sites.mjs` | 도메인 입력 정리(URL, 포트, `*.example.com`), 여러 사이트 중 고르기, 기본값 |
| `smoke.mjs` | 확장 로드, 열린 탭에 주입, 켜고 끄기, 새로고침 후 유지, 글꼴 로드, 생성된 색 값의 유효성, 디스코드 아바타 규칙 생성, Zulip DOM에 아무것도 추가하지 않는지, 페이지 오류 |
| `options.mjs` | **옵션마다 실제로 효과가 나는지**(테마별 색, 큰 제목, 섹션 제목, 폴더 색, DM 아바타, 아이콘 굵기, 글꼴, 아바타 모양, 본문 폭, 끄면 순정으로 복귀), 팝업 조작(선택 저장, 켜기/끄기, 다시 열기, 삭제, 주소로 추가, 잘못된 주소) |
| `shell.mjs` | 디스코드 탐색 화면과 멤버 목록: 레일과 폴더 거르기, 채널·토픽·DM 이동, 이동하면 레일 선택 따라가기, 새 메시지가 오면 안 읽은 수 갱신, 채널 메뉴, 설정 버튼, 멤버 묶음과 구성, 멤버 검색, 멤버를 누르면 사용자 카드, 입력창의 새 대화·새 DM 버튼, 좁은 화면과 사이드바 접힘에서 물러나기, 다른 레이아웃으로 바꾸면 사라지기 |
| `shell-notion.mjs` | 노션 탐색 화면: 섹션과 페이지가 Zulip과 같은지, 채널·토픽 이동과 제목·경로 변화, 하위 페이지 펼치고 접기, 열지 않은 채널의 토픽을 API로 불러와 이동, DM과 보기, 안 읽은 수 실시간 갱신, 머리말이 가운데 열과 맞고 경로가 검색창을 가리지 않는지, 검색과 설정, 사이드바를 접어도 다시 펼 수 있는지, 좁은 화면, 레이아웃 전환 |
| `visual.mjs` | **아무것도 깨지지 않는지.** 화면 21개를 순정과 비교. 디스코드 탐색 화면은 글자 대비를 절대 기준(이름 4.5, 흐린 글자 3.0)으로 검사하고, 오른쪽 끝이 가운데 열 시작과 맞는지 확인 |

`visual.mjs`의 화면은 받은편지함, 최근 대화, 채널, 코드/표/투표, DM, 멘션, 입력창, 메시지 메뉴, 사용자 카드, 이모지 선택기, 검색, 단축키 창, 설정 화면들, 사이드바를 접은 상태, 좁은 화면에서 사이드바를 연 상태입니다.

- **위치**: 색만 바꾸는 옵션(색 테마, 아이콘, 아바타)이면 모든 요소의 위치와 크기가 순정과 같아야 합니다.
- **대비**: 글자 대비가 순정보다 10% 넘게 나빠지면 실패합니다.
- **뼈대와 정렬**: 사이드바, 가운데 열, 내비바, 메시지 목록, 입력창이 서로 맞물려야 합니다.
- **잘림**: 순정에서 안 잘리던 글자가 잘리면 실패합니다.

자주 쓰는 인자는 이렇습니다. 스크린샷은 `test/out/visual/`에 저장됩니다.

- `--modes light,dark,zulip-dark,zulip-light`: `light`/`dark`는 Zulip "자동"에서 OS 설정을 바꾼 경우이고, `zulip-dark`/`zulip-light`는 Zulip 설정에서 직접 고르고 OS는 반대로 둔 경우입니다.
- `--layout discord --icons bold --font hangul --avatars round --width narrow --widths 1900,1400`
- `--zulip-lang ko --zulip-font-size 14 --zulip-line-height 120`: 테스트 계정의 Zulip 설정을 바꿔서 돌리고 끝나면 되돌립니다.

## Zulip을 업그레이드할 때

```bash
sudo test/zulip/start.sh 12.6-0
```

```bash
node tools/extract-zulip-vars.mjs
```

```bash
node tools/diff-zulip-vars.mjs 12.5 12.6
```

```bash
node tools/build-themes.mjs 12.6
```

그다음 위 테스트를 돌립니다. 새로 생긴 색 변수는 생성기가 자동으로 테마에 포함합니다.

## 라이선스

글꼴은 SIL Open Font License 1.1을 따릅니다: `fonts/OFL-Pretendard.txt`, `fonts/OFL-JetBrainsMono.txt`. 아이콘은 Phosphor Icons의 MIT 라이선스를 따릅니다: `third_party/phosphor-LICENSE.txt`.
