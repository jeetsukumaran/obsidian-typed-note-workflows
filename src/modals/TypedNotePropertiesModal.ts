import { App, ButtonComponent, Modal, Setting, TextComponent } from "obsidian";
import { TypedNoteProperty, TypedNotePropertyService, DATE_INPUTS, propertyOptions, isLinkProperty, isListProperty } from "../services/TypedNotePropertyService";
import { FilePathInfo } from "../utils/pathUtils";
import { TypedNoteFilePickerModal } from "./TypedNoteFilePickerModal";

export interface TypedNoteFormDraft<Result> {
    noteTypeName: string;
    properties: TypedNoteProperty[];
    propertyService: TypedNotePropertyService;
    folderOverride?: string;
    filenameOverride?: string;
    summary?: string;
    preview(): Promise<FilePathInfo>;
    save(): Promise<Result>;
}

/** Shared property editing and validation for creation and note type redesignation. */
export class TypedNotePropertiesModal<Result> extends Modal {
    private resolve: ((result: Result | null) => void) | null = null;
    private result: Result | null = null;
    private saving = false;
    private closed = false;
    private pendingEditors = 0;
    private previewGeneration = 0;
    private formEl!: HTMLFieldSetElement;
    private propertiesEl!: HTMLElement;
    private summaryEl!: HTMLElement;
    private renderedProperties: TypedNoteProperty[] = [];
    private errorEl!: HTMLElement;
    private previewEl!: HTMLElement;
    private directoryInput!: TextComponent;
    private filenameInput!: TextComponent;
    private createButton!: ButtonComponent;
    private cancelButton!: ButtonComponent;

    constructor(app: App, readonly draft: TypedNoteFormDraft<Result>, private options = {
        title: "Create typed note", submitLabel: "Create typed note", locationOverrides: true,
    }) { super(app); }

    onOpen(): void {
        this.modalEl.addClass("tnw-create-modal");
        this.contentEl.createEl("h2", { text: this.options.title });
        this.contentEl.createEl("p", { text: `Note type: ${this.draft.noteTypeName}`, cls: "tnw-create-note-type" });
        this.formEl = this.contentEl.createEl("fieldset", { cls: "tnw-create-form" });
        this.propertiesEl = this.formEl.createDiv();
        this.renderDraftProperties();
        if (this.options.locationOverrides) this.renderLocation();
        else this.previewEl = this.formEl.createEl("p", { cls: "tnw-create-path", attr: { "aria-live": "polite" } });
        this.summaryEl = this.formEl.createEl("p", { cls: "setting-item-description", attr: { "aria-live": "polite" } });
        this.errorEl = this.contentEl.createEl("p", { cls: "tnw-create-error", attr: { role: "alert" } });
        new Setting(this.contentEl).setClass("tnw-create-actions")
            .addButton(button => {
                this.createButton = button.setButtonText(this.options.submitLabel).setCta().onClick(() => { void this.submit(); });
            })
            .addButton(button => { this.cancelButton = button.setButtonText("Cancel").onClick(() => this.close()); });
        this.refreshPreview();
        this.contentEl.querySelector<HTMLTextAreaElement>("textarea")?.focus();
    }

    private renderDraftProperties(): void {
        this.renderedProperties = this.draft.properties;
        this.propertiesEl.empty();
        this.renderProperties(this.propertiesEl, this.draft.properties);
    }

