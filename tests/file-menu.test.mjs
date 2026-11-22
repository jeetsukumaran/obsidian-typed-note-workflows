import assert from "node:assert/strict";
import test from "node:test";
import { assignmentHost } from "./helpers/assignment-host.mjs";
import { openFileMenu } from "./helpers/file-menu.mjs";

const metadata = { fileClass: "project", title: "New title", created: "2024-01-02T03:04:00", keep: "Preserve metadata" };
const control = (modal, name) => modal.contentEl.rows.find(row => row.name === name).controls[0];
const click = (modal, text) => modal.contentEl.rows.flatMap(row => row.controls).find(button => button.text === text).click();

for (const submenus of [true, false]) {
    test(`file menu groups only applicable note actions (submenus: ${submenus})`, async () => {
        const env = await assignmentHost();
        for (const extension of ["md", "qmd"]) {
            const file = new env.file.constructor(`notes/example.${extension}`);
            const { menu, group, actions } = openFileMenu(env, file, submenus);
            assert.equal(group.title, "Typed Note Workflows");
            assert.equal(group.section, "typed-note-workflows");
            assert.equal(menu.items.length, submenus ? 1 : 3);
            assert.equal(Boolean(group.isLabel), !submenus);
            assert.deepEqual(actions.map(item => item.title), ["Update name", "Reshelve"]);
        }
        const { actions } = openFileMenu(env, env.app.vault.getAbstractFileByPath("inbox"), submenus);
        assert.deepEqual(actions.map(item => item.title), ["Bulk update names", "Bulk reshelve", "Bulk curate typed note metadata"]);
        const schemaMenu = openFileMenu(env, env.app.vault.getAbstractFileByPath("types/project.md"), submenus);
        assert.deepEqual(schemaMenu.actions.map(item => item.title), ["Update name", "Reshelve", "Rename note type", "Copy fields from…"]);
        for (const path of ["picture.png", "catalog.base", "canvas.canvas"]) {
            const { menu } = openFileMenu(env, new env.file.constructor(path), submenus);
            assert.equal(menu.items.length, 0);
        }
    });

    for (const active of [false, true]) {
        for (const actionName of ["Update name", "Reshelve"]) {
            test(`${actionName} targets the clicked note with ${active ? "another active note" : "no active note"} (submenus: ${submenus})`, async () => {
                const env = await assignmentHost({ frontmatter: metadata, path: "inbox/clicked.qmd", active });
                const other = new env.file.constructor("other/active.md");
                env.app.workspace.getActiveFile = () => active ? other : null;
                const { actions } = openFileMenu(env, env.file, submenus);
                const completion = actions.find(item => item.title === actionName).callback();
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

for (const actionName of ["Bulk update names", "Bulk reshelve", "Bulk curate typed note metadata"]) {
    const curation = actionName === "Bulk curate typed note metadata";
    for (const cancel of [true, false]) {
        test(`folder ${actionName} preselects the clicked folder and ${cancel ? "cancels" : "processes only its notes"}`, async () => {
            const env = await assignmentHost({ frontmatter: metadata, path: "projects/clicked/old.md", active: false });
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
                assert.equal(control(modal, "Add missing schema fields").value, curation);
                assert.equal(control(modal, "Purge fields outside schema").value, curation ? "empty" : "never");
                assert.equal(control(modal, "Purge all empty fields").value, false);
                assert.equal(control(modal, "Sort frontmatter").value, false);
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
        const env = await assignmentHost({ frontmatter: metadata });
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
        const env = await assignmentHost({ frontmatter: original, path: "inbox/keep.qmd", active: false });
        const { actions } = openFileMenu(env, folder ? env.app.vault.getAbstractFileByPath("inbox") : env.file);
        const completion = actions.find(item => item.title === (folder ? "Bulk reshelve" : "Reshelve")).callback();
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
