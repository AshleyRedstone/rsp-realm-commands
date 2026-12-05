
import { world, system, Player, GameMode } from "@minecraft/server";
import { PLOT_CONFIG } from "../config.js";

let spawningReplacement = false;

const replacementTag = "rsp:protected_trident";

world.afterEvents.entitySpawn.subscribe(event => {
    const entity = event.entity;

    if (entity.typeId !== "minecraft:thrown_trident") return;
    if (spawningReplacement || entity.hasTag(replacementTag)) return;
    if (entity.dimension.id !== PLOT_CONFIG.dimension) return;

    system.run(() => {
        if (!entity.isValid || entity.hasTag(replacementTag)) return;

        let replacement;

        try {
            const projectile = entity.getComponent("minecraft:projectile");
            const owner = projectile?.owner;

            if (!(owner instanceof Player)) return;
            if (owner.getGameMode() !== GameMode.Creative) return;

            const dimension = entity.dimension;

            if (dimension.id !== PLOT_CONFIG.dimension) return;

            const location = entity.location;
            const velocity = entity.getVelocity();
            const rotation = entity.getRotation();

            spawningReplacement = true;

            replacement = dimension.spawnEntity(
                "minecraft:thrown_trident",
                location
            );

            replacement.addTag(replacementTag);

            const component = replacement.getComponent(
                "minecraft:projectile"
            );

            if (!component) {
                throw new Error("Missing projectile component");
            }

            component.owner = owner;
            component.shoot(velocity);

            replacement.setRotation(rotation);

            entity.remove();
        } catch (error) {
            if (replacement?.isValid) {
                replacement.remove();
            }

            console.warn(`[Trident Protection] ${error}`);
        } finally {
            spawningReplacement = false;
        }
    });
});
