import { App, Setting } from "obsidian";

/** Scope and path filters shared by commands that process folders of notes. */
export interface FileScopeOptions {
    directory: string;
    recursive: boolean;
    includePattern: string;
    excludePattern: string;
}

/** Edit the supplied scope using the same controls in each bulk dialog. */
export function addFileScopeSettings(contentEl: HTMLElement, app: App, options: FileScopeOptions): void {
    contentEl.createEl("h3", { text: "Scope" });
    new Setting(contentEl)
        .setName("Directory")
        .setDesc("Vault-relative path to operate on (leave blank for root)")
        .addText(text => {
            text.setPlaceholder("(root)").setValue(options.directory);
            const listId = "tnw-bulk-folder-list";
            const datalist = contentEl.createEl("datalist");
            datalist.id = listId;
            for (const path of app.vault.getAllFolders().map(folder => folder.path).filter(path => path !== "/").sort()) {
                datalist.createEl("option", { value: path });
            }
            text.inputEl.setAttribute("list", listId);
            text.onChange(value => { options.directory = value.trim(); });
        });
    new Setting(contentEl)
        .setName("Recursive")
        .setDesc("Process files in subdirectories")
        .addToggle(toggle => toggle.setValue(options.recursive).onChange(value => { options.recursive = value; }));

    contentEl.createEl("h3", { text: "Filters" });
    new Setting(contentEl)
        .setName("Include pattern")
        .setDesc("Regex that file paths must match (e.g. ^projects/). Leave blank to include all.")
        .addText(text => text.setPlaceholder("(all files)").setValue(options.includePattern)
            .onChange(value => { options.includePattern = value.trim(); }));
    new Setting(contentEl)
        .setName("Exclude pattern")
        .setDesc("Regex that file paths must not match (e.g. ^system/). Leave blank to exclude none.")
        .addText(text => text.setPlaceholder("(none)").setValue(options.excludePattern)
            .onChange(value => { options.excludePattern = value.trim(); }));
}
