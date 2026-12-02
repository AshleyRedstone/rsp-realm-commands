import { PLOT_CONFIG as c } from "./config.js";
export function plotKey(x, z) { return `${x};${z}`; }
function axis(value, offset) {
    const n = Math.floor(value) - offset;
    const index = Math.floor(n / c.gridSize);
    const local = n - index * c.gridSize;
    return { index, local, type: local < c.plotSize ? "plot" :
        local === c.plotSize || local === c.gridSize - 1 ? "border" : "road" };
}
export function locatePlot(location, dimensionId = c.dimension) {
    if (dimensionId !== c.dimension) return { type: "outside" };
    const x = axis(location.x, c.offsetX), z = axis(location.z, c.offsetZ);
    const type = x.type === "road" || z.type === "road" ? "road" :
        x.type === "border" || z.type === "border" ? "border" : "plot";
    return { type, x: x.index, z: z.index, localX: x.local, localZ: z.local,
        key: plotKey(x.index, z.index) };
}
export function plotBounds(x, z) {
    const minX = x * c.gridSize + c.offsetX, minZ = z * c.gridSize + c.offsetZ;
    return { minX, minZ, maxX: minX + c.plotSize - 1, maxZ: minZ + c.plotSize - 1 };
}
