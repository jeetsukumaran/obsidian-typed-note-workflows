import assert from "node:assert/strict";
import test from "node:test";
import { designationHost, original } from "./helpers/designation-host.mjs";

test("dialog exposes the requested defaults and dependent controls", async () => {
    const env = await designationHost({ settings: { defaultPropertySort: "alphabetical" } });
    const dialog = env.open();
    assert.equal(dialog.modal.contentEl.children[0].text, "Designate note type");
    for (const name of ["Update file location", "Auto-rename", "Auto-reshelve", "Add missing properties"]) {
        assert.equal(dialog.control(name).value, true);
    }
    assert.equal(dialog.control("Remove properties outside the new schema").value, "empty");
    assert.equal(dialog.control("Sort properties").value, "schema");
    assert.equal(dialog.row("New properties").settingEl.visible, false);
    dialog.control("Sort properties").change("none");
    assert.equal(dialog.row("New properties").settingEl.visible, true);
    assert.equal(dialog.control("New properties").value, "append");
    dialog.control("Update file location").change(false);
    assert.equal(dialog.row("Auto-rename").disabled, true);
    assert.equal(dialog.row("Auto-reshelve").disabled, true);
    dialog.control("Update file location").change(true);
    assert.equal(dialog.row("Auto-rename").disabled, false);
    dialog.click("Cancel");
    await dialog.completion;
    assert.equal(env.writes.length, 0);
    assert.equal(env.saves.length, 0);
});

test("default designation updates properties, filename, and folder in one action", async () => {
    const env = await designationHost({ cachedFrontmatter: { fileClass: "stale", title: "Wrong title" } });
    await env.designate();
    assert.equal(env.file.path, "content/project/20240102T0304--Current title.md");
    assert.equal(env.frontmatter.fileClass, "project");
    assert.equal(env.writes.length, 1);
    assert.equal(env.renames.length, 1);
    assert.deepEqual(Object.keys(env.frontmatter), [
        "fileClass", "title", "zeta", "shared", "alpha", "falseValue", "nested", "oldValue", "zero",
    ]);
    assert.match(env.notices.at(-1), /Designated to "project": added 2, removed 2/);
    assert.ok((await env.app.vault.read(env.file)).endsWith(env.body));
});

for (const removeProperties of ["empty", "all", "never"]) {
    for (const addMissingProperties of [true, false]) {
        for (const order of ["schema", "alphabetical", "append", "prepend"]) {
            test(`${removeProperties} removal, add=${addMissingProperties}, order=${order}`, async () => {
                const env = await designationHost({ options: {
                    updateFileLocation: false, removeProperties, addMissingProperties,
                    sortMode: ["append", "prepend"].includes(order) ? "none" : order,
                    newPropertiesPosition: order === "prepend" ? "prepend" : "append",
                } });
                await env.designate();
                assert.equal(env.errors.length, 0);
                assert.equal(env.frontmatter.fileClass, "project");
                assert.equal(env.frontmatter.title, original.title);
                assert.equal(env.frontmatter.shared, null, "present empty schema properties are preserved");
                const removed = removeProperties === "all"
                    ? ["oldValue", "blank", "zero", "falseValue", "emptyList", "nested"]
                    : removeProperties === "empty" ? ["blank", "emptyList"] : [];
                const existingKeys = Object.keys(original).filter(key => !removed.includes(key));
                for (const key of removed) assert.equal(Object.hasOwn(env.frontmatter, key), false);
                for (const key of existingKeys.filter(key => key !== "fileClass")) {
                    assert.deepEqual(env.frontmatter[key], original[key]);
                }
                const addedKeys = addMissingProperties ? ["zeta", "alpha"] : [];
                if (addMissingProperties) {
                    assert.equal(env.frontmatter.zeta, false);
                    assert.equal(env.frontmatter.alpha, "");
                    assert.equal(Object.hasOwn(env.frontmatter, "global"), false);
                } else {
                    for (const key of ["zeta", "alpha"]) assert.equal(Object.hasOwn(env.frontmatter, key), false);
                }
                const keys = Object.keys(env.frontmatter);
                if (order === "append") assert.deepEqual(keys, [...existingKeys, ...addedKeys]);
                if (order === "prepend") assert.deepEqual(keys, [...addedKeys, ...existingKeys]);
                if (order === "alphabetical") assert.deepEqual(keys, ["fileClass", ...[...existingKeys, ...addedKeys].filter(key => key !== "fileClass").sort()]);
                if (order === "schema") {
                    const schemaKeys = addMissingProperties ? ["title", "zeta", "shared", "alpha"] : ["title", "shared"];
                    assert.deepEqual(keys, ["fileClass", ...schemaKeys, ...existingKeys.filter(key => key !== "fileClass" && !schemaKeys.includes(key)).sort()]);
                }
                assert.equal(env.file.path, "inbox/20240102T0304--old-name.md");
                assert.equal(env.renames.length, 0);
            });
        }
    }
}

