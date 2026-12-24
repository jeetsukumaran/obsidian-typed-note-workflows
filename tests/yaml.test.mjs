import assert from "node:assert/strict";
import test from "node:test";
import { parseYaml, stringifyYaml } from "./helpers/yaml.mjs";

test("YAML host double retains frontmatter scalars, timestamps, aliases, and merge keys", () => {
    const parsed = parseYaml(`defaults: &defaults
  enabled: false
  label: no
note:
  <<: *defaults
  created: 2024-01-02T03:04:05Z
  link: "[[Notes/Example]]"
  items: [0, null, "false"]
`);
    assert.deepEqual(parsed.note, { enabled: false, label: "no", created: new Date("2024-01-02T03:04:05Z"),
        link: "[[Notes/Example]]", items: [0, null, "false"] });
    assert.deepEqual(parseYaml(stringifyYaml(parsed)), parsed);
    assert.throws(() => parseYaml("broken: ["));
});
