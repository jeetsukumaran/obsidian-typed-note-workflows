import { App, Notice, TFile } from "obsidian";
import {
    TypedNoteWorkflowsSettings,
    CleanupOptions,
    DEFAULT_CLEANUP_OPTIONS,
} from "../types";
import { NoteTypeService } from "../services/NoteTypeService";
import { NotePropertiesService } from "../services/NotePropertiesService";
import { StringSuggesterModal, ConfirmModal } from "../modals";
import { getFileWithProperties, formatValueForDisplay } from "../utils/helpers";

/**
 * Sort properties (using default from settings)
 */
export async function sortProperties(
    app: App,
    settings: TypedNoteWorkflowsSettings,
    notePropertiesService: NotePropertiesService,
    targetFile?: TFile
): Promise<void> {
    const result = getFileWithProperties(app, targetFile ?? app.workspace.getActiveFile());
    if (!result) return;

    await notePropertiesService.sortProperties(result.file, "default");
}

/**
 * Sort properties according to schema order
 */
export async function sortPropertiesSchema(
    app: App,
    settings: TypedNoteWorkflowsSettings,
    notePropertiesService: NotePropertiesService,
    targetFile?: TFile
): Promise<void> {
    const result = getFileWithProperties(app, targetFile ?? app.workspace.getActiveFile());
    if (!result) return;

    await notePropertiesService.sortProperties(result.file, "schema");
}

/**
 * Sort properties alphabetically
 */
export async function sortPropertiesAlphabetical(
    app: App,
    settings: TypedNoteWorkflowsSettings,
    notePropertiesService: NotePropertiesService,
    targetFile?: TFile
): Promise<void> {
    const result = getFileWithProperties(app, targetFile ?? app.workspace.getActiveFile());
    if (!result) return;

    await notePropertiesService.sortProperties(result.file, "alphabetical");
}

/**
 * Clean properties with interactive profile selection
 */
export async function cleanPropertiesInteractive(
    app: App,
    settings: TypedNoteWorkflowsSettings,
    noteTypeService: NoteTypeService,
    notePropertiesService: NotePropertiesService,
    targetFile?: TFile
): Promise<void> {
    const result = getFileWithProperties(app, targetFile ?? app.workspace.getActiveFile());
    if (!result) return;

    const { file } = result;

    // Build menu options
    const menuOptions = [
        "Sort alphabetical",
        "Sort following schema",
        "Ensure schema (default sort)",
        "Ensure schema (select sort...)",
        "Enforce schema (default sort)",
        "Enforce schema (select sort...)",
        "Custom...",
    ];

    const menuSuggester = new StringSuggesterModal(
        app,
        menuOptions,
        "Select cleanup action"
    );
    const selectedOption = await menuSuggester.openAndGetValue();
    if (!selectedOption) return;

    let options: CleanupOptions;

    switch (selectedOption) {
        case "Sort alphabetical":
            options = {
                preserveDefinedProperties: true,
                removeUndefinedProperties: false,
                addMissingProperties: false,
                removeEmptyUndefinedProperties: false,
                sortMode: "alphabetical",
            };
            break;

        case "Sort following schema":
            options = {
                preserveDefinedProperties: true,
                removeUndefinedProperties: false,
                addMissingProperties: false,
                removeEmptyUndefinedProperties: false,
                sortMode: "schema",
            };
            break;

        case "Ensure schema (default sort)":
            options = {
                preserveDefinedProperties: true,
                removeUndefinedProperties: false,
                addMissingProperties: true,
                sortMode: settings.defaultPropertySort,
            };
            break;

        case "Ensure schema (select sort...)": {
            const sortMode = await getSortModeChoice(app);
            if (sortMode === null) return;
            options = {
                preserveDefinedProperties: true,
                removeUndefinedProperties: false,
                addMissingProperties: true,
                sortMode,
            };
            break;
        }

        case "Enforce schema (default sort)":
            options = {
                preserveDefinedProperties: true,
                removeUndefinedProperties: true,
                addMissingProperties: true,
                sortMode: settings.defaultPropertySort,
            };
            break;

        case "Enforce schema (select sort...)": {
            const sortMode = await getSortModeChoice(app);
            if (sortMode === null) return;
            options = {
                preserveDefinedProperties: true,
                removeUndefinedProperties: true,
                addMissingProperties: true,
                sortMode,
            };
            break;
        }

        case "Custom...":
            options = await getCustomCleanupOptions(app, settings);
            break;

        default:
            return;
    }

    // Analyze and confirm if deleting non-empty properties
    const plan = await notePropertiesService.prepareCleanup(file, options);
    const { analysis } = plan;
    const nonEmptyDeletions = analysis.toRemove.filter((item) => !item.isEmpty);

    if (nonEmptyDeletions.length > 0) {
        const propertyList = nonEmptyDeletions
            .map((item) => `• ${item.key}: ${formatValueForDisplay(item.value)}`)
            .join("\n");

        const confirmModal = new ConfirmModal(
            app,
            `Delete ${nonEmptyDeletions.length} properties with values?`,
            `The following properties will be permanently deleted:\n\n${propertyList}`,
            "Delete",
            "Cancel"
        );
        const confirm = await confirmModal.openAndGetValue();
        if (!confirm) return;
    }

    await notePropertiesService.applyPreparedEdit(file, plan.prepared);
    if (!plan.resolution.schemaComplete) new Notice(`Unknown properties preserved: ${plan.resolution.issues.join("; ")}`);
    showCleanupStats(plan.stats, options.sortMode);
}

