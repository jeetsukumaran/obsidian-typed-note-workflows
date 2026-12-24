import assert from "node:assert/strict";
import test from "node:test";
import moment from "moment";
import { parseYaml, stringifyYaml } from "./helpers/yaml.mjs";
import { designationHost } from "./helpers/designation-host.mjs";

const field = name => ({ name, id: name, type: "Input" });
const runtime = { moment, parseYaml, stringifyYaml };

for (const source of ["none", "fileclass", "metadata-menu"]) {
    for (const override of [false, true]) {
        for (const mode of ["schema", "alphabetical"]) {
            test(`${source}, override=${override}: ${mode} sort uses the resolved type key and preserves values`, async () => {
                const key = override ? "manual-type" : source === "none" ? "fileClass" : "content-type";
                const properties = { zeta: false, alpha: 0, [key]: ["project", "second"], blank: null,
                    nested: { z: 1, fileClass: "nested", a: 2 } };
                const env = await designationHost({ source, frontmatter: properties,
                    providerSettings: { fileClassAlias: "content-type" },
                    settings: { propertyNames: { noteType: override ? key : "" } },
                    schemas: { project: { fields: [field("zeta"), field("alpha")] }, second: { fields: [] } },
                });
                await env.plugin.commands.get(`sort-properties-${mode}`).callback();
                assert.deepEqual(Object.keys(env.frontmatter), mode === "schema"
                    ? [key, "zeta", "alpha", "blank", "nested"] : [key, "alpha", "blank", "nested", "zeta"]);
                assert.deepEqual(env.frontmatter, properties);
                assert.deepEqual(Object.keys(env.frontmatter.nested), ["z", "fileClass", "a"]);
                const first = Object.entries(env.frontmatter);
                await env.plugin.commands.get(`sort-properties-${mode}`).callback();
                assert.deepEqual(Object.entries(env.frontmatter), first);
                assert.deepEqual(env.errors, []);
            });
        }
    }
}

for (const mode of ["schema", "alphabetical"]) {
    for (const noteTypePropertyFirst of [true, false]) {
        test(`${mode}, first=${noteTypePropertyFirst}: sorting overrides a declared position only when enabled`, async () => {
            const properties = { kind: "project", alpha: "A", zeta: "Z" };
            const env = await designationHost({ source: "fileclass", frontmatter: properties,
                providerSettings: { fileClassAlias: "kind" }, settings: { noteTypePropertyFirst },
                schemas: { project: { fields: [field("zeta"), field("alpha"), field("kind")] } },
            });
            await env.plugin.notePropertiesService.sortProperties(env.file, mode);
            const expected = noteTypePropertyFirst
                ? mode === "schema" ? ["kind", "zeta", "alpha"] : ["kind", "alpha", "zeta"]
                : mode === "schema" ? ["zeta", "alpha", "kind"] : ["alpha", "kind", "zeta"];
            assert.deepEqual(Object.keys(env.frontmatter), expected);
            assert.deepEqual(env.frontmatter, properties);
        });

        test(`${mode}, first=${noteTypePropertyFirst}: new notes order the type key after merging template properties`, async () => {
            const env = await designationHost({ source: "fileclass", runtime,
                providerSettings: { fileClassAlias: "kind" },
                settings: { defaultPropertySort: mode, noteTypePropertyFirst,
                    creationTemplateMappings: [[".*", { source: "inline", value: "---\naardvark: keep\nkind: wrong\n---\nBody" }]] },
                schemas: { project: { fields: [field("zeta"), field("title"), field("alpha")] } },
            });
            await env.plugin.createTypedNote({ noteType: "project", title: "Created", interactive: false });
            const properties = parseYaml(env.created[0].content.split("---\n")[1]);
            const expected = noteTypePropertyFirst
                ? mode === "schema" ? ["kind", "zeta", "title", "alpha", "aardvark"] : ["kind", "aardvark", "alpha", "title", "zeta"]
                : mode === "schema" ? ["zeta", "title", "alpha", "aardvark", "kind"] : ["aardvark", "alpha", "kind", "title", "zeta"];
            assert.deepEqual(Object.keys(properties), expected);
            assert.equal(properties.kind, "project");
            assert.equal(properties.aardvark, "keep");
        });
    }

    for (const value of ["", null]) {
        test(`${mode}: an empty type value still sorts first when a contextual type applies`, async () => {
            const properties = { zeta: "Z", kind: value, alpha: "A" };
            const env = await designationHost({ source: "fileclass", frontmatter: properties,
                providerSettings: { fileClassAlias: "kind", globalFileClass: "project" }, schemas: { project: { fields: [] } } });
            await env.plugin.notePropertiesService.sortProperties(env.file, mode);
            assert.deepEqual(Object.keys(env.frontmatter), ["kind", "alpha", "zeta"]);
            assert.deepEqual(env.frontmatter, properties);
        });
    }

    test(`${mode}: sorting does not insert an absent type key even when the contextual schema declares it`, async () => {
        const env = await designationHost({ source: "fileclass", frontmatter: { zeta: "Z", alpha: "A" },
            providerSettings: { fileClassAlias: "kind", globalFileClass: "project" },
            schemas: { project: { fields: [field("alpha"), field("kind"), field("zeta")] } },
        });
        await env.plugin.notePropertiesService.sortProperties(env.file, mode);
        assert.deepEqual(Object.keys(env.frontmatter), ["alpha", "zeta"]);
    });

    test(`${mode}: bulk designation places the integration alias first`, async () => {
        const env = await designationHost({ source: "fileclass", frontmatter: { alpha: "A", kind: "old", zeta: "Z" },
            providerSettings: { fileClassAlias: "kind" },
            schemas: { project: { fields: [field("zeta"), field("alpha")] } },
        });
        env.classes.BulkDesignateNoteTypeModal.prototype.openAndGetValue = async () => ({
            targetNoteType: "project", directory: "inbox", recursive: true, includePattern: "", excludePattern: "",
            runClean: false, runSort: true, sortMode: mode, runReshelve: false, autoRename: false,
        });
        env.classes.BulkDesignatePreviewModal.prototype.openAndGetValue = async () => ({ selectedFiles: [env.file] });
        await env.plugin.commands.get("bulk-assign-note-type").callback();
        assert.deepEqual(Object.keys(env.frontmatter), mode === "schema" ? ["kind", "zeta", "alpha"] : ["kind", "alpha", "zeta"]);
        assert.equal(env.frontmatter.kind, "project");
        assert.deepEqual(env.errors, []);
    });
}
