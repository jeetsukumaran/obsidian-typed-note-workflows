import assert from "node:assert/strict";
import test from "node:test";
import { designationHost } from "./helpers/designation-host.mjs";
import { openFileMenu } from "./helpers/file-menu.mjs";

const metadata = { fileClass: "project", title: "New title", created: "2024-01-02T03:04:00", keep: "Preserve properties" };
const control = (modal, name) => modal.contentEl.rows.find(row => row.name === name).controls[0];
const click = (modal, text) => modal.contentEl.rows.flatMap(row => row.controls).find(button => button.text === text).click();
const fileAction = (actions, name) => actions.find(item => item.title === `Note file: ${name}`);
const noteCommandNames = env => ["Note file:", "Note properties:"].flatMap(prefix =>
    [...env.plugin.commands.values()].filter(command => command.name.startsWith(prefix) && command.id !== "create-new-typed-note").map(command => command.name));

for (const active of [false, true]) {
    for (const action of ["Sort", "Sort (schema order)", "Sort (alphabetical)", "Insert missing (alphabetical)",
        "Insert missing (schema order)", "Append missing", "Prepend missing", "Clean (interactive)", "Clean (standard)", "Clean (strict)"]) {
        test(`${action} changes the clicked note's properties with ${active ? "another active note" : "no active note"}`, async () => {
            const original = { extra: "Keep unless strict", blank: "", fileClass: "project", title: "Clicked title" };
            const env = await designationHost({ frontmatter: original, path: `inbox/clicked.${active ? "md" : "qmd"}` });
            const other = new env.file.constructor("other/active.md");
            env.app.workspace.getActiveFile = () => active ? other : null;
            env.classes.StringSuggesterModal.prototype.openAndGetValue = async () => "Enforce schema (default sort)";
            let confirmations = 0;
            env.classes.ConfirmModal.prototype.openAndGetValue = async () => { confirmations++; return true; };
            const { actions } = openFileMenu(env, env.file, active);
            await actions.find(item => item.title === `Note properties: ${action}`).callback();
            const strict = action === "Clean (strict)" || action === "Clean (interactive)";
            const expected = { ...original };
            if (!action.startsWith("Sort")) Object.assign(expected, { alpha: "", zeta: false, shared: null });
            if (action.startsWith("Clean")) delete expected.blank;
            if (strict) delete expected.extra;
            assert.deepEqual(env.frontmatter, expected);
            if (action !== "Append missing" && action !== "Prepend missing") assert.equal(Object.keys(env.frontmatter)[0], "fileClass");
            assert.equal(env.writes.length, 1);
            assert.equal(env.renames.length, 0);
            assert.equal(confirmations, action === "Clean (interactive)" ? 1 : 0);
            assert.deepEqual(env.errors, []);
        });
    }

    for (const cancel of [false, true]) {
        test(`file-menu designation ${cancel ? "cancels" : "saves"} the clicked note with ${active ? "another active note" : "no active note"}`, async () => {
            const env = await designationHost({ options: { updateFileLocation: false, removeProperties: "never" } });
            env.app.workspace.getActiveFile = () => active ? new env.file.constructor("other/active.md") : null;
            const original = structuredClone(env.frontmatter);
            const { actions } = openFileMenu(env, env.file);
            const completion = fileAction(actions, "Designate type").callback();
            const modal = env.modals.at(-1);
            click(modal, cancel ? "Cancel" : "Review properties");
            await completion;
            assert.equal(env.frontmatter.fileClass, cancel ? original.fileClass : "project");
            assert.equal(env.writes.length, cancel ? 0 : 1);
            assert.equal(env.renames.length, 0);
            assert.deepEqual(env.errors, []);
        });
    }
}

