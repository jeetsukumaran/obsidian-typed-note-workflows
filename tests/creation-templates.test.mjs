import assert from "node:assert/strict";
import test from "node:test";
import moment from "moment";
import { parseYaml, stringifyYaml } from "./helpers/yaml.mjs";
import { designationHost } from "./helpers/designation-host.mjs";
import { openFileMenu } from "./helpers/file-menu.mjs";

const inline = value => ({ source: "inline", value });
const fileTemplate = value => ({ source: "file", value });
const runtime = { moment, parseYaml, stringifyYaml };
const host = (mappings = [], options = {}) => designationHost({ source: "none", runtime,
    schemas: { project: { fields: [] } }, ...options,
    settings: { filenameMappings: [[".*", "{{ title }}"]], creationTemplateMappings: mappings, ...options.settings },
});
const create = (env, options = {}) => env.plugin.createTypedNote({ noteType: "project", title: "Theory", interactive: false, ...options });
const rows = element => [...element.rows, ...element.children.flatMap(rows)];
const control = (modal, name) => rows(modal.contentEl).find(row => row.name === name).controls[0];
const click = (modal, text) => rows(modal.contentEl).flatMap(row => row.controls).find(control => control.text === text).click();
const split = content => {
    const end = content.indexOf("\n---\n", 4);
    return { properties: parseYaml(content.slice(4, end)), body: content.slice(end + 5) };
};

for (const [source, property, propertyNames] of [
    ["none", "fileClass", undefined],
    ["fileclass", "_content_type", undefined],
    ["metadata-menu", "kind", undefined],
    ["fileclass", "manual_type", { noteType: "manual_type", title: "title" }],
]) {
    for (const templateSource of ["inline", "file"]) {
        test(`${source}/${property}: NOTETYPE works in paths, filenames and ${templateSource} bodies`, async () => {
            const text = `{{ NOTETYPE }} / {{ ${property} }} / {{ properties.NOTETYPE }}`;
            const template = templateSource === "file" ? fileTemplate("Templates/Type.md") : inline(text);
            const env = await host([[".*", template]], {
                source, providerSettings: { fileClassAlias: property },
                schemas: { project: { fields: [{ name: "NOTETYPE", type: "Input" }] } },
                extraFiles: { "Templates/Type.md": text },
                settings: {
                    ...(propertyNames ? { propertyNames } : {}),
                    pathMappings: [[".*", `Notes/{{ NOTETYPE | upcase }}/{{ ${property} }}`]],
                    filenameMappings: [[".*", `{{ NOTETYPE }}--{{ ${property} }}--{{ title }}`]],
                },
            });
            await create(env);
            assert.equal(env.created[0].path, "Notes/PROJECT/project/project--project--Theory.md");
            const note = split(env.created[0].content);
            assert.equal(note.body, "project / project / ");
            assert.equal(note.properties[property], "project");
            assert.equal(note.properties.NOTETYPE, "");
        });
    }
}

test("NOTETYPE uses the current provider alias during reshelving and filename updates", async () => {
    const env = await host([], {
        source: "fileclass", providerSettings: { fileClassAlias: "old_type" },
        frontmatter: { old_type: "stale", _content_type: "project", title: "Existing" },
        settings: {
            pathMappings: [[".*", "Notes/{{ NOTETYPE }}"]],
            filenameMappings: [[".*", "{{ NOTETYPE }}--{{ _content_type }}--{{ title }}"]],
        },
    });
    env.app.plugins.plugins.fileclass.settings.fileClassAlias = "_content_type";
    await env.reshelve();
    assert.equal(env.file.path, "Notes/project/project--project--Existing.md");
    env.changeFrontmatter({ _content_type: "project", title: "Updated" });
    await env.plugin.commands.get("rename-typed-note-file").callback();
    assert.equal(env.file.path, "Notes/project/project--project--Updated.md");
});
async function until(check) {
    for (let attempt = 0; attempt < 1000; attempt++) {
        if (check()) return;
        await new Promise(resolve => setImmediate(resolve));
    }
    assert.fail("Expected creation state was not reached");
}

