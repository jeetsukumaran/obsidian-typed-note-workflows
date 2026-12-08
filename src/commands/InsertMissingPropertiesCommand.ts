import { App, Notice, TFile } from "obsidian";
import { MissingPropertiesMode } from "../types";
import { NotePropertiesService } from "../services/NotePropertiesService";
import { MissingNoteTypeError } from "../services/NoteTypeService";
import { getFileWithProperties } from "../utils/helpers";

/** Add missing properties to the selected or active note using the requested placement. */
export async function insertMissingProperties(
    app: App,
    notePropertiesService: NotePropertiesService,
    mode: MissingPropertiesMode,
    targetFile?: TFile
): Promise<void> {
    const result = getFileWithProperties(app, targetFile ?? app.workspace.getActiveFile());
    if (!result) return;

    try {
        const added = await notePropertiesService.insertMissingProperties(result.file, mode);
        const sorted = mode === "alphabetical" || mode === "schema";
        if (added === 0 && !sorted) {
            new Notice("No missing properties");
            return;
        }
        new Notice(
            `Added ${added} missing ${added === 1 ? "property" : "properties"}${sorted ? "; sorted properties" : ""}`
        );
    } catch (error) {
        if (error instanceof MissingNoteTypeError) { new Notice(error.message); return; }
        console.error("Typed Note Workflows: Error inserting missing properties", error);
        new Notice(
            `Error inserting missing properties: ${error instanceof Error ? error.message : String(error)}`
        );
    }
}
