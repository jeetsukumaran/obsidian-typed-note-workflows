import { parse, stringify } from "yaml";

// Model the YAML 1.2 scalars, timestamps, and merge keys used by Obsidian's
// frontmatter parser. The production plugin imports YAML functions from Obsidian.
const options = { customTags: ["timestamp", "binary", "omap", "pairs", "set"], merge: true };

export const parseYaml = text => parse(text, options);
export const stringifyYaml = value => stringify(value, options);
