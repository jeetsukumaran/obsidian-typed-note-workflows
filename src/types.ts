import { TFile } from "obsidian";

/**
 * Plugin settings interface
 */
export interface TypedNoteWorkflowsSettings {
    /** Auto prefers FileClass, then Metadata Menu, then standalone schemas. */
    schemaSource: "auto" | "fileclass" | "metadata-menu" | "standalone";
    /** Path to note type definitions (null = read from the selected integration). */
    noteTypesPath: string | null;
    /** Standalone schema folder when no explicit path is set. */
    noteTypesPathFallback: string;
    /** Ordered field templates offered when creating a note type. */
    defaultFieldDefinitions: DefaultFieldDefinition[];
    /** Configured property names */
    propertyNames: PropertyNames;
    /** Wrap around when navigating */
    wrapAround: boolean;
    /** Maximum title length for filenames */
    maxTitleLength: number;
    /** Path mappings: [pattern, template][]
     * Templates use LiquidJS syntax. Regex capture groups are available as $1, $2, …
     * Examples: "content/$1", "{% if section %}{{ section }}/{% endif %}$1" */
    pathMappings: [string, string][];
    /** Filename mappings: [pattern, template][]
     * Templates use LiquidJS syntax. `{{ date }}` expands to the YYYYMMDDTHHmm prefix.
     * Examples: "{{ date }}--{{ title }}", "@{{ title }}" */
    filenameMappings: [string, string][];
    /** Ordered note type patterns mapped to inline Markdown or a vault Markdown path. */
    creationTemplateMappings: [string, NoteCreationTemplate][];
    /** Properties to look up for date prefix (tried in order, falls back to file ctime) */
    titlePrefixDateProperties: string[];
    /** Default date format */
    dateFormat: string;
    /** Default property sort mode for properties */
    defaultPropertySort: "schema" | "alphabetical";
    /** Place the configured note type property first whenever all properties are sorted. */
    noteTypePropertyFirst: boolean;
    /** Sort direction for typed note lists (files matching a note type) */
    typedNoteSortDirection: "asc" | "desc";
    /** Default directory template for new typed note catalogs.
     *  Use {{ note-type }} in LiquidJS syntax as a placeholder for the note type name. */
    catalogDir: string;
    /** Default filename template for new typed note catalogs.
     *  Use {{ note-type }} in LiquidJS syntax as a placeholder for the note type name. */
    catalogFilename: string;
    /** Whether to register sentence-case displayNames for all schema properties by default */
    catalogRemapDisplayNames: boolean;
    /** Configuration for the auto-appended file.ctime column */
    catalogCtimeProperty: CatalogTimestampProperty;
    /** Configuration for the auto-appended file.mtime column */
    catalogMtimeProperty: CatalogTimestampProperty;
    /** Last submitted options for designating a note's type. */
    noteTypeDesignation: NoteTypeDesignationOptions;
}

export interface DefaultFieldDefinition {
    name: string;
    type: string;
}

export interface NoteCreationTemplate {
    source: "inline" | "file";
    /** Literal Markdown for inline templates; a vault-relative .md path for file templates. */
    value: string;
}

/** Options remembered by the note type designation dialog. */
export interface NoteTypeDesignationOptions {
    targetNoteType: string;
    updateFileLocation: boolean;
    autoRename: boolean;
    autoReshelve: boolean;
    addMissingProperties: boolean;
    removeProperties: "empty" | "all" | "never";
    sortMode: "schema" | "alphabetical" | "none";
    newPropertiesPosition: "prepend" | "append";
}

/**
 * Configuration for an auto-appended file timestamp column in a catalog.
 */
export interface CatalogTimestampProperty {
    /** Whether the column is included in generated catalogs */
    enabled: boolean;
    /** Display name shown as the column header */
    displayName: string;
}

/**
 * Property name configuration
 */
export interface PropertyNames {
    noteType: string;
    title: string;
}

/**
 * Cleanup options for property cleaning
 */
