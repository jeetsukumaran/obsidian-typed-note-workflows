import { Plugin, Menu, MenuItem, TAbstractFile, TFile, TFolder, Notice } from "obsidian";
import { TypedNoteWorkflowsSettings, DEFAULT_SETTINGS } from "./types";
import { MissingNoteTypeError, NoteTypeService } from "./services/NoteTypeService";
import { createTypedNoteDraft } from "./services/TypedNoteCreationService";
import type { TypedNoteWorkflowsAPI } from "./api";
import type { CreateTypedNoteOptions } from "./commands/CreateTypedNoteCommand";
import { openFile } from "./utils/helpers";
import { NotePropertiesService } from "./services/NotePropertiesService";
import { TypedNoteWorkflowsSettingTab } from "./SettingsTab";
import {
    createNewTypedNote,
    navigateNext,
    navigatePrevious,
    openTypedNote,
    sortProperties,
    sortPropertiesSchema,
    sortPropertiesAlphabetical,
    insertMissingProperties,
    cleanPropertiesInteractive,
    cleanPropertiesStandard,
    cleanPropertiesStrict,
    reshelveTypedNote,
    renameTypedNoteFile,
    bulkRenameTypedNoteFiles,
    cleanWorkspace,
    curateVault,
    createTypedNoteBase,
    cloneNoteType,
    createNoteType,
    renameNoteType,
    copyPropertiesFrom,
    bulkDesignateNoteType,
    designateNoteType,
} from "./commands";

interface NoteCommand {
    id: string;
    name: string;
    icon: string;
    callback: (file?: TFile) => Promise<void>;
}

function submenuOrSection(item: MenuItem, menu: Menu): Menu {
    // Obsidian implements setSubmenu at runtime but omits it from public typings.
    // Hosts without it get a labeled section.
    const submenuItem = item as MenuItem & { setSubmenu?: () => Menu };
    if (typeof submenuItem.setSubmenu === "function") return submenuItem.setSubmenu();
    item.setIsLabel(true);
    return menu;
}

export default class TypedNoteWorkflowsPlugin extends Plugin {
    settings: TypedNoteWorkflowsSettings = DEFAULT_SETTINGS;
    noteTypeService!: NoteTypeService;
    private notePropertiesService!: NotePropertiesService;

    api?: TypedNoteWorkflowsAPI;

    async onload(): Promise<void> {
        await this.loadSettings();

        // Initialize services
        this.noteTypeService = new NoteTypeService(this.app, this.settings);
        this.api = {
            version: 1,
            getNoteTypes: () => this.noteTypeService.getAvailableNoteTypeNames(false) ?? [],
            getNoteTypePropertyName: () => this.noteTypeService.getNoteTypePropertyName(),
            prepareNote: async request => (await createTypedNoteDraft(this.app, this.settings, this.noteTypeService, request)).plan(),
        };
        this.notePropertiesService = new NotePropertiesService(
            this.app,
            this.settings,
            this.noteTypeService
        );

        // Register commands
        this.registerCommands();

        // Add settings tab
        this.addSettingTab(new TypedNoteWorkflowsSettingTab(this.app, this));
    }

    onunload(): void {
        this.api = undefined;
        // cleanup handled by Obsidian's plugin lifecycle
    }

    /** The native palette and folder commands call this same creation operation. */
    createTypedNote(options: CreateTypedNoteOptions = {}): Promise<TFile | null> {
        return createNewTypedNote(this.app, this.settings, this.noteTypeService, options);
    }

