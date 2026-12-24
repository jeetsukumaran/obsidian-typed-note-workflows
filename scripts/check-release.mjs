import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const readJson = async path => JSON.parse(await readFile(path, "utf8"));
const assets = ["main.js", "manifest.json", "styles.css"];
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
assert.ok((await readFile(`release-notes/${manifest.version}.md`, "utf8")).trim(),
    "The version being released must have release notes");
for (const file of [...assets, "README.md", "LICENSE"]) {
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

if (process.argv.includes("--github")) {
    const gh = args => execFileSync("gh", args, { encoding: "utf8" });
    const release = JSON.parse(gh(["release", "view", manifest.version,
        "--json", "tagName,isDraft,body,assets,url"]));
    assert.equal(release.tagName, manifest.version, "GitHub release tag must match the manifest");
    assert.equal(release.isDraft, process.argv.includes("--draft"), "Unexpected GitHub release publication state");
    assert.ok(release.body.trim(), "GitHub release must include release notes");
    for (const name of assets) {
        assert.ok(release.assets.some(asset => asset.name === name && asset.size > 0),
            `GitHub release is missing the ${name} asset`);
    }
    const directory = await mkdtemp(join(tmpdir(), "typed-note-workflows-release-"));
    try {
        gh(["release", "download", manifest.version, "--dir", directory,
            ...assets.flatMap(name => ["--pattern", name])]);
        for (const name of assets) {
            assert.deepEqual(await readFile(join(directory, name)), await readFile(name),
                `GitHub asset ${name} differs from the verified local build`);
        }
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
    console.log(`GitHub release verified: ${release.url}`);
}
