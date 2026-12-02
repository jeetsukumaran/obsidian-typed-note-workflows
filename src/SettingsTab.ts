import { App, PluginSettingTab, Setting, type SettingDefinitionItem } from "obsidian";
import TypedNoteWorkflowsPlugin from "./main";
import { DEFAULT_SETTINGS } from "./types";
import { FIELD_TYPES } from "./schema/fieldTypes";

// ─── Shared template syntax description ───────────────────────────────────────

const TEMPLATE_SYNTAX = [
    "Templates use LiquidJS syntax (liquidjs.com). Properties are available as variables.",
    "",
    "  {{ property }}                                      → insert property value",
    "  {{ property | default: \"val\" }}                    → fallback when property is absent",
    "  {% if property %}/{{ property }}{% endif %}            → prefix '/' when property has a value",
    "  {% if property %}{{ property }}-{% endif %}            → suffix '-' when property has a value",
    "  {% if flag %}archived/{% else %}live/{% endif %} → conditional branch",
    "",
    "Examples:",
    "  {{ production-role | default: \"artifact\" }}",
    "  {% if section %}/{{ section }}{% endif %}{{ title }}",
    "  {% if tag %}[{{ tag }}]{% endif %}",
].join("\n");

// ─── Settings tab ─────────────────────────────────────────────────────────────

export class TypedNoteWorkflowsSettingTab extends PluginSettingTab {
    plugin: TypedNoteWorkflowsPlugin;

    constructor(app: App, plugin: TypedNoteWorkflowsPlugin) {
        super(app, plugin);
        this.plugin = plugin;
        this.containerEl.addClass("tnw-settings");
    }

    override getSettingDefinitions(): SettingDefinitionItem[] {
        return [
            { type: "page", name: "Note types", desc: "Choose schema sources, definition folders, and default fields.", items: this.noteTypeSettings() },
            { type: "page", name: "Properties", desc: "Configure property names, sorting, and date formatting.", items: this.propertySettings() },
            { type: "page", name: "Navigation", desc: "Set note list order and wrap-around navigation.", items: this.navigationSettings() },
            { type: "page", name: "Catalogs", desc: "Set default catalog paths, display names, and date columns.", items: this.catalogSettings() },
            { type: "page", name: "Files and folders", desc: "Configure filename dates, title length, and path and filename mappings.", items: this.fileSettings() },
        ];
    }

    private noteTypeSettings(): SettingDefinitionItem[] {
        return [
            {
                name: "Schema source",
                desc: "Automatic selection prefers Fileclass, then Metadata Menu, then standalone schema files.",
                render: setting => {
                    setting
                        .addDropdown(dropdown => dropdown
                            .addOption("auto", "Automatic")
                            .addOption("fileclass", "Fileclass")
                            // eslint-disable-next-line obsidianmd/ui/sentence-case -- Published plugin name.
                            .addOption("metadata-menu", "Metadata Menu")
                            .addOption("standalone", "Standalone")
                            .setValue(this.plugin.settings.schemaSource)
                            .onChange(async value => {
                                this.plugin.settings.schemaSource = value as typeof this.plugin.settings.schemaSource;
                                await this.plugin.saveSettings();
                                this.update();
                            }));
                },
            },
            {
                name: "Note types path",
                desc: "Vault path to a folder of note type definition notes. " +
                    "Each note's filename becomes a note type name and its properties " +
                    "define the schema for notes of that type. " +
                    "Leave empty to read from the selected schema integration.",
                render: setting => {
                    setting
                        .addText((text) =>
                            text
                                .setPlaceholder("")
                                .setValue(this.plugin.settings.noteTypesPath || "")
                                .onChange(async (value) => {
                                    this.plugin.settings.noteTypesPath = value || null;
                                    await this.plugin.saveSettings();
                                })
                        );
                },
            },
            {
                name: "Fallback note types path",
                desc: "Folder used for standalone schemas when no note types path is set. " +
                    "Defaults to '" + DEFAULT_SETTINGS.noteTypesPathFallback + "'.",
                render: setting => {
                    setting
                        .addText((text) =>
                            text
                                .setPlaceholder(DEFAULT_SETTINGS.noteTypesPathFallback)
                                .setValue(this.plugin.settings.noteTypesPathFallback)
                                .onChange(async (value) => {
                                    this.plugin.settings.noteTypesPathFallback =
                                        value || DEFAULT_SETTINGS.noteTypesPathFallback;
                                    await this.plugin.saveSettings();
                                })
                        );
                },
            },
            {
                name: "Default field definitions",
                desc: "Fields offered when creating a new note type. Edit names and types, and use the arrows to change their order. Configure advanced field options in the created definition.",
                render: setting => {
                    setting.settingEl.addClass("tnw-settings-editor");
                    this.renderDefaultFields(setting.controlEl);
                },
            },
        ];
    }

