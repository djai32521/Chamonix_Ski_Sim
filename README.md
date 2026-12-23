# ⛷️ 샤모니 스키 시뮬레이터 (Chamonix Ski Sim)

> **Google AI Studio · Gemini API + Three.js**로 만든 무료 1인칭 3D 프리라이드 스키 게임
> 절차적으로 만든 알프스 설원을 1인칭으로 내려오세요. 깃발 게이트, 자연 킥커 점프, 공중 360 스핀, 숲길까지 — 코스는 Gemini가 설계하고, 런이 끝나면 AI 코치가 평가해 줍니다.

**🔗 바로 플레이:** https://djai32521.github.io/Chamonix_Ski_Sim/
**🧪 데모 모드(API 키 없이 모든 기능):** https://djai32521.github.io/Chamonix_Ski_Sim/?demo

![샤모니 스키 시뮬레이터 게임 화면](docs/ride_ko.png)

## 주요 기능

| 기능 | 설명 |
|---|---|
| 🏔️ 절차적 지형 | 시드 기반 값 노이즈(fBm) + 굽이치는 폴라인 + 모굴 + 자연 킥커. 같은 시드면 같은 산 |
| 🎿 1인칭 스키 물리 | 경사 중력·마찰·공기저항, 카빙 턴, 턱(가속)·브레이크, 킥커에서 실제로 날아오름 |
| 🚩 게이트 & 트릭 | 빨강/파랑 게이트 통과 +150, 체공 시간 점수, 공중 360·540 스핀, 착지 실패·나무 충돌 |
| ✨ Gemini 코스 디자인 | "아침 파우더, 나무 사이로 빠르게"처럼 적으면 Gemini가 경사·나무·모굴·킥커·안개·시간대·설질·길이·시드를 JSON으로 설계 → 즉시 새 산 생성 |
| 🧑‍🏫 AI 코치 | 기록(시간·최고 속도·체공·게이트·넘어짐·트릭)을 보고 등급(S~D)·칭찬·다음 런 팁 3개·라인 코멘트 |
| 🌅 분위기 | 아침/한낮/석양 하늘, 안개, 먼 산군 실루엣, 눈가루, 속도에 따라 넓어지는 시야·바람 소리 |
| 🗺️ HUD | 속도계, 시간·점수·게이트·고도, 진행 바, 내 라인이 그려지는 미니맵 |
| 📱 모바일 / 🌐 한·영 | 터치 패드(◀ ▶ ⏫ ⤒ ⏬), `?lang=en` |

기본 코스 3개: **발레 블랑슈 파우더 보울**(넓은 보울) · **레 보 숲속 트리런**(나무 밀집) · **석양 킥커 라인**(점프 연속). 키가 없어도 바로 탈 수 있습니다.

## 조작

| 동작 | 키보드 | 모바일 |
|---|---|---|
| 방향 전환(카빙) | ← → / A D | ◀ ▶ |
| 턱(가속) | ↑ / W | ⏫ |
| 브레이크 | ↓ / S | ⏬ |
| 점프 | Space | ⤒ |
| 공중 스핀 | 공중에서 ← → | 공중에서 ◀ ▶ |

## 사용 방법

1. 코스를 고르고 **⛷️ 출발**.
2. AI 기능을 쓰려면 [Google AI Studio](https://aistudio.google.com/apikey)에서 **Get API key → Create API key**로 무료 키를 발급합니다.
3. 오른쪽 위 **API 키** 버튼에 붙여넣고 모델을 고른 뒤 저장합니다. 기본 `gemini-4-neon`(빠름) · `gemini-4-carbon`(최고 성능) · `gemini-helium`(가벼움) · 직접 입력.

## 핵심 코드 — Gemini가 산을 설계한다

```js
const RUN_SCHEMA = { type: "OBJECT", properties: {
  name: { type: "STRING" }, description: { type: "STRING" }, seed: { type: "INTEGER" },
  steepness: U, trees: U, moguls: U, kickers: U, fog: U,            // 0~1
  time: { type: "STRING", enum: ["morning", "noon", "sunset"] },
  snow: { type: "STRING", enum: ["powder", "groomed", "crud"] },
  length: { type: "INTEGER", minimum: 1200, maximum: 2600 } } };
// 받은 파라미터 → 고도 프로파일 + fBm 노이즈 + 모굴 + 킥커 + 나무 배치 → Three.js 지형 메시
```

## 로컬 실행

```bash
git clone https://github.com/djai32521/Chamonix_Ski_Sim.git
cd Chamonix_Ski_Sim
npx serve .
```

## 파일 구조

```
index.html   화면 구조 + SEO 메타태그 + JSON-LD + three.js importmap
app.js       절차적 지형·나무·게이트·킥커, 스키 물리, 1인칭 카메라, HUD·미니맵, Gemini(코스 설계·코치) 호출, 바람·효과음
i18n.js      한국어/영어 문구 + 기본 코스 3개 + 데모용 사전 생성 결과
styles.css   스타일 (반응형)
```

## 시리즈: Google AI Studio 게임 31선

4번째 게임입니다. 전체 목록은 블로그와 [GitHub 프로필](https://github.com/djai32521)에서 확인하세요.

## 라이선스

MIT

---

### English

**Chamonix Ski Sim** — a free first-person 3D freeride ski game built with Google AI Studio (Gemini API) and Three.js. Ski down procedurally generated Alpine snowfields (seeded fBm noise, a winding fall line, moguls and natural kickers): pass flag gates, launch off kickers, spin 360s in the air and dodge trees on the way to the finish. Describe a run and Gemini designs its parameters (steepness, trees, moguls, kickers, fog, time of day, snow, length, seed) as structured JSON, which instantly becomes a new mountain; after the run an AI coach grades it and gives three tips. Three preset runs work without a key (`?demo` shows everything). Korean by default, English via the toggle. Default model: `gemini-4-neon`.
