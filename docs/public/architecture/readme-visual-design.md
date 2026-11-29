# README 소개·득이

- 대상 = README.md·README.ko.md·docs/assets/deuki*.
- 득이 = 이로운 것을 가방에 담아 전달하는 Deuk Family 캐릭터.
- 형태 = 시바견·짧은 삼각 귀·황갈색 털·크림색 주둥이·차분한 눈매·접힌 종이 태그.
- 소개 = 캐릭터 일러스트·할 일 챙기기·함께 진행하기·확인하고 전달하기.
- 시각 = 밝은 중성색 바탕·절제된 색·여백; 그래프·회로·네온·금속 질감 제외.

## 메시지

- 최우선 = 진입장벽은 설치뿐; 사용자 기억 불요, 에이전트가 알아서 진행. README 첫 줄.
- 사용 흐름 = init → "티켓 만들어줘" → 승인; 흐트러지면 rule-reload·persona-maid 호출.
- Flow = 티켓·범위·단계·검증·인계.
- Skill = 반복 작업의 실행 지침; Role = 단계별 전문 관점.
- Persona = 일관된 말투·상황 반응·오류 후 대화 회복.
- 연구 사례 = 원문 링크·실험 맥락·보고 결과·적용 해석 구분.
- 왜 필요한가 = 코딩 에이전트 실패 연구 → AgentFlow 대응 표; README 수기 절.
- 방식별 차이 = 채팅·컨텍스트 파일·플랜 모드·AgentFlow 비교 표.
- 플래닝 모드 관계 = 클라이언트별 플래닝 모드 표·공통점·차이·병행 사용.
- 바로 시작 = 설치→init→요청→승인→근거 확인 5단계.
- AIContext·AgentContext = 양언어 README 소개·연동 홍보에서 제거.

## 자산 계약

- deuki-avatar.png = imagegen 생성 원형 시바견 챗봇 아바타; 원 바깥 투명 배경.
- deuki-copy.json = 한·영 처리 흐름 문구·상품 카드 정본; request·skill·execute·verify 키와 순서 공유.
- deuki-{request,skill,execute,verify}.svg = 언어 공통 무문자 삽화; generate-deuki.mjs --art로 생성.
- README 처리 흐름 = 공통 템플릿·동일 삽화·로케일별 문구; 번역은 이미지 밖 Markdown으로 적용.
- 번역 반영 = node docs/assets/generate-deuki.mjs; 이미지 생성·수정 없이 README 지정 블록만 갱신.
- README 머리 = 상품 카드 문구(product)로 생성하는 문서형 카드; 이미지 카드 삽입 없음.
- 머리 구성 = eyebrow·headline·subtitle·pillars + 아바타 160px + npm 버전·다운로드 배지.
- 공개 미러 = README 문서 링크를 docs/ 평탄 경로로 변환; 자산 생성 소스·프롬프트·json 제외.
- README 링크 = 공개 문서만; 내부 문서·문서 지도 링크 없음.

## 챗봇 적용

- 형태 = 원형 초상·비대칭 크림색 이마 무늬·접힌 종이 태그.
- 정서 = 차분함·자신감·친근함; 유아용 비율·홍조·하트 장식 제외.
- 삽화·아바타 = 양언어 README에서 동일 파일 사용.

## 행동 교정 표현

- 요청 → 티켓의 범위·완료 조건 확정.
- 관련 스킬 → 작업 전 확인 항목·실행 기준 적용.
- 실행 → 단계별 역할·변경 경계 준수.
- 검증 → 실제 결과 대조·실패 수정·재검증·인계.
- 모델 재학습과 구분; Persona = 대화 표현·Role = 단계별 관점.

## 연구 표기

- 연구 수치 = 논문 버전 고정·비교 조건·지표·원문 링크 함께 표기.
- 효과 주장 = 관련 연구의 관측 범위; 제품 자체 실측과 구분.
- 번역 = deuki-copy.json의 연구 표·수치·주의 문구를 공통 템플릿으로 반영.

## 출판 경로

- 주요 공개 가이드·설계 개요·원칙 = docs/assets/publication-docs.json.
- 상품 카드 = render-product-cards.py로 공통 HTML 문자층 렌더; 캐릭터 원본 재생성 없음.
- 웹 = export-web.mjs로 지정 웹 체크아웃에 소개·가이드·논문·제품 페이지·공통 자산 반영.
- VSIX = 동일 득이 원본·테마 의미 토큰; [테마 계약](vsix-theme-design.md) 적용.