    private renderProperties(parent: HTMLElement, properties: TypedNoteProperty[]): void {
        for (const property of properties) {
            const { definition, kind } = property;
            const options = propertyOptions(definition);
            const section = parent.createDiv({ cls: "tnw-create-property" });
            const row = new Setting(section).setName(definition.name);
            if (property.hint.trim()) row.setDesc(property.hint);
            const changed = (): void => { property.dirty = true; this.refreshPreview(); };
            const toggleDeletion = (): void => {
                property.deleted = !property.deleted;
                this.renderDraftProperties();
                this.refreshPreview();
            };
            if (property.deleted) {
                row.setDesc(property.canDelete ? "Will be deleted when you save." : "This property is now required by the applicable schema or protected. Undo its deletion to save.");
                row.addButton(button => button.setButtonText("Undo deletion").onClick(toggleDeletion));
                continue;
            }
            if (property.raw) {
                row.settingEl.addClass("tnw-create-text-property");
                row.setDesc("Existing value does not match the new property type. Edit as JSON, or switch to the schema input.");
                row.addTextArea(text => {
                    text.inputEl.rows = 3;
                    text.inputEl.setAttribute("aria-label", definition.name);
                    text.setValue(property.text).onChange(value => { property.text = value; changed(); });
                }).addButton(button => button.setButtonText("Use schema input").onClick(async () => {
                    this.pendingEditors++;
                    button.setDisabled(true);
                    try {
                        const [replacement] = await this.draft.propertyService.makeProperties([definition]);
                        if (this.closed) return;
                        Object.assign(property, replacement, { dirty: true, raw: false, initial: undefined });
                        this.renderDraftProperties(); changed();
                    } finally { this.pendingEditors--; button.setDisabled(false); }
                }));
            } else if (kind === "object" && property.children.length) {
                this.renderProperties(section.createDiv({ cls: "tnw-create-nested" }), property.children);
            } else if (kind === "objectlist" && this.draft.propertyService.childDefinitions(property).length) {
                const items = section.createDiv({ cls: "tnw-create-nested" });
                const renderItems = (): void => {
                    items.empty();
                    property.items.forEach((item, index) => {
                        const container = items.createDiv({ cls: "tnw-create-object-item" });
                        new Setting(container).setName(`Item ${index + 1}`).addButton(button => button.setButtonText("Remove item").onClick(() => {
                            property.items.splice(index, 1); renderItems(); changed();
                        }));
                        this.renderProperties(container, item);
                    });
                };
                renderItems();
                row.addButton(button => button.setButtonText("Add item").onClick(async () => {
                    this.pendingEditors++;
                    button.setDisabled(true);
                    try {
                        const children = await this.draft.propertyService.makeChildren(property);
                        if (!this.closed) { property.items.push(children); renderItems(); changed(); }
                    } finally { this.pendingEditors--; button.setDisabled(false); }
                }));
            } else if (isLinkProperty(property)) {
                const selected = section.createEl("p", { cls: "tnw-create-links" });
                const display = (): void => selected.setText(property.links.map(item => item.display).join(", ") || "No files selected");
                display();
                row.addButton(button => button.setButtonText("Choose files").onClick(async () => {
                    const links = await new TypedNoteFilePickerModal(this.app, property, this.draft.propertyService).openAndGetValue();
                    if (links && !this.closed) { property.links = links; display(); changed(); }
                })).addButton(button => button.setButtonText("Clear").onClick(() => { property.links = []; display(); changed(); }));
            } else if (kind === "boolean" || kind === "checkbox") {
                row.addToggle(toggle => toggle.setValue(property.checked).onChange(value => { property.checked = value; changed(); }));
            } else if (DATE_INPUTS[kind] || kind === "number") {
                row.addText(text => {
                    text.inputEl.type = DATE_INPUTS[kind] || "number";
                    text.inputEl.setAttribute("aria-label", definition.name);
                    if (kind === "number") for (const attribute of ["min", "max", "step"]) {
                        const value = options[attribute];
                        if (typeof value === "number" || typeof value === "string") text.inputEl.setAttribute(attribute, String(value));
                    }
                    if (kind === "number" && options.step == null) text.inputEl.step = "any";
                    text.setValue(property.text).onChange(value => { property.text = value; changed(); });
                });
            } else if ((kind === "select" || kind === "cycle") && property.choices.length) {
                row.addDropdown(dropdown => {
                    dropdown.selectEl.setAttribute("aria-label", definition.name);
                    dropdown.addOption("", "Choose a value");
                    for (const value of property.choices) dropdown.addOption(value, value);
                    dropdown.setValue(property.text).onChange(value => { property.text = value; changed(); });
                });
            } else if (kind === "multi" && property.choices.length) {
                const choices = section.createDiv({ cls: "tnw-create-choices" });
                for (const value of property.choices) new Setting(choices).setName(value).addToggle(toggle => toggle.setValue(property.selectedChoices.includes(value)).onChange(checked => {
                    property.selectedChoices = checked ? [...property.selectedChoices, value] : property.selectedChoices.filter(item => item !== value);
                    changed();
                }));
            } else {
                row.settingEl.addClass("tnw-create-text-property");
                if (isListProperty(property)) row.setDesc(`Enter values separated by commas or new lines.${property.hint ? ` ${property.hint}` : ""}`);
                if (["object", "objectlist", "json"].includes(kind)) row.setDesc("Enter JSON. Nested values are saved as structured properties.");
                if (kind === "yaml") row.setDesc("Enter YAML. Nested values are saved as structured properties.");
                const computed = ["formula", "lookup"].includes(kind);
                if (computed) row.setDesc("Calculated by the schema provider after the note is saved.");
                row.addTextArea(text => {
                    text.inputEl.rows = 3;
                    text.inputEl.setAttribute("aria-label", definition.name);
                    text.setValue(property.text).setDisabled(computed).onChange(value => { property.text = value; changed(); });
                });
            }
            if (property.canDelete) row.addButton(button => button.setButtonText("Delete property").onClick(toggleDeletion));
        }
    }

