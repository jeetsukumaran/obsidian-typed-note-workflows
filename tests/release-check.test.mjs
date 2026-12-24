import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const script = fileURLToPath(new URL("../scripts/check-release.mjs", import.meta.url));
const files = {
    "main.js": "Copyright (c) 2025 Jeet Sukumaran\nCopyright (c) 2016 Jun Yang\nCopyright (c) 2026 mathieu\nrequire('obsidian');",
    "manifest.json": JSON.stringify({ id: "typed-note-workflows", version: "0.1.1", minAppVersion: "1.13.0", isDesktopOnly: false }),
    "styles.css": ".plugin { color: inherit; }",
};

test("GitHub release verification rejects missing notes, assets, and mismatched downloads", async t => {
    const directory = await mkdtemp(join(tmpdir(), "typed-note-release-test-"));
    t.after(() => rm(directory, { recursive: true, force: true }));
    await mkdir(join(directory, "bin"));
    await mkdir(join(directory, "release-notes"));
    await Promise.all(Object.entries({ ...files,
        "package.json": JSON.stringify({ version: "0.1.1" }),
        "versions.json": JSON.stringify({ "0.1.1": "1.13.0" }),
        "release-notes/0.1.1.md": "Review fixes",
        "README.md": "Plugin documentation", LICENSE: "License",
    }).map(([name, content]) => writeFile(join(directory, name), content)));
    const gh = join(directory, "bin", "gh");
    await writeFile(gh, `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const fixture = JSON.parse(fs.readFileSync(process.env.RELEASE_FIXTURE, "utf8"));
if (process.argv[3] === "view") process.stdout.write(JSON.stringify(fixture.release));
else if (process.argv[3] === "download") {
    const directory = process.argv[process.argv.indexOf("--dir") + 1];
    for (const [name, content] of Object.entries(fixture.files)) fs.writeFileSync(path.join(directory, name), content);
} else process.exit(2);
`);
    await chmod(gh, 0o755);
    const release = { tagName: "0.1.1", isDraft: false, body: "Review fixes", url: "https://example.test/releases/0.1.1",
        assets: Object.entries(files).map(([name, content]) => ({ name, size: Buffer.byteLength(content) })) };
    const fixturePath = join(directory, "fixture.json");
    const check = async (releaseData = release, downloads = files, flags = []) => {
        await writeFile(fixturePath, JSON.stringify({ release: releaseData, files: downloads }));
        return spawnSync(process.execPath, [script, "--github", ...flags], { cwd: directory, encoding: "utf8",
            env: { ...process.env, RELEASE_FIXTURE: fixturePath, PATH: `${join(directory, "bin")}${delimiter}${process.env.PATH}` } });
    };
    const complete = await check();
    assert.equal(complete.status, 0, complete.stderr);
    for (const name of Object.keys(files)) {
        const missing = await check({ ...release, assets: release.assets.filter(asset => asset.name !== name) });
        assert.notEqual(missing.status, 0);
        assert.ok(missing.stderr.includes(`missing the ${name} asset`));
    }
    assert.match((await check({ ...release, body: " " })).stderr, /must include release notes/);
    assert.match((await check(release, { ...files, "main.js": "wrong build" })).stderr, /differs from the verified local build/);
    assert.match((await check({ ...release, isDraft: true })).stderr, /publication state/);
    assert.equal((await check({ ...release, isDraft: true }, files, ["--draft"])).status, 0);
});
