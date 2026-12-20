# Typed Note Workflows

An Obsidian plugin for creating, navigating, and organizing typed notes. Requires Obsidian 1.13.0 or later.

Typed Note Workflows uses fileClass schemas to create and curate typed notes, including their filenames, locations, and properties. It supports [Fileclass](https://github.com/mdelobelle/fileclass), [Metadata Menu](https://github.com/mdelobelle/metadatamenu), and standalone schema files.

### Shared note creation

`plugin.createTypedNote(options)` is the creation operation used by the command palette and folder menus. It returns the resulting `TFile`, or `null` when cancelled. The native command uses the interactive editor by default; callers can supply `{ noteType, title, interactive: false }` to create through the same schema, property, body, naming, and validation machinery. `directory` supplies the native directory override.

[Note creation templates](#note-creation-templates) apply through this operation, including calls from other plugins. Templates render with the final properties and destination before the file is written.

An optional `confirmDestination(proposedPath)` callback returns the selected vault-relative `.md` path, or `null` to cancel before creating folders or files. The same save operation invokes this callback for interactive and supplied-input creation. The selected destination is validated and property links are rendered relative to it. Occupied destinations are never overwritten.

The caller manages its application-specific links and follow-up edits. Typed Note Workflows determines typed-note naming and creation. It does not search for notes by title or manage annotations and backlinks.

### Integration API

`plugin.api.version === 1` identifies the public integration contract, declared in `src/api.ts`. Consumers use `getNoteTypes()`, `getNoteTypePropertyName()`, and `prepareNote({ noteType, title })`; they do not read internal services or duplicate naming rules.

```typescript
const api = plugin.api;
if (api?.version !== 1) throw new Error("Unsupported Typed Note Workflows integration");
const prepared = await api.prepareNote({
    noteType: "Classifier--Subject",
    title: "Information theory",
});
const existing = app.vault.getFileByPath(prepared.path);
// A link-only operation uses prepared.path and never calls create().
const file = existing ?? await prepared.create();
```

Preparation uses the native schema defaults and naming rules and accepts an existing Markdown destination. It creates no files or folders, opens no dialogs, and does not render the creation body template. Invalid types, titles, or paths fail explicitly. Consumers may reuse an existing file at the prepared path without modifying its type or body.

`prepared.create()` uses the same `TypedNoteCreationService` as native commands, including property validation and creation templates. It retains the preparation's date, defaults, and destination, rechecks the schema, and rejects existing files or concurrent collisions. It never overwrites. Consumers should retain a preparation within an operation when several links refer to the same type and title. Incompatible API changes require a new version.

---

<details>
<summary><strong>Typed notes and properties</strong></summary>

A typed note is an ordinary Markdown note classified by a *note type*.
Each note type defines a schema for its note properties.
A typed note with note type `article` carries properties like `author`, `status`, and `rating`; a typed note with note type `project` carries `deadline`, `team`, and `priority`.

</details>

---

## Schema integrations

**Schema source** selects Automatic, Fileclass, Metadata Menu, or Standalone.
Automatic prefers an enabled Fileclass plugin, then Metadata Menu, then standalone
schema files. Explicit selection never silently switches to another integration.
Neither external plugin is required in standalone mode.

Typed Note Workflows reads the selected integration's class folder and note type property
alias. **Note types path** and **Note type property** override those values. Standalone mode
uses the configured folder (or **Fallback note types path**) and defaults to `fileClass`.
Class names include subfolders: `Classes/work/project.md` defines `work/project`.
Fileclass's public schema API supplies resolved properties when available and when
its folder matches the configured folder; otherwise Typed Note Workflows reads the
schema files directly.

The schema resolver includes inherited root properties, `excludes`, and both
Fileclass name-based and Metadata Menu ID-based `fieldsOrder` lists. Nested
children remain inside their parent objects; insertion never promotes them into
separate top-level properties. Fileclass insertion uses empty defaults (`{}` for
objects, `[]` for lists, and an empty string for scalar properties). Standalone and
Metadata Menu retain Typed Note Workflows' scalar defaults, including current dates,
false booleans, and null numbers.

For existing notes, property operations combine explicit classes with tag,
folder, and bookmark bindings. Fileclass's global class applies as a baseline;
Metadata Menu's global class applies when no other class supplies properties. The note type
property and the `tags` property used to bind classes are protected from cleanup.
Navigation and opening by note type recognize these bindings. Reshelving uses the
first explicit note type, otherwise the first contextual note type, then the global note type.

**Preset properties are not supported.** Typed Note Workflows neither reads nor inserts
Metadata Menu presets. Existing preset values remain ordinary note properties:
normal insertion preserves them, and cleanup follows the selected removal
policy. To retain shared properties as schema members, declare them in a class,
parent class, or applicable global class. Changing the schema source does not
edit another plugin's settings or migrate notes automatically.

A missing parent, malformed schema, inheritance cycle, stale Fileclass index,
or unavailable selected integration prevents schema-based deletion. Cleanup
preserves unknown properties, including empty ones, and reports the problem;
redesignation stops before writing. Metadata Menu's Dataview query bindings cannot
be evaluated for a proposed note state, so configured query bindings also prevent
removal and redesignation. Presets and Dataview inline properties are outside this
plugin's schema support.

Use one external schema manager at a time. Fileclass's author advises against
enabling Fileclass and Metadata Menu together; if both are enabled, automatic
selection consistently chooses Fileclass.

## Installation

When available in the community plugin directory:

1. In Obsidian, open **Settings → Community plugins → Browse**.
2. Search for **Typed Note Workflows** and install.
3. Enable the plugin.

**Manual installation:** download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/jeetsukumaran/obsidian-typed-note-workflows/releases/latest) and copy them to `.obsidian/plugins/typed-note-workflows/` inside your vault.

The directory above assumes the default `.obsidian` configuration directory.

---

## Data and privacy

Typed Note Workflows operates on files inside the current vault and saves its
configuration using Obsidian's plugin storage. It does not make network requests,
collect telemetry, or read files outside the vault. Fileclass and Metadata Menu
integrations read the enabled plugin's local API and settings. They are optional
and are never installed automatically.

Property edits use Obsidian's `processFrontMatter` API. Obsidian may reformat YAML
and remove YAML comments while preserving the note body. Preview bulk changes
before applying them.

## Note type definitions

The plugin reads note type schemas from a folder of Markdown notes. Each definition's **filename** is its note type name — `article.md` defines the `article` note type, `project.md` defines the `project` note type, and so on. The definition's **properties** contain the schema in the fileClass format shared by Fileclass and Metadata Menu. This format uses the key `fields` for property definitions:

```yaml
---
fields:
  - name: author
    type: Input
  - name: status
    type: Select
    options:
      valuesList:
        draft: ""
        published: ""
  - name: rating
    type: Number
---
```

The selected integration supplies this folder unless **Note types path** overrides it. Standalone mode reads the same file format without an external plugin.

---

## Commands

All commands are available from the Command Palette (`Ctrl/Cmd+P`).

Command labels begin with a scope so related actions group together:

| Scope | Actions |
|---|---|
| `Note file:` | Create a typed note, designate its type, update its name, and reshelve it. |
| `Note properties:` | Sort, insert missing, append missing, prepend missing, and clean the current note's properties. |
| `Vault:` | Bulk designate note types, update names, and curate typed note properties. |
| `Navigate:` | Open a typed note or move to the next or previous matching note. |
| `Note type:` | Create, clone, or rename a note type, copy property definitions, and create a Base. |
| `Workspace:` | Clean the workspace. |

### Note file: Create typed note

Select a note type to open a form containing its properties, including inherited properties and
nested objects. The configured title property is always available and must be filled
in before creation.

- **Text:** multiline editors, including the title. Free-text lists accept commas
  or new lines and save as YAML lists.
- **Dates and times:** native date, datetime, and time pickers, initially set to the
  current local date/time. Property-specific formats take precedence over Fileclass's
  date defaults for each property type; otherwise values use ISO format. Date-link options are
  respected.
- **Numbers, booleans, and choices:** numeric inputs, toggles, and schema-defined
  choice controls. Structured JSON/YAML values remain structured properties;
  objects and object lists with child definitions have nested forms.
- **File and media links:** searchable pickers follow Fileclass's Base view order,
  grouping, and display labels. Multi-file selections retain view order. Links
  use the vault's link preferences and the new note's final directory, without
  embedding media.

The live destination uses your **path mappings** and **filename mappings**, with
all entered properties available to templates. Enable **Override directory** and/or
**Override filename** to choose another destination. An empty directory override
means the vault root; the filename accepts an optional `.md` extension.
The directory override selects the final folder, including when a filename mapping
contains subdirectories. The filename override accepts only a filename and bypasses
the entire filename mapping, including its subdirectories.

Click **Create typed note** to write and open the note. When invoked from the command
palette, selected editor text becomes its body. If a [creation template](#note-creation-templates)
matches, its rendered body precedes the selected text, separated by a blank line.
When invoked from a folder's context menu, the body uses the matching template or
starts empty, and **Override directory** starts enabled for that folder.
Cancel creates nothing. Validation errors, write failures, and filename
collisions keep the form open with your entries intact.

Fileclass Base filters using `this` require a saved note and cannot see this form's
draft values. The picker explains this and offers **Show all files**. It also
falls back to all Markdown/media files when Bases is unavailable or the query
fails. Formula and lookup properties are displayed as calculated properties; their
schema provider computes them after creation. Metadata Menu Dataview choice
sources require a saved note, so the form allows manual value entry instead.

---

### Navigate: Next / previous typed note with matching note type

From any typed note, jumps to the next or previous note of the same note type, sorted by filename. Wraps around at the boundary unless wrap-around navigation is disabled in settings.

Use this to page through notes of a given note type, such as all your `book` notes or all your `project` notes.

---

### Navigate: Open typed note by type

Two-step picker: first choose a note type, then choose a matching typed note. The list is sorted by filename, newest-first by default when filenames carry date prefixes.

---

### File explorer context menu

Right-click a Markdown or Quarto note or a folder to open **Designate type ›**.
It shares a context-menu section with **Typed Note Workflows**, with no separator
between them. This top-level submenu lists every recognized note type, including types in nested
definition folders, from the configured standalone, FileClass, or Metadata Menu
source. The list refreshes each time you open the menu. It is disabled when no
types are available.

Choosing a type opens the designation workflow with that type preselected. On a
note, it targets only the clicked file and retains the property review and location
options. On a folder, it opens bulk designation scoped to that folder, with
recursion enabled, editable filters, and a checklist preview before changes are
applied. Cancelling either workflow leaves notes unchanged.

The separate **Typed Note Workflows** submenu retains these actions:

| Target | Actions |
|---|---|
| Markdown (`.md`) or Quarto (`.qmd`) note | **Note file:** commands: designate type, reshelve, and update name. All **Note properties:** commands: sort, insert missing, append missing, prepend missing, and clean, including every sort and cleanup variant. |
| Folder | **Note file: Create typed note**, **Bulk designate note type**, **Bulk update names**, **Bulk reshelve**, **Bulk curate typed note properties** |

File commands use the same labels as the Command Palette, grouped into **Note file**
and **Note properties** sections. Actions that change a note operate on the clicked
note, including when a different note is active or no note is open.

On a folder, **Note file: Create typed note** opens the creation form with that
folder selected as the directory override. You can edit the directory or turn off
the override to use your path mappings. Filename mappings still apply. Creation
starts with an empty body, even if another note has selected text.

Bulk folder actions open the bulk dialog with the clicked folder selected, recursion
enabled, and include/exclude filters available. **Bulk designate note type** previews
the matching files before designating their type and applying optional cleanup,
sorting, and reshelving.
**Bulk curate typed note properties** opens the curation dialog for the clicked
folder with standard property cleaning selected. **Bulk reshelve** opens the
same dialog with reshelving enabled and property operations disabled.
Both file and folder reshelving default
to applying filename rules; turn off renaming to preserve existing filenames.
Opening a scope or reshelve dialog makes no changes until it is submitted.

Note type definition files also offer **Rename note type** and **Copy properties
from…** within this submenu. Hosts without submenu support show the same actions
in a labeled section.

### Note file: Reshelve

Existing-note reshelving, name updates, and property operations skip files when
no note type can be resolved from their current properties or contextual bindings.
Skipped files retain their content, properties, filename, and folder; they do not
prompt for a title. Individual commands report the skipped path and reason.
Bulk curation and name updates include a skipped count and reason in their summary
and list the skipped paths in the developer console. Explicitly designating a
note type can still give an untyped file its first type.

Moves the active note to the folder determined by its current note type and path
rules. The dialog's **Rename file** option is enabled by default and also applies
the current filename rules. Turn it off to preserve the exact current filename.
The file extension is preserved in either mode.

When renaming is enabled and the configured title property is missing, null, or
blank, reshelving prompts for a title, prefilled with the current filename
without its extension. Accepting saves the title to that property and uses it in
the path and filename templates. Cancelling or submitting an empty value skips
reshelving that note. Preserving the filename does not prompt for or insert a
title; folder templates use the existing properties. This also applies to the
reshelve operation in **Vault: Bulk curate typed note properties**; any earlier
property operations remain applied.

Reshelving, filename renaming, and note type designation share title prompting,
path planning, collision checks, and move recovery. A failed move leaves properties
unchanged. If saving a prompted title fails after the move, the plugin attempts
to restore the original location and reports any restoration failure.

If the filename already encodes a date prefix (e.g. `20240315T0930--my-note.md`), that prefix is preserved unless a note property contains a more authoritative date (see *Date prefix source properties* in settings).

### Note file: Update name

Applies the current filename rules to the active note, keeping its current folder
and extension. If a filename mapping includes subdirectories, this command uses
only its final filename. The command uses the same note type, title, date precedence, and
filename templates as reshelving. Folder rules are not evaluated. A filename that
already matches the rules stays unchanged.

A missing, null, or blank title opens the same title prompt as reshelving.
Cancelling leaves the note unchanged. Existing destination files are never
overwritten. If saving an entered title fails, the command attempts to restore
the original filename.

### Vault: Bulk update names

Applies filename rules to Markdown (`.md`) and Quarto (`.qmd`) notes in a chosen
folder. **Directory**, **Recursive**, **Include pattern**, and **Exclude pattern**
work as in **Vault: Bulk curate typed note properties**. A blank directory selects
the vault root. Filters match the original vault-relative paths before any files
are renamed.

Click **Update names** to run. Each note stays in its current folder. The command
prompts for missing titles, skips notes whose title prompt is cancelled, and
continues after individual errors such as filename collisions. The final notice
reports renamed, unchanged, skipped, and failed files. Cancel the scope dialog
to leave all files unchanged.

### Note properties: Sort

Reorders the active note's properties using the default sort mode from settings (schema order or alphabetical). Equivalent to running *Note properties: Sort (schema order)* or *Note properties: Sort (alphabetical)* depending on your **Default property sort** setting.

**Place note type property first** is enabled by default, including for existing
installations. Every schema or alphabetical sort places the configured note type
property (`fileClass`, its integration alias, or your manual override) first when
present, then sorts the remaining properties. The type property does not need a
schema declaration. This applies to sort commands, sorted insertion, cleanup,
designation, bulk curation, and new-note creation. Sorting never adds a missing
type property or changes its value. Disable this setting to include the type
property in the ordinary sort order. Append, prepend, and **Do not sort** retain
their placement rules.

---

### Note properties: Sort (schema order)

Places the note type property first when enabled, then orders the remaining properties by the note type schema. Other properties not present in the schema are moved to the end in alphabetical order.

---

### Note properties: Sort (alphabetical)

Places the note type property first when enabled, then orders the remaining properties A–Z, regardless of schema.

---

### Note properties: Insert, append, or prepend missing

These four commands add absent properties to the active note using the note type schema's
defaults. Existing values are preserved,
including empty strings, nulls, false, zero, lists, and properties outside the schema.
A property is missing only when its key is absent.

| Command (after the `Typed Note Workflows:` prefix) | Property order |
|---|---|
| Note properties: Insert missing (alphabetical) | Places the note type property first when enabled, then sorts the remaining properties A–Z, including existing properties. |
| Note properties: Insert missing (schema order) | Places the note type property first when enabled, then sorts the remaining properties by schema order, with extra properties alphabetically at the end. |
| Note properties: Append missing | Adds missing properties after the existing properties, preserving existing property order. |
| Note properties: Prepend missing | Adds missing properties before the existing properties, preserving existing property order. |

Append and prepend arrange the newly added properties in schema order. Schema order
accepts property names or legacy property IDs in `fieldsOrder`, including inherited root properties. These commands do not use the default sort setting.

Notes without an explicit note type can use contextual or global classes. Without an
applicable schema there are no properties to add, and schema sorting falls back to
alphabetical order. Presets never supply properties.
The two insert commands still sort when no properties are missing; append and prepend
leave the property order unchanged in that case.

### Note properties: Clean (interactive)

Opens a menu of cleanup actions for the active typed note. Each action is a predefined combination of three independent operations: adding properties missing from the schema, removing properties not present in the schema, and sorting the result.

| Action | Adds missing properties | Removes undefined properties | Sort |
|---|:---:|:---:|---|
| Sort alphabetical | — | — | A–Z |
| Sort following schema | — | — | Schema order |
| Ensure schema (default sort) | ✓ | — | From settings |
| Ensure schema (select sort…) | ✓ | — | Chosen interactively |
| Enforce schema (default sort) | ✓ | ✓ | From settings |
| Enforce schema (select sort…) | ✓ | ✓ | Chosen interactively |
| Custom… | Chosen interactively | Chosen interactively | Chosen interactively |

When an *enforce* action would delete properties that currently have values, the plugin shows a confirmation dialog listing exactly which properties and values would be lost before proceeding.

---

### Note properties: Clean (standard)

Non-interactive *ensure*: adds missing schema properties, preserves declared properties and non-empty extra properties, removes empty extra properties when the schema is complete, and uses the default sort from settings.

---

### Note properties: Clean (strict)

Non-interactive *enforce*: adds missing properties **and removes** any properties not defined in the note type schema, using the default sort from settings. Use with care — there is no confirmation dialog.

---

### Note type: Create Base

Generates an [Obsidian Bases](https://obsidian.md/bases) `.base` file listing notes of a chosen note type.

**Flow:**
1. Choose a note type from the suggester.
2. Review or edit the Base directory and filename (pre-filled from your Bases settings).
3. Click **Create**.

The defaults create `Bases/<note type>.base`, for example `Bases/article.base`.
Both destination templates accept `{{ NOTETYPE }}` and the resolved note type
property, such as `{{ fileClass }}` or `{{ _content_type }}`.

The generated Base (`.base` file) includes:

- A filter that selects all notes of the chosen note type.
- A **Title** column rendered as a clickable link using each note's title property.
- One column per schema property. Properties of type `File` (links to other notes) are rendered as titled links to the target note; all other properties are shown as raw property values.
- Optional **Date created** and **Date modified** columns (controlled by settings).
- Sentence-case display names for all columns (e.g. `workflow-effort` → `Workflow effort`), unless remapping is disabled.

If a `.base` file already exists at the target path, a collision dialog offers three options: **Replace** (overwrite), **Rename** (enter a new filename), or **Cancel**.

---

### Note type: Create new note type

Creates a Markdown definition in the configured note types folder and opens it.
The command works with FileClass and standalone schemas, including when no types
exist yet. The selected schema source supplies the folder unless **Note types path**
overrides it. Missing folders are created automatically.

Enter a unique name without `.md`; use `subfolder/name` for a nested type. Names
are preserved as entered, with surrounding whitespace removed. Existing files,
case-insensitive duplicates, and invalid paths are rejected without overwriting anything.

The dialog has two optional sections:

- **Create default fields** is enabled initially. It includes the ordered
  **Default field definitions** list from settings, initially `title` with type `Input`.
- **Copy fields from existing type** is disabled initially. Enabling it activates
  the **Existing type** selector. It copies that definition's own fields, options,
  and nested fields, with fresh IDs and updated parent references. It does not copy
  inherited fields, class bindings, or other class settings.

When both options are enabled, defaults come first. A copied root field with the
same name replaces its default in place; other copied fields follow in source
order. Turn both options off to create a blank schema with an empty fields list.
Errors keep the dialog open so you can correct the name or options and retry.

In settings, **Default field definitions** provides a name and type dropdown for
each field, plus **Add field**, delete, and move-up/move-down controls. An empty
list is allowed and remains empty after restarting. The types follow
[Fileclass's supported field inputs](https://mdelobelle.github.io/fileclass/fields/).
This editor defines names and types; configure choices, selector Bases, and other
advanced options in the created type definition.

### Note type: Clone

Creates a new note type (fileClass) as a copy of an existing one.

**Flow:**
1. Choose a source note type from the suggester.
2. A dialog opens showing the new note type's name (pre-filled as `<source>-copy`) and all properties from the source schema.
3. Edit the name — collisions with existing note type names are caught and flagged live.
4. In the property list, for each property:
   - **Uncheck** the checkbox to omit the property from the clone entirely.
   - **Edit the name input** to rename the property in the clone (leave blank to keep the source name).
   - **Drag the row** or use the **↑ / ↓ buttons** to reorder properties.
5. Click **Clone**.

The new fileClass note is created in the same folder as your other note type definitions (the Metadata Menu fileClass folder, or your configured Note types path). It is populated with only the properties you kept, under the names and in the order you specified. Each property receives a fresh unique ID so Metadata Menu can track it independently of the source note type. Property type, options, and nesting path are preserved from the source.

The new note type definition file opens automatically after creation.

> **Note:** The Metadata Menu public API covers property-value operations only and does not expose fileClass creation. The clone is written directly to the vault using the same `processFrontMatter` mechanism Metadata Menu itself uses to maintain fileClass definitions.

---

### Note type: Rename

**Typed Note Workflows: Note type: Rename** opens a dialog with a note type selector and a new
name. The active note's note type is selected initially. The command is also available
from **Typed Note Workflows → Rename note type** in a note type definition's
file-explorer context menu. Names must be unique,
including case-insensitive collisions, and omit `.md`. Include the relative
subfolder for nested names, such as `work/project`.

The command renames the schema note in the configured note types folder and scans
every Markdown file in the vault, including templates and schema notes. It
replaces exact occurrences of the old note type in the configured note type property,
preserving scalar values, lists, and legacy comma-separated declarations.
Child schemas' `extends` references and child-class selections in Metadata Menu
saved views are updated. Property definitions, property IDs,
unrelated properties, and note contents are retained. Existing note filenames
and directories stay unchanged; Obsidian updates links to the renamed schema
according to the vault's link-update preference.

Standalone, Fileclass, and Metadata Menu use the same schema-file migration.
When the selected integration manages that schema folder, the command also
updates declarations using its alias, its global class setting, and Properties
Menu query bindings' target class names. Existing implicit tag bindings are
preserved by adding the old class name to `tagNames`. Fileclass's implicit Base
view name is made explicit when necessary to keep the existing view accessible.
The last selected designation note type and exact anchored literal patterns in
Typed Note Workflows' filename, path, and creation-template mappings are updated and saved.

Custom regex patterns, templates, Base filters, Dataview queries, and scripts
can contain class names as executable expressions; these require manual review.
The command does not search and replace arbitrary text inside them.

The scan reads current file contents. Invalid properties or a name collision stops
the operation. A write failure triggers rollback of completed changes; concurrent
edits to affected properties stop the operation rather than being overwritten.
The dialog reports any files or settings that could not be restored. Cancel
before starting leaves the vault unchanged.

### Note type: Copy properties from…

Copies a selection of property definitions from one note type into another that already exists.

**Entry points:**
- **Command palette** — the active file must be a note type definition in your note types folder. It becomes the target.
- **File explorer right-click** — right-click any note type definition file and choose **Typed Note Workflows → Copy properties from…**. That file becomes the target.

**Flow:**
1. A source note type suggester opens (all note types except the target are listed).
2. A dialog shows all properties from the source, with:
   - Properties **new to the target** — checked by default (will be added).
   - Properties **already present in the target** — unchecked by default and marked with an <kbd>overwrite</kbd> badge. Check them to replace their existing definition.
   - Rename and reorder all included properties before confirming, as in the clone dialog.
3. Click **Copy**.

Merge behaviour in the target's properties:
- **New properties** are appended to `fields[]` and `fieldsOrder[]`.
- **Overwritten properties** replace their existing definition in place, preserving their position in `fieldsOrder[]` and their existing Metadata Menu property ID (so MM's index remains consistent).

A notice confirms how many properties were added and how many were overwritten.

---

### Note file: Designate type

Designates the active note's type using the configured note type property
(such as `fileClass`). The dialog provides these options:

| Option | Choices | Default |
|---|---|---|
| Update file location | Enable or disable automatic location changes. | Enabled |
| Auto-rename | Apply filename rules using the current title and the new note type. | Enabled |
| Auto-reshelve | Apply the new note type's folder rules. | Enabled |
| Add missing properties | Add absent properties using the complete applicable schema. | Enabled |
| Remove properties outside the new schema | Only if empty; even if not empty; never (preserve all properties). | Only if empty |
| Sort properties | Following schema; alphabetically; do not sort. | Following schema |
| New properties, when not sorting | Prepended or appended; retain existing property order. | Appended |

Rename and reshelve work independently. Turning off file-location changes keeps
both the current filename and folder. The file extension is preserved. Filename
and folder rules can still use the note's current title, dates, and other values
even if the property removal policy removes those properties.

Click **Review properties** to open the same schema-driven editor used when creating
a note. It shows the new note type's properties, inherited and contextual properties, and
extra properties retained by your removal policy. Existing values are prefilled from
the note's current contents. Only absent properties get defaults, including the
current date/time for new date/time properties. When **Add missing properties** is off,
new properties are displayed but are saved only if you edit them.

Retained legacy properties outside the applicable schema offer **Delete property**.
This removes the entire property on save, even when the removal policy is
**Never: preserve all properties**. A deleted property stays visible with **Undo deletion**,
which restores its draft value. The removal summary includes these selections;
cancelling the editor discards them. Clearing a value is separate and follows
the selected empty-property removal policy.

Schema-defined properties, protected schema-binding properties, and a title needed for
renaming cannot be explicitly deleted. If a changed destination makes a pending
deletion part of the applicable schema, undo that deletion before saving.

Untouched values retain their original types and contents, including nulls,
blanks, `false`, zero, lists, and nested data. Values incompatible with the new
schema and unresolved links are shown in a JSON editor so they remain visible
and editable. **Use schema input** explicitly replaces such a value with the new
property type's default and opens its typed control. Nested edits retain undeclared child
properties. File pickers use the saved note as their Base query context; unsaved
form edits are not visible to filters using `this`.

When auto-rename is enabled, the editor includes the configured title property. A
missing, null, or blank title is prefilled with the current filename without its
extension. An edited title is saved even if the new schema does not declare it
or automatic insertion is disabled. It follows the selected property-order policy.
Bulk designation continues to use the smaller title prompt and skips a note if
that prompt is cancelled.

The editor previews the destination and lists properties scheduled for removal.
Edited properties drive the filename and folder rules; properties required by a new
destination appear in the editor. Click **Designate note type** to apply the edit.
Cancel or close the editor to leave the note unchanged. Validation errors and
filename collisions keep the editor open with your entries intact.

The note type property is always set to the selected note type. Adding missing properties leaves
existing values intact, including empty values. Inherited properties and properties from
remaining contextual classes count as part of the schema. "Even if not empty"
deletes properties outside that schema even when they contain values. "Never: preserve all properties" retains existing
properties except those explicitly selected for deletion, while updating the note type property. Schema or alphabetical sorting places the note type property
first when enabled and orders the remaining properties accordingly; unsorted insertion arranges only new properties in schema
order at the selected end.

Click **Review properties** to save every option, including the selected note type, in
`data.json` under `noteTypeDesignation`. Existing preferences migrate automatically;
stored command IDs stay compatible with existing hotkeys. These choices are restored
after restarting Obsidian, even if you subsequently cancel the property editor. Cancelling the options
dialog discards its changes. If the
remembered note type is no longer available, the dialog selects the current note type
when available, otherwise the first available note type.

Designation replaces the explicit note type selection, including an existing list, with
the selected note type. Tag and bookmark bindings remain applicable, and global classes
follow the selected integration's rules. Folder bindings are evaluated at the destination; disabling location changes retains
the current folder's bindings. Tags that bind classes are preserved even when
not declared as schema properties. Neither tags nor external binding rules are
silently rewritten to force a note into only one class.

The command checks the destination before updating properties. A collision stops
the designation. The move must succeed before property removal begins. If the
property write fails or the note/schema changes during preparation, the command
attempts to restore the original location and reports any restoration failure.
Creation and single-note designation share `TypedNotePropertiesModal`, `TypedNotePropertyService`,
and `TypedNoteFilePickerModal`. Designation, reshelving, and vault curation use
`TypedNoteUpdateService` for planning and guarded relocation; property removal and
ordering stay in `NotePropertiesService`. Cleanup's interactive
preview applies only to the exact property values the user reviewed.

### Vault: Bulk designate note type

Designates the type of a scoped set of notes in one operation, with a per-file preview and selection step before anything is written.

**Step 1 — Configure**

- **Note type** — the note type value that will be written into the note type property of every matched file.

*Scope*
- **Directory** — vault-relative folder to operate on, with autocomplete. Leave blank for the vault root.
- **Recursive** — whether to include notes in subdirectories.

*Filters*
- **Include pattern** — regex that file paths must match (e.g. `^projects/`). Leave blank to include all.
- **Exclude pattern** — regex that file paths must not match (e.g. `^system/`). Leave blank to exclude none.

*After designation* (all default to on)
- **Clean properties** — standard (add missing, remove empty properties outside the schema) or strict (add missing, remove all properties outside the schema).
- **Sort properties** — schema order or alphabetical. When clean is also enabled, sorting is folded into the same pass.
- **Reshelve files** — move each file according to its new note type's path rules.
- **Rename files when reshelving** — apply current filename rules; enabled by
  default. Turn off to preserve current filenames and skip missing-title prompts.

Clean, sort, and reshelve default to **on**, with filename renaming enabled.
Disable any you don't need before clicking Preview.

**Step 2 — Preview**

A scrollable checklist shows every matched file. Files that already have a note type display it as `← current-note-type` so you can spot redesignations at a glance. All files are checked by default; use **Select all** / **Select none** or click individual checkboxes to refine the selection. The summary line updates live.

Clicking **Designate** commits the operation on the checked files only.

---

### Vault: Bulk curate typed note properties

Batch-applies any combination of property addition, purging, sorting, and reshelving
across Markdown (`.md`) and Quarto (`.qmd`) notes. A configuration dialog lets you
specify:

**Scope**

- **Directory** — vault-relative folder to operate on, with autocomplete. Leave blank for the vault root.
- **Recursive** — whether to include notes in subdirectories.

**Filters**

- **Include pattern** — regex that file paths must match (e.g. `^projects/`). Leave blank to include all.
- **Exclude pattern** — regex that file paths must not match (e.g. `^system/`). Leave blank to exclude none.

**Operations** (enable any combination)

- **Add missing schema properties** — insert absent properties using schema defaults,
  without replacing existing values. Enabled by default.
- **Purge properties outside schema** — **Never**, **Empty properties only (standard)**
  (the default), or **All properties (strict)**. Strict also removes populated properties
  outside the schema.
- **Purge all empty properties** — remove empty properties even when declared by the
  schema. Disabled by default. Protected properties are retained, and an incomplete
  schema prevents removal of unknown properties.
- **Sort properties** — schema order or alphabetical.
- **Reshelve files** — move each note according to its note type's path rules.
- **Rename files when reshelving** — apply current filename rules; enabled by
  default. Turn off to preserve current filenames and skip missing-title prompts.

Common configurations:

| Operation | Add missing schema properties | Purge properties outside schema | Purge all empty properties |
|---|---|---|---|
| Add only | On | Never | Off |
| Purge empty properties outside the schema only | Off | Empty properties only | Off |
| Purge all properties outside the schema only | Off | All properties | Off |
| Purge all empty properties, including schema properties | Off | Never | On |
| Standard clean (default) | On | Empty properties only | Off |
| Strict clean | On | All properties | Off |

Sorting and reshelving can be added to any configuration. For sorting alone,
turn off addition and both purge options. Leave reshelving off for properties-only
processing.

When addition and purging are combined, only originally absent properties receive
defaults, and empty schema defaults are omitted when **Purge all empty properties**
is enabled. Existing empty values are removed rather than replaced with defaults.
Nulls, blank strings, empty lists and objects, and lists containing only null or
blank values count as empty; `0` and `false` do not. The note-type property and
tags used to bind a schema are protected from purging.

Click **Run** to apply the selected operations. The final notice reports properties
added and purged, files sorted and reshelved, and any errors. Cancel leaves notes
unchanged.

---

### Workspace: Clean

Closes all open tabs except one and collapses the file explorer. A quick reset to a clean working state.

---

## Settings reference

Open **Settings → Typed Note Workflows** and select a subpage. Obsidian supplies the page navigation and includes the settings in its global settings search. Changes save as you edit.

### Note types

| Setting | Description | Default |
|---|---|---|
| **Schema source** | Automatic (Fileclass, then Metadata Menu, then standalone), or select a source explicitly. | Automatic |
| **Note types path** | Vault folder containing note type definitions. Each definition is a Markdown note. Leave empty to read from the selected integration. | *(auto)* |
| **Fallback note types path** | Standalone schema folder when no Note types path is set. | `system/schema/note-types` |
| **Default field definitions** | Ordered names and field types offered by **Create new note type**; add, delete, and reorder entries in settings. | `title` (`Input`) |

### Properties

| Setting | Description | Default |
|---|---|---|
| **Note type property** | Property that records the note type. Read from the selected integration; standalone defaults to `fileClass`. | *(auto)* |
| **Title property** | Property used as the human-readable title of a note. Referenced as `{{ title }}` in path, filename, and creation templates. | `title` |
| **Default property sort** | Sort order used by *Note properties: Sort* and the non-interactive clean commands. | Schema order |
| **Place note type property first** | Places the configured note type property first in every schema or alphabetical sort, including new-note creation. | On |
| **Date format** | Moment.js format string for date properties written into new notes. | `YYYY-MM-DDTHH:mm` |

### Navigation

| Setting | Description | Default |
|---|---|---|
| **Wrap around navigation** | When navigating past the last note of a note type, wrap to the first (and vice versa). | On |
| **Typed note list sort direction** | Order for note lists in *Navigate: Open typed note by type* and navigation. Descending puts the most recent date-prefixed filenames first. | Descending |

### Bases

Pre-filled defaults for the *Note type: Create Base* command's dialog, overridable at creation time.

| Setting | Description | Default |
|---|---|---|
| **Base directory** | Vault folder for new `.base` files. Use `{{ NOTETYPE }}` to insert the note type name. Leave blank for vault root. | `Bases/` |
| **Base filename** | Filename template for new Base files. | `{{ NOTETYPE }}.base` |
| **Remap property names to display names** | Automatically convert schema property names to sentence-case column headers in Bases. | On |
| **Include "date created" column** | Add a `file.ctime` column to new Bases, with configurable display name. | On / `Date file created` |
| **Include "date modified" column** | Add a `file.mtime` column to new Bases, with configurable display name. | On / `Date file modified` |

### Files and folders

| Setting | Description | Default |
|---|---|---|
| **Maximum title length** | Maximum characters taken from the title property when constructing filenames. Longer titles are truncated at this limit. | `120` |
| **Date prefix source properties** | Properties checked (in order) for the date used in filename prefixes when reshelving. Falls back to file creation time. One property per line. | `date-indexed`, `date-created`, `created-date`, `created`, `date` |

#### Path mappings

Controls which vault folder a typed note is filed into, based on its note type value. Each mapping is a **[regex pattern, LiquidJS template]** pair. The first pattern that matches the note type value wins.

Regex capture groups are available as `$1`, `$2`, etc. All properties are available as template variables.

`{{ NOTETYPE }}` inserts the current note type in every template context: path
mappings, filename mappings, Base directory and filename templates, and note
creation bodies. It uses the selected schema source and any manual **Note type
property** override, so templates keep working when the property name changes.
The actual property remains available too, for example `{{ fileClass }}` or
`{{ _content_type }}`. `NOTETYPE` is reserved at the top level and does not add
a property to the note.

**Examples**

| Pattern | Template | Result for an `article` note |
|---|---|---|
| `^(.+)$` | `content/$1` | `content/article` |
| `^(.+)$` | `{% if section %}{{ section }}/{% endif %}$1` | `projects/article` (when `section: projects`) |

Mappings can be reordered by drag-and-drop. The default maps every note type to `content/<note-type>`.

#### Filename mappings

Controls how typed notes are named, based on their note type. Same **[regex pattern, LiquidJS template]** structure as path mappings. `{{ date }}` expands to a `YYYYMMDDTHHmm` timestamp; all properties are available as variables.

A filename template can include relative subdirectories separated by `/`, such as
`articles/{{ title }}`. During creation and reshelving with renaming enabled, these
subdirectories are appended to the folder from the path mapping. The extension is
added to the final filename. Absolute paths, `.` and `..` components, empty path
components, backslashes, and invalid filename characters are rejected before writes.
An explicit directory override selects the final folder and ignores the mapped
subdirectories. **Update name** keeps the current folder and uses only the final
filename. Reshelving with renaming disabled bypasses filename mappings entirely.

For example, keep the path mapping `^(.+)$` → `Notes/$1` and add a filename
mapping for `^Literature--.+$`:

```liquid
{% assign ck = citation-key | default: "" | strip %}{% if ck != "" %}{{ ck | slice: 0, 1 | upcase }}/{{ ck }}--{% endif %}{{ title }}
```

For a `Literature--Digest` note titled `Example paper`, `citation-key: smith2024`
produces `Notes/Literature--Digest/S/smith2024--Example paper.md`. A missing, null,
empty, or whitespace-only key produces `Notes/Literature--Digest/Example paper.md`.
The exact property name is `citation-key`; other citation-key properties are not
used by this example.

**Examples**

| Pattern | Template | Result |
|---|---|---|
| `^.*$` | `{{ date }}--{{ title }}` | `20240315T0930--My Article` |
| `^book$` | `{{ date }}--{{ author \| default: "unknown" }}--{{ title }}` | `20240315T0930--Borges--Labyrinths` |
| `^log$` | `{{ date }}` | `20240315T0930` |

[LiquidJS expressions, filters, and control flow](https://liquidjs.com/tutorials/intro-to-liquid.html) are available:

```
{{ property }}                                        — property value
{{ property | default: "fallback" }}                  — fallback when property is absent
{% if property %}/{{ property }}{% endif %}              — include only when present
{% if flag %}archived/{% else %}live/{% endif %}   — conditional branch
{% if tag %}[{{ tag }}]{% endif %}                 — surround value in brackets
```

The default maps every note type to `{{ date }}--{{ title }}`.

Templates cannot load partials or layouts: `{% include %}`, `{% render %}`, and
`{% layout %}` are unavailable. Use inline template text or select a Markdown
template note through the creation-template settings.

### Note creation templates

**Settings → Typed Note Workflows → Note creation templates** maps note type
patterns to templates for new notes. Each row contains a regular expression in
the left column and a template in the right column. Select either:

- **Inline text:** enter Markdown directly in the multiline editor.
- **Markdown note in vault:** enter a vault-relative path such as
  `Templates/Article.md`, including `.md`. The plugin reads the note's current
  contents each time it creates a note. This path is literal; Liquid variables
  and capture groups apply to the note's contents, not its path.

Patterns match the selected **note type**, using the same first-match order as
filename mappings. For example, `^article$` matches `article`, `^work/` matches
types under `work/`, and `^.*$` supplies a final fallback. Drag rows or use their
arrow buttons to change priority. An empty inline template still matches and
prevents later rules from applying. The default list is empty. With no matching
rule, creation retains its usual body behavior.

Templates apply to the palette command, folder-menu creation, and
`plugin.createTypedNote(...)`. They do not run when another Obsidian command
creates a note, when an existing note is designated or reshelved, or when a
schema definition or Base is created.

#### Creation-template variables

Creation templates use the same [LiquidJS syntax](https://liquidjs.com/tutorials/intro-to-liquid.html)
as the other templates: outputs, filters, conditions, and loops. All form
properties are available directly by name and through `properties`. Values
retain their types, so booleans work in conditions and lists work in loops.
Missing variables render as empty text; `default` supplies a fallback. As in the
existing template engine, unknown filters are ignored.

| Variable | Meaning |
|---|---|
| `{{ NOTETYPE }}` | Selected note type, regardless of the configured note type property name. |
| `{{ title }}` | Full title from the configured title property, before filename sanitization or truncation. |
| `{{ filename }}` | Final filename including `.md`, such as `20261201T0930--Example.md`. |
| `{{ basename }}` | Final filename without `.md`. |
| `{{ path }}` | Final vault-relative file path, including the filename. |
| `{{ folder }}` | Final vault-relative folder, or an empty string at the vault root. |
| `{{ date }}` | The creation draft's date prefix in `YYYYMMDDTHHmm` format, including when the filename is overridden. |
| `{{ status }}` | A form property named `status`; any non-reserved property name works this way. |
| `{{ properties["property name"] }}` | A form property by its exact name, including spaces or names that collide with a reserved variable. |
| `$1`, `$2`, … | Capture groups from the matching regex, expanded before Liquid rendering. Unmatched groups become empty text. |

The listed metadata names and `properties` are reserved at the top level. For
example, `{{ path }}` always means the final destination; `{{ properties.path }}`
accesses a form property named `path`. `{{ properties["date"] }}` accesses a form
date property instead of the filename date prefix. `NOTETYPE` is available in
every template context. The destination variables and `properties` record in
this table are specific to creation templates.

Filename and folder overrides, including a destination selected by an
integration's confirmation callback, are reflected in these variables. File
properties contain links generated relative to that final destination. Property
values and selected text are inserted literally and are not evaluated again as
Liquid templates.

#### Creation-template examples

For an `^article$` mapping, enter this inline text or save it in a template note:

```liquid
# {{ title }}

Type: {{ NOTETYPE }}
File: {{ path }}
Author: {{ author | default: "Unknown" }}

## Summary

## Tags
{% for tag in properties.tags %}
- {{ tag }}
{% endfor %}
```

A template can also contain YAML frontmatter. Its properties are merged into
the generated frontmatter and sorted using the configured property order, with
the note type property first when enabled. Form
properties take precedence, including empty strings, false booleans, empty
lists, and the selected title and note type. Template-only properties are
added. Template frontmatter does not alter the destination or become input to
the template variables.

Use the Liquid `json` filter when inserting text into YAML to quote characters
such as colons, quotation marks, and newlines:

```liquid
---
aliases:
  - {{ title | json }}
origin: typed-note-workflows
---
# {{ title }}

## Notes
```

Selected editor text is appended after the rendered body with a blank-line
separator. Folder-menu and supplied-input creation do not copy editor
selections. Template notes are read without modification. Missing template
notes, invalid regular expressions, invalid Liquid syntax, and malformed YAML
stop creation before any destination folders or files are written. In the
interactive form, the error leaves entered values available for retry.

## Acknowledgements

Typed Note Workflows supports the fileClass schema format maintained by mdelobelle in [Fileclass](https://github.com/mdelobelle/fileclass) and [Metadata Menu](https://github.com/mdelobelle/metadatamenu), and uses [LiquidJS](https://liquidjs.com) for path, filename, Base, and note creation templates.

## License

[MIT](LICENSE). The release bundle includes the MIT license notices for LiquidJS
and obsidian-bases-adapter.
