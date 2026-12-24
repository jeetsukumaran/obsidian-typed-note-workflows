import assert from "node:assert/strict";
import test from "node:test";
import moment from "moment";
import { parseYaml, stringifyYaml } from "./helpers/yaml.mjs";
import { designationHost } from "./helpers/designation-host.mjs";

const host = options => designationHost({ source: "fileclass", runtime: { moment, parseYaml, stringifyYaml },
    schemas: { "Classifier--Subject": { fields: [{ name: "ready", type: "Boolean" }] } },
    settings: { pathMappings: [["^Classifier--(.+)$", "Classifiers/$1"]], filenameMappings: [[".*", "{{ title }}"]] }, ...options });
const request = { noteType: "Classifier--Subject", title: "Information theory" };
const path = "Classifiers/Subject/Information theory.md";

test("the public API prepares existing and missing destinations without writes or dialogs", async () => {
    for (const existing of [false, true]) {
        const env = await host({ extraFiles: existing ? { [path]: "User content" } : {} });
        assert.equal(env.plugin.api.version, 1);
        assert.deepEqual(env.plugin.api.getNoteTypes(), ["Classifier--Subject"]);
        assert.equal(env.plugin.api.getNoteTypePropertyName(), "fileClass");
        const prepared = await env.plugin.api.prepareNote(request);
        assert.equal(prepared.path, path);
        assert.deepEqual(env.created, []); assert.deepEqual(env.writes, []);
        assert.deepEqual(env.folders, []); assert.deepEqual(env.modals, []);
        if (existing) {
            await assert.rejects(prepared.create(), /already exists/i);
            assert.deepEqual(env.created, []); assert.deepEqual(env.writes, []);
            assert.deepEqual(env.folders, []);
        }
    }
});

test("API creation and native creation share schema defaults, title aliases, body templates, and naming", async () => {
    const options = { providerSettings: { fileClassAlias: "content-type" }, settings: {
        propertyNames: { title: "heading" }, pathMappings: [["^Classifier--(.+)$", "Classifiers/$1"]], filenameMappings: [[".*", "{{ title }}"]],
        creationTemplateMappings: [[".*", { source: "file", value: "Templates/Classifier.md" }]],
    }, extraFiles: { "Templates/Classifier.md": "# {{ title }}\nAt {{ path }}" } };
    const native = await host(options), integration = await host(options);
    await native.plugin.createTypedNote({ ...request, interactive: false });
    const prepared = await integration.plugin.api.prepareNote(request);
    assert.equal((await prepared.create()).path, path);
    assert.deepEqual(integration.created, native.created);
    assert.deepEqual(parseYaml(integration.created[0].content.split("---\n")[1]), { heading: request.title, ready: false, "content-type": request.noteType });
    assert.match(integration.created[0].content, /# Information theory/);
});

test("preparation does not require a creation body template when linking an existing note", async () => {
    const env = await host({ settings: { filenameMappings: [[".*", "{{ title }}"]], creationTemplateMappings: [[".*", { source: "file", value: "Missing.md" }]] } });
    const prepared = await env.plugin.api.prepareNote(request);
    assert.deepEqual(env.created, []);
    await assert.rejects(prepared.create(), /template/i);
    assert.deepEqual(env.created, []); assert.deepEqual(env.folders, []);
});

test("prepared creation retains its destination and date defaults across clock and naming changes", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-06T12:00:00Z") });
    const env = await host({ schemas: { "Classifier--Subject": { fields: [{ name: "created", type: "DateTime" }] } }, settings: {
        filenameMappings: [[".*", "{{ date }}--{{ title }}"]],
    } });
    const prepared = await env.plugin.api.prepareNote(request);
    t.mock.timers.tick(120000);
    env.plugin.settings.filenameMappings = [[".*", "changed"]];
    env.plugin.settings.pathMappings = [[".*", "changed"]];
    assert.equal((await prepared.create()).path, prepared.path);
    const initial = new Date("2026-12-06T12:00:00Z");
    const initialTime = String(initial.getHours()).padStart(2, "0") + String(initial.getMinutes()).padStart(2, "0");
    assert.ok(prepared.path.endsWith(`${initialTime}--Information theory.md`));
    assert.equal(parseYaml(env.created[0].content.split("---\n")[1]).created, moment(initial).format("YYYY-MM-DDTHH:mm"));
    assert.deepEqual(env.modals, []);
});

test("preparation validates type, title, and destination; creation rechecks schema and collisions", async () => {
    const schemas = { "Classifier--Subject": { fields: [] } };
    const env = await host({ schemas });
    await assert.rejects(env.plugin.api.prepareNote({ ...request, noteType: "missing" }), /schema|definition/i);
    await assert.rejects(env.plugin.api.prepareNote({ ...request, title: " " }), /title/i);
    const prepared = await env.plugin.api.prepareNote(request);
    await env.app.vault.create(path, "Concurrent file");
    await assert.rejects(prepared.create(), /already exists/i);
    assert.deepEqual(env.created, [{ path, content: "Concurrent file" }]);
    assert.deepEqual(env.folders, []); assert.deepEqual(env.writes, []);
    const changed = await host({ schemas });
    const draft = await changed.plugin.api.prepareNote(request);
    schemas[request.noteType].fields.push({ name: "new-field", type: "Input" });
    await assert.rejects(draft.create(), /schema changed/i);
    assert.deepEqual(changed.created, []);
});