export interface CleanupOptions {
    /** Keep properties defined in schema even if empty */
    preserveDefinedProperties: boolean;
    /** Delete properties not in schema (even if they have values) */
    removeUndefinedProperties: boolean;
    /** False for sorting alone; otherwise remove empty unknown properties when the schema is complete. */
    removeEmptyUndefinedProperties?: boolean;
    /** Add missing properties from schema with defaults */
    addMissingProperties: boolean;
    /** Sort properties: "schema" for note type definition order, "alphabetical" for A-Z, "none" to skip sorting */
    sortMode: "schema" | "alphabetical" | "none";
}

/** Placement of missing properties, or sort order for the full set of properties. */
export type MissingPropertiesMode = "alphabetical" | "schema" | "append" | "prepend";

/**
 * Resolved root properties from fileClass definitions.
 */
export interface NoteTypePropertyInfo {
    /** Set of property names defined in the note type */
    definedProperties: Set<string>;
    /** Map of property names to their default values */
    propertyDefaults: Map<string, unknown>;
    /** Ordered list of property names */
    propertyOrder: string[];
    /** Root definitions in effective order, including inherited properties. */
    properties: PropertyDefinition[];
    /** Nested definitions retain their parent ID paths; never root properties. */
    nestedProperties: PropertyDefinition[];
}

/** A complete schema is required before removing any unknown property. */
export interface SchemaResolution {
    noteTypeInfo: NoteTypePropertyInfo | null;
    noteTypeNames: string[];
    schemaComplete: boolean;
    issues: string[];
    protectedProperties: Set<string>;
}

/**
 * Metadata Menu property definition structure
 */
export interface PropertyDefinition {
    id?: string;
    name: string;
    type: string;
    options?: Record<string, unknown> | unknown[];
    /** Parent property IDs, separated by four underscores; absent/empty at root. */
    path?: string;
}

/**
 * Note type definition properties structure
 */
export interface NoteTypeDefinitionProperties {
    fields?: PropertyDefinition[];
    fieldsOrder?: string[];
    [key: string]: unknown;
}

/**
 * Active file with properties
 */
export interface ActiveFileWithProperties {
    file: TFile;
    properties: Record<string, unknown>;
}

/**
 * Cleanup analysis result
 */
export interface CleanupAnalysis {
    toRemove: Array<{
        key: string;
        value: unknown;
        isEmpty: boolean;
    }>;
    toAdd: string[];
}

/**
 * Cleanup statistics
 */
export interface CleanupStats {
    removed: string[];
    added: string[];
    preserved: string[];
}

/**
 * Default settings
 */
export const DEFAULT_SETTINGS: TypedNoteWorkflowsSettings = {
    schemaSource: "auto",
    noteTypesPath: null,
    noteTypesPathFallback: "system/schema/note-types",
    defaultFieldDefinitions: [{ name: "title", type: "Input" }],
    propertyNames: {
        noteType: "",
        title: "title",
    },
    wrapAround: true,
    maxTitleLength: 120,
    pathMappings: [["^(.+)$", "content/$1"]],
    filenameMappings: [["^.*$", "{{ date }}--{{ title }}"]],
    creationTemplateMappings: [],
    titlePrefixDateProperties: [
        "date-indexed",
        "date-created",
        "created-date",
        "created",
        "date",
    ],
    dateFormat: "YYYY-MM-DDTHH:mm",
    defaultPropertySort: "schema",
    noteTypePropertyFirst: true,
    typedNoteSortDirection: "desc",
    catalogDir: "",
    catalogFilename: "{{ note-type }}.base",
    catalogRemapDisplayNames: true,
    catalogCtimeProperty: { enabled: true, displayName: "Date file created" },
    catalogMtimeProperty: { enabled: true, displayName: "Date file modified" },
    noteTypeDesignation: {
        targetNoteType: "",
        updateFileLocation: true,
        autoRename: true,
        autoReshelve: true,
        addMissingProperties: true,
        removeProperties: "empty",
        sortMode: "schema",
        newPropertiesPosition: "append",
    },
};

/**
 * Default cleanup options
 */
export const DEFAULT_CLEANUP_OPTIONS: CleanupOptions = {
    preserveDefinedProperties: true,
    removeUndefinedProperties: false,
    addMissingProperties: true,
    sortMode: "schema",
};