for (const updateFileLocation of [false, true]) {
    for (const autoRename of [false, true]) {
        for (const autoReshelve of [false, true]) {
            test(`location=${updateFileLocation}, rename=${autoRename}, reshelve=${autoReshelve}`, async () => {
                const env = await designationHost({ options: { updateFileLocation, autoRename, autoReshelve } });
                await env.designate();
                const folder = updateFileLocation && autoReshelve ? "content/project" : "inbox";
                const name = updateFileLocation && autoRename ? "20240102T0304--Current title.md" : "20240102T0304--old-name.md";
                assert.equal(env.file.path, `${folder}/${name}`);
            });
        }
    }
}

test("all submitted choices survive saving and plugin reload", async () => {
    const env = await designationHost();
    const dialog = env.open();
    dialog.control("New note type").change("old");
    dialog.control("Auto-rename").change(false);
    dialog.control("Auto-reshelve").change(false);
    dialog.control("Update file location").change(false);
    dialog.control("Add missing properties").change(false);
    dialog.control("Remove properties outside the new schema").change("never");
    dialog.control("Sort properties").change("none");
    dialog.control("New properties").change("prepend");
    dialog.click("Review properties");
    await dialog.completion;
    const expected = {
        targetNoteType: "old", updateFileLocation: false, autoRename: false, autoReshelve: false,
        addMissingProperties: false, removeProperties: "never", sortMode: "none", newPropertiesPosition: "prepend",
    };
    assert.deepEqual(env.saved.noteTypeDesignation, expected);
    await env.reload();
    assert.deepEqual(env.plugin.settings.noteTypeDesignation, expected);
    const reopened = env.open();
    assert.equal(reopened.control("New note type").value, "old");
    assert.equal(reopened.control("New properties").value, "prepend");
    assert.equal(reopened.row("New properties").settingEl.visible, true);
    assert.equal(reopened.row("Auto-rename").disabled, true);
    reopened.click("Cancel");
    await reopened.completion;
});

test("partial settings receive independent designation defaults without sharing mutable objects", async () => {
    const env = await designationHost({ settings: { noteTypeDesignation: undefined, propertyNames: { noteType: "kind" } } });
    const other = await designationHost();
    assert.equal(env.plugin.settings.noteTypeDesignation.removeProperties, "empty");
    env.plugin.settings.noteTypeDesignation.removeProperties = "all";
    assert.equal(other.plugin.settings.noteTypeDesignation.removeProperties, "empty");
    assert.equal(env.plugin.settings.propertyNames.noteType, "kind");
});

