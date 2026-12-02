import assert from "node:assert/strict";
import test from "node:test";
import { designationHost } from "./helpers/designation-host.mjs";
import { openFileMenu } from "./helpers/file-menu.mjs";

const row = (modal, name) => modal.contentEl.rows.find(row => row.name === name);
const control = (modal, name) => row(modal, name).controls[0];
const button = (modal, text) => modal.contentEl.rows.flatMap(row => row.controls).find(button => button.text === text);
const schema = env => JSON.parse(env.created.at(-1).content.split("---\n")[1]);

async function open(options = {}) {
    const env = await designationHost(options);
    const command = env.plugin.commands.get("create-note-type");
    assert.equal(command.name, "Note type: Create new note type");
    const completion = command.callback();
    return { ...env, env, completion, modal: env.modals.at(-1) };
}

for (const source of ["none", "fileclass"]) {
    for (const defaults of [false, true]) {
        test(`${source}: creates the first type with defaults ${defaults ? "on" : "off"} in the selected folder`, async () => {
            const { env, completion, modal } = await open({ source, schemas: {}, active: false,
                settings: { noteTypesPath: null, noteTypesPathFallback: "system/types" }, providerSettings: { classFilesPath: "classes/" } });
            assert.equal(control(modal, "Create default fields").value, true);
            assert.equal(control(modal, "Copy fields from existing type").value, false);
            assert.equal(control(modal, "Copy fields from existing type").disabled, true);
            assert.equal(row(modal, "Existing type").disabled, true);
            assert.equal(button(modal, "Create note type").disabled, true);
            control(modal, "Name").change(" My new type ");
            control(modal, "Create default fields").change(defaults);
            assert.deepEqual(env.notices, []);
            await button(modal, "Create note type").click();
            await completion;
            const path = `${source === "none" ? "system/types" : "classes"}/My new type.md`;
            assert.deepEqual(env.opened, [path]);
            assert.equal(env.created.length, 1);
            assert.equal(env.created[0].path, path);
            assert.deepEqual(schema(env).fieldsOrder, defaults ? ["title"] : []);
            assert.equal(schema(env).fields.length, defaults ? 1 : 0);
            if (defaults) {
                const field = schema(env).fields[0];
                assert.deepEqual({ ...field, id: "generated" }, { name: "title", type: "Input", id: "generated", path: "", options: {} });
                assert.match(field.id, /^[a-zA-Z0-9]{6}$/);
            }
            assert.equal(env.writes.length, 0, "Creation uses a single complete file write");
            assert.deepEqual(env.errors, []);
        });
    }
}

test("explicit folder overrides and nested names are respected and become menu choices", async () => {
    const { env, completion, modal } = await open({ source: "fileclass", settings: { noteTypesPath: "custom/types" } });
    control(modal, "Name").change("Research/Book");
    await button(modal, "Create note type").click();
    await completion;
    assert.equal(env.created[0].path, "custom/types/Research/Book.md");
    assert.ok(openFileMenu(env, env.file).noteTypes.some(item => item.title === "Research/Book"));
});

test("cancellation leaves the vault and settings untouched", async () => {
    const { env, completion, modal } = await open();
    control(modal, "Name").change("cancelled");
    control(modal, "Copy fields from existing type").change(true);
    control(modal, "Existing type").change("project");
    button(modal, "Cancel").click();
    await completion;
    assert.deepEqual(env.created, []);
    assert.deepEqual(env.folders, []);
    assert.deepEqual(env.saves, []);
});

test("invalid, occupied, and case-insensitive duplicate names cannot create a type", async () => {
    const { env, completion, modal } = await open({ extraFiles: { "types/blocked": "File" } });
    for (const name of ["", " ", "project", "Project", "bad.md", "../escape", "/absolute", "a/../b", "a//b", "CON", "bad:name", "blocked/type"]) {
        control(modal, "Name").change(name);
        assert.equal(button(modal, "Create note type").disabled, true, name);
    }
    assert.equal(env.created.length, 0);
    button(modal, "Cancel").click();
    await completion;
});

