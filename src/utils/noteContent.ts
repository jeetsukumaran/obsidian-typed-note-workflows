import { parseYaml } from "obsidian";

/** Split a Markdown note into parsed properties and its unchanged body. */
export function parseNoteContent(content: string): { properties: Record<string, unknown>; body: string } {
    const opening = /^\uFEFF?---[ \t]*\r?\n/.exec(content);
    if (!opening) return { properties: {}, body: content };
    const rest = content.slice(opening[0].length);
    const closing = /^(?:---|\.\.\.)[ \t]*\r?$/m.exec(rest);
    if (!closing) throw new Error("The YAML property block has no closing delimiter");
    const parsed: unknown = parseYaml(rest.slice(0, closing.index));
    if (parsed != null && (typeof parsed !== "object" || Array.isArray(parsed))) {
        throw new Error("The YAML property block must contain named properties");
    }
    const end = closing.index + closing[0].length;
    return {
        properties: (parsed ?? {}) as Record<string, unknown>,
        body: rest.slice(rest[end] === "\n" ? end + 1 : end),
    };
}
