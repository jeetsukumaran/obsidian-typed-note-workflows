import assert from "node:assert/strict";
import test from "node:test";
import { designationHost } from "./helpers/designation-host.mjs";
import { openFileMenu } from "./helpers/file-menu.mjs";

const path = "inbox/keep.qmd";
const original = { title: "Keep title", empty: "", keep: "value" };

function assertUntouched(env, properties) {
    assert.equal(env.file.path, path);
    assert.deepEqual(env.frontmatter, properties);
    assert.deepEqual(env.writes, []);
    assert.deepEqual(env.renames, []);
    assert.deepEqual(env.folders, []);
    assert.deepEqual(env.errors, []);
    assert.equal(env.modals.some(modal => modal instanceof env.classes.InputModal), false);
}

for (const type of [undefined, null, "", " \t ", [], ["", " "]]) {
    for (const autoRename of [true, false]) {
        test(`reshelving skips and reports an untyped note: ${JSON.stringify(type)}, rename=${autoRename}`, async () => {
            const properties = { ...original, ...(type === undefined ? {} : { fileClass: type }) };
            const env = await designationHost({ path, frontmatter: properties, cachedFrontmatter: { fileClass: "project" } });
            await env.reshelve(autoRename);
            assertUntouched(env, properties);
            assert.match(env.notices.at(-1), /Skipped.*inbox\/keep\.qmd.*no note type/i);
        });
    }
}

test("an untyped note without frontmatter is skipped before requesting a title", async () => {
    const env = await designationHost({ path, frontmatter: {}, rawContent: "# Untyped note\n\nKeep exactly.\n" });
    env.classes.InputModal.prototype.openAndGetValue = async () => { throw new Error("Unexpected title prompt"); };
    const before = await env.app.vault.read(env.file);
    await env.reshelve();
    assertUntouched(env, {});
    assert.equal(await env.app.vault.read(env.file), before);
    assert.match(env.notices.at(-1), /Skipped.*no note type/i);
});

for (const editProperties of [false, true]) {
    test(`bulk reshelving skips all changes to untyped notes: property edits=${editProperties}`, async () => {
        const env = await designationHost({ path, frontmatter: original });
        env.classes.VaultCurationModal.prototype.openAndGetValue = async () => ({
            directory: "inbox", recursive: true, includePattern: "", excludePattern: "",
            addMissingProperties: editProperties, removeProperties: editProperties ? "all" : "never",
            purgeEmptyProperties: editProperties, runSort: editProperties, sortMode: "alphabetical",
            runReshelve: true, autoRename: true,
        });
        await env.plugin.commands.get("curate-vault").callback();
        assertUntouched(env, original);
        assert.match(env.notices.at(-1), /skipped 1.*no note type/i);
        assert.doesNotMatch(env.notices.at(-1), /sorted|reshelved|purged|error/);
        assert.match(env.logs.flat().join("\n"), /Skipped inbox\/keep\.qmd: no note type/);
    });
}

for (const [binding, options] of Object.entries({
    tag: { frontmatter: { ...original, tags: ["project"] }, schemas: { project: { fields: [], mapWithTag: true } } },
    folder: { schemas: { project: { fields: [], filesPaths: ["inbox"] } } },
    bookmark: { schemas: { project: { fields: [], bookmarksGroups: ["Projects"] } }, bookmarks: [
        { type: "group", title: "Projects", items: [{ type: "file", path }] },
    ] },
    global: { providerSettings: { globalFileClass: "project" } },
})) {
    test(`reshelving still accepts a type resolved from a ${binding} binding`, async () => {
        const env = await designationHost({ path, frontmatter: original, source: "fileclass", ...options });
        await env.reshelve(false);
        assert.equal(env.file.path, "content/project/keep.qmd");
        assert.deepEqual(env.errors, []);
        assert.match(env.notices.at(-1), /Moved to new location/);
    });
}