for (const defaults of [false, true]) {
    test(`copied fields preserve options, nesting, and order with fresh IDs (defaults: ${defaults})`, async () => {
        const source = { extends: "ignored-parent", mapWithTag: true, icon: "book", fieldsOrder: ["title-id", "object-id", "last-id"], fields: [
            { name: "last", type: "Select", id: "last-id", options: ["one", "two"] },
            { name: "title", type: "MultiInput", id: "title-id", options: { multiline: true }, required: true },
            { name: "details", type: "Object", id: "object-id", path: "", options: {} },
            { name: "child", type: "ObjectList", id: "child-id", path: "object-id", options: {} },
            { name: "number", type: "Number", id: "number-id", path: "object-id____child-id", options: { min: 2 } },
        ] };
        const before = structuredClone(source);
        const { env, completion, modal } = await open({ source: "fileclass", schemas: { source },
            settings: { defaultFieldDefinitions: [{ name: "title", type: "Input" }, { name: "status", type: "Boolean" }] } });
        control(modal, "Name").change("Copy");
        control(modal, "Create default fields").change(defaults);
        assert.equal(row(modal, "Existing type").disabled, true);
        control(modal, "Copy fields from existing type").change(true);
        assert.equal(row(modal, "Existing type").disabled, false);
        assert.equal(button(modal, "Create note type").disabled, true, "An enabled copy needs a source");
        control(modal, "Existing type").change("source");
        await button(modal, "Create note type").click();
        await completion;
        const result = schema(env);
        assert.deepEqual(Object.keys(result), ["fields", "fieldsOrder"]);
        assert.deepEqual(result.fieldsOrder, defaults ? ["title", "status", "details", "last"] : ["title", "details", "last"]);
        assert.deepEqual(source, before);
        assert.equal(result.fields.find(field => field.name === "title").type, "MultiInput");
        assert.equal(result.fields.find(field => field.name === "title").required, true);
        assert.deepEqual(result.fields.find(field => field.name === "last").options, ["one", "two"]);
        const details = result.fields.find(field => field.name === "details");
        const child = result.fields.find(field => field.name === "child");
        assert.equal(child.path, details.id);
        assert.equal(result.fields.find(field => field.name === "number").path, `${details.id}____${child.id}`);
        assert.equal(new Set(result.fields.map(field => field.id)).size, result.fields.length);
        assert.ok(result.fields.every(field => !source.fields.some(old => old.id === field.id)));
        assert.deepEqual(env.errors, []);
    });
}

test("copying reads current source contents instead of stale cached definitions", async () => {
    const { env, completion, modal } = await open({ extraFiles: {
        "types/project.md": '---\n{"fields":[{"name":"fresh","type":"Number"}]}\n---\n',
    } });
    control(modal, "Name").change("Fresh");
    control(modal, "Create default fields").change(false);
    control(modal, "Copy fields from existing type").change(true);
    control(modal, "Existing type").change("project");
    await button(modal, "Create note type").click();
    await completion;
    assert.deepEqual(schema(env).fieldsOrder, ["fresh"]);
});

for (const fields of ["invalid", [{ name: "bad", id: "same" }, { name: "other", id: "same" }],
    [{ name: "bad", type: "Input", path: "missing" }]]) {
    test(`bad source definitions keep the dialog open without creating a partial file: ${JSON.stringify(fields)}`, async () => {
        const { env, completion, modal } = await open({ schemas: { source: { fields } } });
        control(modal, "Name").change("New");
        control(modal, "Copy fields from existing type").change(true);
        control(modal, "Existing type").change("source");
        await button(modal, "Create note type").click();
        assert.equal(env.created.length, 0);
        assert.ok(modal.status.text);
        assert.equal(control(modal, "Name").value, "New");
        control(modal, "Copy fields from existing type").change(false);
        assert.equal(row(modal, "Existing type").disabled, true);
        await button(modal, "Create note type").click();
        await completion;
        assert.deepEqual(schema(env).fieldsOrder, ["title"]);
    });
}

