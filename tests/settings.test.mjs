import assert from "node:assert/strict";
import test from "node:test";
import { designationHost } from "./helpers/designation-host.mjs";

test("malformed saved settings cannot replace typed defaults or crash plugin startup", async () => {
    const env = await designationHost({ settings: {
        schemaSource: "unknown", propertyNames: { title: 17 }, wrapAround: "false", maxTitleLength: -1,
        defaultFieldDefinitions: [null, { name: "summary", type: "Input" }, { name: 5, type: "Input" }],
        pathMappings: [null, ["valid", "folder"], ["missing"], [7, "wrong"]],
        filenameMappings: false,
        creationTemplateMappings: [null, ["valid", { source: "inline", value: "# {{ title }}" }], ["bad", { source: "file", value: 42 }]],
        titlePrefixDateProperties: [null, "created", 42],
        baseCtimeProperty: { enabled: false, displayName: 42 }, baseMtimeProperty: null,
        noteTypeDesignation: { targetNoteType: "project", removeProperties: "invalid", autoRename: "false" },
        unknownSetting: true,
    } });
    const settings = env.plugin.settings;
    assert.equal(settings.schemaSource, "auto");
    assert.equal(settings.propertyNames.title, "title");
    assert.equal(settings.wrapAround, true);
    assert.equal(settings.maxTitleLength, 120);
    assert.deepEqual(settings.defaultFieldDefinitions, [{ name: "summary", type: "Input" }]);
    assert.deepEqual(settings.pathMappings, [["valid", "folder"]]);
    assert.deepEqual(settings.filenameMappings, [["^.*$", "{{ date }}--{{ title }}"]]);
    assert.deepEqual(settings.creationTemplateMappings, [["valid", { source: "inline", value: "# {{ title }}" }]]);
    assert.deepEqual(settings.titlePrefixDateProperties, ["created"]);
    assert.deepEqual(settings.baseCtimeProperty, { enabled: false, displayName: "Date file created" });
    assert.deepEqual(settings.baseMtimeProperty, { enabled: true, displayName: "Date file modified" });
    assert.equal(settings.noteTypeDesignation.removeProperties, "empty");
    assert.equal(settings.noteTypeDesignation.autoRename, true);
    assert.equal(Object.hasOwn(settings, "unknownSetting"), false);
    await env.plugin.saveSettings();
    await env.reload();
    assert.deepEqual(env.plugin.settings, settings);
    assert.deepEqual(env.errors, []);
});

test("loaded arrays and nested settings never share mutable defaults", async () => {
    const first = await designationHost();
    const second = await designationHost();
    first.plugin.settings.pathMappings[0][1] = "changed";
    first.plugin.settings.filenameMappings[0][1] = "changed";
    first.plugin.settings.titlePrefixDateProperties.push("changed");
    first.plugin.settings.defaultFieldDefinitions[0].name = "changed";
    first.plugin.settings.baseCtimeProperty.enabled = false;
    assert.equal(second.plugin.settings.pathMappings[0][1], "content/$1");
    assert.equal(second.plugin.settings.filenameMappings[0][1], "{{ date }}--{{ title }}");
    assert.equal(second.plugin.settings.titlePrefixDateProperties.includes("changed"), false);
    assert.equal(second.plugin.settings.defaultFieldDefinitions[0].name, "title");
    assert.equal(second.plugin.settings.baseCtimeProperty.enabled, true);
});

function retainedPropertySetting(env) {
    const page = env.settingTabs[0].getSettingDefinitions().find(item => item.name === "Properties");
    const definition = page.items.find(item => item.name === "Note type property");
    // Obsidian can render a definition captured before the provider has loaded.
    return () => env.renderSetting(definition);
}

