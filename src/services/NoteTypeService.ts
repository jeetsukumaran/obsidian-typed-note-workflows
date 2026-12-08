import { App, TFile, TFolder, Notice } from "obsidian";
import { TypedNoteWorkflowsSettings, NoteTypePropertyInfo, NoteTypeDefinitionProperties, PropertyDefinition, SchemaResolution } from "../types";
import { getDefaultValueForPropertyType } from "../utils/helpers";
import { resolveDefinition, stringList } from "../schema/definitions";

type Source = Exclude<TypedNoteWorkflowsSettings["schemaSource"], "auto">;
export interface SchemaPlugin {
    settings?: Record<string, unknown>;
    api?: { version?: string; getSchema?: (name: string) => Promise<{ fields: PropertyDefinition[] } | null> };
    saveSettings?: () => Promise<void>;
    /** Metadata Menu's saveSettings serializes this live list into fileClassQueries. */
    initialFileClassQueries?: Record<string, unknown>[];
}
interface Bookmark { type: string; title?: string; path?: string; items?: Bookmark[] }

/** Expected skip when an operation requires an existing note type. */
export class MissingNoteTypeError extends Error {
    constructor(path: string) {
        super(`Skipped ${path}: no note type detected`);
        this.name = "MissingNoteTypeError";
    }
}

/** Owns provider selection and complete root schemas for every property operation. */
export class NoteTypeService {
    constructor(private app: App, private settings: TypedNoteWorkflowsSettings) {}

    private plugin(source: Source): SchemaPlugin | undefined {
        const plugins = (this.app as unknown as { plugins?: { plugins?: Record<string, SchemaPlugin> } }).plugins?.plugins;
        return plugins?.[source];
    }

    getSource(): Source {
        if (this.settings.schemaSource !== "auto") return this.settings.schemaSource;
        return this.plugin("fileclass") ? "fileclass" : this.plugin("metadata-menu") ? "metadata-menu" : "standalone";
    }

    private providerSettings(): Record<string, unknown> {
        return this.plugin(this.getSource())?.settings ?? {};
    }

    /** Only edit provider configuration when it describes the same schema folder. */
    getSchemaProviderForEdits(): SchemaPlugin | undefined {
        const source = this.getSource();
        if (source === "standalone") return undefined;
        const provider = this.plugin(source);
        if (!provider) throw new Error(`Schema integration is not enabled: ${source}`);
        const folder = provider.settings?.classFilesPath;
        return typeof folder === "string" && folder.replace(/^\/+|\/+$/g, "") === this.getNoteTypesPath()
            ? provider : undefined;
    }

    /** FileClass has separate write formats; a blank default means native ISO. */
    getDateFormat(property: PropertyDefinition): string | undefined {
        const own = !Array.isArray(property.options) ? property.options?.dateFormat : undefined;
        if (typeof own === "string" && own.trim()) return own;
        const key = { date: "defaultDateFormat", datetime: "defaultDateTimeFormat", time: "defaultTimeFormat" }[property.type.toLowerCase()];
        const fallback = key ? this.providerSettings()[key] : undefined;
        return typeof fallback === "string" && fallback.trim() ? fallback : undefined;
    }

    /** Captured by edit plans so schema or binding changes cannot authorize stale removal. */
    schemaSignature(file: TFile): string {
        return JSON.stringify([
            this.getSource(), this.getNoteTypePropertyName(), this.getNoteTypesPath(), this.settings.dateFormat,
            this.providerSettings().globalFileClass, this.providerSettings().fileClassQueries,
            this.noteTypeFiles().map(definition => [definition.path, this.getNoteTypeProperties(this.nameOf(definition))]),
            this.app.metadataCache.getFileCache(file)?.tags, this.bookmarkGroups(file.path),
        ]);
    }

    getNoteTypePropertyName(): string {
        const alias = this.providerSettings().fileClassAlias;
        return this.settings.propertyNames.noteType || (typeof alias === "string" && alias ? alias : "fileClass");
    }

    /** Fileclass's preferred destination for generated Bases, when selected. */
    getBasesFolder(): string {
        const folder = this.getSource() === "fileclass" ? this.providerSettings().basesFolder : undefined;
        return typeof folder === "string" ? folder.replace(/^\/+|\/+$/g, "") : "";
    }

    getNoteTypesPath(): string {
        const configured = this.providerSettings().classFilesPath;
        const path = this.settings.noteTypesPath || (typeof configured === "string" ? configured : "") || this.settings.noteTypesPathFallback;
        return path.replace(/^\/+|\/+$/g, "");
    }

