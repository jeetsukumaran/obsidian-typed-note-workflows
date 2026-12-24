import assert from "node:assert/strict";
import test from "node:test";
import moment from "moment";
import { parseYaml, stringifyYaml } from "./helpers/yaml.mjs";
import { designationHost } from "./helpers/designation-host.mjs";
import { openFileMenu } from "./helpers/file-menu.mjs";

const runtime = { moment, parseYaml, stringifyYaml };
const host = options => designationHost({ source: "fileclass", runtime, schemas: { project: { fields: [
    { name: "ready", type: "Boolean" }, { name: "items", type: "MultiInput" },
] } }, settings: { filenameMappings: [[".*", "{{ title }}"]] }, ...options });
const allRows = element => [...element.rows, ...element.children.flatMap(allRows)];
const control = (modal, name) => allRows(modal.contentEl).find(row => row.name === name)?.controls[0];
const click = (modal, label) => allRows(modal.contentEl).flatMap(row => row.controls).find(control => control.text === label).click();
async function until(check) {
    for (let attempt = 0; attempt < 1000; attempt++) {
        if (check()) return;
        await new Promise(resolve => setImmediate(resolve));
    }
    assert.fail("Expected creation state was not reached");
}

test("the palette and folder menu call the same top-level creation operation", async () => {
    const env = await host();
    const calls = [];
    env.plugin.createTypedNote = async options => { calls.push(options); return null; };
    await env.plugin.commands.get("create-new-typed-note").callback();
    const folder = env.app.vault.getAbstractFileByPath("inbox");
    await openFileMenu(env, folder).actions.find(item => item.title === "Note file: Create typed note").callback();
    assert.deepEqual(calls, [{ directory: undefined }, { directory: "inbox" }]);
    assert.equal(env.plugin.api.version, 1);
    assert.deepEqual(env.created, []);
});

test("supplied inputs use the configured title, type alias, schema defaults and destination", async () => {
    const env = await host({ providerSettings: { fileClassAlias: "content-type" },
        settings: { filenameMappings: [[".*", "{{ title }}"]], propertyNames: { title: "heading" } } });
    const file = await env.plugin.createTypedNote({ noteType: "project", title: "Theory", interactive: false });
    assert.equal(file.path, "content/project/Theory.md");
    assert.deepEqual(parseYaml(env.created[0].content.split("---\n")[1]), { heading: "Theory", ready: false, items: [], "content-type": "project" });
    assert.deepEqual(env.modals, []);
    assert.deepEqual(env.opened, []);
});

test("interactive and supplied-input creation produce the same configured output", async () => {
    const direct = await host(), interactive = await host();
    await direct.plugin.createTypedNote({ noteType: "project", title: "Theory", interactive: false });
    const completion = interactive.plugin.createTypedNote({ noteType: "project", title: "Theory" });
    await until(() => interactive.modals.length);
    const modal = interactive.modals.at(-1);
    assert.equal(control(modal, "title").value, "Theory");
    click(modal, "Create typed note");
    await completion;
    assert.deepEqual(interactive.created, direct.created);
});

for (const interactive of [false, true]) test(`destination confirmation and cancellation run through native save (interactive: ${interactive})`, async () => {
    const env = await host();
    const proposed = [];
    const completion = env.plugin.createTypedNote({ noteType: "project", title: "Theory", interactive,
        confirmDestination: async path => {
            proposed.push(path);
            assert.deepEqual(env.created, []); assert.deepEqual(env.folders, []);
            return null;
        } });
    if (interactive) {
        await until(() => env.modals.length);
        click(env.modals.at(-1), "Create typed note");
    }
    assert.equal(await completion, null);
    assert.deepEqual(proposed, ["content/project/Theory.md"]);
    assert.deepEqual(env.created, []); assert.deepEqual(env.folders, []);
});

test("destination confirmation overrides both folder and filename", async () => {
    const env = await host();
    for (const path of ["Topics/theory.md", "Root.md"]) {
        const file = await env.plugin.createTypedNote({ noteType: "project", title: "Theory", interactive: false,
            confirmDestination: async () => path });
        assert.equal(file.path, path);
    }
    assert.deepEqual(env.created.map(file => file.path), ["Topics/theory.md", "Root.md"]);
});

test("creation validates schemas, titles, destinations and collisions without overwriting", async () => {
    const env = await host({ extraFiles: { "Topics/theory.md": "Keep body" } });
    const create = options => env.plugin.createTypedNote({ noteType: "project", title: "Theory", interactive: false, ...options });
    await assert.rejects(create({ noteType: "missing" }), /schema|definition/i);
    await assert.rejects(create({ title: "" }), /Enter a title/);
    for (const path of ["../escape.md", "/absolute.md", "note.txt", "Topics/theory.md"]) {
        await assert.rejects(create({ confirmDestination: async () => path }));
    }
    assert.deepEqual(env.created, []); assert.deepEqual(env.folders, []); assert.deepEqual(env.writes, []);
});

test("the chosen path remains authoritative when naming settings change during confirmation", async () => {
    const env = await host();
    const file = await env.plugin.createTypedNote({ noteType: "project", title: "Theory", interactive: false,
        confirmDestination: async proposed => { env.plugin.settings.filenameMappings = [[".*", "changed"]]; return proposed; } });
    assert.equal(file.path, "content/project/Theory.md");
});
