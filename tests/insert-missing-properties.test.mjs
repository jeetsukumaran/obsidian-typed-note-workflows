import assert from "node:assert/strict";
import console from "node:console";
import { createRequire } from "node:module";
import { fileURLToPath, URL } from "node:url";
import test from "node:test";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const pluginSource = (await build({
    entryPoints: [fileURLToPath(new URL("../src/main.ts", import.meta.url))],
    bundle: true,
    external: ["obsidian", "liquidjs"],
    platform: "node",
    format: "cjs",
    write: false,
})).outputFiles[0].text;

const commands = [
    ["insert-missing-properties-alphabetical", "Note properties: Insert missing (alphabetical)"],
    ["insert-missing-properties-schema", "Note properties: Insert missing (schema order)"],
    ["append-missing-properties", "Note properties: Append missing"],
    ["prepend-missing-properties", "Note properties: Prepend missing"],
];

const schema = {
    fields: [
        { id: "a", name: "author", type: "Input" },
        { id: "t", name: "title", type: "Input" },
        { id: "r", name: "rating", type: "Number" },
        { id: "s", name: "status", type: "Select" },
        { id: "f", name: "flags", type: "Multi" },
        { id: "b", name: "reviewed", type: "Boolean" },
        { id: "c", name: "created", type: "Date", options: { dateFormat: "YYYY" } },
    ],
    fieldsOrder: ["s", "t", "r", "a", "b", "f", "c"],
};
const presets = [
    { name: "priority", type: "Number" },
    { name: "status", type: "Input" },
    { name: "tags", type: "Multi" },
];
const original = {
    zeta: "untouched",
    status: "published",
    fileClass: "article",
    extra: "",
    title: "Existing title",
};
const additions = {
    rating: null,
    author: "",
    reviewed: false,
    flags: [],
    created: "formatted:YYYY",
};

// Run the actual plugin registrations, commands, and services. Only the host
// API is replaced; processFrontMatter supplies a fresh, mutable document record.
async function fixture({
    frontmatter = original,
    cachedFrontmatter = frontmatter,
    schemas = { article: schema },
    presetFields = presets,
    settings = {},
    extension = "md",
    active = true,
    failure,
    metadataMenu = true,
} = {}) {
    const notices = [];
    const errors = [];
    const writes = [];
    let current = globalThis.structuredClone(frontmatter);
    class TFile {
        constructor(path) { this.path = path; this.extension = extension; }
    }
    const file = new TFile(`note.${extension}`);
    const noteTypeFiles = new Map(Object.keys(schemas).map(name => [`types/${name}.md`, new TFile(`types/${name}.md`)]));
    const app = {
        workspace: { getActiveFile: () => active ? file : null, on: () => ({}) },
        vault: {
            getAbstractFileByPath: path => noteTypeFiles.get(path) ?? null,
            getMarkdownFiles: () => [...noteTypeFiles.values()],
            read: async () => `---\n${JSON.stringify(current)}\n---\nBody`,
        },
        metadataCache: {
            getFileCache: target => ({
                frontmatter: target === file
                    ? cachedFrontmatter
                    : schemas[target.path.slice("types/".length, -3)],
            }),
        },
        fileManager: {
            async processFrontMatter(target, callback) {
                assert.equal(target, file);
                if (failure) throw failure;
                const next = globalThis.structuredClone(current);
                assert.equal(callback(next), undefined, "properties callback must be synchronous");
                current = next;
                writes.push(next);
            },
        },
        plugins: { plugins: metadataMenu ? {
            "metadata-menu": { settings: { classFilesPath: "types", fileClassAlias: "fileClass", presetFields } },
        } : {} },
    };
    class Plugin {
        constructor() { this.app = app; this.commands = new Map(); }
        async loadData() { return { noteTypesPath: "types", ...settings }; }
        async saveData() {}
        addCommand(command) {
            assert.equal(this.commands.has(command.id), false, "command IDs must be unique");
            this.commands.set(command.id, command);
        }
        addSettingTab() {}
        registerEvent() {}
    }
    const obsidian = {
        Plugin,
        TFile,
        parseYaml: text => JSON.parse(text),
        Modal: class {},
        SuggestModal: class {},
        PluginSettingTab: class { constructor() { this.containerEl = { addClass() {} }; } },
        Notice: class { constructor(message) { notices.push(message); } },
        moment: () => ({ format: value => `formatted:${value}` }),
    };
    const module = { exports: {} };
    new Function("require", "module", "exports", "console", pluginSource)(
        name => name === "obsidian" ? obsidian : require(name),
        module,
        module.exports,
        { ...console, error: (...args) => errors.push(args) },
    );
    const plugin = new module.exports.default();
    await plugin.onload();
    return {
        plugin, app, notices, errors, writes,
        get frontmatter() { return current; },
        async run(id) {
            const command = plugin.commands.get(id);
            assert.ok(command, `Missing command: ${id}`);
            await command.callback();
        },
    };
}

