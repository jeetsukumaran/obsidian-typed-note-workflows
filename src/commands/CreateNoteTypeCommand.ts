import { App, Notice } from "obsidian";
import { TypedNoteWorkflowsSettings } from "../types";
import { NoteTypeService } from "../services/NoteTypeService";
import { NotePropertiesService } from "../services/NotePropertiesService";
import { NoteTypeCreationService } from "../services/NoteTypeCreationService";
import { CreateNoteTypeModal } from "../modals/CreateNoteTypeModal";
import { openFile } from "../utils/helpers";

export async function createNoteType(app: App, settings: TypedNoteWorkflowsSettings,
    noteTypes: NoteTypeService, noteProperties: NotePropertiesService): Promise<void> {
    const service = new NoteTypeCreationService(app, settings, noteTypes, noteProperties);
    const names = noteTypes.getAvailableNoteTypeNames(false) ?? [];
    const file = await new CreateNoteTypeModal(app, service, names, settings.defaultFieldDefinitions.length).openAndCreate();
    if (!file) return;
    new Notice(`Created note type: ${file.path}`);
    try { await openFile(app, file); }
    catch (error) {
        new Notice(`The note type was created, but could not be opened: ${error instanceof Error ? error.message : String(error)}`);
    }
}
