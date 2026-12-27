/**
 * Install the npm dependencies aggregated by `scripts/resolve-plugin-deps.js`
 * into the root `node_modules` WITHOUT touching `package.json` or
 * `package-lock.json`.
 *
 * Intended to run from the `postinstall` script of the root
 * `package.json` so that a plain `npm install` on a fresh clone (or
 * after a plugin is added/removed) automatically pulls in every
 * plugin's declared npm deps.
 *
 * Behaviour:
 *   - Reads `plugin-package.json` from the repo root.
 *   - If the file is missing, empty, or has no `dependencies`, exits 0
 *     silently (no plugins declared npm deps — normal state for stock
 *     MMGIS).
 *   - Otherwise invokes
 *     `npm install <pkg@ver> ... --no-save --ignore-scripts`.
 *     `--no-save` keeps `package.json` and `package-lock.json` unchanged.
 *     The lockfile is still read, so the root deps stay at their locked
 *     versions (`--no-package-lock` would re-resolve the whole tree).
 *     `--ignore-scripts` prevents re-entering this postinstall (and
 *     also skips the lifecycle scripts of the installed packages,
 *     matching the Dockerfile's behaviour).
 *
 * This script is safe to run repeatedly: re-installing the same
 * versions is a no-op for npm.
 */

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const semver = require("semver");

const REPO_ROOT = path.resolve(__dirname, "..");
const MANIFEST = path.join(REPO_ROOT, "plugin-package.json");

function done(msg) {
    if (msg) console.log(msg);
    process.exit(0);
}

if (!fs.existsSync(MANIFEST)) {
    done(
        "[install-plugin-deps] plugin-package.json not found — skipping. " +
            "Run `node scripts/resolve-plugin-deps.js` first if you have " +
            "plugin tools that declare dependencies."
    );
}

let manifest;
try {
    manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
} catch (err) {
    console.error(
        "[install-plugin-deps] Failed to parse plugin-package.json:",
        err.message
    );
    // Don't fail the parent `npm install` — the user can re-run
    // `scripts/resolve-plugin-deps.js` to regenerate the file.
    process.exit(0);
}

const deps = (manifest && manifest.dependencies) || {};
const entries = Object.entries(deps);

if (entries.length === 0) {
    done("[install-plugin-deps] No plugin npm dependencies to install.");
}

// Skip plugin deps already declared (with the same version specifier)
// in the root package.json. This avoids churning the dependency tree
// for transitional cases where a tool's deps are mirrored in both
// places.
const ROOT_PKG = path.join(REPO_ROOT, "package.json");
let rootDeps = {};
let rootOverrides = [];
try {
    const rootPkg = JSON.parse(fs.readFileSync(ROOT_PKG, "utf8"));
    rootDeps = Object.assign(
        {},
        rootPkg.dependencies || {},
        rootPkg.devDependencies || {},
        rootPkg.optionalDependencies || {}
    );
    // Collect root overrides. Keys may be bare names like "ajv" or versioned
    // selectors like "ajv@^8" / "@scope/pkg@^1" — split at the last "@" so
    // the range (if any) is kept and scoped names stay intact.
    for (const [key, value] of Object.entries(rootPkg.overrides || {})) {
        const at = key.lastIndexOf("@");
        const range = at > 0 ? key.slice(at + 1) : "*";
        rootOverrides.push({
            key,
            name: at > 0 ? key.slice(0, at) : key,
            range,
            value:
                typeof value === "string" ? value : (value && value["."]) || range,
        });
    }
} catch {
    // Fall through with empty rootDeps — we'll install everything.
}

// Find the root override npm would apply to `name@version` as a direct dep.
// A bare-name override applies to every request; a versioned one only when
// its range intersects the requested range (same rule npm uses). Specifiers
// that are not semver ranges (tags, git, file) can't be compared, so the
// override is assumed to apply.
function findOverride(name, version) {
    return rootOverrides.find((o) => {
        if (o.name !== name) return false;
        if (o.range === "*") return true;
        if (!semver.validRange(version) || !semver.validRange(o.range))
            return true;
        return semver.intersects(version, o.range);
    });
}

const overridden = [];
const filtered = entries.filter(([name, version]) => {
    // Skip if already a direct dep with the same specifier.
    if (rootDeps[name] === version) return false;
    // Skip if a root override applies to this request and would change it —
    // npm refuses to install a direct dep that conflicts with an override
    // (EOVERRIDE). An override whose value is the requested specifier is fine.
    const override = findOverride(name, version);
    if (override && override.value !== version) {
        overridden.push({ name, version, override });
        return false;
    }
    return true;
});
for (const { name, version, override } of overridden) {
    console.warn(
        `[install-plugin-deps] WARNING: not installing plugin npm dependency ` +
            `${name}@${version} — the root package.json override ` +
            `"${override.key}": "${override.value}" applies to it. ` +
            `Declare "${override.value}" in the plugin to have it installed.`
    );
}
const skipped = entries.length - filtered.length - overridden.length;

if (filtered.length === 0 && overridden.length > 0) {
    done("[install-plugin-deps] No other plugin npm dependencies to install.");
}

if (filtered.length === 0) {
    done(
        `[install-plugin-deps] All ${entries.length} plugin npm dependenc${
            entries.length === 1 ? "y is" : "ies are"
        } already satisfied by the root package.json — nothing to do.`
    );
}

if (skipped > 0) {
    console.log(
        `[install-plugin-deps] ${skipped} plugin npm dependenc${
            skipped === 1 ? "y" : "ies"
        } already satisfied by the root package.json; skipping ${
            skipped === 1 ? "it" : "them"
        }.`
    );
}

const specs = filtered.map(([name, version]) => `${name}@${version}`);
console.log(
    `[install-plugin-deps] Installing ${specs.length} plugin npm dependenc${
        specs.length === 1 ? "y" : "ies"
    }:`
);
for (const spec of specs) console.log("  -", spec);

const isWindows = process.platform === "win32";
const npmCmd = isWindows ? "npm.cmd" : "npm";
const result = spawnSync(
    npmCmd,
    [
        "install",
        "--no-save",
        "--ignore-scripts",
        // With shell:true, cmd.exe drops an unquoted "^" — npm would get
        // "ajv@8.18.0" for "ajv@^8.18.0" and fail with EOVERRIDE.
        ...(isWindows ? specs.map((spec) => `"${spec}"`) : specs),
    ],
    {
        stdio: "inherit",
        cwd: REPO_ROOT,
        // Forward inherited env. No special vars needed because
        // --ignore-scripts already prevents the inner install from
        // re-entering postinstall.
        env: process.env,
        // On Windows, .cmd files require shell:true to be invocable via spawnSync.
        shell: isWindows,
    }
);

if (result.error) {
    console.error("[install-plugin-deps] npm install failed:", result.error);
    process.exit(1);
}
process.exit(result.status || 0);
