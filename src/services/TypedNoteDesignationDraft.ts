import { App, TFile } from "obsidian";
import { NoteTypeDesignationOptions, TypedNoteWorkflowsSettings } from "../types";
import { FilePathInfo } from "../utils/pathUtils";
import { TypedNoteProperty, TypedNotePropertyService, propertyChanged, inferredProperty } from "./TypedNotePropertyService";
import { NotePropertiesService } from "./NotePropertiesService";
import { NoteTypeService } from "./NoteTypeService";
import { TypedNoteUpdateResult, TypedNoteUpdateService, PlannedTypedNoteUpdate } from "./TypedNoteUpdateService";

/** An editable designation snapshot; policy and file mutations remain in the update services. */
export class TypedNoteDesignationDraft {
    properties: TypedNoteProperty[] = [];
    readonly propertyService: TypedNotePropertyService;
    readonly noteTypeName: string;
    summary = "";
    private original: Record<string, unknown> = {};
    private sourcePath: string;
    private signature = "";
    private cachedProperties = new Map<string, TypedNoteProperty>();
    private propertySignatures = new Map<string, string>();
    private updates: TypedNoteUpdateService;
    private previewQueue: Promise<unknown> = Promise.resolve();

    constructor(app: App, private file: TFile, private settings: TypedNoteWorkflowsSettings,
        private noteTypes: NoteTypeService, private noteProperties: NotePropertiesService, private options: NoteTypeDesignationOptions) {
        this.sourcePath = file.path;
        this.noteTypeName = options.targetNoteType;
        this.propertyService = new TypedNotePropertyService(app, [], property => noteTypes.getDateFormat(property), new Date(), file.path);
        this.updates = new TypedNoteUpdateService(app, settings, noteTypes, noteProperties);
    }

    async initialize(): Promise<void> {
        this.original = await this.noteProperties.readProperties(this.file);
        this.signature = this.noteTypes.schemaSignature(this.file);
        const plan = await this.updates.planDesignation(this.file, this.options, this.original, () => ({}));
        await this.syncProperties(plan);
        const title = this.properties.find(property => property.definition.name === this.settings.propertyNames.title);
        const oldTitle = this.original[this.settings.propertyNames.title];
        if (title && this.requiresTitle() && (oldTitle == null || typeof oldTitle === "string" && !oldTitle.trim())) {
            title.text = this.file.basename;
            title.dirty = true;
            title.hint = "Required for renaming. Suggested from the current filename.";
        }
    }

    private requiresTitle(): boolean { return this.options.updateFileLocation && this.options.autoRename; }

    private deletedProperties(): Set<string> {
        return new Set([...this.cachedProperties.values()].filter(property => property.deleted).map(property => property.definition.name));
    }

    private editedValues(destination: string, validate: boolean): Record<string, unknown> {
        // Keep explicit edits even if a removal policy hides their properties in a later preview.
        const properties = [...this.cachedProperties.values()].filter(property => !property.deleted && (propertyChanged(property) ||
            (!property.initial && this.options.addMissingProperties && this.properties.includes(property))));
        const values = this.propertyService.values(properties, destination, validate);
        const editedTitle = values[this.settings.propertyNames.title];
        if (typeof editedTitle === "string") values[this.settings.propertyNames.title] = editedTitle.trim();
        const title = Object.prototype.hasOwnProperty.call(values, this.settings.propertyNames.title)
            ? values[this.settings.propertyNames.title] : this.original[this.settings.propertyNames.title];
        if (validate && this.requiresTitle() && (typeof title !== "string" || !title.trim())) {
            throw new Error("Enter a title before renaming the typed note.");
        }
        return values;
    }

