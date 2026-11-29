# Phase1 Design·Environment Sections (G1+G2 구현 설계)

> **설계 계층.** [#p1-backcompat](#p1-backcompat) 골격·[#p1-environment](#p1-environment) 환경 계약을 **티켓 phase1이 CLI 차원에서 강제**하도록 만드는 구현 설계다.
> 이 문서는 규칙·구조·계약만 담는다. 연쇄 영향 코드 좌표·근거는 분석([phase1-design-env-rationale](../../internal/planning/phase1-design-env-rationale.md))으로 분리한다.

> **제목 규격.** 절 제목은 번호가 아니라 그 절이 주장하는 **명제**로 쓴다. 번호는 앞에 절이 하나만 삽입돼도 뒤가 전부 밀려 그것을 가리키던 인용이 다른 자리를 가리키게 된다. 다른 절을 가리킬 때는 제목이 아니라 같은 줄에 붙은 앵커 id 로 링크한다.

---

## 목표와 방향 <a id="p1-goal"></a>

현행 phase1 필수섹션은 `Scope / Plan / Analysis / Direction` 넷뿐이다. 설계기반흐름이 요구하는 **Design(설계 산출물)**과 **Environment(환경 계약)**를 담을 자리가 없어, 에이전트가 "설계 없이 분석→구현"으로 흐르고 "환경 밖 검증"을 막지 못한다(gap G1·G2).

**목표:** phase1에 `Design`·`Environment` 두 섹션을 도입해, 설계와 환경 계약이 티켓 단계에서 강제되게 한다. 단, **기존 티켓을 깨지 않는다**(하위호환).

---

## 아키텍처 구조 — 티켓 문서 구조 계약과 입력 채널 <a id="ticket-doc-structure"></a>

### 티켓 문서 = frontmatter(메타데이터) + 본문(내용). 소유 주체가 다르다. <a id="frontmatter-vs-body"></a>

티켓 `.md`는 두 영역으로 나뉘고, **채우는 주체가 서로 다르다**. 이 경계가 입력·검증 설계의 뿌리다.

| 영역 | 담는 것 | 채우는 주체 |
|------|---------|------------|
| **frontmatter** | id·phase·status·breadcrumb·docsLanguage·priority·tags·createdAt·**title·summary** | **CLI** — id/phase 등은 CLI만 아는 구조화 메타. title·summary는 본문에서 **추출**해 심는다. |
| **본문** | `# 제목` + 요약 문단 + phase1 6섹션(Scope/Design/Environment/Plan/Analysis/Direction) | **에이전트** — 템플릿을 복사해 `{{ }}`를 실제 내용으로 채운다. |

### 입력 채널 — 채운 본문을 stdin으로 흘려보낸다(경로를 만들지 않는다) <a id="stdin-input-channel"></a>

**개념: 티켓 본문은 값도 경로도 아니라 스트림이다.** 에이전트가 채운 본문을 CLI에 전달할 때, 두 가지를 모두 피한다 — (a) 셸 인자로 넘기면 특수문자 이스케이프 지옥, (b) **파일로 저장해 경로를 넘기면 실행 환경 경계 지옥**. 에이전트(예: WSL 프로세스)가 자기 임시 위치(scratchpad `/tmp/...`)에 파일을 만들면, CLI(예: Windows 프로세스)는 그 경로를 못 읽는다 — 두 프로세스의 파일시스템 표현이 다르기 때문이다. `wslpath`·UNC 변환·리포에 임시파일 복사 같은 우회가 이 경계에서 터진다. 근본 해결은 **경로를 아예 만들지 않는 것** = 표준입력(stdin) 스트림이다. stdin은 프로세스 경계를 그대로 넘는 바이트 흐름이라 경로 변환이 필요 없다.

```
templates/TICKET_TEMPLATE.*.md (frontmatter 없는 순수 본문, {{ }} 플레이스홀더)
   └─ 복사 → {{ }}를 실제 내용으로 채움
        └─ 채운 본문을 stdin으로 파이프(--plan-body-file -, heredoc/파이프). 파일 저장·경로 없음.
             └─ CLI: 본문에서 title(# H1)·summary(그 아래 문단) 추출 → frontmatter 조립
                  └─ 검증: 본문에 미충족 {{ }}가 남았는지만 스캔(getUnfilledPlaceholders)
```

- **stdin이 정본 입력이다.** `--plan-body-file -` 로 채운 본문을 heredoc/파이프로 넘긴다 — 본문은 CLI로 곧장 흘러가고 중간 파일을 거치지 않는다.
- **파일 경로 입력은 경계 안에서만 쓰는 보조 수단이다.** 리포 내부 상대경로(WSL·Windows가 같은 마운트로 보는 위치)는 받아들인다.
  - 프로세스 전용 임시 경로(scratchpad)는 이 경계를 넘지 못한다. 셸 문자열 직접(`--plan-body`)은 하위호환 보조다.
- **title/summary 파라미터는 없다.** 본문이 SSOT다. `# H1`→title, 그 아래 문단→summary를 CLI가 추출한다(parseGenericMarkdownPlan).
- **게이트는 `{{ }}` 미충족만 본다.** 구조는 템플릿이 이미 보장하므로 헤딩 존재·별칭·substantive를 regex로 판정할 근거가 없다.

> 정확한 file:line은 분석 문서 참조. 설계는 "무엇이 경계이고 어디로 흐르는가"의 구조만 규정한다.

---

## 하위호환 전략 (핵심 결정) — 점진 도입 <a id="p1-backcompat"></a>

**결정: 신규 티켓에만 강제(점진), 기존 티켓은 무해하게 통과.**

| 축 | 결정 |
|----|------|
| 기존 phase1 4섹션 티켓 | Design·Environment 없이도 **검증 통과** — 진행 중 티켓을 깨지 않는다 |
| 신규 생성 티켓 | Design·Environment를 **필수**로 요구 |
| 구분 기준 | 티켓 생성 시점(스키마 버전) 또는 "이미 phase≥2로 넘어간 티켓은 소급 강제 안 함" |

**근거(요지):** `REQUIRED_PHASE1_SECTIONS`를 전면 확장하면 `SLOT_STATUS_SECTIONS_BY_PHASE`·검증이 기존 티켓 `.md`(4섹션)를 미충족으로 판정해 **진행 중 작업이 일제히 막힌다**. 이는 증거보존·흐름연속성에 반한다. 따라서 **create 경로에서만 신규 섹션을 필수화**하고, 검증 맵은 "티켓이 그 섹션을 가졌으면 검증, 없으면(구 스키마) 면제"로 설계한다.

### 강제 지점 분리 <a id="p1-enforcement-split"></a>
- **create (신규 강제)**: `--design`·`--environment` 플래그를 phase1 필수 입력으로. 미제공 시 create 거부.
- **validate (관대)**: 섹션이 존재하면 substantive 검증, 부재 시(구 스키마) skip. 기존 티켓 무해.

---

## 환경 계약 (이 변경의 개발·검증 환경) <a id="p1-environment"></a>

- **테스트·검증환경:** `npx tsc -p tsconfig.scripts.json`으로 타입빌드, `agent-flow ticket create`로 실제 생성 구동 검증. 기존 티켓 회귀 검증(구 스키마 티켓이 여전히 통과하는지) 필수.
- **실행 계약:** 후속 구현 검증 시 `dev:install` 후 실제 `ticket create`로 신규 섹션 강제·기존 티켓 무해를 둘 다 구동 확인.

---

## 룰·스킬·스포크 결속 <a id="p1-binding"></a>

- **룰:** `[DR-01]` 승인 범위 내, `[DR-03]` 섹션 정의 SSOT 유지(`REQUIRED_PHASE1_SECTIONS` 단일 정의처), `[DC-FALLBACK]` 구 스키마 면제는 "불필요한 폴백"이 아니라 **설계가 명시한 하위호환 경로**임.
- **스킬:** 이 변경이 열리면 `role-architect`(후속 G3)가 phase1의 Design 섹션을 채우는 주체가 된다. 지금은 섹션 자리만 만든다.
- **스포크:** 변경 없음 — phase1 스키마는 Hub(코어) 로직이며 스포크(IDE 진입점)와 무관.

---

## 워크플로 루프 연결 <a id="p1-workflow-link"></a>

- 이 설계는 gap G1·G2를 해소한다. 구현 후 정적분석에서 "기존 티켓이 깨지는가"를 반드시 대조하고, 깨지면 [#p1-backcompat](#p1-backcompat) 관대 검증으로 설계 복귀한다.
- 신규 섹션 규격([#design-env-spec](#design-env-spec))이 채워지지 않은 신규 티켓은 phase2 진입 차단 — [#p1-backcompat](#p1-backcompat)(미완성 설계는 구현 진입 불가)의 CLI 구현.

---

## 설계 기준 철학 적용 <a id="p1-principles"></a>

- **SSOT:** 섹션 목록은 `REQUIRED_PHASE1_SECTIONS` 한 곳에서만 파생. 새 섹션도 이 배열에만 추가하고 소비처는 배열을 순회해 자동 반영 — 하드코딩 중복 금지.
- **폴백:** 구 스키마 면제는 설계가 명시한 단일 하위호환 분기이지, 방어적 이중분기가 아니다.

---

## Design·Environment 섹션 내용 규격 <a id="design-env-spec"></a>

### Design 섹션 <a id="design-section-spec"></a>
설계 산출물 — "무엇을·어떻게"의 방향·구조. 스캐폴드: `Record the design direction and structure this ticket implements (not code analysis).`
- 담는 것: 이 티켓이 구현할 설계 방향·구조. 관련 설계 정본(`docs/public/architecture/`) 참조.
- 담지 않는 것: 코드 현상 분석(→Analysis), 히스토리(→티켓 본문/direction).

**요구형식은 템플릿(프롬프트)으로 제시하고, 채운 결과는 그대로 받는다.**
Design 섹션이 "설계를 실제로 읽고 준수했는가"는 서브 FSM(에이전트)이 프롬프트로 통제할 일이지, create 게이트가 텍스트를 정규식으로 심문해 판정할 수 없다. "인용 문구가 실제 설계 문서에 실재하는지 `includes()` 대조"(구 `design_quote_unverified`)는 **텍스트 존재 검사로 완주를 위장**하는 짓이었다 — 마크다운 서식(백틱)·경로 차이로 오탐만 양산하고, 정작 "읽었는지"는 판정하지 못했다. 그래서 인용 대조 게이트는 제거한다. Design 섹션 검증은 "비었나·스캐폴드 그대로인가"(`hasSubstantiveSectionContent`)로 충분하며, 설계 준수의 실질은 프롬프트로 유도한 템플릿이 담당한다.

### Environment 섹션 <a id="environment-section-spec"></a>
환경 계약 — [#p1-environment](#p1-environment)의 티켓 단위 인스턴스. 스캐폴드: `Record dev/virtual-env/test env; verification is valid only inside the stated env.`
- 담는 것: 개발환경(언어·런타임·패키지매니저), 가상환경 활성화·검증 강제, 테스트·실행 명령.
- 검증 기준: 비어 있거나 스캐폴드만 남으면 미충족 — `hasSubstantiveSectionContent` 재사용.

---

## 정리 <a id="p1-summary"></a>

- phase1에 Design·Environment를 **점진 도입**한다: create에서 신규 강제, validate는 구 스키마 관대.
- 섹션 목록 SSOT(`REQUIRED_PHASE1_SECTIONS`)에만 추가하고 소비처는 순회로 자동 반영한다.
- 기존 티켓은 깨지지 않는다 — 이것이 설계로 확정한 하위호환 계약이다.

> **후속 구현 티켓**은 이 설계를 상위 기준으로 삼는다: (1) `REQUIRED_PHASE1_SECTIONS`·소비처 6지점에 Design·Environment 반영, (2) create 플래그 `--design`/`--environment` + 신규 강제, (3) validate 관대(구 스키마 면제) + 회귀 검증.
