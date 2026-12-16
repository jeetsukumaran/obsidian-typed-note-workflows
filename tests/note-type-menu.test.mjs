import assert from "node:assert/strict";
import test from "node:test";
import { designationHost } from "./helpers/designation-host.mjs";
import { openFileMenu } from "./helpers/file-menu.mjs";

const control = (modal, name) => modal.contentEl.rows.find(row => row.name === name).controls[0];
const click = (modal, text) => modal.contentEl.rows.flatMap(row => row.controls).find(button => button.text === text).click();
const nextTurn = () => new Promise(resolve => setImmediate(resolve));
const schemas = { zebra: { fields: [] }, "nested/Research": { fields: [] }, alpha: { fields: [] } };

for (const source of ["none", "fileclass", "metadata-menu"]) {
    test(`Designate type lists the current ${source} type list and designates using its type property`, async () => {
        const env = await designationHost({ source, schemas, providerSettings: { fileClassAlias: "kind" },
            settings: { noteTypesPath: source === "none" ? "types" : null }, options: { updateFileLocation: false } });
        const { menu, noteTypeGroup, noteTypes } = openFileMenu(env, env.file);
        assert.ok(menu.items.includes(noteTypeGroup), "Designate type is a top-level item");
        assert.deepEqual(noteTypes.map(item => item.title), ["alpha", "nested/Research", "zebra"]);
        const completion = noteTypes.find(item => item.title === "nested/Research").callback();
        const modal = env.modals.at(-1);
        assert.equal(control(modal, "New note type").value, "nested/Research");
        click(modal, "Review properties");
        await completion;
        assert.equal(env.frontmatter[source === "none" ? "fileClass" : "kind"], "nested/Research");
        assert.equal(env.writes.length, 1);
        assert.deepEqual(env.errors, []);
    });
}

for (const submenus of [true, false]) {
    for (const active of [true, false]) {
        test(`Designate type designates only the clicked note (submenus: ${submenus}, active note: ${active})`, async () => {
            const env = await designationHost({ schemas, path: `inbox/clicked.${active ? "md" : "qmd"}`,
                options: { targetNoteType: "alpha", updateFileLocation: false, removeProperties: "never" } });
            const other = new env.file.constructor("other/active.md");
            env.app.workspace.getActiveFile = () => active ? other : null;
            const { noteTypeGroup, noteTypes } = openFileMenu(env, env.file, submenus);
            assert.equal(Boolean(noteTypeGroup.isLabel), !submenus);
            const completion = noteTypes.find(item => item.title === "nested/Research").callback();
            const modal = env.modals.at(-1);
            assert.equal(control(modal, "New note type").value, "nested/Research", "Clicked type overrides remembered selection");
            assert.equal(control(modal, "Update file location").value, false);
            assert.equal(control(modal, "Remove properties outside the new schema").value, "never");
            assert.equal(env.writes.length, 0, "Opening the action does not change properties");
            click(modal, "Review properties");
            await completion;
            assert.equal(env.frontmatter.fileClass, "nested/Research");
            assert.equal(env.writes.length, 1, "The host rejects writes to any other note");
            assert.equal(other.path, "other/active.md");
            assert.equal(env.renames.length, 0);
            assert.deepEqual(env.errors, []);
        });
    }
}

for (const stage of ["configuration", "properties"]) {
    test(`Designate type can cancel at the ${stage} stage without changing a note`, async () => {
        const env = await designationHost({ interactiveDesignation: true, options: { updateFileLocation: false } });
        const original = structuredClone(env.frontmatter);
        const completion = openFileMenu(env, env.file).noteTypes.find(item => item.title === "project").callback();
        if (stage === "properties") {
            click(env.modals.at(-1), "Review properties");
            await nextTurn();
            assert.equal(env.modals.length, 2);
        }
        click(env.modals.at(-1), "Cancel");
        await completion;
        assert.deepEqual(env.frontmatter, original);
        assert.equal(env.writes.length, 0);
        assert.equal(env.renames.length, 0);
        assert.deepEqual(env.errors, []);
    });
}

