import { world, system } from "@minecraft/server";

const CONFIG = {
    dimension: "minecraft:overworld",

    plotSize: 200,
    plotSpacing: 209,
    plotStart: 5,

    minY: 31,

    waterSpread: 7,
    lavaSpread: 3,

    checkInterval: 5,
    barrierCheckInterval: 20
};

const LIQUID_TYPES = new Map([
    ["minecraft:water", "water"],
    ["minecraft:flowing_water", "water"],
    ["minecraft:lava", "lava"],
    ["minecraft:flowing_lava", "lava"]
]);

const BUCKET_TYPES = new Set([
    "minecraft:water_bucket",
    "minecraft:lava_bucket"
]);

const DIRECTIONS = [
    { x: 1, y: 0, z: 0 },
    { x: -1, y: 0, z: 0 },
    { x: 0, y: 0, z: 1 },
    { x: 0, y: 0, z: -1 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: -1, z: 0 }
];

const trackedLiquids = new Map();
const temporaryBarriers = new Map();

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

function getLiquidType(block) {
    return block
        ? LIQUID_TYPES.get(block.typeId)
        : undefined;
}

function getPlotPosition(location) {
    const {
        plotSize,
        plotSpacing,
        plotStart
    } = CONFIG;

    const x = location.x - plotStart;
    const z = location.z - plotStart;

    const plotX = Math.floor(x / plotSpacing);
    const plotZ = Math.floor(z / plotSpacing);

    const localX = x - plotX * plotSpacing;
    const localZ = z - plotZ * plotSpacing;

    const inside =
        localX < plotSize &&
        localZ < plotSize;

    const border =
        (
            (localX === plotSize ||
                localX === plotSpacing - 1) &&
            (localZ < plotSize ||
                localZ === plotSize ||
                localZ === plotSpacing - 1)
        ) ||
        (
            (localZ === plotSize ||
                localZ === plotSpacing - 1) &&
            localX < plotSize
        );

    return {
        plotX,
        plotZ,
        localX,
        localZ,
        inside,
        border
    };
}

function getBorderDistance(location) {
    const position = getPlotPosition(location);

    if (!position.inside) {
        return Infinity;
    }

    return Math.min(
        position.localX + 1,
        CONFIG.plotSize - position.localX,
        position.localZ + 1,
        CONFIG.plotSize - position.localZ
    );
}

function getMaximumReach(location, liquidType) {
    const spread = liquidType === "lava"
        ? CONFIG.lavaSpread
        : CONFIG.waterSpread;

    const drops = Math.max(
        0,
        location.y - CONFIG.minY
    );

    return spread * (drops + 1);
}

function shouldTrackLiquid(location, liquidType) {
    if (location.y < CONFIG.minY) {
        return false;
    }

    const distance = getBorderDistance(location);
    const reach = getMaximumReach(location, liquidType);

    return distance <= reach;
}

/**
 * Register a liquid block for protection.
 * Can also be called by dispensers, WorldEdit
 * and structure import systems.
 */
export function trackLiquid(block) {
    if (!block) return;

    if (block.dimension.id !== CONFIG.dimension) {
        return;
    }

    const liquidType = getLiquidType(block);

    if (!liquidType) return;

    const location = block.location;

    if (!shouldTrackLiquid(location, liquidType)) {
        return;
    }

    const id = key(location);

    if (trackedLiquids.has(id)) return;

    trackedLiquids.set(id, {
        ...location
    });
}

function createBarrier(block) {
    if (!getLiquidType(block)) return;

    const location = block.location;
    const id = key(location);

    if (temporaryBarriers.has(id)) return;

    if (location.y < CONFIG.minY) return;

    if (!getPlotPosition(location).border) {
        return;
    }

    block.setType("minecraft:barrier");

    temporaryBarriers.set(id, {
        ...location
    });
}

