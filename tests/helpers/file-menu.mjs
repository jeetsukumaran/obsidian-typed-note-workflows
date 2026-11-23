import assert from "node:assert/strict";

/** Model Obsidian's menu callbacks, including hosts with and without submenus. */
class Menu {
    constructor(submenus) { this.submenus = submenus; this.items = []; }
    addItem(callback) {
        const item = {
            setTitle(value) { this.title = value; return this; },
            setIcon(value) { this.icon = value; return this; },
            setSection(value) { this.section = value; return this; },
            setIsLabel(value) { this.isLabel = value; return this; },
            setDisabled(value) { this.disabled = value; return this; },
            onClick(callback) { this.callback = callback; return this; },
        };
        if (this.submenus) item.setSubmenu = () => (item.submenu ??= new Menu(this.submenus));
        this.items.push(item);
        callback(item);
        return this;
    }
}

export function openFileMenu(env, file, submenus = true) {
    let handler;
    env.app.workspace.on = (name, callback) => {
        if (name === "file-menu") handler = callback;
        return {};
    };
    env.plugin.registerCommands();
    assert.equal(typeof handler, "function");
    const menu = new Menu(submenus);
    handler(menu, file, "file-explorer-context-menu");
    const group = menu.items.find(item => item.title === "Typed Note Workflows");
    const noteTypeGroup = menu.items.find(item => item.title === "Designate type");
    const noteTypes = noteTypeGroup?.submenu?.items ?? menu.items.filter(item => item !== noteTypeGroup && item.section === "typed-note-workflows-note-types");
    return { menu, group, noteTypeGroup, noteTypes,
        actions: group?.submenu?.items ?? menu.items.filter(item => !item.isLabel && item !== noteTypeGroup && !noteTypes.includes(item)) };
}
