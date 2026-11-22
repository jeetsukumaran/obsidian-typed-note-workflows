import { Plugin, Menu, MenuItem, TAbstractFile, TFile, TFolder } from "obsidian";
import { TypedNoteWorkflowsSettings, DEFAULT_SETTINGS } from "./types";
import { NoteTypeService } from "./services/NoteTypeService";
import { FrontmatterService } from "./services/FrontmatterService";
import { TypedNoteWorkflowsSettingTab } from "./SettingsTab";
import {
    createNewTypedNote,
    navigateNext,
    navigatePrevious,
    openTypedNote,
    sortFrontmatter,
    sortFrontmatterSchema,
    sortFrontmatterAlphabetical,
    insertMissingFrontmatter,
    cleanFrontmatterInteractive,
    cleanFrontmatterStandard,
    cleanFrontmatterStrict,
    reshelveTypedNote,
    renameTypedNoteFile,
    bulkRenameTypedNoteFiles,
    cleanWorkspace,
    curateVault,
    createTypedNoteCatalog,
    cloneNoteType,
    renameNoteType,
    copyFieldsFrom,
    bulkAssignNoteType,
    assignNoteType,
} from "./commands";

export default class TypedNoteWorkflowsPlugin extends Plugin {
    settings: TypedNoteWorkflowsSettings = DEFAULT_SETTINGS;
    noteTypeService!: NoteTypeService;
    private frontmatterService!: FrontmatterService;

    async onload(): Promise<void> {
        await this.loadSettings();

        // Initialize services
        this.noteTypeService = new NoteTypeService(this.app, this.settings);
        this.frontmatterService = new FrontmatterService(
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
        // cleanup handled by Obsidian's plugin lifecycle
    }

    private registerCommands(): void {
        /* eslint-disable obsidianmd/ui/sentence-case -- Command labels use the requested "Scope: Action" capitalization. */
        // Create commands
        this.addCommand({
            id: "create-new-typed-note",
            name: "Note file: Create typed note",
            callback: () =>
                createNewTypedNote(this.app, this.settings, this.noteTypeService),
        });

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

        // Frontmatter commands
        this.addCommand({
            id: "sort-frontmatter",
            name: "Note file: Sort frontmatter",
            callback: () =>
                sortFrontmatter(this.app, this.settings, this.frontmatterService),
        });

        this.addCommand({
            id: "sort-frontmatter-schema",
            name: "Note file: Sort frontmatter (schema order)",
            callback: () =>
                sortFrontmatterSchema(this.app, this.settings, this.frontmatterService),
        });

        this.addCommand({
            id: "sort-frontmatter-alphabetical",
            name: "Note file: Sort frontmatter (alphabetical)",
            callback: () =>
                sortFrontmatterAlphabetical(this.app, this.settings, this.frontmatterService),
        });

        this.addCommand({
            id: "insert-missing-frontmatter-alphabetical",
            name: "Note file: Insert missing frontmatter (alphabetical)",
            callback: () =>
                insertMissingFrontmatter(this.app, this.frontmatterService, "alphabetical"),
        });

        this.addCommand({
            id: "insert-missing-frontmatter-schema",
            name: "Note file: Insert missing frontmatter (schema order)",
            callback: () =>
                insertMissingFrontmatter(this.app, this.frontmatterService, "schema"),
        });

        this.addCommand({
            id: "append-missing-frontmatter",
            name: "Note file: Append missing frontmatter",
            callback: () =>
                insertMissingFrontmatter(this.app, this.frontmatterService, "append"),
        });

        this.addCommand({
            id: "prepend-missing-frontmatter",
            name: "Note file: Prepend missing frontmatter",
            callback: () =>
                insertMissingFrontmatter(this.app, this.frontmatterService, "prepend"),
        });

        this.addCommand({
            id: "clean-frontmatter",
            name: "Note file: Clean frontmatter (interactive)",
            callback: () =>
                cleanFrontmatterInteractive(
                    this.app,
                    this.settings,
                    this.noteTypeService,
                    this.frontmatterService
                ),
        });

        this.addCommand({
            id: "clean-frontmatter-standard",
            name: "Note file: Clean frontmatter (standard)",
            callback: () =>
                cleanFrontmatterStandard(
                    this.app,
                    this.settings,
                    this.noteTypeService,
                    this.frontmatterService
                ),
        });

        this.addCommand({
            id: "clean-frontmatter-strict",
            name: "Note file: Clean frontmatter (strict)",
            callback: () =>
                cleanFrontmatterStrict(
                    this.app,
                    this.settings,
                    this.noteTypeService,
                    this.frontmatterService
                ),
        });

        this.addCommand({
            id: "assign-note-type",
            name: "Note file: Assign type",
            callback: () => assignNoteType(
                this.app,
                this.settings,
                this.noteTypeService,
                this.frontmatterService,
                async options => {
                    this.settings.noteTypeAssignment = { ...options };
                    await this.saveSettings();
                }
            ),
        });

        // Storage commands
        this.addCommand({
            id: "reshelve-typed-note",
            name: "Note file: Reshelve",
            callback: () => reshelveTypedNote(this.app, this.settings, this.noteTypeService, this.frontmatterService),
        });

        this.addCommand({
            id: "rename-typed-note-file",
            name: "Note file: Update name",
            callback: () => renameTypedNoteFile(this.app, this.settings, this.noteTypeService, this.frontmatterService),
        });

        this.addCommand({
            id: "bulk-rename-typed-note-files",
            name: "Vault: Bulk update names",
            callback: () => bulkRenameTypedNoteFiles(this.app, this.settings, this.noteTypeService, this.frontmatterService),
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
            name: "Vault: Bulk curate typed note metadata",
            callback: () =>
                curateVault(
                    this.app,
                    this.settings,
                    this.noteTypeService,
                    this.frontmatterService
                ),
        });

        // Catalog commands
        this.addCommand({
            id: "create-typed-note-catalog",
            name: "Note type: Create catalog",
            callback: () =>
                createTypedNoteCatalog(this.app, this.settings, this.noteTypeService),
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
                this.frontmatterService, () => this.saveSettings()),
        });

        // Copy fields commands
        this.addCommand({
            id: "copy-fields-from",
            name: "Note type: Copy fields from…",
            callback: () =>
                copyFieldsFrom(this.app, this.settings, this.noteTypeService),
        });

        // Bulk assign commands
        this.addCommand({
            id: "bulk-assign-note-type",
            name: "Vault: Bulk assign note type",
            callback: () =>
                bulkAssignNoteType(
                    this.app,
                    this.settings,
                    this.noteTypeService,
                    this.frontmatterService
                ),
        });

        /* eslint-enable obsidianmd/ui/sentence-case */

        // File actions use the clicked note; folder actions preselect its scope.
        this.registerEvent(
            this.app.workspace.on(
                "file-menu",
                (menu: Menu, file: TAbstractFile) => {
                    if (!(file instanceof TFolder) && !(file instanceof TFile && (file.extension === "md" || file.extension === "qmd"))) return;
                    menu.addItem(item => {
                        const section = "typed-note-workflows";
                        item.setTitle(this.manifest.name).setIcon("workflow").setSection(section);
                        // Obsidian implements setSubmenu at runtime but omits it from
                        // public typings. Hosts without it get a labeled section.
                        const submenuItem = item as MenuItem & { setSubmenu?: () => Menu };
                        const actions = typeof submenuItem.setSubmenu === "function" ? submenuItem.setSubmenu() : menu;
                        if (actions === menu) item.setIsLabel(true);

                        if (file instanceof TFolder) {
                            const directory = file.path === "/" ? "" : file.path;
                            actions.addItem(action => action.setTitle("Bulk update names").setIcon("pencil").setSection(section)
                                .onClick(() => bulkRenameTypedNoteFiles(this.app, this.settings, this.noteTypeService,
                                    this.frontmatterService, directory)));
                            actions.addItem(action => action.setTitle("Bulk reshelve").setIcon("folder-input").setSection(section)
                                .onClick(() => curateVault(this.app, this.settings, this.noteTypeService,
                                    this.frontmatterService, { directory, addMissingFields: false, removeFields: "never",
                                        purgeEmptyFields: false, runSort: false, runReshelve: true })));
                            actions.addItem(action => action.setTitle("Bulk curate typed note metadata").setIcon("list-filter").setSection(section)
                                .onClick(() => curateVault(this.app, this.settings, this.noteTypeService,
                                    this.frontmatterService, { directory })));
                            return;
                        }
                        if (!(file instanceof TFile)) return;
                        actions.addItem(action => action.setTitle("Update name").setIcon("pencil").setSection(section)
                            .onClick(() => renameTypedNoteFile(this.app, this.settings, this.noteTypeService, this.frontmatterService, file)));
                        actions.addItem(action => action.setTitle("Reshelve").setIcon("folder-input").setSection(section)
                            .onClick(() => reshelveTypedNote(this.app, this.settings, this.noteTypeService, this.frontmatterService, file)));

                        if (!this.noteTypeService.isNoteTypeDefinitionFile(file)) return;
                        actions.addItem(action => action.setTitle("Rename note type").setIcon("pencil").setSection(section)
                            .onClick(() => renameNoteType(this.app, this.settings, this.noteTypeService,
                                this.frontmatterService, () => this.saveSettings(), file)));
                        actions.addItem(action => action.setTitle("Copy fields from…").setIcon("copy-plus").setSection(section)
                            .onClick(() => copyFieldsFrom(this.app, this.settings, this.noteTypeService, file)));
                    });
                }
            )
        );
    }