test("registers all four commands with the requested names", async () => {
    const env = await fixture();
    for (const [id, name] of commands) assert.equal(env.plugin.commands.get(id)?.name, name);
});

const expectedOrders = [
    ["fileClass", "author", "created", "extra", "flags", "rating", "reviewed", "status", "title", "zeta"],
    ["fileClass", "status", "title", "rating", "author", "reviewed", "flags", "created", "extra", "zeta"],
    [...Object.keys(original), ...Object.keys(additions)],
    [...Object.keys(additions), ...Object.keys(original)],
];

for (const [index, [id, name]] of commands.entries()) {
    test(`${name}: adds defaults and produces the requested complete property order`, async () => {
        const env = await fixture({ settings: { defaultPropertySort: index === 0 ? "schema" : "alphabetical" } });
        await env.run(id);
        assert.deepEqual(Object.keys(env.frontmatter), expectedOrders[index]);
        assert.deepEqual(env.frontmatter, { ...original, ...additions });
        assert.equal(env.writes.length, 1, "addition and ordering share one atomic update");
        assert.match(env.notices.at(-1), /Added 5 missing properties/);

        const firstResult = Object.entries(env.frontmatter);
        await env.run(id);
        assert.deepEqual(Object.entries(env.frontmatter), firstResult, "repeated execution is idempotent");
    });

    test(`${name}: preserves present values, including empty schema and extra properties`, async () => {
        const values = {
            fileClass: "article", status: null, title: "", author: false,
            rating: 0, flags: [], reviewed: false, created: "2001-01-01",
            priority: null, tags: [], extra: null, blank: "", object: {},
            nested: { z: ["[[A link]]", null], a: { value: true } },
        };
        const env = await fixture({ frontmatter: values });
        await env.run(id);
        assert.deepEqual(env.frontmatter, values);
        if (index >= 2) assert.deepEqual(Object.keys(env.frontmatter), Object.keys(values));
    });

    test(`${name}: skips and reports notes without a class`, async () => {
        const env = await fixture({ frontmatter: {}, presetFields: [
            { name: "zebra", type: "Input" }, { name: "alpha", type: "Checkbox" },
        ] });
        await env.run(id);
        assert.deepEqual(env.frontmatter, {});
        assert.match(env.notices.at(-1), /Skipped.*no note type/);
    });

    test(`${name}: sorts even without additions, while append/prepend keep order`, async () => {
        const values = { z: 1, b: 2, a: 3, fileClass: "minimal" };
        const env = await fixture({ frontmatter: values, presetFields: [], schemas: {
            minimal: { fields: [{ name: "b", type: "Number" }, { name: "a", type: "Number" }] },
        } });
        await env.run(id);
        const expected = index === 0 ? ["fileClass", "a", "b", "z"]
            : index === 1 ? ["fileClass", "b", "a", "z"] : Object.keys(values);
        assert.deepEqual(Object.keys(env.frontmatter), expected);
        assert.deepEqual(env.frontmatter, values);
    });

    test(`${name}: falls back to alphabetical order when the declared type has no schema`, async () => {
        const env = await fixture({ frontmatter: { fileClass: "missing", zebra: 1, alpha: 2 }, metadataMenu: false });
        await env.run(id);
        assert.deepEqual(Object.keys(env.frontmatter), index < 2 ? ["fileClass", "alpha", "zebra"] : ["fileClass", "zebra", "alpha"]);
    });
}

