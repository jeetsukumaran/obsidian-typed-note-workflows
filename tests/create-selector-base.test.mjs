import assert from "node:assert/strict";
import test from "node:test";
import yaml from "js-yaml";
import { designationHost } from "./helpers/designation-host.mjs";

const field = (name, extra = {}) => ({ id: name, name, type: "Input", ...extra });
const runtime = { parseYaml: yaml.load, stringifyYaml: yaml.dump };
const allRows = element => [...element.rows, ...element.children.flatMap(allRows)];
const rows = modal => allRows(modal.contentEl);
const row = (modal, name) => rows(modal).find(row => row.name === name);
const control = (modal, name, index = 0) => row(modal, name)?.controls[index];
const click = (modal, label) => rows(modal).flatMap(row => row.controls).find(control => control.text === label).click();
const base = env => yaml.load(env.created[0].content);
const optionalRows = modal => rows(modal).filter(row => /^(note|file)\./.test(row.description ?? ""));

async function until(check) {
    for (let attempt = 0; attempt < 1000; attempt++) {
        if (check()) return;
        await new Promise(resolve => setImmediate(resolve));
    }
    assert.fail("Expected selector dialog state was not reached");
}

async function open(options = {}) {
    const env = await designationHost({ source: "fileclass", schemas: { project: { fields: [field("title"), field("status")] } }, runtime, ...options });
    const command = env.plugin.commands.get("create-selector-base");
    assert.equal(command?.name, "File type: Create selector Base");
    const completion = command.callback();
    const modal = env.modals.at(-1);
    await until(() => !modal.loading || modal.errorEl.text);
    return { env, modal, completion };
}

async function submit(modal) {
    click(modal, "Create base");
    await until(() => !modal.saving);
}

for (const source of ["none", "fileclass", "metadata-menu"]) {
    test(`${source}: selector defaults create a standard Base and show Fileclass binding settings`, async () => {
        const { env, modal, completion } = await open({ source, providerSettings: { fileClassAlias: "kind", basesFolder: "selectors/" } });
        assert.equal(control(modal, "File type").value, "project");
        assert.ok(optionalRows(modal).length > 10);
        for (const row of optionalRows(modal)) {
            assert.equal(row.controls[0].value, false);
            assert.equal(row.controls[1].disabled, true);
        }
        const path = `${source === "fileclass" ? "selectors/" : ""}selector.project.base`;
        assert.deepEqual(yaml.load(modal.bindingEl.text), {
            baseFile: path, viewName: "Selector", displayColumn: "formula.selector_title",
        });
        await submit(modal); await completion;
        assert.equal(env.created[0].path, path);
        const document = base(env);
        assert.deepEqual(document.filters, { and: [
            'file.ext == "md"', `list(note["${source === "none" ? "fileClass" : "kind"}"]).contains("project")`,
        ] });
        assert.deepEqual(document.formulas, { selector_title: 'if(note["title"].isEmpty(), file.basename, note["title"])' });
        assert.deepEqual(document.properties, { "formula.selector_title": { displayName: "Title" } });
        assert.deepEqual(document.views, [{ type: "table", name: "Selector", order: ["formula.selector_title"], sort: [{ property: "formula.selector_title", direction: "ASC" }] }]);
        assert.deepEqual(env.opened, [path]);
        assert.deepEqual(env.writes, []);
        assert.deepEqual(env.saves, []);
        assert.deepEqual(env.errors, []);
    });
}

test("all schema and file columns support independent aliases, including inherited fields", async () => {
    const { env, modal, completion } = await open({
        schemas: {
            parent: { fields: [field("inherited"), field("excluded")] },
            project: { extends: "parent", excludes: ["excluded"], fields: [field("file.path"), field("details", { type: "Object" }), field("child", { path: "details" })] },
        },
        frontmatter: { fileClass: "project" },
    });
    assert.deepEqual(optionalRows(modal).filter(row => row.description.startsWith("note.")).map(row => row.name), ["inherited", "file.path", "details"]);
    control(modal, "Destination directory").change("custom/deep/");
    control(modal, "Filename").change("People.BASE");
    control(modal, "Title column alias").change('People: "titles"');
    const columns = optionalRows(modal);
    for (const row of columns) {
        row.controls[0].change(true);
        row.controls[1].change(`Alias: ${row.name} # 'quoted'`);
    }
    await submit(modal); await completion;
    const document = base(env);
    assert.equal(env.created[0].path, "custom/deep/People.base");
    assert.deepEqual(env.folders, ["custom", "custom/deep"]);
    assert.deepEqual(document.views[0].order, ["formula.selector_title", ...columns.map(row => row.description)]);
    for (const row of columns) assert.equal(document.properties[row.description].displayName, `Alias: ${row.name} # 'quoted'`);
    assert.equal(document.properties["formula.selector_title"].displayName, 'People: "titles"');
    assert.ok(document.views[0].order.includes("note.file.path"));
    assert.ok(document.views[0].order.includes("file.path"));
});

test("explicit standalone mode ignores Fileclass settings and honors configured property names", async () => {
    const type = `people's "friends"`;
    const { env, modal, completion } = await open({
        settings: { schemaSource: "standalone", propertyNames: { noteType: 'kind"key', title: "display title" } },
        providerSettings: { fileClassAlias: "other", basesFolder: "external" },
        schemas: { [type]: { fields: [] } },
    });
    assert.equal(control(modal, "Destination directory").value, "");
    await submit(modal); await completion;
    assert.equal(base(env).filters.and[1], `list(note[${JSON.stringify('kind"key')}]).contains(${JSON.stringify(type)})`);
    assert.equal(base(env).formulas.selector_title, 'if(note["display title"].isEmpty(), file.basename, note["display title"])');
});

