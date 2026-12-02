import { App, TFile } from "obsidian";
import { TypedNoteWorkflowsSettings } from "../types";
import { expandTemplate, FilePathInfo } from "../utils/pathUtils";
import { parseNoteContent } from "../utils/noteContent";

/** Apply the first matching creation template before any destination is written. */
export async function renderNoteCreationTemplate(
    app: App,
    mappings: TypedNoteWorkflowsSettings["creationTemplateMappings"],
    noteType: string,
    title: string,
    path: FilePathInfo,
    properties: Record<string, unknown>,
    selection: string
): Promise<{ properties: Record<string, unknown>; body: string }> {
    for (const [index, [pattern, template]] of mappings.entries()) {
        try {
            const match = new RegExp(pattern).exec(noteType);
            if (!match) continue;
            let text = template.value;
            if (template.source === "file") {
                const templatePath = text.trim();
                if (!templatePath || templatePath.split("/").some(part => !part || part === "." || part === "..") || templatePath.includes("\\")) {
                    throw new Error("Use a vault-relative Markdown template path, such as Templates/Article.md.");
                }
                const file = app.vault.getAbstractFileByPath(templatePath);
                if (!(file instanceof TFile) || file.extension.toLowerCase() !== "md") {
                    throw new Error(`Markdown template note not found: ${templatePath}`);
                }
                text = await app.vault.read(file);
            } else if (template.source !== "inline") {
                throw new Error("Choose inline text or a Markdown note for the template source.");
            }
            const rendered = await expandTemplate(text.replace(/\$(\d+)/g, (_, n: string) => match[Number(n)] ?? ""), {
                ...properties,
                properties,
                "note-type": noteType,
                title,
                filename: `${path.basename}.md`,
                basename: path.basename,
                path: path.fullPath,
                folder: path.folder,
                date: path.datePrefix,
            });
            const parsed = parseNoteContent(rendered);
            const separator = !parsed.body || !selection || parsed.body.endsWith("\n\n") ? ""
                : parsed.body.endsWith("\n") ? "\n" : "\n\n";
            return {
                // Form values, including empty values, keep their schema types and identity.
                properties: { ...parsed.properties, ...properties },
                body: parsed.body + separator + selection,
            };
        } catch (error) {
            throw new Error(`Note creation template ${index + 1} (${pattern}): ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    return { properties, body: selection };
}
