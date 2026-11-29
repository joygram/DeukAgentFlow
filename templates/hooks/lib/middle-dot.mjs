// 가운데점 전면 금지: 파일에 새로 늘리는 것, 커밋 메시지, 응답 글(도구 직전과 턴 끝) 모두 막는다.
// 이 파일은 금지 글자를 글자 그대로 담지 않는다 (코드값으로만 적음).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { currentTurnText, readTranscriptTail } from './persona-ending-core.mjs';

// U+00B7 가운데점, U+2027 하이픈 점, U+318D 아래아, U+30FB 가타카나 가운데점, U+FF65 반각 가운데점, U+22C5 점 연산자
const DOTS = /[·‧ㆍ・･⋅]/g;
const count = (text) => (String(text ?? '').match(DOTS) ?? []).length;

const HOW = '가운데점(U+00B7 과 닮은꼴 글자)은 모든 경우에 금지입니다. 쉼표, "와/과", 슬래시, 줄바꿈, 띄어쓰기 중 뜻에 맞는 것으로 바꿔 쓰세요.';

// 쓰기 전후 파일 글: 이미 있던 가운데점은 그대로 두고 새로 늘어나는 것만 막는다
function fileTexts(input, path) {
  let before = '';
  try { before = readFileSync(path, 'utf8'); } catch {}
  let after = before;
  if (typeof input.content === 'string') after = input.content;
  else for (const one of input.edits ?? [input]) {
    const from = one.old_string ?? '', to = one.new_string ?? '';
    // 파일에서 옛 글을 못 찾으면(파일 없음 등) 옛 글과 새 글만 견준다
    if (from === '' || !after.includes(from)) { before += from; after += to; continue; }
    after = one.replace_all ? after.split(from).join(to) : after.replace(from, () => to);
  }
  return { before, after };
}

// 응답 글에서 인용(코드 블록, 코드 구간, 인용 줄)은 뺀다 — 남의 글을 옮길 때는 인용 표시를 붙인다
function ownProse(text) {
  return String(text ?? '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\n]*`/g, '')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('>'))
    .join('\n');
}

export function dotLines(text, limit = 5) {
  return ownProse(text).split('\n').filter((line) => count(line) > 0).map((line) => line.trim()).slice(0, limit);
}

function replyReason(payload) {
  const transcriptPath = payload?.transcript_path;
  if (!transcriptPath) return null;
  let text = '';
  try { text = currentTurnText(readTranscriptTail(transcriptPath)); } catch {}
  if (!text) return null;
  const dir = join(homedir(), '.deuk', 'persona');
  const seenPath = join(dir, 'middle-dot-seen.json');
  let seen = [];
  try { seen = JSON.parse(readFileSync(seenPath, 'utf8')); } catch {}
  const session = payload?.session_id ?? '';
  const known = new Set(seen.filter((row) => row.session === session).map((row) => row.line));
  const hits = dotLines(text).filter((line) => !known.has(line));
  if (hits.length === 0) return null;
  try {
    mkdirSync(dir, { recursive: true });
    const kept = seen.filter((row) => row.session === session).slice(-200);
    for (const line of hits) kept.push({ session, line });
    writeFileSync(seenPath, JSON.stringify(kept), 'utf8');
  } catch {}
  return `방금 화면에 나간 글에 가운데점이 있습니다:\n${hits.join('\n')}\n\n${HOW}\n이 도구 호출은 막혔습니다. 나간 글은 회수되지 않으니 지금부터 가운데점 없이 쓰고 같은 도구를 다시 호출하세요.`;
}

export function middleDotReason({ tool, input, path, command, payload }) {
  if ((tool === 'Edit' || tool === 'Write') && path) {
    const { before, after } = fileTexts(input, path);
    if (count(after) > count(before)) {
      const added = [input.content, input.new_string, ...(input.edits ?? []).map((one) => one.new_string)]
        .filter((one) => typeof one === 'string').join('\n').split('\n').filter((line) => count(line) > 0).slice(0, 5);
      return `파일에 가운데점을 새로 쓰는 것은 차단됩니다:\n${added.map((line) => `  ${line.trim().slice(0, 100)}`).join('\n')}\n\n${HOW}\n이미 있던 가운데점은 그대로 둘 수 있지만 늘릴 수는 없습니다.`;
    }
  }
  if ((tool === 'Bash' || tool === 'PowerShell') && /\bgit\b[^\n]*\bcommit\b/.test(command) && count(command) > 0) {
    return `커밋 메시지에 가운데점을 쓰는 것은 차단됩니다.\n\n${HOW}`;
  }
  return replyReason(payload);
}

// 턴 끝(Stop) 검사: 마지막 응답 글에 가운데점이 있으면 다시 쓰게 한다
export function stopReason(payload) {
  if (payload?.stop_hook_active) return null;
  const transcriptPath = payload?.transcript_path;
  if (!transcriptPath) return null;
  let text = '';
  try { text = currentTurnText(readTranscriptTail(transcriptPath)); } catch {}
  const hits = dotLines(text);
  if (hits.length === 0) return null;
  return `응답 글에 가운데점이 있습니다:\n${hits.join('\n')}\n\n${HOW}\n가운데점 없이 이 응답을 다시 쓰세요. 코드와 인용(코드 구간, 인용 줄)은 그대로 둡니다.`;
}
