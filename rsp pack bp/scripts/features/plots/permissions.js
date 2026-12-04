import { world } from "@minecraft/server";
import { PLOT_CONFIG } from "./config.js";
import * as registry from "./registry.js";

export function bypass(player) {
    return player.hasTag("plot_admin") && player.hasTag("plot_bypass");
}
export function roleFor(player, group) {
    const id = registry.getPlotPlayer(player.name)?.id;
    if (id === undefined || !group) return undefined;
    if (group.owner_id === id) return "owner";
    return group.members.find(m => m.player_id === id)?.role;
}
export function canBuild(player, location, dimensionId) {
    if (dimensionId !== PLOT_CONFIG.dimension || bypass(player)) return true;
    if (!registry.isPlotRegistryReady()) return false;
    const plot = registry.getPlotAt(location, dimensionId);
    if (plot.type !== "plot" || !plot.cell?.generated || !plot.group) return false;
    const role = roleFor(player, plot.group);
    if (role === "owner" || role === "trusted") return true;
    if (role !== "member") return false;
    return world.getAllPlayers().some(p => registry.getPlotPlayer(p.name)?.id === plot.group.owner_id);
}
