import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseShell, commandName, commandArgs } from './shell-ast.mjs';
import { proseReason } from './block-prose-docs.mjs';
import { endingLiveReason } from './persona-ending-live.mjs';
import { middleDotReason } from './middle-dot.mjs';

const SHEET = join(dirname(dirname(fileURLToPath(import.meta.url))), 'deny-rules.json');
// Per-user overrides by rule id. The package never ships or overwrites this file.
const LOCAL_SHEET = join(dirname(SHEET), 'deny-rules.local.json');

function rules() {
  const sheet = JSON.parse(readFileSync(SHEET, 'utf8'));
  if (!existsSync(LOCAL_SHEET)) return sheet;
  const local = new Map(JSON.parse(readFileSync(LOCAL_SHEET, 'utf8')).map((rule) => [rule.id, rule]));
  return sheet.map((rule) => ({ ...rule, ...(local.get(rule.id) ?? {}) }));
}

const GIT_MESSAGES = {
  restore: '워킹트리 파일 원복은 미커밋 작업을 통째로 소실시킵니다 — 금지(사용자 허락 필요). git checkout <path>/./-- , git restore <path>, git reset --hard 는 차단됩니다. 되돌리려면 파일을 통째 checkout하지 말고 Edit로 그 줄만 원복하세요. 스테이징만 되돌리려면 git restore --staged (워킹트리 보존).',
  stash: 'git stash 는 금지입니다 — 저장소의 미커밋 변경을 통째로 말아 넣습니다(내 변경만이 아닙니다). 실측 사고: stash 한 번에 추적 파일 80개 삭제와 무관한 17개 수정이 함께 말려 들어갔다가 pop 으로 되쏟아져 작업 트리가 뒤집혔습니다. 변경 전후를 비교하려면 stash 하지 말고 (1) 지금 상태를 커밋해 복귀 지점을 만들거나, (2) git diff 로 읽거나, (3) Edit 로 그 줄만 되돌렸다 다시 넣으세요. list/show 를 포함해 stash 는 하위명령 불문 전면 차단입니다. 이전 커밋 트리를 통째로 재현해야 하면 git archive <sha> | tar -x -C <dir> 를 쓰세요.',
  branch: '브랜치 전환·생성은 금지입니다(전역 GIT BRANCH POLICY: 현재 브랜치에서만 작업). git checkout <branch> / git switch <branch> / -b / -c / worktree add 는 차단됩니다. 현재 브랜치 그대로 작업하세요.',
  wrap: 'git 을 서브프로세스·인라인 인터프리터로 감싸는 것은 하위명령 불문 차단됩니다 — 래퍼 안의 git 은 훅이 하위명령을 판정할 수 없는 우회 경로입니다. git 은 Bash 명령으로 직접 실행하세요.',
  revert: '되돌림은 금지입니다 — git revert / git reset <코밋> / 되돌림 커밋 전부 차단됩니다. 에러는 설계가 틀렸다는 증거가 아니라 아직 안 고쳤다는 뜻입니다. 설계 정본대로 그 자리를 Edit 로 전진 수정하세요. 세 번 시도해도 안 되면 되돌리지 말고 멈춰서 보고하세요. 되돌리기는 사용자가 명시적으로 지시할 때만 허용됩니다.',
  content: '과거 커밋 내용을 꺼내 워킹트리 파일에 덮어쓰거나 산출물을 지우는 것은 원복 우회입니다 — git show/cat-file 과 파일 쓰기·삭제를 한 명령에 섞는 것은 차단됩니다. 되돌리려면 Edit 로 그 줄만 수정하세요. 이전 커밋 트리 재현이 필요하면 git archive <sha> 를 별도 디렉터리에 푸세요.',
};

const SP = '\\s+';
const GIT = `(?:^|[^a-zA-Z0-9_./-])git${SP}(?:(?:-C|-c|--git-dir|--work-tree|--namespace|--exec-path)(?:${SP}|=)[^\\s"]+${SP}|--no-pager${SP}|--literal-pathspecs${SP})*`;
const MESSAGE_FLAG = '[\\s\\S]*(?:-m|--message)(?:\\s|=)+["\'\\\\]*';
const REVERT_WORDS = '(?:revert|Revert|REVERT|[Rr]oll ?back|원복|되돌림|되돌리|되돌렸|철회|롤백)';