test("Fileclass's resolved schema API supplies column order and does not require the plugin for Base display", async () => {
    const calls = [];
    const { env, modal, completion } = await open({
        providerApi: { getSchema: async name => { calls.push(name); return { fields: [field("status"), field("title")] }; } },
    });
    assert.deepEqual(optionalRows(modal).slice(0, 2).map(row => row.name), ["status", "title"]);
    await submit(modal); await completion;
    assert.deepEqual(calls, ["project", "project"]);
    assert.equal(base(env).views[0].type, "table");
});

test("changing type refreshes columns and the default filename but preserves an edited destination", async () => {
    const { env, modal, completion } = await open({
        schemas: { alpha: { fields: [field("first")] }, beta: { fields: [field("second")] } },
    });
    control(modal, "first").change(true);
    control(modal, "File type").change("beta");
    await until(() => !modal.loading);
    assert.equal(control(modal, "Filename").value, "selector.beta.base");
    assert.equal(control(modal, "first"), undefined);
    assert.equal(control(modal, "second").value, false);
    control(modal, "Filename").change("chosen");
    control(modal, "Destination directory").change("custom");
    control(modal, "File type").change("alpha");
    await until(() => !modal.loading);
    assert.equal(control(modal, "Filename").value, "chosen");
    assert.equal(control(modal, "Destination directory").value, "custom");
    await submit(modal); await completion;
    assert.equal(env.created[0].path, "custom/chosen.base");
    assert.equal(base(env).filters.and[1], 'list(note["fileClass"]).contains("alpha")');
});

test("late schema responses cannot replace the selected type's columns", async () => {
    let release;
    const env = await designationHost({ source: "fileclass", runtime,
        schemas: { alpha: { fields: [field("first")] }, beta: { fields: [field("second")] } },
        providerApi: { getSchema: name => name === "alpha" ? new Promise(resolve => { release = resolve; }) : Promise.resolve({ fields: [field("second")] }) },
    });
    const completion = env.plugin.commands.get("create-selector-base").callback();
    const modal = env.modals.at(-1);
    control(modal, "File type").change("beta");
    await until(() => !modal.loading);
    release({ fields: [field("first")] });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(control(modal, "first"), undefined);
    assert.equal(control(modal, "second").value, false);
    await submit(modal); await completion;
    assert.equal(base(env).filters.and[1], 'list(note["fileClass"]).contains("beta")');
});

for (const [name, folder, filename, pattern] of [
    ["collision", "", "occupied", /File already exists/],
    ["traversal", "../outside", "chosen", /vault-relative/],
    ["absolute folder", "/outside", "chosen", /vault-relative/],
    ["invalid folder", "bad:folder", "chosen", /vault-relative/],
    ["blocked parent", "occupied.base/deep", "chosen", /file blocks/],
    ["empty filename", "", "", /Enter a filename/],
    ["filename traversal", "", "../chosen", /without folders/],
    ["extension only", "", ".base", /Enter a filename/],
]) test(`${name} preserves the dialog and writes nothing`, async () => {
    const { env, modal, completion } = await open({ extraFiles: { "occupied.base": "original" } });
    control(modal, "Destination directory").change(folder);
    control(modal, "Filename").change(filename);
    control(modal, "status").change(true);
    control(modal, "status", 1).change("Keep alias");
    await submit(modal);
    assert.match(modal.errorEl.text, pattern);
    assert.equal(control(modal, "status", 1).value, "Keep alias");
    assert.deepEqual(env.created, []);
    assert.deepEqual(env.folders, []);
    control(modal, "Destination directory").change("");
    control(modal, "Filename").change("corrected");
    await submit(modal); await completion;
    assert.equal(env.created[0].path, "corrected.base");
    assert.equal(base(env).properties["note.status"].displayName, "Keep alias");
});

test("cancellation and write failures do not change schemas or lose column choices", async () => {
    const { env, modal, completion } = await open({ failure: "create" });
    control(modal, "status").change(true);
    await submit(modal);
    assert.match(modal.errorEl.text, /Create failed/);
    assert.equal(control(modal, "status").value, true);
    click(modal, "Cancel"); await completion;
    assert.deepEqual(env.created, []);
    assert.deepEqual(env.writes, []);
    assert.deepEqual(env.opened, []);
});

test("removed schema columns require a reload before saving", async () => {
    const schemas = { project: { fields: [field("status")] } };
    const { env, modal, completion } = await open({ schemas });
    control(modal, "status").change(true);
    schemas.project.fields = [];
    await submit(modal);
    assert.match(modal.errorEl.text, /Schema column no longer available/);
    assert.deepEqual(env.created, []);
    click(modal, "Reload columns");
    await until(() => !modal.loading);
    assert.equal(control(modal, "status"), undefined);
    await submit(modal); await completion;
});

test("incomplete schemas block creation and can be reloaded after repair", async () => {
    const schemas = { project: { extends: "missing", fields: [] } };
    const { env, modal, completion } = await open({ schemas });
    assert.ok(modal.loading);
    assert.match(modal.errorEl.text, /missing/i);
    assert.equal(modal.createButton.disabled, true);
    delete schemas.project.extends;
    click(modal, "Reload columns");
    await until(() => !modal.loading);
    await submit(modal); await completion;
    assert.equal(env.created.length, 1);
});

test("empty schema folders report the existing discovery notice", async () => {
    const env = await designationHost({ source: "none", schemas: {}, runtime });
    await env.plugin.commands.get("create-selector-base").callback();
    assert.deepEqual(env.modals, []);
    assert.match(env.notices.at(-1), /No note types found/);
});
