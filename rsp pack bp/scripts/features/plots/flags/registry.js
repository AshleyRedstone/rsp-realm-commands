const definitions = new Map();
export function registerFlag(id, definition) {
    if (definitions.has(id)) throw new Error(`Duplicate flag: ${id}`);
    definitions.set(id, Object.freeze(definition));
}
export const getFlagDefinition = id => definitions.get(id);
export const listFlags = () => [...definitions.keys()];
export function getFlag(group, id) {
    if (id === "server-plot") return !!group && group.owner_id === null;
    return group?.flags?.[id] ?? definitions.get(id)?.default;
}
export function parseFlag(id, raw) {
    const def = definitions.get(id);
    if (!def || typeof raw !== "string") throw new Error("Invalid flag value");
    if (def.type === "boolean" && /^(true|false)$/.test(raw)) return raw === "true";
    if (def.type === "list") {
        const values = raw.split(",").map(v => v.trim().toLowerCase()).map(v => v.startsWith("#") || v.includes(":") ? v : `minecraft:${v}`);
        if (values.length <= 128 && values.every(v => /^(#[a-z_]+|[a-z0-9_]+:[a-z0-9_]+)$/.test(v))) return [...new Set(values)];
    }
    throw new Error("Invalid flag value");
}
for (const id of ["use", "break", "place"]) registerFlag(id, {type:"list", default:Object.freeze([])});
registerFlag("explosion", {type:"boolean", default:true});

for (const id of ["item-drop","item-pickup"]) registerFlag(id,{type:"boolean",default:true});
registerFlag("server-plot",{type:"boolean",default:false,readOnly:true});
