#!/usr/bin/env node
import { spawnSync } from "child_process";
import { readFileSync } from "fs";
import { dirname } from "path";
import { fileURLToPath } from "url";
import { makePath } from "./cli-utils.js";
const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = makePath(__dirname, "..", "..", "..");
const npmShell = process.platform === "win32";
function readJson(path) {
    return JSON.parse(readFileSync(path, "utf8"));
}
function run(command, args, cwd) {
    const shown = [command, ...args].join(" ");
    console.log(`\n$ ${shown}`);
    const result = spawnSync(command, args, { cwd, stdio: "inherit", shell: npmShell });
    if (result.status !== 0) {
        throw new Error(`${shown} failed with exit ${result.status ?? "signal"}`);
    }
}
function parseArgs(argv) {
    const opts = {
        dryRun: false,
        access: "public",
        tag: null,
        otp: null,
        skipTests: false,
        skipSmoke: false,
    };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === "--dry-run")
            opts.dryRun = true;
        else if (arg === "--skip-tests")
            opts.skipTests = true;
        else if (arg === "--skip-smoke")
            opts.skipSmoke = true;
        else if (arg === "--access")
            opts.access = argv[++i];
        else if (arg === "--tag")
            opts.tag = argv[++i];
        else if (arg === "--otp")
            opts.otp = argv[++i];
        else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }
    return opts;
}
function publishArgs(opts) {
    const args = ["publish", "--access", opts.access, "--ignore-scripts"];
    if (opts.tag)
        args.push("--tag", opts.tag);
    if (opts.otp)
        args.push("--otp", opts.otp);
    if (opts.dryRun)
        args.push("--dry-run");
    return args;
}
export function main(argv = process.argv.slice(2)) {
    if (process.env.npm_command === "publish" && process.env.npm_lifecycle_event === "publish") {
        console.log("Skipping scripts.publish during npm publish lifecycle.");
        return;
    }
    const opts = parseArgs(argv);
    const rootPkg = readJson(makePath(rootDir, "package.json"));
    console.log(`Publishing ${rootPkg.name} at ${rootPkg.version}`);
    if (opts.dryRun) {
        console.log("Dry-run mode: npm will build and validate packages without registry writes.");
    }
    if (!opts.skipTests) {
        run("npm", ["test"], rootDir);
    }
    if (!opts.skipSmoke) {
        run("node", ["scripts/out/scripts/smoke-npm-local.js"], rootDir);
    }
    const args = publishArgs(opts);
    run("npm", args, rootDir);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
    try {
        main();
    }
    catch (error) {
        console.error(error.message);
        process.exit(1);
    }
}
//# sourceMappingURL=publish-dual-npm.js.map