import {
    world,
    system,
    BlockPermutation
} from "@minecraft/server";

import {
    predictPistonMovement,
    PISTON_DIRECTIONS
} from "./piston_prediction.js";

const DIMENSION = "minecraft:overworld";
const LOCKED_TYPE = "rsp:locked_piston";

const TRACKING_DISTANCE = 13;
const UNLOCK_DELAY = 3;

const STORAGE_KEY = "rsp:tracked_pistons";

const PISTON_TYPES = new Set([
    "minecraft:piston",
    "minecraft:sticky_piston",
    LOCKED_TYPE
]);

const tracked = new Map();
const pendingUnlocks = new Map();
const blockedPulls = new Map();

let storageDirty = false;

function key(location) {
    return `${location.x},${location.y},${location.z}`;
}

function offset(location, direction, distance = 1) {
    return {
        x: location.x + direction.x * distance,
        y: location.y + direction.y * distance,
        z: location.z + direction.z * distance
    };
}

function shouldTrackPiston(location, direction) {
    const plotSize = 200;
    const spacing = 209;
    const start = 5;

    const localX =
        ((Math.floor(location.x) - start) % spacing + spacing) % spacing;

    const localZ =
        ((Math.floor(location.z) - start) % spacing + spacing) % spacing;

    // Ignore roads and borders.
    if (localX >= plotSize || localZ >= plotSize) {
        return false;
    }

    const borders = [
        { distance: localX + 1, x: -1, z: 0 },
        { distance: plotSize - localX, x: 1, z: 0 },
        { distance: localZ + 1, x: 0, z: -1 },
        { distance: plotSize - localZ, x: 0, z: 1 }
    ];

    return borders.some(border => {
        // Fall back to the maximum distance if facing is unknown.
        if (!direction) {
            return border.distance <= TRACKING_DISTANCE;
        }

        const dot =
            direction.x * border.x +
            direction.z * border.z;

        const reach =
            dot > 0 ? 13 :
                dot < 0 ? 10 :
                    11;

        return border.distance <= reach;
    });
}

function getBlock(dimension, location) {
    try {
        return dimension.getBlock(location);
    } catch {
        return undefined;
    }
}

// ─── Piston tracking ─────────────────────────────

export function trackPiston(block) {
    if (!block) return;
    if (block.dimension.id !== DIMENSION) return;
    if (!PISTON_TYPES.has(block.typeId)) return;
    const facing = block.permutation.getState(
        block.typeId === LOCKED_TYPE
            ? "rsp:facing_direction"
            : "facing_direction"
    );

    const direction = PISTON_DIRECTIONS[facing];

    if (!shouldTrackPiston(block.location, direction)) return;

    const id = key(block.location);

    if (tracked.has(id)) return;

    tracked.set(id, { ...block.location });
    storageDirty = true;
}

function untrackPiston(location) {
    if (tracked.delete(key(location))) {
        storageDirty = true;
    }
}

function loadTracking() {
    try {
        const stored = JSON.parse(
            world.getDynamicProperty(STORAGE_KEY) ?? "[]"
        );

        for (const location of stored) {
            if (shouldTrackPiston(location)) {
                tracked.set(key(location), location);
            }
        }

        console.warn(
            `[Plots] Tracking ${tracked.size} pistons`
        );
    } catch (error) {
        console.warn(
            `[Plots] Failed to load piston tracking: ${error}`
        );
    }
}

function saveTracking() {
    if (!storageDirty) return;

    try {
        world.setDynamicProperty(
            STORAGE_KEY,
            JSON.stringify([...tracked.values()])
        );

        storageDirty = false;
    } catch (error) {
        console.warn(
            `[Plots] Failed to save piston tracking: ${error}`
        );
    }
}

world.afterEvents.playerPlaceBlock.subscribe(event => {
    trackPiston(event.block);
});

world.afterEvents.playerBreakBlock.subscribe(event => {
    if (event.block.dimension.id !== DIMENSION) return;

    untrackPiston(event.block.location);
});

// ─── Extension protection ────────────────────────

function lockPiston(block) {
    const sticky =
        block.typeId === "minecraft:sticky_piston";

    const facing =
        block.permutation.getState("facing_direction");

    if (facing === undefined) return;

    block.setPermutation(
        BlockPermutation.resolve(LOCKED_TYPE, {
            "rsp:sticky": sticky,
            "rsp:facing_direction": facing
        })
    );
}

function unlockPiston(block) {
    const sticky =
        block.permutation.getState("rsp:sticky");

    const facing =
        block.permutation.getState("rsp:facing_direction");

    block.setPermutation(
        BlockPermutation.resolve(
            sticky
                ? "minecraft:sticky_piston"
                : "minecraft:piston",
            {
                "facing_direction": facing
            }
        )
    );
}

function cancelUnlock(id) {
    const timeout = pendingUnlocks.get(id);

    if (timeout === undefined) return;

    system.clearRun(timeout);
    pendingUnlocks.delete(id);
}