function gitCheckout({ command }) {
  if (!/git|pygit2|dulwich|porcelain|GitPython/.test(command)) return null;
  const hay = `${command} ${command.replace(/[[\](){},'"\\+;:=]/g, ' ').replace(/\s+/g, ' ')}`;
  const has = (pattern) => new RegExp(pattern).test(hay);
  if (has(`['"\\\\]git['"\\\\]`) && has('subprocess|child_process|os\\.system|os\\.popen|Popen\\(|popen\\(|execSync|spawnSync|execFileSync|spawn\\(|execFile\\(|proc_open|Start-Process|IPC::Run')) return GIT_MESSAGES.wrap;
  if (has(`(?:^|[^a-zA-Z0-9_./-])(?:python[0-9.]*|py|node|perl|ruby|php|deno|bun)(?:\\.exe)?${SP}[^|]{0,120}(?:-c|-e|--eval|<<)`)
    && (has('(?:^|[^a-zA-Z0-9_./-])git(?:[^a-zA-Z0-9_-]|$)') || has('pygit2|dulwich|porcelain|GitPython'))) return GIT_MESSAGES.wrap;
  if (has(`${GIT}reset${SP}[^"]*--hard`)) return GIT_MESSAGES.restore;
  if (has(`${GIT}worktree${SP}add`) || has(`${GIT}switch(?:\\s|"|$)`)) return GIT_MESSAGES.branch;
  if (has(`${GIT}revert`)) return GIT_MESSAGES.revert;
  if (has(`${GIT}reset${SP}(?:--soft|--mixed|--keep|--merge)?(?:${SP})?(?:HEAD[~^]|HEAD@|ORIG_HEAD|@[~^]|[0-9a-f]{7,40}(?:\\s|"|$))`)) return GIT_MESSAGES.revert;
  if (has(`${GIT}commit${MESSAGE_FLAG}(?:[a-z]+(?:\\([^)]*\\))?:\\s*)?${REVERT_WORDS}`) && !has(`${GIT}commit${MESSAGE_FLAG}(?:docs|test|style)(?:\\([^)]*\\))?:`)) return GIT_MESSAGES.revert;
  if (has(`${GIT}stash`) || has(`${GIT}[^"]*--autostash`) || has(`${GIT}[^"]*(?:rebase|merge|pull)\\.[aA]uto[sS]tash`)) return GIT_MESSAGES.stash;
  if (has(`${GIT}restore`) && !(has(`${GIT}restore${SP}--staged`) && !has('--worktree'))) return GIT_MESSAGES.restore;
  if (has(`${GIT}(?:show|cat-file)`)) {
    if (has('open\\(|write_bytes|write_text|writeFileSync|writeFile\\(|os\\.remove|os\\.unlink|shutil\\.|(?:^|[^a-zA-Z0-9_])rm -|Remove-Item|Set-Content|Out-File')) return GIT_MESSAGES.content;
    if (has(`${GIT}(?:show|cat-file)[^|"]*>`)) return GIT_MESSAGES.content;
  }
  if (has(`${GIT}checkout`)) {
    return has(`${GIT}checkout${SP}[^"]*(?:--(?:\\s|$)|\\.(?:\\s|/|"|$)|[^\\s"]*/|[^\\s"]+\\.[a-zA-Z0-9]+)`) ? GIT_MESSAGES.restore : GIT_MESSAGES.branch;
  }
  return null;
}

function branchCreate({ command }) {
  if (!command.includes('git')) return null;
  const message = '브랜치 생성은 사용자 허락이 필요합니다. 새 브랜치를 따기 전에 사용자에게 먼저 확인하세요(git checkout -b / switch -c / branch <new> / worktree add 차단됨).';
  const G = '(?:^|[^a-zA-Z0-9_])git\\s+(?:-C\\s+\\S+\\s+)*';
  if (new RegExp(`${G}checkout\\s+(?:-[a-zA-Z0-9]*[bB]|--branch)`).test(command)) return message;
  if (new RegExp(`${G}switch\\s+(?:-[a-zA-Z0-9]*[cC]|--create)`).test(command)) return message;
  if (new RegExp(`${G}worktree\\s+add(?:[^a-zA-Z0-9_]|$)`).test(command)) return message;
  const branch = command.match(new RegExp(`${G}branch(?:\\s+([^;&|\\n]*)|$)`));
  const first = (branch?.[1] ?? '').trim().split(/\s+/)[0] ?? '';
  return first && !first.startsWith('-') ? message : null;
}