    private propertySettings(): SettingDefinitionItem[] {
        const resolvedNoteTypeProperty = this.plugin.noteTypeService.getNoteTypePropertyName();
        const noteTypePropertyDesc = this.plugin.settings.propertyNames.noteType
            ? "Property that identifies the note type. " +
              "Used by navigation, reshelving, and opening notes by note type."
            : "Property that identifies the note type. " +
              `Resolved as "${resolvedNoteTypeProperty}" using the selected schema source. ` +
              "Set manually to override.";
        return [
            {
                name: "Note type property",
                desc: noteTypePropertyDesc,
                render: setting => {
                    setting
                        .addText((text) =>
                            text
                                .setPlaceholder(resolvedNoteTypeProperty)
                                .setValue(this.plugin.settings.propertyNames.noteType)
                                .onChange(async (value) => {
                                    this.plugin.settings.propertyNames.noteType = value.trim();
                                    await this.plugin.saveSettings();
                                    this.update();
                                })
                        );
                },
            },
            {
                name: "Title property",
                desc: "Property used as the human-readable title of a note. " +
                    "Referenced as {{ title }} in path and filename templates (LiquidJS syntax).",
                render: setting => {
                    setting
                        .addText((text) =>
                            text
                                .setPlaceholder(DEFAULT_SETTINGS.propertyNames.title)
                                .setValue(this.plugin.settings.propertyNames.title)
                                .onChange(async (value) => {
                                    this.plugin.settings.propertyNames.title =
                                        value || DEFAULT_SETTINGS.propertyNames.title;
                                    await this.plugin.saveSettings();
                                })
                        );
                },
            },
            {
                name: "Default property sort",
                desc: "Sort order applied by 'Note properties: Sort' when no explicit order is requested. " +
                    "'Schema order' follows the property sequence defined in the note type definition; " +
                    "'Alphabetical' sorts A–Z regardless of schema.",
                render: setting => {
                    setting
                        .addDropdown((dropdown) =>
                            dropdown
                                .addOption("schema", "Schema order")
                                .addOption("alphabetical", "Alphabetical")
                                .setValue(this.plugin.settings.defaultPropertySort)
                                .onChange(async (value) => {
                                    this.plugin.settings.defaultPropertySort = value as "schema" | "alphabetical";
                                    await this.plugin.saveSettings();
                                })
                        );
                },
            },
            {
                name: "Date format",
                desc: "Moment.js format string used when writing date properties into new notes. " +
                    "Example: 'YYYY-MM-DDTHH:mm' produces '2024-03-15T09:30'.",
                render: setting => {
                    setting
                        .addText((text) =>
                            text
                                .setPlaceholder(DEFAULT_SETTINGS.dateFormat)
                                .setValue(this.plugin.settings.dateFormat)
                                .onChange(async (value) => {
                                    this.plugin.settings.dateFormat =
                                        value || DEFAULT_SETTINGS.dateFormat;
                                    await this.plugin.saveSettings();
                                })
                        );
                },
            },
        ];
    }

    private navigationSettings(): SettingDefinitionItem[] {
        return [
            {
                name: "Wrap around navigation",
                desc: "When navigating past the last note of a note type, wrap around to the first (and vice versa). " +
                    "Disable to stop at the boundary.",
                render: setting => {
                    setting
                        .addToggle((toggle) =>
                            toggle
                                .setValue(this.plugin.settings.wrapAround)
                                .onChange(async (value) => {
                                    this.plugin.settings.wrapAround = value;
                                    await this.plugin.saveSettings();
                                })
                        );
                },
            },
            {
                name: "Typed note list sort direction",
                desc: "Sort order for file lists shown when navigating or opening notes by note type. " +
                    "Descending places the most recent timestamped filenames first, " +
                    "which is usually the most useful order.",
                render: setting => {
                    setting
                        .addDropdown((dropdown) =>
                            dropdown
                                .addOption("desc", "Descending (newest first)")
                                .addOption("asc", "Ascending (oldest first)")
                                .setValue(this.plugin.settings.typedNoteSortDirection)
                                .onChange(async (value) => {
                                    this.plugin.settings.typedNoteSortDirection = value as "asc" | "desc";
                                    await this.plugin.saveSettings();
                                })
                        );
                },
            },
        ];
    }