test("resolves the current note type inside the update when the note cache is stale", async () => {
    const env = await fixture({ cachedFrontmatter: { fileClass: "old-type" } });
    await env.run(commands[1][0]);
    assert.deepEqual(Object.keys(env.frontmatter), expectedOrders[1]);
});

test("does not insert presets when the note type definition is unavailable", async () => {
    const env = await fixture({ schemas: {} });
    await env.run(commands[1][0]);
    assert.deepEqual(Object.keys(env.frontmatter), ["fileClass", "extra", "status", "title", "zeta"]);
    assert.deepEqual(env.frontmatter, original);
});

test("only schema declarations provide properties, even when presets contain the same name", async () => {
    const env = await fixture({ frontmatter: { fileClass: "article" } });
    await env.run(commands[2][0]);
    assert.equal(env.frontmatter.status, null, "Select comes from the schema; presets are ignored");
});

test("uses configured note type aliases and updated settings", async () => {
    const env = await fixture({ frontmatter: { kind: "article" } });
    env.plugin.settings.propertyNames.noteType = "kind";
    await env.plugin.saveSettings();
    await env.run(commands[2][0]);
    assert.equal(env.frontmatter.author, "");
    assert.equal(env.frontmatter.kind, "article");
    assert.equal(Object.hasOwn(env.frontmatter, "fileClass"), false);
});

test("reads schemas from the configured folder without Metadata Menu", async () => {
    const env = await fixture({ metadataMenu: false });
    await env.run(commands[2][0]);
    assert.equal(env.frontmatter.author, "");
    assert.equal(Object.hasOwn(env.frontmatter, "priority"), false);
});

test("uses Metadata Menu's configured note type alias", async () => {
    const env = await fixture({ frontmatter: { classification: "article" } });
    env.app.plugins.plugins["metadata-menu"].settings.fileClassAlias = "classification";
    await env.run(commands[2][0]);
    assert.equal(env.frontmatter.author, "");
});

test("treats prototype property names as ordinary property keys", async () => {
    const env = await fixture({ frontmatter: JSON.parse('{"fileClass":"special","__proto__":{"keep":true}}'), schemas: { special: { fields: [
        { name: "__proto__", type: "Input" },
        { name: "constructor", type: "Input" },
        { name: "toString", type: "Input" },
    ] } } });
    await env.run(commands[3][0]);
    assert.deepEqual(Object.keys(env.frontmatter), ["constructor", "toString", "fileClass", "__proto__"]);
    assert.deepEqual(env.frontmatter.__proto__, { keep: true });
    assert.equal(env.frontmatter.constructor, "");
    assert.equal(env.frontmatter.toString, "");
    assert.equal(Object.getPrototypeOf(env.frontmatter), Object.prototype);
});

test("rejects missing active files and unsupported file types without writing", async () => {
    for (const [id] of commands) {
        for (const options of [{ active: false }, { extension: "pdf" }]) {
            const env = await fixture(options);
            await env.run(id);
            assert.equal(env.writes.length, 0);
            assert.match(env.notices.at(-1), /No active file|Unsupported file type/);
        }
    }
});

test("accepts Quarto notes like the existing properties commands", async () => {
    const env = await fixture({ extension: "qmd" });
    await env.run(commands[2][0]);
    assert.equal(env.frontmatter.author, "");
});

test("reports failed updates without a success notice or partial changes", async () => {
    const env = await fixture({ failure: new Error("Invalid YAML") });
    await env.run(commands[0][0]);
    assert.deepEqual(env.frontmatter, original);
    assert.equal(env.writes.length, 0);
    assert.equal(env.errors.length, 1);
    assert.deepEqual(env.notices, ["Error inserting missing properties: Invalid YAML"]);
});
