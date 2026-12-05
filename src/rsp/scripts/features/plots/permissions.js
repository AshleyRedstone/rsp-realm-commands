import { getFlag } from "./flags/registry.js";
import { matchesBlock } from "./flags/block_groups.js";
import { world } from "@minecraft/server";
import { PLOT_CONFIG } from "./config.js";
import * as registry from "./registry.js";
export function bypass(player) {
    return player.hasTag("plot_admin") && player.hasTag("plot_bypass");
}
export function roleFor(player, group) {
    if (!group) return undefined;
    const id = registry.getPlotPlayer(player.name)?.id;
    if (group.owner_id != null && id === group.owner_id) return "owner";
    return group.memberRoles.get(id) ?? group.wildcard;
}
function generatedRoad(plot) {
    const xs = [plot.x], zs = [plot.z];
    if (plot.localX >= PLOT_CONFIG.plotSize) xs.push(plot.x+1);
    if (plot.localZ >= PLOT_CONFIG.plotSize) zs.push(plot.z+1);
    return xs.some(x => zs.some(z => registry.getPlotCell(x,z)?.generated));
}
// Undefined means allowed; otherwise return a translated denial reason.
export function denialReason(player, location, dimensionId, action = "build", blockType) {
    if (dimensionId !== PLOT_CONFIG.dimension || bypass(player)) return;
    if (!registry.isPlotRegistryReady()) return "unavailable";
    const plot = registry.getPlotAt(location, dimensionId);
    if (plot.type !== "plot") return generatedRoad(plot) ? `${action}_road` : "outside_generated";
    if (!plot.cell?.generated) return "outside_generated";
    if (!plot.group) return `${action}_unowned`;
    const role = roleFor(player, plot.group);
    if (role === "owner" || role === "trusted") return;
    if (role === "member" && action !== "worldedit") {
        const owner = registry.getOwnerName(plot.group.owner_id);
        if (plot.group.owner_id === null || world.getAllPlayers().some(p => p.name === owner)) return;
        return "owner_offline";
    }
    const flag = {destroy:"break",build:"place",interact:"use"}[action];
    if (role !== "denied" && role !== "member" && flag && matchesBlock(getFlag(plot.group,flag),blockType)) return;
    return `${action}_other`;
}
export function canBuild(player, location, dimensionId) {
    return !denialReason(player, location, dimensionId);
}
export function canWorldEdit(player, location, dimensionId) {
    return !denialReason(player, location, dimensionId, "worldedit");
}

export function canManage(player, group) {
    return !!group && (group.owner_id === null ? player.hasTag("plot_admin") : roleFor(player,group) === "owner");
}
export function canHandleItem(player, location, dimensionId, flag) {
    if (dimensionId !== PLOT_CONFIG.dimension || bypass(player)) return true;
    if (!registry.isPlotRegistryReady()) return false;
    const plot = registry.getPlotAt(location,dimensionId);
    if (!plot.group) return true; // Preserve existing road/unclaimed item behaviour.
    const role = roleFor(player,plot.group);
    if (role === "denied") return false;
    if (role === "owner" || role === "trusted") return true;
    if (role === "member" && (plot.group.owner_id === null || world.getAllPlayers().some(p=>p.name===registry.getOwnerName(plot.group.owner_id)))) return true;
    return getFlag(plot.group,flag) === true;
}
