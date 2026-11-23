import { App, ButtonComponent, Modal, Setting, TextComponent, TFile } from "obsidian";
import { SelectorBaseOptions, SelectorBaseService, SelectorColumn } from "../services/SelectorBaseService";

export class CreateSelectorBaseModal extends Modal {
    private options: SelectorBaseOptions;
    private resolve: ((file: TFile | null) => void) | null = null;
    private result: TFile | null = null;
    private generation = 0;
    private loading = true;
    private saving = false;
    private closed = false;
    private formEl!: HTMLFieldSetElement;
    private columnsEl!: HTMLElement;
    private errorEl!: HTMLElement;
    private bindingEl!: HTMLElement;
    private filenameInput!: TextComponent;
    private createButton!: ButtonComponent;
    private cancelButton!: ButtonComponent;

    constructor(app: App, private service: SelectorBaseService, private noteTypeNames: string[], selectedType: string, folder: string) {
        super(app);
        this.options = {
            noteTypeName: selectedType, folder, filename: service.defaultFilename(selectedType),
            titleDisplayName: "Title", columns: [],
        };
    }

    onOpen(): void {
        this.modalEl.addClass("tnw-create-modal");
        this.contentEl.createEl("h2", { text: "Create selector base" });
        this.formEl = this.contentEl.createEl("fieldset", { cls: "tnw-create-form" });
        new Setting(this.formEl).setName("File type").setDesc("Match the type property, including notes with a list of types.")
            .addDropdown(dropdown => {
                for (const name of this.noteTypeNames) dropdown.addOption(name, name);
                dropdown.setValue(this.options.noteTypeName).onChange(value => {
                    const defaultFilename = this.service.defaultFilename(this.options.noteTypeName);
                    this.options.noteTypeName = value;
                    if (this.options.filename === defaultFilename) {
                        this.options.filename = this.service.defaultFilename(value);
                        this.filenameInput.setValue(this.options.filename);
                    }
                    void this.loadColumns();
                    this.refreshBinding();
                });
            })
            .addButton(button => button.setButtonText("Reload columns").onClick(() => { void this.loadColumns(); }));
        new Setting(this.formEl).setName("Destination directory")
            .setDesc("Vault folder. Leave blank for the vault root. Missing folders are created.")
            .addText(text => text.setValue(this.options.folder).onChange(value => {
                this.options.folder = value; this.refreshBinding();
            }));
        new Setting(this.formEl).setName("Filename").setDesc("The .base extension is added if omitted. Existing files are preserved.")
            .addText(text => {
                this.filenameInput = text.setValue(this.options.filename).onChange(value => {
                    this.options.filename = value; this.refreshBinding();
                });
            });
        new Setting(this.formEl).setName("Title column alias")
            .setDesc("Always included. Uses the configured title property, or the filename when the title is empty.")
            .addText(text => text.setValue(this.options.titleDisplayName).setPlaceholder("Title").onChange(value => {
                this.options.titleDisplayName = value;
            }));
        this.formEl.createEl("p", {
            text: "Additional columns start off. Enable each column to include it, and edit its alias to change the heading.",
            cls: "setting-item-description",
        });
        this.columnsEl = this.formEl.createDiv();
        this.formEl.createEl("h3", { text: "Connect a file selector" });
        this.formEl.createEl("p", {
            // eslint-disable-next-line obsidianmd/ui/sentence-case -- Published field types and Fileclass option labels.
            text: "In the File or MultiFile property's options, set Base file, View, and Display column to these values. The display column supplies link aliases; column headings do not change its identifier.",
            cls: "setting-item-description",
        });
        this.bindingEl = this.formEl.createEl("pre", { cls: "tnw-create-path" });
        this.errorEl = this.contentEl.createEl("p", { cls: "tnw-create-error", attr: { role: "alert" } });
        new Setting(this.contentEl).setClass("tnw-create-actions")
            .addButton(button => {
                this.createButton = button.setButtonText("Create base").setCta().setDisabled(true).onClick(() => { void this.submit(); });
            })
            .addButton(button => { this.cancelButton = button.setButtonText("Cancel").onClick(() => this.close()); });
        this.refreshBinding();
        void this.loadColumns();
    }

    private refreshBinding(): void {
        try { this.bindingEl.setText(this.service.bindingSettings(this.options)); }
        catch (error) { this.bindingEl.setText(error instanceof Error ? error.message : String(error)); }
    }

    private async loadColumns(): Promise<void> {
        const generation = ++this.generation;
        this.loading = true;
        this.createButton.setDisabled(true);
        this.columnsEl.empty();
        this.columnsEl.createEl("p", { text: "Loading schema columns…" });
        this.errorEl.setText("");
        try {
            const columns = await this.service.columns(this.options.noteTypeName);
            if (this.closed || generation !== this.generation) return;
            this.options.columns = columns;
            this.columnsEl.empty();
            for (const [heading, prefix] of [["Schema columns", "note."], ["File information", "file."]]) {
                new Setting(this.columnsEl).setName(heading).setHeading();
                for (const column of columns.filter(column => column.id.startsWith(prefix))) this.renderColumn(column);
            }
            this.loading = false;
            this.createButton.setDisabled(false);
        } catch (error) {
            if (this.closed || generation !== this.generation) return;
            this.columnsEl.empty();
            this.errorEl.setText(error instanceof Error ? error.message : String(error));
        }
    }

    private renderColumn(column: SelectorColumn): void {
        let alias: TextComponent;
        new Setting(this.columnsEl).setName(column.label).setDesc(column.id)
            .addToggle(toggle => toggle.setValue(column.enabled).onChange(value => {
                column.enabled = value;
                alias.setDisabled(!value);
            }))
            .addText(text => {
                alias = text.setValue(column.displayName).setPlaceholder("Column alias").setDisabled(!column.enabled)
                    .onChange(value => { column.displayName = value; });
                text.inputEl.setAttribute("aria-label", `${column.label} column alias`);
            });
    }

    private async submit(): Promise<void> {
        if (this.saving || this.loading || this.closed) return;
        this.saving = true;
        this.formEl.disabled = true;
        this.createButton.setDisabled(true);
        this.cancelButton.setDisabled(true);
        this.errorEl.setText("");
        try {
            this.result = await this.service.create(this.options);
            this.saving = false;
            this.close();
        } catch (error) {
            this.errorEl.setText(error instanceof Error ? error.message : String(error));
        } finally {
            this.saving = false;
            this.formEl.disabled = false;
            this.createButton.setDisabled(false);
            this.cancelButton.setDisabled(false);
        }
    }

    close(): void {
        if (!this.saving) super.close();
    }

    onClose(): void {
        this.closed = true;
        this.generation++;
        this.contentEl.empty();
        this.resolve?.(this.result);
        this.resolve = null;
    }

    openAndCreate(): Promise<TFile | null> {
        return new Promise(resolve => { this.resolve = resolve; this.open(); });
    }
}
