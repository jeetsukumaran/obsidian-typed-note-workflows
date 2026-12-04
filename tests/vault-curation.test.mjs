import assert from "node:assert/strict";
import test from "node:test";
import { designationHost, targetSchema } from "./helpers/designation-host.mjs";

const original = {
    extra: "keep unless purged", fileClass: "project", title: "Keep title", shared: null,
    empty: "", whitespace: "  ", emptyList: [], emptyObject: {}, nullList: [null, ""],
    zero: 0, falseValue: false, nested: { keep: "value" }, list: ["value"],
};
const control = (modal, name) => modal.contentEl.rows.find(row => row.name === name)?.controls[0];
const click = (modal, text) => modal.contentEl.rows.flatMap(row => row.controls).find(button => button.text === text).click();
const open = env => {
    const completion = env.plugin.commands.get("curate-vault").callback();
    return { completion, modal: env.modals.at(-1) };
};
async function curate(env, values = {}) {
    const { completion, modal } = open(env);
    for (const [name, value] of Object.entries(values)) {
        const input = control(modal, name);
        assert.ok(input, `Missing curation control: ${name}`);
        input.change(value);
    }
    click(modal, "Run");
    await completion;
}
const purgeOnly = { "Add missing schema properties": false };
const addOnly = { "Purge properties outside schema": "never" };
const allEmpty = { ...purgeOnly, ...addOnly, "Purge all empty properties": true };

test("bulk properties curation has the requested command name and preserves standard defaults", async () => {
    const env = await designationHost({ frontmatter: original });
    assert.equal(env.plugin.commands.get("curate-vault").name, "Vault: Bulk curate typed note properties");
    const { completion, modal } = open(env);
    assert.equal(modal.contentEl.children.find(child => child.tag === "h2").text, "Bulk curate typed note properties");
    assert.equal(control(modal, "Add missing schema properties").value, true);
    assert.equal(control(modal, "Purge properties outside schema").value, "empty");
    assert.equal(control(modal, "Purge all empty properties").value, false);
    assert.equal(control(modal, "Sort properties").value, false);
    assert.equal(control(modal, "Reshelve files").value, false);
    click(modal, "Run");
    await completion;
    assert.deepEqual(env.frontmatter, {
        extra: original.extra, fileClass: "project", title: "Keep title", shared: null,
        zero: 0, falseValue: false, nested: original.nested, list: original.list, zeta: false, alpha: "",
    });
    assert.match(env.notices.at(-1), /added 2 properties.*purged 5 properties/);
});

for (const extension of ["md", "qmd"]) {
    test(`add-only curation preserves every existing value and its order (${extension})`, async () => {
        const env = await designationHost({ frontmatter: original, cachedFrontmatter: { fileClass: "old" }, path: `inbox/note.${extension}` });
        await curate(env, addOnly);
        assert.deepEqual(env.frontmatter, { ...original, zeta: false, alpha: "" });
        assert.deepEqual(Object.keys(env.frontmatter), [...Object.keys(original), "zeta", "alpha"]);
        assert.equal(env.renames.length, 0);
        assert.equal(env.errors.length, 0);
    });
}

for (const mode of ["empty", "all"]) {
    test(`purge-only curation removes ${mode} outside-schema properties without adding defaults`, async () => {
        const env = await designationHost({ frontmatter: original });
        await curate(env, { ...purgeOnly, "Purge properties outside schema": mode });
        const expected = mode === "all" ? { fileClass: "project", title: "Keep title", shared: null }
            : { extra: original.extra, fileClass: "project", title: "Keep title", shared: null,
                zero: 0, falseValue: false, nested: original.nested, list: original.list };
        assert.deepEqual(env.frontmatter, expected);
        assert.equal(Object.hasOwn(env.frontmatter, "alpha"), false);
        assert.equal(Object.hasOwn(env.frontmatter, "zeta"), false);
        assert.equal(env.renames.length, 0);
    });
}

