import { App, Modal, Setting } from "obsidian";
import { TypedNoteWorkflowsSettings } from "../types";
import { addFileScopeSettings, FileScopeOptions } from "./FileScopeSettings";

/**
 * Options collected from the bulk-designate-note-type configuration modal
 */
export interface BulkDesignateNoteTypeOptions extends FileScopeOptions {
    /** The note type name to write into the note type property of every matched file */
    targetNoteType: string;
    /** Run clean-properties after designating the note type */
    runClean: boolean;
    /** Clean mode */
    cleanMode: "standard" | "strict";
    /** Run sort-properties after designating (and optionally cleaning) the note type */
    runSort: boolean;
    /** Sort mode */
    sortMode: "schema" | "alphabetical";
    /** Move files to match their new note type after designating. */
    runReshelve: boolean;
    /** Apply filename rules when reshelving; false preserves the current filename. */
    autoRename: boolean;
}

/**
 * Configuration modal for the "Bulk designate note type" command.
 *
 * Collects the target note type, file scope / filters, and optional operations after designation (clean, sort, reshelve), including whether reshelving renames files.
 *
 * On confirm the modal resolves with a {@link BulkDesignateNoteTypeOptions} via
 * `openAndGetValue()`; on cancel it resolves with null.
 */
export class BulkDesignateNoteTypeModal extends Modal {
    private options: BulkDesignateNoteTypeOptions;
    private onSubmit: ((opts: BulkDesignateNoteTypeOptions | null) => void) | null = null;
    private submitted = false;
    private errorEl: HTMLElement | null = null;

    constructor(
        app: App,
        private settings: TypedNoteWorkflowsSettings,
        private noteTypeNames: string[],
        defaults?: Partial<BulkDesignateNoteTypeOptions>
    ) {
        super(app);
        this.options = {
            targetNoteType: noteTypeNames[0] ?? "",
            directory: "",
            recursive: true,
            includePattern: "",
            excludePattern: "",
            runClean: true,
            cleanMode: "standard",
            runSort: true,
            sortMode: settings.defaultPropertySort,
            runReshelve: true,
            autoRename: true,
            ...defaults,
        };
    }

    onOpen(): void {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.createEl("h2", { text: "Bulk designate note type" });

        // ── Note type ─────────────────────────────────────────────────────────────

        contentEl.createEl("h3", { text: "Note type to designate" });

        new Setting(contentEl)
            .setName("Note type")
            .setDesc(
                "The note type value that will be written into the note type property of every matched file."
            )
            .addDropdown((dd) => {
                for (const name of this.noteTypeNames) {
                    dd.addOption(name, name);
                }
                dd.setValue(this.options.targetNoteType).onChange((v) => {
                    this.options.targetNoteType = v;
                });
            });

        addFileScopeSettings(contentEl, this.app, this.options);

        // ── After designation ────────────────────────────────────────────

        contentEl.createEl("h3", { text: "After designation" });

        let cleanModeRow: Setting;
        new Setting(contentEl)
            .setName("Clean properties")
            .setDesc(
                "Remove empty / undefined properties and add missing schema properties after designating the note type"
            )
            .addToggle((toggle) =>
                toggle
                    .setValue(this.options.runClean)
                    .onChange((v) => {
                        this.options.runClean = v;
                        cleanModeRow.settingEl.toggle(v);
                    })
            );

        cleanModeRow = new Setting(contentEl)
            .setName("Clean mode")
            .setDesc(
                "Standard: preserve defined properties, add missing. Strict: also remove undefined properties."
            )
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

        let sortModeRow: Setting;
        new Setting(contentEl)
            .setName("Sort properties")
            .setDesc("Reorder properties after designating the note type")
            .addToggle((toggle) =>
                toggle
                    .setValue(this.options.runSort)
                    .onChange((v) => {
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

        let renameRow: Setting;
        new Setting(contentEl)
            .setName("Reshelve files")
            .setDesc(
                "Move each file to the folder determined by its new note type's path rules"
            )
            .addToggle((toggle) =>
                toggle
                    .setValue(this.options.runReshelve)
                    .onChange((v) => {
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

        this.errorEl = contentEl.createEl("p", { cls: "mod-warning tnw-hidden" });

        new Setting(contentEl)
            .addButton((btn) =>
                btn
                    .setButtonText("Preview →")
                    .setCta()
                    .onClick(() => {
                        if (!this.options.targetNoteType) {
                            this.showError("Please select a note type.");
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

    openAndGetValue(): Promise<BulkDesignateNoteTypeOptions | null> {
        return new Promise((resolve) => {
            this.onSubmit = resolve;
            this.open();
        });
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private showError(msg: string): void {
        if (!this.errorEl) return;
        this.errorEl.textContent = msg;
        this.errorEl.removeClass("tnw-hidden");
        window.setTimeout(() => {
            if (this.errorEl) this.errorEl.addClass("tnw-hidden");
        }, 3000);
    }

}
