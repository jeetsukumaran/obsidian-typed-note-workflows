import assert from "node:assert/strict";
import console from "node:console";
import { createRequire } from "node:module";
import { fileURLToPath, URL } from "node:url";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const bundleSource = (await build({
    stdin: {
        contents: 'export { default } from "./src/main"; export { BulkDesignateNoteTypeModal } from "./src/modals/BulkDesignateNoteTypeModal"; export { BulkDesignatePreviewModal } from "./src/modals/BulkDesignatePreviewModal"; export { StringSuggesterModal } from "./src/modals/SuggesterModal"; export { ConfirmModal } from "./src/modals/ConfirmModal"; export { InputModal } from "./src/modals/InputModal"; export { ReshelveModal } from "./src/modals/ReshelveModal"; export { BulkRenameFilesModal } from "./src/modals/BulkRenameFilesModal"; export { VaultCurationModal } from "./src/modals/VaultCurationModal"; export { TypedNotePropertiesModal } from "./src/modals/TypedNotePropertiesModal";',
        resolveDir: fileURLToPath(new URL("../../", import.meta.url)),
    },
    bundle: true, packages: "external", platform: "node", format: "cjs", write: false,
})).outputFiles[0].text;
const clone = value => globalThis.structuredClone(value);

// JSON mappings are valid YAML. The host mock accepts this subset; Obsidian
// remains responsible for YAML parsing/serialization in the installed plugin.
const parseYaml = text => text.trim() ? JSON.parse(text) : null;

export const targetSchema = {
    fields: [
        { id: "a", name: "alpha", type: "Input" },
        { id: "t", name: "title", type: "Input" },
        { id: "z", name: "zeta", type: "Checkbox" },
        { id: "s", name: "shared", type: "Number" },
    ],
    fieldsOrder: ["t", "z", "s", "a"],
};
export const original = {
    oldValue: "keep unless removed",
    fileClass: "old",
    blank: "",
    title: "Current title",
    shared: null,
    zero: 0,
    falseValue: false,
    emptyList: [],
    nested: { keep: ["[[Link]]"] },
};

