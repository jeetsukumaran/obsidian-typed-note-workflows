import { App, Modal, Setting } from "obsidian";
import { TypedNoteWorkflowsSettings } from "../types";
import { addFileScopeSettings, FileScopeOptions } from "./FileScopeSettings";

/**
 * Options collected from the vault curation modal
 */
export interface VaultCurationOptions extends FileScopeOptions {
    /** Add absent schema fields without replacing existing values. */
    addMissingFields: boolean;
    /** Which fields outside the schema to purge. */
    removeFields: "never" | "empty" | "all";
    /** Purge empty fields, including schema-defined fields and empty defaults. */
    purgeEmptyFields: boolean;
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
            addMissingFields: true,
            removeFields: "empty",
            purgeEmptyFields: false,
            runSort: false,
            sortMode: settings.defaultFieldSort,
            runReshelve: false,
            autoRename: true,
            ...defaults,
        };
    }

    onOpen(): void {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.createEl("h2", { text: "Bulk curate typed note metadata" });

        addFileScopeSettings(contentEl, this.app, this.options);

        // ── Operations ────────────────────────────────────────────────────────

        contentEl.createEl("h3", { text: "Operations" });

        new Setting(contentEl)
            .setName("Add missing schema fields")
            .setDesc("Add absent fields using schema defaults. Keep existing values unchanged.")
            .addToggle((toggle) =>
                toggle.setValue(this.options.addMissingFields).onChange((v) => {
                    this.options.addMissingFields = v;
                })
            );

        new Setting(contentEl)
            .setName("Purge fields outside schema")
            .setDesc("All fields also removes populated fields outside the schema. Protected fields and fields with an unknown schema are retained.")
            .addDropdown((dd) =>
                dd
                    .addOption("never", "Never")
                    .addOption("empty", "Empty fields only (standard)")
                    .addOption("all", "All fields (strict)")
                    .setValue(this.options.removeFields)
                    .onChange((v) => {
                        this.options.removeFields = v as VaultCurationOptions["removeFields"];
                    })
            );

        new Setting(contentEl)
            .setName("Purge all empty fields")
            .setDesc("Remove empty fields, including schema-defined fields and empty defaults added above. Protected fields and fields with an unknown schema are retained.")
            .addToggle((toggle) =>
                toggle.setValue(this.options.purgeEmptyFields).onChange((v) => {
                    this.options.purgeEmptyFields = v;
                })
            );

        // Sort
        let sortModeRow: Setting;
        new Setting(contentEl)
            .setName("Sort frontmatter")
            .setDesc("Reorder frontmatter fields")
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
                        if (!this.options.addMissingFields && this.options.removeFields === "never" &&
                            !this.options.purgeEmptyFields && !this.options.runSort && !this.options.runReshelve) {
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
