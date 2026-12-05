import { system, world } from "@minecraft/server";
import { getKnownPlayers } from "../../utils/known_players.js";
import { PLOT_CONFIG } from "./config.js";
import { plotKey, locatePlot } from "./geometry.js";
import * as storage from "./storage.js";
let cache, healthy = false, pendingRefresh;
let lastError;
const registered = new Set();
export function isPlotRegistryReady() { return healthy && !!cache; }
export function getPlotCell(x, z) { return cache?.cells.get(plotKey(x, z)); }
export function getPlotGroup(id) { return cache?.groups.get(id); }
export function getPlotPlayer(name) { return cache?.players.get(name.toLowerCase()); }
export function getOwnedGroups(name) {
    const player = getPlotPlayer(name);
    return player ? [...cache.groups.values()].filter(g => g.owner_id === player.id) : [];
}
export function getPlotAt(location, dimensionId) {
    const position = locatePlot(location, dimensionId);
    if (position.type !== "plot") return position;
    const cell = getPlotCell(position.x, position.z);
    return { ...position, cell, group: getPlotGroup(cell?.group_id) };
}
export function isClaimingEnabled() { return isPlotRegistryReady() && cache.claimingEnabled; }
function installSnapshot(data) {
    for (const key of ["players", "groups", "cells", "members", "flags"]) {
        if (!Array.isArray(data[key])) throw new Error(`Invalid snapshot: ${key}`);
    }
    const groups = new Map(data.groups.map(g => [g.id, { ...g, cells: [], members: [], memberRoles: new Map(), flags: {} }]));
    for (const cell of data.cells) {
        if (cell.group_id !== null) {
            const group = groups.get(cell.group_id);
            if (!group) throw new Error("Invalid plot group reference");
            group.cells.push(cell);
        }
    }
    for (const member of data.members) {
        const group = groups.get(member.group_id);
        if (group) { group.members.push(member); group.memberRoles.set(member.player_id, member.role); }
    }
    for (const entry of data.wildcards ?? []) {
        const group = groups.get(entry.group_id);
        if (group) group.wildcard = entry.role;
    }
    for (const flag of data.flags) {
        const group = groups.get(flag.group_id);
        if (group) group.flags[flag.flag] = flag.value;
    }
    cache = { groups, cells: new Map(data.cells.map(c => [plotKey(c.x,c.z), c])),
        players: new Map(data.players.map(p => [p.username.toLowerCase(), p])),
        playersById: new Map(data.players.map(p => [p.id,p])),
        claimingEnabled: data.claimingEnabled === true };
}
async function doRefresh() {
    try {
        const names = new Set([...getKnownPlayers(), ...world.getAllPlayers().map(p => p.name)]);
        for (const name of names) {
            if (!registered.has(name)) {
                await storage.registerPlayer(name);
                registered.add(name);
            }
        }
        installSnapshot(await storage.fetchSnapshot());
        if (!healthy) console.warn(`[Plots] Registry ready: ${cache.cells.size} cells, ${cache.groups.size} groups`);
        healthy = true;
        lastError = undefined;
    } catch (error) {
        healthy = false;
        if (lastError !== String(error)) console.warn(`[Plots] Registry unavailable: ${error}`);
        lastError = String(error);
    }
}
export function refreshPlotRegistry() {
    if (!pendingRefresh) pendingRefresh = doRefresh().finally(() => { pendingRefresh = undefined; });
    return pendingRefresh;
}
export async function refreshAfterMutation() {
    if (pendingRefresh) await pendingRefresh;
    await refreshPlotRegistry();
    return isPlotRegistryReady();
}
export function getOwnerName(id) { return cache?.playersById.get(id)?.username; }
system.run(() => { void refreshPlotRegistry(); });
system.runInterval(() => { void refreshPlotRegistry(); }, PLOT_CONFIG.refreshTicks);