export async function designationHost({
    frontmatter = original,
    cachedFrontmatter = frontmatter,
    options = {},
    settings = {},
    schemas = { old: { fields: [] }, project: targetSchema },
    path = "inbox/20240102T0304--old-name.md",
    active = true,
    rawContent,
    collision,
    failure,
    beforeUpdate,
    source = "metadata-menu",
    providerSettings = {},
    providerApi,
    cachedTags = [],
    bookmarks = [],
    afterRename,
    selection = "",
    extraFiles = {},
    runtime = {},
    interactiveDesignation = false,
    basesAdapter = { isBasesAvailable: () => false },
    generateLink = (target, sourcePath, _subpath, alias) => `[[${target.path.replace(/\.md$/, "")}${alias ? `|${alias}` : ""}]]`,
} = {}) {
    const notices = [], errors = [], logs = [], writes = [], renames = [], folders = [], saves = [], modals = [], created = [], opened = [], settingTabs = [];
    let saved = { noteTypesPath: "types", noteTypeDesignation: { targetNoteType: "project", ...options }, ...settings };
    let current = clone(frontmatter);
    const body = "# Body\n\nKeep this text and [[link]].\n";
    class TFile {
        constructor(filePath) { this.path = filePath; this.stat = { ctime: 1700000000000 }; }
        get name() { return this.path.split("/").at(-1); }
        get extension() { return this.name.split(".").at(-1); }
        get basename() { return this.name.slice(0, -this.extension.length - 1); }
    }
    class TFolder { constructor(folderPath) { this.path = folderPath; this.children = []; } }
    const file = new TFile(path);
    const noteTypeFiles = Object.keys(schemas).map(name => new TFile(`types/${name}.md`));
    const existing = new Map([["types", new TFolder("types")], ["inbox", new TFolder("inbox")]]);
    const parentParts = path.split("/").slice(0, -1);
    for (let length = 1; length <= parentParts.length; length++) {
        const parentPath = parentParts.slice(0, length).join("/");
        if (!existing.has(parentPath)) existing.set(parentPath, new TFolder(parentPath));
    }
    for (const noteTypeFile of noteTypeFiles) existing.set(noteTypeFile.path, noteTypeFile);
    for (const path of Object.keys(extraFiles)) existing.set(path, new TFile(path));
    if (collision) existing.set(collision, new TFile(collision));
    const rootFolder = new TFolder("");
    rootFolder.children.push(file);
    existing.get("inbox").children.push(file);
    const app = {
        workspace: { activeEditor: { editor: { getSelection: () => selection } }, getActiveFile: () => active ? file : null, on: () => ({}), getLeaf: () => ({ openFile: async target => opened.push(target.path) }) },
        vault: {
            getAbstractFileByPath: name => name === file.path ? file : existing.get(name) ?? null,
            getMarkdownFiles: () => [...noteTypeFiles, ...created.filter(entry => entry.path.endsWith(".md")).map(entry => existing.get(entry.path)), file],
            getFiles: () => [...existing.values()].filter(item => item instanceof TFile).concat(file),
            getRoot: () => rootFolder,
            getAllFolders: () => [...existing.values()].filter(item => item instanceof TFolder),
            async read(target) {
                if (target.path in extraFiles) return extraFiles[target.path];
                const name = target.path.slice("types/".length, -3);
                if (target !== file && Object.hasOwn(schemas, name)) return `---\n${JSON.stringify(schemas[name])}\n---\n`;
                assert.equal(target, file);
                if (failure === "read") throw new Error("Read failed");
                return rawContent ?? `---\n${JSON.stringify(current, null, 2)}\n---\n${body}`;
            },
            async process(target, transform) {
                const content = await this.read(target);
                const updated = transform(content);
                extraFiles[target.path] = updated;
                return updated;
            },
            async create(path, content) {
                if (failure === "create") throw new Error("Create failed");
                if (existing.has(path)) throw new Error("File exists");
                const target = new TFile(path); created.push({ path, content }); existing.set(path, target); return target;
            },
            async createFolder(name) {
                if (failure === "folder") throw new Error("Folder creation failed");
                folders.push(name);
                existing.set(name, new TFolder(name));
            },
        },
        metadataCache: {
            getFileCache: target => target !== file && schemas[target.path.slice("types/".length, -3)] === null ? null : ({ frontmatter: target === file ? cachedFrontmatter : schemas[target.path.slice("types/".length, -3)], tags: target === file ? cachedTags.map(tag => ({ tag })) : [] }),
            getFirstLinkpathDest: path => app.vault.getFiles().find(target => target.path === path || target.path === path + ".md" || target.basename === path) ?? null,
        },
        fileManager: {
            generateMarkdownLink: generateLink,
            async processFrontMatter(target, callback) {
                assert.equal(target, file);
                if (failure === "write") throw new Error("Write failed");
                if (beforeUpdate) current = beforeUpdate(current, file);
                const next = clone(current);
                assert.equal(callback(next), undefined);
                current = next;
                writes.push(clone(current));
            },
            async renameFile(target, destination) {
                assert.equal(target, file);
                if (failure === "rename") throw new Error("Rename failed");
                assert.equal(existing.has(destination), false);
                renames.push(destination);
                file.path = destination;
                afterRename?.(file, schemas);
            },
        },
        internalPlugins: { plugins: { bookmarks: { instance: { getBookmarks: () => bookmarks } } } },
        plugins: { plugins: source === "none" ? {} : {
            [source]: { settings: { classFilesPath: "types/", fileClassAlias: "fileClass", presetFields: [{ name: "global", type: "Multi" }], ...providerSettings }, api: providerApi },
        } },
    };

    class Element {
        constructor() { this.rows = []; this.children = []; this.visible = true; this.listeners = new Map(); }
        empty() { this.rows = []; this.children = []; }
        createEl(tag, props = {}) { const child = Object.assign(new Element(), { tag, ...props }); this.children.push(child); return child; }
        createDiv(props) { return this.createEl("div", props); }
        createSpan(props) { return this.createEl("span", props); }
        addClass(value) { this.cls = [this.cls, value].filter(Boolean).join(" "); }
        setText(value) { this.text = value; }
        setAttribute(key, value) { this[key] = value; }
        setAttr(key, value) { this.setAttribute(key, value); }
        addEventListener(event, callback) { this.listeners.set(event, callback); }
        querySelector() { return null; }
        querySelectorAll() { return []; }
        scrollIntoView() {}
        remove() { this.removed = true; }
        toggle(value) { this.visible = value; }
        setCssProps(value) { this.cssProps = value; }
    }
    class Control {
        constructor(row) { this.row = row; this.options = new Map(); this.selectEl = new Element(); }
        setValue(value) { this.value = value; return this; }
        addOption(key, label) { this.options.set(key, label); return this; }
        setButtonText(value) { this.text = value; return this; }
        setCta() { return this; }
        setDestructive() { return this; }
        setIcon(value) { this.icon = value; return this; }
        setTooltip(value) { this.tooltip = value; return this; }
        setDisabled(value) { this.disabled = value; return this; }
        onChange(callback) { this.callback = callback; return this; }
        onClick(callback) { this.callback = callback; return this; }
        change(value) { assert.ok(!this.row.disabled && !this.disabled); this.setValue(value); return this.callback(value); }
        click() { assert.ok(!this.disabled); return this.callback(); }
    }
    class TextControl extends Control {
        constructor(row) {
            super(row);
            this.listeners = new Map();
            this.inputEl = {
                value: "",
                addEventListener: (event, callback) => this.listeners.set(event, callback),
                focus() {}, select() {},
                setAttribute(key, value) { this[key] = value; },
            };
        }
        setPlaceholder(value) { this.placeholder = value; return this; }
        setValue(value) { this.inputEl.value = value; return super.setValue(value); }
        getValue() { return this.inputEl.value; }
    }
    class Setting {
        constructor(parent) { this.settingEl = new Element(); this.controls = []; parent.rows.push(this); }
        setName(name) { this.name = name; return this; }
        setDesc(description) { this.description = description; return this; }
        setHeading() { this.heading = true; return this; }
        setClass(value) { this.settingEl.addClass(value); return this; }
        setDisabled(disabled) { this.disabled = disabled; return this; }
        addControl(callback) { const control = new Control(this); this.controls.push(control); callback(control); return this; }
        addDropdown(callback) { return this.addControl(callback); }
        addToggle(callback) { return this.addControl(callback); }
        addButton(callback) { return this.addControl(callback); }
        addExtraButton(callback) { return this.addControl(callback); }
        addText(callback) { const control = new TextControl(this); this.controls.push(control); callback(control); return this; }
        addTextArea(callback) { return this.addText(control => { control.inputEl.tag = "textarea"; callback(control); }); }
    }
    class Modal {
        constructor() { this.app = app; this.contentEl = new Element(); this.modalEl = new Element(); }
        open() { modals.push(this); this.onOpen(); }
        close() { this.onClose(); }
    }
    class Plugin {
        constructor() { this.app = app; this.commands = new Map(); this.manifest = { name: "Typed Note Workflows" }; }
        async loadData() { return clone(saved); }
        async saveData(value) {
            if (failure === "save") throw new Error("Save failed");
            saved = clone(value); saves.push(saved);
        }
        addCommand(command) { this.commands.set(command.id, command); }
        addSettingTab(tab) { settingTabs.push(tab); }
        registerEvent() {}
    }
    const module = { exports: {} };
    new Function("require", "module", "exports", "console", "window", bundleSource)(
        name => name === "obsidian" ? {
            Plugin, Modal, Setting, TFile, TFolder,
            SuggestModal: class { setPlaceholder() {} setInstructions() {} },
            PluginSettingTab: class {
                constructor() { this.containerEl = new Element(); }
                update() { this.settingItems = this.getSettingDefinitions(); }
            },
            Notice: class { constructor(message) { notices.push(message); } },
            parseYaml, normalizePath: value => value.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+|\/+$/g, ""),
            stringifyYaml: value => JSON.stringify(value, null, 2),
            moment: () => ({ format: format => `formatted:${format}` }),
            ...runtime,
        } : name === "obsidian-bases-adapter" ? basesAdapter : require(name),
        module, module.exports, { ...console, error: (...args) => errors.push(args), warn: (...args) => logs.push(args) },
        { setTimeout: callback => callback() },
    );
    let plugin = new module.exports.default();
    await plugin.onload();
    const openEditor = module.exports.TypedNotePropertiesModal.prototype.openAndSave;
    module.exports.TypedNotePropertiesModal.prototype.openAndSave = function () {
        // Policy/relocation tests submit the unchanged draft; editor tests exercise the actual UI.
        return !interactiveDesignation && this.options.submitLabel === "Designate note type" ? this.draft.save() : openEditor.call(this);
    };
    return {
        file, app, notices, errors, logs, writes, renames, folders, saves, modals, body, created, opened, settingTabs, classes: module.exports,
        get plugin() { return plugin; },
        get frontmatter() { return current; },
        get saved() { return saved; },
        changeFrontmatter(value) { current = clone(value); },
        renderSetting(definition) {
            const setting = new Setting(new Element()).setName(definition.name).setDesc(definition.desc);
            definition.render(setting);
            return setting;
        },
        async reload() { plugin = new module.exports.default(); await plugin.onload(); },
        open() {
            const command = plugin.commands.get("assign-note-type");
            assert.equal(command?.name, "Note file: Designate type");
            const completion = command.callback();
            const modal = modals.at(-1);
            const row = name => modal.contentEl.rows.find(item => item.name === name);
            const control = name => row(name).controls[0];
            const click = text => modal.contentEl.rows.flatMap(item => item.controls).find(item => item.text === text).click();
            return { completion, modal, row, control, click };
        },
        reshelve(autoRename = true) {
            const completion = plugin.commands.get("reshelve-typed-note").callback();
            const modal = modals.at(-1);
            const row = modal.contentEl.rows.find(row => row.name === "Rename file");
            assert.equal(row.controls[0].value, true);
            row.controls[0].change(autoRename);
            modal.contentEl.rows.flatMap(row => row.controls).find(control => control.text === "Reshelve").click();
            return completion;
        },
        async designate() { const dialog = this.open(); dialog.click("Review properties"); await dialog.completion; },
    };
}