test("explicit designation can give an untyped note its first type", async () => {
    const env = await designationHost({ path, frontmatter: original });
    await env.designate();
    assert.equal(env.frontmatter.fileClass, "project");
    assert.match(env.file.path, /^content\/project\//);
    assert.deepEqual(env.errors, []);
});

for (const id of ["rename-typed-note-file", "sort-properties", "sort-properties-schema", "sort-properties-alphabetical",
    "insert-missing-properties-alphabetical", "insert-missing-properties-schema", "append-missing-properties",
    "prepend-missing-properties", "clean-properties", "clean-properties-standard", "clean-properties-strict"]) {
    for (const menu of [false, true]) {
        test(`${id} skips and reports an untyped note from the ${menu ? "file menu" : "command palette"}`, async () => {
            const env = await designationHost({ path, frontmatter: original, active: !menu });
            env.classes.StringSuggesterModal.prototype.openAndGetValue = async () => "Enforce schema (default sort)";
            const command = env.plugin.commands.get(id);
            if (menu) await openFileMenu(env, env.file).actions.find(action => action.title === command.name).callback();
            else await command.callback();
            assertUntouched(env, original);
            assert.match(env.notices.at(-1), /Skipped.*inbox\/keep\.qmd.*no note type/i);
            assert.equal(env.notices.length, 1, "A skip must not also report success");
        });
    }
}

test("reshelving checks the configured type property using current disk values", async () => {
    const properties = { ...original, fileClass: "project", kind: "" };
    const env = await designationHost({ path, frontmatter: properties, cachedFrontmatter: { kind: "project" },
        settings: { propertyNames: { noteType: "kind" } },
    });
    await env.reshelve(false);
    assertUntouched(env, properties);
    assert.match(env.notices.at(-1), /Skipped.*no note type/i);
    env.changeFrontmatter({ ...properties, kind: "project" });
    await env.reshelve(false);
    assert.equal(env.file.path, "content/project/keep.qmd");
});

for (const action of ["Bulk reshelve", "Bulk curate typed note properties", "Bulk update names"]) {
    for (const palette of [false, true]) {
        // Bulk reshelve is a folder action; its palette equivalent is curation with reshelving enabled.
        test(`${action} reports an untyped file and continues with typed files (${palette ? "palette" : "folder menu"})`, async () => {
            const env = await designationHost({ path, frontmatter: { ...original, fileClass: "project" } });
            const untyped = new env.file.constructor("inbox/untyped.md");
            const folder = env.app.vault.getAbstractFileByPath("inbox");
            folder.children.unshift(untyped);
            env.app.vault.getRoot().children = [folder];
            const read = env.app.vault.read;
            env.app.vault.read = file => file === untyped ? Promise.resolve("# Untyped body\n") : read(file);
            env.classes.InputModal.prototype.openAndGetValue = async () => { throw new Error("Unexpected title prompt"); };
            const completion = palette
                ? env.plugin.commands.get(action === "Bulk update names" ? "bulk-rename-typed-note-files" : "curate-vault").callback()
                : openFileMenu(env, folder).actions.find(item => item.title === action).callback();
            const modal = env.modals.at(-1);
            if (palette && action === "Bulk reshelve") {
                modal.contentEl.rows.find(row => row.name === "Reshelve files").controls[0].change(true);
            }
            const submit = action === "Bulk update names" ? "Update names" : "Run";
            modal.contentEl.rows.flatMap(row => row.controls).find(control => control.text === submit).click();
            await completion;
            assert.equal(untyped.path, "inbox/untyped.md");
            assert.equal(await env.app.vault.read(untyped), "# Untyped body\n");
            assert.deepEqual(env.errors, []);
            assert.match(env.notices.at(-1), /skipped 1.*no note type/);
            assert.match(env.logs.flat().join("\n"), /Skipped inbox\/untyped\.md: no note type/);
            if (action === "Bulk curate typed note properties") assert.equal(env.writes.length, 1);
            else assert.equal(env.renames.length, 1);
        });
    }
}

test("file-menu reshelving reports an untyped clicked note", async () => {
    const env = await designationHost({ path, frontmatter: original, active: false });
    const completion = openFileMenu(env, env.file).actions.find(item => item.title === "Note file: Reshelve").callback();
    env.modals.at(-1).contentEl.rows.flatMap(row => row.controls).find(control => control.text === "Reshelve").click();
    await completion;
    assertUntouched(env, original);
    assert.match(env.notices.at(-1), /Skipped.*no note type/);
});
