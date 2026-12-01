import { App, TFile } from "obsidian";
import { TypedNoteWorkflowsSettings } from "../types";
import { NoteTypeService } from "../services/NoteTypeService";
import { TypedNoteCreationService } from "../services/TypedNoteCreationService";
import { StringSuggesterModal } from "../modals/SuggesterModal";
import { TypedNotePropertiesModal } from "../modals/TypedNotePropertiesModal";
import { getSelection } from "../utils/helpers";

export interface CreateTypedNoteOptions {
    noteType?: string;
    title?: string;
    directory?: string;
    /** The native command opens the property editor. Supplied inputs can also be saved directly. */
    interactive?: boolean;
    /** Return the confirmed vault-relative .md destination, or null to cancel before writing. */
    confirmDestination?: (proposedPath: string) => Promise<string | null>;
}

/** Shared creation operation for the native command, folder menus, and callers with supplied inputs. */
export async function createNewTypedNote(app: App, settings: TypedNoteWorkflowsSettings, noteTypes: NoteTypeService,
    options: CreateTypedNoteOptions = {}): Promise<TFile | null> {
    const interactive = options.interactive ?? true;
    const body = interactive && options.directory === undefined ? getSelection(app) : "";
    let noteType = options.noteType;
    if (!noteType) {
        if (!interactive) throw new Error("Choose a note type before creating the typed note.");
        const names = noteTypes.getAvailableNoteTypeNames();
        if (!names) return null;
        noteType = await new StringSuggesterModal(app, names, "Create typed note — choose note type").openAndGetValue() ?? undefined;
        if (!noteType) return null;
    }
    const schema = await noteTypes.getNoteTypePropertyInfo(noteType);
    if (!schema) throw new Error(`Schema unavailable: ${noteType}`);
    const draft = new TypedNoteCreationService(app, settings, noteTypes, noteType, schema, body, options.confirmDestination);
    draft.folderOverride = options.directory;
    await draft.initialize();
    if (options.title !== undefined) {
        draft.properties.find(property => property.definition.name === settings.propertyNames.title)!.text = options.title;
    }
    return interactive ? new TypedNotePropertiesModal(app, draft).openAndSave() : draft.save();
}