test("invalid defaults can be corrected in settings or omitted without preventing a blank stub", async () => {
    const { env, completion, modal } = await open({ settings: { defaultFieldDefinitions: [{ name: "", type: "Input" }] } });
    control(modal, "Name").change("Blank");
    await button(modal, "Create note type").click();
    assert.equal(env.created.length, 0);
    assert.match(modal.status.text, /default field names/);
    control(modal, "Create default fields").change(false);
    await button(modal, "Create note type").click();
    await completion;
    assert.deepEqual(schema(env), { fields: [], fieldsOrder: [] });
});

test("a failed create retains input and can be retried", async () => {
    const { env, completion, modal } = await open();
    const create = env.app.vault.create;
    env.app.vault.create = async () => { throw new Error("Write failed"); };
    control(modal, "Name").change("Retry");
    await button(modal, "Create note type").click();
    assert.match(modal.status.text, /Write failed/);
    assert.equal(env.created.length, 0);
    env.app.vault.create = create;
    await button(modal, "Create note type").click();
    await completion;
    assert.equal(env.created.length, 1);
});

test("a collision during folder creation is rechecked and never overwritten", async () => {
    const { env, completion, modal } = await open();
    const createFolder = env.app.vault.createFolder;
    env.app.vault.createFolder = async path => {
        await createFolder(path);
        await env.app.vault.create(`${path}/Race.md`, "Existing note");
    };
    control(modal, "Name").change("nested/Race");
    await button(modal, "Create note type").click();
    assert.match(modal.status.text, /already exists/);
    assert.deepEqual(env.created, [{ path: "types/nested/Race.md", content: "Existing note" }]);
    button(modal, "Cancel").click();
    await completion;
});

test("schema source changes invalidate an open creation dialog", async () => {
    const { env, completion, modal } = await open({ source: "fileclass" });
    control(modal, "Name").change("New");
    env.plugin.settings.schemaSource = "standalone";
    await button(modal, "Create note type").click();
    assert.match(modal.status.text, /Reopen/);
    assert.equal(env.created.length, 0);
    button(modal, "Cancel").click();
    await completion;
});

test("default field settings support adding, editing, reordering, deleting, and reload", async () => {
    const env = await designationHost();
    const tab = env.settingTabs[0];
    const page = tab.getSettingDefinitions().find(item => item.name === "Note types");
    const definition = page.items.find(item => item.name === "Default field definitions");
    const list = tab.containerEl.createDiv();
    definition.render({ settingEl: tab.containerEl, controlEl: list });
    const field = index => list.rows.find(row => row.name === `Field ${index + 1}`);
    const action = (index, tooltip) => field(index).controls.find(control => control.tooltip === tooltip).click();
    const add = () => list.rows.flatMap(row => row.controls).find(control => control.text === "Add field").click();
    assert.equal(field(0).controls[0].value, "title");
    assert.equal(field(0).controls.find(control => control.tooltip === "Move field up").disabled, true);
    await add();
    await field(1).controls[0].change("rating");
    await field(1).controls[1].change("Number");
    await action(1, "Move field up");
    assert.deepEqual(env.saved.defaultFieldDefinitions, [{ name: "rating", type: "Number" }, { name: "title", type: "Input" }]);
    await action(0, "Move field down");
    await action(0, "Delete field");
    await env.reload();
    assert.deepEqual(env.plugin.settings.defaultFieldDefinitions, [{ name: "rating", type: "Number" }]);
    const completion = env.plugin.commands.get("create-note-type").callback();
    const modal = env.modals.at(-1);
    control(modal, "Name").change("Rating");
    await button(modal, "Create note type").click();
    await completion;
    assert.deepEqual(schema(env).fields.map(({ name, type }) => ({ name, type })), [{ name: "rating", type: "Number" }]);
});

test("an empty default list stays empty after reload and defaults are not shared", async () => {
    const env = await designationHost();
    env.plugin.settings.defaultFieldDefinitions[0].name = "custom";
    const other = await designationHost();
    assert.deepEqual(other.plugin.settings.defaultFieldDefinitions, [{ name: "title", type: "Input" }]);
    env.plugin.settings.defaultFieldDefinitions = [];
    await env.plugin.saveSettings();
    await env.reload();
    assert.deepEqual(env.plugin.settings.defaultFieldDefinitions, []);
});
