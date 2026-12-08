import { App, TFile, normalizePath } from "obsidian";
import { NoteTypeDesignationOptions, TypedNoteWorkflowsSettings } from "../types";
import { InputModal } from "../modals/InputModal";
import { NotePropertiesService, PreparedPropertiesEdit } from "./NotePropertiesService";
import { NoteTypeService } from "./NoteTypeService";
import { computeExistingFilePath, ensureFolderExists, FilePathInfo } from "../utils/pathUtils";

interface LocationOptions {
    autoRename: boolean;
    autoReshelve: boolean;
}

export interface TypedNoteUpdateResult extends PreparedPropertiesEdit {
    moved: boolean;
}

export interface PlannedTypedNoteUpdate extends PreparedPropertiesEdit { path: FilePathInfo }

type PrepareProperties = (
    destination: string, original: Record<string, unknown>, suppliedTitle?: string
) => Promise<PreparedPropertiesEdit>;

/** Updates existing typed notes; every command shares title prompting and relocation. */
export class TypedNoteUpdateService {
    constructor(
        private app: App, private settings: TypedNoteWorkflowsSettings,
        private noteTypes: NoteTypeService, private noteProperties: NotePropertiesService
    ) {}

    /** Apply folder rules and, by default, filename rules while preserving properties. */
    reshelve(file: TFile, autoRename: boolean = true): Promise<TypedNoteUpdateResult | null> {
        return this.updateLocation(file, { autoRename, autoReshelve: true });
    }

    /** Apply filename rules while keeping the current folder and extension. */
    rename(file: TFile): Promise<TypedNoteUpdateResult | null> {
        return this.updateLocation(file, { autoRename: true, autoReshelve: false });
    }

    private updateLocation(file: TFile, location: LocationOptions): Promise<TypedNoteUpdateResult | null> {
        return this.update(file, location, async (_destination, original, suppliedTitle) => {
            this.noteTypes.requireNoteType(file, original);
            return {
                sourcePath: file.path,
                original,
                properties: suppliedTitle === undefined ? original : { ...original, [this.settings.propertyNames.title]: suppliedTitle },
                added: suppliedTitle !== undefined && !Object.prototype.hasOwnProperty.call(original, this.settings.propertyNames.title) ? 1 : 0,
                removed: 0,
                schemaSignature: this.noteTypes.schemaSignature(file),
            };
        });
    }

    /** Reconcile the destination schema and relocate using the same operation as reshelving. */
    designateNoteType(file: TFile, options: NoteTypeDesignationOptions): Promise<TypedNoteUpdateResult | null> {
        return this.update(file, {
            autoRename: options.updateFileLocation && options.autoRename,
            autoReshelve: options.updateFileLocation && options.autoReshelve,
        }, (destination, original, suppliedTitle) =>
            this.noteProperties.prepareNoteTypeDesignation(file, options, destination, original, suppliedTitle));
    }

    /** The interactive editor supplies values; relocation and property policy stay here. */
    planDesignation(file: TFile, options: NoteTypeDesignationOptions, original: Record<string, unknown>,
        edits: (destination: string) => Record<string, unknown>, deletedProperties: ReadonlySet<string> = new Set()): Promise<PlannedTypedNoteUpdate> {
        return this.plan(file, original, {
            autoRename: options.updateFileLocation && options.autoRename,
            autoReshelve: options.updateFileLocation && options.autoReshelve,
        }, destination => this.noteProperties.prepareNoteTypeDesignation(file, options, destination, original, undefined, edits(destination), deletedProperties));
    }

    /** Return null on title cancellation, before modifying the note or creating folders. */
    private async update(file: TFile, location: LocationOptions, prepare: PrepareProperties): Promise<TypedNoteUpdateResult | null> {
        const sourcePath = file.path;
        const original = await this.noteProperties.readProperties(file);
        // Validate designation schemas before asking for input.
        let prepared = await prepare(sourcePath, original);
        let suppliedTitle: string | undefined;
        const currentTitle = original[this.settings.propertyNames.title];
        if (location.autoRename && (currentTitle == null || (typeof currentTitle === "string" && !currentTitle.trim()))) {
            const title = await new InputModal(this.app, `Title for ${file.name}`, "Enter a title", file.basename).openAndGetValue();
            if (title === null) return null;
            suppliedTitle = title;
            prepared = await prepare(sourcePath, original, suppliedTitle);
        }

        const plan = await this.plan(file, original, location, destination => prepare(destination, original, suppliedTitle), prepared);
        return this.apply(file, plan);
    }

    private async plan(file: TFile, original: Record<string, unknown>, location: LocationOptions,
        prepare: (destination: string) => Promise<PreparedPropertiesEdit>, initial?: PreparedPropertiesEdit): Promise<PlannedTypedNoteUpdate> {
        let destination = file.path;
        let prepared = initial ?? await prepare(destination);
        for (let attempt = 0; attempt < 5; attempt++) {
            // Naming may use existing values even if the property policy removes them.
            const context = { ...original, ...prepared.properties };
            const noteTypeProperty = this.noteTypes.getNoteTypePropertyName();
            const path = await computeExistingFilePath(file, this.settings, noteTypeProperty,
                { ...context, [noteTypeProperty]: this.noteTypes.getPrimaryNoteType(file, context) },
                location.autoRename, location.autoReshelve);
            if (/[\\/]/.test(path.basename) || path.folder.split(/[\\/]/).includes("..")) {
                throw new Error("Path rules must produce a vault folder and a filename without folder separators");
            }
            path.fullPath = normalizePath(path.fullPath);
            if (path.fullPath === destination) return { ...prepared, path };
            destination = path.fullPath;
            prepared = await prepare(destination);
        }
        throw new Error("The destination rules and contextual schemas do not produce a stable location.");
    }

    /** Both interactive and bulk edits use this guarded move/write/rollback operation. */
    async apply(file: TFile, plan: PlannedTypedNoteUpdate): Promise<TypedNoteUpdateResult> {
        const { sourcePath, original, path, ...prepared } = plan;
        const destination = path.fullPath;
        await this.noteProperties.assertPreparedEditCurrent(file, plan);
        const moved = destination !== sourcePath;
        if (moved) {
            if (this.app.vault.getAbstractFileByPath(destination)) throw new Error(`Destination already exists: ${destination}`);
            await ensureFolderExists(this.app, destination.slice(0, Math.max(0, destination.lastIndexOf("/"))));
            await this.noteProperties.assertPreparedEditCurrent(file, plan);
        }
        if (moved) await this.app.fileManager.renameFile(file, destination);
        try {
            // A failed move cannot change properties. A failed property write rolls
            // the move back. Pure reshelving does not rewrite unchanged properties.
            if (JSON.stringify(prepared.properties) !== JSON.stringify(original)) {
                await this.noteProperties.applyPreparedEdit(file, { ...prepared, original, sourcePath: destination });
            }
        } catch (error) {
            if (moved) {
                try {
                    if (file.path !== destination || this.app.vault.getAbstractFileByPath(sourcePath)) {
                        throw new Error("Original path is no longer available");
                    }
                    await this.app.fileManager.renameFile(file, sourcePath);
                } catch {
                    throw new Error(`Property update failed; the file remains at ${file.path}. ${String(error)}`);
                }
            }
            throw error;
        }
        return { ...prepared, original, sourcePath, moved };
    }
}