    private catalogSettings(): SettingDefinitionItem[] {
        return [
            {
                name: "Catalog directory",
                desc: "Vault folder where catalog files are created. " +
                    "Leave empty to place catalogs in the vault root. " +
                    "Folders are created automatically as needed. " +
                    "Use {{ note-type }} in LiquidJS syntax to insert the note type name.",
                render: setting => {
                    setting
                        .addText((text) =>
                            text
                                .setPlaceholder("(vault root)")
                                .setValue(this.plugin.settings.catalogDir)
                                .onChange(async (value) => {
                                    this.plugin.settings.catalogDir = value.trim();
                                    await this.plugin.saveSettings();
                                })
                        );
                },
            },
            {
                name: "Catalog filename",
                desc: "Filename template for new catalog files (must end with .base). " +
                    "Example: 'catalog.{{ note-type }}.base'.",
                render: setting => {
                    setting
                        .addText((text) =>
                            text
                                .setPlaceholder(DEFAULT_SETTINGS.catalogFilename)
                                .setValue(this.plugin.settings.catalogFilename)
                                .onChange(async (value) => {
                                    this.plugin.settings.catalogFilename =
                                        value || DEFAULT_SETTINGS.catalogFilename;
                                    await this.plugin.saveSettings();
                                })
                        );
                },
            },
            {
                name: "Remap property names to display names",
                desc: "Default for the per-catalog checkbox. " +
                    "When on, newly created catalogs register sentence-case display names for all schema properties " +
                    "(e.g. \"workflow-effort\" → \"Workflow effort\"). " +
                    "Can be overridden each time in the catalog creation dialog.",
                render: setting => {
                    setting
                        .addToggle((toggle) =>
                            toggle
                                .setValue(this.plugin.settings.catalogRemapDisplayNames)
                                .onChange(async (value) => {
                                    this.plugin.settings.catalogRemapDisplayNames = value;
                                    await this.plugin.saveSettings();
                                })
                        );
                },
            },
            {
                name: "Include \"date created\" column (file.ctime)",
                desc: "Append a creation-date column to generated catalogs by default. " +
                    "The text input sets the default display name for the column header.",
                render: setting => {
                    setting
                        .addToggle((toggle) =>
                            toggle
                                .setValue(this.plugin.settings.catalogCtimeProperty.enabled)
                                .onChange(async (value) => {
                                    this.plugin.settings.catalogCtimeProperty = {
                                        ...this.plugin.settings.catalogCtimeProperty,
                                        enabled: value,
                                    };
                                    await this.plugin.saveSettings();
                                })
                        )
                        .addText((text) =>
                            text
                                .setPlaceholder(DEFAULT_SETTINGS.catalogCtimeProperty.displayName)
                                .setValue(this.plugin.settings.catalogCtimeProperty.displayName)
                                .onChange(async (value) => {
                                    this.plugin.settings.catalogCtimeProperty = {
                                        ...this.plugin.settings.catalogCtimeProperty,
                                        displayName: value || DEFAULT_SETTINGS.catalogCtimeProperty.displayName,
                                    };
                                    await this.plugin.saveSettings();
                                })
                        );
                },
            },
            {
                name: "Include \"date modified\" column (file.mtime)",
                desc: "Append a last-modified column to generated catalogs by default. " +
                    "The text input sets the default display name for the column header.",
                render: setting => {
                    setting
                        .addToggle((toggle) =>
                            toggle
                                .setValue(this.plugin.settings.catalogMtimeProperty.enabled)
                                .onChange(async (value) => {
                                    this.plugin.settings.catalogMtimeProperty = {
                                        ...this.plugin.settings.catalogMtimeProperty,
                                        enabled: value,
                                    };
                                    await this.plugin.saveSettings();
                                })
                        )
                        .addText((text) =>
                            text
                                .setPlaceholder(DEFAULT_SETTINGS.catalogMtimeProperty.displayName)
                                .setValue(this.plugin.settings.catalogMtimeProperty.displayName)
                                .onChange(async (value) => {
                                    this.plugin.settings.catalogMtimeProperty = {
                                        ...this.plugin.settings.catalogMtimeProperty,
                                        displayName: value || DEFAULT_SETTINGS.catalogMtimeProperty.displayName,
                                    };
                                    await this.plugin.saveSettings();
                                })
                        );
                },
            },
        ];
    }

