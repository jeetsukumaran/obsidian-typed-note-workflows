import { PropertyDefinition, NoteTypeDefinitionProperties } from "../types";

/** Strings used by fileClass names, exclusions, tags, and legacy list encodings. */
export function stringList(value: unknown): string[] {
    const values = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
    return [...new Set(values.filter((v): v is string | number | boolean =>
        typeof v === "string" || typeof v === "number" || typeof v === "boolean")
        .map(v => String(v).trim()).filter(Boolean))];
}

export interface ResolvedDefinition {
    properties: PropertyDefinition[];
    nestedProperties: PropertyDefinition[];
    issues: string[];
}

/** Resolve root properties without promoting nested children into note properties. */
export function resolveDefinition(
    name: string,
    read: (name: string) => NoteTypeDefinitionProperties | null,
    metadataMenu: boolean
): ResolvedDefinition {
    const issues: string[] = [];
    const chain: { name: string; properties: PropertyDefinition[]; excluded: Set<string> }[] = [];
    const seen = new Set<string>();
    const excluded = new Set<string>();
    let current = name;
    let order: string[] = [];
    while (current) {
        if (seen.has(current)) { issues.push(`Inheritance cycle at "${current}"`); break; }
        seen.add(current);
        const fm = read(current);
        if (!fm) { issues.push(`No property schema available for note type "${current}"`); break; }
        if (!chain.length) {
            order = stringList(fm.fieldsOrder);
            stringList(fm.excludes).forEach(key => excluded.add(key));
        }
        const properties: PropertyDefinition[] = [];
        if (fm.fields !== undefined && !Array.isArray(fm.fields)) {
            issues.push(`Invalid properties in note type "${current}"`);
        } else {
            for (const property of fm.fields ?? []) {
                if (!property || typeof property.name !== "string" || !property.name ||
                    (property.path !== undefined && typeof property.path !== "string")) {
                    issues.push(`Invalid property in note type "${current}"`);
                } else {
                    properties.push({ ...property, type: typeof property.type === "string" ? property.type : "Input" });
                }
            }
        }
        chain.push({ name: current, properties, excluded: new Set(excluded) });
        stringList(fm.excludes).forEach(key => excluded.add(key));
        if (fm.extends != null && typeof fm.extends !== "string") {
            issues.push(`Invalid parent of note type "${current}"`);
            break;
        }
        current = typeof fm.extends === "string" ? fm.extends.trim() : "";
    }
    const merged = new Map<string, PropertyDefinition>();
    for (const entry of metadataMenu ? chain : [...chain].reverse()) {
        for (const property of entry.properties) {
            const key = JSON.stringify([property.path ?? "", property.name]);
            if (!entry.excluded.has(property.name) && (!metadataMenu || !merged.has(key))) {
                merged.set(key, property);
            }
        }
    }
    const all = [...merged.values()];
    return {
        properties: orderProperties(all.filter(property => !property.path), order),
        nestedProperties: all.filter(property => !!property.path),
        issues,
    };
}

/** Accept FileClass names and legacy Metadata Menu IDs; retain unnamed neighbours. */
export function orderProperties(properties: PropertyDefinition[], order: string[]): PropertyDefinition[] {
    const names = new Set(properties.map(property => property.name));
    const ranks = new Map<string, number>();
    for (const entry of order) {
        const name = names.has(entry) ? entry : properties.find(property => property.id === entry)?.name;
        if (name && !ranks.has(name)) ranks.set(name, ranks.size);
    }
    let rank = -1;
    let tie = 0;
    return properties.map(property => {
        const known = ranks.get(property.name);
        if (known !== undefined) { rank = known; tie = 0; } else { tie++; }
        return { property, rank, tie };
    }).sort((a, b) => a.rank - b.rank || a.tie - b.tie).map(entry => entry.property);
}