for (const stage of ["action", "confirmation"]) {
    test(`file-menu interactive cleanup can cancel at ${stage}`, async () => {
        const env = await designationHost({ frontmatter: { ...metadata, extra: "Remove only after confirmation" }, active: false });
        env.classes.StringSuggesterModal.prototype.openAndGetValue = async () => stage === "action" ? null : "Enforce schema (default sort)";
        env.classes.ConfirmModal.prototype.openAndGetValue = async () => false;
        const { actions } = openFileMenu(env, env.file);
        await actions.find(item => item.title === "Note properties: Clean (interactive)").callback();
        assert.equal(env.writes.length, 0);
        assert.deepEqual(env.errors, []);
    });
}

for (const active of [true, false]) {
    test(`folder-menu creation targets the clicked folder with ${active ? "another active note" : "no active note"}`, async () => {
        const env = await designationHost({ selection: "Selected body", settings: { filenameMappings: [[".*", "{{ title }}"]] } });
        env.app.workspace.getActiveFile = () => active ? new env.file.constructor("other/active.md") : null;
        env.classes.StringSuggesterModal.prototype.openAndGetValue = async () => "project";
        env.classes.TypedNotePropertiesModal.prototype.openAndSave = async function () {
            this.draft.properties.find(property => property.definition.name === "title").text = "Created from menu";
            return this.draft.save();
        };
        const { actions } = openFileMenu(env, env.app.vault.getAbstractFileByPath("inbox"));
        await fileAction(actions, "Create typed note").callback();
        assert.equal(env.created.length, 1);
        assert.equal(env.created[0].content.split("---\n").slice(2).join("---\n"), "");
        assert.deepEqual(env.opened, ["inbox/Created from menu.md"]);
        assert.equal(env.writes.length, 0);
        assert.deepEqual(env.errors, []);
    });
}

for (const cancel of ["configuration", "preview", "none"]) {
    test(`folder designation scopes its preview and writes to the clicked folder (cancel: ${cancel})`, async () => {
        const env = await designationHost({ path: "projects/clicked/note.qmd", active: false });
        const folder = env.app.vault.getAbstractFileByPath("projects/clicked");
        const ignored = new env.file.constructor("projects/clicked/ignored.md");
        const outside = new env.file.constructor("elsewhere/outside.md");
        folder.children.push(env.file, ignored);
        env.app.vault.getRoot().children.push(outside, folder);
        env.app.workspace.getActiveFile = () => outside;
        let previews = 0;
        env.classes.BulkDesignatePreviewModal.prototype.openAndGetValue = async function () {
            previews++;
            assert.deepEqual(this.entries.map(entry => entry.file.path), [env.file.path]);
            assert.equal(env.writes.length, 0);
            return cancel === "preview" ? null : { selectedFiles: this.entries.map(entry => entry.file) };
        };
        const { actions } = openFileMenu(env, folder);
        const completion = actions.find(item => item.title === "Bulk designate note type").callback();
        const modal = env.modals.at(-1);
        assert.equal(control(modal, "Directory").value, "projects/clicked");
        assert.equal(control(modal, "Recursive").value, true);
        control(modal, "Note type").change("project");
        control(modal, "Exclude pattern").change("ignored");
        control(modal, "Reshelve files").change(false);
        click(modal, cancel === "configuration" ? "Cancel" : "Preview →");
        await completion;
        assert.equal(previews, cancel === "configuration" ? 0 : 1);
        assert.equal(env.writes.length, cancel === "none" ? 1 : 0);
        assert.equal(env.frontmatter.fileClass, cancel === "none" ? "project" : "old");
        assert.equal(env.renames.length, 0);
        assert.deepEqual(env.errors, []);
    });
}

test("folder designation normalizes the vault root and allows changing scope", async () => {
    const env = await designationHost();
    const root = env.app.vault.getRoot();
    root.path = "/";
    const { actions } = openFileMenu(env, root);
    const completion = actions.find(item => item.title === "Bulk designate note type").callback();
    const modal = env.modals.at(-1);
    assert.equal(control(modal, "Directory").value, "");
    control(modal, "Directory").change("inbox");
    control(modal, "Recursive").change(false);
    control(modal, "Include pattern").change("no-match");
    click(modal, "Preview →");
    await completion;
    assert.equal(env.writes.length, 0);
    assert.match(env.notices.at(-1), /No files matched/);
});