test("purge-all-empty removes schema properties and empty collections, retaining zero, false, and populated values", async () => {
    const env = await designationHost({ frontmatter: original });
    await curate(env, allEmpty);
    assert.deepEqual(env.frontmatter, {
        extra: original.extra, fileClass: "project", title: "Keep title",
        zero: 0, falseValue: false, nested: original.nested, list: original.list,
    });
    assert.match(env.notices.at(-1), /purged 6 properties/);
});

test("adding and purging together never restore empty properties or replace an existing empty value with a default", async () => {
    const env = await designationHost({ frontmatter: { ...original, zeta: null } });
    await curate(env, { "Purge all empty properties": true });
    assert.deepEqual(env.frontmatter, {
        extra: original.extra, fileClass: "project", title: "Keep title",
        zero: 0, falseValue: false, nested: original.nested, list: original.list,
    });
    assert.equal(Object.hasOwn(env.frontmatter, "alpha"), false, "Empty defaults must not survive the purge");
    assert.equal(Object.hasOwn(env.frontmatter, "zeta"), false, "Only absent original properties receive defaults");
    assert.equal(env.writes.length, 1);
});

test("add, strict purge, all-empty purge, sorting, and reshelving can run together", async () => {
    const env = await designationHost({ frontmatter: original, path: "inbox/keep.qmd" });
    await curate(env, {
        "Purge properties outside schema": "all", "Purge all empty properties": true,
        "Sort properties": true, "Sort mode": "schema", "Reshelve files": true, "Rename files when reshelving": false,
    });
    assert.deepEqual(env.frontmatter, { title: "Keep title", zeta: false, fileClass: "project" });
    assert.deepEqual(Object.keys(env.frontmatter), ["fileClass", "title", "zeta"]);
    assert.equal(env.file.path, "content/project/keep.qmd");
    assert.equal(env.errors.length, 0);
    assert.match(env.notices.at(-1), /sorted 1.*reshelved 1/);
});

test("sort-only curation retains every value without adding or purging properties", async () => {
    const env = await designationHost({ frontmatter: original });
    await curate(env, { ...purgeOnly, ...addOnly, "Sort properties": true, "Sort mode": "alphabetical" });
    assert.deepEqual(env.frontmatter, original);
    assert.deepEqual(Object.keys(env.frontmatter), ["fileClass", ...Object.keys(original).filter(key => key !== "fileClass")
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))]);
});

test("purging protects an empty note-type property and tags that bind a schema", async () => {
    const env = await designationHost({ source: "fileclass", providerSettings: { fileClassAlias: "kind" },
        frontmatter: { kind: "", tags: [], title: "", extra: "remove" }, cachedTags: ["#project"],
        schemas: { project: { ...targetSchema, mapWithTag: true } },
    });
    await curate(env, { ...allEmpty, "Purge properties outside schema": "all" });
    assert.deepEqual(env.frontmatter, { kind: "", tags: [] });
});

test("an incomplete schema prevents deletion of unknown properties even with all purges enabled", async () => {
    const env = await designationHost({ frontmatter: original,
        schemas: { project: { ...targetSchema, extends: "missing-parent" } },
    });
    await curate(env, { ...allEmpty, "Purge properties outside schema": "all" });
    const { shared: _shared, ...expected } = original;
    assert.deepEqual(env.frontmatter, expected);
    assert.ok(env.notices.some(message => /Unknown properties preserved/.test(message)));
});

test("a missing schema cannot authorize purging unknown properties", async () => {
    const env = await designationHost({ frontmatter: { fileClass: "missing", empty: "", keep: "value" } });
    await curate(env, { ...allEmpty, "Purge properties outside schema": "all" });
    assert.deepEqual(env.frontmatter, { fileClass: "missing", empty: "", keep: "value" });
    assert.ok(env.notices.some(message => /Unknown properties preserved/.test(message)));
});

