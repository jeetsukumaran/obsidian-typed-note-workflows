import { App, Modal, Notice, Setting, TFile, normalizePath } from "obsidian";
import { TypedNoteWorkflowsSettings, PropertyDefinition, BaseTimestampProperty } from "../types";
import { NoteTypeService } from "../services/NoteTypeService";
import { ensureFolderExists, expandTemplate, validateNewVaultFilePath } from "../utils/pathUtils";
import { openFile } from "../utils/helpers";

// ─── String helpers ────────────────────────────────────────────────────────────

/** "workflow-effort" → "Workflow effort" */
function toSentenceCase(propertyName: string): string {
    return propertyName
        .replace(/[-_]/g, " ")
        .replace(/^\w/, (c) => c.toUpperCase());
}

/** "workflow-effort" → "workflow_effort"  (safe YAML key / formula identifier) */
function toFormulaKey(propertyName: string): string {
    return propertyName.replace(/[^a-zA-Z0-9]/g, "_");
}

// ─── .base content generation ─────────────────────────────────────────────────

/**
 * Build the YAML content for a Bases (.base) file that queries all notes of a
 * given note type.
 *
 * Column rules:
 *  - First column: formula link → file.asLink(note["title"] || file.name)
 *  - MM "File"/"MultiFile" properties: formula link to linked file's title
 *  - All other schema properties: raw note property with sentence-case display name
 *  - Last two columns: file.ctime ("Date created"), file.mtime ("Date modified")
 *  - The note type discriminator property itself is excluded (it's the filter criterion)
 */
function generateBaseContent(
    noteTypePropertyName: string,
    selectedNoteType: string,
    properties: PropertyDefinition[],
    titlePropertyName: string,
    remapDisplayNames: boolean,
    ctimeProperty: BaseTimestampProperty,
    mtimeProperty: BaseTimestampProperty
): string {
    const formulaLines: string[] = [];
    const orderItems: string[] = [];
    const propertyLines: string[] = [];

    // ── Pass 1: title formula (always first column) ───────────────────────────
    // if() is the correct conditional — || is a boolean operator in Bases.
    const titleKey = "title_link";
    formulaLines.push(
        `  ${titleKey}: 'file.asLink(if(note["${titlePropertyName}"], note["${titlePropertyName}"], file.name))'`
    );
    orderItems.push(`      - formula.${titleKey}`);
    if (remapDisplayNames) {
        propertyLines.push(`  formula.${titleKey}:\n    displayName: Title`);
    }

    // ── Pass 2: remaining schema properties → order + formula/property entries ────
    for (const property of properties) {
        const name = property.name;
        // Title shown via formula above; noteTypeProperty is the filter criterion.
        if (!name || name === titlePropertyName || name === noteTypePropertyName) continue;

        if (property.type === "File") {
            // Single linked-file: formula rendering the linked file as a titled link.
            const fKey = `${toFormulaKey(name)}_link`;
            formulaLines.push(
                `  ${fKey}: 'if(note["${name}"], file(note["${name}"]).asLink(file(note["${name}"]).properties["${titlePropertyName}"]))'`
            );
            orderItems.push(`      - formula.${fKey}`);
            // Display name goes on the formula key (formula.xxx), not note.xxx.
            if (remapDisplayNames) {
                propertyLines.push(
                    `  formula.${fKey}:\n    displayName: ${toSentenceCase(name)}`
                );
            }
        } else {
            // Plain note property (includes MultiFile — Bases renders link lists natively).
            // Note property keys in the `properties` section MUST use the `note.` prefix.
            orderItems.push(`      - ${name}`);
            if (remapDisplayNames) {
                propertyLines.push(
                    `  note.${name}:\n    displayName: ${toSentenceCase(name)}`
                );
            }
        }
    }

    // ── File system timestamps (conditionally appended last) ──────────────────
    if (ctimeProperty.enabled) {
        orderItems.push("      - file.ctime");
        if (remapDisplayNames) {
            propertyLines.push(`  file.ctime:\n    displayName: ${ctimeProperty.displayName}`);
        }
    }
    if (mtimeProperty.enabled) {
        orderItems.push("      - file.mtime");
        if (remapDisplayNames) {
            propertyLines.push(`  file.mtime:\n    displayName: ${mtimeProperty.displayName}`);
        }
    }

    // ── Assemble YAML ─────────────────────────────────────────────────────────
    const parts: string[] = [];

    parts.push(`filters: 'note["${noteTypePropertyName}"] == "${selectedNoteType}"'`);
    parts.push("");

    if (formulaLines.length > 0) {
        parts.push("formulas:");
        parts.push(formulaLines.join("\n"));
        parts.push("");
    }

    if (propertyLines.length > 0) {
        parts.push("properties:");
        parts.push(propertyLines.join("\n"));
        parts.push("");
    }

    parts.push("views:");
    parts.push("  - type: table");
    parts.push(`    name: "${toSentenceCase(selectedNoteType)} Base"`);
    parts.push("    order:");
    parts.push(orderItems.join("\n"));

    return parts.join("\n");
}

