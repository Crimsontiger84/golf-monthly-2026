# 데이터 형식 — 페어웨이 2026 (골프 월간 웹진)

모든 텍스트는 `{"ko": "...", "en": "..."}` 형태(이하 `I18n`). 날짜는 `YYYY-MM-DD`.

## data/index.json — 발행 목록
```json
{"year": 2026, "months": [{"month": 4, "status": "published"}]}
```
`status`: `published` | `in_progress` | `planned`

## data/2026/MM.json — 월간지 한 호
```json
{
  "year": 2026, "month": 4, "status": "published",
  "summary": {"ko": "이달 핵심 한 줄", "en": "..."},
  "cover": {"event_id": "pga-2026-masters", "story": {"ko": "표지 스토리 2~3문장", "en": "..."}},
  "events": [{
    "id": "pga-2026-masters",                       // <tour 소문자>-2026-<슬러그>, 전체에서 유일
    "tour": "PGA",                                   // PGA | LPGA | KPGA | KLPGA
    "name": {"ko": "마스터스 토너먼트", "en": "Masters Tournament"},
    "start": "2026-04-09", "end": "2026-04-12",     // end(최종 라운드)가 이 달에 속하는 대회만
    "venue": {"ko": "오거스타 내셔널 GC", "en": "Augusta National GC"},
    "location": {"ko": "미국 조지아주 오거스타", "en": "Augusta, GA, USA"},
    "major": true,
    "winner_id": "player-slug",                      // players.json의 id
    "co_winner_ids": ["player-slug-2"],              // (선택) 팀 대회 공동 우승자. 화면에 "A & B"로 표시
    "score": "-11 (277)",                            // 언더파 (총타수), 연장 시 "(연장)" / "(playoff)" 표기는 notes에
    "purse": {"amount": 21000000, "currency": "USD"},// 총상금. 모르면 null
    "winner_prize": {"amount": 4200000, "currency": "USD"}, // 우승 상금. 모르면 null
    "sources": ["https://공식 결과 페이지", "https://보조 출처"],   // 1개 이상, 첫째는 투어 공식/주최측 우선
    "verified": true,                                // 공식 출처와 우승자·스코어 일치 확인 시에만 true
    "notes": {"ko": "", "en": ""}
  }],
  "issues": [{
    "id": "2026-04-issue-1",
    "category": "equipment",   // equipment | media | sponsorship | screen_tech | course_travel | policy
    "tours": ["PGA"],          // 관련 투어(없으면 [])
    "title": {"ko": "", "en": ""},
    "summary": {"ko": "2~3문장, 직접 작성한 요약", "en": "..."},
    "date": "2026-04-15",
    "sources": ["https://..."]
  }]
}
```

## data/2026/MM.articles.json — 그 달 호의 기사 (매거진 본문)
```json
{"year": 2026, "month": 4, "articles": [{
  "id": "2026-04-cover",                     // 고유, URL: #/2026-04/article/<id>
  "section": "cover",                        // editor | cover | tour | industry | player | numbers
  "order": 1,                                // 목차 순서
  "tour": "PGA",                             // (선택) tour 리포트·관련 투어. 리그 필터에 사용
  "title": {"ko": "", "en": ""},
  "dek":   {"ko": "부제 1~2문장", "en": ""},
  "byline": {"ko": "페어웨이 편집부 · AI 작성", "en": "Fairway Editors · AI-written"},
  "date": "2026-04-30",
  "read_min": 6,                             // 읽는 시간(분, ko 기준 약 500자/분)
  "hero": {"src": "assets/img/2026-04/cover.png", "alt": {"ko": "", "en": ""},
           "credit": {"ko": "AI 생성 일러스트", "en": "AI-generated illustration"}},
  "body": {"ko": "마크다운 본문 (## 소제목, 문단, - 목록)", "en": "Markdown body"},
  "pull_quote": {"ko": "", "en": "", "by": {"ko": "", "en": ""}},   // (선택) 선수 발언은 출처 있는 한 문장 이내
  "event_ids": ["pga-2026-masters"],         // 결과 박스로 붙일 대회 (MM.json의 events id)
  "player_ids": ["rory-mcilroy"],            // 본문 관련 선수 (선수 페이지에 기사 노출)
  "charts": [{"type": "bar|line", "title": {"ko": "", "en": ""}, "unit": {"ko": "", "en": ""},
              "labels": ["R1", "R2"], "series": [{"name": {"ko": "", "en": ""}, "values": [1, 2]}]}],
  "stats": [{"value": "13", "label": {"ko": "", "en": ""}}],         // numbers 섹션용 (선택)
  "sources": [{"outlet": "AP", "title": "기사 제목", "date": "2026-04-13", "url": "https://...",
               "image": "https://언론사 서버의 og:image"}]   // 2개 이상. image(선택)는 tools/fetch_og.py가 채움:
               // 링크 미리보기 전용 — 우리 저장소에 이미지 파일을 저장·복제하지 않고 언론사 서버에서 직접 불러온다
}]}
```
이미지는 `assets/img/2026-MM/<id>.png` (16:9, 글자 없음, 실존 인물 얼굴 사실 묘사 금지). 언론사 기사 화면·보도사진·선수 사진 사용 금지.

## data/players.json — 선수 사전
```json
[{"id": "player-slug", "name": {"ko": "", "en": ""}, "country": "KOR", "tours": ["KLPGA"], "aliases": ["별칭", "다른 표기"]}]
```
`country`: ISO 3166-1 alpha-3. 선수 사진은 사용하지 않는다.

## 규칙
- `verified: false`인 대회는 사이트에 노출하지 않는다.
- 기사 문장을 그대로 옮기지 않는다. 요약은 직접 작성하고 출처 링크만 단다.
- 검증: `python tools/validate.py` (형식·참조·날짜·출처 검사)

## 원문 실제 사진 (링크 미리보기 방식, 저장 금지)
- 기사: `hero_photo: {"src": "언론사 og:image", "outlet": "매체명", "url": "원문"}` (선택) — 있으면 기사 대표 사진으로 우선 사용, 없거나 로딩 실패 시 `hero`(AI 일러스트).
- 대회: `photo: {"src", "outlet", "url"}` (선택) — 결과 박스·대회 카드 사진.
- 모든 실제 사진에는 "사진: 매체명" 크레딧과 원문 링크를 붙인다. 언론사 차단 우회·재호스팅 금지.

## 오늘의 핵심 — `data/lead/` (2026-12-29)
첫 화면(아카이브) 맨 위 글. `index.json` `{latest, months[]}` + `<YYYY-MM>.json` `{items[]}`(최신순).
항목: `id "lead-<date>"`, `date`, `published_at`, `mode "synthesis"|"single"`, `title·dek·body{ko,en}`, `points[3]{text{ko,en}, ref}`, `refs[]`(우리 기사 id), `image{kind "youtube"+video_id | "local"+src, credit{ko,en}}`.
작성 `tools/lead/daily.py`(TGL 07:00 작업이 호출, 새 기사 없으면 직전 글 유지), 규칙 `tools/lead/prompt.md`, 검증 `tools/lead/validate.py`(본문 숫자를 엮은 기사와 대조). 월호 기사는 커밋된 판만 후보.
