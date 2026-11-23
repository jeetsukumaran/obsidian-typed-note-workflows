import { App, stringifyYaml, TFile } from "obsidian";
import { DefaultFieldDefinition, PropertyDefinition, TypedNoteWorkflowsSettings } from "../types";
import { FIELD_TYPES } from "../schema/fieldTypes";
import { orderProperties, stringList } from "../schema/definitions";
import { ensureFolderExists, validateNewVaultFilePath } from "../utils/pathUtils";
import { generatePropertyId } from "../utils/propertyUtils";
import { NoteTypeService } from "./NoteTypeService";
import { NotePropertiesService } from "./NotePropertiesService";

export interface CreateNoteTypeOptions {
    name: string;
    createDefaultFields: boolean;
    copyFrom: string | null;
}

/** Create a complete schema file in one write, using the selected schema source. */
export class NoteTypeCreationService {
    readonly folder: string;
    private source: TypedNoteWorkflowsSettings["schemaSource"];

    constructor(private app: App, private settings: TypedNoteWorkflowsSettings,
        private noteTypes: NoteTypeService, private noteProperties: NotePropertiesService) {
        this.folder = noteTypes.getNoteTypesPath();
        this.source = noteTypes.getSource();
    }

    validateName(name: string): string | null {
        try { this.destination(name); return null; }
        catch (error) { return error instanceof Error ? error.message : String(error); }
    }

    private destination(name: string): string {
        if (this.folder !== this.noteTypes.getNoteTypesPath() || this.source !== this.noteTypes.getSource()) {
            throw new Error("Schema source or folder changed. Reopen the creation dialog.");
        }
        this.noteTypes.getSchemaProviderForEdits(); // Reject an explicitly selected but unavailable integration.
        const error = this.noteTypes.validateNewName(name);
        if (error) throw new Error(error);
        const path = `${this.folder}/${name.trim()}.md`;
        const split = path.lastIndexOf("/");
        return validateNewVaultFilePath(this.app, path.slice(0, split), path.slice(split + 1));
    }

    async create(options: CreateNoteTypeOptions): Promise<TFile> {
        options = { ...options, name: options.name.trim() };
        const path = this.destination(options.name);
        const defaults = options.createDefaultFields ? this.settings.defaultFieldDefinitions.map(field => ({ ...field })) : [];
        let fields: PropertyDefinition[] = [];
        if (options.copyFrom !== null) {
            const sourceFile = this.noteTypes.getNoteTypeFile(options.copyFrom);
            if (!sourceFile) throw new Error(`Source note type no longer exists: ${options.copyFrom}`);
            // Copy the source's own declarations, not cached values or class bindings.
            const properties = await this.noteProperties.readProperties(sourceFile);
            fields = copyableFields(properties.fields);
            fields = [...orderProperties(fields.filter(field => !field.path), stringList(properties.fieldsOrder)),
                ...fields.filter(field => field.path)];
        }
        const generated = buildFields(defaults, fields);
        const content = `---\n${stringifyYaml({
            fields: generated,
            fieldsOrder: generated.filter(field => !field.path).map(field => field.name),
        }).trimEnd()}\n---\n`;
        this.destination(options.name);
        await ensureFolderExists(this.app, path.slice(0, path.lastIndexOf("/")));
        this.destination(options.name); // Recheck collisions and settings after asynchronous work.
        return this.app.vault.create(path, content);
    }
}

/** Keep all field metadata, but reject ambiguous IDs or broken nesting before copying. */
function copyableFields(value: unknown): PropertyDefinition[] {
    if (value === undefined) return [];
    if (!Array.isArray(value)) throw new Error("The source note type has an invalid fields list.");
    const fields: PropertyDefinition[] = [];
    const ids = new Map<string, PropertyDefinition>();
    const names = new Set<string>();
    for (const raw of value as unknown[]) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("The source contains an invalid field definition.");
        const field = raw as PropertyDefinition;
        if (typeof field.name !== "string" || !field.name.trim() ||
            (field.type !== undefined && typeof field.type !== "string") ||
            (field.id !== undefined && typeof field.id !== "string") ||
            (field.path !== undefined && typeof field.path !== "string")) throw new Error("The source contains an invalid field definition.");
        const key = JSON.stringify([field.path ?? "", field.name]);
        if (names.has(key) || (field.id && ids.has(field.id))) throw new Error("The source contains duplicate field names or IDs.");
        names.add(key);
        fields.push(field);
        if (field.id) ids.set(field.id, field);
    }
    for (const field of fields) {
        const ancestors = field.path?.split("____") ?? [];
        if (!field.path) continue;
        for (let index = 0; index < ancestors.length; index++) {
            const parent = ids.get(ancestors[index]);
            if (!parent || !["object", "objectlist"].includes((parent.type ?? "Input").toLowerCase()) ||
                (parent.path ?? "") !== ancestors.slice(0, index).join("____")) {
                throw new Error(`The source field "${field.name}" has an invalid parent path.`);
            }
        }
    }
    return fields;
}

function buildFields(defaults: DefaultFieldDefinition[], copied: PropertyDefinition[]): PropertyDefinition[] {
    const usedIds = new Set(copied.flatMap(field => field.id ? [field.id] : []));
    const nextId = () => { const id = generatePropertyId(usedIds); usedIds.add(id); return id; };
    const remappedIds = new Map(copied.filter(field => field.id).map(field => [field.id!, nextId()]));
    const fields: PropertyDefinition[] = [];
    const defaultNames = new Set<string>();
    for (const field of defaults) {
        const name = field.name.trim();
        if (!name || defaultNames.has(name) || !FIELD_TYPES.includes(field.type)) {
            throw new Error("Fix empty or duplicate default field names and unsupported types in settings, or turn off Create default fields.");
        }
        defaultNames.add(name);
        fields.push({ name, type: field.type, id: nextId(), path: "", options: {} });
    }
    for (const field of copied) {
        const incoming = { ...field, type: field.type || "Input", id: field.id ? remappedIds.get(field.id)! : nextId(),
            path: field.path ? field.path.split("____").map(id => remappedIds.get(id)!).join("____") : "",
            options: field.options ?? {} };
        const index = !field.path ? fields.findIndex(existing => !existing.path && existing.name === field.name) : -1;
        if (index < 0) fields.push(incoming);
        else fields[index] = incoming;
    }
    return fields;
}
