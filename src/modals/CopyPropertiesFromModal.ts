import { App, Modal, Setting } from "obsidian";
import { PropertyDefinition } from "../types";
import { generatePropertyId } from "../utils/propertyUtils";

// ── Internal data model ────────────────────────────────────────────────────

interface PropertyEntry {
    /** Original name in the source note type */
    readonly sourceName: string;
    /** Editable name; defaults to sourceName */
    displayName: string;
    readonly type: string;
    readonly options: Record<string, unknown>;
    readonly path: string;
    /** Whether the property is selected for copying */
    included: boolean;
    /**
     * True when a property with this name already exists in the target.
     * Pre-existing properties default to unchecked; if the user checks them
     * the copied definition will overwrite the existing one.
     */
    readonly existsInTarget: boolean;
    /** Fresh ID — used only for new properties; overwritten properties keep their target ID */
    readonly newId: string;
}

/** Result handed back to the command when the user confirms */
export interface CopyPropertiesResult {
    /** Properties the user selected, in the order they arranged them */
    properties: PropertyDefinition[];
    /** Ordered IDs — for `fieldsOrder` merging in the target fileClass */
    propertyOrder: string[];
    /** Names of properties that will overwrite an existing definition in the target */
    overwriteNames: Set<string>;
}

// ── Modal ──────────────────────────────────────────────────────────────────

/**
 * Modal for "Copy properties from …" — copies a subset of properties from a source
 * type into a target note type that already exists.
 *
 * Differences from {@link CloneNoteTypeModal}:
 *  - No name input (the target already has a name).
 *  - Properties that already exist in the target are shown with an "overwrite"
 *    badge and default to **unchecked**; the user must explicitly opt in to
 *    replacing them.
 *  - Properties new to the target default to **checked**.
 *  - Drag / ↑↓ reordering and rename inputs behave identically to the clone modal.
 */
export class CopyPropertiesFromModal extends Modal {
    private sourceName: string;
    private targetName: string;
    private entries: PropertyEntry[];

    private submitted = false;
    private onSubmit: ((result: CopyPropertiesResult | null) => void) | null = null;

    private propertyListEl: HTMLElement | null = null;
    private errorEl: HTMLElement | null = null;

    constructor(
        app: App,
        sourceName: string,
        sourceProperties: PropertyDefinition[],
        targetName: string,
        targetPropertyNames: Set<string>
    ) {
        super(app);
        this.sourceName = sourceName;
        this.targetName = targetName;

        this.entries = sourceProperties.map((f) => {
            const existsInTarget = targetPropertyNames.has(f.name);
            return {
                sourceName: f.name,
                displayName: f.name,
                type: f.type ?? "Input",
                options: (f.options as Record<string, unknown>) ?? {},
                path: ((f as unknown) as Record<string, unknown>).path as string ?? "",
                // Pre-existing properties default unchecked; new properties default checked.
                included: !existsInTarget,
                existsInTarget,
                newId: generatePropertyId(),
            };
        });
    }

    // ── Lifecycle ────────────────────────────────────────────────────────────

    onOpen(): void {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.addClass("copy-properties-from-modal");

        contentEl.createEl("h2", { text: "Copy properties from…" });

        const metaEl = contentEl.createDiv({ cls: "tnw-copy-properties-meta" });
        metaEl.createSpan({ cls: "tnw-copy-properties-source-label", text: this.sourceName });
        metaEl.createSpan({ cls: "tnw-copy-properties-arrow", text: " → " });
        metaEl.createSpan({ cls: "tnw-copy-properties-target-label", text: this.targetName });

        // Legend
        const legendEl = contentEl.createEl("p", { cls: "tnw-copy-properties-legend" });
        legendEl.createSpan({ text: "Checked properties will be copied. " });
        const overwriteSpan = legendEl.createSpan({
            cls: "tnw-copy-properties-overwrite-badge tnw-copy-properties-overwrite-badge--inline",
            text: "overwrite",
        });
        overwriteSpan.setAttr("title", "This property already exists in the target note type");
        legendEl.createSpan({ text: " properties already exist in the target and are unchecked by default — check to replace them." });

        this.propertyListEl = contentEl.createDiv({ cls: "tnw-clone-property-list" });
        this.renderPropertyRows(this.propertyListEl);

        // Error message
        this.errorEl = contentEl.createEl("p", {
            cls: "tnw-clone-name-error is-hidden",
            text: "",
        });

        new Setting(contentEl)
            .addButton((btn) =>
                btn
                    .setButtonText("Copy")
                    .setCta()
                    .onClick(() => this.trySubmit())
            )
            .addButton((btn) =>
                btn.setButtonText("Cancel").onClick(() => this.close())
            );
    }