for (const cancel of ["configuration", "preview", "none"]) {
    test(`folder Designate type previews its descendants and designates only checked notes (cancel: ${cancel})`, async () => {
        const env = await designationHost({ path: "scope/note.md", schemas });
        const folder = env.app.vault.getAbstractFileByPath("scope");
        const nested = new folder.constructor("scope/nested");
        const child = new env.file.constructor("scope/nested/child.qmd");
        const unchecked = new env.file.constructor("scope/unchecked.md");
        const excluded = new env.file.constructor("scope/ignored.md");
        const outside = new env.file.constructor("scope-other/outside.md");
        const attachment = new env.file.constructor("scope/image.png");
        folder.children.push(env.file, nested, unchecked, excluded, attachment);
        nested.children.push(child);
        env.app.vault.getRoot().children = [folder, outside];
        env.app.workspace.getActiveFile = () => outside;
        const notes = [env.file, child, unchecked, excluded, outside];
        const contents = new Map(notes.map(file => [file, { fileClass: "alpha", title: file.basename }]));
        const before = structuredClone([...contents.values()]);
        const updates = [];
        const read = env.app.vault.read;
        env.app.vault.read = async file => contents.has(file) ? `---\n${JSON.stringify(contents.get(file))}\n---\nBody\n` : read(file);
        env.app.fileManager.processFrontMatter = async (file, update) => {
            assert.ok(contents.has(file));
            update(contents.get(file));
            updates.push(file.path);
        };
        const getCache = env.app.metadataCache.getFileCache;
        env.app.metadataCache.getFileCache = file => contents.has(file) ? { frontmatter: contents.get(file) } : getCache(file);
        const completion = openFileMenu(env, folder).noteTypes.find(item => item.title === "nested/Research").callback();
        const modal = env.modals.at(-1);
        assert.equal(control(modal, "Note type").value, "nested/Research");
        assert.equal(control(modal, "Directory").value, "scope");
        assert.equal(control(modal, "Recursive").value, true);
        control(modal, "Exclude pattern").change("ignored");
        control(modal, "Clean properties").change(false);
        control(modal, "Sort properties").change(false);
        control(modal, "Reshelve files").change(false);
        click(modal, cancel === "configuration" ? "Cancel" : "Preview →");
        if (cancel !== "configuration") {
            await nextTurn();
            const preview = env.modals.at(-1);
            assert.equal(preview.contentEl.children[0].text, "Preview: bulk designate note type");
            const rows = preview.contentEl.children.find(child => child.cls === "tnw-bulk-preview-list").children;
            assert.deepEqual(rows.map(row => row.children[1].text), [env.file.path, child.path, unchecked.path]);
            assert.deepEqual([...contents.values()], before, "Preview does not write properties");
            const checkbox = rows.at(-1).children[0];
            checkbox.checked = false;
            checkbox.listeners.get("change")();
            click(preview, cancel === "preview" ? "Cancel" : "Designate");
        }
        await completion;
        assert.deepEqual(updates, cancel === "none" ? [env.file.path, child.path] : []);
        assert.deepEqual([...contents.values()], before.map((properties, index) =>
            cancel === "none" && index < 2 ? { ...properties, fileClass: "nested/Research" } : properties));
        assert.equal(env.renames.length, 0);
        assert.deepEqual(env.errors, []);
    });
}

for (const submenus of [true, false]) {
    test(`root Designate type uses the vault scope (submenus: ${submenus})`, async () => {
        const env = await designationHost();
        const root = env.app.vault.getRoot();
        root.path = "/";
        const completion = openFileMenu(env, root, submenus).noteTypes.find(item => item.title === "project").callback();
        const modal = env.modals.at(-1);
        assert.equal(control(modal, "Directory").value, "");
        assert.equal(control(modal, "Note type").value, "project");
        click(modal, "Cancel");
        await completion;
        assert.equal(env.writes.length, 0);
    });
}

for (const folder of [false, true]) {
    test(`Designate type refreshes on opening and refuses a removed type (${folder ? "folder" : "file"})`, async () => {
        const env = await designationHost();
        const target = folder ? env.app.vault.getAbstractFileByPath("inbox") : env.file;
        const originalMenu = openFileMenu(env, target);
        const files = env.app.vault.getMarkdownFiles();
        env.app.vault.getMarkdownFiles = () => files.filter(file => file.path !== "types/project.md");
        const refreshed = openFileMenu(env, target);
        assert.deepEqual(refreshed.noteTypes.map(item => item.title), ["old"]);
        await originalMenu.noteTypes.find(item => item.title === "project").callback();
        assert.equal(env.modals.length, 0);
        assert.equal(env.writes.length, 0);
        assert.match(env.notices.at(-1), /no longer available/);
        env.app.vault.getMarkdownFiles = () => files.concat(new env.file.constructor("types/new.md"));
        assert.deepEqual(openFileMenu(env, target).noteTypes.map(item => item.title), ["new", "old", "project"]);
    });

    test(`Designate type is disabled without types and opening the ${folder ? "folder" : "file"} menu stays quiet`, async () => {
        const env = await designationHost({ schemas: {} });
        const { noteTypeGroup, noteTypes, actions } = openFileMenu(env, folder ? env.app.vault.getAbstractFileByPath("inbox") : env.file);
        assert.equal(noteTypeGroup.disabled, true);
        assert.deepEqual(noteTypes, []);
        assert.ok(actions.some(item => item.title === (folder ? "Bulk designate note type" : "Note file: Designate type")));
        assert.deepEqual(env.notices, []);
        assert.equal(env.writes.length, 0);
    });
}
