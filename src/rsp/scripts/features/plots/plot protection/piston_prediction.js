export const PISTON_DIRECTIONS = {
    0: { x: 0, y: -1, z: 0 },
    1: { x: 0, y: 1, z: 0 },
    2: { x: 0, y: 0, z: 1 },
    3: { x: 0, y: 0, z: -1 },
    4: { x: 1, y: 0, z: 0 },
    5: { x: -1, y: 0, z: 0 }
};

const PUSH_LIMIT = 12;

const IMMOVABLE = new Set([
    "minecraft:bedrock",
    "minecraft:obsidian",
    "minecraft:crying_obsidian",
    "minecraft:reinforced_deepslate",
    "minecraft:barrier",
    "minecraft:command_block",
    "minecraft:chain_command_block",
    "minecraft:repeating_command_block",
    "minecraft:structure_block",
    "minecraft:structure_void",
    "minecraft:end_portal",
    "minecraft:end_portal_frame",
    "minecraft:mob_spawner",
    "minecraft:moving_block",
    "minecraft:piston_arm_collision",
    "minecraft:sticky_piston_arm_collision",
    "rsp:locked_piston"
]);

const BREAKABLE = new Set([
    "minecraft:redstone_wire",
    "minecraft:torch",
    "minecraft:redstone_torch",
    "minecraft:unlit_redstone_torch",
    "minecraft:lever",
    "minecraft:reeds",
    "minecraft:vine",
    "minecraft:waterlily",
    "minecraft:deadbush",
    "minecraft:short_grass",
    "minecraft:tallgrass",
    "minecraft:double_plant"
]);

const REPLACEABLE = new Set([
    "minecraft:water",
    "minecraft:flowing_water",
    "minecraft:lava",
    "minecraft:flowing_lava",
    "minecraft:fire",
    "minecraft:soul_fire"
]);

function offset(location, direction, distance = 1) {
    return {
        x: location.x + direction.x * distance,
        y: location.y + direction.y * distance,
        z: location.z + direction.z * distance
    };
}

function key(location) {
    return `${location.x},${location.y},${location.z}`;
}

function isAdhesive(typeId) {
    return (
        typeId === "minecraft:slime" ||
        typeId === "minecraft:slime_block" ||
        typeId === "minecraft:honey_block"
    );
}

function canAdhere(first, second) {
    // Glazed terracotta does not adhere to slime or honey.
    if (
        first.endsWith("_glazed_terracotta") ||
        second.endsWith("_glazed_terracotta")
    ) {
        return false;
    }

    // Slime and honey do not adhere to each other.
    if (isAdhesive(first) && isAdhesive(second)) {
        const firstHoney =
            first === "minecraft:honey_block";

        const secondHoney =
            second === "minecraft:honey_block";

        if (firstHoney !== secondHoney) {
            return false;
        }
    }

    return true;
}

function getMobility(block) {
    if (
        block.isAir ||
        REPLACEABLE.has(block.typeId)
    ) {
        return "empty";
    }

    if (IMMOVABLE.has(block.typeId)) {
        return "immovable";
    }

    if (BREAKABLE.has(block.typeId)) {
        return "breakable";
    }

    if (
        block.typeId === "minecraft:piston" ||
        block.typeId === "minecraft:sticky_piston"
    ) {
        const piston =
            block.getComponent("minecraft:piston");

        if (piston?.state !== "Retracted") {
            return "immovable";
        }
    }

    return "movable";
}

export function getPlotKey(location) {
    const plotSize = 200;
    const spacing = 209;
    const start = 5;

    const x = Math.floor(location.x) - start;
    const z = Math.floor(location.z) - start;

    const plotX = Math.floor(x / spacing);
    const plotZ = Math.floor(z / spacing);

    const localX = x - plotX * spacing;
    const localZ = z - plotZ * spacing;

    if (
        localX >= plotSize ||
        localZ >= plotSize
    ) {
        return undefined;
    }

    return `${plotX},${plotZ}`;
}

