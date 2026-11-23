import { App, stringifyYaml, TFile } from "obsidian";
import { PropertyDefinition, TypedNoteWorkflowsSettings } from "../types";
import { sanitizeFilename } from "../utils/helpers";
import { ensureFolderExists, validateNewVaultFilePath } from "../utils/pathUtils";
import { NoteTypeService } from "./NoteTypeService";

export const SELECTOR_VIEW_NAME = "Selector";
export const SELECTOR_DISPLAY_COLUMN = "formula.selector_title";

export interface SelectorColumn {
    id: string;
    label: string;
    displayName: string;
    enabled: boolean;
}

export interface SelectorBaseOptions {
    noteTypeName: string;
    folder: string;
    filename: string;
    titleDisplayName: string;
    columns: SelectorColumn[];
}

const FILE_COLUMNS = [
    ["file.ctime", "Date created"],
    ["file.mtime", "Date modified"],
    ["file.path", "Full path"],
    ["file.name", "Filename"],
    ["file.basename", "Filename without extension"],
    ["file.folder", "Parent directory"],
    ["file.ext", "File extension"],
    ["file.size", "File size"],
    ["file.tags", "Tags"],
    ["file.links", "Outgoing links"],
] as const;

/** Offer every root schema property in resolved order, followed by file information. */
function selectorColumns(properties: PropertyDefinition[]): SelectorColumn[] {
    return [
        ...properties.map(property => ({
            id: `note.${property.name}`,
            label: property.name,
            displayName: property.name.replace(/[-_]/g, " ").replace(/^\w/, letter => letter.toUpperCase()),
            enabled: false,
        })),
        ...FILE_COLUMNS.map(([id, label]) => ({ id, label, displayName: label, enabled: false })),
    ];
}

/** Fileclass reads displayColumn as text, so this formula must not produce a wikilink. */
export function generateSelectorBase(options: SelectorBaseOptions, typeProperty: string, titleProperty: string): string {
    const title = `note[${JSON.stringify(titleProperty)}]`;
    const columns = options.columns.filter(column => column.enabled);
    return stringifyYaml({
        filters: { and: [
            'file.ext == "md"',
            `list(note[${JSON.stringify(typeProperty)}]).contains(${JSON.stringify(options.noteTypeName)})`,
        ] },
        formulas: { selector_title: `if(${title}.isEmpty(), file.basename, ${title})` },
        properties: Object.fromEntries([
            [SELECTOR_DISPLAY_COLUMN, { displayName: options.titleDisplayName.trim() || "Title" }],
            ...columns.filter(column => column.displayName.trim()).map(column => [column.id, { displayName: column.displayName.trim() }]),
        ]),
        views: [{
            type: "table",
            name: SELECTOR_VIEW_NAME,
            order: [SELECTOR_DISPLAY_COLUMN, ...columns.map(column => column.id)],
            sort: [{ property: SELECTOR_DISPLAY_COLUMN, direction: "ASC" }],
        }],
    });
}

/** Resolve selector columns through NoteTypeService and create a new standard Base. */
export class SelectorBaseService {
    constructor(private app: App, private settings: TypedNoteWorkflowsSettings, private noteTypes: NoteTypeService) {}

    defaultFilename(noteTypeName: string): string {
        return `selector.${sanitizeFilename(noteTypeName.replace(/\//g, "-"))}.base`;
    }

    async columns(noteTypeName: string): Promise<SelectorColumn[]> {
        const info = await this.noteTypes.getNoteTypePropertyInfo(noteTypeName);
        if (!info) throw new Error(`Schema unavailable: ${noteTypeName}`);
        return selectorColumns(info.properties);
    }

    destination(options: SelectorBaseOptions): string {
        const name = options.filename.trim();
        if (!name || name === "." || name === ".." || name.toLowerCase() === ".base") {
            throw new Error("Enter a filename for the selector base.");
        }
        const filename = /\.base$/i.test(name) ? name.replace(/\.base$/i, ".base") : `${name}.base`;
        return validateNewVaultFilePath(this.app, options.folder.trim(), filename);
    }

    bindingSettings(options: SelectorBaseOptions): string {
        return stringifyYaml({
            baseFile: this.destination(options),
            viewName: SELECTOR_VIEW_NAME,
            displayColumn: SELECTOR_DISPLAY_COLUMN,
        });
    }

    async create(options: SelectorBaseOptions): Promise<TFile> {
        options = { ...options, columns: options.columns.map(column => ({ ...column })) };
        // Recheck the schema before writing; a removed column must not silently survive.
        const available = new Set((await this.columns(options.noteTypeName)).map(column => column.id));
        for (const column of options.columns) {
            if (column.enabled && !available.has(column.id)) {
                throw new Error(`Schema column no longer available: ${column.label}. Select the file type again to refresh its columns.`);
            }
        }
        const path = this.destination(options);
        const instructions = this.bindingSettings(options).trimEnd().split("\n").map(line => `# ${line}`).join("\n");
        const content = `# File / MultiFile selector options:\n${instructions}\n` +
            generateSelectorBase(options, this.noteTypes.getNoteTypePropertyName(), this.settings.propertyNames.title);
        await ensureFolderExists(this.app, path.slice(0, Math.max(0, path.lastIndexOf("/"))));
        // create rejects both existing destinations and collisions introduced during folder creation.
        return this.app.vault.create(path, content);
    }
}
