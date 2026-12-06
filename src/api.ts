import type { TFile } from "obsidian";

/** Inputs shared by integrations; TNW determines all properties and naming rules. */
export interface TypedNoteRequest {
    noteType: string;
    title: string;
}

/** A destination prepared without writes, with creation bound to that destination. */
export interface PreparedTypedNote {
    readonly path: string;
    /** Create through the native draft. Reject existing files; never overwrite them. */
    create(): Promise<TFile>;
}

/** Public cross-plugin contract. Incompatible changes require a new version. */
export interface TypedNoteWorkflowsAPI {
    readonly version: 1;
    getNoteTypes(): string[];
    getNoteTypePropertyName(): string;
    prepareNote(request: TypedNoteRequest): Promise<PreparedTypedNote>;
}
