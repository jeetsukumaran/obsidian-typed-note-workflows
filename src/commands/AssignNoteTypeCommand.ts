import { App, Notice, TFile } from "obsidian";
import { NoteTypeAssignmentOptions, TypedNoteWorkflowsSettings } from "../types";
import { NoteTypeService } from "../services/NoteTypeService";
import { NotePropertiesService } from "../services/NotePropertiesService";
import { AssignNoteTypeModal } from "../modals/AssignNoteTypeModal";
import { getFileWithProperties } from "../utils/helpers";
import { TypedNoteAssignmentDraft } from "../services/TypedNoteAssignmentDraft";
import { TypedNotePropertiesModal } from "../modals/TypedNotePropertiesModal";

/** Assign the selected or active note, with remembered properties and location options. */
export async function assignNoteType(
    app: App,
    settings: TypedNoteWorkflowsSettings,
    noteTypeService: NoteTypeService,
    notePropertiesService: NotePropertiesService,
    saveOptions: (options: NoteTypeAssignmentOptions) => Promise<void>,
    targetFile?: TFile
): Promise<void> {
    const active = getFileWithProperties(app, targetFile ?? app.workspace.getActiveFile());
    if (!active) return;

    try {
        const noteTypeNames = noteTypeService.getAvailableNoteTypeNames();
        if (!noteTypeNames?.length) return;
        const currentNoteType = noteTypeService.getPrimaryNoteType(active.file, active.properties);
        const rememberedNoteType = settings.noteTypeAssignment.targetNoteType;
        const targetNoteType = noteTypeNames.includes(rememberedNoteType) ? rememberedNoteType
            : typeof currentNoteType === "string" && noteTypeNames.includes(currentNoteType) ? currentNoteType : noteTypeNames[0];
        const modal = new AssignNoteTypeModal(app, noteTypeNames, active.file.path, {
            ...settings.noteTypeAssignment,
            targetNoteType,
        });
        const options = await modal.openAndGetValue();
        if (!options) return;
        await saveOptions(options);

        const { file } = active;
        const draft = new TypedNoteAssignmentDraft(app, file, settings, noteTypeService, notePropertiesService, options);
        await draft.initialize();
        const prepared = await new TypedNotePropertiesModal(app, draft, {
            title: "Edit properties for new note type", submitLabel: "Assign note type", locationOverrides: false,
        }).openAndSave();
        if (!prepared) return;
        new Notice(`Assigned to "${options.targetNoteType}": added ${prepared.added}, removed ${prepared.removed}. ${file.path}`);
    } catch (error) {
        console.error("Typed Note Workflows: Error assigning note type", error);
        const message = error instanceof Error ? error.message : String(error);
        new Notice(`Could not assign note type: ${message}`);
    }
}
