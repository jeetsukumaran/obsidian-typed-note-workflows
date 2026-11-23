import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { designationHost } from "./helpers/designation-host.mjs";

const metadata = { fileClass: "project", title: "New title", created: "2024-01-02T03:04:00", keep: ["Existing value"] };
const rename = env => env.plugin.commands.get("rename-typed-note-file").callback();
const control = (modal, name) => modal.contentEl.rows.find(row => row.name === name).controls[0];
const click = (modal, text) => modal.contentEl.rows.flatMap(row => row.controls).find(button => button.text === text).click();
const row = (modal, name) => modal.contentEl.rows.find(row => row.name === name);

function startBulk(env, values = {}) {
    const completion = env.plugin.commands.get("bulk-rename-typed-note-files").callback();
    const modal = env.modals.at(-1);
    assert.ok(modal instanceof env.classes.BulkRenameFilesModal);
    assert.equal(control(modal, "Directory").value, "");
    assert.equal(control(modal, "Recursive").value, true);
    for (const [name, value] of Object.entries(values)) control(modal, name).change(value);
    click(modal, "Update names");
    return completion;
}

test("reshelving can preserve an exact filename without a title or valid filename rules", async () => {
    const original = { ...metadata, title: "" };
    const env = await designationHost({ frontmatter: original, path: "inbox/Keep.This-name.qmd",
        settings: { filenameMappings: [["[", "invalid"]] },
    });
    await env.reshelve(false);
    assert.equal(env.file.path, "content/project/Keep.This-name.qmd");
    assert.deepEqual(env.frontmatter, original);
    assert.equal(env.modals.length, 1, "No title prompt is needed when filenames are preserved");
    assert.equal(env.writes.length, 0);
    assert.equal(env.errors.length, 0);
});

test("preserving a filename still rejects destination collisions", async () => {
    const env = await designationHost({ frontmatter: metadata, path: "inbox/keep.md", collision: "content/project/keep.md" });
    await env.reshelve(false);
    assert.equal(env.file.path, "inbox/keep.md");
    assert.equal(env.renames.length, 0);
    assert.equal(env.writes.length, 0);
    assert.match(env.notices.at(-1), /Destination already exists/);
});

for (const close of [false, true]) {
    test(`cancelling reshelve options leaves the note unchanged (${close ? "close" : "button"})`, async () => {
        const env = await designationHost({ frontmatter: metadata });
        const completion = env.plugin.commands.get("reshelve-typed-note").callback();
        const modal = env.modals.at(-1);
        assert.equal(control(modal, "Rename file").value, true);
        if (close) modal.close(); else click(modal, "Cancel");
        await completion;
        assert.equal(env.renames.length, 0);
        assert.equal(env.writes.length, 0);
        assert.equal(env.folders.length, 0);
    });
}

for (const autoRename of [true, false]) {
    test(`vault curation submits its filename choice (${autoRename})`, async () => {
        const env = await designationHost({ frontmatter: autoRename ? metadata : { ...metadata, title: "" }, path: "inbox/keep.md" });
        const completion = env.plugin.commands.get("curate-vault").callback();
        const modal = env.modals.at(-1);
        const renameName = "Rename files when reshelving";
        assert.equal(control(modal, renameName).value, true);
        assert.equal(row(modal, renameName).disabled, true);
        control(modal, "Add missing schema properties").change(false);
        control(modal, "Purge properties outside schema").change("never");
        control(modal, "Directory").change("inbox");
        control(modal, "Reshelve files").change(true);
        assert.equal(row(modal, renameName).disabled, false);
        control(modal, renameName).change(autoRename);
        click(modal, "Run");
        await completion;
        assert.equal(env.file.path, autoRename ? "content/project/20240102T0304--New title.md" : "content/project/keep.md");
        assert.equal(env.modals.length, 1);
        assert.equal(env.writes.length, 0);
        assert.match(env.notices.at(-1), /reshelved 1/);
    });

    test(`bulk designation submits its filename choice (${autoRename})`, async () => {
        const env = await designationHost({ frontmatter: { ...metadata, fileClass: "old", title: autoRename ? "New title" : "" }, path: "inbox/keep.md" });
        env.classes.BulkDesignatePreviewModal.prototype.openAndGetValue = async () => ({ selectedFiles: [env.file] });
        const completion = env.plugin.commands.get("bulk-assign-note-type").callback();
        const modal = env.modals.at(-1);
        const renameName = "Rename files when reshelving";
        assert.equal(control(modal, renameName).value, true);
        control(modal, "Reshelve files").change(false);
        assert.equal(row(modal, renameName).disabled, true);
        control(modal, "Reshelve files").change(true);
        assert.equal(row(modal, renameName).disabled, false);
        control(modal, renameName).change(autoRename);
        control(modal, "Note type").change("project");
        control(modal, "Clean properties").change(false);
        control(modal, "Sort properties").change(false);
        click(modal, "Preview →");
        await completion;
        assert.equal(env.frontmatter.fileClass, "project");
        assert.equal(env.file.path, autoRename ? "content/project/20240102T0304--New title.md" : "content/project/keep.md");
        assert.equal(env.modals.length, 1, "Preserving names must not prompt for a missing title");
        assert.equal(env.errors.length, 0);
    });
}

