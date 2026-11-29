import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const skillName = 'deuk-agent-flow';
const source = join(root, 'marketplace', 'claude', 'skills', skillName);
const stage = join(root, 'dist', 'agensi', skillName);
const zipPath = join(root, 'dist', 'agensi', `${skillName}.zip`);
const referenceSkills = ['safe-refactor', 'generated-file-guard'];
const maxBytes = 50 * 1024 * 1024;
const tarBin = process.platform === 'win32' ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'bsdtar';

function assertFrontmatter(text) {
 const head = text.match(/^---\n([\s\S]*?)\n---/);
 if (!head) throw new Error('SKILL.md frontmatter missing');
 for (const field of ['name', 'description']) {
  if (!new RegExp(`^${field}:`, 'm').test(head[1])) throw new Error(`frontmatter field missing: ${field}`);
 }
 if (!new RegExp(`^name: ${skillName}$`, 'm').test(head[1])) throw new Error('frontmatter name mismatch');
}

rmSync(stage, { recursive: true, force: true });
rmSync(zipPath, { force: true });
mkdirSync(join(stage, 'references'), { recursive: true });
cpSync(join(source, 'SKILL.md'), join(stage, 'SKILL.md'));
cpSync(join(root, 'LICENSE'), join(stage, 'LICENSE'));
for (const skill of referenceSkills) {
 cpSync(join(root, 'templates', 'skills', skill, 'SKILL.md'), join(stage, 'references', `${skill}.md`));
}
assertFrontmatter(readFileSync(join(stage, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n'));
execFileSync(tarBin, ['-a', '-c', '-f', zipPath, '-C', stage, 'SKILL.md', 'LICENSE', 'references'], { stdio: 'inherit' });
const size = statSync(zipPath).size;
if (size > maxBytes) throw new Error(`zip exceeds 50 MB: ${size}`);
console.log(`${zipPath} ${size} bytes`);
console.log(execFileSync(tarBin, ['-t', '-f', zipPath], { encoding: 'utf8' }));
if (!existsSync(zipPath)) throw new Error('zip not created');
