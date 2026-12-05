const groups = {
    buttons: id => id.endsWith("_button"),
    levers: id => id === "lever",
    doors: id => id.endsWith("_door") || id === "wooden_door",
    trapdoors: id => id.endsWith("trapdoor"),
    fence_gates: id => id.endsWith("fence_gate"),
    containers: id => /^(chest|trapped_chest|barrel|hopper|dispenser|dropper|furnace|lit_furnace|blast_furnace|lit_blast_furnace|smoker|lit_smoker|undyed_shulker_box|shulker_box)$/.test(id) || id.endsWith("_shulker_box"),
    redstone: id => /^(lever|powered_repeater|unpowered_repeater|powered_comparator|unpowered_comparator|repeater|comparator|daylight_detector|daylight_detector_inverted)$/.test(id) || id.endsWith("_button"),
    signs: id => id.endsWith("_sign") || id === "standing_sign" || id === "wall_sign",
    beds: id => id === "bed" || id.endsWith("_bed"),
    workstations: id => /^(crafting_table|anvil|stonecutter|stonecutter_block|grindstone|smithing_table|loom|cartography_table|enchanting_table|brewing_stand)$/.test(id)
};
export function matchesBlock(values, typeId) {
    if (!Array.isArray(values) || !typeId) return false;
    return values.some(value => value === typeId || (typeof value === "string" && value.startsWith("#") && typeId.startsWith("minecraft:") && Object.hasOwn(groups,value.slice(1)) && groups[value.slice(1)](typeId.slice(10))));
}
