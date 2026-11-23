import { App, Modal, Setting } from "obsidian";
import { NoteTypeDesignationOptions } from "../types";

/** Options for designating the selected note's type. */
export class DesignateNoteTypeModal extends Modal {
    private options: NoteTypeDesignationOptions;
    private submitted = false;
    private onSubmit: ((options: NoteTypeDesignationOptions | null) => void) | null = null;

    constructor(
        app: App,
        private noteTypeNames: string[],
        private filePath: string,
        defaults: NoteTypeDesignationOptions
    ) {
        super(app);
        this.options = { ...defaults };
    }

    onOpen(): void {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.createEl("h2", { text: "Designate note type" });
        contentEl.createEl("p", { text: this.filePath, cls: "setting-item-description" });

        new Setting(contentEl)
            .setName("New note type")
            .setDesc("Select a note type from the note type definitions folder.")
            .addDropdown(dropdown => {
                for (const name of this.noteTypeNames) dropdown.addOption(name, name);
                dropdown.setValue(this.options.targetNoteType).onChange(value => { this.options.targetNoteType = value; });
            });

        new Setting(contentEl).setName("File location").setHeading();
        let renameRow: Setting;
        let reshelveRow: Setting;
        new Setting(contentEl)
            .setName("Update file location")
            .setDesc("Enable automatic renaming and moving using the new note type.")
            .addToggle(toggle => toggle.setValue(this.options.updateFileLocation).onChange(value => {
                this.options.updateFileLocation = value;
                renameRow.setDisabled(!value);
                reshelveRow.setDisabled(!value);
            }));
        renameRow = new Setting(contentEl)
            .setName("Auto-rename")
            .setDesc("Apply filename rules using the current title. Keep the folder unless auto-reshelve is enabled.")
            .addToggle(toggle => toggle.setValue(this.options.autoRename).onChange(value => { this.options.autoRename = value; }))
            .setDisabled(!this.options.updateFileLocation);
        reshelveRow = new Setting(contentEl)
            .setName("Auto-reshelve")
            .setDesc("Move to the folder determined by the new note type's path rules. Keep the filename unless auto-rename is enabled.")
            .addToggle(toggle => toggle.setValue(this.options.autoReshelve).onChange(value => { this.options.autoReshelve = value; }))
            .setDisabled(!this.options.updateFileLocation);

        new Setting(contentEl).setName("Properties").setHeading();
        new Setting(contentEl)
            .setName("Add missing properties")
            .setDesc("Add defaults from the complete new schema. Preserve values in properties already present.")
            .addToggle(toggle => toggle.setValue(this.options.addMissingProperties).onChange(value => { this.options.addMissingProperties = value; }));
        new Setting(contentEl)
            .setName("Remove properties outside the new schema")
            .setDesc("Keep properties required by inherited and contextual classes. The note type property and tags that bind classes are retained.")
            .addDropdown(dropdown => dropdown
                .addOption("empty", "Only if empty")
                .addOption("all", "Even if not empty")
                .addOption("never", "Never: preserve all properties")
                .setValue(this.options.removeProperties)
                .onChange(value => { this.options.removeProperties = value as NoteTypeDesignationOptions["removeProperties"]; }));

        let positionRow: Setting;
        new Setting(contentEl)
            .setName("Sort properties")
            .addDropdown(dropdown => dropdown
                .addOption("schema", "Following schema")
                .addOption("alphabetical", "Alphabetically")
                .addOption("none", "Do not sort")
                .setValue(this.options.sortMode)
                .onChange(value => {
                    this.options.sortMode = value as NoteTypeDesignationOptions["sortMode"];
                    positionRow.settingEl.toggle(value === "none");
                }));
        positionRow = new Setting(contentEl)
            .setName("New properties")
            .setDesc("Preserve the order of existing properties and place new properties at the selected end.")
            .addDropdown(dropdown => dropdown
                .addOption("append", "Appended")
                .addOption("prepend", "Prepended")
                .setValue(this.options.newPropertiesPosition)
                .onChange(value => { this.options.newPropertiesPosition = value as NoteTypeDesignationOptions["newPropertiesPosition"]; }));
        positionRow.settingEl.toggle(this.options.sortMode === "none");

        new Setting(contentEl)
            .addButton(button => button.setButtonText("Review properties").setCta().onClick(() => {
                if (!this.noteTypeNames.includes(this.options.targetNoteType)) return;
                this.submitted = true;
                this.close();
            }))
            .addButton(button => button.setButtonText("Cancel").onClick(() => this.close()));
    }

    onClose(): void {
        this.contentEl.empty();
        if (this.onSubmit) {
            const resolve = this.onSubmit;
            this.onSubmit = null;
            resolve(this.submitted ? { ...this.options } : null);
        }
    }

    openAndGetValue(): Promise<NoteTypeDesignationOptions | null> {
        return new Promise(resolve => {
            this.onSubmit = resolve;
            this.open();
        });
    }
}
