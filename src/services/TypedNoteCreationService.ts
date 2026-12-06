import { App, stringifyYaml, TFile } from "obsidian";
import { PropertyDefinition, NoteTypePropertyInfo, TypedNoteWorkflowsSettings } from "../types";
import { sortEntries } from "../utils/helpers";
import { computeFilePath, ensureFolderExists, FilePathInfo, validateNewVaultFilePath } from "../utils/pathUtils";
import { TypedNoteProperty, TypedNotePropertyService } from "./TypedNotePropertyService";
import { NoteTypeService } from "./NoteTypeService";
import { renderNoteCreationTemplate } from "./NoteCreationTemplateService";
import type { PreparedTypedNote } from "../api";

export interface TypedNoteDraftOptions {
    noteType: string;
    title?: string;
    directory?: string;
    body?: string;
    confirmDestination?: (proposedPath: string) => Promise<string | null>;
}

/** Initialize the same schema-backed draft for native commands and integrations. */
export async function createTypedNoteDraft(app: App, settings: TypedNoteWorkflowsSettings, noteTypes: NoteTypeService,
    options: TypedNoteDraftOptions): Promise<TypedNoteCreationService> {
    const schema = await noteTypes.getNoteTypePropertyInfo(options.noteType);
    if (!schema) throw new Error(`Schema unavailable: ${options.noteType}`);
    const draft = new TypedNoteCreationService(app, settings, noteTypes, options.noteType, schema, options.body ?? "", options.confirmDestination);
    draft.folderOverride = options.directory;
    await draft.initialize();
    if (options.title !== undefined) {
        draft.properties.find(property => property.definition.name === settings.propertyNames.title)!.text = options.title;
    }
    return draft;
}

/** One creation draft owns property values, destination preview, and the final write. */
export class TypedNoteCreationService {
    properties: TypedNoteProperty[] = [];
    readonly propertyService: TypedNotePropertyService;
    folderOverride: string | undefined;
    filenameOverride: string | undefined;
    private createdAt = new Date();

    constructor(
        private app: App,
        private settings: TypedNoteWorkflowsSettings,
        private noteTypes: NoteTypeService,
        readonly noteTypeName: string,
        private schema: NoteTypePropertyInfo,
        private body: string,
        private confirmDestination?: (proposedPath: string) => Promise<string | null>
    ) {
        this.propertyService = new TypedNotePropertyService(app, [...schema.properties, ...schema.nestedProperties], property => noteTypes.getDateFormat(property), this.createdAt);
    }

    async initialize(): Promise<void> {
        const definitions = this.schema.properties.filter(property => property.name !== this.noteTypes.getNoteTypePropertyName());
        // The configured title is always available, including schemas which omit it.
        const title: PropertyDefinition = { name: this.settings.propertyNames.title, type: "Input" };
        const index = definitions.findIndex(property => property.name === title.name);
        if (index < 0) definitions.unshift(title);
        else definitions[index] = { ...definitions[index], type: "Input" };
        this.properties = await this.propertyService.makeProperties(definitions);
        const titleProperty = this.properties.find(property => property.definition.name === title.name);
        if (titleProperty) titleProperty.hint = "Required. Used by the filename rules.";
    }

    private propertyValues(sourcePath: string, validate: boolean): Record<string, unknown> {
        const values = this.propertyService.values(this.properties, sourcePath, validate);
        const title = values[this.settings.propertyNames.title];
        if (validate && (typeof title !== "string" || !title.trim())) throw new Error("Enter a title before creating the typed note.");
        values[this.settings.propertyNames.title] = typeof title === "string" ? title.trim() : "";
        return { ...values, [this.noteTypes.getNoteTypePropertyName()]: this.noteTypeName };
    }

