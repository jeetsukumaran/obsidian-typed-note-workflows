/**
 * Generate a random alphanumeric property ID.
 *
 * Length 6 matches Metadata Menu's own convention (gives ~56 billion combos;
 * collision risk in any real vault is negligible).
 */
export function generatePropertyId(existing: ReadonlySet<string> = new Set()): string {
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    for (let attempt = 0; attempt < 100; attempt++) {
        let id = "";
        for (let i = 0; i < 6; i++) id += chars[Math.floor(Math.random() * chars.length)];
        if (!existing.has(id)) return id;
    }
    throw new Error("Could not generate a unique field ID. Try creating the note type again.");
}
