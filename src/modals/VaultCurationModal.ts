import { App, Modal, Setting } from "obsidian";
import { TypedNoteWorkflowsSettings } from "../types";
import { addFileScopeSettings, FileScopeOptions } from "./FileScopeSettings";

/**
 * Options collected from the vault curation modal
 */
export interface VaultCurationOptions extends FileScopeOptions {
    /** Run the clean operation */
    runClean: boolean;
    /** Clean mode */
    cleanMode: "standard" | "strict";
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
            runClean: true,
            cleanMode: "standard",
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
        contentEl.createEl("h2", { text: "Curate vault" });

        addFileScopeSettings(contentEl, this.app, this.options);

        // ── Operations ────────────────────────────────────────────────────────

        contentEl.createEl("h3", { text: "Operations" });

        // Clean
        let cleanModeRow: Setting;
        new Setting(contentEl)
            .setName("Clean frontmatter")
            .setDesc("Remove empty/undefined fields and add missing schema fields")
            .addToggle((toggle) =>
                toggle.setValue(this.options.runClean).onChange((v) => {
                    this.options.runClean = v;
                    cleanModeRow.settingEl.toggle(v);
                })
            );

        cleanModeRow = new Setting(contentEl)
            .setName("Clean mode")
            .setDesc("Standard: preserve defined fields, add missing. Strict: also remove undefined fields.")
            .addDropdown((dd) =>
                dd
                    .addOption("standard", "Standard (inclusive)")
                    .addOption("strict", "Strict (exclusive)")
                    .setValue(this.options.cleanMode)
                    .onChange((v) => {
                        this.options.cleanMode = v as "standard" | "strict";
                    })
            );
        cleanModeRow.settingEl.setCssProps({ "padding-left": "2em" });
        cleanModeRow.settingEl.toggle(this.options.runClean);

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
                        if (!this.options.runClean && !this.options.runSort && !this.options.runReshelve) {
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
