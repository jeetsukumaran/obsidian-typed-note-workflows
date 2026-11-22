import { App, Notice, TFile } from "obsidian";
import { TypedNoteWorkflowsSettings, PropertyDefinition } from "../types";
import { NoteTypeService } from "../services/NoteTypeService";
import { StringSuggesterModal } from "../modals/SuggesterModal";
import { CopyPropertiesFromModal } from "../modals/CopyPropertiesFromModal";

/**
 * "Copy properties from…" command.
 *
 * Entry points:
 *  - Command palette: uses the active file as the target (must be a note type
 *    definition file in the note types folder).
 *  - File-explorer context menu: `targetFile` is passed directly.
 *
 * Flow:
 *  1. Validate the target file is a note type definition.
 *  2. Suggest-modal: pick a source note type (any note type except the target itself).
 *  3. CopyPropertiesFromModal: select / rename / reorder properties; pre-existing
 *     properties in the target default to unchecked.
 *  4. Merge selected properties into the target's properties via
 *     `processFrontMatter` — same mechanism Metadata Menu uses internally.
 *     - New properties are appended to `fields[]` and `fieldsOrder[]`.
 *     - Overwrite properties replace the matching entry in `fields[]` and keep
 *       their existing position in `fieldsOrder[]`.
 */
export async function copyPropertiesFrom(
    app: App,
    _settings: TypedNoteWorkflowsSettings,
    noteTypeService: NoteTypeService,
    targetFile?: TFile
): Promise<void> {
    try {
        // ── Step 1: resolve target ─────────────────────────────────────────
        const target = targetFile ?? app.workspace.getActiveFile();

        if (!target) {
            new Notice("No active file — open a note type definition file first.");
            return;
        }

        if (!noteTypeService.isNoteTypeDefinitionFile(target)) {
            new Notice(
                `"${target.basename}" is not a note type definition file.\n` +
                `Open (or right-click) a file in the note types folder.`
            );
            return;
        }

        const targetName = target.basename;

        // ── Step 2: source note type suggester ──────────────────────────────────
        const allNoteTypeNames = noteTypeService.getAvailableNoteTypeNames();
        if (!allNoteTypeNames || allNoteTypeNames.length === 0) return;

        // Exclude the target itself — copying a note type onto itself is a no-op.
        const sourceChoices = allNoteTypeNames.filter(
            (n) => n.toLowerCase() !== targetName.toLowerCase()
        );

        if (sourceChoices.length === 0) {
            new Notice("No other note type definitions found to copy from.");
            return;
        }

        const suggester = new StringSuggesterModal(
            app,
            sourceChoices,
            `Copy properties from — choose source (target: ${targetName})`
        );
        const sourceName = await suggester.openAndGetValue();
        if (!sourceName) return;

        // ── Step 3: read source and target property definitions ───────────────
        const sourceProperties = noteTypeService.getNoteTypePropertyDefinitions(sourceName);
        if (!sourceProperties || sourceProperties.length === 0) {
            new Notice(`"${sourceName}" has no property definitions to copy.`);
            return;
        }

        const targetProperties = noteTypeService.getNoteTypePropertyDefinitions(targetName) ?? [];
        const targetPropertyNames = new Set(targetProperties.map((f) => f.name));

        // ── Step 4: show copy modal ────────────────────────────────────────
        const modal = new CopyPropertiesFromModal(
            app,
            sourceName,
            sourceProperties,
            targetName,
            targetPropertyNames
        );
        const result = await modal.openAndGetValue();
        if (!result) return;

        // ── Step 5: merge into target properties ──────────────────────────
        //
        // Read the raw properties of the target note type definition file so we
        // can splice in the new property definitions.  We access it through
        // processFrontMatter — no raw file read needed.
        //
        // Merge rules:
        //  - result.overwriteNames  → replace the matching PropertyDefinition in
        //    place; the property keeps its existing slot in fieldsOrder.
        //  - new properties (not in overwriteNames) → append to fields[] and
        //    add their new IDs to the end of fieldsOrder[].
        await app.fileManager.processFrontMatter(
            target,
            (fm: Record<string, unknown>) => {
                // Normalise existing arrays (may be undefined in a blank fileClass)
                const existingProperties: PropertyDefinition[] =
                    Array.isArray(fm["fields"])
                        ? (fm["fields"] as PropertyDefinition[])
                        : [];

                const existingOrder: string[] =
                    Array.isArray(fm["fieldsOrder"])
                        ? (fm["fieldsOrder"] as string[])
                        : existingProperties
                            .map((f) => f.id)
                            .filter((id): id is string => !!id);

                // Build a mutable copy of the existing properties list
                const mergedProperties: PropertyDefinition[] = [...existingProperties];
                const mergedOrder: string[] = [...existingOrder];

                for (const incoming of result.properties) {
                    if (result.overwriteNames.has(incoming.name)) {
                        // Replace existing entry by name
                        const idx = mergedProperties.findIndex(
                            (f) => f.name === incoming.name
                        );
                        if (idx !== -1) {
                            // Preserve the existing ID so fieldsOrder stays valid
                            const existingId = mergedProperties[idx].id;
                            mergedProperties[idx] = {
                                ...incoming,
                                id: existingId ?? incoming.id,
                            };
                            // If this ID is not in mergedOrder, add it now
                            if (existingId && !mergedOrder.includes(existingId)) {
                                mergedOrder.push(existingId);
                            }
                        } else {
                            // Edge case: property in target names but not in properties array
                            mergedProperties.push(incoming);
                            mergedOrder.push(incoming.id ?? "");
                        }
                    } else {
                        // New property — append
                        mergedProperties.push(incoming);
                        if (incoming.id) mergedOrder.push(incoming.id);
                    }
                }

                fm["fields"] = mergedProperties;
                fm["fieldsOrder"] = mergedOrder.filter(Boolean);
            }
        );

        const overwriteCount = result.overwriteNames.size;
        const newCount = result.properties.length - overwriteCount;

        const parts: string[] = [];
        if (newCount > 0) parts.push(`${newCount} new`);
        if (overwriteCount > 0) parts.push(`${overwriteCount} overwritten`);

        new Notice(
            `Copied properties from "${sourceName}" → "${targetName}" ` +
            `(${parts.join(", ")})`
        );
    } catch (error) {
        console.error("Typed Note Workflows: Error copying properties", error);
        new Notice(
            `Error copying properties: ${error instanceof Error ? error.message : String(error)}`
        );
    }
}
