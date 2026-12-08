import { App, Notice, TFile, TFolder } from "obsidian";
import { TypedNoteWorkflowsSettings, CleanupOptions } from "../types";
import { MissingNoteTypeError, NoteTypeService } from "../services/NoteTypeService";
import { NotePropertiesService } from "../services/NotePropertiesService";
import { TypedNoteUpdateService } from "../services/TypedNoteUpdateService";
import { VaultCurationModal, VaultCurationOptions } from "../modals/VaultCurationModal";

// ─── Public entry point ───────────────────────────────────────────────────────

/**
 * Show the vault curation dialog and run the selected operations.
 */
export async function curateVault(
    app: App,
    settings: TypedNoteWorkflowsSettings,
    noteTypeService: NoteTypeService,
    notePropertiesService: NotePropertiesService,
    defaults?: Partial<VaultCurationOptions>
): Promise<void> {
    const modal = new VaultCurationModal(app, settings, defaults);
    const opts = await modal.openAndGetValue();
    if (!opts) return;

    // Validate regexes early
    let includeRe: RegExp | null = null;
    let excludeRe: RegExp | null = null;
    try {
        if (opts.includePattern) includeRe = new RegExp(opts.includePattern);
        if (opts.excludePattern) excludeRe = new RegExp(opts.excludePattern);
    } catch {
        new Notice("Invalid regex pattern — aborting");
        return;
    }

    const files = collectFiles(app, opts.directory, opts.recursive, includeRe, excludeRe);
    if (files.length === 0) {
        new Notice("No files matched the given scope and filters");
        return;
    }

    new Notice(`Starting curation on ${files.length} file(s)…`);

    const totals = { added: 0, purged: 0, sorted: 0, reshelved: 0, skipped: 0, errors: 0 };
    const typedNoteUpdates = new TypedNoteUpdateService(app, settings, noteTypeService, notePropertiesService);
    const editProperties = opts.addMissingProperties || opts.removeProperties !== "never" || opts.purgeEmptyProperties || opts.runSort;
    const cleanupOptions: CleanupOptions = {
        preserveDefinedProperties: !opts.purgeEmptyProperties,
        removeUndefinedProperties: opts.removeProperties === "all",
        removeEmptyUndefinedProperties: opts.purgeEmptyProperties || opts.removeProperties !== "never",
        addMissingProperties: opts.addMissingProperties,
        sortMode: opts.runSort ? opts.sortMode : "none",
    };

    for (const file of files) {
        try {
            if (editProperties) {
                const stats = await notePropertiesService.cleanProperties(file, cleanupOptions);
                totals.added += stats.added.length;
                totals.purged += stats.removed.length;
                if (opts.runSort) totals.sorted++;
            }
            if (opts.runReshelve) {
                const result = await typedNoteUpdates.reshelve(file, opts.autoRename);
                if (result?.moved) totals.reshelved++;
            }
        } catch (err) {
            if (err instanceof MissingNoteTypeError) {
                totals.skipped++;
                console.warn(`[curate-vault] ${err.message}`);
                continue;
            }
            console.error(`[curate-vault] Error on ${file.path}:`, err);
            totals.errors++;
        }
    }

    new Notice(buildSummaryMessage(totals, files.length));
}

// ─── File collection ──────────────────────────────────────────────────────────

/**
 * Collect markdown files under a directory, optionally filtered.
 * Exported so that other bulk commands can reuse the same collection logic.
 */
export function collectFiles(
    app: App,
    directory: string,
    recursive: boolean,
    includeRe: RegExp | null,
    excludeRe: RegExp | null
): TFile[] {
    const root = directory
        ? app.vault.getAbstractFileByPath(directory)
        : app.vault.getRoot();

    if (!root || !(root instanceof TFolder)) {
        return [];
    }

    const results: TFile[] = [];
    collectFromFolder(root, recursive, includeRe, excludeRe, results);
    return results;
}

function collectFromFolder(
    folder: TFolder,
    recursive: boolean,
    includeRe: RegExp | null,
    excludeRe: RegExp | null,
    out: TFile[]
): void {
    for (const child of folder.children) {
        if (child instanceof TFile) {
            // Only process markdown and Quarto markdown files
            if (child.extension !== "md" && child.extension !== "qmd") continue;
            if (includeRe && !includeRe.test(child.path)) continue;
            if (excludeRe && excludeRe.test(child.path)) continue;
            out.push(child);
        } else if (recursive && child instanceof TFolder) {
            collectFromFolder(child, recursive, includeRe, excludeRe, out);
        }
    }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildSummaryMessage(
    totals: { added: number; purged: number; sorted: number; reshelved: number; skipped: number; errors: number },
    total: number
): string {
    const parts: string[] = [`Processed ${total} file(s)`];
    if (totals.added) parts.push(`added ${totals.added} properties`);
    if (totals.purged) parts.push(`purged ${totals.purged} properties`);
    if (totals.sorted) parts.push(`sorted ${totals.sorted}`);
    if (totals.reshelved) parts.push(`reshelved ${totals.reshelved}`);
    if (totals.skipped) parts.push(`skipped ${totals.skipped} (no note type) — see console for files`);
    if (totals.errors) parts.push(`${totals.errors} error(s) — see console`);
    return parts.join(" · ");
}
