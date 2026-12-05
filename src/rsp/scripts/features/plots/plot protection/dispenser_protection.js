import { world, system } from "@minecraft/server";
import { trackLiquid } from "./liquid_protection.js";

const CONFIG = {
    dimension: "minecraft:overworld",

    plotSize: 200,
    plotSpacing: 209,
    plotStart: 5,

    checkInterval: 5,
    activationWindow: 10,
    entityTolerance: 0.75
};

const DISPENSER_DIRECTIONS = {
    0: { x: 0, y: -1, z: 0 },
    1: { x: 0, y: 1, z: 0 },
    2: { x: 0, y: 0, z: -1 },
    3: { x: 0, y: 0, z: 1 },
    4: { x: -1, y: 0, z: 0 },
    5: { x: 1, y: 0, z: 0 }
};

const trackedDispensers = new Map();
const protectedOutputs = new Map();

function key(location) {
    return `${location.x},${location.y},${location.z}`;
}

function offset(location, direction) {
    return {
        x: location.x + direction.x,
        y: location.y + direction.y,
        z: location.z + direction.z
    };
}

function getBlock(dimension, location) {
    try {
        return dimension.getBlock(location);
    } catch {
        return undefined;
    }
}

function getPlotKey(location) {
    const x = location.x - CONFIG.plotStart;
    const z = location.z - CONFIG.plotStart;

    const plotX = Math.floor(x / CONFIG.plotSpacing);
    const plotZ = Math.floor(z / CONFIG.plotSpacing);

    const localX = x - plotX * CONFIG.plotSpacing;
    const localZ = z - plotZ * CONFIG.plotSpacing;

    if (
        localX >= CONFIG.plotSize ||
        localZ >= CONFIG.plotSize
    ) {
        return undefined;
    }

    return `${plotX},${plotZ}`;
}

function getOutputLocation(block) {
    const facing = block.permutation.getState(
        "facing_direction"
    );

    const direction = DISPENSER_DIRECTIONS[facing];

    if (!direction) return undefined;

    return offset(block.location, direction);
}

function unregisterDispenser(location) {
    const id = key(location);
    const entry = trackedDispensers.get(id);

    if (!entry) return;

    if (entry.external) {
        const outputId = key(entry.output);
        const entries = protectedOutputs.get(outputId);

        if (entries) {
            entries.delete(id);

            if (entries.size === 0) {
                protectedOutputs.delete(outputId);
            }
        }
    }

    trackedDispensers.delete(id);
}

/**
 * Register a dispenser for protection.
 */
export function trackDispenser(block) {
    if (!block) return;

    if (block.dimension.id !== CONFIG.dimension) {
        return;
    }

    if (block.typeId !== "minecraft:dispenser") {
        return;
    }

    const location = block.location;
    const id = key(location);

    if (trackedDispensers.has(id)) return;

    const plot = getPlotKey(location);

    // Ignore dispensers placed outside plots.
    if (plot === undefined) return;

    const output = getOutputLocation(block);

    if (!output) return;

    const external = getPlotKey(output) !== plot;

    const outputBlock = getBlock(
        block.dimension,
        output
    );

    if (!outputBlock) return;

    const entry = {
        location: { ...location },
        output: { ...output },
        external,

        originalPermutation: external
            ? outputBlock.permutation
            : undefined,

        originalType: outputBlock.typeId,

        lastActivation: -Infinity
    };

    trackedDispensers.set(id, entry);
    console.warn(
        `[Dispenser] Registered ${id}` +
        ` | Facing: ${block.permutation.getState("facing_direction")}` +
        ` | Output: ${key(output)}` +
        ` | External: ${external}`
    );
    if (external) {
        const outputId = key(output);

        if (!protectedOutputs.has(outputId)) {
            protectedOutputs.set(
                outputId,
                new Set()
            );
        }

        protectedOutputs.get(outputId).add(id);
    }
}

function checkDispenser(dimension, entry) {
    const block = getBlock(
        dimension,
        entry.location
    );

    // Retain unloaded dispensers.
    if (!block) return;

    if (block.typeId !== "minecraft:dispenser") {
        unregisterDispenser(entry.location);
        return;
    }

    const outputLocation = getOutputLocation(block);

    if (!outputLocation) return;

    // Handle changes to the dispenser's direction.
    if (key(outputLocation) !== key(entry.output)) {
        unregisterDispenser(entry.location);
        trackDispenser(block);
        return;
    }

    const output = getBlock(
        dimension,
        entry.output
    );

    if (!output) return;

    // Internal dispensers only need liquid registration.
    if (!entry.external) {
        trackLiquid(output);
        return;
    }

    // Preserve barriers created by liquid protection.
    if (output.typeId === "minecraft:barrier") {
        return;
    }

    // Restore the original border block if replaced.
    if (output.typeId !== entry.originalType) {
        console.warn(
            `[Dispenser] Restoring ${key(entry.output)}` +
            ` | ${output.typeId} -> ${entry.originalType}`
        );
        output.setPermutation(
            entry.originalPermutation
        );
    }
}