    private registerCommands(): void {
        // The palette and file menu share definitions; only the target differs.
        const noteCommands = new Map<string, NoteCommand[]>([["file", []], ["properties", []]]);
        const addNoteCommand = (scope: "file" | "properties", command: NoteCommand): void => {
            const reportedCommand: NoteCommand = { ...command, callback: async file => {
                try {
                    await command.callback(file);
                } catch (error) {
                    if (error instanceof MissingNoteTypeError) { new Notice(error.message); return; }
                    throw error;
                }
            } };
            const commands = noteCommands.get(scope) ?? [];
            commands.push(reportedCommand);
            noteCommands.set(scope, commands);
            this.addCommand({
                ...reportedCommand,
                checkCallback: checking => {
                    const file = this.app.workspace.getActiveFile();
                    if (!file || (file.extension !== "md" && file.extension !== "qmd")) return false;
                    if (!checking) void reportedCommand.callback(file).catch(error => {
                        console.error("Typed Note Workflows: Note command failed", error);
                        new Notice(error instanceof Error ? error.message : String(error));
                    });
                    return true;
                },
            });
        };

        // Creation belongs to the palette and folder menus, not existing notes.
        const createTypedNoteCommand = {
            id: "create-new-typed-note",
            name: "Note file: Create typed note",
            icon: "file-plus",
            callback: async (directory?: string): Promise<void> => {
                try {
                    const file = await this.createTypedNote({ directory });
                    if (!file) return;
                    new Notice(`Created: ${file.path}`);
                    await openFile(this.app, file);
                } catch (error) {
                    console.error("Typed Note Workflows: Error creating typed note", error);
                    new Notice(`Error creating typed note: ${error instanceof Error ? error.message : String(error)}`);
                }
            },
        };
        this.addCommand({ ...createTypedNoteCommand, callback: () => createTypedNoteCommand.callback() });

        // Navigation commands
        this.addCommand({
            id: "navigate-next",
            name: "Navigate: Next typed note with matching note type",
            callback: () => navigateNext(this.app, this.settings, this.noteTypeService),
        });

        this.addCommand({
            id: "navigate-previous",
            name: "Navigate: Previous typed note with matching note type",
            callback: () => navigatePrevious(this.app, this.settings, this.noteTypeService),
        });

        this.addCommand({
            id: "open-typed-note",
            name: "Navigate: Open typed note by type",
            callback: () =>
                openTypedNote(this.app, this.settings, this.noteTypeService),
        });

        // Properties commands
        addNoteCommand("properties", {
            id: "sort-properties",
            name: "Note properties: Sort",
            icon: "list-ordered",
            callback: file => sortProperties(this.app, this.settings, this.notePropertiesService, file),
        });

        addNoteCommand("properties", {
            id: "sort-properties-schema",
            name: "Note properties: Sort (schema order)",
            icon: "list-ordered",
            callback: file => sortPropertiesSchema(this.app, this.settings, this.notePropertiesService, file),
        });

        addNoteCommand("properties", {
            id: "sort-properties-alphabetical",
            name: "Note properties: Sort (alphabetical)",
            icon: "list-ordered",
            callback: file => sortPropertiesAlphabetical(this.app, this.settings, this.notePropertiesService, file),
        });

        addNoteCommand("properties", {
            id: "insert-missing-properties-alphabetical",
            name: "Note properties: Insert missing (alphabetical)",
            icon: "list-plus",
            callback: file => insertMissingProperties(this.app, this.notePropertiesService, "alphabetical", file),
        });

        addNoteCommand("properties", {
            id: "insert-missing-properties-schema",
            name: "Note properties: Insert missing (schema order)",
            icon: "list-plus",
            callback: file => insertMissingProperties(this.app, this.notePropertiesService, "schema", file),
        });

        addNoteCommand("properties", {
            id: "append-missing-properties",
            name: "Note properties: Append missing",
            icon: "list-plus",
            callback: file => insertMissingProperties(this.app, this.notePropertiesService, "append", file),
        });

        addNoteCommand("properties", {
            id: "prepend-missing-properties",
            name: "Note properties: Prepend missing",
            icon: "list-plus",
            callback: file => insertMissingProperties(this.app, this.notePropertiesService, "prepend", file),
        });

        addNoteCommand("properties", {
            id: "clean-properties",
            name: "Note properties: Clean (interactive)",
            icon: "list-filter",
            callback: file => cleanPropertiesInteractive(this.app, this.settings, this.noteTypeService, this.notePropertiesService, file),
        });

        addNoteCommand("properties", {
            id: "clean-properties-standard",
            name: "Note properties: Clean (standard)",
            icon: "list-filter",
            callback: file => cleanPropertiesStandard(this.app, this.settings, this.noteTypeService, this.notePropertiesService, file),
        });

        addNoteCommand("properties", {
            id: "clean-properties-strict",
            name: "Note properties: Clean (strict)",
            icon: "list-filter",
            callback: file => cleanPropertiesStrict(this.app, this.settings, this.noteTypeService, this.notePropertiesService, file),
        });

        const designate = (file?: TFile, selectedNoteType?: string): Promise<void> => designateNoteType(
            this.app, this.settings, this.noteTypeService, this.notePropertiesService,
            async options => {
                this.settings.noteTypeDesignation = { ...options };
                await this.saveSettings();
            }, file, selectedNoteType
        );
        addNoteCommand("file", {
            // Preserve the persisted command ID so existing hotkeys keep working.
            id: "assign-note-type",
            name: "Note file: Designate type",
            icon: "tag",
            callback: file => designate(file),
        });

        // Storage commands
        addNoteCommand("file", {
            id: "reshelve-typed-note",
            name: "Note file: Reshelve",
            icon: "folder-input",
            callback: file => reshelveTypedNote(this.app, this.settings, this.noteTypeService, this.notePropertiesService, file),
        });

        addNoteCommand("file", {
            id: "rename-typed-note-file",
            name: "Note file: Update name",
            icon: "pencil",
            callback: file => renameTypedNoteFile(this.app, this.settings, this.noteTypeService, this.notePropertiesService, file),
        });

        this.addCommand({
            id: "bulk-rename-typed-note-files",
            name: "Vault: Bulk update names",
            callback: () => bulkRenameTypedNoteFiles(this.app, this.settings, this.noteTypeService, this.notePropertiesService),
        });

        // Workspace commands
        this.addCommand({
            id: "clean-workspace",
            name: "Workspace: Clean",
            callback: () => cleanWorkspace(this.app),
        });

        // Vault curation commands
        this.addCommand({
            id: "curate-vault",
            name: "Vault: Bulk curate typed note properties",
            callback: () =>
                curateVault(
                    this.app,
                    this.settings,
                    this.noteTypeService,
                    this.notePropertiesService
                ),
        });

        // Base commands
        this.addCommand({
            id: "create-typed-note-base",
            name: "Note type: Create Base",
            callback: () =>
                createTypedNoteBase(this.app, this.settings, this.noteTypeService),
        });

        this.addCommand({
            id: "create-note-type",
            name: "Note type: Create new note type",
            callback: () => createNoteType(this.app, this.settings, this.noteTypeService, this.notePropertiesService),
        });

        // Clone commands
        this.addCommand({
            id: "clone-note-type",
            name: "Note type: Clone",
            callback: () =>
                cloneNoteType(this.app, this.settings, this.noteTypeService),
        });

        // Rename note type command
        this.addCommand({
            id: "rename-note-type",
            name: "Note type: Rename",
            callback: () => renameNoteType(this.app, this.settings, this.noteTypeService,
                this.notePropertiesService, () => this.saveSettings()),
        });

        // Copy properties commands
        this.addCommand({
            id: "copy-properties-from",
            name: "Note type: Copy properties from…",
            callback: () =>
                copyPropertiesFrom(this.app, this.settings, this.noteTypeService),
        });

        // Bulk designation commands
        this.addCommand({
            // Preserve the persisted command ID so existing hotkeys keep working.
            id: "bulk-assign-note-type",
            name: "Vault: Bulk designate note type",
            callback: () =>
                bulkDesignateNoteType(
                    this.app,
                    this.settings,
                    this.noteTypeService,
                    this.notePropertiesService
                ),
        });

        // File actions use the clicked note; folder actions preselect its scope.
        this.registerEvent(
            this.app.workspace.on(
                "file-menu",
                (menu: Menu, file: TAbstractFile) => {
                    if (!(file instanceof TFolder) && !(file instanceof TFile && (file.extension === "md" || file.extension === "qmd"))) return;
                    const section = "typed-note-workflows";
                    menu.addItem(item => {
                        const noteTypes = this.noteTypeService.getAvailableNoteTypeNames(false) ?? [];
                        item.setTitle("Designate type").setIcon("tag").setSection(section);
                        if (!noteTypes.length) { item.setDisabled(true); return; }
                        const actions = submenuOrSection(item, menu);
                        for (const noteType of noteTypes) {
                            actions.addItem(action => action.setTitle(noteType).setIcon("tag").setSection(`${section}-note-types`)
                                .onClick(() => file instanceof TFolder
                                    ? bulkDesignateNoteType(this.app, this.settings, this.noteTypeService,
                                        this.notePropertiesService, file.path === "/" ? "" : file.path, noteType)
                                    : designate(file, noteType)));
                        }
                    });
                    menu.addItem(item => {
                        item.setTitle(this.manifest.name).setIcon("workflow").setSection(section);
                        const actions = submenuOrSection(item, menu);

                        if (file instanceof TFolder) {
                            const directory = file.path === "/" ? "" : file.path;
                            actions.addItem(action => action.setTitle(createTypedNoteCommand.name).setIcon(createTypedNoteCommand.icon).setSection(section)
                                .onClick(() => createTypedNoteCommand.callback(directory)));
                            actions.addItem(action => action.setTitle("Bulk designate note type").setIcon("tag").setSection(section)
                                .onClick(() => bulkDesignateNoteType(this.app, this.settings, this.noteTypeService,
                                    this.notePropertiesService, directory)));
                            actions.addItem(action => action.setTitle("Bulk update names").setIcon("pencil").setSection(section)
                                .onClick(() => bulkRenameTypedNoteFiles(this.app, this.settings, this.noteTypeService,
                                    this.notePropertiesService, directory)));
                            actions.addItem(action => action.setTitle("Bulk reshelve").setIcon("folder-input").setSection(section)
                                .onClick(() => curateVault(this.app, this.settings, this.noteTypeService,
                                    this.notePropertiesService, { directory, addMissingProperties: false, removeProperties: "never",
                                        purgeEmptyProperties: false, runSort: false, runReshelve: true })));
                            actions.addItem(action => action.setTitle("Bulk curate typed note properties").setIcon("list-filter").setSection(section)
                                .onClick(() => curateVault(this.app, this.settings, this.noteTypeService,
                                    this.notePropertiesService, { directory })));
                            return;
                        }
                        if (!(file instanceof TFile)) return;
                        for (const [scope, commands] of noteCommands) {
                            for (const command of commands) {
                                actions.addItem(action => action.setTitle(command.name).setIcon(command.icon)
                                    .setSection(`${section}-${scope}`).onClick(() => command.callback(file)));
                            }
                        }

                        if (!this.noteTypeService.isNoteTypeDefinitionFile(file)) return;
                        actions.addItem(action => action.setTitle("Rename note type").setIcon("pencil").setSection(`${section}-type`)
                            .onClick(() => renameNoteType(this.app, this.settings, this.noteTypeService,
                                this.notePropertiesService, () => this.saveSettings(), file)));
                        actions.addItem(action => action.setTitle("Copy properties from…").setIcon("copy-plus").setSection(`${section}-type`)
                            .onClick(() => copyPropertiesFrom(this.app, this.settings, this.noteTypeService, file)));
                    });
                }
            )
        );
    }

