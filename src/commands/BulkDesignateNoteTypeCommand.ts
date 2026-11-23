import { App, Notice } from "obsidian";
import { TypedNoteWorkflowsSettings, NoteTypeDesignationOptions } from "../types";
import { NoteTypeService } from "../services/NoteTypeService";
import { NotePropertiesService } from "../services/NotePropertiesService";
import { BulkDesignateNoteTypeModal } from "../modals/BulkDesignateNoteTypeModal";
import {
    BulkDesignatePreviewModal,
    FilePreviewEntry,
} from "../modals/BulkDesignatePreviewModal";
import { TypedNoteUpdateService } from "../services/TypedNoteUpdateService";
import { collectFiles } from "./VaultCurationCommand";

/** Preview a scoped set of notes, then apply the same designation policy as the single-note command. */
export async function bulkDesignateNoteType(
    app: App,
    settings: TypedNoteWorkflowsSettings,
    noteTypeService: NoteTypeService,
    notePropertiesService: NotePropertiesService,
    directory: string = "",
    selectedNoteType?: string
): Promise<void> {
    // ── Step 1: type names ────────────────────────────────────────────────────
    const noteTypeNames = noteTypeService.getAvailableNoteTypeNames();
    if (!noteTypeNames || noteTypeNames.length === 0) return;
    if (selectedNoteType !== undefined && !noteTypeNames.includes(selectedNoteType)) {
        new Notice(`Note type "${selectedNoteType}" is no longer available.`);
        return;
    }

    // ── Step 2: configuration modal ───────────────────────────────────────────
    const configModal = new BulkDesignateNoteTypeModal(app, settings, noteTypeNames, {
        directory, targetNoteType: selectedNoteType ?? noteTypeNames[0],
    });
    const opts = await configModal.openAndGetValue();
    if (!opts) return;

    // Validate regexes before touching any files
    let includeRe: RegExp | null = null;
    let excludeRe: RegExp | null = null;
    try {
        if (opts.includePattern) includeRe = new RegExp(opts.includePattern);
        if (opts.excludePattern) excludeRe = new RegExp(opts.excludePattern);
    } catch {
        new Notice("Invalid regex pattern — aborting");
        return;
    }

    // ── Step 3: collect files ─────────────────────────────────────────────────
    const files = collectFiles(
        app,
        opts.directory,
        opts.recursive,
        includeRe,
        excludeRe
    );
    if (files.length === 0) {
        new Notice("No files matched the given scope and filters");
        return;
    }

    // ── Step 4: build preview entries ─────────────────────────────────────────
    const noteTypeProperty = noteTypeService.getNoteTypePropertyName();
    const entries: FilePreviewEntry[] = files.map((file) => {
        const fm =
            app.metadataCache.getFileCache(file)?.frontmatter ?? {};
        const currentNoteType = fm[noteTypeProperty] as string | undefined;
        return { file, currentNoteType };
    });

    // ── Step 5: preview / selection modal ─────────────────────────────────────
    const previewModal = new BulkDesignatePreviewModal(
        app,
        entries,
        opts.targetNoteType
    );
    const previewResult = await previewModal.openAndGetValue();
    if (!previewResult || previewResult.selectedFiles.length === 0) return;

    // ── Step 6: execute ───────────────────────────────────────────────────────
    new Notice(
        `Designating note type "${opts.targetNoteType}" to ` +
            `${previewResult.selectedFiles.length} file(s)…`
    );

    const totals = { designated: 0, cleaned: 0, sorted: 0, reshelved: 0, skipped: 0, errors: 0 };

    const options: NoteTypeDesignationOptions = {
        targetNoteType: opts.targetNoteType,
        updateFileLocation: opts.runReshelve,
        autoRename: opts.autoRename,
        autoReshelve: true,
        addMissingProperties: opts.runClean,
        removeProperties: opts.runClean ? opts.cleanMode === "strict" ? "all" : "empty" : "never",
        sortMode: opts.runSort ? opts.sortMode : "none",
        newPropertiesPosition: "append",
    };
    const typedNoteUpdates = new TypedNoteUpdateService(app, settings, noteTypeService, notePropertiesService);
    for (const file of previewResult.selectedFiles) {
        try {
            const result = await typedNoteUpdates.designateNoteType(file, options);
            if (!result) { totals.skipped++; continue; }
            totals.designated++;
            if (opts.runClean) totals.cleaned++;
            if (opts.runSort) totals.sorted++;
            if (result.moved) totals.reshelved++;
        } catch (err) {
            console.error(`[bulk-designate-note-type] Error on ${file.path}:`, err);
            totals.errors++;
        }
    }

    new Notice(buildSummary(totals));
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function buildSummary(totals: {
    designated: number;
    cleaned: number;
    sorted: number;
    reshelved: number;
    skipped: number;
    errors: number;
}): string {
    const parts: string[] = [
        `Designated note type to ${totals.designated} file(s)`,
    ];
    if (totals.cleaned) parts.push(`cleaned ${totals.cleaned}`);
    if (totals.sorted && !totals.cleaned) parts.push(`sorted ${totals.sorted}`);
    if (totals.reshelved) parts.push(`reshelved ${totals.reshelved}`);
    if (totals.skipped) parts.push(`skipped ${totals.skipped}`);
    if (totals.errors)
        parts.push(`${totals.errors} error(s) — see console`);
    return parts.join(" · ");
}