test("note type ordering defaults on for existing settings and persists an explicit opt-out", async () => {
    const env = await designationHost({ settings: { defaultPropertySort: "alphabetical" } });
    assert.equal(env.plugin.settings.noteTypePropertyFirst, true);
    const page = env.settingTabs[0].getSettingDefinitions().find(item => item.name === "Properties");
    const definition = page.items.find(item => item.name === "Place note type property first");
    const render = () => env.renderSetting(definition).controls[0];
    assert.equal(render().value, true);
    await render().change(false);
    assert.equal(env.saved.noteTypePropertyFirst, false);
    await env.reload();
    assert.equal(env.plugin.settings.noteTypePropertyFirst, false);
    await env.plugin.commands.get("sort-properties").callback();
    assert.equal(Object.keys(env.frontmatter)[0], "blank");
    await render().change(true);
    await env.reload();
    assert.equal(env.plugin.settings.noteTypePropertyFirst, true);
    await env.plugin.commands.get("sort-properties").callback();
    assert.equal(Object.keys(env.frontmatter)[0], "fileClass");
});

for (const schemaSource of ["auto", "fileclass"]) {
    test(`${schemaSource}: retained property settings display a provider alias loaded later`, async () => {
        const env = await designationHost({ source: "none", settings: {
            schemaSource, propertyNames: { noteType: "", title: "title" },
        } });
        const render = retainedPropertySetting(env);
        assert.equal(render().controls[0].placeholder, "fileClass");

        env.app.plugins.plugins.fileclass = {};
        assert.equal(render().controls[0].placeholder, "fileClass");
        env.app.plugins.plugins.fileclass.settings = { fileClassAlias: "content-type" };

        const row = render();
        assert.equal(env.plugin.noteTypeService.getNoteTypePropertyName(), "content-type");
        assert.equal(row.controls[0].placeholder, "content-type");
        assert.match(row.description, /Resolved as "content-type"/);
        assert.equal(row.controls[0].value, "");
        assert.equal(env.saves.length, 0, "Rendering must not persist the inferred alias as an override");
    });
}

test("retained property settings display changes to the provider alias", async () => {
    const env = await designationHost({ source: "fileclass", providerSettings: { fileClassAlias: "content-type" } });
    const render = retainedPropertySetting(env);
    assert.equal(render().controls[0].placeholder, "content-type");

    env.app.plugins.plugins.fileclass.settings.fileClassAlias = "content-types";
    const row = render();
    assert.equal(row.controls[0].placeholder, "content-types");
    assert.match(row.description, /Resolved as "content-types"/);
});

test("property settings save manual overrides and resume current provider resolution when cleared", async () => {
    const env = await designationHost({ source: "fileclass", providerSettings: { fileClassAlias: "content-type" },
        settings: { propertyNames: { noteType: "", title: "title" } } });
    const render = retainedPropertySetting(env);
    await render().controls[0].change(" manual-type ");
    assert.equal(env.saved.propertyNames.noteType, "manual-type");

    env.app.plugins.plugins.fileclass.settings.fileClassAlias = "content-types";
    const manual = render();
    assert.equal(manual.controls[0].value, "manual-type");
    assert.equal(manual.controls[0].placeholder, "manual-type");
    assert.doesNotMatch(manual.description, /Resolved as/);

    await manual.controls[0].change("");
    const inferred = render();
    assert.equal(env.saved.propertyNames.noteType, "");
    assert.equal(inferred.controls[0].value, "");
    assert.equal(inferred.controls[0].placeholder, "content-types");
    assert.match(inferred.description, /Resolved as "content-types"/);
});

test("retained property settings follow schema source changes", async () => {
    const env = await designationHost({ source: "fileclass", providerSettings: { fileClassAlias: "content-type" } });
    env.app.plugins.plugins["metadata-menu"] = { settings: { fileClassAlias: "legacy-type" } };
    const render = retainedPropertySetting(env);
    const page = env.settingTabs[0].getSettingDefinitions().find(item => item.name === "Note types");
    const source = env.renderSetting(page.items.find(item => item.name === "Schema source"));

    await source.controls[0].change("metadata-menu");
    assert.equal(render().controls[0].placeholder, "legacy-type");
    assert.match(render().description, /Resolved as "legacy-type"/);

    await source.controls[0].change("standalone");
    assert.equal(render().controls[0].placeholder, "fileClass");
    assert.match(render().description, /Resolved as "fileClass"/);
});
