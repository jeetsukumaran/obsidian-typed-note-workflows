import { App, Notice, TFile } from "obsidian";
import { TypedNoteWorkflowsSettings } from "../types";
import { MissingNoteTypeError, NoteTypeService } from "../services/NoteTypeService";
import { NotePropertiesService } from "../services/NotePropertiesService";
import { TypedNoteUpdateService } from "../services/TypedNoteUpdateService";
import { getFileWithProperties } from "../utils/helpers";
import { ReshelveModal } from "../modals/ReshelveModal";

/**
 * Move/rename the selected or active file based on its note type and title properties.
 * TypedNoteUpdateService also implements relocation for curation and redesignation.
 */
export async function reshelveTypedNote(
    app: App,
    settings: TypedNoteWorkflowsSettings,
    noteTypeService: NoteTypeService,
    notePropertiesService: NotePropertiesService,
    targetFile?: TFile
): Promise<void> {
    const result = getFileWithProperties(app, targetFile ?? app.workspace.getActiveFile());
    if (!result) return;

    try {
        const autoRename = await new ReshelveModal(app).openAndGetValue();
        if (autoRename === null) return;
        const updated = await new TypedNoteUpdateService(app, settings, noteTypeService, notePropertiesService).reshelve(result.file, autoRename);
        if (!updated) return;
        new Notice(updated.moved ? "Moved to new location" : "Already in correct location");
    } catch (error) {
        if (error instanceof MissingNoteTypeError) { new Notice(error.message); return; }
        console.error("[reshelve-typed-note]", error);
        new Notice(`Could not reshelve: ${error instanceof Error ? error.message : String(error)}`);
    }
}