    private fileSettings(): SettingDefinitionItem[] {
        return [
            {
                name: "Maximum title length",
                desc: "Maximum number of characters taken from the title property when constructing filenames. " +
                    "Longer titles are truncated at this limit before sanitisation.",
                render: setting => {
                    setting
                        .addText((text) =>
                            text
                                .setPlaceholder(String(DEFAULT_SETTINGS.maxTitleLength))
                                .setValue(String(this.plugin.settings.maxTitleLength))
                                .onChange(async (value) => {
                                    const num = parseInt(value);
                                    if (!isNaN(num) && num > 0) {
                                        this.plugin.settings.maxTitleLength = num;
                                        await this.plugin.saveSettings();
                                    }
                                })
                        );
                },
            },
            {
                name: "Date prefix source properties",
                desc: "Properties to check (in order) when determining the date used in a filename prefix during reshelving. " +
                    "The first property that contains a valid date wins. " +
                    "Falls back to the file's creation time if none are found. " +
                    "One property name per line.",
                render: setting => {
                    setting
                        .addTextArea((text) =>
                            text
                                .setPlaceholder(
                                    DEFAULT_SETTINGS.titlePrefixDateProperties.join("\n")
                                )
                                .setValue(
                                    this.plugin.settings.titlePrefixDateProperties.join("\n")
                                )
                                .onChange(async (value) => {
                                    this.plugin.settings.titlePrefixDateProperties = value
                                        .split("\n")
                                        .map((s) => s.trim())
                                        .filter((s) => s.length > 0);
                                    await this.plugin.saveSettings();
                                })
                        );
                },
            },
            {
                name: "Path mappings",
                desc: "Map the note type value to a destination folder. " +
                    "The first matching regex wins; capture groups are available as $1, $2, … in the template. " +
                    "Example: ^(.+)$ → content/$1 puts every note type under content/<note-type>.",
                render: setting => {
                    setting.settingEl.addClass("tnw-settings-editor");
                    const help = setting.descEl.createEl("details");
                    help.createEl("summary", { text: "Template syntax and examples" });
                    help.createEl("div", { text: TEMPLATE_SYNTAX, cls: "tnw-code-hint" });
                    setting.controlEl.addClass("path-mappings");
                    this.renderPathMappings(setting.controlEl);
                },
            },
            {
                name: "Filename mappings",
                desc: "Map the note type value to a filename template. The first matching pattern wins. " +
                    "{{ date }} expands to the YYYYMMDDTHHmm date prefix; any property is available as a LiquidJS variable. " +
                    "Example: {{ date }}--{{ title }} produces '20240315T0930--My Note'.",
                render: setting => {
                    setting.settingEl.addClass("tnw-settings-editor");
                    const help = setting.descEl.createEl("details");
                    help.createEl("summary", { text: "Template syntax and examples" });
                    help.createEl("div", { text: TEMPLATE_SYNTAX, cls: "tnw-code-hint" });
                    setting.controlEl.addClass("filename-mappings");
                    this.renderFilenameMappings(setting.controlEl);
                },
            },
        ];
    }

    // ── Generic mapping renderer ───────────────────────────────────────────────