for (const migrated of [undefined, { targetNoteType: "project", removeProperties: "never" }]) {
    test(`legacy preferences migrate without losing choices (new preferences present: ${Boolean(migrated)})`, async () => {
        const legacy = { targetNoteType: "old", updateFileLocation: false, autoRename: false, autoReshelve: false,
            addMissingProperties: false, removeProperties: "all", sortMode: "none", newPropertiesPosition: "prepend" };
        const env = await designationHost({ settings: { noteTypeAssignment: legacy, noteTypeDesignation: migrated } });
        const expected = { ...legacy, ...migrated };
        assert.deepEqual(env.plugin.settings.noteTypeDesignation, expected);
        assert.equal(Object.hasOwn(env.plugin.settings, "noteTypeAssignment"), false);
        const dialog = env.open();
        assert.equal(dialog.control("New note type").value, expected.targetNoteType);
        assert.equal(dialog.control("Update file location").value, false);
        assert.equal(dialog.control("Remove properties outside the new schema").value, expected.removeProperties);
        dialog.click("Review properties");
        await dialog.completion;
        assert.equal(Object.hasOwn(env.saved, "noteTypeAssignment"), false);
        assert.deepEqual(env.saved.noteTypeDesignation, expected);
        await env.reload();
        assert.deepEqual(env.plugin.settings.noteTypeDesignation, expected);
        assert.deepEqual(env.errors, []);
    });
}

test("designation command labels retain the stored IDs used by existing hotkeys", async () => {
    const env = await designationHost();
    assert.equal(env.plugin.commands.get("assign-note-type").name, "Note file: Designate type");
    assert.equal(env.plugin.commands.get("bulk-assign-note-type").name, "Vault: Bulk designate note type");
});

test("cancel discards dialog edits and leaves remembered settings unchanged", async () => {
    const env = await designationHost();
    const before = globalThis.structuredClone(env.plugin.settings);
    const dialog = env.open();
    dialog.control("Remove properties outside the new schema").change("all");
    dialog.modal.close();
    await dialog.completion;
    assert.deepEqual(env.plugin.settings, before);
    assert.deepEqual(env.frontmatter, original);
});

test("a removed remembered type falls back to the current available type", async () => {
    const env = await designationHost({ options: { targetNoteType: "deleted" } });
    const dialog = env.open();
    assert.equal(dialog.control("New note type").value, "old");
    dialog.click("Cancel");
    await dialog.completion;
});

test("custom note type aliases are designated and protected from removal", async () => {
    const env = await designationHost({
        frontmatter: { kind: "old", title: "Keep title" },
        settings: { propertyNames: { noteType: "kind", title: "title" } },
        options: { removeProperties: "all", updateFileLocation: false },
    });
    await env.designate();
    assert.equal(env.frontmatter.kind, "project");
    assert.equal(Object.hasOwn(env.frontmatter, "fileClass"), false);
});

test("strict removal still renames using the current custom title and date properties", async () => {
    const env = await designationHost({
        frontmatter: { fileClass: "old", heading: "Current custom title", created: "2020-02-03T04:05:00", section: "work" },
        schemas: { old: { fields: [] }, project: { fields: [] } },
        settings: { propertyNames: { title: "heading" }, pathMappings: [["^(.*)$", "{{ section }}/$1"]] },
        options: { removeProperties: "all" },
    });
    await env.designate();
    assert.equal(env.file.path, "work/project/20200203T0405--Current custom title.md");
    assert.deepEqual(env.frontmatter, { fileClass: "project" });
});

test("location rules that are disabled are not evaluated", async () => {
    for (const mode of ["rename", "reshelve", "neither"]) {
        const env = await designationHost({
            settings: {
                pathMappings: [[mode === "rename" ? "[" : ".*", "target"]],
                filenameMappings: [[mode === "reshelve" ? "[" : ".*", "renamed"]],
            },
            options: { updateFileLocation: mode !== "neither", autoRename: mode === "rename", autoReshelve: mode === "reshelve" },
        });
        await env.designate();
        assert.equal(env.errors.length, 0);
    }
});

test("reshelving preserves Quarto extensions and rename-only keeps root notes at root", async () => {
    const quarto = await designationHost({ path: "inbox/20240102T0304--note.qmd" });
    await quarto.designate();
    assert.equal(quarto.file.path, "content/project/20240102T0304--Current title.qmd");
    const root = await designationHost({ path: "20240102T0304--note.md", options: { autoReshelve: false } });
    await root.designate();
    assert.equal(root.file.path, "20240102T0304--Current title.md");
});