// ─── Dialog modal ─────────────────────────────────────────────────────────────

interface BaseOptions {
    selectedNoteType: string;
    dir: string;
    filename: string;
    remapDisplayNames: boolean;
    ctimeProperty: BaseTimestampProperty;
    mtimeProperty: BaseTimestampProperty;
}

/**
 * Modal that lets the user confirm / tweak the Base destination before
 * the .base file is created.
 *
 * Displays:
 *   1. Note type selector (pre-selected to the note type chosen in the suggester, but
 *      changeable in case the user changes their mind)
 *   2. Destination directory (editable, pre-filled from settings template)
 *   3. Filename (editable, pre-filled from settings template)
 */
class CreateBaseModal extends Modal {
    private noteTypeNames: string[];
    private options: BaseOptions;
    private onSubmit: ((opts: BaseOptions | null) => void) | null = null;

    constructor(
        app: App,
        noteTypeNames: string[],
        defaultOptions: BaseOptions
    ) {
        super(app);
        this.noteTypeNames = noteTypeNames;
        this.options = { ...defaultOptions };
    }

    onOpen(): void {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.createEl("h3", { text: "Create typed note base" });

        // ── Note type selector ──────────────────────────────────────────────────
        new Setting(contentEl)
            .setName("Note type")
            .setDesc("The note type this base will query.")
            .addDropdown((dd) => {
                for (const t of this.noteTypeNames) dd.addOption(t, t);
                dd.setValue(this.options.selectedNoteType);
                dd.onChange((value) => {
                    this.options.selectedNoteType = value;
                    // Simplest approach: leave dir/filename as-is; user can edit manually.
                });
            });

        // ── Destination directory ──────────────────────────────────────────
        new Setting(contentEl)
            .setName("Base directory")
            .setDesc("Folder path where the .base file will be created. Created if it does not exist.")
            .addText((text) => {
                text.setValue(this.options.dir)
                    .setPlaceholder("E.g., 'Bases/'.")
                    .onChange((v) => { this.options.dir = v.trim(); });
            });

        // ── Filename ───────────────────────────────────────────────────────
        new Setting(contentEl)
            .setName("Base filename")
            .setDesc("Filename for the .base file (include the .base extension).")
            .addText((text) => {
                text.setValue(this.options.filename)
                    .setPlaceholder("E.g., 'article.base'.")
                    .onChange((v) => { this.options.filename = v.trim(); });
            });

        // ── Remap display names ────────────────────────────────────────────
        new Setting(contentEl)
            .setName("Remap property names to display names")
            .setDesc(
                "Register sentence-case display names for all schema properties " +
                "(e.g. \"workflow-effort\" → \"Workflow effort\"). " +
                "When off, Bases shows raw property keys as column headers."
            )
            .addToggle((toggle) =>
                toggle
                    .setValue(this.options.remapDisplayNames)
                    .onChange((v) => { this.options.remapDisplayNames = v; })
            );

        // ── Timestamp columns ──────────────────────────────────────────────
        this.renderTimestampSetting(
            contentEl,
            "Include \"date created\" column (file.ctime)",
            "ctimeProperty"
        );
        this.renderTimestampSetting(
            contentEl,
            "Include \"date modified\" column (file.mtime)",
            "mtimeProperty"
        );

        // ── Buttons ────────────────────────────────────────────────────────
        new Setting(contentEl)
            .addButton((btn) =>
                btn.setButtonText("Create").setCta().onClick(() => {
                    this.resolve(this.options);
                })
            )
            .addButton((btn) =>
                btn.setButtonText("Cancel").onClick(() => {
                    this.resolve(null);
                })
            );
    }

    onClose(): void {
        this.contentEl.empty();
        if (this.onSubmit) {
            this.onSubmit(null);
            this.onSubmit = null;
        }
    }