    async loadSettings(): Promise<void> {
        // Migrate the previous settings key; future saves use only the new name.
        const { noteTypeAssignment: legacyDesignation, ...loaded } = (await this.loadData()) ?? {};
        this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded);
        const defaultFields: TypedNoteWorkflowsSettings["defaultFieldDefinitions"] = Array.isArray(loaded.defaultFieldDefinitions)
            ? loaded.defaultFieldDefinitions : DEFAULT_SETTINGS.defaultFieldDefinitions;
        this.settings.defaultFieldDefinitions = defaultFields.map(field => ({ ...field }));
        const creationTemplates: TypedNoteWorkflowsSettings["creationTemplateMappings"] =
            loaded.creationTemplateMappings ?? DEFAULT_SETTINGS.creationTemplateMappings;
        this.settings.creationTemplateMappings = creationTemplates.map(([pattern, template]) => [pattern, { ...template }]);
        this.settings.noteTypeDesignation = {
            ...DEFAULT_SETTINGS.noteTypeDesignation,
            ...legacyDesignation,
            ...loaded?.noteTypeDesignation,
        };

        // Ensure nested objects are properly merged
        if (loaded?.propertyNames) {
            this.settings.propertyNames = Object.assign(
                {},
                DEFAULT_SETTINGS.propertyNames,
                loaded.propertyNames
            );
        }
        if (loaded?.pathMappings) {
            this.settings.pathMappings = loaded.pathMappings;
        }
        if (loaded?.filenameMappings) {
            this.settings.filenameMappings = loaded.filenameMappings;
        }
        if (loaded?.baseCtimeProperty) {
            this.settings.baseCtimeProperty = Object.assign(
                {},
                DEFAULT_SETTINGS.baseCtimeProperty,
                loaded.baseCtimeProperty
            );
        }
        if (loaded?.baseMtimeProperty) {
            this.settings.baseMtimeProperty = Object.assign(
                {},
                DEFAULT_SETTINGS.baseMtimeProperty,
                loaded.baseMtimeProperty
            );
        }
    }

    async saveSettings(): Promise<void> {
        await this.saveData(this.settings);

        // Update services with new settings
        this.noteTypeService = new NoteTypeService(this.app, this.settings);
        this.notePropertiesService = new NotePropertiesService(
            this.app,
            this.settings,
            this.noteTypeService
        );
    }
}
