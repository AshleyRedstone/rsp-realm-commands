export const PLOT_CONFIG = Object.freeze({
    dimension: "minecraft:overworld",
    plotSize: 200, borderSize: 1, roadSize: 7, gridSize: 209,
    offsetX: 5, offsetZ: 5,
    surfaceY: 30, borderY: 31, foundationY: 0,
    groundRingWidth: 1,
    blocks: Object.freeze({ road: "minecraft:quartz_block", foundation: "minecraft:quartz_block",
        border: "minecraft:smooth_stone_slab", ground: "minecraft:blue_terracotta",
        groundRing: "minecraft:light_blue_terracotta" }),
    defaultClaimLimit: 1, maxMergeWidth: 2, maxMergeLength: 2,
    backendUrl: "http://127.0.0.1:3001", refreshTicks: 200
});
