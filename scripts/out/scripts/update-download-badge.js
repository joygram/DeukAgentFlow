#!/usr/bin/env node
import { mkdirSync, writeFileSync } from "fs";
import { dirname } from "path";
import { makePath, toFileUri } from "./cli-utils.js";
// deuk-agent-rule: 배포 중단(1184). 누적 다운로드는 계속 합산한다.
const DEFAULT_PACKAGES = ["deuk-agent-flow", "deuk-agent-rule"];
const DEFAULT_RANGE = "last-month";
const DEFAULT_OUT = "docs/badges/npm-downloads.json";
const DEFAULT_CANONICAL_PACKAGE = "deuk-agent-flow";
function parseArgs(argv) {
    const opts = {
        packages: [...DEFAULT_PACKAGES],
        range: DEFAULT_RANGE,
        out: DEFAULT_OUT,
        canonicalPackage: DEFAULT_CANONICAL_PACKAGE,
    };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === "--packages") {
            opts.packages = argv[++i].split(",").map((name) => name.trim()).filter(Boolean);
        }
        else if (arg === "--range") {
            opts.range = argv[++i];
        }
        else if (arg === "--out") {
            opts.out = argv[++i];
        }
        else if (arg === "--canonical") {
            opts.canonicalPackage = argv[++i];
        }
        else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }
    if (opts.packages.length === 0) {
        throw new Error("--packages must include at least one npm package name");
    }
    return opts;
}
async function fetchDownloads(packageName, range) {
    const url = `https://api.npmjs.org/downloads/point/${encodeURIComponent(range)}/${encodeURIComponent(packageName)}`;
    const res = await fetch(url);
    if (res.status === 404) {
        return { package: packageName, downloads: 0, missing: true };
    }
    if (!res.ok) {
        throw new Error(`npm downloads request failed for ${packageName}: ${res.status} ${res.statusText}`);
    }
    const body = await res.json();
    return {
        package: packageName,
        downloads: Number(body.downloads || 0),
        missing: false,
    };
}
function formatDownloads(value) {
    return new Intl.NumberFormat("en", {
        notation: "compact",
        maximumFractionDigits: value >= 1000 ? 1 : 0,
    }).format(value);
}
export async function buildDownloadsBadge(opts) {
    const canonicalPackage = opts.canonicalPackage || opts.packages[0];
    const packages = await Promise.all(opts.packages.map((name) => fetchDownloads(name, opts.range)));
    const total = packages.reduce((sum, pkg) => sum + pkg.downloads, 0);
    const canonical = packages.find((pkg) => pkg.package === canonicalPackage) || packages[0];
    const aliases = packages.filter((pkg) => pkg.package !== canonical.package);
    const aliasTotal = aliases.reduce((sum, pkg) => sum + pkg.downloads, 0);
    void canonical;
    void aliasTotal;
    void aliases;
    return {
        schemaVersion: 1,
        label: "deuk-flow downloads",
        message: `${formatDownloads(total)}/${opts.range}`,
        color: "2f6fed",
        namedLogo: "npm",
        cacheSeconds: 86400,
    };
}
export async function main(argv = process.argv.slice(2)) {
    const opts = parseArgs(argv);
    const badge = await buildDownloadsBadge(opts);
    const outPath = makePath(process.cwd(), opts.out);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(badge, null, 2) + "\n", "utf8");
    console.log(`Wrote ${opts.out}: ${badge.message}`);
}
if (import.meta.url === toFileUri(process.argv[1])) {
    main().catch((error) => {
        console.error(error.message);
        process.exit(1);
    });
}
//# sourceMappingURL=update-download-badge.js.map