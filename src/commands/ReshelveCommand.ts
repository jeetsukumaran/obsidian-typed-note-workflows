import { App, Notice, TFile } from "obsidian";
import { TypedNoteWorkflowsSettings } from "../types";
import { NoteTypeService } from "../services/NoteTypeService";
import { FrontmatterService } from "../services/FrontmatterService";
import { TypedNoteUpdateService } from "../services/TypedNoteUpdateService";
import { getFileWithMeta } from "../utils/helpers";
import { ReshelveModal } from "../modals/ReshelveModal";

/**
 * Move/rename the selected or active file based on its note type and title metadata.
 * TypedNoteUpdateService also implements relocation for curation and reassignment.
 */
export async function reshelveTypedNote(
    app: App,
    settings: TypedNoteWorkflowsSettings,
    noteTypeService: NoteTypeService,
    frontmatterService: FrontmatterService,
    targetFile?: TFile
): Promise<void> {
    const result = getFileWithMeta(app, targetFile ?? app.workspace.getActiveFile());
    if (!result) return;

    try {
        const autoRename = await new ReshelveModal(app).openAndGetValue();
        if (autoRename === null) return;
        const updated = await new TypedNoteUpdateService(app, settings, noteTypeService, frontmatterService).reshelve(result.file, autoRename);
        if (!updated) return;
        new Notice(updated.moved ? "Moved to new location" : "Already in correct location");
    } catch (error) {
        console.error("[reshelve-typed-note]", error);
        new Notice(`Could not reshelve: ${error instanceof Error ? error.message : String(error)}`);
    }
}