    private async syncProperties(plan: PlannedTypedNoteUpdate): Promise<void> {
        const resolution = await this.noteTypes.resolveNoteSchema(this.file, plan.properties, plan.path.fullPath);
        if (!resolution.schemaComplete || !resolution.noteTypeInfo) throw new Error(resolution.issues.join("; ") || "No schema available");
        const schema = resolution.noteTypeInfo;
        this.propertyService.setDefinitions([...schema.properties, ...schema.nestedProperties]);
        const noteTypeProperty = this.noteTypes.getNoteTypePropertyName();
        const definitions = schema.properties.filter(property => property.name !== noteTypeProperty);
        for (const name of Object.keys(plan.properties)) {
            if (name !== noteTypeProperty && !definitions.some(property => property.name === name)) definitions.push(inferredProperty(name, plan.properties[name]));
        }
        // Keep pending deletions visible so the user can undo them before saving.
        for (const property of this.cachedProperties.values()) {
            if (property.deleted && !definitions.some(definition => definition.name === property.definition.name)) definitions.push(property.definition);
        }
        if (this.requiresTitle() && !definitions.some(property => property.name === this.settings.propertyNames.title)) {
            definitions.unshift({ name: this.settings.propertyNames.title, type: "Input" });
        }
        const next: TypedNoteProperty[] = [];
        let deletionOptionsChanged = false;
        for (const definition of definitions) {
            const childPath = definition.id ? `${definition.path ? definition.path + "____" : ""}${definition.id}` : undefined;
            const signature = JSON.stringify([definition, childPath ? schema.nestedProperties.filter(child =>
                child.path === childPath || child.path?.startsWith(childPath + "____")) : []]);
            let property = this.cachedProperties.get(definition.name);
            // Preserve a deleted property's draft value for undo. If the destination
            // changes its schema, adapt the editor only after deletion is undone.
            if (!property || (!property.deleted && this.propertySignatures.get(definition.name) !== signature)) {
                const dirty = property ? propertyChanged(property) : false;
                const values = property && dirty ? { ...this.original, ...this.propertyService.values([property], plan.path.fullPath, false) } : this.original;
                [property] = await this.propertyService.makeProperties([definition], values);
                property.dirty = dirty;
                if (!property.initial && !this.options.addMissingProperties) property.hint = "New property. Added only if you edit it; automatic insertion is disabled.";
                this.cachedProperties.set(definition.name, property);
                this.propertySignatures.set(definition.name, signature);
            }
            const canDelete = Object.prototype.hasOwnProperty.call(this.original, definition.name) &&
                this.noteProperties.canDeleteDesignationProperty(definition.name, resolution, this.options);
            if (property.canDelete !== canDelete) deletionOptionsChanged = true;
            property.canDelete = canDelete;
            next.push(property);
        }
        if (deletionOptionsChanged || next.length !== this.properties.length || next.some((property, index) => property !== this.properties[index])) this.properties = next;
        const removed = Object.keys(this.original).filter(key => !Object.prototype.hasOwnProperty.call(plan.properties, key));
        this.summary = removed.length ? `Properties to remove: ${removed.join(", ")}.` : "No existing properties will be removed.";
    }

    private assertSnapshot(): void {
        if (this.file.path !== this.sourcePath || this.signature !== this.noteTypes.schemaSignature(this.file)) {
            throw new Error("The note's path or schema changed while the form was open. Reopen the designation dialog.");
        }
    }

    private async prepare(validate: boolean): Promise<PlannedTypedNoteUpdate> {
        this.assertSnapshot();
        const plan = await this.updates.planDesignation(this.file, this.options, this.original,
            destination => this.editedValues(destination, validate), this.deletedProperties());
        return { ...plan, sourcePath: this.sourcePath, schemaSignature: this.signature };
    }

    preview(): Promise<FilePathInfo> {
        const preview = this.previewQueue.catch(() => undefined).then(async () => {
            const plan = await this.prepare(false);
            await this.syncProperties(plan);
            return plan.path;
        });
        this.previewQueue = preview;
        return preview;
    }

    async save(): Promise<TypedNoteUpdateResult> {
        await this.previewQueue.catch(() => undefined);
        const plan = await this.prepare(true);
        const properties = this.properties;
        await this.syncProperties(plan);
        const retainedDeletions = [...this.deletedProperties()].filter(name => Object.prototype.hasOwnProperty.call(plan.properties, name));
        if (retainedDeletions.length) {
            throw new Error(`Cannot delete properties required by the applicable schema or protected by the designation: ${retainedDeletions.join(", ")}. Undo their deletion before saving.`);
        }
        if (properties !== this.properties) throw new Error("The destination has additional properties. Review the updated form before designating the note type.");
        return this.updates.apply(this.file, plan);
    }
}
