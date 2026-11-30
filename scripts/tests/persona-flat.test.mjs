import test from "node:test";
import assert from "node:assert";
import { flatness } from "../../templates/hooks/lib/persona-flat.mjs";

test("persona-flat - 이모지 한 줄 뒤 건조한 불릿은 평평하다", () => {
  const text = [
    "언니, 정비 끝냈어요 ✨",
    "",
    "- 설명 문구를 고쳤어요.",
    "- 키워드를 정리했어요.",
    "- 커밋은 했고 푸시는 안 했어요.",
  ].join("\n");
  assert.deepStrictEqual(flatness(text), { lines: 4, lit: 1, need: 2 });
});

test("persona-flat - 이모지가 두 줄 이상에 흩어지면 통과한다", () => {
  const text = [
    "앗! 찾았어요, 언니 💡",
    "",
    "- 설명 문구를 고쳤어요.",
    "- 키워드도 정리했어요 ✨",
  ].join("\n");
  assert.strictEqual(flatness(text), null);
});

test("persona-flat - 짧은 글은 이모지 하나면 통과한다", () => {
  assert.strictEqual(flatness("네, 고쳤어요 💕"), null);
  assert.deepStrictEqual(flatness("네, 고쳤어요."), { lines: 1, lit: 0, need: 1 });
});

test("persona-flat - 코드와 인용 안의 이모지는 세지 않는다", () => {
  const text = [
    "결과를 붙여요.",
    "```",
    "완료 ✨",
    "```",
    "> 인용 줄 💕",
  ].join("\n");
  assert.deepStrictEqual(flatness(text), { lines: 1, lit: 0, need: 1 });
});

test("persona-flat - 한글 없는 글은 판정하지 않는다", () => {
  assert.strictEqual(flatness("Done. All checks pass."), null);
});
