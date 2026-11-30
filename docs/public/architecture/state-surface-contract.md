# State Surface Contract

> **설계 정본.** 단계 스테이트에 맞는 실행 규칙과 표면 노출을 하나의 공통 계약으로 수렴시키는 설계다. 이 문서는 "무엇을 노출할지"를 정하고, 구현은 그 계약을 각 에이전트 표면에 렌더할 뿐이다.

> **제목 규격.** 절 제목은 번호가 아니라 그 절이 주장하는 **명제**로 쓴다. 번호는 앞에 절이 하나만 삽입돼도 뒤가 전부 밀려 그것을 가리키던 인용이 다른 자리를 가리키게 된다. 다른 절을 가리킬 때는 제목이 아니라 같은 줄에 붙은 앵커 id 로 링크한다.

---

## 문제 <a id="surface-problem"></a>

현재 `rules` 계열 표면은 조합형이지만, 조합 계약이 `cli-init-instructions.ts`, `cli-ticket-commands.ts`, `cli-skill-commands.ts`에 분산되어 있다. 그 결과:

- 같은 개념이 서로 다른 표면에서 다른 방식으로 노출된다.
- 플랫폼별로 summary, hooks, actions, pointer가 분리돼 일관된 계약으로 읽히지 않는다.
- 노출해야 할 항목이 폴백으로 숨겨질 수 있다.
- 단계 스테이트별 실행 규칙이 각기 다른 렌더 경로에 흩어진다.
- 총량 통제가 생성 후 truncate 중심으로 흐를 위험이 있다.

이 문서는 이 분산을 없애고, **하나의 인터페이스와 하나의 계약**으로 재조합하는 목표를 정의한다.

---

## 목표 <a id="surface-goal"></a>

- 공통 텍스트와 에이전트 전용 텍스트를 동일한 계약으로 합성한다.
- 단계 스테이트(entry, rules, phase1~phase4)에 따라 필요한 실행 규칙만 노출한다.
- 플랫폼 차이는 렌더 포맷만 다르게 하고, 조합 계약은 동일하게 유지한다.
- 공통 텍스트는 그 자체로 하나의 블록이며, 다른 블록의 자리를 메우는 데 쓰이지 않는다.
- 노출되어야 할 항목은 원문 그대로 싣는다.
- 표면 총량은 100줄 이하로 사전 배치로 제어한다.
- 누락은 조용히 넘어가지 않고 명시적 실패로 드러낸다.

---

## 대상 분류 <a id="surface-target-classes"></a>

이 설계의 대상은 다음 네 성격으로 분류된다.

1. `core contract`
2. `agent contract`
3. `stage contract`
4. `platform surface`

여기서 `core contract`는 전방 입력이며, `agent contract`와 `stage contract`는 그 위에 얹히는 조건이다. `platform surface`는 최종 렌더 채널일 뿐, 계약의 출처가 아니다.

---

## 공통 인터페이스 <a id="surface-interface"></a>

표면 생성은 다음 계약을 입력으로 받는다.

```ts
type SurfaceContext = {
  surfaceKind: "global" | "spoke" | "ticket" | "skill";
  area: "entry" | "rules" | "phase1" | "phase2" | "phase3" | "phase4";
  workspace: string | null;
  activeTicketId: string | null;
  roleIdentity: string | null;
  exposedSkills: string[];
  coreRules: string;
  agentRules: string;
  skillRules: string;
  dynamicContext: string;
  budgetLines: number;
};
```

### 필수 입력

다음이 없으면 렌더하지 않는다.

- `surfaceKind`
- `area`
- `coreRules`
- `agentRules`

