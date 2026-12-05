import { world, system } from "@minecraft/server";
import { denialReason, bypass, roleFor } from "../permissions.js";
import { getPlotAt, isPlotRegistryReady } from "../registry.js";
import { plotBounds } from "../geometry.js";
import { PLOT_CONFIG } from "../config.js";
import { plotMessage } from "../messages.js";
const notices = new Map();
function reject(event, location, dimensionId, action, blockType) {
    const reason = denialReason(event.player, location, dimensionId, action, blockType);
    if (!reason) return;
    event.cancel = true;
    notifyDenial(event.player, reason);
}
export function notifyDenial(player, reason) {
    if ((notices.get(player.id) ?? -100) + 20 > system.currentTick) return;
    notices.set(player.id, system.currentTick);
    system.run(() => { if (player.isValid) player.sendMessage(plotMessage(reason)); });
}
world.beforeEvents.playerBreakBlock.subscribe(e => reject(e, e.block.location, e.block.dimension.id, "destroy", e.block.typeId));
world.beforeEvents.playerPlaceBlock.subscribe(e => reject(e, e.block.location, e.block.dimension.id, "build", e.permutationToPlace?.type.id));
world.beforeEvents.playerInteractWithBlock.subscribe(e => reject(e, e.block.location, e.block.dimension.id, "interact", e.itemStack ? undefined : e.block.typeId));
world.beforeEvents.playerInteractWithEntity.subscribe(e => reject(e, e.target.location, e.target.dimension.id, "interact"));
world.afterEvents.playerLeave.subscribe(e => notices.delete(e.playerId));
system.runInterval(() => {
    if (!isPlotRegistryReady()) return;
    for (const player of world.getAllPlayers()) {
        if (bypass(player)) continue;
        const plot = getPlotAt(player.location, player.dimension.id);
        if (roleFor(player, plot.group) !== "denied") continue;
        const b = plotBounds(plot.x, plot.z);
        try {
            player.teleport({x:(b.minX+b.maxX+1)/2,y:PLOT_CONFIG.surfaceY+1,z:b.minZ-2.5}, {checkForBlocks:true});
            if ((notices.get(player.id) ?? -100) + 20 <= system.currentTick) {
                notices.set(player.id, system.currentTick);
                player.sendMessage(plotMessage("entry_denied"));
            }
        } catch (error) { console.warn(`[Plots] Denied entry teleport: ${error}`); }
    }
}, 5);