test("inline templates use final file variables, custom property names, native values and Liquid syntax", async () => {
    const template = [
        "# {{ title }}", "{{ NOTETYPE }} / {{ filename }} / {{ basename }} / {{ folder }} / {{ path }}",
        '{{ properties["heading"] }} / {{ properties["path"] }} / {{ properties["NOTETYPE"] }}',
        '{% if ready %}Ready{% else %}Draft{% endif %}: {{ count }}',
        '{% for item in labels %}{{ item | upcase }} {% endfor %}',
        '{{ details.nested }} / {{ missing | default: "fallback" }} / $1 / {{ date }}',
    ].join("\n");
    const env = await host([["^(project)$", inline(template)]], {
        settings: { propertyNames: { noteType: "kind", title: "heading" } },
        schemas: { project: { fields: [
            { name: "path", type: "Input" }, { name: "NOTETYPE", type: "Input" },
            { name: "ready", type: "Boolean" }, { name: "count", type: "Number" },
            { name: "labels", type: "MultiInput" }, { name: "details", type: "JSON" },
        ] } },
    });
    const done = env.plugin.createTypedNote({ noteType: "project", title: "Full: title?" });
    await until(() => env.modals.length);
    const modal = env.modals.at(-1);
    control(modal, "path").change("Original path");
    control(modal, "NOTETYPE").change("Original type property");
    control(modal, "count").change("0");
    control(modal, "labels").change("one,two");
    control(modal, "details").change('{"nested":"Nested value"}');
    control(modal, "Override directory").change(true);
    control(modal, "Directory").change("custom/deep");
    control(modal, "Override filename").change(true);
    control(modal, "Filename").change("Manual.md");
    click(modal, "Create typed note");
    await done;
    const note = split(env.created[0].content);
    assert.match(note.body, /^# Full: title\?\nproject \/ Manual.md \/ Manual \/ custom\/deep \/ custom\/deep\/Manual.md\n/);
    assert.match(note.body, /Full: title\? \/ Original path \/ Original type property\nDraft: 0\nONE TWO \nNested value \/ fallback \/ project \/ \d{8}T\d{4}$/);
    assert.equal(note.properties.heading, "Full: title?");
    assert.equal(note.properties.kind, "project");
    assert.equal(note.properties.ready, false);
    assert.deepEqual(note.properties.labels, ["one", "two"]);
});

test("the first matching rule wins, an empty template wins, and no match preserves creation", async () => {
    for (const [mappings, expected] of [
        [[["^other$", inline("Other")], ["^project$", inline("First")], [".*", inline("Second")]], "First"],
        [[["^project$", inline("")], [".*", inline("Second")]], ""],
        [[["^other$", fileTemplate("Missing.md")]], ""],
        [[], ""],
    ]) {
        const env = await host(mappings);
        await create(env);
        assert.equal(split(env.created[0].content).body, expected);
    }
});

test("vault templates read current content and merge frontmatter without changing form values or paths", async () => {
    const extraFiles = { "Templates/Project.md": "Stale template" };
    const env = await host([["^project$", fileTemplate("Templates/Project.md")]], {
        extraFiles,
        schemas: { project: { fields: [{ name: "summary", type: "Input" }, { name: "ready", type: "Boolean" }] } },
    });
    extraFiles["Templates/Project.md"] = '\uFEFF---\r\ntitle: Other\r\nfileClass: other\r\nsummary: Replaced\r\nready: true\r\n' +
        'tags: [one, two]\r\naliases: [{{ title | json }}]\r\n...\r\n# {{ title }}\r\n{{ filename }}';
    const file = await create(env);
    assert.equal(file.path, "content/project/Theory.md");
    assert.deepEqual(split(env.created[0].content), {
        properties: { title: "Theory", fileClass: "project", summary: "", ready: false, tags: ["one", "two"], aliases: ["Theory"] },
        body: "# Theory\r\nTheory.md",
    });
    assert.deepEqual(env.writes, []);
    assert.match(extraFiles["Templates/Project.md"], /title: Other/);
});

for (const folder of [false, true]) test(`native creation applies templates and preserves selection rules (folder: ${folder})`, async () => {
    const env = await host([[".*", inline("# {{ title }}")]], { selection: "Selected {{ title }} stays literal" });
    env.classes.StringSuggesterModal.prototype.openAndGetValue = async () => "project";
    const command = folder
        ? openFileMenu(env, env.app.vault.getAbstractFileByPath("inbox")).actions.find(item => item.title === "Note file: Create typed note")
        : env.plugin.commands.get("create-new-typed-note");
    const done = command.callback();
    await until(() => env.modals.length);
    const modal = env.modals.at(-1);
    control(modal, "title").change("Native");
    click(modal, "Create typed note");
    await done;
    assert.equal(split(env.created[0].content).body, "# Native" + (folder ? "" : "\n\nSelected {{ title }} stays literal"));
    assert.equal(env.created[0].path, folder ? "inbox/Native.md" : "content/project/Native.md");
    assert.deepEqual(env.opened, [env.created[0].path]);
});

test("confirmation renders against the chosen destination and cancellation writes nothing", async () => {
    const env = await host([[".*", inline("{{ path }}|{{ filename }}|{{ basename }}|{{ folder }}")]]);
    await create(env, { confirmDestination: async () => "Root.md" });
    assert.equal(split(env.created[0].content).body, "Root.md|Root.md|Root|");
    const cancelled = await host([[".*", inline("{{ path }}")]]);
    assert.equal(await create(cancelled, { confirmDestination: async () => null }), null);
    assert.deepEqual(cancelled.created, []);
    assert.deepEqual(cancelled.folders, []);
});

for (const [name, mapping, expected] of [
    ["invalid regex", ["[", inline("Body")], /template 1.*\[/i],
    ["missing file", [".*", fileTemplate("Templates/Missing.md")], /Markdown template note not found/],
    ["folder", [".*", fileTemplate("inbox")], /Markdown template note not found/],
    ["non-Markdown file", [".*", fileTemplate("Templates/image.png")], /Markdown template note not found/],
    ["absolute path", [".*", fileTemplate("/Templates/Project.md")], /vault-relative/],
    ["traversal", [".*", fileTemplate("../Project.md")], /vault-relative/],
    ["invalid Liquid", [".*", inline("{% if title %}")], /not closed/],
    ["invalid YAML", [".*", inline("---\nbad: [\n---\nBody")], /template 1/i],
    ["missing YAML delimiter", [".*", inline("---\nbad: value")], /closing delimiter/],
    ["non-mapping YAML", [".*", inline("---\n- value\n---\nBody")], /named properties/],
]) test(`${name} stops creation before any destination write`, async () => {
    const env = await host([mapping, [".*", inline("Must not fall back")]], { extraFiles: { "Templates/image.png": "" } });
    await assert.rejects(create(env), expected);
    assert.deepEqual(env.created, []);
    assert.deepEqual(env.folders, []);
    assert.deepEqual(env.writes, []);
});

test("template failures leave the editor open for retry with all entered values", async () => {
    const env = await host([[".*", fileTemplate("Missing.md")]]);
    const done = env.plugin.createTypedNote({ noteType: "project", title: "Keep this title" });
    await until(() => env.modals.length);
    const modal = env.modals.at(-1);
    click(modal, "Create typed note");
    await until(() => !modal.saving);
    assert.match(modal.errorEl.text, /Markdown template note not found/);
    assert.equal(control(modal, "title").value, "Keep this title");
    assert.deepEqual(env.folders, []);
    env.plugin.settings.creationTemplateMappings[0][1] = inline("# {{ title }}");
    click(modal, "Create typed note");
    await done;
    assert.equal(split(env.created[0].content).body, "# Keep this title");
});

test("the settings subpage edits, reorders, removes and persists both template sources", async () => {
    const env = await host();
    const tab = env.settingTabs[0];
    const page = tab.getSettingDefinitions().find(page => page.name === "Note creation templates");
    assert.ok(page);
    const Element = tab.containerEl.constructor;
    const setting = { settingEl: new Element(), controlEl: new Element(), descEl: new Element() };
    page.items[0].render(setting);
    const elements = element => [element, ...element.children.flatMap(elements)];
    const find = predicate => elements(setting.controlEl).find(predicate);
    const event = (element, type) => element.listeners.get(type)();
    const add = () => event(find(el => el.text === "Add mapping"), "click");
    add();
    await until(() => find(el => el.tag === "textarea"));
    const input = find(el => el.tag === "textarea");
    input.value = "# {{ title }}\n\nMultiline body\n";
    event(input, "input");
    const pattern = find(el => el["aria-label"]?.includes("note type pattern"));
    pattern.value = "^project$";
    event(pattern, "change");
    await until(() => env.saved.creationTemplateMappings[0]?.[0] === "^project$");
    add();
    await until(() => elements(setting.controlEl).filter(el => el.tag === "select").length === 2);
    const selects = elements(setting.controlEl).filter(el => el.tag === "select");
    selects[1].value = "file";
    event(selects[1], "change");
    const path = find(el => el.attr?.["aria-label"] === "Markdown template path");
    path.value = "Templates/Project.md";
    event(path, "input");
    const up = elements(setting.controlEl).filter(el => el["aria-label"] === "Move up")[1];
    event(up, "click");
    await until(() => env.saved.creationTemplateMappings[0]?.[1].source === "file");
    assert.deepEqual(env.saved.creationTemplateMappings, [
        ["^.*$", fileTemplate("Templates/Project.md")],
        ["^project$", inline("# {{ title }}\n\nMultiline body\n")],
    ]);
    await env.reload();
    assert.deepEqual(env.plugin.settings.creationTemplateMappings, env.saved.creationTemplateMappings);
    event(find(el => el["aria-label"] === "Remove mapping"), "click");
    await until(() => env.saved.creationTemplateMappings.length === 1);
    assert.equal(env.saved.creationTemplateMappings[0][0], "^project$");
});

for (const tag of ["include", "render", "layout"]) {
    test(`creation templates cannot load external content using ${tag}`, async () => {
        const env = await host([[".*", inline(`{% ${tag} 'https://example.invalid/partial' %}`)]]);
        await assert.rejects(create(env), /template|file|lookup/i);
        assert.deepEqual(env.created, []);
        assert.deepEqual(env.folders, []);
    });
}