`platform`은 이 계약의 입력이 아니다. 노출은 플랫폼별로 갈리지 않는다 — 스킬은 노출됐거나 안 됐거나 둘 중 하나이며, 저장소는 평평한 id 목록 하나다. 플랫폼은 그 목록을 어느 native 디렉터리·포인터 파일에 설치하는가에만 남는다([#surface-platform-render](#surface-platform-render)).

노출을 플랫폼으로 쪼개면 갈림이 아니라 지체가 생긴다. 실측: 한 키만 갱신되고 나머지 넷이 같은 5개 스킬을 빠뜨린 채 남았고, 표면이 그중 낡은 키를 읽어 13개 중 2개만 살아남았다.

`agentId`는 이 계약에 존재하지 않는다. 과거 판본은 이를 필수 입력이자 실패 조건으로 규정했으나, [#surface-phase-states](#surface-phase-states) 단계 규칙·[#surface-composition](#surface-composition) 조합 순서·[#surface-budget](#surface-budget) 예산 편성 어디에서도 참조되지 않아 표면 내용을 전혀 가르지 못했다. 소비처 없는 필수 조항은 두 방향으로 해롭다: agentId를 모르는 정상 호출의 렌더를 이유 없이 거부해 "노출되어야 할 항목"을 막고([#surface-goal](#surface-goal)), 구현자로 하여금 그 값을 채울 곳을 찾아 계약과 무관한 모듈(telemetry·usage)에 창작하게 만든다. 표면 내용을 가르지 않는 필드는 이 계약의 입력이 아니다.

### 금지

- 공통 텍스트로의 자동 대체
- generic fallback
- silent no-op
- 빈 문자열 정상 처리

---

## 단계 스테이트 규칙 <a id="surface-phase-states"></a>

### entry

- 전역 진입 계약만 노출한다.
- 플랫폼 식별과 공통 실행 규칙을 먼저 보여준다.
- 작업 시작을 위한 최소 정보만 싣는다.

### rules

- 현재 플랫폼의 전역 표면 계약을 노출한다.
- 활성 스킬과 상태 표면을 함께 보여준다.
- 후속 행동 지시를 포함할 수 있다.

### phase1

- 분석/설계 규칙을 우선 노출한다.
- planner/architect/ux-designer 계약이 우선이다.
- 실행 지시보다 문제정의와 구조 연역이 먼저다.

### phase2

- 구현 계약을 우선 노출한다.
- role-programmer와 APC 정합성이 핵심이다.
- 반만 구현, 스코프 외 작업, 임의 우회는 허용하지 않는다.

### phase3

- 검증 계약을 우선 노출한다.
- role-qa와 검증 근거, 리스크 노출이 핵심이다.
- 통과 선언이 아니라 적대적 검증 기준을 보여준다.

### phase4

- 완료 계약을 우선 노출한다.
- 완료 근거와 잔여 리스크를 보여준다.
- 새 작업 자작은 금지한다.

---

## 조합 규칙 <a id="surface-composition"></a>

조합 순서는 다음과 같다.

1. core contract
2. agent contract
3. stage contract
4. skill contract
5. dynamic context
6. next action

이 순서는 바뀌지 않는다. 각 단계는 앞선 단계의 계약을 덮어쓰지 않고, 더 구체적인 조건만 얹는다.

### 조합 원칙

- 조합기는 우선순위와 존재 여부만 판정한다 — 내용 해석은 소비자의 몫이다.
- 필수 블록이 빠지면 그 사실을 실패로 드러낸다(fail-loud).
- 제외는 허용하되, 제외했다는 사실은 함께 드러낸다.

---

## 100줄 예산 <a id="surface-budget"></a>

표면은 총 100줄을 넘지 않아야 한다.

### 예산 원칙

- 예산은 사전 배치로만 관리한다 — 생성 후 truncate는 계약 위반이다.
- 높은 우선순위 블록이 예산을 먼저 가져간다.
- 예산이 부족하면 낮은 우선순위 블록을 통째로 뺀다(잘라내는 대신 빼는 것이다).

### 노출 기준은 phase다 (턴 번호가 아니다)

매 호출에 싣는 것은 **always(안전 뼈대) + 현재 phase 게이트**이며, 그 목록의 SSOT는 에이전트 룰 문서의 `surface` 프론트매터 맵이다. 이 맵을 다른 곳에 복제하지 않는다.

노출량은 phase가 결정한다. phase가 결정하면 매 호출이 동일한 최소 집합이 되므로, 턴 카운터 같은 세션 상태 없이도 총량이 통제된다.

턴 번호 기반 조절("첫 턴엔 전량, 이후엔 축약")은 두 방향 모두 계약을 깬다 — 첫 턴은 현재 phase와 무관한 게이트까지 실어 예산을 넘기고, 이후 턴은 always 안전게이트를 이름만 남겨 실질 구속력을 잃는다.

참조성 자료(설계 정본 본문 등)는 본문 인라인 대신 **경로 포인터**로 싣는다. 포인터는 [#surface-goal](#surface-goal)가 금지하는 요약 폴백이 아니다 — 요약은 원문을 다른 내용으로 대체하지만, 포인터는 같은 정보로 가는 경로를 보장하며 클립본과 달리 잘리지 않는다.

### 매 호출이 독립이므로 감축은 최소 집합을 정하는 일이다

세션 축약은 원리적으로 불가능하다. 매 호출이 독립이라 턴 카운터를 저장할 근거가 없고, "이전 턴에 이미 보냈으니 생략"이라는 판단을 할 수 없다. 그리고 이 출력이 진입 시점 상태 전달의 경로이므로 블록을 빼면 그 상태는 진입 때 전달되지 않는다.

따라서 감축은 "반복을 줄인다"가 아니라 **"한 번에 실을 최소 집합을 정한다"**이며, 다음 원칙을 따른다:

1. **위 phase 기준을 적용한다.** 현재 phase와 무관한 게이트를 실을 이유는 없다.
2. **상태 표면·활성 스킬 표면 텍스트는 required다.** 이것이 이 출력의 존재 이유이므로 예산에 밀려 빠져서는 안 된다.
3. **참조성 자료는 포인터로만 싣는다.** 매 호출이 독립이라 본문 인라인의 반복 주입을 상쇄할 세션 누적 효과가 없다.
4. **총량이 예산을 넘으면 선택 블록을 떨어뜨리되, 무엇이 빠졌는지 드러낸다.** 조용한 truncate는 [#surface-budget](#surface-budget)이 금지하며, 그 침묵이 곧 상태 유실로 이어진다.

### 예산 운영 처리

- 100줄은 사전 편성 한계다.
- 필수 블록은 먼저 편성한다.
- 선택 블록은 우선순위 순으로 남는 예산 안에서만 편성한다.
- 밀린 선택 블록은 통째로 빠진다 — 요약본이 그 자리를 대신 채우는 경로는 없다.
- 실패는 "초과" 자체가 아니라, 필수 계약을 편성할 수 없거나 필수 입력이 누락된 경우다.

---

## 플랫폼 렌더 <a id="surface-platform-render"></a>

### 표면은 하나다

모든 클라이언트가 같은 표면을 받는다. `rules` 출력은 세션 진입 표면이고, 진입 뒤 상태 전달은 `ticket` 명령 출력이 맡는다.

- `rules` 호출 = 세션 첫 요청 1회. 매 턴 호출 없음.
- 티켓 생성 뒤 = `ticket create`, `use`, `move` 출력이 상태와 다음 행동 전달.
- 잡은 티켓이 워크스페이스를 앎 → 그 워크스페이스 티켓 흐름으로 진입.
- 드리프트 복구 = `rule-reload` 스킬.

- `General State Surface`와 `Active Skill Surface Text`는 명시적으로 포함된다.
- 이 블록은 [#surface-budget](#surface-budget) 예산의 **필수 블록**이다 — 예산에 밀려 빠지면 상태는 어디로도 전달되지 않는다.
- 스킬 본문 = 클라이언트(Claude, Codex, Gemini)에 등록. 표면은 본문과 링크를 싣지 않음.
- 활성 스킬 표면 = 현재 상태에서 쓸 수 있는 스킬 목록. 스킬 하나 = 한 줄(id, 쓰는 상황).
- 호출 = 해당 상황이 왔을 때. 세션에서 이미 호출한 스킬은 재호출 지시 없음.

### 플랫폼으로 표면을 가르지 않는다

환경변수(`CODEX_*`, `CLAUDECODE`, `CURSOR_VERSION` 등)나 훅 설치 여부로 플랫폼을 추론하는 것을 금지한다. 벤더가 언제든 바꿀 수 있는 값이라 실패 이력이 누적됐고, 미탐지가 조용한 빈 표면으로 번졌다. 실측: 훅 유무에서 플랫폼을 역산한 코드가 훅 제거 후 모든 호출을 `codex`로 판정해 활성 스킬 13개 중 11개를 죽였다.

claude/codex/cursor/copilot/antigravity를 각각 다른 렌더로 가르는 분기는 이 계약에 존재한 적이 없다. 플랫폼이 남는 자리는 렌더가 아니라 설치 경로다 — 어느 native 디렉터리와 포인터 파일에 스킬을 깔 것인가.

### Pointer 계열

- `global-pointer-*`와 `spoke-pointer-*`는 같은 계약의 다른 렌더 결과다.
- 파일 포맷은 달라도 조합 계약은 동일해야 한다.

---

## 실패 조건 <a id="surface-failure-modes"></a>

다음은 모두 실패다.

- `surfaceKind` 미지정
- `area` 미지정
- `coreRules` 누락
- `agentRules` 누락
- 필수 블록 수용 불가
- 노출해야 할 항목을 fallback으로 대체
- 빈 표면을 정상으로 취급

실패는 조용한 대체가 아니라 명시적 결함으로 드러나야 한다.

---

## 이행 방향 <a id="surface-migration"></a>

1. 공통 `SurfaceContext` 생성기를 도입한다 — 표면 내용을 가르는 필드만 입력으로 받는다([#surface-interface](#surface-interface)).
2. `buildGlobalAgentPointer()`, `buildTicketRulesGuide()`, `getActiveSkillsSurface()`를 같은 계약의 소비자로 맞춘다.
3. 플랫폼별 렌더러는 마지막 단계에서만 포맷 차이를 적용한다.
4. 100줄 예산 편성을 조합기 앞단에 둔다.
5. 모든 누락은 폴백이 아니라 실패로 처리한다.

---

## 결론 <a id="surface-conclusion"></a>

이 설계의 핵심은 다음 네 문장으로 요약된다.

- 공통텍스트는 fallback이 아니다.
- 단계 스테이트는 표면 노출의 우선순위를 결정한다.
- 플랫폼은 렌더 채널이고, 계약은 공통이다.
- 누락은 대체하지 않고 실패로 드러낸다.
