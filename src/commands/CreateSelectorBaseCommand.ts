import { App, Notice } from "obsidian";
import { TypedNoteWorkflowsSettings } from "../types";
import { NoteTypeService } from "../services/NoteTypeService";
import { SelectorBaseService } from "../services/SelectorBaseService";
import { CreateSelectorBaseModal } from "../modals/CreateSelectorBaseModal";
import { openFile } from "../utils/helpers";

export async function createSelectorBase(app: App, settings: TypedNoteWorkflowsSettings, noteTypes: NoteTypeService): Promise<void> {
    try {
        const names = noteTypes.getAvailableNoteTypeNames();
        if (!names?.length) return;
        const active = app.workspace.getActiveFile();
        const activeType = active ? names.find(name => noteTypes.getNoteTypeFile(name) === active) ??
            noteTypes.getPrimaryNoteType(active, app.metadataCache.getFileCache(active)?.frontmatter ?? {}) : undefined;
        const selected = activeType && names.includes(activeType) ? activeType : names[0];
        const service = new SelectorBaseService(app, settings, noteTypes);
        const file = await new CreateSelectorBaseModal(app, service, names, selected, noteTypes.getBasesFolder()).openAndCreate();
        if (!file) return;
        new Notice(`Created selector Base: ${file.path}`);
        await openFile(app, file);
    } catch (error) {
        console.error("Typed Note Workflows: Error creating selector Base", error);
        new Notice(`Error creating selector Base: ${error instanceof Error ? error.message : String(error)}`);
    }
}