    private renderLocation(): void {
        new Setting(this.formEl).setName("File location").setHeading();
        new Setting(this.formEl).setName("Override directory").setDesc("Use a vault-relative directory. Leave it blank for the vault root.")
            .addToggle(toggle => toggle.setValue(this.draft.folderOverride !== undefined).onChange(enabled => {
                this.draft.folderOverride = enabled ? this.directoryInput.getValue() : undefined;
                this.directoryInput.setDisabled(!enabled);
                this.refreshPreview();
            }));
        new Setting(this.formEl).setName("Directory").addText(text => {
            this.directoryInput = text.setValue(this.draft.folderOverride ?? "").setDisabled(this.draft.folderOverride === undefined).setPlaceholder("Vault root").onChange(value => {
                this.draft.folderOverride = value; this.refreshPreview();
            });
            text.inputEl.setAttribute("aria-label", "Directory");
        });
        new Setting(this.formEl).setName("Override filename").setDesc("The .md extension is added if omitted.")
            .addToggle(toggle => toggle.onChange(enabled => {
                this.draft.filenameOverride = enabled ? this.filenameInput.getValue() : undefined;
                this.filenameInput.setDisabled(!enabled);
                this.refreshPreview();
            }));
        new Setting(this.formEl).setName("Filename").addText(text => {
            this.filenameInput = text.setDisabled(true).onChange(value => {
                this.draft.filenameOverride = value; this.refreshPreview();
            });
            text.inputEl.setAttribute("aria-label", "Filename");
        });
        this.previewEl = this.formEl.createEl("p", { cls: "tnw-create-path", attr: { "aria-live": "polite" } });
    }

    private refreshPreview(): void {
        if (!this.previewEl || this.closed) return;
        const generation = ++this.previewGeneration;
        void this.draft.preview().then(path => {
            if (generation !== this.previewGeneration) return;
            this.previewEl.setText(`Destination: ${path.fullPath}`);
            if (this.draft.folderOverride === undefined) this.directoryInput?.setValue(path.folder);
            if (this.draft.filenameOverride === undefined) this.filenameInput?.setValue(`${path.basename}.md`);
            this.summaryEl.setText(this.draft.summary ?? "");
            if (this.renderedProperties !== this.draft.properties) {
                this.renderDraftProperties();
            }
        }).catch((error: unknown) => {
            if (generation === this.previewGeneration) this.previewEl.setText(error instanceof Error ? error.message : String(error));
        });
    }

    private async submit(): Promise<void> {
        if (this.saving || this.pendingEditors) return;
        for (const input of Array.from(this.formEl.querySelectorAll("input"))) {
            if (!input.reportValidity()) return;
        }
        this.saving = true;
        this.errorEl.setText("");
        this.formEl.disabled = true;
        this.formEl.inert = true;
        this.createButton.setDisabled(true);
        this.cancelButton.setDisabled(true);
        try {
            this.result = await this.draft.save();
            this.saving = false;
            this.close();
        } catch (error) {
            this.errorEl.setText(error instanceof Error ? error.message : String(error));
            this.errorEl.scrollIntoView({ block: "nearest" });
            this.refreshPreview();
        } finally {
            this.saving = false;
            this.formEl.disabled = false;
            this.formEl.inert = false;
            this.createButton.setDisabled(false);
            this.cancelButton.setDisabled(false);
        }
    }

    close(): void { if (!this.saving) super.close(); }

    onClose(): void {
        this.closed = true;
        this.previewGeneration++;
        this.contentEl.empty();
        this.resolve?.(this.result);
        this.resolve = null;
    }

    openAndSave(): Promise<Result | null> {
        return new Promise(resolve => { this.resolve = resolve; this.open(); });
    }
}
