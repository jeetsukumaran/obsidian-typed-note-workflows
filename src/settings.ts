import { DEFAULT_SETTINGS, TypedNoteWorkflowsSettings } from "./types";

function record(value: unknown): Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown> : {};
}

const text = (value: unknown, fallback: string): string => typeof value === "string" ? value : fallback;
const boolean = (value: unknown, fallback: boolean): boolean => typeof value === "boolean" ? value : fallback;
const choice = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.find(item => item === value) ?? fallback;

function mappings(value: unknown, fallback: [string, string][]): [string, string][] {
    const entries: unknown[] = Array.isArray(value) ? value : fallback;
    return entries.flatMap((entry): [string, string][] => {
        const pair: unknown[] = Array.isArray(entry) ? entry : [];
        return pair.length === 2 && typeof pair[0] === "string" && typeof pair[1] === "string"
            ? [[pair[0], pair[1]]] : [];
    });
}

/** Validate persisted JSON and return independent settings containing only current keys. */
export function loadSettings(value: unknown): TypedNoteWorkflowsSettings {
    const loaded = record(value);
    const defaults = DEFAULT_SETTINGS;
    const names = record(loaded.propertyNames);
    const designation = record(loaded.noteTypeDesignation);
    const defaultDesignation = defaults.noteTypeDesignation;
    const fields: unknown[] = Array.isArray(loaded.defaultFieldDefinitions)
        ? loaded.defaultFieldDefinitions : defaults.defaultFieldDefinitions;
    const templates: unknown[] = Array.isArray(loaded.creationTemplateMappings)
        ? loaded.creationTemplateMappings : defaults.creationTemplateMappings;
    const dateProperties: unknown[] = Array.isArray(loaded.titlePrefixDateProperties)
        ? loaded.titlePrefixDateProperties : defaults.titlePrefixDateProperties;
    const timestamp = (value: unknown, fallback: TypedNoteWorkflowsSettings["baseCtimeProperty"]): TypedNoteWorkflowsSettings["baseCtimeProperty"] => {
        const config = record(value);
        return { enabled: boolean(config.enabled, fallback.enabled), displayName: text(config.displayName, fallback.displayName) };
    };

    return {
        schemaSource: choice(loaded.schemaSource, ["auto", "fileclass", "metadata-menu", "standalone"], defaults.schemaSource),
        noteTypesPath: loaded.noteTypesPath === null ? null : typeof loaded.noteTypesPath === "string" ? loaded.noteTypesPath : defaults.noteTypesPath,
        noteTypesPathFallback: text(loaded.noteTypesPathFallback, defaults.noteTypesPathFallback),
        defaultFieldDefinitions: fields.flatMap(value => {
            const field = record(value);
            return typeof field.name === "string" && typeof field.type === "string" ? [{ name: field.name, type: field.type }] : [];
        }),
        propertyNames: {
            noteType: text(names.noteType, defaults.propertyNames.noteType),
            title: text(names.title, defaults.propertyNames.title),
        },
        wrapAround: boolean(loaded.wrapAround, defaults.wrapAround),
        maxTitleLength: typeof loaded.maxTitleLength === "number" && Number.isInteger(loaded.maxTitleLength) && loaded.maxTitleLength > 0
            ? loaded.maxTitleLength : defaults.maxTitleLength,
        pathMappings: mappings(loaded.pathMappings, defaults.pathMappings),
        filenameMappings: mappings(loaded.filenameMappings, defaults.filenameMappings),
        creationTemplateMappings: templates.flatMap((value): TypedNoteWorkflowsSettings["creationTemplateMappings"] => {
            const pair: unknown[] = Array.isArray(value) ? value : [];
            const template = record(pair[1]);
            return pair.length === 2 && typeof pair[0] === "string" && typeof template.value === "string" &&
                (template.source === "inline" || template.source === "file")
                ? [[pair[0], { source: template.source, value: template.value }]] : [];
        }),
        titlePrefixDateProperties: dateProperties.filter((value): value is string => typeof value === "string"),
        dateFormat: text(loaded.dateFormat, defaults.dateFormat),
        defaultPropertySort: choice(loaded.defaultPropertySort, ["schema", "alphabetical"], defaults.defaultPropertySort),
        noteTypePropertyFirst: boolean(loaded.noteTypePropertyFirst, defaults.noteTypePropertyFirst),
        typedNoteSortDirection: choice(loaded.typedNoteSortDirection, ["asc", "desc"], defaults.typedNoteSortDirection),
        baseDir: text(loaded.baseDir, defaults.baseDir),
        baseFilename: text(loaded.baseFilename, defaults.baseFilename),
        baseRemapDisplayNames: boolean(loaded.baseRemapDisplayNames, defaults.baseRemapDisplayNames),
        baseCtimeProperty: timestamp(loaded.baseCtimeProperty, defaults.baseCtimeProperty),
        baseMtimeProperty: timestamp(loaded.baseMtimeProperty, defaults.baseMtimeProperty),
        noteTypeDesignation: {
            targetNoteType: text(designation.targetNoteType, defaultDesignation.targetNoteType),
            updateFileLocation: boolean(designation.updateFileLocation, defaultDesignation.updateFileLocation),
            autoRename: boolean(designation.autoRename, defaultDesignation.autoRename),
            autoReshelve: boolean(designation.autoReshelve, defaultDesignation.autoReshelve),
            addMissingProperties: boolean(designation.addMissingProperties, defaultDesignation.addMissingProperties),
            removeProperties: choice(designation.removeProperties, ["empty", "all", "never"], defaultDesignation.removeProperties),
            sortMode: choice(designation.sortMode, ["schema", "alphabetical", "none"], defaultDesignation.sortMode),
            newPropertiesPosition: choice(designation.newPropertiesPosition, ["prepend", "append"], defaultDesignation.newPropertiesPosition),
        },
    };
}