function wasRecentlyActivated(block, entry) {
    const power = block.getRedstonePower();

    const triggered = block.permutation.getState(
        "triggered_bit"
    );

    if (power > 0 || triggered === true) {
        entry.lastActivation = system.currentTick;
    }

    return (
        system.currentTick - entry.lastActivation
        <= CONFIG.activationWindow
    );
}

// Register newly placed dispensers.
world.afterEvents.playerPlaceBlock.subscribe(event => {
    trackDispenser(event.block);
});

// Unregister broken dispensers.
world.afterEvents.playerBreakBlock.subscribe(event => {
    if (event.block.dimension.id !== CONFIG.dimension) {
        return;
    }

    unregisterDispenser(event.block.location);
});

// Discover dispensers moved by pistons.
world.afterEvents.pistonActivate.subscribe(event => {
    const piston = event.piston;
    const block = piston.block;
    const dimension = block.dimension;

    if (dimension.id !== CONFIG.dimension) return;

    const facing = block.permutation.getState(
        "facing_direction"
    );

    const direction = DISPENSER_DIRECTIONS[facing];

    if (!direction) return;

    const movement = event.isExpanding
        ? direction
        : {
            x: -direction.x,
            y: -direction.y,
            z: -direction.z
        };

    const locations = piston.getAttachedBlocksLocations();

    system.runTimeout(() => {
        for (const location of locations) {
            const original = getBlock(
                dimension,
                location
            );

            if (
                original &&
                original.typeId !== "minecraft:dispenser"
            ) {
                unregisterDispenser(location);
            }

            const destination = offset(
                location,
                movement
            );

            trackDispenser(
                getBlock(dimension, destination)
            );
        }
    }, 3);
});

// Remove entities dispensed outside plots.
world.afterEvents.entitySpawn.subscribe(event => {
    const entity = event.entity;

    if (entity.dimension.id !== CONFIG.dimension) {
        return;
    }

    if (entity.typeId === "minecraft:player") {
        return;
    }

    const projectile = entity.getComponent(
        "minecraft:projectile"
    );

    const isDispenserProjectile =
        projectile !== undefined &&
        projectile.owner === undefined;

    const dimension = entity.dimension;
    const location = entity.location;

    const base = {
        x: Math.floor(location.x),
        y: Math.floor(location.y),
        z: Math.floor(location.z)
    };

    // Check nearby output positions because different
    // entities have different spawn offsets.
    for (let x = -1; x <= 1; x++) {
        for (let y = -1; y <= 1; y++) {
            for (let z = -1; z <= 1; z++) {
                const position = {
                    x: base.x + x,
                    y: base.y + y,
                    z: base.z + z
                };

                const entries = protectedOutputs.get(
                    key(position)
                );

                if (!entries) continue;

                const distance = Math.hypot(
                    location.x - (position.x + 0.5),
                    location.y - (position.y + 0.5),
                    location.z - (position.z + 0.5)
                );

                const tolerance = isDispenserProjectile
                    ? 1.5
                    : CONFIG.entityTolerance;

                if (distance > tolerance) {
                    continue;
                }

                for (const id of entries) {
                    const entry = trackedDispensers.get(id);

                    if (!entry) continue;

                    const block = getBlock(
                        dimension,
                        entry.location
                    );

                    if (
                        !block ||
                        block.typeId !== "minecraft:dispenser"
                    ) {
                        continue;
                    }

                    if (
                        !isDispenserProjectile &&
                        !wasRecentlyActivated(block, entry)
                    ) {
                        continue;
                    }

                    entity.remove();
                    return;
                }
            }
        }
    }
});

system.run(() => {
    const dimension = world.getDimension("overworld");

    // Monitor activation of external dispensers only.
    system.runInterval(() => {
        for (const entry of trackedDispensers.values()) {
            if (!entry.external) continue;

            const block = getBlock(
                dimension,
                entry.location
            );

            if (
                !block ||
                block.typeId !== "minecraft:dispenser"
            ) {
                continue;
            }

            wasRecentlyActivated(block, entry);
        }
    }, 1);

    // Check output blocks and register internal liquids.
    system.runInterval(() => {
        for (const entry of trackedDispensers.values()) {
            try {
                checkDispenser(dimension, entry);
            } catch (error) {
                console.warn(
                    `[Plots] Dispenser protection error at ${
                        key(entry.location)
                    }: ${error}`
                );
            }
        }
    }, CONFIG.checkInterval);
});