/**
 * Clean properties with standard (inclusive) options
 */
export async function cleanPropertiesStandard(
    app: App,
    settings: TypedNoteWorkflowsSettings,
    noteTypeService: NoteTypeService,
    notePropertiesService: NotePropertiesService,
    targetFile?: TFile
): Promise<void> {
    const result = getFileWithProperties(app, targetFile ?? app.workspace.getActiveFile());
    if (!result) return;

    const { file } = result;

    const options: CleanupOptions = {
        ...DEFAULT_CLEANUP_OPTIONS,
        sortMode: settings.defaultPropertySort,
    };

    const stats = await notePropertiesService.cleanProperties(file, options);
    showCleanupStats(stats, options.sortMode);
}

/**
 * Clean properties with strict (exclusive) options
 */
export async function cleanPropertiesStrict(
    app: App,
    settings: TypedNoteWorkflowsSettings,
    noteTypeService: NoteTypeService,
    notePropertiesService: NotePropertiesService,
    targetFile?: TFile
): Promise<void> {
    const result = getFileWithProperties(app, targetFile ?? app.workspace.getActiveFile());
    if (!result) return;

    const { file } = result;

    const options: CleanupOptions = {
        preserveDefinedProperties: true,
        removeUndefinedProperties: true,
        addMissingProperties: true,
        sortMode: settings.defaultPropertySort,
    };

    const stats = await notePropertiesService.cleanProperties(file, options);
    showCleanupStats(stats, options.sortMode);
}

/**
 * Get sort mode choice through interactive prompt
 */
async function getSortModeChoice(
    app: App
): Promise<"schema" | "alphabetical" | "none" | null> {
    const sortOptions = ["Schema order", "Alphabetical", "No sorting"];
    const sortSuggester = new StringSuggesterModal(
        app,
        sortOptions,
        "Select property sort order"
    );
    const sortChoice = await sortSuggester.openAndGetValue();
    if (!sortChoice) return null;

    switch (sortChoice) {
        case "Schema order":
            return "schema";
        case "Alphabetical":
            return "alphabetical";
        case "No sorting":
            return "none";
        default:
            return "schema";
    }
}

/**
 * Get custom cleanup options through interactive prompts
 */
async function getCustomCleanupOptions(
    app: App,
    settings: TypedNoteWorkflowsSettings
): Promise<CleanupOptions> {
    const options: CleanupOptions = {
        preserveDefinedProperties: true,
        removeUndefinedProperties: false,
        addMissingProperties: true,
        sortMode: settings.defaultPropertySort,
    };

    const q1 = new ConfirmModal(
        app,
        "Preserve defined properties?",
        "Keep properties defined in note type schema even if empty?"
    );
    options.preserveDefinedProperties = await q1.openAndGetValue();

    const q2 = new ConfirmModal(
        app,
        "Remove undefined properties?",
        "Delete properties NOT in note type schema (even if they have values)?"
    );
    options.removeUndefinedProperties = await q2.openAndGetValue();

    const q3 = new ConfirmModal(
        app,
        "Add missing properties?",
        "Add properties from note type schema that are missing?"
    );
    options.addMissingProperties = await q3.openAndGetValue();

    const sortMode = await getSortModeChoice(app);
    if (sortMode !== null) {
        options.sortMode = sortMode;
    }

    return options;
}

/**
 * Display cleanup statistics
 */
function showCleanupStats(
    stats: { removed: string[]; added: string[]; preserved: string[] },
    sortMode: "schema" | "alphabetical" | "none"
): void {
    const parts: string[] = [];
    if (stats.removed.length) parts.push(`removed ${stats.removed.length}`);
    if (stats.added.length) parts.push(`added ${stats.added.length}`);
    if (stats.preserved.length) parts.push(`preserved ${stats.preserved.length} empty`);
    if (sortMode !== "none") parts.push(`sorted (${sortMode})`);

    new Notice(parts.length ? parts.join(", ") : "No changes");
}
