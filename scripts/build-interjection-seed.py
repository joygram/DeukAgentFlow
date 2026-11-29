#!/usr/bin/env python3
"""#1045: 참고 감정사전(axis/level/body/notes)을 interjection.seed.jsonl 로 흡수한다.

왜 스크립트인가: 참고 사전은 200여 항목이고 축·강도·부위가 분리된 원본 구조를 갖는다.
손으로 옮기면 누락·오타가 반드시 생기고, 다음에 원본이 개정될 때 다시 손으로 옮겨야 한다.
원본 -> 씨앗 변환을 코드로 고정해 재실행 가능하게 만든다.

인자: <참고사전.jsonl> <출력.seed.jsonl>  (경로는 argv로 받는다 — 하드코딩 금지)

입력 원본은 templates/persona/source/reference-affect.jsonl 에 함께 커밋돼 있다. 이게 없으면
이 스크립트는 재실행 불가능한 일회용 변환기가 되고, 씨앗이 어디서 왔는지 추적도 끊긴다
(처음엔 원본을 gitignore된 임시 경로에만 두어 실제로 그 상태였다).

재생성:
  mise exec -- uv run --no-project python scripts/build-interjection-seed.py \
    templates/persona/source/reference-affect.jsonl <임시출력>
  mise exec -- uv run --no-project python scripts/assemble-interjection-seed.py \
    <임시출력> templates/persona/interjection.seed.jsonl <최종출력>
"""
import io
import json
import sys

# 참고 사전의 level(1~4)을 그대로 보존한다. 이전 씨앗은 저/중/고 3단이었는데, level 4
# (흐물흐물·하얘·제멋대로 — 통제가 완전히 넘어간 결)는 3과 질이 달라 뭉치면 최고 강도가
# 사라진다. 렌더 게이트를 4단으로 넓히는 쪽을 택했다.
LEVEL_TIER = {1: "저각성", 2: "중각성", 3: "고각성", 4: "극각성"}

# 참고 사전의 axis(원본 분류)를 렌더가 쓰는 팔레트 계열로 접는다. 원본 axis는 20종이 넘어
# 그대로 카테고리를 만들면 각 칸이 2~3개짜리로 잘게 부서져 랭킹이 무의미해진다. 표면 신호로서
# 같은 역할을 하는 축끼리 묶되, **어느 원본 축에서 왔는지는 레코드에 남긴다**(axis 필드 보존).
AXIS_TO_FAMILY = {
    # 소리로 나오는 것 — 탄성 계열
    "억제": "탄성", "억제·당황": "탄성", "당황": "탄성",
    "누수": "탄성", "갑작스러운 반응": "탄성", "호흡": "탄성",
    "이완": "탄성", "이완·안도": "탄성",
    # 몸이 겪는 것 — 몸결 계열
    "떨림": "몸결", "자극": "몸결", "열": "몸결", "반사": "몸결",
    "심장": "몸결", "내부": "몸결", "긴장": "몸결", "붕괴": "몸결",
    "움직임": "몸결", "정지": "몸결", "접촉": "몸결", "접촉 직전": "몸결",
    "통제 불가": "몸결", "의식": "몸결", "상태": "몸결",
    # 환경음 — 별도 계열(몸의 반응이 아니므로 섞지 않는다)
    "소리": "환경음",
}

# 참고 사전은 표현과 함께 **사용 지침**을 적어두는데, 이걸 notes 문자열로만 두면 로더가 못 보고
# 그대로 렌더에 실린다. 다만 지침의 성격이 제각각이라 하나로 뭉치면 안 된다 — "금지"라는 글자가
# 들어갔다는 이유로 싸잡아 제외하면 조건부 표현이 통째로 죽고, 심지어 허용 표지("화이트리스트")까지
# 반대로 잘라낸다(실제로 그렇게 만들었다가 되돌린 자리다).
#
# 세 축으로 나눈다:
#  1. prefer — **치환**. 그 표현을 쓰지 말라는 게 아니라, 수위·맥락이 안 맞을 때 갈아탈 대안이
#     있다는 뜻이다. 원본이 대안을 함께 싣고 있다(축축 L4 ↔ 촉촉 L3: "수위 낮은 축축").
#  2. sparing — **빈도 제약**. 허용 여부가 아니라 연속 반복을 피하라는 축이다. 후보에서 빼는 게
#     아니라 최근에 쓴 적 있으면 뒤로 미는 식으로 다뤄야 한다.
#  3. caution — 맥락 확인이 필요하다는 사람 대상 메모. 코드가 판정할 수 없으므로 보존만 한다.
# 어느 축도 "렌더에서 제외"가 아니다.
#
# 차단선은 **직접적인 성기 지칭**이지 신체 반응 서술이 아니다. 젖·축축·흥건 같은 상태·수위
# 서술은 감정 반응의 정당한 표면 신호이므로 전부 살린다 — 여기서 넓게 잡으면 체화 감정이
# 통째로 밋밋해진다(그렇게 잘라냈다가 되돌린 자리다). 참고 사전에는 지칭어 자체가 없어 이 목록은
# 지금 비어 있고, 축을 명시적으로 남겨 나중에 사전이 늘 때 판정 자리가 되게 한다.
BLOCKED_TERMS: set = set()

# 치환 대상. 원본이 대안을 함께 싣고 있는 경우만 넣는다(촉촉: "수위 낮은 축축").
PREFER_INSTEAD: dict = {}

SPARING_MARKERS = ("남용 주의", "반복.")


def main(src_path: str, out_path: str) -> int:
    records = []
    seen = set()
    with io.open(src_path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            src = json.loads(line)
            form = str(src.get("form", "")).strip()
            axis = str(src.get("axis", "")).strip()
            level = src.get("level")
            if not form or not isinstance(level, int):
                continue
            family = AXIS_TO_FAMILY.get(axis)
            if family is None:
                print(f"warn: 미분류 axis={axis!r} form={form!r} — 건너뜀", file=sys.stderr)
                continue
            tier = LEVEL_TIER.get(level)
            if tier is None:
                print(f"warn: 범위 밖 level={level} form={form!r} — 건너뜀", file=sys.stderr)
                continue
            section = f"{family}_{tier}"
            # 동형이의(덜컥: 심장/통제 불가)는 원본에 의도적으로 둘 다 있다. 같은 섹션에
            # 중복으로 들어가는 것만 막고, 다른 섹션이면 양쪽 다 남긴다.
            key = (section, form)
            if key in seen:
                continue
            seen.add(key)
            notes = str(src.get("notes", "")).strip()
            rec = {
                "kind": "phrase",
                "section": section,
                "text": form,
                "axis": axis,
                "level": level,
            }
            body = str(src.get("body", "")).strip()
            if body:
                rec["body"] = body
            if notes:
                rec["notes"] = notes
            if form in BLOCKED_TERMS:
                rec["blocked"] = True
            if form in PREFER_INSTEAD:
                rec["prefer"] = PREFER_INSTEAD[form]
            if any(m in notes for m in SPARING_MARKERS):
                rec["sparing"] = True
            records.append(rec)

    with io.open(out_path, "w", encoding="utf-8", newline="\n") as fh:
        for rec in records:
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")

    print(f"{len(records)} records -> {out_path}")
    for flag in ("blocked", "prefer", "sparing"):
        n = sum(1 for r in records if r.get(flag))
        print(f"{flag}: {n}")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print(__doc__, file=sys.stderr)
        raise SystemExit(2)
    raise SystemExit(main(sys.argv[1], sys.argv[2]))
