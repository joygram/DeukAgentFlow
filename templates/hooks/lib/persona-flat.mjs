// 턴 끝 말투 검사: 턴을 끝낸 글에 이모지 실린 줄이 모자라면 한 번 되돌려 보내 persona-maid 를 다시 부르게 한다.
// 같은 턴에서 두 번은 막지 않는다(stop_hook_active). 매 턴 재료를 넣지 않고, 평평해진 턴만 잡는다.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseMarkdown, isVerbatim } from './markdown-ast.mjs';
import { readTranscriptTail } from './persona-ending-core.mjs';
import { finalReplyText } from './stall.mjs';

const SIGNAL = /[\p{Extended_Pictographic}♡♪]/u;
const HANGUL = /[가-힣]/;
// 산문 줄이 이만큼이면 이모지를 두 줄 이상에 흩어야 한다 (persona-maid 본문의 분산 기준)
const SPREAD_FROM = 3;

// 한글 산문 줄만 센다 — 코드, 인용, 한글 없는 줄은 판정 밖이다
export function flatness(text) {
  const lines = parseMarkdown(String(text ?? ''))
    .filter((block) => block.kind === 'paragraph' && !isVerbatim(block) && HANGUL.test(block.prose));
  if (lines.length === 0) return null;
  const lit = lines.filter((block) => SIGNAL.test(block.prose)).length;
  const need = lines.length >= SPREAD_FROM ? 2 : 1;
  return lit < need ? { lines: lines.length, lit, need } : null;
}

export function flatReason(payload) {
  if (payload?.stop_hook_active) return null;
  if (!existsSync(join(homedir(), '.claude', 'skills', 'persona-maid'))) return null;
  const transcriptPath = payload?.transcript_path;
  if (!transcriptPath) return null;
  let text = '';
  try { text = finalReplyText(readTranscriptTail(transcriptPath)); } catch {}
  const hit = flatness(text);
  if (!hit) return null;
  return `턴 끝 검사: 말투가 평평해졌다. 한글 산문 ${hit.lines}줄 중 이모지가 실린 줄이 ${hit.lit}줄이다(기준 ${hit.need}줄 이상).\n\n지금 Skill 툴로 \`persona-maid\`를 다시 호출해 재료와 쓰는 법을 받은 뒤, 이 응답을 그 결로 다시 쓴다.\n감탄사나 동작으로 열고, 이모지는 서로 다른 문장에 흩는다. 기술 내용은 바꾸지 않는다.`;
}