for (const submenus of [true, false]) {
    test(`file menu groups only applicable note actions (submenus: ${submenus})`, async () => {
        const env = await designationHost();
        for (const extension of ["md", "qmd"]) {
            const file = new env.file.constructor(`notes/example.${extension}`);
            const { menu, group, noteTypeGroup, actions } = openFileMenu(env, file, submenus);
            assert.equal(group.title, "Typed Note Workflows");
            assert.equal(group.section, "typed-note-workflows");
            assert.equal(noteTypeGroup.title, "Designate type");
            assert.equal(noteTypeGroup.section, group.section);
            assert.equal(menu.items.length, submenus ? 2 : 4 + noteCommandNames(env).length);
            assert.equal(Boolean(group.isLabel), !submenus);
            assert.deepEqual(actions.map(item => item.title), noteCommandNames(env));
            assert.equal(fileAction(actions, "Create typed note"), undefined);
            assert.equal(env.plugin.commands.get("create-new-typed-note").name, "Note file: Create typed note");
            for (const action of actions) assert.equal(action.section,
                action.title.startsWith("Note file:") ? "typed-note-workflows-file" : "typed-note-workflows-properties");
        }
        const { actions } = openFileMenu(env, env.app.vault.getAbstractFileByPath("inbox"), submenus);
        assert.deepEqual(actions.map(item => item.title), ["Note file: Create typed note", "Bulk designate note type", "Bulk update names", "Bulk reshelve", "Bulk curate typed note properties"]);
        for (const command of env.plugin.commands.values()) {
            if (command.name.startsWith("Vault: Bulk ")) assert.ok(actions.some(item => item.title === command.name.slice("Vault: ".length)));
        }
        const schemaMenu = openFileMenu(env, env.app.vault.getAbstractFileByPath("types/project.md"), submenus);
        assert.deepEqual(schemaMenu.actions.map(item => item.title), [...noteCommandNames(env), "Rename note type", "Copy properties from…"]);
        for (const path of ["picture.png", "notes.base", "canvas.canvas"]) {
            const { menu } = openFileMenu(env, new env.file.constructor(path), submenus);
            assert.equal(menu.items.length, 0);
        }
    });

    for (const active of [false, true]) {
        for (const actionName of ["Update name", "Reshelve"]) {
            test(`${actionName} targets the clicked note with ${active ? "another active note" : "no active note"} (submenus: ${submenus})`, async () => {
                const env = await designationHost({ frontmatter: metadata, path: "inbox/clicked.qmd", active });
                const other = new env.file.constructor("other/active.md");
                env.app.workspace.getActiveFile = () => active ? other : null;
                const { actions } = openFileMenu(env, env.file, submenus);
                const completion = fileAction(actions, actionName).callback();
                if (actionName === "Reshelve") {
                    const modal = env.modals.at(-1);
                    assert.equal(control(modal, "Rename file").value, true);
                    click(modal, "Reshelve");
                }
                await completion;
                assert.equal(env.file.path, `${actionName === "Reshelve" ? "content/project" : "inbox"}/20240102T0304--New title.qmd`);
                assert.equal(other.path, "other/active.md");
                assert.deepEqual(env.frontmatter, metadata);
                assert.equal(env.writes.length, 0);
                assert.equal(env.errors.length, 0);
            });
        }
    }
}