    async loadSettings(): Promise<void> {
        const loaded = await this.loadData();
        this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded);
        this.settings.noteTypeAssignment = {
            ...DEFAULT_SETTINGS.noteTypeAssignment,
            ...loaded?.noteTypeAssignment,
        };

        // Ensure nested objects are properly merged
        if (loaded?.fields) {
            this.settings.fields = Object.assign(
                {},
                DEFAULT_SETTINGS.fields,
                loaded.fields
            );
        }
        if (loaded?.pathMappings) {
            this.settings.pathMappings = loaded.pathMappings;
        }
        if (loaded?.filenameMappings) {
            this.settings.filenameMappings = loaded.filenameMappings;
        }
        if (loaded?.catalogCtimeField) {
            this.settings.catalogCtimeField = Object.assign(
                {},
                DEFAULT_SETTINGS.catalogCtimeField,
                loaded.catalogCtimeField
            );
        }
        if (loaded?.catalogMtimeField) {
            this.settings.catalogMtimeField = Object.assign(
                {},
                DEFAULT_SETTINGS.catalogMtimeField,
                loaded.catalogMtimeField
            );
        }
    }

    async saveSettings(): Promise<void> {
        await this.saveData(this.settings);

        // Update services with new settings
        this.noteTypeService = new NoteTypeService(this.app, this.settings);
        this.frontmatterService = new FrontmatterService(
            this.app,
            this.settings,
            this.noteTypeService
        );
    }
}