test("purging refuses to overwrite properties edited after the operation was prepared", async () => {
    const env = await designationHost({ frontmatter: original, beforeUpdate: current => ({ ...current, empty: "Written elsewhere" }) });
    await curate(env, allEmpty);
    assert.deepEqual(env.frontmatter, { ...original, empty: "Written elsewhere" });
    assert.equal(env.writes.length, 0);
    assert.match(env.notices.at(-1), /1 error/);
});

test("cancelling or submitting no operations leaves notes untouched", async () => {
    const env = await designationHost({ frontmatter: original });
    const { completion, modal } = open(env);
    control(modal, "Add missing schema properties").change(false);
    control(modal, "Purge properties outside schema").change("never");
    click(modal, "Run");
    assert.ok(modal.contentEl.children.some(child => child.text === "Please enable at least one operation."));
    click(modal, "Cancel");
    await completion;
    assert.deepEqual(env.frontmatter, original);
    assert.equal(env.writes.length, 0);
    assert.equal(env.renames.length, 0);
});

test("the shared cleanup preview and execution agree when empty schema properties are purged", async () => {
    const env = await designationHost({ frontmatter: { fileClass: "project", title: "", zeta: null } });
    const plan = await env.plugin.notePropertiesService.prepareCleanup(env.file, {
        preserveDefinedProperties: false, removeUndefinedProperties: false, addMissingProperties: true, sortMode: "none",
    });
    assert.deepEqual(plan.analysis.toAdd, []);
    assert.deepEqual(plan.analysis.toRemove.map(entry => entry.key), ["title", "zeta"]);
    assert.deepEqual(plan.prepared.properties, { fileClass: "project" });
    assert.deepEqual(plan.stats, { added: [], removed: ["title", "zeta"], preserved: [] });
    await env.plugin.notePropertiesService.applyPreparedEdit(env.file, plan.prepared);
    assert.deepEqual(env.frontmatter, { fileClass: "project" });
});

test("bulk properties options respect folder filters and continue after a failed note", async () => {
    const env = await designationHost({ frontmatter: original, path: "inbox/first.md" });
    const folder = env.app.vault.getAbstractFileByPath("inbox");
    const nested = new folder.constructor("inbox/nested");
    const note = new env.file.constructor("inbox/nested/second.qmd");
    const excluded = new env.file.constructor("inbox/nested/excluded.md");
    const unsupported = new env.file.constructor("inbox/nested/third.txt");
    const outside = new env.file.constructor("elsewhere/outside.md");
    const unmatched = new env.file.constructor("inbox/not-selected.md");
    nested.children.push(note, excluded, unsupported);
    folder.children.push(nested, unmatched);
    env.app.vault.getRoot().children = [folder, outside];
    const records = new Map([env.file, note, excluded, unsupported, outside, unmatched].map(file => [file, { ...original }]));
    const writes = [];
    const read = env.app.vault.read;
    env.app.vault.read = async file => records.has(file) ? `---\n${JSON.stringify(records.get(file))}\n---\nBody` : read(file);
    env.app.fileManager.processFrontMatter = async (file, callback) => {
        if (file === env.file) throw new Error("Write failed");
        const fields = { ...records.get(file) };
        callback(fields);
        records.set(file, fields);
        writes.push(file.path);
    };
    await curate(env, {
        ...allEmpty, "Directory": "inbox", "Recursive": true,
        "Include pattern": "first|second|third|excluded|outside", "Exclude pattern": "excluded",
    });
    assert.deepEqual(writes, [note.path]);
    assert.equal(Object.hasOwn(records.get(note), "shared"), false);
    assert.equal(Object.hasOwn(records.get(note), "zeta"), false);
    for (const file of [env.file, excluded, unsupported, outside, unmatched]) assert.deepEqual(records.get(file), original);
    assert.match(env.notices.at(-1), /Processed 2 file\(s\).*purged 6 properties.*1 error/);
});