    onClose(): void {
        this.contentEl.empty();
        this.propertyListEl = null;
        this.errorEl = null;

        if (this.onSubmit) {
            const cb = this.onSubmit;
            this.onSubmit = null;
            cb(this.submitted ? this.buildResult() : null);
        }
    }

    // ── Public API ───────────────────────────────────────────────────────────

    openAndGetValue(): Promise<CopyPropertiesResult | null> {
        return new Promise((resolve) => {
            this.onSubmit = resolve;
            this.open();
        });
    }

    // ── Property rows ────────────────────────────────────────────────────────────

    private renderPropertyRows(container: HTMLElement): void {
        container.empty();

        let dragSourceIndex = -1;

        for (let i = 0; i < this.entries.length; i++) {
            const entry = this.entries[i];

            const rowEl = container.createDiv({
                cls: "tnw-mapping-row tnw-clone-property-row",
            });
            rowEl.setAttr("draggable", "true");
            rowEl.setAttr(
                "aria-label",
                `Property ${i + 1} of ${this.entries.length}: ${entry.displayName}`
            );

            // ── Drag handle ──────────────────────────────────────────────────
            const handle = rowEl.createSpan({
                cls: "tnw-mapping-drag-handle",
                text: "⠿",
            });
            handle.setAttr("title", "Drag to reorder");
            handle.setAttr("aria-hidden", "true");

            handle.addEventListener("mousedown", () => {
                rowEl.setAttr("draggable", "true");
            });

            rowEl.addEventListener("dragstart", (e: DragEvent) => {
                dragSourceIndex = i;
                rowEl.addClass("tnw-mapping-row--dragging");
                e.dataTransfer?.setDragImage(rowEl, 0, 0);
                if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
            });

            rowEl.addEventListener("dragend", () => {
                rowEl.removeClass("tnw-mapping-row--dragging");
                container
                    .querySelectorAll(".tnw-mapping-row--drag-over")
                    .forEach((el) => el.removeClass("tnw-mapping-row--drag-over"));
            });

            rowEl.addEventListener("dragover", (e: DragEvent) => {
                e.preventDefault();
                if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
                container
                    .querySelectorAll(".tnw-mapping-row--drag-over")
                    .forEach((el) => el.removeClass("tnw-mapping-row--drag-over"));
                if (dragSourceIndex !== i) {
                    rowEl.addClass("tnw-mapping-row--drag-over");
                }
            });

            rowEl.addEventListener("dragleave", () => {
                rowEl.removeClass("tnw-mapping-row--drag-over");
            });

            rowEl.addEventListener("drop", (e: DragEvent) => {
                e.preventDefault();
                rowEl.removeClass("tnw-mapping-row--drag-over");
                if (dragSourceIndex === -1 || dragSourceIndex === i) return;
                const [moved] = this.entries.splice(dragSourceIndex, 1);
                this.entries.splice(i, 0, moved);
                dragSourceIndex = -1;
                this.renderPropertyRows(container);
            });

            // ── ↑ / ↓ reorder buttons ────────────────────────────────────────
            const reorderGroup = rowEl.createDiv({ cls: "tnw-mapping-reorder-group" });

            const upBtn = reorderGroup.createEl("button", {
                cls: "tnw-mapping-reorder-btn",
                text: "↑",
            });
            upBtn.setAttr("aria-label", "Move property up");
            upBtn.setAttr("title", "Move up");
            if (i === 0) upBtn.setAttr("disabled", "true");
            upBtn.addEventListener("click", (e) => {
                e.preventDefault();
                if (i === 0) return;
                [this.entries[i - 1], this.entries[i]] = [this.entries[i], this.entries[i - 1]];
                this.renderPropertyRows(container);
            });

            const downBtn = reorderGroup.createEl("button", {
                cls: "tnw-mapping-reorder-btn",
                text: "↓",
            });
            downBtn.setAttr("aria-label", "Move property down");
            downBtn.setAttr("title", "Move down");
            if (i === this.entries.length - 1) downBtn.setAttr("disabled", "true");
            downBtn.addEventListener("click", (e) => {
                e.preventDefault();
                if (i === this.entries.length - 1) return;
                [this.entries[i], this.entries[i + 1]] = [this.entries[i + 1], this.entries[i]];
                this.renderPropertyRows(container);
            });

            // ── Checkbox ─────────────────────────────────────────────────────
            const checkbox = rowEl.createEl("input", {
                cls: "tnw-clone-property-checkbox",
            });
            checkbox.type = "checkbox";
            checkbox.checked = entry.included;
            checkbox.setAttr("aria-label", `Copy property "${entry.displayName}"`);

            checkbox.addEventListener("change", () => {
                this.entries[i].included = checkbox.checked;
                nameInput.disabled = !checkbox.checked;
                if (!checkbox.checked) {
                    nameInput.addClass("tnw-clone-property-name-input--disabled");
                } else {
                    nameInput.removeClass("tnw-clone-property-name-input--disabled");
                }
            });

            // ── Name input ───────────────────────────────────────────────────
            const nameInput = rowEl.createEl("input", {
                cls: "tnw-clone-property-name-input",
            });
            nameInput.type = "text";
            nameInput.value = entry.displayName;
            nameInput.placeholder = entry.sourceName;
            nameInput.disabled = !entry.included;
            if (!entry.included) nameInput.addClass("tnw-clone-property-name-input--disabled");
            nameInput.setAttr("aria-label", `Rename property (source: ${entry.sourceName})`);

            nameInput.addEventListener("input", () => {
                const val = nameInput.value.trim();
                this.entries[i].displayName = val || entry.sourceName;
            });

            nameInput.addEventListener("blur", () => {
                if (!nameInput.value.trim()) {
                    this.entries[i].displayName = entry.sourceName;
                    nameInput.value = entry.sourceName;
                }
            });

            // ── Property type badge ───────────────────────────────────────────────────
            rowEl.createSpan({
                cls: "tnw-clone-property-type-badge",
                text: entry.type,
            });

            // ── Overwrite badge (only for properties already in target) ───────────
            if (entry.existsInTarget) {
                const badge = rowEl.createSpan({
                    cls: "tnw-copy-properties-overwrite-badge",
                    text: "overwrite",
                });
                badge.setAttr("title", "This property already exists in the target note type. Check to replace its definition.");
            }
        }
    }

    // ── Validation & submission ───────────────────────────────────────────────

    private trySubmit(): void {
        if (!this.entries.some((e) => e.included)) {
            if (this.errorEl) {
                this.errorEl.textContent = "Select at least one property to copy.";
                this.errorEl.removeClass("is-hidden");
            }
            return;
        }
        this.submitted = true;
        this.close();
    }

    // ── Result builder ────────────────────────────────────────────────────────

    private buildResult(): CopyPropertiesResult {
        const included = this.entries.filter((e) => e.included);
        const overwriteNames = new Set(
            included.filter((e) => e.existsInTarget).map((e) => e.displayName)
        );

        const properties: PropertyDefinition[] = included.map((e) => ({
            id: e.newId,
            name: e.displayName,
            type: e.type,
            options: e.options,
            ...(e.path ? { path: e.path } : {}),
        }));

        const propertyOrder = included.map((e) => e.newId);

        return { properties, propertyOrder, overwriteNames };
    }
}
