import { App, TFile, Notice, parseYaml } from "obsidian";
import {
    TypedNoteWorkflowsSettings,
    CleanupOptions,
    CleanupAnalysis,
    CleanupStats,
    MissingPropertiesMode,
    NoteTypeDesignationOptions,
    NoteTypePropertyInfo,
    SchemaResolution,
    DEFAULT_CLEANUP_OPTIONS,
} from "../types";
import { NoteTypeService } from "./NoteTypeService";
import { isEmptyValue, sortEntries, SortMode } from "../utils/helpers";

/** Prepared properties edit, retained while the destination is checked. */
export interface PreparedPropertiesEdit {
    sourcePath: string;
    original: Record<string, unknown>;
    properties: Record<string, unknown>;
    added: number;
    removed: number;
    schemaSignature?: string;
}

/**
 * Service for property manipulation operations
 */
export class NotePropertiesService {
    constructor(
        private app: App,
        private settings: TypedNoteWorkflowsSettings,
        private noteTypeService: NoteTypeService
    ) {}

    /**
     * Add absent schema properties without removing properties or replacing values.
     * Append/prepend preserve existing property order and insert new properties in
     * schema order. The other modes sort the full set of properties, even when
     * no properties are missing. Returns the number of properties added.
     */
    async insertMissingProperties(
        file: TFile,
        mode: MissingPropertiesMode
    ): Promise<number> {
        const original = await this.readProperties(file);
        const schemaSignature = this.noteTypeService.schemaSignature(file);
        const resolution = await this.noteTypeService.resolveNoteSchema(file, original);
        const properties = { ...original };
        const added = this.insertProperties(properties, resolution.noteTypeInfo?.propertyDefaults ?? new Map(),
            resolution.noteTypeInfo?.propertyOrder ?? null, mode);
        await this.applyPreparedEdit(file, { sourcePath: file.path, original, properties, added, removed: 0, schemaSignature });
        return added;
    }