function checkLiquid(
    dimension,
    id,
    location,
    checkedNeighbours
) {
    const block = getBlock(dimension, location);

    // Keep unloaded liquids registered.
    if (!block) return;

    const liquidType = getLiquidType(block);

    if (!liquidType) {
        trackedLiquids.delete(id);
        return;
    }

    if (!shouldTrackLiquid(location, liquidType)) {
        trackedLiquids.delete(id);
        return;
    }

    for (const direction of DIRECTIONS) {
        const neighbourLocation = offset(
            location,
            direction
        );

        if (neighbourLocation.y < CONFIG.minY) {
            continue;
        }

        const neighbourId = key(neighbourLocation);

        if (checkedNeighbours.has(neighbourId)) {
            continue;
        }

        checkedNeighbours.add(neighbourId);

        const neighbour = getBlock(
            dimension,
            neighbourLocation
        );

        if (!getLiquidType(neighbour)) continue;

        const position = getPlotPosition(
            neighbourLocation
        );

        if (position.inside) {
            trackLiquid(neighbour);
        } else if (position.border) {
            createBarrier(neighbour);
        }
    }
}

function checkBarrier(dimension, id, location) {
    const block = getBlock(dimension, location);

    if (!block) return;

    if (block.typeId !== "minecraft:barrier") {
        temporaryBarriers.delete(id);
        return;
    }

    for (const direction of DIRECTIONS) {
        const neighbourLocation = offset(
            location,
            direction
        );

        if (!getPlotPosition(neighbourLocation).inside) {
            continue;
        }

        const neighbour = getBlock(
            dimension,
            neighbourLocation
        );

        // Do not remove barriers if we cannot
        // inspect their neighbouring plot blocks.
        if (!neighbour) return;

        if (getLiquidType(neighbour)) {
            return;
        }
    }

    block.setType("minecraft:air");
    temporaryBarriers.delete(id);
}

function discoverNearbyLiquids(dimension, location) {
    trackLiquid(getBlock(dimension, location));

    for (const direction of DIRECTIONS) {
        trackLiquid(
            getBlock(
                dimension,
                offset(location, direction)
            )
        );
    }
}

// Detect bucket placement.
world.beforeEvents.playerInteractWithBlock.subscribe(event => {
    if (event.cancel) return;

    const item = event.itemStack;

    if (!item || !BUCKET_TYPES.has(item.typeId)) {
        return;
    }

    const dimension = event.block.dimension;

    if (dimension.id !== CONFIG.dimension) {
        return;
    }

    const location = {
        ...event.block.location
    };

    // Allow vanilla bucket placement to finish.
    system.runTimeout(() => {
        discoverNearbyLiquids(dimension, location);
    }, 1);
});

// Discover liquids exposed by broken blocks.
world.afterEvents.playerBreakBlock.subscribe(event => {
    const dimension = event.block.dimension;

    if (dimension.id !== CONFIG.dimension) {
        return;
    }

    discoverNearbyLiquids(
        dimension,
        event.block.location
    );
});

// Discover liquids around newly placed blocks.
world.afterEvents.playerPlaceBlock.subscribe(event => {
    const dimension = event.block.dimension;

    if (dimension.id !== CONFIG.dimension) {
        return;
    }

    discoverNearbyLiquids(
        dimension,
        event.block.location
    );
});

system.run(() => {
    const dimension = world.getDimension("overworld");

    system.runInterval(() => {
        const checkedNeighbours = new Set();

        // Snapshot prevents newly discovered liquids
        // from extending the current iteration.
        const entries = [...trackedLiquids];

        for (const [id, location] of entries) {
            checkLiquid(
                dimension,
                id,
                location,
                checkedNeighbours
            );
        }
    }, CONFIG.checkInterval);

    system.runInterval(() => {
        for (const [id, location] of temporaryBarriers) {
            checkBarrier(dimension, id, location);
        }
    }, CONFIG.barrierCheckInterval);
});