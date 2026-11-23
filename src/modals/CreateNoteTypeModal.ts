import { App, ButtonComponent, Modal, Setting, TFile } from "obsidian";
import { CreateNoteTypeOptions, NoteTypeCreationService } from "../services/NoteTypeCreationService";

export class CreateNoteTypeModal extends Modal {
    private options: CreateNoteTypeOptions = { name: "", createDefaultFields: true, copyFrom: null };
    private copyEnabled = false;
    private sourceName = "";
    private saving = false;
    private closed = false;
    private result: TFile | null = null;
    private resolve: ((file: TFile | null) => void) | null = null;
    private status!: HTMLElement;
    private createButton!: ButtonComponent;
    private sourceRow!: Setting;
    private rows: Setting[] = [];

    constructor(app: App, private service: NoteTypeCreationService, private names: string[], private defaultCount: number) {
        super(app);
    }

    onOpen(): void {
        this.contentEl.createEl("h2", { text: "Create new note type" });
        this.contentEl.createEl("p", { text: `Create a definition in ${this.service.folder}.` });
        this.rows.push(new Setting(this.contentEl).setName("Name")
            .setDesc("Must be unique. Use subfolder/name for a nested type. Omit .md.")
            .addText(text => {
                text.setPlaceholder("New note type").onChange(value => { this.options.name = value; this.validate(); });
                text.inputEl.addEventListener("keydown", event => {
                    if (event.key === "Enter") { event.preventDefault(); void this.create(); }
                });
                text.inputEl.focus();
            }));
        this.rows.push(new Setting(this.contentEl).setName("Create default fields")
            .setDesc(`Include the ${this.defaultCount} field definition(s) configured in settings, in their listed order.`)
            .addToggle(toggle => toggle.setValue(true).onChange(value => { this.options.createDefaultFields = value; })));
        this.rows.push(new Setting(this.contentEl).setName("Copy fields from existing type")
            .setDesc(this.names.length ? "Copy its own fields, including nested fields and options. Copied fields replace defaults with matching names."
                : "No existing note types are available to copy from.")
            .addToggle(toggle => toggle.setValue(false).setDisabled(!this.names.length).onChange(value => {
                this.copyEnabled = value;
                this.sourceRow.setDisabled(!value);
                this.validate();
            })));
        this.sourceRow = new Setting(this.contentEl).setName("Existing type")
            .addDropdown(dropdown => {
                dropdown.addOption("", "Choose a note type");
                for (const name of this.names) dropdown.addOption(name, name);
                dropdown.setValue("").onChange(value => { this.sourceName = value; this.validate(); });
            }).setDisabled(true);
        this.rows.push(this.sourceRow);
        this.status = this.contentEl.createEl("p", { attr: { role: "status", "aria-live": "polite" } });
        this.rows.push(new Setting(this.contentEl)
            .addButton(button => { this.createButton = button.setButtonText("Create note type").setCta().onClick(() => this.create()); })
            .addButton(button => button.setButtonText("Cancel").onClick(() => this.close())));
        this.validate();
    }

    private validate(): boolean {
        const error = this.service.validateName(this.options.name) ??
            (this.copyEnabled && !this.names.includes(this.sourceName) ? "Select an existing note type to copy from." : null);
        this.status.setText(error ?? "");
        this.createButton.setDisabled(this.saving || !!error);
        return !error;
    }

    private async create(): Promise<void> {
        if (this.saving || this.closed || !this.validate()) return;
        this.saving = true;
        this.rows.forEach(row => { row.setDisabled(true); });
        this.createButton.setDisabled(true);
        try {
            this.result = await this.service.create({ ...this.options, copyFrom: this.copyEnabled ? this.sourceName : null });
            this.saving = false;
            this.close();
        } catch (error) {
            this.status.setText(error instanceof Error ? error.message : String(error));
        } finally {
            this.saving = false;
            this.rows.forEach(row => { row.setDisabled(false); });
            this.sourceRow.setDisabled(!this.copyEnabled);
            this.createButton.setDisabled(false);
        }
    }

    close(): void { if (!this.saving) super.close(); }

    onClose(): void {
        this.closed = true;
        this.contentEl.empty();
        this.resolve?.(this.result);
        this.resolve = null;
    }

    openAndCreate(): Promise<TFile | null> {
        return new Promise(resolve => { this.resolve = resolve; this.open(); });
    }
}
