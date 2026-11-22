import { App, normalizePath, stringifyYaml, TFile, TFolder } from "obsidian";
import { PropertyDefinition, NoteTypePropertyInfo, TypedNoteWorkflowsSettings } from "../types";
import { sortEntries } from "../utils/helpers";
import { computeFilePath, ensureFolderExists, FilePathInfo } from "../utils/pathUtils";
import { TypedNoteProperty, TypedNotePropertyService } from "./TypedNotePropertyService";
import { NoteTypeService } from "./NoteTypeService";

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
        private body: string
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

    private async prepare(validate: boolean): Promise<{ path: FilePathInfo; properties: Record<string, unknown> }> {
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
            this.validatePath(path);
            if (sourcePath === path.fullPath) return { path, properties };
            sourcePath = path.fullPath;
        }
        throw new Error("The destination rules depend on links whose paths change with the destination. Override the directory and filename.");
    }

    private validatePath(path: FilePathInfo): void {
        if (!path.basename.trim() || path.basename === "." || path.basename === ".." || /[/\\]/.test(path.basename)) {
            throw new Error("The filename is empty or contains a folder separator.");
        }
        path.folder = path.folder.replace(/\/+$/, "");
        path.fullPath = path.folder ? `${path.folder}/${path.basename}.md` : `${path.basename}.md`;
        const parts = path.fullPath.split("/");
        if (parts.some(part => !part || part === "." || part === ".." || /[\\:*?"<>|]/.test(part) ||
            [...part].some(character => character.charCodeAt(0) < 32) || part.endsWith(".") || part.endsWith(" "))) {
            throw new Error("Use a vault-relative path with valid folder and file names; '.' and '..' are not allowed.");
        }
        path.fullPath = normalizePath(path.fullPath);
        path.folder = path.fullPath.slice(0, Math.max(0, path.fullPath.lastIndexOf("/")));
        if (this.app.vault.getAbstractFileByPath(path.fullPath)) throw new Error(`File already exists: ${path.fullPath}`);
        let parent = "";
        for (const part of path.folder.split("/").filter(Boolean)) {
            parent = parent ? `${parent}/${part}` : part;
            const existing = this.app.vault.getAbstractFileByPath(parent);
            if (existing && !(existing instanceof TFolder)) throw new Error(`A file blocks the directory: ${parent}`);
        }
    }

    async preview(): Promise<FilePathInfo> { return (await this.prepare(false)).path; }

    async save(): Promise<TFile> {
        const latest = await this.noteTypes.getNoteTypePropertyInfo(this.noteTypeName);
        if (!latest || JSON.stringify([latest.properties, latest.nestedProperties]) !== JSON.stringify([this.schema.properties, this.schema.nestedProperties])) {
            throw new Error("The note type schema changed while this form was open. Reopen the creation form to use its current properties.");
        }
        const { path, properties } = await this.prepare(true);
        const ordered = Object.fromEntries(sortEntries(Object.entries(properties), this.schema.propertyOrder, this.settings.defaultPropertySort));
        const content = `---\n${stringifyYaml(ordered).trimEnd()}\n---\n${this.body}`;
        await ensureFolderExists(this.app, path.folder);
        // vault.create also rejects a collision introduced after validation; never overwrite.
        return this.app.vault.create(path.fullPath, content);
    }
}