function scheduleUnlock(block) {
    const location = { ...block.location };
    const dimension = block.dimension;
    const id = key(location);

    if (pendingUnlocks.has(id)) return;

    const timeout = system.runTimeout(() => {
        pendingUnlocks.delete(id);

        const current = getBlock(dimension, location);

        if (!current) return;
        if (current.typeId !== LOCKED_TYPE) return;
        if (current.getRedstonePower() !== 0) return;

        unlockPiston(current);
    }, UNLOCK_DELAY);

    pendingUnlocks.set(id, timeout);
}

system.beforeEvents.startup.subscribe(event => {
    event.blockComponentRegistry.registerCustomComponent(
        "rsp:locked_piston_controller",
        {
            onRedstoneUpdate(event) {
                const block = event.block;
                const id = key(block.location);

                if (event.powerLevel > 0) {
                    cancelUnlock(id);
                    return;
                }

                scheduleUnlock(block);
            }
        }
    );
});

// ─── Sticky retraction protection ────────────────

function blockStickyPull(block) {
    const id = key(block.location);

    if (blockedPulls.has(id)) return;

    const facing =
        block.permutation.getState("facing_direction");

    const direction = PISTON_DIRECTIONS[facing];

    if (!direction) return;

    const location = offset(
        block.location,
        direction,
        2
    );

    const target = getBlock(block.dimension, location);

    if (!target || target.isAir) return;

    const permutation = target.permutation;

    target.setType("minecraft:obsidian");

    blockedPulls.set(id, {
        location,
        permutation
    });
}

function restoreBlockedPull(dimension, id) {
    const entry = blockedPulls.get(id);

    if (!entry) return;

    const target = getBlock(dimension, entry.location);

    if (!target) return;

    if (target.typeId === "minecraft:obsidian") {
        target.setPermutation(entry.permutation);
    }

    blockedPulls.delete(id);
}

// ─── Moved piston tracking ───────────────────────

world.afterEvents.pistonActivate.subscribe(event => {
    const piston = event.piston;
    const block = piston.block;

    if (block.dimension.id !== DIMENSION) return;

    trackPiston(block);

    const facing =
        block.permutation.getState("facing_direction");

    const direction = PISTON_DIRECTIONS[facing];

    if (!direction) return;

    const dimension = block.dimension;

    const movement = event.isExpanding
        ? direction
        : {
            x: -direction.x,
            y: -direction.y,
            z: -direction.z
        };

    const attached = piston.getAttachedBlocksLocations();

    const destinations = attached.map(location =>
        offset(location, movement)
    );

    system.runTimeout(() => {
        for (const location of attached) {
            const current = getBlock(dimension, location);

            if (current && !PISTON_TYPES.has(current.typeId)) {
                untrackPiston(location);
            }
        }

        for (const location of destinations) {
            trackPiston(getBlock(dimension, location));
        }
    }, 3);
});

// ─── Protection loop ─────────────────────────────

function checkPiston(dimension, id, location) {
    const block = getBlock(dimension, location);

    // Unloaded chunk. Keep its tracking entry.
    if (!block) return;

    if (!PISTON_TYPES.has(block.typeId)) {
        restoreBlockedPull(dimension, id);
        untrackPiston(location);
        return;
    }

    const facing = block.permutation.getState(
        block.typeId === LOCKED_TYPE
            ? "rsp:facing_direction"
            : "facing_direction"
    );

    if (!shouldTrackPiston(
        location,
        PISTON_DIRECTIONS[facing]
    )) {
        restoreBlockedPull(dimension, id);
        untrackPiston(location);
        return;
    }

    const power = block.getRedstonePower();

    if (block.typeId === LOCKED_TYPE) {
        // Also handles locked pistons loaded after a restart.
        if (power === 0) {
            scheduleUnlock(block);
        } else {
            cancelUnlock(id);
        }

        return;
    }

    const piston = block.getComponent("minecraft:piston");

    if (!piston) return;

    if (blockedPulls.has(id)) {
        if (
            piston.state === "Retracted" ||
            (piston.state === "Expanded" && power > 0)
        ) {
            restoreBlockedPull(dimension, id);
        }

        return;
    }

    const expanding =
        power > 0 &&
        piston.state === "Retracted";

    const retracting =
        power === 0 &&
        piston.state === "Expanded" &&
        block.typeId === "minecraft:sticky_piston";

    if (!expanding && !retracting) return;

    const prediction = predictPistonMovement(
        block,
        expanding
    );

    if (!prediction.possible) return;
    if (prediction.violations.length === 0) return;

    if (expanding) {
        lockPiston(block);
    } else {
        blockStickyPull(block);
    }
}

system.run(() => {
    loadTracking();

    const dimension = world.getDimension("overworld");

    system.runInterval(() => {
        for (const [id, location] of tracked) {
            try {
                checkPiston(dimension, id, location);
            } catch (error) {
                console.warn(
                    `[Plots] Piston protection error at ${id}: ${error}`
                );
            }
        }
    }, 1);

    system.runInterval(saveTracking, 20);
});