test("a new discriminator obeys prepend/append even with optional properties disabled", async () => {
    for (const newPropertiesPosition of ["prepend", "append"]) {
        const env = await designationHost({ frontmatter: { title: "Untyped" }, options: {
            updateFileLocation: false, addMissingProperties: false, sortMode: "none", newPropertiesPosition,
        } });
        await env.designate();
        assert.deepEqual(Object.keys(env.frontmatter), newPropertiesPosition === "prepend" ? ["fileClass", "title"] : ["title", "fileClass"]);
    }
});

test("reads empty, absent, CRLF, BOM, and alternative-delimiter properties", async () => {
    for (const rawContent of ["Body only", "---\n---\nBody", "\uFEFF---\r\n{}\r\n---\r\nBody", "---\n{}\n...\nBody"]) {
        const env = await designationHost({ frontmatter: {}, rawContent, options: { updateFileLocation: false, addMissingProperties: false } });
        await env.designate();
        assert.deepEqual(env.frontmatter, { fileClass: "project" });
    }
});

test("rejects malformed or non-mapping properties without writing", async () => {
    for (const rawContent of ["---\n{}", "---\ninvalid: [\n---", "---\n[]\n---", "---\n42\n---"]) {
        const env = await designationHost({ rawContent });
        await env.designate();
        assert.equal(env.writes.length, 0);
        assert.equal(env.errors.length, 1);
    }
});

test("unreadable target schemas prevent designation and deletion", async () => {
    const env = await designationHost({ schemas: { project: null }, options: { removeProperties: "all" } });
    await env.designate();
    assert.deepEqual(env.frontmatter, original);
    assert.match(env.notices.at(-1), /No property schema available/);
});

test("collisions leave both the note path and properties unchanged", async () => {
    const env = await designationHost({ collision: "content/project/20240102T0304--Current title.md" });
    await env.designate();
    assert.deepEqual(env.frontmatter, original);
    assert.equal(env.writes.length, 0);
    assert.equal(env.renames.length, 0);
    assert.match(env.notices.at(-1), /Destination already exists/);
});

for (const failure of ["read", "save", "folder", "write"]) {
    test(`${failure} failure does not change properties or move the note`, async () => {
        const env = await designationHost({ failure });
        await env.designate();
        assert.deepEqual(env.frontmatter, original);
        assert.equal(env.writes.length, 0);
        assert.equal(env.renames.length, failure === "write" ? 2 : 0);
        assert.equal(env.file.path, "inbox/20240102T0304--old-name.md");
        assert.match(env.notices.at(-1), /Could not designate note type/);
    });
}

test("rename failure leaves all properties untouched", async () => {
    const env = await designationHost({ failure: "rename" });
    await env.designate();
    assert.deepEqual(env.frontmatter, original);
    assert.equal(env.file.path, "inbox/20240102T0304--old-name.md");
    assert.match(env.notices.at(-1), /Could not designate note type: Rename failed/);
});

test("concurrent properties edits are preserved and invalidate the prepared designation", async () => {
    const env = await designationHost({ beforeUpdate: fm => ({ ...fm, title: "Concurrent edit" }) });
    await env.designate();
    assert.equal(env.frontmatter.title, "Concurrent edit");
    assert.equal(env.frontmatter.fileClass, "old");
    assert.equal(env.writes.length, 0);
    assert.equal(env.renames.length, 2);
    assert.equal(env.file.path, "inbox/20240102T0304--old-name.md");
    assert.match(env.notices.at(-1), /note changed/);
});

test("no active note, unsupported files, and empty type folders do not open the dialog", async () => {
    for (const options of [{ active: false }, { path: "picture.png" }, { schemas: {} }]) {
        const env = await designationHost(options);
        await env.plugin.commands.get("assign-note-type").callback();
        assert.equal(env.modals.length, 0);
        assert.equal(env.writes.length, 0);
    }
});

test("the existing reshelve command still uses the same title and date rules", async () => {
    const env = await designationHost();
    await env.reshelve();
    assert.equal(env.file.path, "content/old/20240102T0304--Current title.md");
    assert.deepEqual(env.frontmatter, original);
});