    private noteTypeFiles(): TFile[] {
        const prefix = this.getNoteTypesPath() + "/";
        return this.app.vault.getMarkdownFiles().filter(file => file.path.startsWith(prefix));
    }

    getAvailableNoteTypeNames(notifyIfEmpty = true): string[] | null {
        const names = this.noteTypeFiles().map(file => this.nameOf(file)).sort((a, b) => a.localeCompare(b));
        if (!names.length) {
            if (notifyIfEmpty) new Notice(`No note types found in ${this.getNoteTypesPath()}`);
            return null;
        }
        return names;
    }

    private nameOf(file: TFile): string {
        return file.path.slice(this.getNoteTypesPath().length + 1, -3);
    }

    /** Shared creation/rename validation; names are relative to the schema folder. */
    validateNewName(input: string): string | null {
        const name = input.trim();
        if (!name) return "Enter a new note type name.";
        if (name.toLowerCase().endsWith(".md")) return "Enter the note type name without .md.";
        if (/[\\:*?"<>|#[\],]/.test(name) || [...name].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) || name.split("/").some(part =>
            !part || part.startsWith(".") || part !== part.trim() || part.endsWith(".") ||
            /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) {
            return "Use a valid note type name or subfolder/name within the note types folder.";
        }
        const path = `${this.getNoteTypesPath()}/${name}.md`;
        if (this.app.vault.getAbstractFileByPath(path) || this.app.vault.getFiles().some(file =>
            file.path.toLowerCase() === path.toLowerCase())) return `A file or note type named "${name}" already exists.`;
        const parts = path.split("/");
        for (let i = 1; i < parts.length; i++) {
            const parent = this.app.vault.getAbstractFileByPath(parts.slice(0, i).join("/"));
            if (parent && !(parent instanceof TFolder)) return `A file blocks the destination folder: ${parent.path}`;
        }
        return null;
    }

    getNoteTypeFile(noteTypeName: string): TFile | null {
        if (!noteTypeName || noteTypeName.split(/[\\/]/).some(part => part === ".." || part === "." || !part)) return null;
        const file = this.app.vault.getAbstractFileByPath(`${this.getNoteTypesPath()}/${noteTypeName}.md`);
        return file instanceof TFile ? file : null;
    }

    getNoteTypeProperties(noteTypeName: string): NoteTypeDefinitionProperties | null {
        const file = this.getNoteTypeFile(noteTypeName);
        const cache = file ? this.app.metadataCache.getFileCache(file) : null;
        return cache ? cache.frontmatter ?? {} : null;
    }

    /** Own declarations for schema editing; note operations use resolved schemas. */
    getNoteTypePropertyDefinitions(noteTypeName: string): PropertyDefinition[] | null {
        const properties = this.getNoteTypeProperties(noteTypeName)?.fields;
        return Array.isArray(properties) ? properties : null;
    }

    async getNoteTypePropertyInfo(noteTypeName: string): Promise<NoteTypePropertyInfo | null> {
        const result = await this.resolveNoteTypeInfo(noteTypeName);
        if (!result.schemaComplete) throw new Error(result.issues.join("; "));
        return result.noteTypeInfo;
    }

    async getPropertySortOrder(noteTypeName: string): Promise<string[] | null> {
        return (await this.getNoteTypePropertyInfo(noteTypeName))?.propertyOrder ?? null;
    }

    async resolveNoteTypeInfo(noteTypeValue: unknown): Promise<SchemaResolution> {
        return this.resolveNames(stringList(noteTypeValue), false);
    }

    /** Evaluate explicit and contextual classes against the proposed properties and path. */
    async resolveNoteSchema(file: TFile, fm: Record<string, unknown>, path = file.path): Promise<SchemaResolution> {
        const binding = this.noteBinding(file, fm, path);
        const result = await this.resolveNames(binding.names, this.isNoteTypeDefinitionFile(file));
        if (binding.tagBound && Object.prototype.hasOwnProperty.call(fm, "tags")) result.protectedProperties.add("tags");
        result.issues.push(...binding.issues);
        result.schemaComplete = result.issues.length === 0;
        return result;
    }

    getNoteTypeNames(file: TFile, fm: Record<string, unknown>): string[] {
        return this.withGlobal(this.noteBinding(file, fm, file.path).names, this.isNoteTypeDefinitionFile(file));
    }

    getPrimaryNoteType(file: TFile, fm: Record<string, unknown>): string | undefined {
        const explicit = stringList(fm[this.getNoteTypePropertyName()]);
        const names = this.getNoteTypeNames(file, fm);
        const global = this.providerSettings().globalFileClass;
        return explicit[0] ?? names.find(name => name !== global) ?? names[0];
    }

    /** Require an explicit or contextual type before editing an existing note. */
    requireNoteType(file: TFile, fm: Record<string, unknown>): string {
        const noteType = this.getPrimaryNoteType(file, fm);
        if (!noteType) throw new MissingNoteTypeError(file.path);
        return noteType;
    }

    getTypedNotesOfType(noteTypeName: string): TFile[] {
        return this.app.vault.getMarkdownFiles().filter(file => !this.isNoteTypeDefinitionFile(file) &&
            this.getNoteTypeNames(file, this.app.metadataCache.getFileCache(file)?.frontmatter ?? {}).includes(noteTypeName));
    }

    private noteBinding(file: TFile, fm: Record<string, unknown>, path: string): { names: string[]; tagBound: boolean; issues: string[] } {
        const source = this.getSource();
        const names = stringList(fm[this.getNoteTypePropertyName()]);
        const tags = [...stringList(fm.tags), ...(this.app.metadataCache.getFileCache(file)?.tags ?? []).map(tag => tag.tag)]
            .map(tag => tag.replace(/^#/, ""));
        const folder = path.slice(0, Math.max(0, path.lastIndexOf("/"))) || "/";
        const bookmarks = this.bookmarkGroups(file.path);
        const tagMap = new Map<string, string>();
        const paths = new Map<string, string>();
        const groups = new Map<string, string>();
        const issues: string[] = [];
        const noteTypeValue = fm[this.getNoteTypePropertyName()];
        if (noteTypeValue != null && typeof noteTypeValue !== "string" &&
            !(Array.isArray(noteTypeValue) && noteTypeValue.every(value => typeof value === "string"))) {
            issues.push("The note type property must contain a class name or a list of class names");
        }
        // A missing declaration may have bound this note. Never infer a complete schema from it.
        for (const definition of this.noteTypeFiles()) {
            const name = this.nameOf(definition);
            const schema = this.getNoteTypeProperties(name);
            if (!schema) { issues.push(`Schema not yet available: ${name}`); continue; }
            const mapped = typeof schema.mapWithTag === "string" ? schema.mapWithTag.toLowerCase() === "true" : !!schema.mapWithTag;
            for (const tag of [...(mapped ? [name] : []), ...stringList(schema.tagNames)]) {
                if (!tag.includes(" ")) tagMap.set(source === "metadata-menu" ? tag : tag.toLowerCase(), name);
            }
            for (const prefix of stringList(schema.filesPaths)) paths.set(prefix, name);
            for (const group of stringList(schema.bookmarksGroups)) groups.set(group, name);
        }
        let tagBound = false;
        for (const rawTag of tags) {
            const parts = (source === "metadata-menu" ? rawTag : rawTag.toLowerCase()).split("/");
            do {
                const name = tagMap.get(parts.join("/"));
                if (name) { names.push(name); tagBound = true; }
                parts.pop();
            } while (parts.length && source !== "metadata-menu");
        }
        for (const [prefix, name] of paths) {
            // Both integrations use literal prefix matching, including overlapping folder names.
            if (folder === prefix || folder.startsWith(prefix)) names.push(name);
        }
        for (const group of bookmarks) {
            const name = groups.get(group);
            if (name) names.push(name);
        }
        if (source === "metadata-menu" && Array.isArray(this.providerSettings().fileClassQueries) &&
            (this.providerSettings().fileClassQueries as unknown[]).length) {
            issues.push("Metadata Menu query bindings cannot be evaluated for a proposed note; property removal is disabled");
        }
        return { names, tagBound, issues };
    }

    private withGlobal(input: string[], isDefinition: boolean): string[] {
        const names = [...new Set(input)];
        const global = this.providerSettings().globalFileClass;
        if (!isDefinition && typeof global === "string" && global && !names.includes(global) &&
            (this.getSource() !== "metadata-menu" || !names.length)) names.unshift(global);
        return names;
    }

    private async resolveNames(input: string[], isDefinition: boolean): Promise<SchemaResolution> {
        const source = this.getSource();
        const names = this.withGlobal(input, isDefinition);
        const issues: string[] = [];
        if (source !== "standalone" && !this.plugin(source)) issues.push(`Schema integration is not enabled: ${source}`);
        const properties = new Map<string, PropertyDefinition>();
        for (const name of names) {
            const resolved = resolveDefinition(name, value => this.getNoteTypeProperties(value), source === "metadata-menu");
            issues.push(...resolved.issues);
            let own = [...resolved.properties, ...resolved.nestedProperties];
            const plugin = this.plugin(source);
            const folder = plugin?.settings?.classFilesPath;
            // The public API supplies resolved order and inheritance. Explicit folder overrides
            // can point elsewhere, in which case the standalone file reader is authoritative.
            if (source === "fileclass" && plugin?.api?.getSchema && typeof folder === "string" &&
                folder.replace(/^\/+|\/+$/g, "") === this.getNoteTypesPath() && !resolved.issues.length) {
                try {
                    const schema = await plugin.api.getSchema(name);
                    if (!schema || !Array.isArray(schema.fields)) throw new Error("Schema index is not ready");
                    own = schema.fields;
                    const roots = own.filter(property => !property.path);
                    const expected = new Set(resolved.properties.map(property => property.name));
                    if (roots.length !== expected.size || roots.some(property => !expected.has(property.name))) {
                        throw new Error("Schema index is out of date");
                    }
                } catch (error) {
                    issues.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
                }
            }
            for (const property of own) {
                const key = JSON.stringify([property.path ?? "", property.name]);
                if (source === "metadata-menu" && properties.has(key)) continue;
                if (source !== "metadata-menu") properties.delete(key);
                properties.set(key, property);
            }
        }
        const global = this.providerSettings().globalFileClass;
        const rootProperties = [...properties.values()].filter(property => !property.path);
        if (source === "metadata-menu" && !isDefinition && !rootProperties.length && typeof global === "string" && global && !names.includes(global)) {
            return this.resolveNames([...names, global], true);
        }
        const nestedProperties = [...properties.values()].filter(property => !!property.path);
        const defaults = new Map(rootProperties.map(property => [property.name, this.defaultValue(property)]));
        return {
            noteTypeNames: names,
            noteTypeInfo: names.length ? { definedProperties: new Set(defaults.keys()), propertyDefaults: defaults, propertyOrder: [...defaults.keys()], properties: rootProperties, nestedProperties } : null,
            schemaComplete: issues.length === 0,
            issues,
            protectedProperties: new Set([this.getNoteTypePropertyName()]),
        };
    }

    private defaultValue(property: PropertyDefinition): unknown {
        const type = property.type ? property.type[0].toUpperCase() + property.type.slice(1) : "Input";
        if (this.getSource() !== "fileclass") return getDefaultValueForPropertyType(type, !Array.isArray(property.options) ? property.options ?? {} : {}, this.settings.dateFormat);
        if (["Object", "JSON", "YAML"].includes(type)) return {};
        if (["Multi", "MultiInput", "CycleDuration", "MultiFile", "MultiMedia", "ObjectList"].includes(type)) return [];
        return "";
    }

    private bookmarkGroups(path: string): string[] {
        const internal = this.app as unknown as { internalPlugins?: { plugins?: { bookmarks?: {
            instance?: { getBookmarks?: () => Bookmark[]; items?: Bookmark[] };
        } } } };
        const instance = internal.internalPlugins?.plugins?.bookmarks?.instance;
        const groups = new Set<string>();
        const walk = (items: Bookmark[], parents: string[]) => {
            for (const item of items) {
                if (item.type === "group") {
                    const title = this.getSource() === "metadata-menu" ? item.title ?? "" : (item.title ?? "").trim();
                    if (title) walk(item.items ?? [], [...parents, title]);
                }
                else if (item.path === path) {
                    if (this.getSource() === "metadata-menu") groups.add(parents.join("/") || "/");
                    else parents.forEach((_, index) => groups.add(parents.slice(0, index + 1).join("/")));
                }
            }
        };
        walk(instance?.getBookmarks?.() ?? instance?.items ?? [], []);
        return [...groups];
    }

    noteTypeExists(noteTypeName: string): boolean { return this.getNoteTypeFile(noteTypeName) !== null; }

    isNoteTypeDefinitionFile(file: TFile): boolean {
        return file.extension === "md" && file.path.startsWith(this.getNoteTypesPath() + "/");
    }
}
