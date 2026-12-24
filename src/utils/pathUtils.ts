import { App, normalizePath, TFile, TFolder } from "obsidian";
import { Liquid } from "liquidjs";
import { TypedNoteWorkflowsSettings } from "../types";
import { sanitizeFilename } from "./helpers";

const DATE_PREFIX_REGEX = /^(\d{8}T\d{4})--/;

// ─── Liquid engine ─────────────────────────────────────────────────────────────

/**
 * Shared LiquidJS engine used by path, filename, Base, and note creation templates.
 *
 * Options:
 *   strictVariables: false → undefined context keys resolve to '' rather than
 *                            throwing, which is the right behaviour for optional
 *                            properties.
 *   strictFilters:   false → unknown filter names are silently ignored so a
 *                            mis-typed filter in user settings doesn't crash the
 *                            plugin.
 */
const liquidEngine = new Liquid({
    strictVariables: false,
    strictFilters: false,
    // Templates are supplied by the plugin. Disable filesystem and URL loading.
    templates: {},
});

// ─── Types ────────────────────────────────────────────────────────────────────

/**
 * Result of computing file path information.
 */
export interface FilePathInfo {
    /** Full path including folder and extension */
    fullPath: string;
    /** Just the folder path */
    folder: string;
    /** Basename without extension */
    basename: string;
    /** Date prefix (YYYYMMDDTHHmm) */
    datePrefix: string;
}

/** Existing path components that should bypass the corresponding mapping rules. */
interface FilePathOverrides {
    folder?: string;
    basename?: string;
    extension?: string;
}

/**
 * Template context passed to LiquidJS.  Values are kept at their native JS
 * types so that LiquidJS truthiness (nil/false → falsy, everything else →
 * truthy) aligns with YAML booleans parsed by Obsidian.  The reserved `date`
 * key holds the YYYYMMDDTHHmm date-prefix string.
 */
export type TemplateContext = Record<string, unknown>;

// ─── Template engine ──────────────────────────────────────────────────────────

/**
 * Expand a LiquidJS template string using the provided context.
 *
 * LiquidJS expressions, filters, and control flow are available. File-loading
 * tags (include, render, layout) are unavailable. Common patterns:
 *
 *   {{ title }}
 *   {{ role | default: "artifact" }}
 *   {% if section %}/{{ section }}{% endif %}{{ title }}
 *   {% if tag %}[{{ tag }}]{% endif %}
 *   {% if archived %}archived/{% else %}live/{% endif %}{{ date }}--{{ title }}
 *
 * `NOTETYPE` always contains the resolved note type, independently of the
 * property name used by the selected schema source. Other variables come from
 * the caller's context, including the original note type property.
 *
 * See https://liquidjs.com/tutorials/intro-to-liquid.html for full syntax.
 */
export async function expandTemplate(
    template: string,
    ctx: TemplateContext,
    noteType: string | null | undefined
): Promise<string> {
    const result: unknown = await liquidEngine.parseAndRender(template, { ...ctx, NOTETYPE: noteType ?? "" });
    if (typeof result !== "string") throw new Error("The template must render to text.");
    return result;
}

// ─── Path / filename helpers ──────────────────────────────────────────────────

/**
 * Determine destination folder based on note type and path mappings.
 *
 * Each mapping is `[regexPattern, liquidTemplate]`.  Regex capture groups are
 * expanded first (`$1`, `$2`, …), then the result is processed as a LiquidJS
 * template with the full properties context.
 */
export async function getDestinationFolder(
    noteTypeValue: string | null | undefined,
    pathMappings: [string, string][],
    ctx: TemplateContext = {}
): Promise<string | null> {
    if (!noteTypeValue) return null;

    for (const [pattern, template] of pathMappings) {
        const match = noteTypeValue.match(new RegExp(pattern));
        if (match) {
            const withGroups = template.replace(/\$(\d+)/g, (_match: string, n: string) => match[parseInt(n)] || "");
            return expandTemplate(withGroups, ctx, noteTypeValue);
        }
    }
    return null;
}

