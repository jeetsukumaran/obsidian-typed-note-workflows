import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";

const readJson = async path => JSON.parse(await readFile(path, "utf8"));
const [manifest, pkg, versions] = await Promise.all([
    readJson("manifest.json"), readJson("package.json"), readJson("versions.json"),
]);
assert.match(manifest.version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
assert.equal(pkg.version, manifest.version, "Package and manifest versions must agree");
assert.equal(versions[manifest.version], manifest.minAppVersion, "Minimum app versions must agree");
if (process.env.GITHUB_REF_TYPE === "tag") {
    assert.equal(process.env.GITHUB_REF_NAME, manifest.version, "Release tag must match the manifest without a v prefix");
}
assert.equal(manifest.id, "typed-note-workflows");
assert.equal(manifest.isDesktopOnly, false);
for (const file of ["main.js", "manifest.json", "styles.css", "README.md", "LICENSE"]) {
    assert.ok((await stat(file)).size > 0, `${file} must not be empty`);
}
const bundle = await readFile("main.js", "utf8");
for (const license of ["Copyright (c) 2025 Jeet Sukumaran", "Copyright (c) 2016 Jun Yang", "Copyright (c) 2026 mathieu"]) {
    assert.ok(bundle.includes(license), `Missing bundled license: ${license}`);
}
// Browser builds may only import the Obsidian host. Node/Electron imports would
// contradict the mobile-compatible manifest and require another review.
for (const match of bundle.matchAll(/\brequire\(["']([^"']+)["']\)/g)) {
    assert.equal(match[1], "obsidian", `Unexpected runtime import: ${match[1]}`);
}
console.log(`Release ${manifest.version}: metadata, assets, licenses, and runtime imports verified.`);
