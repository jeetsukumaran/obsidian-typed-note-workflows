import assert from "node:assert/strict";
import test from "node:test";
import { parseYaml, stringifyYaml } from "./helpers/yaml.mjs";
import { designationHost } from "./helpers/designation-host.mjs";

const runtime = { parseYaml, stringifyYaml };
const host = options => designationHost({ source: "none", runtime,
    schemas: { project: { fields: [{ name: "status", type: "Input" }] } }, ...options });
const control = (modal, name) => modal.contentEl.rows.find(row => row.name === name).controls[0];
const click = (modal, text) => modal.contentEl.rows.flatMap(row => row.controls).find(control => control.text === text).click();

async function open(env) {
    env.classes.StringSuggesterModal.prototype.openAndGetValue = async () => "project";
    const command = env.plugin.commands.get("create-typed-note-base");
    assert.equal(command?.name, "Note type: Create Base");
    const completion = command.callback();
    for (let attempt = 0; attempt < 1000 && !env.modals.length; attempt++) {
        await new Promise(resolve => setImmediate(resolve));
    }
    assert.equal(env.modals.length, 1);
    return { modal: env.modals[0], completion };
}

test("Create Base uses the Bases defaults and generates a schema-aware table", async () => {
    const env = await host();
    const { modal, completion } = await open(env);
    assert.equal(modal.contentEl.children[0].text, "Create typed note base");
    assert.equal(control(modal, "Base directory").value, "Bases/");
    assert.equal(control(modal, "Base filename").value, "project.base");
    click(modal, "Create");
    await completion;
    assert.equal(env.created[0].path, "Bases/project.base");
    assert.deepEqual(env.folders, ["Bases"]);
    assert.deepEqual(env.opened, ["Bases/project.base"]);
    const document = parseYaml(env.created[0].content);
    assert.equal(document.filters, 'note["fileClass"] == "project"');
    assert.equal(document.views[0].name, "Project Base");
    assert.deepEqual(document.views[0].order, ["formula.title_link", "status", "file.ctime", "file.mtime"]);
    assert.deepEqual(env.errors, []);
    assert.match(env.notices.at(-1), /^Created Base:/);
});

for (const [source, property, propertyNames] of [
    ["none", "fileClass", undefined],
    ["fileclass", "_content_type", undefined],
    ["metadata-menu", "kind", undefined],
    ["fileclass", "manual_type", { noteType: "manual_type", title: "title" }],
]) test(`${source}/${property}: Base templates expose NOTETYPE and the resolved property`, async () => {
    const env = await host({ source, providerSettings: { fileClassAlias: property }, settings: {
        ...(propertyNames ? { propertyNames } : {}),
        baseDir: "Bases/{{ NOTETYPE | upcase }}",
        baseFilename: `{{ NOTETYPE }}--{{ ${property} }}.base`,
    } });
    const { modal, completion } = await open(env);
    assert.equal(control(modal, "Base directory").value, "Bases/PROJECT");
    assert.equal(control(modal, "Base filename").value, "project--project.base");
    click(modal, "Create");
    await completion;
    assert.equal(env.created[0].path, "Bases/PROJECT/project--project.base");
    assert.equal(parseYaml(env.created[0].content).filters, `note["${property}"] == "project"`);
});

test("Bases settings persist directory, filename and column options", async () => {
    const env = await host();
    const pages = env.settingTabs[0].getSettingDefinitions();
    assert.equal(pages.some(page => page.name === "Catalogs"), false);
    const page = pages.find(page => page.name === "Bases");
    assert.ok(page);
    const setting = name => env.renderSetting(page.items.find(item => item.name === name));
    assert.equal(setting("Base directory").controls[0].value, "Bases/");
    assert.equal(setting("Base filename").controls[0].value, "{{ NOTETYPE }}.base");
    await setting("Base directory").controls[0].change("");
    await setting("Base filename").controls[0].change("custom.{{ NOTETYPE }}.base");
    await setting('Include "date created" column (file.ctime)').controls[0].change(false);
    await setting('Include "date modified" column (file.mtime)').controls[1].change("Updated");
    await env.reload();
    assert.equal(env.saved.baseDir, "");
    assert.equal(env.saved.baseFilename, "custom.{{ NOTETYPE }}.base");
    assert.deepEqual(env.plugin.settings.baseCtimeProperty, { enabled: false, displayName: "Date file created" });
    assert.deepEqual(env.plugin.settings.baseMtimeProperty, { enabled: true, displayName: "Updated" });
    const { modal, completion } = await open(env);
    click(modal, "Create");
    await completion;
    assert.equal(env.created[0].path, "custom.project.base");
    assert.equal(parseYaml(env.created[0].content).views[0].order.includes("file.ctime"), false);
});

test("the selector Base command and former catalog command are absent", async () => {
    const env = await host();
    assert.equal(env.plugin.commands.has("create-selector-base"), false);
    assert.equal(env.plugin.commands.has("create-typed-note-catalog"), false);
    assert.equal(env.plugin.commands.has("create-typed-note-base"), true);
});

test("cancelling Base creation writes nothing", async () => {
    const env = await host();
    const { modal, completion } = await open(env);
    click(modal, "Cancel");
    await completion;
    assert.deepEqual(env.created, []);
    assert.deepEqual(env.folders, []);
});

for (const concurrentEdit of [false, true]) {
    test(`Base replacement ${concurrentEdit ? "preserves concurrent edits" : "uses an atomic write"}`, async () => {
        const files = { "Bases/project.base": "views: []\n" };
        const env = await host({ extraFiles: files });
        const { modal, completion } = await open(env);
        click(modal, "Create");
        for (let attempt = 0; attempt < 1000 && env.modals.length < 2; attempt++) {
            await new Promise(resolve => setImmediate(resolve));
        }
        assert.equal(env.modals.length, 2);
        if (concurrentEdit) files["Bases/project.base"] = "# another edit\nviews: []\n";
        click(env.modals[1], "Replace");
        await completion;
        assert.equal(env.created.length, 0);
        if (concurrentEdit) {
            assert.equal(files["Bases/project.base"], "# another edit\nviews: []\n");
            assert.match(env.notices.at(-1), /changed while confirming replacement/);
        } else {
            assert.equal(parseYaml(files["Bases/project.base"]).filters, 'note["fileClass"] == "project"');
            assert.match(env.notices.at(-1), /^Replaced Base:/);
        }
    });
}

test("Base destination rejects traversal before writing", async () => {
    const env = await host({ settings: { baseDir: "../outside" } });
    const { modal, completion } = await open(env);
    click(modal, "Create");
    await completion;
    assert.equal(env.created.length, 0);
    assert.equal(env.folders.length, 0);
    assert.match(env.notices.at(-1), /vault-relative path/);
});