    /**
     * Render a reorderable list of [pattern, template] mappings.
     *
     * Each row has:
     *  • A drag handle (⠿) — HTML5 drag-and-drop for mouse/touch reordering.
     *  • ↑ / ↓ buttons   — keyboard-accessible move controls.
     *  • Pattern and template inputs.
     *  • A remove (✕) button.
     *
     * @param container   The host element to render into.
     * @param mappings    Reference to the live settings array.
     * @param rowCls      CSS class for each row element.
     * @param patternPh   Placeholder text for the pattern input.
     * @param templatePh  Placeholder text for the template input.
     * @param defaultRow  Factory for the default [pattern, template] when adding.
     * @param onUpdate    Called after any mutation so the caller can save + re-render.
     */
    private renderMappingList(
        container: HTMLElement,
        mappings: [string, string][],
        rowCls: string,
        patternPh: string,
        templatePh: string,
        defaultRow: () => [string, string],
        onUpdate: () => Promise<void>
    ): void {
        container.empty();

        // Track which row is being dragged so we can compute the drop target.
        let dragSourceIndex = -1;

        for (let i = 0; i < mappings.length; i++) {
            const [pattern, template] = mappings[i];

            const rowEl = container.createDiv({ cls: `mapping-row ${rowCls}` });
            rowEl.setAttr("draggable", "true");
            rowEl.setAttr("aria-label", `Mapping ${i + 1} of ${mappings.length}`);

            // ── Drag handle ──────────────────────────────────────────────────
            const handle = rowEl.createSpan({ cls: "mapping-drag-handle", text: "⠿" });
            handle.setAttr("aria-hidden", "true");
            handle.setAttr("title", "Drag to reorder");

            // HTML5 drag-and-drop — attached to the whole row but initiated via
            // the handle so accidental drags on inputs are avoided.
            handle.addEventListener("mousedown", () => {
                rowEl.setAttr("draggable", "true");
            });

            rowEl.addEventListener("dragstart", (e: DragEvent) => {
                dragSourceIndex = i;
                rowEl.addClass("mapping-row--dragging");
                e.dataTransfer?.setDragImage(rowEl, 0, 0);
                if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
            });

            rowEl.addEventListener("dragend", () => {
                rowEl.removeClass("mapping-row--dragging");
                container
                    .querySelectorAll(".mapping-row--drag-over")
                    .forEach((el) => el.removeClass("mapping-row--drag-over"));
            });

            rowEl.addEventListener("dragover", (e: DragEvent) => {
                e.preventDefault();
                if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
                // Highlight the row the user is hovering over.
                container
                    .querySelectorAll(".mapping-row--drag-over")
                    .forEach((el) => el.removeClass("mapping-row--drag-over"));
                if (dragSourceIndex !== i) {
                    rowEl.addClass("mapping-row--drag-over");
                }
            });

            rowEl.addEventListener("dragleave", () => {
                rowEl.removeClass("mapping-row--drag-over");
            });

            rowEl.addEventListener("drop", (e: DragEvent) => {
                e.preventDefault();
                rowEl.removeClass("mapping-row--drag-over");
                if (dragSourceIndex === -1 || dragSourceIndex === i) return;

                // Reorder: remove the dragged item and insert it at the drop position.
                const [moved] = mappings.splice(dragSourceIndex, 1);
                mappings.splice(i, 0, moved);
                dragSourceIndex = -1;
                void onUpdate();
            });

            // ── Move up / Move down buttons ──────────────────────────────────
            const reorderGroup = rowEl.createDiv({ cls: "mapping-reorder-group" });

            const upBtn = reorderGroup.createEl("button", {
                cls: "mapping-reorder-btn",
                text: "↑",
            });
            upBtn.setAttr("aria-label", "Move up");
            upBtn.setAttr("title", "Move up");
            if (i === 0) upBtn.setAttr("disabled", "true");
            upBtn.addEventListener("click", () => {
                if (i === 0) return;
                [mappings[i - 1], mappings[i]] = [mappings[i], mappings[i - 1]];
                void onUpdate();
            });

            const downBtn = reorderGroup.createEl("button", {
                cls: "mapping-reorder-btn",
                text: "↓",
            });
            downBtn.setAttr("aria-label", "Move down");
            downBtn.setAttr("title", "Move down");
            if (i === mappings.length - 1) downBtn.setAttr("disabled", "true");
            downBtn.addEventListener("click", () => {
                if (i === mappings.length - 1) return;
                [mappings[i], mappings[i + 1]] = [mappings[i + 1], mappings[i]];
                void onUpdate();
            });

            // ── Pattern input ────────────────────────────────────────────────
            const patternInput = rowEl.createEl("input", {
                type: "text",
                value: pattern,
                placeholder: patternPh,
            });
            patternInput.addEventListener("change", () => {
                mappings[i][0] = patternInput.value;
                void this.plugin.saveSettings();
            });

            rowEl.createSpan({ text: "→", cls: "mapping-arrow" });

            // ── Template input ───────────────────────────────────────────────
            const templateInput = rowEl.createEl("input", {
                type: "text",
                value: template,
                placeholder: templatePh,
            });
            templateInput.addEventListener("change", () => {
                mappings[i][1] = templateInput.value;
                void this.plugin.saveSettings();
            });

            // ── Remove button ────────────────────────────────────────────────
            const removeBtn = rowEl.createEl("button", {
                cls: "mapping-remove-btn",
                text: "✕",
            });
            removeBtn.setAttr("aria-label", "Remove mapping");
            removeBtn.setAttr("title", "Remove");
            removeBtn.addEventListener("click", () => {
                mappings.splice(i, 1);
                void onUpdate();
            });
        }

        // ── Add row ──────────────────────────────────────────────────────────
        const addBtn = container.createEl("button", {
            cls: "mapping-add-btn",
            text: "Add mapping",
        });
        addBtn.addEventListener("click", () => {
            mappings.push(defaultRow());
            void onUpdate();
        });
    }

