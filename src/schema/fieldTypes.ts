/** Authorable FileClass field types, also understood by standalone schemas.
 * Matches FileClass's src/schema/field.ts and documented input types.
 * Formula and Lookup are legacy definitions, not supported FileClass inputs.
 */
export const FIELD_TYPES: readonly string[] = [
    "Input", "MultiInput", "Number", "Boolean", "Select", "Cycle", "Multi",
    "Date", "DateTime", "Time", "Duration", "CycleDuration", "Location", "Icon", "Color",
    "File", "MultiFile", "Media", "MultiMedia", "Object", "ObjectList", "JSON", "YAML",
    "Canvas", "CanvasGroup", "CanvasGroupLink",
];