    private async prepare(validate: boolean, allowExisting = false): Promise<{ path: FilePathInfo; properties: Record<string, unknown> }> {
        let sourcePath = "";
        // Links are generated relative to the final destination, including folder overrides.
        // Re-evaluate templates if they use link properties; reject a circular destination rule.
        for (let attempt = 0; attempt < 5; attempt++) {
            const properties = this.propertyValues(sourcePath, validate);
            const filename = this.filenameOverride?.trim();
            if (filename !== undefined && (!filename || /[/\\]/.test(filename))) throw new Error("Enter a filename without folders. Use the directory override for folders.");
            const path = await computeFilePath(this.settings, this.noteTypeName, properties[this.settings.propertyNames.title] as string,
                null, this.createdAt.getTime(), properties, {
                    folder: this.folderOverride?.trim(),
                    basename: filename?.replace(/\.md$/i, ""),
                });
            this.validatePath(path, allowExisting);
            if (sourcePath === path.fullPath) return { path, properties };
            sourcePath = path.fullPath;
        }
        throw new Error("The destination rules depend on links whose paths change with the destination. Override the directory and filename.");
    }

    private validatePath(path: FilePathInfo, allowExisting = false): void {
        if (!path.basename.trim() || path.basename === "." || path.basename === ".." || /[/\\]/.test(path.basename)) {
            throw new Error("The filename is empty or contains a folder separator.");
        }
        path.fullPath = validateNewVaultFilePath(this.app, path.folder, `${path.basename}.md`, allowExisting);
        path.folder = path.fullPath.slice(0, Math.max(0, path.fullPath.lastIndexOf("/")));
    }

    async preview(): Promise<FilePathInfo> { return (await this.prepare(false)).path; }

    /** Resolve existing or missing destinations without rendering bodies or writing files. */
    async plan(): Promise<PreparedTypedNote> {
        const { path } = await this.prepare(true, true);
        // Keep the original clock and property defaults, and pin the destination for creation.
        this.folderOverride = path.folder;
        this.filenameOverride = `${path.basename}.md`;
        return Object.freeze({
            path: path.fullPath,
            create: async (): Promise<TFile> => {
                const file = await this.save();
                if (!file) throw new Error("Typed note creation was cancelled.");
                return file;
            },
        });
    }

    /** Render without writes so destination confirmation can run before creation. */
    private async render(allowExisting = false): Promise<{ path: FilePathInfo; content: string }> {
        const latest = await this.noteTypes.getNoteTypePropertyInfo(this.noteTypeName);
        if (!latest || JSON.stringify([latest.properties, latest.nestedProperties]) !== JSON.stringify([this.schema.properties, this.schema.nestedProperties])) {
            throw new Error("The note type schema changed while this form was open. Reopen the creation form to use its current properties.");
        }
        const { path, properties } = await this.prepare(true, allowExisting);
        const rendered = await renderNoteCreationTemplate(this.app, this.settings.creationTemplateMappings, this.noteTypeName,
            properties[this.settings.propertyNames.title] as string, path, properties, this.body);
        const ordered = Object.fromEntries(sortEntries(Object.entries(rendered.properties), this.schema.propertyOrder, this.settings.defaultPropertySort,
            this.settings.noteTypePropertyFirst ? this.noteTypes.getNoteTypePropertyName() : undefined));
        const content = `---\n${stringifyYaml(ordered).trimEnd()}\n---\n${rendered.body}`;
        return { path, content };
    }

    async save(): Promise<TFile | null> {
        if (this.confirmDestination) {
            const proposed = await this.render(true);
            const selected = await this.confirmDestination(proposed.path.fullPath);
            if (selected === null) return null;
            if (selected.startsWith("/") || !selected.endsWith(".md")) throw new Error("Choose a vault-relative Markdown destination ending in .md.");
            const slash = selected.lastIndexOf("/");
            this.folderOverride = slash < 0 ? "" : selected.slice(0, slash);
            this.filenameOverride = selected.slice(slash + 1);
        }
        const { path, content } = await this.render();
        await ensureFolderExists(this.app, path.folder);
        // vault.create also rejects a collision introduced after validation; never overwrite.
        return this.app.vault.create(path.fullPath, content);
    }
}
