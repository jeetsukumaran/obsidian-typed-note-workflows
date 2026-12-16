import assert from "node:assert/strict";
import test from "node:test";
import { designationHost } from "./helpers/designation-host.mjs";

const literatureTemplate = '{% assign ck = citation-key | default: "" | strip %}{% if ck != "" %}{{ ck | slice: 0, 1 | upcase }}/{{ ck }}--{% endif %}{{ title }}';
const settings = {
    pathMappings: [["^(.+)$", "Notes/$1"]],
    filenameMappings: [["^Literature--.+$", literatureTemplate], [".*", "{{ title }}"]],
};
const noteType = "Literature--Digest";
const properties = { fileClass: noteType, title: "Example paper", "citation-key": "smith2024" };
const destination = "Notes/Literature--Digest/S/smith2024--Example paper.md";
const host = (options = {}) => designationHost({
    source: "none", frontmatter: properties,
    schemas: { [noteType]: { fields: [{ name: "citation-key", type: "Input" }] } },
    ...options, settings: { ...settings, ...options.settings },
});
const create = (env, options = {}) => env.plugin.createTypedNote({ noteType, title: "Example paper", interactive: false, ...options });
const rows = element => [...element.rows, ...element.children.flatMap(rows)];
const control = (modal, name) => rows(modal.contentEl).find(row => row.name === name).controls[0];

async function creationForm(env) {
    const completion = create(env, { interactive: true });
    for (let attempt = 0; attempt < 1000; attempt++) {
        if (env.modals.length) return { completion, modal: env.modals.at(-1) };
        await new Promise(resolve => setImmediate(resolve));
    }
    assert.fail("The creation form did not open");
}

for (const key of ["smith2024", "  smith2024  ", "", " \t "]) {
    test(`creation applies the conditional filename subdirectory: ${JSON.stringify(key)}`, async () => {
        const env = await host();
        const { completion, modal } = await creationForm(env);
        control(modal, "citation-key").change(key);
        const expected = key.trim() ? destination : "Notes/Literature--Digest/Example paper.md";
        await modal.submit();
        if (!modal.closed) modal.close();
        const file = await completion;
        assert.equal(modal.errorEl.text, "");
        assert.equal(file.path, expected);
        assert.equal(env.created[0].path, expected);
        assert.equal(env.folders.at(-1), expected.slice(0, expected.lastIndexOf("/")));
    });
}

for (const key of [undefined, null, "", " \t ", "smith2024", "  smith2024  "]) {
    test(`reshelving all literature subtypes handles citation-key ${JSON.stringify(key)}`, async () => {
        for (const subtype of ["Digest", "Reference", "Outline", "Quotation", "Collection"]) {
            const type = `Literature--${subtype}`;
            const original = { fileClass: type, title: "Example paper", ...(key === undefined ? {} : { "citation-key": key }) };
            const env = await host({ frontmatter: original, schemas: { [type]: { fields: [] } } });
            await env.reshelve();
            const prefix = key?.trim() ? "S/smith2024--" : "";
            assert.equal(env.file.path, `Notes/${type}/${prefix}Example paper.md`);
            assert.deepEqual(env.frontmatter, original);
            assert.deepEqual(env.writes, []);
            assert.deepEqual(env.errors, []);
            await env.reshelve();
            assert.equal(env.renames.length, 1, "Reshelving twice must not duplicate the subdirectory");
        }
    });
}

test("creation templates receive the final folder and leaf filename, and prepared API creation pins the subpath", async () => {
    const env = await host({ settings: {
        filenameMappings: [[".*", "deep/archive/{{ title }}"]],
        creationTemplateMappings: [[".*", { source: "inline", value: "{{ folder }}|{{ basename }}|{{ filename }}|{{ path }}" }]],
    } });
    const prepared = await env.plugin.api.prepareNote({ noteType, title: "Example paper" });
    const expected = `Notes/${noteType}/deep/archive/Example paper.md`;
    assert.equal(prepared.path, expected);
    assert.deepEqual(env.created, []);
    assert.deepEqual(env.folders, []);
    env.plugin.settings.filenameMappings = [[".*", "other/changed"]];
    assert.equal((await prepared.create()).path, expected);
    assert.ok(env.created[0].content.endsWith(`Notes/${noteType}/deep/archive|Example paper|Example paper.md|${expected}`));
});

test("subpaths also work at the vault root and with trailing slashes in the base directory", async () => {
    for (const [base, expected] of [["", "deep/Example paper.md"], ["Notes/", "Notes/deep/Example paper.md"]]) {
        const env = await host({ settings: { pathMappings: [[".*", base]], filenameMappings: [[".*", "deep/{{ title }}"]] } });
        assert.equal((await create(env)).path, expected);
    }
});