    private resolve(opts: BaseOptions | null): void {
        if (this.onSubmit) {
            const cb = this.onSubmit;
            this.onSubmit = null;
            this.close();
            cb(opts);
        }
    }

    /** Render a toggle + display-name text input for one timestamp property. */
    private renderTimestampSetting(
        container: HTMLElement,
        label: string,
        key: "ctimeProperty" | "mtimeProperty"
    ): void {
        new Setting(container)
            .setName(label)
            .setDesc("Display name used as the column header in the base.")
            .addToggle((toggle) =>
                toggle
                    .setValue(this.options[key].enabled)
                    .onChange((v) => {
                        this.options[key] = { ...this.options[key], enabled: v };
                    })
            )
            .addText((text) =>
                text
                    .setValue(this.options[key].displayName)
                    .setPlaceholder("Column header")
                    .onChange((v) => {
                        this.options[key] = {
                            ...this.options[key],
                            displayName: v.trim() || this.options[key].displayName,
                        };
                    })
            );
    }

    openAndGetValue(): Promise<BaseOptions | null> {
        return new Promise((resolve) => {
            this.onSubmit = resolve;
            this.open();
        });
    }
}

// ─── Collision modal ──────────────────────────────────────────────────────────

type CollisionAction = "replace" | "rename" | "cancel";

interface CollisionResult {
    action: CollisionAction;
    /** Only set when action === "rename" */
    newFilename?: string;
}

/**
 * Shown when a .base file already exists at the computed path.
 * Offers three choices:
 *   Replace  — overwrite the existing file
 *   Rename   — enter a new filename and create alongside
 *   Cancel   — abort
 */
class CollisionModal extends Modal {
    private existingPath: string;
    private currentFilename: string;
    private onSubmit: ((result: CollisionResult) => void) | null = null;

    constructor(app: App, existingPath: string) {
        super(app);
        this.existingPath = existingPath;
        // Strip directory prefix to show just the filename in the rename property
        this.currentFilename = existingPath.split("/").pop() ?? existingPath;
    }

    onOpen(): void {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.createEl("h3", { text: "File already exists" });
        contentEl.createEl("p", {
            text: `A Base already exists at: ${this.existingPath}`,
            cls: "setting-item-description",
        });

        // ── Rename property (shown above the action buttons) ──────────────────
        let newFilename = this.currentFilename;

        new Setting(contentEl)
            .setName("New filename")
            .setDesc(
                "Edit below then select action."
            )
            .addText((text) => {
                text.setValue(newFilename)
                    .setPlaceholder("")
                    .onChange((v) => { newFilename = v.trim(); });
                // Pre-select the text so the user can type immediately
                window.setTimeout(() => {
                    text.inputEl.focus();
                    text.inputEl.select();
                }, 10);
            });

        // ── Action buttons ─────────────────────────────────────────────────
        new Setting(contentEl)
            .addButton((btn) =>
                btn
                    .setButtonText("Replace")
                    .setDestructive()
                    .onClick(() => this.resolve({ action: "replace" }))
            )
            .addButton((btn) =>
                btn
                    .setButtonText("Rename")
                    .setCta()
                    .onClick(() => {
                        const name = newFilename || this.currentFilename;
                        this.resolve({ action: "rename", newFilename: name });
                    })
            )
            .addButton((btn) =>
                btn
                    .setButtonText("Cancel")
                    .onClick(() => this.resolve({ action: "cancel" }))
            );
    }

    onClose(): void {
        this.contentEl.empty();
        if (this.onSubmit) {
            this.onSubmit({ action: "cancel" });
            this.onSubmit = null;
        }
    }

    private resolve(result: CollisionResult): void {
        if (this.onSubmit) {
            const cb = this.onSubmit;
            this.onSubmit = null;
            this.close();
            cb(result);
        }
    }

    openAndGetValue(): Promise<CollisionResult> {
        return new Promise((resolve) => {
            this.onSubmit = resolve;
            this.open();
        });
    }
}

// ─── Resolve path with collision handling ─────────────────────────────────────

/**
 * Given a desired full path, check for an existing file and prompt the user
 * to replace, rename (returns a new path), or cancel (returns null).
 *
 * Rename loops: if the user enters a name that also collides, the dialog
 * re-opens so they can try again or replace.
 */