for (const path of ["inbox/old.md", "inbox/nested/old.qmd", "old.md"]) {
    test(`standalone rename applies filename rules while keeping the folder and extension: ${path}`, async () => {
        const original = { ...metadata, heading: "Changed: title", author: "Author" };
        const env = await designationHost({ frontmatter: original, cachedFrontmatter: { title: "Stale" }, path, settings: {
            propertyNames: { title: "heading" }, filenameMappings: [["^project$", "{{ author }}--{{ title }}"]],
            pathMappings: [["[", "invalid folder rule"]],
        } });
        await rename(env);
        const expected = path.replace(/old(?=\.(md|qmd)$)/, "Author--Changed title");
        assert.equal(env.file.path, expected);
        assert.deepEqual(env.frontmatter, original);
        assert.equal(env.folders.length, 0);
        assert.equal(env.writes.length, 0);
        assert.equal(env.errors.length, 0);
        await rename(env);
        assert.equal(env.renames.length, 1, "Repeating the operation must be a no-op");
        assert.match(env.notices.at(-1), /already matches/);
    });
}

test("standalone rename uses contextual note types and current date precedence", async () => {
    const env = await designationHost({ path: "inbox/20200101T0000--old.md", frontmatter: { ...metadata, fileClass: undefined, tags: ["project"] },
        source: "fileclass", schemas: { project: { fields: [], mapWithTag: true } },
        settings: { filenameMappings: [["^project$", "project--{{ date }}--{{ title }}"]] },
    });
    await rename(env);
    assert.equal(env.file.path, "inbox/project--20240102T0304--New title.md");
});

for (const action of ["save", "cancel", "write failure", "concurrent edit"]) {
    test(`standalone rename handles a missing title: ${action}`, async () => {
        const original = { fileClass: "project", created: metadata.created };
        const env = await designationHost({ path: "inbox/old.qmd", frontmatter: original, failure: action === "write failure" ? "write" : undefined });
        const completion = rename(env);
        await setImmediate();
        const modal = env.modals.at(-1);
        assert.ok(modal instanceof env.classes.InputModal);
        const input = modal.contentEl.rows.flatMap(row => row.controls).find(control => control.inputEl);
        assert.equal(input.value, "old");
        input.inputEl.value = "Entered title";
        assert.equal(env.renames.length, 0);
        if (action === "concurrent edit") env.changeFrontmatter({ ...original, title: "Concurrent title" });
        click(modal, action === "cancel" ? "Cancel" : "OK");
        await completion;
        assert.equal(env.file.path, action === "save" ? "inbox/20240102T0304--Entered title.qmd" : "inbox/old.qmd");
        assert.deepEqual(env.frontmatter, action === "save" ? { ...original, title: "Entered title" }
            : action === "concurrent edit" ? { ...original, title: "Concurrent title" } : original);
        assert.equal(env.writes.length, action === "save" ? 1 : 0);
        if (action === "write failure") assert.equal(env.renames.length, 2, "Failed title writes roll the rename back");
        if (action === "concurrent edit") assert.match(env.notices.at(-1), /note changed/);
    });
}

test("standalone rename rejects collisions and reports rename failures", async () => {
    for (const options of [{ collision: "inbox/20240102T0304--New title.md" }, { failure: "rename" }]) {
        const env = await designationHost({ frontmatter: metadata, path: "inbox/old.md", ...options });
        await rename(env);
        assert.equal(env.file.path, "inbox/old.md");
        assert.equal(env.writes.length, 0);
        assert.equal(env.renames.length, 0);
        assert.match(env.notices.at(-1), /Could not update name/);
    }
});

test("standalone rename requires an active Markdown or Quarto note", async () => {
    for (const options of [{ active: false }, { path: "picture.png" }]) {
        const env = await designationHost(options);
        await rename(env);
        assert.equal(env.modals.length, 0);
        assert.equal(env.renames.length, 0);
        assert.equal(env.notices.length, 1);
    }
});