test("an explicit directory selects the final folder, including the vault root", async () => {
    for (const directory of ["Chosen/deep", ""]) {
        const env = await host({ settings: { filenameMappings: [[".*", "mapped/{{ title }}"]], pathMappings: [["[", "unused"]] } });
        assert.equal((await create(env, { directory })).path, `${directory ? directory + "/" : ""}Example paper.md`);
    }
});

test("a filename override bypasses filename mappings and their subdirectories", async () => {
    const env = await host();
    const { completion, modal } = await creationForm(env);
    control(modal, "citation-key").change("smith2024");
    control(modal, "Override filename").change(true);
    control(modal, "Filename").change("Chosen.md");
    await modal.submit();
    assert.equal((await completion).path, `Notes/${noteType}/Chosen.md`);
});

test("destination confirmation sees the mapped subpath and may cancel or choose another path", async () => {
    for (const selected of [null, "Chosen/Manual.md"]) {
        const env = await host({ settings: { filenameMappings: [[".*", "deep/{{ title }}"]] } });
        const file = await create(env, { confirmDestination: async path => {
            assert.equal(path, `Notes/${noteType}/deep/Example paper.md`);
            assert.deepEqual(env.created, []);
            assert.deepEqual(env.folders, []);
            return selected;
        } });
        assert.equal(file?.path ?? null, selected);
        if (selected === null) assert.deepEqual(env.folders, []);
    }
});

test("Update name uses the leaf filename, preserving the current directory and extension", async () => {
    const env = await host({ path: "inbox/nested/old.qmd", settings: { pathMappings: [["[", "unused"]] } });
    await env.plugin.commands.get("rename-typed-note-file").callback();
    assert.equal(env.file.path, "inbox/nested/smith2024--Example paper.qmd");
    assert.deepEqual(env.errors, []);
    assert.deepEqual(env.folders, []);
});

test("reshelving with renaming disabled bypasses filename subdirectories", async () => {
    const env = await host({ path: "inbox/Keep.qmd" });
    await env.reshelve(false);
    assert.equal(env.file.path, `Notes/${noteType}/Keep.qmd`);
    assert.deepEqual(env.errors, []);
});

test("bulk reshelving uses filename subdirectories", async () => {
    const env = await host();
    env.classes.VaultCurationModal.prototype.openAndGetValue = async () => ({
        directory: "inbox", recursive: true, includePattern: "", excludePattern: "",
        addMissingProperties: false, removeProperties: "never", purgeEmptyProperties: false,
        runSort: false, runReshelve: true, autoRename: true,
    });
    await env.plugin.commands.get("curate-vault").callback();
    assert.equal(env.file.path, destination);
    assert.deepEqual(env.errors, []);
});

test("designation uses the same filename subdirectory calculation", async () => {
    const env = await host({ frontmatter: { ...properties, fileClass: "old" },
        schemas: { old: { fields: [] }, [noteType]: { fields: [] } },
        options: { targetNoteType: noteType, addMissingProperties: false, removeProperties: "never" },
    });
    await env.designate();
    assert.equal(env.file.path, destination);
    assert.equal(env.frontmatter.fileClass, noteType);
    assert.deepEqual(env.errors, []);
});

test("a collision in the generated subdirectory prevents creation and reshelving without writes", async () => {
    const options = { collision: destination, settings: { filenameMappings: [[".*", "S/smith2024--{{ title }}"]] } };
    const created = await host(options);
    await assert.rejects(create(created), /already exists/i);
    assert.deepEqual(created.created, []);
    assert.deepEqual(created.folders, []);
    const moved = await host(options);
    const initialPath = moved.file.path;
    await moved.reshelve();
    assert.equal(moved.file.path, initialPath);
    assert.deepEqual(moved.renames, []);
    assert.deepEqual(moved.writes, []);
    assert.deepEqual(moved.folders, []);
    assert.match(moved.notices.at(-1), /already exists/i);
});

for (const filename of ["/absolute/name", "../escape", "safe/../escape", "./name", ".", "..", "safe/.", "safe/..", "safe//name", "safe/", "safe\\name", "C:/name", "bad./name", "bad /name", "bad\n/name"]) {
    test(`invalid relative filename paths fail before creation or reshelving: ${JSON.stringify(filename)}`, async () => {
        const options = { settings: { filenameMappings: [[".*", filename]] } };
        const created = await host(options);
        await assert.rejects(create(created), /path|filename|folder/i);
        assert.deepEqual(created.created, []);
        assert.deepEqual(created.folders, []);
        const moved = await host(options);
        const initialPath = moved.file.path;
        await moved.reshelve();
        assert.equal(moved.file.path, initialPath);
        assert.deepEqual(moved.renames, []);
        assert.deepEqual(moved.writes, []);
        assert.deepEqual(moved.folders, []);
        assert.match(moved.notices.at(-1), /path|filename|folder/i);
    });
}
