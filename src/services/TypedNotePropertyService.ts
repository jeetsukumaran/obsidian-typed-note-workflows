import { App, parseYaml, TFile } from "obsidian";
import { moment } from "../utils/moment";
import { getBaseRows, isBasesAvailable } from "obsidian-bases-adapter";
import { PropertyDefinition } from "../types";

export interface FileCandidate {
    file: TFile;
    display: string;
    group?: string | null;
}

export interface TypedNoteProperty {
    definition: PropertyDefinition;
    kind: string;
    text: string;
    checked: boolean;
    links: FileCandidate[];
    children: TypedNoteProperty[];
    items: TypedNoteProperty[][];
    choices: string[];
    selectedChoices: string[];
    hint: string;
    dirty: boolean;
    /** The draft permits explicit deletion of this existing legacy property. */
    canDelete?: boolean;
    /** Pending deletion, kept separate from clearing or editing the value. */
    deleted?: boolean;
    raw?: boolean;
    initial?: { value: unknown };
    container?: Record<string, unknown>;
}

export const DATE_INPUTS: Record<string, string> = { date: "date", datetime: "datetime-local", time: "time" };
const DATE_FORMATS: Record<string, string> = { date: "YYYY-MM-DD", datetime: "YYYY-MM-DD[T]HH:mm", time: "HH:mm" };
const LINK_TYPES = new Set(["file", "multifile", "media", "multimedia"]);
const LIST_TYPES = new Set(["multi", "multiinput", "list", "cycleduration"]);
const MEDIA_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp", "bmp", "avif", "mp3", "wav", "ogg", "m4a", "flac", "mp4", "webm", "mov", "mkv", "pdf"]);

export function propertyOptions(property: PropertyDefinition): Record<string, unknown> {
    return !Array.isArray(property.options) ? property.options ?? {} : {};
}

function textOption(property: PropertyDefinition, key: string): string | undefined {
    const value = propertyOptions(property)[key];
    return typeof value === "string" && value.trim() ? value : undefined;
}

export function isLinkProperty(property: TypedNoteProperty): boolean { return LINK_TYPES.has(property.kind); }
export function isListProperty(property: TypedNoteProperty): boolean { return LIST_TYPES.has(property.kind); }
export function propertyChanged(property: TypedNoteProperty): boolean {
    return property.dirty || property.children.some(propertyChanged) || property.items.some(item => item.some(propertyChanged));
}

/** Extra retained properties still have an editable, lossless representation. */
export function inferredProperty(name: string, value: unknown): PropertyDefinition {
    const type = typeof value === "boolean" ? "Boolean" : typeof value === "number" ? "Number"
        : Array.isArray(value) && value.every(item => typeof item === "string") ? "MultiInput"
        : value && typeof value === "object" ? "JSON" : "Input";
    return { name, type };
}

/** Typed draft values and FileClass's choices/link conventions, without writing a note. */
export class TypedNotePropertyService {
    constructor(
        private app: App,
        private definitions: PropertyDefinition[],
        private dateFormat: (property: PropertyDefinition) => string | undefined,
        private now: Date,
        private contextFilePath?: string
    ) {}

    async makeProperties(definitions: PropertyDefinition[], existing: Record<string, unknown> = {}): Promise<TypedNoteProperty[]> {
        return Promise.all(definitions.map(async definition => {
            const kind = definition.type.toLowerCase();
            const property: TypedNoteProperty = {
                definition, kind, text: "", checked: false, links: [], children: [], items: [], choices: [], selectedChoices: [], hint: "", dirty: false,
            };
            if (DATE_FORMATS[kind]) property.text = moment(this.now).format(DATE_FORMATS[kind]);
            if (kind === "object") property.children = await this.makeChildren(property);
            if (["json", "yaml", "object"].includes(kind) && !property.children.length) property.text = "{}";
            if (kind === "objectlist" && !this.childDefinitions(property).length) property.text = "[]";
            if (["select", "cycle", "multi"].includes(kind)) {
                try { property.choices = await this.choices(definition); }
                catch (error) { property.hint = `Choices unavailable: ${error instanceof Error ? error.message : String(error)}. Enter values below.`; }
                if (textOption(definition, "sourceType") === "ValuesFromBase") {
                    property.hint += this.contextFilePath ? " Base filters use the saved note's values, not unsaved edits." : " Base filters using 'this' cannot see this unsaved typed note.";
                }
            }
            if (Object.prototype.hasOwnProperty.call(existing, definition.name)) await this.hydrate(property, existing[definition.name]);
            return property;
        }));
    }