/** Add a real folder tree and several titled notes to the host for scope and continuation checks. */
async function bulkHost(options = {}) {
    const env = await designationHost({ frontmatter: metadata, path: "inbox/old.md", settings: { filenameMappings: [["^.*$", "{{ title }}"]] }, ...options });
    const File = env.file.constructor;
    const Folder = env.app.vault.getRoot().constructor;
    const files = [env.file, ...["inbox/sub/child.qmd", "inbox/skip.md", "outside/other.md", "inbox/image.png"].map(path => new File(path))];
    const root = new Folder("");
    const entries = new Map([["", root]]);
    for (const file of files) {
        let folder = root;
        let parentPath = "";
        for (const name of file.path.split("/").slice(0, -1)) {
            parentPath = parentPath ? `${parentPath}/${name}` : name;
            if (!entries.has(parentPath)) {
                const child = new Folder(parentPath);
                entries.set(parentPath, child);
                folder.children.push(child);
            }
            folder = entries.get(parentPath);
        }
        folder.children.push(file);
    }
    const getAbstract = env.app.vault.getAbstractFileByPath;
    const read = env.app.vault.read;
    const renameFile = env.app.fileManager.renameFile;
    env.app.vault.getRoot = () => root;
    env.app.vault.getAllFolders = () => [...entries.values()];
    env.app.vault.getAbstractFileByPath = path => files.find(file => file.path === path) ?? entries.get(path) ?? getAbstract(path);
    env.app.vault.read = file => file === env.file ? read(file) : Promise.resolve(`---\n${JSON.stringify({ ...metadata, title: `Renamed ${file.basename}` })}\n---\nBody`);
    env.app.fileManager.renameFile = async (file, path) => {
        assert.equal(env.app.vault.getAbstractFileByPath(path), null);
        if (file === env.file) return renameFile(file, path);
        env.renames.push(path);
        file.path = path;
    };
    return { ...env, files };
}

for (const recursive of [true, false]) {
    test(`bulk rename respects directory, recursion (${recursive}), include/exclude filters and extensions`, async () => {
        const env = await bulkHost();
        await startBulk(env, { Directory: "inbox", Recursive: recursive, "Include pattern": "^inbox/", "Exclude pattern": "/skip\\.md$" });
        assert.deepEqual(env.renames, recursive ? ["inbox/New title.md", "inbox/sub/Renamed child.qmd"] : ["inbox/New title.md"]);
        assert.equal(env.files[2].path, "inbox/skip.md");
        assert.equal(env.files[3].path, "outside/other.md");
        assert.equal(env.files[4].path, "inbox/image.png");
        assert.equal(env.writes.length, 0);
        assert.equal(env.errors.length, 0);
    });
}

test("bulk rename supports the vault root and reports unchanged notes", async () => {
    const env = await bulkHost({ frontmatter: { ...metadata, title: "old" } });
    await startBulk(env);
    assert.deepEqual(env.renames, ["inbox/sub/Renamed child.qmd", "inbox/Renamed skip.md", "outside/Renamed other.md"]);
    assert.match(env.notices.at(-1), /Updated 3 name.*unchanged 1/);
});

test("bulk rename reports a collision and continues with other matching files", async () => {
    const env = await bulkHost({ collision: "inbox/New title.md" });
    await startBulk(env, { Directory: "inbox", "Exclude pattern": "skip" });
    assert.equal(env.file.path, "inbox/old.md");
    assert.deepEqual(env.renames, ["inbox/sub/Renamed child.qmd"]);
    assert.match(env.notices.at(-1), /Updated 1 name.*1 error/);
});

test("bulk rename skips a cancelled title prompt and continues with other matching files", async () => {
    const env = await bulkHost({ frontmatter: { ...metadata, title: "" } });
    const completion = startBulk(env, { Directory: "inbox", "Exclude pattern": "skip" });
    await setImmediate();
    const prompt = env.modals.at(-1);
    assert.ok(prompt instanceof env.classes.InputModal);
    click(prompt, "Cancel");
    await completion;
    assert.equal(env.file.path, "inbox/old.md");
    assert.deepEqual(env.renames, ["inbox/sub/Renamed child.qmd"]);
    assert.match(env.notices.at(-1), /Updated 1 name.*skipped 1/);
});

for (const values of [{ "Include pattern": "[" }, { "Exclude pattern": "[" }, { Directory: "missing" }, { "Include pattern": "no-match" }]) {
    test(`invalid or empty bulk scope performs no writes: ${JSON.stringify(values)}`, async () => {
        const env = await bulkHost();
        await startBulk(env, values);
        assert.equal(env.renames.length, 0);
        assert.equal(env.writes.length, 0);
        assert.match(env.notices.at(-1), /Invalid regex|No files matched/);
    });
}

test("cancelling the bulk rename dialog performs no writes", async () => {
    const env = await bulkHost();
    const completion = env.plugin.commands.get("bulk-rename-typed-note-files").callback();
    click(env.modals.at(-1), "Cancel");
    await completion;
    assert.equal(env.renames.length, 0);
    assert.equal(env.writes.length, 0);
    assert.equal(env.notices.length, 0);
});
