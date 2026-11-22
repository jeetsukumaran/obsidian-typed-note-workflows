import { App, Modal, Setting } from "obsidian";
import { addFileScopeSettings, FileScopeOptions } from "./FileScopeSettings";

/** Configure a filename-only operation using the bulk reshelving scope controls. */
export class BulkRenameFilesModal extends Modal {
    private options: FileScopeOptions = { directory: "", recursive: true, includePattern: "", excludePattern: "" };
    private submitted = false;
    private resolve: ((options: FileScopeOptions | null) => void) | null = null;

    constructor(app: App, directory: string = "") {
        super(app);
        this.options.directory = directory;
    }

    onOpen(): void {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.createEl("h2", { text: "Bulk update names" });
        contentEl.createEl("p", { text: "Apply current filename rules to matching notes. Each note stays in its current folder." });
        addFileScopeSettings(contentEl, this.app, this.options);
        new Setting(contentEl)
            .addButton(button => button.setButtonText("Update names").setCta().onClick(() => {
                this.submitted = true;
                this.close();
            }))
            .addButton(button => button.setButtonText("Cancel").onClick(() => this.close()));
    }

    onClose(): void {
        this.contentEl.empty();
        this.resolve?.(this.submitted ? this.options : null);
        this.resolve = null;
    }

    openAndGetValue(): Promise<FileScopeOptions | null> {
        return new Promise(resolve => { this.resolve = resolve; this.open(); });
    }
}
