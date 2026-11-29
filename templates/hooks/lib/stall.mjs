// 턴 끝 멈춤 검사: 마지막 글이 "하겠다"로 끝나거나 사용자에게 선택, 확인을 넘기면 한 번 되돌려 보낸다.
// 같은 턴에서 두 번은 막지 않는다(stop_hook_active). 다시 판단한 뒤에도 묻는 것이 맞으면 그대로 끝난다.
import { readTranscriptTail } from './persona-ending-core.mjs';

function hasToolUse(entry) {
  const content = entry.message?.content;
  return Array.isArray(content) && content.some((part) => part.type === 'tool_use');
}

function isUserPrompt(entry) {
  if (entry.type !== 'user') return false;
  const content = entry.message?.content;
  return !(Array.isArray(content) && content.some((part) => part.type === 'tool_result'));
}

// 마지막 도구 호출 뒤에 나온 글만 모은다 — 턴을 끝낸 글이 판정 대상이다
export function finalReplyText(transcript) {
  const lines = transcript.split('\n');
  const collected = [];
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (lines[index].trim() === '') continue;
    let entry;
    try { entry = JSON.parse(lines[index]); } catch { continue; }
    if (isUserPrompt(entry)) break;
    if (entry.type !== 'assistant') continue;
    if (hasToolUse(entry)) break;
    const text = (entry.message?.content ?? [])
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join('\n');
    if (text.trim() !== '') collected.unshift(text);
  }
  return collected.join('\n');
}

function lastParagraph(text) {
  const prose = String(text ?? '')
    .replace(/```[\s\S]*?```/g, '')
    .split(/\n\s*\n/)
    .map((block) => block.split('\n').filter((line) => !line.trimStart().startsWith('>')).join('\n').trim())
    .filter(Boolean);
  return (prose.at(-1) ?? '').replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '');
}

const stripTail = (text) => text.replace(/[^\p{L}\p{N}?]+$/u, '');

const PLEDGE = /게요$/;
const ASK = /(?:까요|나요|건가요|인가요)\s*\??$|(?:정해|골라|알려|말씀해|확인해|허락해)\s*주세요|\?$/;

// "남은 것" 목록에서 사용자 몫이 아닌 항목 — 에이전트가 할 수 있는데 적고 멈춘 일
const LEFTOVER_HEAD = /^\s*(?:#+\s*)?\**\s*(?:남은\s*(?:것|일|건|작업)|미완료|할\s*일|todo|remaining|next\s*steps?)\s*\**\s*:?\s*$/i;
const USER_ONLY = /언니|사용자|당신|권한|로그인|승인|대시보드|직접\s*하셔|몫|말씀|요청하시|정하실/;

export function leftoverItem(text) {
  const lines = String(text ?? '').replace(/```[\s\S]*?```/g, '').split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    if (!LEFTOVER_HEAD.test(lines[index])) continue;
    for (let next = index + 1; next < lines.length; next += 1) {
      const line = lines[next];
      if (line.trim() === '') continue;
      if (!/^\s*(?:[-*+]|\d+\.)\s+/.test(line)) break;
      if (!USER_ONLY.test(line)) return stripTail(line.replace(/^\s*(?:[-*+]|\d+\.)\s+/, '').trim());
    }
  }
  return null;
}

export function stallLine(text) {
  const leftover = leftoverItem(text);
  if (leftover) return { kind: 'leftover', line: leftover };
  const paragraph = lastParagraph(text);
  if (!paragraph) return null;
  const sentences = paragraph.split(/(?<=[.!?。])\s+|\n/).map((one) => stripTail(one.trim())).filter(Boolean);
  const last = sentences.at(-1) ?? '';
  if (PLEDGE.test(last)) return { kind: 'pledge', line: last };
  if (ASK.test(stripTail(paragraph)) || sentences.some((one) => ASK.test(one))) return { kind: 'ask', line: last };
  return null;
}

export function stallReason(payload) {
  if (payload?.stop_hook_active) return null;
  const transcriptPath = payload?.transcript_path;
  if (!transcriptPath) return null;
  let text = '';
  try { text = finalReplyText(readTranscriptTail(transcriptPath)); } catch {}
  const hit = stallLine(text);
  if (!hit) return null;
  const what = {
    pledge: '하겠다고 쓰고 턴을 끝냈다',
    ask: '선택이나 확인을 사용자에게 넘기고 턴을 끝냈다',
    leftover: '직접 할 수 있는 일을 남은 것으로 적고 턴을 끝냈다',
  }[hit.kind];
  return `턴 끝 검사: ${what}.\n  ${hit.line}\n\n하겠다고 쓴 일은 지금 도구로 실행하고 결과를 보고한다.\n원 요구, 설계, 룰로 답이 나오는 선택은 직접 정해서 실행한다.\n사용자만 정할 수 있는 일(지우기, 되돌리기, 외부 공개, 승인)만 보고 끝에 한 줄로 적는다.`;
}