    private renderDefaultFields(container: HTMLElement): void {
        container.empty();
        const fields = this.plugin.settings.defaultFieldDefinitions;
        const saveAndRender = async () => { await this.plugin.saveSettings(); this.renderDefaultFields(container); };
        fields.forEach((field, index) => {
            new Setting(container).setName(`Field ${index + 1}`)
                .addText(text => {
                    text.setPlaceholder("Field name").setValue(field.name).onChange(async value => {
                        field.name = value.trim();
                        await this.plugin.saveSettings();
                    });
                    text.inputEl.setAttribute("aria-label", `Field ${index + 1} name`);
                })
                .addDropdown(dropdown => {
                    for (const type of FIELD_TYPES) dropdown.addOption(type, type);
                    if (!FIELD_TYPES.includes(field.type)) dropdown.addOption(field.type, `${field.type} (unsupported)`);
                    dropdown.setValue(field.type).onChange(async value => { field.type = value; await this.plugin.saveSettings(); });
                    dropdown.selectEl.setAttribute("aria-label", `Field ${index + 1} type`);
                })
                .addExtraButton(button => button.setIcon("arrow-up").setTooltip("Move field up").setDisabled(index === 0).onClick(async () => {
                    if (index === 0) return;
                    [fields[index - 1], fields[index]] = [fields[index], fields[index - 1]];
                    await saveAndRender();
                }))
                .addExtraButton(button => button.setIcon("arrow-down").setTooltip("Move field down").setDisabled(index === fields.length - 1).onClick(async () => {
                    if (index === fields.length - 1) return;
                    [fields[index], fields[index + 1]] = [fields[index + 1], fields[index]];
                    await saveAndRender();
                }))
                .addExtraButton(button => button.setIcon("trash").setTooltip("Delete field").onClick(async () => {
                    fields.splice(index, 1);
                    await saveAndRender();
                }));
        });
        new Setting(container).addButton(button => button.setButtonText("Add field").onClick(async () => {
            fields.push({ name: "", type: "Input" });
            await saveAndRender();
        }));
    }

    // ── Path and filename mapping editors ──────────────────────────────────

    private renderPathMappings(container: HTMLElement): void {
        this.renderMappingList(
            container,
            this.plugin.settings.pathMappings,
            "path-mapping",
            "Pattern (regex, e.g. ^(.+)$)",
            "Template (e.g. content/$1 or {% if section %}{{ section }}/{% endif %}$1)",
            () => ["^(.+)$", "content/$1"],
            async () => {
                await this.plugin.saveSettings();
                this.renderPathMappings(container);
            }
        );
    }

    private renderFilenameMappings(container: HTMLElement): void {
        this.renderMappingList(
            container,
            this.plugin.settings.filenameMappings,
            "filename-mapping",
            "Pattern (regex, e.g. ^.*$)",
            "Template (e.g. {{ date }}--{{ title }})",
            () => ["^.*$", "{{ date }}--{{ title }}"],
            async () => {
                await this.plugin.saveSettings();
                this.renderFilenameMappings(container);
            }
        );
    }
}
