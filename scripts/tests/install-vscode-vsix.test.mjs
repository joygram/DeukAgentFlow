// #987: install-vscode-vsix writeExtensionsProfile 파일 부재 clobber 회귀 검증.
//
// 실측 사고: extensions.json이 순간 부재한 찰나에 flow install이 profileExists=false로
// "첫 설치" 오판 → profile=[] → flow 하나만 push → 사용자 전 확장 목록이 1개짜리로 소실.
// 픽스: 파일이 없어도 그 디렉토리에 실제 익스텐션 폴더가 있으면 첫 설치가 아니므로,
// 폴더 스캔으로 목록을 복원한 뒤 flow만 filter 교체한다("머지가 아니라 복원").
import test from "node:test";
import assert from "node:assert";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  writeExtensionsProfile,
  reconstructProfileFromDirectories,
} from "../out/scripts/install-vscode-vsix.js";

const FLOW_ID = "deuklab.agent-flow";

function makeExtDir() {
  return mkdtempSync(join(tmpdir(), "deuk-vsix-test-"));
}

// 실제 익스텐션 폴더 하나를 심는다(publisher.name + package.json = 설치본 지문).
function seedExtension(extDir, publisher, name, version) {
  const dirName = `${publisher}.${name}-${version}`;
  const full = join(extDir, dirName);
  mkdirSync(full, { recursive: true });
  writeFileSync(join(full, "package.json"), JSON.stringify({ publisher, name, version }));
  return dirName;
}

function readProfile(extDir) {
  return JSON.parse(readFileSync(join(extDir, "extensions.json"), "utf8"));
}

function ids(profile) {
  return profile.map((e) => e.identifier.id).sort();
}

test("파일 부재 + 실제 폴더 존재 → 첫 설치 오판 없이 목록 보존 (#987 핵심)", () => {
  const extDir = makeExtDir();
  try {
    // 사용자의 기존 익스텐션 3개가 폴더로 존재한다. extensions.json은 없다(재작성 찰나).
    seedExtension(extDir, "ms-python", "python", "2026.4.0");
    seedExtension(extDir, "openai", "chatgpt", "26.707.0");
    seedExtension(extDir, "yuna495", "pinklily", "1.0.6");
    // flow 폴더도 방금 깔렸다(installExtensionToProfile이 폴더 복사 후 이 함수 호출).
    const flowRel = seedExtension(extDir, "deuklab", "agent-flow", "5.2.14");
    assert.ok(!existsSync(join(extDir, "extensions.json")), "사전조건: extensions.json 부재");

    writeExtensionsProfile(extDir, "5.2.14", flowRel);

    const profile = readProfile(extDir);
    // 사용자 3개 + flow 1개 = 4개. 1개짜리로 소실되지 않는다(사고 재현 방지).
    assert.strictEqual(profile.length, 4, `기존 목록 소실됨: ${JSON.stringify(ids(profile))}`);
    assert.deepStrictEqual(ids(profile), [
      "deuklab.agent-flow",
      "ms-python.python",
      "openai.chatgpt",
      "yuna495.pinklily",
    ]);
  } finally {
    rmSync(extDir, { recursive: true, force: true });
  }
});

test("파일 존재 + 정상 배열 → flow만 filter 교체 (기존 #945 경로 보존)", () => {
  const extDir = makeExtDir();
  try {
    const flowRel = seedExtension(extDir, "deuklab", "agent-flow", "5.2.14");
    // 이미 정상 extensions.json이 있고 flow 구버전 + 사용자 것이 들어있다.
    writeFileSync(
      join(extDir, "extensions.json"),
      JSON.stringify([
        { identifier: { id: "ms-python.python" }, version: "2026.4.0", relativeLocation: "ms-python.python-2026.4.0" },
        { identifier: { id: FLOW_ID }, version: "5.2.12", relativeLocation: "deuklab.agent-flow-5.2.12" },
      ])
    );

    writeExtensionsProfile(extDir, "5.2.14", flowRel);

    const profile = readProfile(extDir);
    // python 보존 + flow는 5.2.12 제거되고 5.2.14 하나만(중복 없음).
    assert.deepStrictEqual(ids(profile), ["deuklab.agent-flow", "ms-python.python"]);
    const flow = profile.find((e) => e.identifier.id === FLOW_ID);
    assert.strictEqual(flow.version, "5.2.14");
    assert.strictEqual(profile.filter((e) => e.identifier.id === FLOW_ID).length, 1, "flow 중복 금지");
  } finally {
    rmSync(extDir, { recursive: true, force: true });
  }
});

test("진짜 첫 설치(파일 부재 + 폴더도 flow뿐) → flow 1개만 (정상 첫 설치)", () => {
  const extDir = makeExtDir();
  try {
    // 방금 깔린 flow 폴더 하나뿐. 사용자 익스텐션이 없다 = 진짜 첫 설치.
    const flowRel = seedExtension(extDir, "deuklab", "agent-flow", "5.2.14");

    writeExtensionsProfile(extDir, "5.2.14", flowRel);

    const profile = readProfile(extDir);
    assert.deepStrictEqual(ids(profile), ["deuklab.agent-flow"]);
  } finally {
    rmSync(extDir, { recursive: true, force: true });
  }
});

test("reconstructProfileFromDirectories: package.json 없는 잔재 폴더는 건너뛴다", () => {
  const extDir = makeExtDir();
  try {
    seedExtension(extDir, "ms-python", "python", "2026.4.0");
    // package.json 없는 빈 폴더(설치 실패 잔재) — 목록에 지어내 넣지 않는다.
    mkdirSync(join(extDir, "broken.leftover-0.0.1"), { recursive: true });

    const entries = reconstructProfileFromDirectories(extDir);
    assert.deepStrictEqual(ids(entries), ["ms-python.python"]);
  } finally {
    rmSync(extDir, { recursive: true, force: true });
  }
});

test("#987 QA결함: 같은 id 여러 버전 폴더 → 최신 하나만 (중복 심기 방지)", () => {
  const extDir = makeExtDir();
  try {
    // 실측 재현: claude-code 3개 버전 폴더가 다 설치돼 있다.
    seedExtension(extDir, "anthropic", "claude-code", "2.1.211");
    seedExtension(extDir, "anthropic", "claude-code", "2.1.214");
    seedExtension(extDir, "anthropic", "claude-code", "2.1.212");
    const entries = reconstructProfileFromDirectories(extDir);
    // id 하나로 합쳐지고, 남는 버전은 최신(2.1.214).
    assert.strictEqual(entries.length, 1, `중복이 남음: ${JSON.stringify(ids(entries))}`);
    assert.strictEqual(entries[0].version, "2.1.214", "최신 버전이 남아야 한다");
  } finally {
    rmSync(extDir, { recursive: true, force: true });
  }
});

test("#987 QA결함: publisher 대소문자만 다른 중복도 하나로 합친다", () => {
  const extDir = makeExtDir();
  try {
    // package.json publisher가 대문자(Anthropic) vs 소문자(anthropic)로 섞여도 동일 id다.
    seedExtension(extDir, "Anthropic", "claude-code", "2.1.211");
    seedExtension(extDir, "anthropic", "claude-code", "2.1.214");
    const entries = reconstructProfileFromDirectories(extDir);
    assert.strictEqual(entries.length, 1, `대소문자 중복이 남음: ${JSON.stringify(entries.map(e => e.identifier.id))}`);
    assert.strictEqual(entries[0].version, "2.1.214");
  } finally {
    rmSync(extDir, { recursive: true, force: true });
  }
});
