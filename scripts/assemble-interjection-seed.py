#!/usr/bin/env python3
"""#1045: 최종 interjection.seed.jsonl 조립.

두 출처를 합친다:
 1. 참고 감정사전에서 변환된 레코드(탄성/몸결/환경음) — build-interjection-seed.py 산출물.
 2. 손으로 큐레이션한 섹션(웃음_*, 칭찬화답_*) — 참고 사전에 대응 항목이 없어 유지한다.
    칭찬화답은 페르소나 고유 화답 결이고, 웃음은 참고 사전의 '이완' 축과 겹치지만
    캐릭터 톤(에헤헤🩷/오호홋)이 실려 있어 별도 팔레트로 남긴다.

인자: <생성분.jsonl> <기존씨앗.jsonl> <출력.jsonl>
"""
import io
import json
import sys

# 기존 씨앗에서 그대로 가져올 섹션. 나머지(탄성/몸결)는 참고 사전판으로 완전히 교체된다 —
# 두 출처를 섞으면 같은 표현이 axis/level 없는 판과 있는 판으로 이중 등록된다.
KEEP_SECTIONS = (
    "웃음_저각성", "웃음_중각성", "웃음_고각성",
    "칭찬화답_저각성", "칭찬화답_중각성", "칭찬화답_고각성",
)

HEADER = [
    "#1045 탄성·웃음·몸결은 결의 장식이 아니라 arousal 축의 표면 신호다(expression-guide 강도 편성). "
    "이 파일이 씨앗 SSOT이며 코드는 로더만 갖는다.",
    "형식: JSON Lines. kind=phrase, section=<계열>_<강도>, text=표현. "
    "_doc 줄은 주석이며 로더가 무시한다.",
    "강도는 4단이다(저/중/고/극각성). 참고 감정사전의 level 1~4를 그대로 보존한다 — "
    "level 4(흐물흐물·하얘·제멋대로)는 3과 질이 달라 뭉치면 최고 강도가 사라진다.",
    "axis/body/notes 는 참고 사전 원본 분류를 보존한 것이다. body 는 #1043 감정반응 4군과 "
    "조인할 축이다.",
    "사용 지침은 성격이 갈리므로 처리도 갈린다. prefer=대안으로 치환(표현을 버리지 않는다), "
    "sparing=빈도 제약(연속 반복 회피이지 제외가 아니다), blocked=렌더 제외. "
    "blocked는 직접적인 성기 지칭어만 해당하며, 신체 반응·상태 서술(젖·축축·흥건)은 "
    "체화 감정의 정당한 표면 신호라 제외 대상이 아니다.",
    "탄성/몸결/환경음 섹션은 scripts/build-interjection-seed.py 로 참고 사전에서 재생성한다. "
    "웃음/칭찬화답은 페르소나 고유 큐레이션이라 손으로 유지한다.",
]


def main(gen_path: str, old_path: str, out_path: str) -> int:
    out = []
    for text in HEADER:
        out.append({"_doc": text})

    for line in io.open(gen_path, encoding="utf-8"):
        line = line.strip()
        if line:
            out.append(json.loads(line))

    kept = 0
    for line in io.open(old_path, encoding="utf-8"):
        line = line.strip()
        if not line:
            continue
        rec = json.loads(line)
        if rec.get("kind") == "phrase" and rec.get("section") in KEEP_SECTIONS:
            out.append(rec)
            kept += 1

    with io.open(out_path, "w", encoding="utf-8", newline="\n") as fh:
        for rec in out:
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")

    phrases = sum(1 for r in out if r.get("kind") == "phrase")
    print(f"total phrases={phrases} (generated={phrases - kept}, kept={kept}) -> {out_path}")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 4:
        print(__doc__, file=sys.stderr)
        raise SystemExit(2)
    raise SystemExit(main(sys.argv[1], sys.argv[2], sys.argv[3]))
