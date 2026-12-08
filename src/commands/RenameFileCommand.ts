import { App, Notice, TFile } from "obsidian";
import { TypedNoteWorkflowsSettings } from "../types";
import { MissingNoteTypeError, NoteTypeService } from "../services/NoteTypeService";
import { NotePropertiesService } from "../services/NotePropertiesService";
import { TypedNoteUpdateService } from "../services/TypedNoteUpdateService";
import { BulkRenameFilesModal } from "../modals/BulkRenameFilesModal";
import { getFileWithProperties } from "../utils/helpers";
import { collectFiles } from "./VaultCurationCommand";

/** Apply filename rules to the selected or active note without reshelving it. */
export async function renameTypedNoteFile(
    app: App, settings: TypedNoteWorkflowsSettings,
    noteTypes: NoteTypeService, properties: NotePropertiesService,
    targetFile?: TFile
): Promise<void> {
    const target = getFileWithProperties(app, targetFile ?? app.workspace.getActiveFile());
    if (!target) return;
    try {
        const result = await new TypedNoteUpdateService(app, settings, noteTypes, properties).rename(target.file);
        if (!result) return;
        new Notice(result.moved ? "Updated name" : "Filename already matches current rules");
    } catch (error) {
        if (error instanceof MissingNoteTypeError) { new Notice(error.message); return; }
        console.error("[rename-typed-note-file]", error);
        new Notice(`Could not update name: ${error instanceof Error ? error.message : String(error)}`);
    }
}

/** Apply filename rules to the same folder scope supported by bulk reshelving. */
export async function bulkRenameTypedNoteFiles(
    app: App, settings: TypedNoteWorkflowsSettings,
    noteTypes: NoteTypeService, properties: NotePropertiesService,
    directory: string = ""
): Promise<void> {
    const options = await new BulkRenameFilesModal(app, directory).openAndGetValue();
    if (!options) return;
    let include: RegExp | null = null;
    let exclude: RegExp | null = null;
    try {
        if (options.includePattern) include = new RegExp(options.includePattern);
        if (options.excludePattern) exclude = new RegExp(options.excludePattern);
    } catch {
        new Notice("Invalid regex pattern — aborting");
        return;
    }
    const files = collectFiles(app, options.directory, options.recursive, include, exclude);
    if (!files.length) {
        new Notice("No files matched the given scope and filters");
        return;
    }
    new Notice(`Updating names for ${files.length} file(s)…`);
    const updates = new TypedNoteUpdateService(app, settings, noteTypes, properties);
    const totals = { renamed: 0, unchanged: 0, skipped: 0, untyped: 0, errors: 0 };
    for (const file of files) {
        try {
            const result = await updates.rename(file);
            if (!result) totals.skipped++;
            else if (result.moved) totals.renamed++;
            else totals.unchanged++;
        } catch (error) {
            if (error instanceof MissingNoteTypeError) {
                totals.untyped++;
                console.warn(`[bulk-rename-typed-note-files] ${error.message}`);
                continue;
            }
            console.error(`[bulk-rename-typed-note-files] Error on ${file.path}:`, error);
            totals.errors++;
        }
    }
    const parts = [`Updated ${totals.renamed} name(s)`];
    if (totals.unchanged) parts.push(`unchanged ${totals.unchanged}`);
    if (totals.skipped) parts.push(`skipped ${totals.skipped}`);
    if (totals.untyped) parts.push(`skipped ${totals.untyped} (no note type) — see console for files`);
    if (totals.errors) parts.push(`${totals.errors} error(s) — see console`);
    new Notice(parts.join(" · "));
}