function brokenCommitMsg({ command }) {
  if (!command.includes('git commit')) return null;
  if (/co[-_ ]?authored|generated with \[?claude|noreply@anthropic/i.test(command)) return '커밋 메시지에 Claude 귀속 표기(Co-Authored-By 등)를 넣지 않습니다. 해당 줄을 빼고 다시 커밋하세요.';
  if (command.includes("@'") || command.includes("'@")) return "커밋 명령에 PowerShell here-string 잔재(@' 또는 '@)가 있습니다. Bash heredoc(git commit -F - << 'EOF' ... EOF)을 쓰세요.";
  return null;
}

function gitTrailing(ctx) {
  const commands = ctx.parsed();
  const trailing = commands.some((parsed, index) => commandName(parsed) === 'git'
    && ((commandArgs(parsed)[0] === 'commit' && commandArgs(parsed).includes('--')) || parsed.pipedTo || index < commands.length - 1));
  return trailing ? 'git 명령 뒤에 아무것도 붙이지 않습니다. 경로는 git add <paths> 로 먼저 올리고 git commit -m "메시지" 하나로 끝내세요. git commit -- <paths>, git ... && <실행>, git ... ; <실행>, git ... | <필터> 는 차단됩니다. 다음 작업은 별도 호출로 하세요.' : null;
}

const TMP_PATH = /(?:^|[^a-zA-Z0-9_.-])\.tmp(?:[\\/]|$)|(?:^|[^a-zA-Z0-9_.-])[a-zA-Z]:[\\/]+tmp(?:[\\/]|$)|(?:^|[^a-zA-Z0-9_.-])\/tmp(?:\/|$)|(?:^|[^a-zA-Z0-9_.-])\/[a-zA-Z]\/tmp(?:\/|$)|[\\/]scratchpad(?:[\\/]|$)|[\\/][\\/][^\\/]+[\\/][^\\/]+[\\/]+tmp(?:[\\/]|$)|[%$][{(]?(?:TEMP|TMP|TMPDIR)\b/m;

function scratchWrites({ tool, command, path }) {
  const message = '임시 디렉터리(.tmp, scratchpad, /tmp, d:\\tmp·c:\\tmp)에 파일을 만들 수 없습니다. 리뷰도 소거도 걸리지 않아 무한 누적됩니다. 파이프·stdin·heredoc으로 되는 일을 파일로 우회하지 말고, 두 번 쓸 스크립트는 저장소 안(scripts/ 등)에 커밋하세요.';
  if (tool !== 'Bash') return path && TMP_PATH.test(path) ? message : null;
  if (!TMP_PATH.test(command)) return null;
  if (command.includes('>')) return message;
  if (/(?:^|[;|&(]|&&|\|\|)\s*(?:rm|ls|cat|head|tail|wc|grep|rg|find|stat|du|diff|git)\s/m.test(command)) return null;
  return /\b(?:cp|mv|touch|mkdir|tee|dd|install)\b/.test(command) ? message : null;
}

function grepUseRg(ctx) {
  const blocked = new Set(['grep', 'egrep', 'fgrep', 'zgrep', 'zegrep', 'zfgrep']);
  const used = ctx.parsed().some((parsed) => blocked.has(commandName(parsed) === 'sudo' ? commandArgs(parsed)[0] ?? '' : commandName(parsed)));
  return used ? `grep 은 차단됩니다 — rg(ripgrep) 를 쓰세요. 같은 트리에서 약 24배 빠릅니다(7.98s -> 0.33s).

플래그가 다릅니다. 그대로 옮기면 조용히 틀린 결과가 나옵니다:
  grep -r PAT DIR        ->  rg PAT DIR          (재귀가 기본, rg 의 -r 은 --replace 라 뜻이 다릅니다)
  grep -R PAT DIR        ->  rg PAT DIR
  grep --include='*.rs'  ->  rg -g '*.rs'
  grep -E PAT            ->  rg PAT              (확장 정규식이 기본)
  grep -F PAT            ->  rg -F PAT
  grep -P PAT            ->  rg -P PAT           (PCRE2)
  grep -A/-B/-C -v -n -l -i -w -o -c -q -e       ->  동일

기본 동작 차이: rg 는 .gitignore 를 존중하고 숨김/바이너리를 건너뜁니다.
무시된 파일까지 보려면 -uu, 숨김은 --hidden, 바이너리는 --binary, NUL 데이터는 -a 를 쓰세요.

여러 패턴을 루프로 N 번 호출하지 말고 rg 'a|b|c' 로 한 번에 훑으세요.` : null;
}

function rgReplaceMisuse(ctx) {
  for (const parsed of ctx.parsed()) {
    if (commandName(parsed) !== 'rg') continue;
    for (const arg of commandArgs(parsed)) {
      if (arg === '--') break;
      if (/^-[A-Za-z]{2,}$/.test(arg) && arg.slice(1).includes('r')) {
        return `rg 의 -r 은 --replace 입니다 — 재귀 옵션이 아닙니다.

  rg -rn "typst" src/     ->  -r n 으로 파싱됩니다
                              매치가 전부 "n" 으로 치환되고 줄번호(-n)도 사라집니다.
                              에러가 나지 않습니다. 그럴듯한 출력이 나오고 결과만 틀립니다.

고치는 법 — -r 을 빼세요. rg 는 재귀가 기본입니다:
  rg -rn PAT DIR   ->  rg -n PAT DIR
  rg -rl PAT DIR   ->  rg -l PAT DIR
  rg -ri PAT DIR   ->  rg -i PAT DIR

정말로 치환 출력을 원하면 --replace 를 풀어 쓰세요.`;
      }
    }
  }
  return null;
}

function logRedirect(ctx) {
  const devnull = new Set(['/dev/null', 'NUL', 'nul']);
  const writing = new Set(['>', '>>', '>|', '&>', '&>>', '>>&']);
  const redirected = ctx.parsed().some((parsed) => parsed.redirections.some((one) => writing.has(one.operator)
    && one.target && !devnull.has(one.target.value) && !/^&?[0-9-]+$/.test(one.target.value)));
  return redirected ? `출력을 파일로 리다이렉트하는 것은 차단됩니다 — 실행 내내 화면이 백지가 되고 파일만 쌓입니다.

출력은 콘솔에만 노출합니다. 로그 파일 생성은 금지이며 tee 도 대안이 아닙니다.

대신 아래를 쓰세요:
  그냥 실행                     cmd

콘솔에서 끝까지 확인 가능한 명령만 실행하세요.` : null;
}

function shellTimeout(ctx) {
  const blocked = new Set(['timeout', 'gtimeout']);
  const used = ctx.parsed().some((parsed) => blocked.has(commandName(parsed) === 'sudo' ? commandArgs(parsed)[0] ?? '' : commandName(parsed)));
  return used ? '셸 timeout 은 차단됩니다 — 제한 시간 내내 관측 없이 기다리다 죽고, 자식 프로세스를 고아로 남깁니다. Bash 도구의 timeout 파라미터(밀리초)를 쓰세요.' : null;
}

function backgroundRun({ input }) {
  return input.run_in_background === true ? '백그라운드 실행 금지. 포그라운드로 직접 실행하세요.' : null;
}

const SOURCE_EXT = '(py|ts|tsx|mts|js|mjs|cjs|rs|j2|json|jsonl|md|cs|toml|ya?ml|css|html)';

function scriptEdit({ command }) {
  if (!command) return null;
  const inPlace = [/\bsed\b[^\n|]*\s-[a-zA-Z]*i/, /\bperl\b[^\n|]*\s-[a-zA-Z]*i/, /\bawk\b[^\n|]*-i\s+inplace/];
  const scriptWrites = [
    /\.write_text\(/, /\.write_bytes\(/, /open\([^)]*,\s*['"](?:w|a|r\+|w\+|x)b?['"]/, /\bwriteFileSync\(/, /\bwriteFile\(/,
    /\bappendFileSync\(/, /\bshutil\.(?:copy|move)/, /\bos\.(?:remove|unlink|rename|replace)\(/, /\bPath\([^)]*\)\.(?:unlink|rename|replace)\(/,
  ];
  const touched = inPlace.some((one) => one.test(command))
    || (/\b(python3?|py|node|deno|bun|ruby|perl)\b/.test(command) && scriptWrites.some((one) => one.test(command)))
    || new RegExp(`(?:^|[^<>&0-9])>{1,2}\\s*["']?[^\\s"'|;&]+\\.${SOURCE_EXT}\\b`).test(command)
    || new RegExp(`\\btee\\b[^\\n|]*\\.${SOURCE_EXT}\\b`).test(command)
    || (new RegExp(`\\.${SOURCE_EXT}\\b`).test(command) && /\bcat\b\s*>/.test(command));
  return touched ? '셸로 소스를 고치는 길이 막혔습니다 — sed/perl -i, python·node 스크립트의 파일 쓰기, 소스로의 > 리다이렉트·tee 는 Edit/Write 훅(드리프트·CRLF·문서 검사)을 비켜 갑니다. 소스 수정은 Edit·Write 도구로만 합니다. 생성기·빌드 명령(gen_docu_model_js·npm run build 등)은 그대로 됩니다.' : null;
}

const INSTANT = new Set([
  'cat', 'echo', 'printf', 'ls', 'pwd', 'basename', 'dirname', 'realpath', 'readlink',
  'sed', 'jq', 'yq', 'env', 'date', 'whoami', 'hostname', 'uname', 'which', 'type',
  'git', 'rg', 'fd', 'stat', 'file', 'wc', 'true', 'false', 'test', 'expr', 'seq',
  'get-content', 'gc', 'get-childitem', 'gci', 'dir', 'get-item', 'gi', 'get-itemproperty',
  'write-output', 'write-host', 'get-location', 'get-date', 'get-command', 'get-process',
  'get-service', 'get-variable', 'get-alias', 'test-path', 'resolve-path', 'split-path',
  'join-path', 'convertfrom-json', 'convertto-json', 'import-csv',
]);

function pipe(ctx) {
  const commands = ctx.parsed();
  const blocked = commands.some((current, index) => {
    const next = commands[index + 1];
    if (!current.pipedTo || !next) return false;
    const consumer = commandName(next).toLowerCase();
    return consumer === 'tee' || consumer === 'tee-object' || !INSTANT.has(commandName(current).toLowerCase());
  });
  return blocked ? `파이프가 차단됐습니다 — 출력은 콘솔에만 노출합니다.

파이프는 실행 중 출력을 끊어 진행 여부를 판단할 근거를 없애고, 타임아웃 시 고아 프로세스를 남깁니다. tee·리다이렉트로 로그 파일을 만드는 것도 금지입니다.

대신 아래 중 하나를 쓰세요:
  그냥 실행 (콘솔에 그대로 노출)  cmd
  앞부분만 보기                 sed -n '1,40p' file
  특정 줄만 보기                rg PAT file
  파일 읽기·검색                Read / Grep / Glob 도구

즉시 끝나는 좌변(cat/rg/git/sed/Get-Content 등)에 거는 파이프만 예외입니다.` : null;
}

function testRun({ command }) {
  const runs = [
    /\bpytest\b/, /\bunittest\b/, /\b(npm|pnpm|yarn)\s+(run\s+)?test\b/, /\bvitest\b/, /\bjest\b/, /\bcargo\s+test\b/,
    /\bdotnet\s+test\b/, /_e2e\.py\b/, /_eval\.py\b/, /\btests?\/[\w./-]+\.py\b/, /\bllm_call\b/, /\brewrite_seat\(/,
    /\b_judged_source\(/, /\basked\(\s*DocuAsk/,
  ];
  return runs.some((one) => one.test(command)) ? '테스트 실행은 완전 금지입니다 — 하네스(e2e·eval)·단위 테스트·LLM 실호출·함수 직접 부르기 전부 막힙니다. 구현 중 확인은 임포트 하나뿐이고, 테스트는 사용자가 직접 돌리라고 할 때만입니다.' : null;
}

function crlfWrites({ raw }) {
  if (!raw.includes('\\r\\n') || (!raw.includes('"file_path"') && !raw.includes('"command"'))) return null;
  return `CRLF(\\r\\n) 이 감지됐습니다 — 이 저장소는 LF 전용입니다.

.gitattributes 가 * text=auto eol=lf 로, .editorconfig 가 end_of_line = lf 로 이미 LF 를 강제합니다. CRLF 를 섞으면 조용히 깨집니다:
  - 파이썬/노드 스크립트의 다중행 문자열 치환이 전부 빗나갑니다
  - sed 의 $ 앵커가 \\r 앞에서 멈춰 행 끝 매칭이 실패합니다
  - git 이 파일 전체를 변경으로 잡아 diff 가 무의미해집니다

파일을 쓸 때는 LF 로 쓰세요. 파이썬이면 newline='\\n' 을 명시하고, 읽어서 되쓸 때는 .replace('\\r\\n', '\\n') 로 정규화한 뒤 쓰세요.`;
}

const DOCU_DRIFT_CHECK = String.raw`
import ast, json, sys
from pathlib import Path
told = json.load(sys.stdin)
args = told.get("tool_input") or {}
path = str(args.get("file_path") or "").replace("\\", "/")
held = Path(args["file_path"])
before = held.read_text(encoding="utf-8") if held.exists() else ""
if "content" in args:
    after = args["content"]
else:
    after = before
    for one in args.get("edits") or [args]:
        old, new = one.get("old_string", ""), one.get("new_string", "")
        after = after.replace(old, new) if one.get("replace_all") else after.replace(old, new, 1)
def tree(text):
    try:
        return ast.parse(text)
    except SyntaxError:
        return None
def state_fields(root):
    return {item.target.id for node in ast.walk(root) if isinstance(node, ast.ClassDef) and node.name == "ProjectState" for item in node.body if isinstance(item, ast.AnnAssign) and isinstance(item.target, ast.Name)}
def calls(root, owner, name):
    return sum(1 for node in ast.walk(root) if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == name and isinstance(node.func.value, ast.Name) and node.func.value.id == owner)
def asked_values(root):
    keyword = sum(1 for node in ast.walk(root) if isinstance(node, ast.Call) and getattr(node.func, "id", getattr(node.func, "attr", "")) == "DocuAsk" for word in node.keywords if word.arg == "values")
    keyed = sum(len(value.keys) for node in ast.walk(root) if isinstance(node, ast.Dict) for key, value in zip(node.keys, node.values) if isinstance(key, ast.Constant) and key.value == "values" and isinstance(value, ast.Dict))
    named = sum(len(node.value.keys) for node in ast.walk(root) if isinstance(node, ast.Assign) and isinstance(node.value, ast.Dict) and any(isinstance(t, ast.Name) and t.id == "values" for t in node.targets))
    return keyword + keyed + named
old, new = tree(before), tree(after)
if new is None:
    sys.exit(0)
old = old or ast.parse("")
found = []
if asked_values(new) > asked_values(old):
    found.append("DocuAsk 에 values 맥락을 새로 싣는다 — 문서 사실은 scope 로 넘기는 도큐모델(DocuInfo·DocuNode 칸)에 싣는다")
if path.endswith("flow/agent/state.py") and state_fields(new) - state_fields(old):
    found.append("ProjectState 에 새 칸을 덧댄다 — 문서 사실은 도큐모델 타입에, 턴 사실은 context_for 가 NodeContext 에 채운다")
if not path.endswith("docu_context/memory.py") and calls(new, "memory", "of_session") > calls(old, "memory", "of_session"):
    found.append("사용처가 세션 상태를 따로 연다 — memory.of_session 을 넓혀 한 곳에서 연다")
sys.stdout.reconfigure(encoding="utf-8")
print("\n".join(dict.fromkeys(found)))
`;

function docuDrift({ raw, path }) {
  const unixPath = path.replace(/\\/g, '/');
  if (!unixPath.includes('DeukWriter/server/') || !unixPath.endsWith('.py')) return null;
  const result = spawnSync('python', ['-c', DOCU_DRIFT_CHECK], { input: raw, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  const reason = (result.stdout ?? '').trim();
  return reason ? `도큐모델 드리프트 차단:\n${reason}\n\n맥락·사실을 맨 문자열 칸이나 values 로 우회하지 않는다. 도큐모델 타입에 싣고 scope 로 넘긴다.` : null;
}

// rpg2d 흐름 상태 = WorldBrain(behavior/) 노드 소유. 바깥 흐름 코드에 상태 플래그 새로 덧대면 차단.
const FLOW_FLAG_PATTERNS = [
  ['상태 플래그 변수', /^\s*(?:static\s+)?var\s+_?\w*(?:pending|asked|answers?|answered|waiting|declined|confirmed|booked|offered|skipped|busy|blocked|held|flag|_once|_done)\b[^\n]*$/gm],
  ['bool 상태 변수', /^\s*(?:static\s+)?var\s+\w+\s*(?::\s*bool\b|:=\s*(?:true|false)\b)[^\n]*$/gm],
  ['게이트 콜백', /^\s*(?:static\s+)?var\s+\w+\s*:\s*Callable\b[^\n]*$/gm],
  ['흐름 bool 인자', /\bfunc\s+\w+\([^)]*\b\w+\s*(?::\s*bool\s*)?:?=\s*(?:true|false)\b[^)]*\)/g],
  ['장부 키', /_?ledger\(\s*"[^"]+"\s*\)/g],
  ['메타 플래그', /\bset_meta\(/g],
];

// 스케줄러·자동·성장 경로(틱마다 도는 판단)에 새로 들어온 전수 검사 — 표 전체 조회·가방/레시피 전체 순회·범위 없는 전체 계획.
const FULL_SCAN_PATTERNS = [
  ['범위 없는 전체 계획', /(?<!func\s)\b\w+_plan\(\s*\)/g],
  ['가진 재료 전체 레시피', /\brecipes_in_stock\(/g],
  ['표 전체 조회', /\bTableLoaderSqlite\.(?:select_rows|all_rows|rows)\(/g],
  ['필드 전체 순회', /\bfor\s+\w+(?:\s*:\s*\w+)?\s+in\s+\w+(?:\.\w+)*\.(?:items|entries|actors|monsters)\s*:/g],
];
const FULL_SCAN_PATH = /\/rpg2d\/game\/scripts\/.*(?:auto|growth|schedul|planner|_flow)[^/]*\.gd$/i;

function newHits(input, path, patterns) {
  let before = '';
  try { before = readFileSync(path, 'utf8').replace(/\r/g, ''); } catch {}
  let after = before;
  if (typeof input.content === 'string') after = input.content;
  else for (const one of input.edits ?? [input]) {
    const from = one.old_string ?? '', to = one.new_string ?? '';
    after = one.replace_all ? after.split(from).join(to) : after.replace(from, () => to);
  }
  const counts = (text, re) => {
    const seen = new Map();
    for (const hit of text.match(re) ?? []) seen.set(hit.trim(), (seen.get(hit.trim()) ?? 0) + 1);
    return seen;
  };
  const found = [];
  for (const [label, re] of patterns) {
    const was = counts(before, re);
    for (const [hit, n] of counts(after, re)) if (n > (was.get(hit) ?? 0)) found.push(`${label}: ${hit}`);
  }
  return [...new Set(found)];
}

function fullScan({ input, path }) {
  const unixPath = path.replace(/\\/g, '/');
  if (!FULL_SCAN_PATH.test(unixPath)) return null;
  const found = newHits(input, path, FULL_SCAN_PATTERNS);
  if (!found.length) return null;
  return `스케줄러 경로 전수 검사 차단 [PERF-SCAN]:\n${found.slice(0, 6).join('\n')}\n\n틱마다 도는 판단(자동·성장·스케줄러·플래너)에서 표 전체·가방 전체·레시피 전체를 훑지 마세요. 바뀐 것만(주운 cid·변경 이벤트) 범위로 넘기거나, 서명이 같으면 지난 결과를 재사용하거나, 단계로 나눠 프레임 큐(FrameWorkQueue)에 올리세요.`;
}

function flowFlag({ input, path }) {
  const unixPath = path.replace(/\\/g, '/');
  if (!/\/rpg2d\/game\/scripts\/(?:app|core)\//i.test(unixPath) || unixPath.includes('/behavior/') || !unixPath.endsWith('.gd')) return null;
  let before = '';
  try { before = readFileSync(path, 'utf8').replace(/\r/g, ''); } catch {}
  let after = before;
  if (typeof input.content === 'string') after = input.content;
  else for (const one of input.edits ?? [input]) {
    const from = one.old_string ?? '', to = one.new_string ?? '';
    after = one.replace_all ? after.split(from).join(to) : after.replace(from, () => to);
  }
  const counts = (text, re) => {
    const seen = new Map();
    for (const hit of text.match(re) ?? []) seen.set(hit.trim(), (seen.get(hit.trim()) ?? 0) + 1);
    return seen;
  };
  const found = [];
  for (const [label, re] of FLOW_FLAG_PATTERNS) {
    const was = counts(before, re);
    for (const [hit, n] of counts(after, re)) if (n > (was.get(hit) ?? 0)) found.push(`${label}: ${hit}`);
  }
  if (!found.length) return null;
  return `흐름 플래그 덧대기 차단 [FLOW-01]:\n${[...new Set(found)].slice(0, 6).join('\n')}\n\n흐름 상태(제안·확인·전환·이동·진입) = WorldBrain 노드(game/scripts/app/behavior/) 소유. 바깥 코드에 플래그·게이트 콜백·장부 키·bool 분기 인자 덧대지 말고, 그 상태를 리프·시퀀스로 두고 전이로 처리.`;
}

function cliTruncate({ command }) {
  // deuk-agent-flow output is the full verdict; piping it lets the agent read only part
  return /\bagent-flow\b[^|\n]*\|/.test(command)
    ? 'deuk-agent-flow 출력을 파이프로 넘기는 것은 차단됩니다(Select-Object·head·rg 등으로 일부만 읽기 금지). 파이프 없이 그대로 실행해 전문을 읽으세요.'
    : null;
}

const CHECKS = {
  'cli-truncate': cliTruncate,
  'broken-commit-msg': brokenCommitMsg,
  'branch-create': branchCreate,
  'git-checkout': gitCheckout,
  'git-trailing': gitTrailing,
  'scratch-writes': scratchWrites,
  'grep-use-rg': grepUseRg,
  'rg-replace-misuse': rgReplaceMisuse,
  'log-redirect': logRedirect,
  'shell-timeout': shellTimeout,
  'background-run': backgroundRun,
  'script-edit': scriptEdit,
  pipe,
  'test-run': testRun,
  'crlf-writes': crlfWrites,
  'prose-docs': ({ input }) => proseReason(input),
  'docu-drift': docuDrift,
  'flow-flag': flowFlag,
  'full-scan': fullScan,
  'agent-tool': () => '에이전트 사용하지 말고 롤 변경해서 직접 수행하세요.',
  'ask-user-question': askUserQuestion,
  'send-message': () => 'SendMessage(다른 세션에 메시지 보내기)는 금지입니다. 다른 세션에 알리거나 맡기지 말고, 필요한 일은 이 세션에서 직접 하고 사용자에게만 보고하세요.',
  'ending-live': ({ payload }) => endingLiveReason(payload),
  'middle-dot': middleDotReason,
};

// 선택 팝업은 열지 않는다. 고를 이유가 있는 선택은 원 요구, 설계, 룰로 직접 정한다.
function askUserQuestion() {
  return "선택 팝업은 쓰지 않는다. 원 요구, 설계, 룰로 직접 정해 실행한다. 지우기, 되돌리기, 외부 공개, 승인만 보고 끝에 한 줄로 적는다.";
}

function contextOf(raw) {
  let payload = {};
  try {
    payload = JSON.parse(raw) ?? {};
  } catch {}
  const input = payload.tool_input ?? {};
  const command = typeof input.command === 'string' ? input.command : '';
  let parsed;
  return {
    raw, payload, input, command,
    tool: payload.tool_name ?? '',
    path: typeof input.file_path === 'string' ? input.file_path : '',
    parsed: () => (parsed ??= command ? parseShell(command) : []),
  };
}

export function denyReason(raw, only = null) {
  const ctx = contextOf(raw);
  for (const rule of rules()) {
    if (only ? rule.id !== only : !(rule.on && rule.tools.includes(ctx.tool))) continue;
    const check = CHECKS[rule.id];
    if (!check) continue;
    let reason = null;
    try {
      reason = check(ctx);
    } catch (error) {
      process.stderr.write(`deny rule ${rule.id} 실패: ${error.message}\n`);
    }
    if (reason) return reason;
  }
  return null;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let raw = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) raw += chunk;
  const onlyAt = process.argv.indexOf('--only');
  const reason = denyReason(raw.replace(/\r/g, ''), onlyAt > 0 ? process.argv[onlyAt + 1] : null);
  if (reason) {
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }));
  }
}
