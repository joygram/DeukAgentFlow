#!/usr/bin/env node
/** dev-install: build the local source and install it globally for internal use. */
import { spawnSync } from "child_process";
import { existsSync, lstatSync, readFileSync, readdirSync, unlinkSync } from "fs";
import { homedir } from "os";
import { dirname } from "path";
import { makePath, resolvePackageRoot } from "./cli-utils.js";
const rootDir = resolvePackageRoot({ fromUrl: import.meta.url });
const skipVsix = process.argv.includes("--no-vsix");
function resolveNpmCli() {
    const nodeDir = dirname(process.execPath);
    const candidates = [
        makePath(nodeDir, "node_modules", "npm", "bin", "npm-cli.js"),
        makePath(nodeDir, "npm", "bin", "npm-cli.js"),
    ];
    for (const c of candidates) {
        if (existsSync(c))
            return c;
    }
    return null;
}
const npmCli = resolveNpmCli();
function runNpm(args, opts = {}) {
    if (npmCli) {
        return run(process.execPath, [npmCli, ...args], { shell: false, ...opts });
    }
    return run("npm", args, opts);
}
function run(command, args, opts = {}) {
    const result = spawnSync(command, args, {
        cwd: rootDir,
        stdio: "inherit",
        shell: false,
        ...opts,
    });
    if (result.status !== 0) {
        console.error(`[dev-install] command failed: ${command} ${args.join(" ")}`);
        process.exit(result.status ?? 1);
    }
    return result;
}
function readVersion() {
    return JSON.parse(readFileSync(makePath(rootDir, "package.json"), "utf8")).version;
}
function clearStaleLink() {
    const root = npmCli
        ? spawnSync(process.execPath, [npmCli, "root", "-g"], { cwd: rootDir, encoding: "utf8" })
        : spawnSync("npm", ["root", "-g"], { cwd: rootDir, encoding: "utf8", shell: process.platform === "win32" });
    const globalRoot = (root.stdout || "").trim();
    if (!globalRoot)
        return; // can't resolve global root; let the install proceed
    const pkgDir = makePath(globalRoot, "deuk-agent-flow");
    let linked = false;
    try {
        linked = lstatSync(pkgDir).isSymbolicLink();
    }
    catch {
        return; // not installed globally — nothing to clear
    }
    if (!linked)
        return;
    console.log("[dev-install] stale symlink detected at global root, removing it...");
    runNpm(["rm", "-g", "deuk-agent-flow"]);
}
console.log("[dev-install] bumping patch version (CHANGELOG skipped)...");
runNpm(["run", "bump:dev"]);
const version = readVersion();
console.log(`[dev-install] packing v${version} (scripts skipped)...`);
runNpm(["pack", "--ignore-scripts"]);
const tgz = readdirSync(rootDir)
    .filter((f) => f.startsWith("deuk-agent-flow-") && f.endsWith(".tgz"))
    .map((f) => ({ f, t: f }))
    .sort((a, b) => b.t.localeCompare(a.t))[0]?.f;
if (!tgz) {
    console.error("[dev-install] no packed tarball found");
    process.exit(1);
}
const tgzPath = makePath(rootDir, tgz);
try {
    clearStaleLink();
    console.log(`[dev-install] installing ${tgz} globally...`);
    runNpm(["install", "-g", tgzPath]);
}
finally {
    try {
        unlinkSync(tgzPath);
        console.log(`[dev-install] cleaned up ${tgz}`);
    }
    catch {
        /* best-effort cleanup */
    }
}
applyToRegisteredWorkspaces();
// 설치 직후 반영: 레지스트리 마이그레이션 → 등록 워크스페이스마다 init(포인터·스킬·마커).
function applyToRegisteredWorkspaces() {
    const cliPath = makePath(rootDir, "bin", "deuk-agent-flow.js");
    const listed = spawnSync(process.execPath, [cliPath, "workspace", "list"], { cwd: homedir(), encoding: "utf8", shell: false });
    const workspacePaths = String(listed.stdout || "")
        .split(/\r?\n/)
        .map(line => line.split("\t")[1]?.trim())
        .filter((workspacePath) => Boolean(workspacePath) && existsSync(workspacePath));
    console.log(`[dev-install] applying to ${workspacePaths.length} registered workspace(s)...`);
    for (const workspacePath of workspacePaths) {
        const applied = spawnSync(process.execPath, [cliPath, "init", "--non-interactive", "--approval", "approved"], {
            cwd: workspacePath, encoding: "utf8", shell: false,
        });
        const outcome = applied.status === 0 ? "ok" : `failed (exit ${applied.status})`;
        console.log(`[dev-install]   ${workspacePath}: ${outcome}`);
        if (applied.status !== 0)
            console.error(String(applied.stderr || applied.stdout || "").trim().split(/\r?\n/).slice(-3).join("\n"));
    }
}
if (!skipVsix) {
    console.log("[dev-install] building & installing VS Code/Antigravity extension...");
    run(process.execPath, ["scripts/out/scripts/bundle-vscode-vsix.js", "--install"]);
}
console.log(`[dev-install] done. deuk-agent-flow v${version} installed globally (dev build, not published).`);
//# sourceMappingURL=dev-install.js.map