    setDefinitions(definitions: PropertyDefinition[]): void { this.definitions = definitions; }

    private async hydrate(property: TypedNoteProperty, value: unknown): Promise<void> {
        property.initial = { value };
        if (value == null || value === "") { property.text = ""; return; }
        const { kind } = property;
        let compatible = true;
        if (isLinkProperty(property)) {
            const links = Array.isArray(value) ? value : [value];
            for (const link of links) {
                const wiki = typeof link === "string" ? /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/.exec(link) : null;
                const markdown = typeof link === "string" ? /^\[([^\]]*)\]\(([^)]+)\)$/.exec(link) : null;
                const path = wiki?.[1] ?? markdown?.[2];
                // Subpaths and unresolved links remain editable as raw values, without losing their spelling.
                let file: TFile | null = null;
                try {
                    file = path && !path.includes("#") ? this.app.metadataCache.getFirstLinkpathDest(
                        markdown ? decodeURI(path) : path, this.contextFilePath ?? "") : null;
                } catch { /* Keep unresolvable or malformed links verbatim in the raw editor. */ }
                if (!file) { compatible = false; break; }
                property.links.push({ file, display: wiki?.[2] ?? markdown?.[1] ?? file.basename });
            }
            compatible &&= kind.startsWith("multi") ? Array.isArray(value) : typeof value === "string";
        } else if (kind === "boolean" || kind === "checkbox") {
            compatible = typeof value === "boolean";
            property.checked = value === true;
        } else if (DATE_FORMATS[kind]) {
            const link = typeof value === "string" ? /^\[\[([^|\]]+)(?:\|([^\]]*))?\]\]$/.exec(value) : null;
            const text = link ? link[2] ?? link[1].split("/").pop() ?? "" : typeof value === "string" ? value : "";
            const date = value instanceof Date ? moment(value) : moment(text, [this.dateFormat(property.definition) || DATE_FORMATS[kind], DATE_FORMATS[kind]], true);
            compatible = date.isValid();
            property.text = compatible ? date.format(DATE_FORMATS[kind]) : "";
        } else if (kind === "number") {
            compatible = typeof value === "number" && Number.isFinite(value);
            property.text = typeof value === "number" ? String(value) : "";
        } else if (kind === "object" && property.children.length) {
            compatible = typeof value === "object" && !Array.isArray(value);
            if (compatible) property.children = await this.makeProperties(this.childDefinitions(property), value as Record<string, unknown>);
        } else if (kind === "objectlist" && this.childDefinitions(property).length) {
            compatible = Array.isArray(value) && value.every(item => !!item && typeof item === "object" && !Array.isArray(item));
            if (compatible) property.items = await Promise.all((value as Record<string, unknown>[]).map(async item => {
                const children = await this.makeProperties(this.childDefinitions(property), item);
                if (children[0]) children[0].container = item;
                return children;
            }));
        } else if (["json", "yaml", "object", "objectlist"].includes(kind)) {
            property.text = JSON.stringify(value, null, 2);
        } else if (isListProperty(property)) {
            compatible = Array.isArray(value) && value.every(item => typeof item === "string");
            if (compatible) {
                property.text = (value as string[]).join("\n");
                property.selectedChoices = [...value as string[]];
                if (property.choices.length) property.choices = [...new Set([...property.choices, ...value as string[]])];
            }
        } else {
            compatible = typeof value === "string";
            if (compatible) {
                property.text = value as string;
                if (property.choices.length && !property.choices.includes(property.text)) property.choices.push(property.text);
            }
        }
        if (!compatible) { property.raw = true; property.text = JSON.stringify(value, null, 2); }
    }

    childDefinitions(property: TypedNoteProperty): PropertyDefinition[] {
        const { id, path } = property.definition;
        if (!id) return [];
        const childPath = path ? `${path}____${id}` : id;
        return this.definitions.filter(child => child.path === childPath);
    }

    makeChildren(property: TypedNoteProperty): Promise<TypedNoteProperty[]> {
        return this.makeProperties(this.childDefinitions(property));
    }

    private async choices(property: PropertyDefinition): Promise<string[]> {
        const options = propertyOptions(property);
        const source = options.sourceType;
        if (source === "ValuesFromDVQuery") throw new Error("Dataview choices require a saved note");
        if (source === "ValuesListNotePath") {
            const path = textOption(property, "valuesListNotePath");
            if (!path) return [];
            const file = this.app.vault.getAbstractFileByPath(path) ?? this.app.metadataCache.getFirstLinkpathDest(path, "");
            if (!(file instanceof TFile)) throw new Error(`List note not found: ${path}`);
            return (await this.app.vault.read(file)).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        }
        if (source === "ValuesFromBase") {
            const base = textOption(property, "baseFile"), column = textOption(property, "valuesColumn");
            if (!base || !column) return [];
            if (!isBasesAvailable(this.app)) throw new Error("Bases is unavailable");
            const result = await getBaseRows(this.app, base, textOption(property, "viewName"), this.contextFilePath);
            const rows = result.groups ? result.groups.flatMap(group => group.rows) : result.rows;
            return [...new Set(rows.map(row => row.values[column]).filter((value): value is string => !!value))];
        }
        const values = Array.isArray(property.options) ? property.options : options.valuesList ?? options;
        if (!values || typeof values !== "object") return [];
        return Object.values(values as Record<string, unknown>)
            .filter((value): value is string | number | boolean => ["string", "number", "boolean"].includes(typeof value))
            .map(value => String(value));
    }

    async candidates(property: TypedNoteProperty, allFiles = false): Promise<{ items: FileCandidate[]; message: string }> {
        const definition = property.definition;
        const base = textOption(definition, "baseFile");
        let message = "";
        if (base && !allFiles) {
            if (isBasesAvailable(this.app)) {
                try {
                    // There is deliberately no context file: opening a form must not create a note.
                    const result = await getBaseRows(this.app, base, textOption(definition, "viewName"), this.contextFilePath);
                    const column = textOption(definition, "displayColumn");
                    const candidate = (row: (typeof result.rows)[number], group?: string | null): FileCandidate => ({
                        file: row.file, display: (column ? row.values[column] : null) ?? row.file.basename, group,
                    });
                    return {
                        items: result.groups ? result.groups.flatMap(group => group.rows.map(row => candidate(row, group.key))) : result.rows.map(row => candidate(row)),
                        message: `Source: ${base}. ${this.contextFilePath ? "Filters use the saved note's values, not unsaved edits." : "Filters using 'this' cannot see this unsaved typed note."} Use “Show all files” if needed.`,
                    };
                } catch (error) {
                    message = `Could not read ${base}: ${error instanceof Error ? error.message : String(error)}. Showing all files.`;
                }
            } else message = "Bases is unavailable. Showing all files.";
        }
        const media = property.kind.includes("media");
        return {
            items: this.app.vault.getFiles()
                .filter(file => media ? MEDIA_EXTENSIONS.has(file.extension.toLowerCase()) : file.extension === "md")
                .map(file => ({ file, display: file.basename })),
            message,
        };
    }

    values(properties: TypedNoteProperty[], sourcePath: string, validate = true): Record<string, unknown> {
        return Object.fromEntries(properties.map(property => [property.definition.name, this.value(property, sourcePath, validate)]));
    }

    private value(property: TypedNoteProperty, sourcePath: string, validate: boolean): unknown {
        const { kind, text, definition } = property;
        const options = propertyOptions(definition);
        if (property.initial && !propertyChanged(property)) return property.initial.value;
        if (property.raw) {
            try { return JSON.parse(text) as unknown; }
            catch { throw new Error(`${definition.name}: enter valid JSON or use the schema input`); }
        }
        if (isLinkProperty(property)) {
            const links = property.links.map(({ file, display }) => {
                if (validate && this.app.vault.getAbstractFileByPath(file.path) !== file) throw new Error(`Linked file no longer exists: ${file.path}`);
                return this.app.fileManager.generateMarkdownLink(file, sourcePath, undefined, display === file.basename ? undefined : display);
            });
            return kind.startsWith("multi") ? links : links[0] ?? "";
        }
        if (kind === "boolean" || kind === "checkbox") return property.checked;
        if (kind === "number") {
            if (!text.trim()) return null;
            const value = Number(text);
            if (!Number.isFinite(value)) throw new Error(`${definition.name}: enter a number`);
            for (const bound of ["min", "max"] as const) {
                const limit = options[bound];
                if (validate && limit !== undefined && limit !== "" && Number.isFinite(Number(limit)) &&
                    (bound === "min" ? value < Number(limit) : value > Number(limit))) {
                    throw new Error(`${definition.name}: ${bound === "min" ? "minimum" : "maximum"} is ${Number(limit)}`);
                }
            }
            return value;
        }
        if (DATE_FORMATS[kind]) {
            if (!text) return "";
            const date = moment(text, DATE_FORMATS[kind], true);
            if (!date.isValid()) throw new Error(`${definition.name}: enter a valid date or time`);
            const formatted = date.format(this.dateFormat(definition) || DATE_FORMATS[kind]);
            if (options.defaultInsertAsLink !== true && options.defaultInsertAsLink !== "true") return formatted;
            let folder = (textOption(definition, "dateLinkPath") ?? "").replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, token: string) => date.format(token)).trim().replace(/^\//, "");
            if (folder && !folder.endsWith("/")) folder += "/";
            const alias = folder && (options.dateLinkAlias === true || options.dateLinkAlias === "true") ? `|${formatted}` : "";
            return `[[${folder}${formatted}${alias}]]`;
        }
        if (kind === "object" && property.children.length) return { ...property.initial?.value as Record<string, unknown>, ...this.values(property.children, sourcePath, validate) };
        if (kind === "objectlist" && this.childDefinitions(property).length) return property.items.map(item => {
            // Child editors carry their own original values; retain undeclared properties of each item too.
            const originalItem = item.find(child => child.container)?.container;
            return { ...originalItem, ...this.values(item, sourcePath, validate) };
        });
        if (["json", "yaml", "object", "objectlist"].includes(kind)) {
            let value: unknown;
            try { value = text.trim() ? (kind === "yaml" ? parseYaml(text) : JSON.parse(text) as unknown) : kind === "objectlist" ? [] : {}; }
            catch { throw new Error(`${definition.name}: enter valid ${kind === "yaml" ? "YAML" : "JSON"}`); }
            if (kind === "object" && (!value || typeof value !== "object" || Array.isArray(value))) throw new Error(`${definition.name}: enter an object`);
            if (kind === "objectlist" && (!Array.isArray(value) || value.some(item => !item || typeof item !== "object" || Array.isArray(item)))) throw new Error(`${definition.name}: enter a list of objects`);
            return value;
        }
        if (kind === "multi" && property.choices.length) return property.choices.filter(value => property.selectedChoices.includes(value));
        if (isListProperty(property)) return text.split(/[,\r\n]+/).map(value => value.trim()).filter(Boolean);
        return text;
    }
}