/**
 * Generate a date prefix in YYYYMMDDTHHmm format.
 */
export function generateDatePrefix(date?: Date): string {
    const d = date || new Date();
    const pad = (n: number): string => String(n).padStart(2, "0");
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}`;
}

/**
 * Extract date prefix from an existing filename if present.
 */
export function extractDatePrefix(basename: string): string | null {
    const match = basename.match(DATE_PREFIX_REGEX);
    return match ? match[1] : null;
}

/**
 * Get filename template based on note type and filename mappings.
 * Falls back to the default date+title pattern.
 */
export function getFilenamePattern(
    noteTypeValue: string | null | undefined,
    filenameMappings: [string, string][]
): string {
    if (noteTypeValue) {
        for (const [pattern, template] of filenameMappings) {
            if (noteTypeValue.match(new RegExp(pattern))) return template;
        }
    }
    return "{{ date }}--{{ title }}";
}

/**
 * Build a relative filename path without its extension from a LiquidJS template.
 * `{{ date }}` expands to `datePrefix`; all other tokens expand via the context.
 */
export async function buildFilenameFromPattern(
    pattern: string,
    ctx: TemplateContext,
    datePrefix: string,
    maxTitleLength: number,
    noteType: string | null | undefined
): Promise<string> {
    const titleRaw = ctx["title"];
    const titleStr = typeof titleRaw === "string" ? titleRaw : "";
    const sanitizedTitle = titleStr
        ? sanitizeFilename(titleStr).slice(0, maxTitleLength)
        : "";
    const fullCtx: TemplateContext = {
        ...ctx,
        title: sanitizedTitle || "untitled",
        date: datePrefix,
    };

    const result = (await expandTemplate(pattern, fullCtx, noteType)).trim();
    return result || `${datePrefix}--untitled`;
}

// ─── Public entry point ───────────────────────────────────────────────────────

/**
 * Compute full file path info for a new or existing typed note.
 *
 * @param settings             Plugin settings
 * @param noteTypeValue        Note type property value
 * @param title                Note title
 * @param existingDatePrefix   Date prefix extracted from the existing filename (reshelve)
 * @param ctime                File creation timestamp in ms (reshelve fallback)
 * @param properties          Full properties record — all properties available in templates
 */
export async function computeFilePath(
    settings: TypedNoteWorkflowsSettings,
    noteTypeValue: string | null | undefined,
    title: string | null | undefined,
    existingDatePrefix?: string | null,
    ctime?: number,
    properties: Record<string, unknown> = {},
    overrides: FilePathOverrides = {}
): Promise<FilePathInfo> {
    // Preserve native JS types so that LiquidJS truthiness aligns with YAML
    // booleans (boolean false → falsy, nil → falsy, everything else → truthy).
    const ctx: TemplateContext = { ...properties };
    if (title != null) ctx["title"] = title;

    const baseFolder = overrides.folder ?? (await getDestinationFolder(noteTypeValue, settings.pathMappings, ctx)) ?? "";

    const datePrefix =
        existingDatePrefix ||
        (ctime ? generateDatePrefix(new Date(ctime)) : null) ||
        generateDatePrefix();

    const relativeFilename = overrides.basename ?? await buildFilenameFromPattern(
        getFilenamePattern(noteTypeValue, settings.filenameMappings),
        ctx,
        datePrefix,
        settings.maxTitleLength,
        noteTypeValue
    );

    const extension = overrides.extension ?? "md";
    // Only mapping templates accept subpaths. An explicit basename bypasses the
    // mapping, while an explicit folder selects the final directory unchanged.
    const parts = overrides.basename === undefined
        ? splitVaultRelativePath(`${relativeFilename}.${extension}`)
        : [`${relativeFilename}.${extension}`];
    const filename = parts.pop()!;
    const basename = filename.slice(0, -(extension.length + 1));
    if (!basename || basename === "." || basename === "..") {
        throw new Error("Filename mappings must end with a filename, not a folder separator, '.' or '..'.");
    }
    const folder = overrides.folder ?? [baseFolder.replace(/\/+$/, ""), ...parts].filter(Boolean).join("/");
    const fullPath = folder ? `${folder}/${filename}` : filename;

    return { fullPath, folder, basename, datePrefix };
}

/** Compute an existing note's path, independently applying rename and folder rules. */
export async function computeExistingFilePath(
    file: TFile,
    settings: TypedNoteWorkflowsSettings,
    noteTypeProperty: string,
    properties: Record<string, unknown>,
    autoRename: boolean = true,
    autoReshelve: boolean = true
): Promise<FilePathInfo> {
    const propertiesDate = resolveDateFromProperties(properties, settings.titlePrefixDateProperties);
    return computeFilePath(
        settings,
        properties[noteTypeProperty] as string | undefined,
        properties[settings.propertyNames.title] as string | undefined,
        propertiesDate !== null ? null : extractDatePrefix(file.basename),
        propertiesDate ?? file.stat.ctime,
        properties,
        {
            folder: autoReshelve ? undefined : file.path.slice(0, Math.max(0, file.path.lastIndexOf("/"))),
            basename: autoRename ? undefined : file.basename,
            extension: file.extension,
        }
    );
}

/** Resolve the first valid date using the configured property precedence. */
function resolveDateFromProperties(
    properties: Record<string, unknown>,
    propertyNames: string[]
): number | null {
    for (const prop of propertyNames) {
        const value = properties[prop];
        if (value instanceof Date) {
            const timestamp = value.getTime();
            if (!isNaN(timestamp)) return timestamp;
        } else if (typeof value === "number" && !isNaN(value)) {
            return value;
        } else if (typeof value === "string" && value.trim()) {
            const timestamp = Date.parse(value.trim());
            if (!isNaN(timestamp)) return timestamp;
        }
    }
    return null;
}

// ─── Folder creation ──────────────────────────────────────────────────────────

/** Validate path components before normalization can conceal an invalid subpath. */
function splitVaultRelativePath(path: string): string[] {
    const parts = path.split("/");
    if (parts.some(part => !part || part === "." || part === ".." || /[\\:*?"<>|]/.test(part) ||
        [...part].some(character => character.charCodeAt(0) < 32) || part.endsWith(".") || part.endsWith(" "))) {
        throw new Error("Use a vault-relative path with valid folder and file names; '.' and '..' are not allowed.");
    }
    return parts;
}

/** Validate a new vault file destination before creating any folders or files. */
export function validateNewVaultFilePath(app: App, folder: string, filename: string, allowExisting = false): string {
    if (!filename.trim() || filename === "." || filename === ".." || /[/\\]/.test(filename)) {
        throw new Error("Enter a filename without folders. Use the directory field for folders.");
    }
    folder = folder.replace(/\/+$/, "");
    const fullPath = folder ? `${folder}/${filename}` : filename;
    const parts = splitVaultRelativePath(fullPath);
    const normalized = normalizePath(fullPath);
    const destination = app.vault.getAbstractFileByPath(normalized);
    if (destination && !(allowExisting && destination instanceof TFile)) throw new Error(`File already exists: ${normalized}`);
    let parent = "";
    for (const part of parts.slice(0, -1)) {
        parent = parent ? `${parent}/${part}` : part;
        const existing = app.vault.getAbstractFileByPath(parent);
        if (existing && !(existing instanceof TFolder)) throw new Error(`A file blocks the directory: ${parent}`);
    }
    return normalized;
}

/**
 * Ensure a folder exists, creating it and parent folders if necessary.
 */
export async function ensureFolderExists(app: App, folderPath: string): Promise<void> {
    if (!folderPath) return;
    if (app.vault.getAbstractFileByPath(folderPath)) return;

    const parts = folderPath.split("/");
    let currentPath = "";
    for (const part of parts) {
        currentPath = currentPath ? `${currentPath}/${part}` : part;
        if (!app.vault.getAbstractFileByPath(currentPath)) {
            await app.vault.createFolder(currentPath);
        }
    }
}
