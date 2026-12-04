import assert from "node:assert/strict";
import test from "node:test";
import { designationHost } from "./helpers/designation-host.mjs";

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