export function predictPistonMovement(block, expanding) {
    const dimension = block.dimension;
    const origin = block.location;

    const facing =
        block.permutation.getState("facing_direction");

    const direction = PISTON_DIRECTIONS[facing];

    const moving = new Map();
    const destroyed = new Map();

    let blockedReason;

    const result = {
        expanding,
        possible: true,
        reason: undefined,
        moving: [],
        destroyed: [],
        violations: []
    };

    if (!direction) {
        result.possible = false;
        result.reason = "Unknown piston direction";
        return result;
    }

    // Regular pistons do not pull blocks.
    if (
        !expanding &&
        block.typeId !== "minecraft:sticky_piston"
    ) {
        return result;
    }

    const movement = expanding
        ? direction
        : {
            x: -direction.x,
            y: -direction.y,
            z: -direction.z
        };

    const originKey = key(origin);
    const headKey = key(offset(origin, direction));

    function visit(location, adhesiveParent) {
        if (blockedReason) return;

        const locationKey = key(location);

        if (
            moving.has(locationKey) ||
            destroyed.has(locationKey)
        ) {
            return;
        }

        // The piston itself cannot be moved.
        if (locationKey === originKey) {
            if (!adhesiveParent) {
                blockedReason =
                    "Piston body obstructs movement";
            }

            return;
        }

        // The piston head disappears during retraction.
        if (!expanding && locationKey === headKey) {
            return;
        }

        let target;

        try {
            target = dimension.getBlock(location);
        } catch {
            blockedReason = "Block unavailable";
            return;
        }

        if (!target) {
            blockedReason = "Block unavailable";
            return;
        }

        const typeId = target.typeId;
        const mobility = getMobility(target);

        if (mobility === "empty") {
            return;
        }

        if (
            adhesiveParent &&
            !canAdhere(adhesiveParent, typeId)
        ) {
            return;
        }

        if (mobility === "immovable") {
            if (!adhesiveParent) {
                blockedReason =
                    `Immovable block: ${typeId}`;
            }

            return;
        }

        if (mobility === "breakable") {
            if (!adhesiveParent) {
                if (expanding) {
                    destroyed.set(locationKey, {
                        location,
                        typeId
                    });
                } else {
                    blockedReason =
                        `Cannot pull ${typeId}`;
                }
            }

            return;
        }

        if (moving.size >= PUSH_LIMIT) {
            blockedReason =
                "12-block movement limit exceeded";

            return;
        }

        const destination =
            offset(location, movement);

        moving.set(locationKey, {
            typeId,
            from: location,
            to: destination
        });

        // Check whether the destination is obstructed.
        visit(destination);

        if (!isAdhesive(typeId)) {
            return;
        }

        // Check all blocks attached to slime or honey.
        for (
            const neighbour of
            Object.values(PISTON_DIRECTIONS)
            ) {
            visit(
                offset(location, neighbour),
                typeId
            );
        }
    }

    // Extension starts one block ahead.
    // Sticky retraction starts two blocks ahead.
    const first = offset(
        origin,
        direction,
        expanding ? 1 : 2
    );

    visit(first);

    if (blockedReason !== undefined) {
        result.reason = blockedReason;

        // An obstructed extension cannot occur.
        // An obstructed sticky pull still retracts,
        // but without moving any attached blocks.
        result.possible = !expanding;

        return result;
    }

    result.moving = [...moving.values()];
    result.destroyed = [...destroyed.values()];

    const plot = getPlotKey(origin);

    // Ignore pistons outside plot interiors.
    if (plot === undefined) {
        return result;
    }

    function insidePlot(location) {
        return getPlotKey(location) === plot;
    }

    // Check both source and destination positions.
    for (const entry of result.moving) {
        if (
            !insidePlot(entry.from) ||
            !insidePlot(entry.to)
        ) {
            result.violations.push({
                action: "move",
                ...entry
            });
        }
    }

    // Prevent destruction of protected blocks.
    for (const entry of result.destroyed) {
        if (!insidePlot(entry.location)) {
            result.violations.push({
                action: "destroy",
                ...entry
            });
        }
    }

    // Prevent the piston head entering protected areas.
    if (expanding) {
        const head = offset(origin, direction);

        if (!insidePlot(head)) {
            result.violations.push({
                action: "extend_head",
                location: head
            });
        }
    }

    return result;
}
