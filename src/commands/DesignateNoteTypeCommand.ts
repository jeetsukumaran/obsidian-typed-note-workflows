import { App, Notice, TFile } from "obsidian";
import { NoteTypeDesignationOptions, TypedNoteWorkflowsSettings } from "../types";
import { NoteTypeService } from "../services/NoteTypeService";
import { NotePropertiesService } from "../services/NotePropertiesService";
import { DesignateNoteTypeModal } from "../modals/DesignateNoteTypeModal";
import { getFileWithProperties } from "../utils/helpers";
import { TypedNoteDesignationDraft } from "../services/TypedNoteDesignationDraft";
import { TypedNotePropertiesModal } from "../modals/TypedNotePropertiesModal";

/** Designate the selected or active note, with remembered properties and location options. */
export async function designateNoteType(
    app: App,
    settings: TypedNoteWorkflowsSettings,
    noteTypeService: NoteTypeService,
    notePropertiesService: NotePropertiesService,
    saveOptions: (options: NoteTypeDesignationOptions) => Promise<void>,
    targetFile?: TFile,
    selectedNoteType?: string
): Promise<void> {
    const active = getFileWithProperties(app, targetFile ?? app.workspace.getActiveFile());
    if (!active) return;

    try {
        const noteTypeNames = noteTypeService.getAvailableNoteTypeNames();
        if (!noteTypeNames?.length) return;
        if (selectedNoteType !== undefined && !noteTypeNames.includes(selectedNoteType)) {
            new Notice(`Note type "${selectedNoteType}" is no longer available.`);
            return;
        }
        const currentNoteType = noteTypeService.getPrimaryNoteType(active.file, active.properties);
        const rememberedNoteType = settings.noteTypeDesignation.targetNoteType;
        const targetNoteType = selectedNoteType ?? (noteTypeNames.includes(rememberedNoteType) ? rememberedNoteType
            : typeof currentNoteType === "string" && noteTypeNames.includes(currentNoteType) ? currentNoteType : noteTypeNames[0]);
        const modal = new DesignateNoteTypeModal(app, noteTypeNames, active.file.path, {
            ...settings.noteTypeDesignation,
            targetNoteType,
        });
        const options = await modal.openAndGetValue();
        if (!options) return;
        await saveOptions(options);

        const { file } = active;
        const draft = new TypedNoteDesignationDraft(app, file, settings, noteTypeService, notePropertiesService, options);
        await draft.initialize();
        const prepared = await new TypedNotePropertiesModal(app, draft, {
            title: "Edit properties for new note type", submitLabel: "Designate note type", locationOverrides: false,
        }).openAndSave();
        if (!prepared) return;
        new Notice(`Designated to "${options.targetNoteType}": added ${prepared.added}, removed ${prepared.removed}. ${file.path}`);
    } catch (error) {
        console.error("Typed Note Workflows: Error designating note type", error);
        const message = error instanceof Error ? error.message : String(error);
        new Notice(`Could not designate note type: ${message}`);
    }
}
