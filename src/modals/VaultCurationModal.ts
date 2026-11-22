import { App, Modal, Setting } from "obsidian";
import { TypedNoteWorkflowsSettings } from "../types";
import { addFileScopeSettings, FileScopeOptions } from "./FileScopeSettings";

/**
 * Options collected from the vault curation modal
 */
export interface VaultCurationOptions extends FileScopeOptions {
    /** Add absent schema properties without replacing existing values. */
    addMissingProperties: boolean;
    /** Which properties outside the schema to purge. */
    removeProperties: "never" | "empty" | "all";
    /** Purge empty properties, including schema-defined properties and empty defaults. */
    purgeEmptyProperties: boolean;
    /** Run the sort operation */
    runSort: boolean;
    /** Sort mode */
    sortMode: "schema" | "alphabetical";
    /** Run the reshelve operation */
    runReshelve: boolean;
    /** Apply filename rules when reshelving; false preserves the current filename. */
    autoRename: boolean;
}

/**
 * Modal for configuring vault-wide curation operations
 */
export class VaultCurationModal extends Modal {
    private options: VaultCurationOptions;
    private onSubmit: ((opts: VaultCurationOptions | null) => void) | null = null;
    private submitted = false;

    constructor(
        app: App,
        private settings: TypedNoteWorkflowsSettings,
        defaults?: Partial<VaultCurationOptions>
    ) {
        super(app);
        this.options = {
            directory: "",
            recursive: true,
            includePattern: "",
            excludePattern: "",
            addMissingProperties: true,
            removeProperties: "empty",
            purgeEmptyProperties: false,
            runSort: false,
            sortMode: settings.defaultPropertySort,
            runReshelve: false,
            autoRename: true,
            ...defaults,
        };
    }

    onOpen(): void {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.createEl("h2", { text: "Bulk curate typed note properties" });

        addFileScopeSettings(contentEl, this.app, this.options);

        // ── Operations ────────────────────────────────────────────────────────

        contentEl.createEl("h3", { text: "Operations" });

        new Setting(contentEl)
            .setName("Add missing schema properties")
            .setDesc("Add absent properties using schema defaults. Keep existing values unchanged.")
            .addToggle((toggle) =>
                toggle.setValue(this.options.addMissingProperties).onChange((v) => {
                    this.options.addMissingProperties = v;
                })
            );

        new Setting(contentEl)
            .setName("Purge properties outside schema")
            .setDesc("All properties also removes populated properties outside the schema. Protected properties and properties with an unknown schema are retained.")
            .addDropdown((dd) =>
                dd
                    .addOption("never", "Never")
                    .addOption("empty", "Empty properties only (standard)")
                    .addOption("all", "All properties (strict)")
                    .setValue(this.options.removeProperties)
                    .onChange((v) => {
                        this.options.removeProperties = v as VaultCurationOptions["removeProperties"];
                    })
            );

        new Setting(contentEl)
            .setName("Purge all empty properties")
            .setDesc("Remove empty properties, including schema-defined properties and empty defaults added above. Protected properties and properties with an unknown schema are retained.")
            .addToggle((toggle) =>
                toggle.setValue(this.options.purgeEmptyProperties).onChange((v) => {
                    this.options.purgeEmptyProperties = v;
                })
            );

        // Sort
        let sortModeRow: Setting;
        new Setting(contentEl)
            .setName("Sort properties")
            .setDesc("Reorder properties")
            .addToggle((toggle) =>
                toggle.setValue(this.options.runSort).onChange((v) => {
                    this.options.runSort = v;
                    sortModeRow.settingEl.toggle(v);
                })
            );

        sortModeRow = new Setting(contentEl)
            .setName("Sort mode")
            .addDropdown((dd) =>
                dd
                    .addOption("schema", "Schema order")
                    .addOption("alphabetical", "Alphabetical")
                    .setValue(this.options.sortMode)
                    .onChange((v) => {
                        this.options.sortMode = v as "schema" | "alphabetical";
                    })
            );
        sortModeRow.settingEl.setCssProps({ "padding-left": "2em" });
        sortModeRow.settingEl.toggle(this.options.runSort);

        // Reshelve
        let renameRow: Setting;
        new Setting(contentEl)
            .setName("Reshelve files")
            .setDesc("Move files to the folders determined by their path rules")
            .addToggle((toggle) =>
                toggle.setValue(this.options.runReshelve).onChange((v) => {
                    this.options.runReshelve = v;
                    renameRow.setDisabled(!v);
                })
            );

        renameRow = new Setting(contentEl)
            .setName("Rename files when reshelving")
            .setDesc("Apply current filename rules. Turn off to preserve current filenames.")
            .addToggle(toggle => toggle.setValue(this.options.autoRename).onChange(value => { this.options.autoRename = value; }))
            .setDisabled(!this.options.runReshelve);

        // ── Actions ───────────────────────────────────────────────────────────

        new Setting(contentEl)
            .addButton((btn) =>
                btn
                    .setButtonText("Run")
                    .setCta()
                    .onClick(() => {
                        if (!this.options.addMissingProperties && this.options.removeProperties === "never" &&
                            !this.options.purgeEmptyProperties && !this.options.runSort && !this.options.runReshelve) {
                            // Nothing selected — show inline hint
                            const hint = contentEl.createEl("p", {
                                text: "Please enable at least one operation.",
                                cls: "mod-warning",
                            });
                            window.setTimeout(() => hint.remove(), 3000);
                            return;
                        }
                        this.submitted = true;
                        this.close();
                    })
            )
            .addButton((btn) =>
                btn.setButtonText("Cancel").onClick(() => this.close())
            );
    }

    onClose(): void {
        const { contentEl } = this;
        contentEl.empty();
        if (this.onSubmit) {
            const cb = this.onSubmit;
            this.onSubmit = null;
            cb(this.submitted ? this.options : null);
        }
    }

    openAndGetValue(): Promise<VaultCurationOptions | null> {
        return new Promise((resolve) => {
            this.onSubmit = resolve;
            this.open();
        });
    }
}
