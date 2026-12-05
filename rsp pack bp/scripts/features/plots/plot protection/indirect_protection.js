
import { getFlag } from "../flags/registry.js";
import { getPlotGroup } from "../registry.js";
import {Player, system, world} from "@minecraft/server";
import { PLOT_CONFIG } from "../config.js";
import { getPlotAt, isPlotRegistryReady } from "../registry.js";
import { canBuild, denialReason, canHandleItem } from "../permissions.js";
import { notifyDenial } from "./protection.js";

function groupAt(location, dimensionId) {
    if (!isPlotRegistryReady()) return undefined;

    const plot = getPlotAt(location, dimensionId);

    return plot.cell?.generated ? plot.group?.id : undefined;
}

function sourceGroup(source, dimensionId) {
    try {
        if (source?.isValid && source.dimension.id === dimensionId)
            return groupAt(source.location, dimensionId);
    } catch {
        /* Source may already have been removed. */
    }
}

world.beforeEvents.explosion.subscribe(event => {
    if (event.dimension.id !== PLOT_CONFIG.dimension) return;

    const group = sourceGroup(event.source, event.dimension.id);

    event.setImpactedBlocks(group === undefined || getFlag(getPlotGroup(group), "explosion") === false ? [] :
        event.getImpactedBlocks().filter(block =>
            groupAt(block.location, event.dimension.id) === group));
});

function attackerOf(source) {
    const direct = source.damagingEntity;

    if (direct?.typeId === "minecraft:player") return direct;

    try {
        const projectile = source.damagingProjectile ?? direct;
        const owner = projectile?.getComponent("minecraft:projectile")?.owner;

        if (owner?.typeId === "minecraft:player") return owner;
    } catch {
        /* Projectile may no longer exist. */
    }
}

if (world.beforeEvents.entityHurt) {
    world.beforeEvents.entityHurt.subscribe(event => {
        const target = event.hurtEntity;
        const dimensionId = target.dimension.id;

        if (dimensionId !== PLOT_CONFIG.dimension) return;

        const source = event.damageSource;

        if (
            source.cause === "entityExplosion" ||
            source.cause === "blockExplosion"
        ) {
            const group = sourceGroup(
                source.damagingEntity,
                dimensionId
            );

            if (
                group === undefined ||
                groupAt(target.location, dimensionId) !== group
            ) {
                event.cancel = true;
            }

            return;
        }

        if (target.typeId === "minecraft:player") return;

        const attacker = attackerOf(source);

        if (attacker) {
            const reason = denialReason(
                attacker,
                target.location,
                dimensionId,
                "damage"
            );

            if (reason) {
                event.cancel = true;
                notifyDenial(attacker, reason);
            }
        } else if (
            source.damagingProjectile ||
            source.cause === "projectile"
        ) {
            // Unattributed projectiles must not cross plot boundaries.
            const group = sourceGroup(
                source.damagingEntity,
                dimensionId
            );

            if (
                group === undefined ||
                groupAt(target.location, dimensionId) !== group
            ) {
                event.cancel = true;
            }
        }
    });
} else {
    console.warn(
        "[Plots] entityHurt before-event unavailable; entity damage protection inactive."
    );
}

// Intercept direct attacks, including entities that bypass entityHurt.
world.beforeEvents.playerItemAttackEntity.subscribe(event => {
    const target = event.target;

    if (target.typeId === "minecraft:player") return;

    const dimensionId = target.dimension.id;

    if (dimensionId !== PLOT_CONFIG.dimension) return;

    const reason = denialReason(
        event.player,
        target.location,
        dimensionId,
        "damage"
    );

    if (reason) {
        event.cancel = true;
        notifyDenial(event.player, reason);
    }
});

// Protect thrown tridents without blocking ordinary dropped items
// or sending messages.
world.beforeEvents.entityItemPickup.subscribe(event => {
    const player = event.entity;

    if (!(player instanceof Player)) return;

    const trident = event.item;

    if (!canHandleItem(player,player.location,player.dimension.id,"item-pickup") ||
        !canHandleItem(player,trident.location,trident.dimension.id,"item-pickup")) {
        event.cancel = true;
        return;
    }
    if (trident.typeId !== "minecraft:thrown_trident") return;

    if (!canBuild(player, trident.location, trident.dimension.id)) {
        event.cancel = true;
    }
});

world.afterEvents.entityItemDrop.subscribe(event => {
    const player = event.entity;

    if (!(player instanceof Player)) return;
    if (player.hasTag("nodrops")) return;

    if (canHandleItem(
        player,
        player.location,
        player.dimension.id,
        "item-drop"
    )) return;

    const items = Array.from(event.items);
    const selectedSlot = player.selectedSlotIndex;

    system.run(() => {
        try {
            if (!player.isValid) return;

            const container = player
                .getComponent("minecraft:inventory")?.container;

            if (!container) return;

            for (const item of items) {
                if (!item.isValid) continue;

                const stack = item
                    .getComponent("minecraft:item")?.itemStack;

                if (!stack) continue;

                const held = container.getItem(selectedSlot);

                if (!held) {
                    container.setItem(selectedSlot, stack);
                    item.remove();
                    continue;
                }

                if (
                    held.isStackableWith(stack) &&
                    held.amount + stack.amount <= held.maxAmount
                ) {
                    held.amount += stack.amount;
                    container.setItem(selectedSlot, held);
                    item.remove();
                    continue;
                }

                const remaining = container.addItem(stack);

                if (!remaining) {
                    item.remove();
                } else if (remaining.amount !== stack.amount) {
                    const replacement = item.dimension.spawnItem(
                        remaining,
                        item.location
                    );

                    item.remove();
                }
            }
        } catch (error) {
            console.error(`Failed to restore dropped item: ${error}`);
        }
    });
});