async function resolvePathWithCollision(
    app: App,
    dir: string,
    filename: string
): Promise<{ fullPath: string; existing?: { file: TFile; content: string } } | null> {
    let currentFilename = filename;

    while (true) {
        const candidatePath = normalizePath(dir ? `${dir}/${currentFilename}` : currentFilename);
        const existing = app.vault.getAbstractFileByPath(candidatePath);
        const fullPath = validateNewVaultFilePath(app, dir, currentFilename, existing instanceof TFile);
        if (!(existing instanceof TFile)) return { fullPath };
        const content = await app.vault.read(existing);

        const modal = new CollisionModal(app, fullPath);
        const result = await modal.openAndGetValue();

        if (result.action === "cancel") return null;

        if (result.action === "replace") {
            return { fullPath, existing: { file: existing, content } };
        }

        // rename — normalise extension and loop back to check the new name
        let next = result.newFilename ?? currentFilename;
        if (!next.endsWith(".base")) next += ".base";
        currentFilename = next;
    }
}

// ─── Command entry point ───────────────────────────────────────────────────────

/**
 * "Create typed note base" command.
 *
 * Flow:
 *  1. Show note type suggester → user picks a note type
 *  2. Show options dialog (note type re-selectable, dir + filename pre-filled)
 *  3. Generate schema-aware .base file and open it
 */
export async function createTypedNoteBase(
    app: App,
    settings: TypedNoteWorkflowsSettings,
    noteTypeService: NoteTypeService
): Promise<void> {
    try {
        // 1. Fetch available note types
        const noteTypeNames = noteTypeService.getAvailableNoteTypeNames();
        if (!noteTypeNames) return;

        // 2. Note type suggester (first prompt)
        const { StringSuggesterModal } = await import("../modals");
        const suggester = new StringSuggesterModal(
            app,
            noteTypeNames,
            "Create typed note Base — choose note type"
        );
        const selectedNoteType = await suggester.openAndGetValue();
        if (!selectedNoteType) return;

        // 3. Render defaults with both NOTETYPE and the resolved note type property.
        const noteTypePropertyName = noteTypeService.getNoteTypePropertyName();
        const context = { [noteTypePropertyName]: selectedNoteType };
        const defaultDir = await expandTemplate(settings.baseDir, context, selectedNoteType);
        const defaultFilename = await expandTemplate(settings.baseFilename, context, selectedNoteType);

        // 4. Options dialog (note type pre-selected, dir + filename editable)
        const modal = new CreateBaseModal(app, noteTypeNames, {
            selectedNoteType,
            dir: defaultDir,
            filename: defaultFilename,
            remapDisplayNames: settings.baseRemapDisplayNames,
            ctimeProperty: { ...settings.baseCtimeProperty },
            mtimeProperty: { ...settings.baseMtimeProperty },
        });
        const opts = await modal.openAndGetValue();
        if (!opts) return;

        // 5. Normalise filename, resolve dir, handle collisions
        let filename = opts.filename || `${opts.selectedNoteType}.base`;
        if (!filename.endsWith(".base")) filename += ".base";

        const dir = opts.dir.replace(/\/+$/, ""); // strip trailing slashes

        const resolved = await resolvePathWithCollision(app, dir, filename);
        if (!resolved) return;

        const { fullPath, existing } = resolved;

        // Use the same inherited root properties and order as property operations.
        const orderedProperties = (await noteTypeService.getNoteTypePropertyInfo(opts.selectedNoteType))?.properties ?? [];

        // 7. Generate .base content
        const content = generateBaseContent(
            noteTypePropertyName,
            opts.selectedNoteType,
            orderedProperties,
            settings.propertyNames.title,
            opts.remapDisplayNames,
            opts.ctimeProperty,
            opts.mtimeProperty
        );

        // 8. Ensure folder exists, write file (replace or create), and open
        let file: TFile;
        if (existing) {
            await app.vault.process(existing.file, current => {
                if (existing.file.path !== fullPath || app.vault.getAbstractFileByPath(fullPath) !== existing.file || current !== existing.content) {
                    throw new Error("The base changed while confirming replacement. Run the command again.");
                }
                return content;
            });
            file = existing.file;
        } else {
            await ensureFolderExists(app, fullPath.slice(0, Math.max(0, fullPath.lastIndexOf("/"))));
            file = await app.vault.create(fullPath, content);
        }
        await openFile(app, file);
        new Notice(`${existing ? "Replaced" : "Created"} Base: ${fullPath}`);
    } catch (error) {
        console.error("Typed Note Workflows: Error creating Base", error);
        new Notice(`Error creating Base: ${error instanceof Error ? error.message : String(error)}`);
    }
}