for (const actionName of ["Bulk update names", "Bulk reshelve", "Bulk curate typed note properties"]) {
    const curation = actionName === "Bulk curate typed note properties";
    for (const cancel of [true, false]) {
        test(`folder ${actionName} preselects the clicked folder and ${cancel ? "cancels" : "processes only its notes"}`, async () => {
            const env = await designationHost({ frontmatter: metadata, path: "projects/clicked/old.md", active: false });
            const folder = env.app.vault.getAbstractFileByPath("projects/clicked");
            folder.children.push(env.file);
            const other = new env.file.constructor("elsewhere/active.md");
            env.app.workspace.getActiveFile = () => other;
            const { actions } = openFileMenu(env, folder);
            const completion = actions.find(item => item.title === actionName).callback();
            const modal = env.modals.at(-1);
            assert.equal(control(modal, "Directory").value, "projects/clicked");
            assert.equal(control(modal, "Recursive").value, true);
            if (actionName !== "Bulk update names") {
                assert.equal(control(modal, "Add missing schema properties").value, curation);
                assert.equal(control(modal, "Purge properties outside schema").value, curation ? "empty" : "never");
                assert.equal(control(modal, "Purge all empty properties").value, false);
                assert.equal(control(modal, "Sort properties").value, false);
                assert.equal(control(modal, "Reshelve files").value, !curation);
                assert.equal(control(modal, "Rename files when reshelving").value, true);
            }
            assert.equal(env.renames.length, 0, "Opening the menu action waits for the dialog submission");
            click(modal, cancel ? "Cancel" : actionName === "Bulk update names" ? "Update names" : "Run");
            await completion;
            assert.equal(env.file.path, cancel || curation ? "projects/clicked/old.md"
                : `${actionName === "Bulk reshelve" ? "content/project" : "projects/clicked"}/20240102T0304--New title.md`);
            assert.equal(other.path, "elsewhere/active.md");
            assert.equal(env.writes.length, curation && !cancel ? 1 : 0);
            assert.deepEqual(env.frontmatter, curation && !cancel ? { ...metadata, zeta: false, shared: null, alpha: "" } : metadata);
            assert.equal(env.errors.length, 0);
        });
    }

    test(`folder ${actionName} normalizes the vault root and keeps scope controls available`, async () => {
        const env = await designationHost({ frontmatter: metadata });
        const root = env.app.vault.getRoot();
        root.path = "/";
        const { actions } = openFileMenu(env, root);
        const completion = actions.find(item => item.title === actionName).callback();
        const modal = env.modals.at(-1);
        assert.equal(control(modal, "Directory").value, "");
        control(modal, "Directory").change("inbox");
        control(modal, "Recursive").change(false);
        control(modal, "Include pattern").change("no-match");
        control(modal, "Exclude pattern").change("ignored");
        click(modal, actionName === "Bulk update names" ? "Update names" : "Run");
        await completion;
        assert.equal(env.renames.length, 0);
        assert.match(env.notices.at(-1), /No files matched/);
    });
}

for (const folder of [false, true]) {
    test(`context-menu reshelving can preserve the filename (${folder ? "folder" : "file"})`, async () => {
        const original = { ...metadata, title: "" };
        const env = await designationHost({ frontmatter: original, path: "inbox/keep.qmd", active: false });
        const { actions } = openFileMenu(env, folder ? env.app.vault.getAbstractFileByPath("inbox") : env.file);
        const completion = (folder ? actions.find(item => item.title === "Bulk reshelve") : fileAction(actions, "Reshelve")).callback();
        const modal = env.modals.at(-1);
        control(modal, folder ? "Rename files when reshelving" : "Rename file").change(false);
        click(modal, folder ? "Run" : "Reshelve");
        await completion;
        assert.equal(env.file.path, "content/project/keep.qmd");
        assert.deepEqual(env.frontmatter, original);
        assert.equal(env.modals.length, 1);
        assert.equal(env.writes.length, 0);
        assert.equal(env.errors.length, 0);
    });
}

for (const active of [false, true]) {
    test(`note commands ${active ? "are available" : "are hidden"} without changing notes during palette checks`, async () => {
        const env = await designationHost({ active });
        const command = env.plugin.commands.get("sort-properties");
        const before = structuredClone(env.frontmatter);
        assert.equal(command.checkCallback(true), active);
        assert.deepEqual(env.frontmatter, before);
        assert.deepEqual(env.created, []);
        assert.deepEqual(env.notices, []);
    });
}