    /** Parse current disk content; the properties cache can lag behind a previous write. */
    async readProperties(file: TFile): Promise<Record<string, unknown>> {
        const content = await this.app.vault.read(file);
        const opening = /^\uFEFF?---[ \t]*\r?\n/.exec(content);
        if (!opening) return {};
        const rest = content.slice(opening[0].length);
        const closing = /^(?:---|\.\.\.)[ \t]*\r?$/m.exec(rest);
        if (!closing) throw new Error("The YAML property block has no closing delimiter");
        const parsed: unknown = parseYaml(rest.slice(0, closing.index));
        if (parsed == null) return {};
        if (typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("The YAML property block must contain named properties");
        return parsed as Record<string, unknown>;
    }

    /** Explicit deletions are limited to legacy properties outside the applicable schema. */
    canDeleteDesignationProperty(name: string, resolution: SchemaResolution, options: NoteTypeDesignationOptions): boolean {
        return resolution.schemaComplete && resolution.noteTypeInfo !== null &&
            !resolution.noteTypeInfo.definedProperties.has(name) && !resolution.protectedProperties.has(name) &&
            !(options.updateFileLocation && options.autoRename && name === this.settings.propertyNames.title);
    }

    /** Plan against the selected note type and the final location, retaining contextual classes. */
    async prepareNoteTypeDesignation(
        file: TFile,
        options: NoteTypeDesignationOptions,
        destination = file.path,
        original?: Record<string, unknown>,
        suppliedTitle?: string,
        edits: Record<string, unknown> = {},
        deletedProperties: ReadonlySet<string> = new Set()
    ): Promise<PreparedPropertiesEdit> {
        original ??= await this.readProperties(file);
        const schemaSignature = this.noteTypeService.schemaSignature(file);
        const noteTypeProperty = this.noteTypeService.getNoteTypePropertyName();
        const input = { ...original, ...edits };
        const resolution = await this.noteTypeService.resolveNoteSchema(file, { ...input, [noteTypeProperty]: options.targetNoteType }, destination);
        if (!resolution.schemaComplete || !resolution.noteTypeInfo) {
            throw new Error(resolution.issues.join("; ") || `No property schema available for note type "${options.targetNoteType}"`);
        }
        const { noteTypeInfo, protectedProperties } = resolution;
        const titleProperty = this.settings.propertyNames.title;
        // An explicitly entered title is part of this edit, even when the
        // destination schema does not declare it.
        if (suppliedTitle !== undefined || Object.prototype.hasOwnProperty.call(edits, titleProperty)) protectedProperties.add(titleProperty);
        let removed = 0;
        const removeProperty = (key: string, value: unknown): boolean => !protectedProperties.has(key) && !noteTypeInfo.definedProperties.has(key) &&
            (options.removeProperties === "all" || (options.removeProperties === "empty" && isEmptyValue(value)) ||
                (deletedProperties.has(key) && this.canDeleteDesignationProperty(key, resolution, options)));
        const retained = Object.entries(original).filter(([key, value]) => {
            const remove = removeProperty(key, Object.prototype.hasOwnProperty.call(edits, key) ? edits[key] : value);
            if (remove) removed++;
            return !remove;
        }).map(([key]): [string, unknown] => [key, key === noteTypeProperty ? options.targetNoteType
            : key === titleProperty && suppliedTitle !== undefined ? suppliedTitle : input[key]]);
        const properties: Record<string, unknown> = Object.fromEntries(retained);
        const defaults = options.addMissingProperties ? new Map(noteTypeInfo.propertyDefaults) : new Map<string, unknown>();
        for (const [key, value] of Object.entries(edits)) {
            if (!Object.prototype.hasOwnProperty.call(original, key) && !removeProperty(key, value)) defaults.set(key, value);
        }
        if (suppliedTitle !== undefined) defaults.set(titleProperty, suppliedTitle);
        defaults.set(noteTypeProperty, options.targetNoteType);
        const mode = options.sortMode === "none" ? options.newPropertiesPosition : options.sortMode;
        const added = this.insertProperties(properties, defaults, noteTypeInfo.propertyOrder, mode);
        return { sourcePath: file.path, original, properties, added, removed, schemaSignature };
    }

    /** Check a planned edit before moving the note or committing its properties. */
    async assertPreparedEditCurrent(file: TFile, prepared: PreparedPropertiesEdit): Promise<void> {
        this.validatePreparedEdit(file, await this.readProperties(file), prepared);
    }

    /** Apply an edit only if its properties, schema, and path still match. */
    async applyPreparedEdit(file: TFile, prepared: PreparedPropertiesEdit): Promise<void> {
        await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
            this.validatePreparedEdit(file, fm, prepared);
            this.replaceProperties(fm, Object.entries(prepared.properties));
        });
    }

    /** Change selected keys without overwriting unrelated edits or link updates. */
    async applyPropertyPatch(file: TFile, sourcePath: string, before: Record<string, unknown>, after: Record<string, unknown>): Promise<void> {
        const present = (fm: Record<string, unknown>, key: string) => Object.prototype.hasOwnProperty.call(fm, key);
        const equal = (a: Record<string, unknown>, b: Record<string, unknown>, key: string) =>
            present(a, key) === present(b, key) && JSON.stringify(a[key]) === JSON.stringify(b[key]);
        const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(key => !equal(before, after, key));
        if (!keys.length) return;
        await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
            if (file.path !== sourcePath || keys.some(key => !equal(fm, before, key))) {
                throw new Error(`Properties changed during rename: ${sourcePath}`);
            }
            for (const key of keys) {
                if (present(after, key)) Object.defineProperty(fm, key, {
                    value: after[key], enumerable: true, configurable: true, writable: true,
                });
                else delete fm[key];
            }
        });
    }

    private validatePreparedEdit(file: TFile, fm: Record<string, unknown>, prepared: PreparedPropertiesEdit): void {
        if (prepared.schemaSignature && prepared.schemaSignature !== this.noteTypeService.schemaSignature(file)) {
            throw new Error("The schema or class bindings changed while preparing the edit. Run the command again.");
        }
        if (file.path !== prepared.sourcePath || JSON.stringify(fm) !== JSON.stringify(prepared.original)) {
            throw new Error("The note changed while preparing the edit. Run the command again.");
        }
    }

    /** Insert defaults and arrange properties for both insertion and note type designation. */
    private insertProperties(
        fm: Record<string, unknown>,
        defaults: Map<string, unknown>,
        propertyOrder: string[] | null,
        mode: MissingPropertiesMode
    ): number {
        const missing = [...defaults].filter(([key]) => !Object.prototype.hasOwnProperty.call(fm, key));
        if (missing.length === 0 && (mode === "append" || mode === "prepend")) return 0;
        const existing = Object.entries(fm);
        let entries: [string, unknown][];
        if (mode === "append" || mode === "prepend") {
            const orderedMissing = sortEntries(missing, propertyOrder, "schema");
            entries = mode === "prepend" ? [...orderedMissing, ...existing] : [...existing, ...orderedMissing];
        } else {
            entries = sortEntries([...existing, ...missing], propertyOrder, mode);
        }
        this.replaceProperties(fm, entries);
        return missing.length;
    }

    private replaceProperties(fm: Record<string, unknown>, entries: [string, unknown][]): void {
        for (const key of Object.keys(fm)) delete fm[key];
        for (const [key, value] of entries) {
            // Define own properties even for names such as "__proto__".
            Object.defineProperty(fm, key, { value, enumerable: true, configurable: true, writable: true });
        }
    }

    /** Sort without removing empty properties or adding defaults. */
    async sortProperties(file: TFile, mode: "schema" | "alphabetical" | "default" = "default"): Promise<void> {
        const sortMode: SortMode = mode === "default" ? this.settings.defaultPropertySort : mode;
        await this.cleanProperties(file, {
            preserveDefinedProperties: true, removeUndefinedProperties: false, removeEmptyUndefinedProperties: false,
            addMissingProperties: false, sortMode,
        });
        new Notice(`Sorted properties (${sortMode})`);
    }

    /** The same removal policy drives preview and execution. Unknown schemas never authorize deletion. */
    analyzeCleanup(
        fm: Record<string, unknown>, noteTypeInfo: NoteTypePropertyInfo | null, options: CleanupOptions,
        schemaComplete = true, protectedProperties = new Set([this.noteTypeService.getNoteTypePropertyName()])
    ): CleanupAnalysis {
        const toRemove: CleanupAnalysis["toRemove"] = [];
        for (const [key, value] of Object.entries(fm)) {
            if (protectedProperties.has(key)) continue;
            const isEmpty = isEmptyValue(value);
            const defined = noteTypeInfo?.definedProperties.has(key) ?? false;
            const remove = defined ? isEmpty && !options.preserveDefinedProperties
                : schemaComplete && ((isEmpty && options.removeEmptyUndefinedProperties !== false) ||
                    (options.removeUndefinedProperties && noteTypeInfo !== null));
            if (remove) toRemove.push({ key, value, isEmpty });
        }
        // Only originally absent properties receive defaults. Empty defaults must
        // not undo a request to purge empty schema properties.
        const toAdd = options.addMissingProperties && noteTypeInfo
            ? [...noteTypeInfo.propertyDefaults].filter(([key, value]) => !Object.prototype.hasOwnProperty.call(fm, key) &&
                (options.preserveDefinedProperties || protectedProperties.has(key) || !isEmptyValue(value))).map(([key]) => key) : [];
        return { toRemove, toAdd };
    }

    async prepareCleanup(file: TFile, options: CleanupOptions): Promise<{
        prepared: PreparedPropertiesEdit; analysis: CleanupAnalysis; stats: CleanupStats; resolution: SchemaResolution;
    }> {
        const original = await this.readProperties(file);
        const schemaSignature = this.noteTypeService.schemaSignature(file);
        const resolution = await this.noteTypeService.resolveNoteSchema(file, original);
        const { noteTypeInfo, schemaComplete, protectedProperties } = resolution;
        const analysis = this.analyzeCleanup(original, noteTypeInfo, options, schemaComplete, protectedProperties);
        const removed = new Set(analysis.toRemove.map(entry => entry.key));
        const properties = Object.fromEntries(Object.entries(original).filter(([key]) => !removed.has(key)));
        const additions = new Map(analysis.toAdd.map(key => [key, noteTypeInfo?.propertyDefaults.get(key)]));
        const added = this.insertProperties(properties, additions,
            noteTypeInfo?.propertyOrder ?? null, options.sortMode === "none" ? "append" : options.sortMode);
        const stats: CleanupStats = {
            removed: [...removed], added: Object.keys(properties).filter(key => !Object.prototype.hasOwnProperty.call(original, key)),
            preserved: Object.keys(original).filter(key => !removed.has(key) && isEmptyValue(original[key]) && noteTypeInfo?.definedProperties.has(key)),
        };
        return { prepared: { sourcePath: file.path, original, properties, added, removed: removed.size, schemaSignature }, analysis, stats, resolution };
    }

    async cleanProperties(file: TFile, options: CleanupOptions = DEFAULT_CLEANUP_OPTIONS): Promise<CleanupStats> {
        const plan = await this.prepareCleanup(file, options);
        await this.applyPreparedEdit(file, plan.prepared);
        if (!plan.resolution.schemaComplete) new Notice(`Unknown properties preserved: ${plan.resolution.issues.join("; ")}`);
        return plan.stats;
    }
}
