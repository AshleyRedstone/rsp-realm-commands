
import { system, world } from "@minecraft/server";

const KNOWN_PLAYERS_PROPERTY = "rsp:known_players";

export function getKnownPlayers() {
    const stored = world.getDynamicProperty(
        KNOWN_PLAYERS_PROPERTY
    );

    if (typeof stored !== "string") return [];

    const parsed = JSON.parse(stored);

    return Array.isArray(parsed) ? parsed : [];
}

export function getKnownPlayer(name) {
    const normalised = name.trim().toLowerCase();

    return getKnownPlayers().find(
        player => player.toLowerCase() === normalised
    );
}

export function isKnownPlayer(name) {
    return getKnownPlayer(name) !== undefined;
}

export function registerKnownPlayer(name) {
    const players = getKnownPlayers();

    if (players.some(
        player => player.toLowerCase() === name.toLowerCase()
    )) {
        return;
    }

    players.push(name);

    world.setDynamicProperty(
        KNOWN_PLAYERS_PROPERTY,
        JSON.stringify(players)
    );
}

world.afterEvents.playerSpawn.subscribe(event => {
    if (!event.initialSpawn) return;

    registerKnownPlayer(event.player.name);
});

system.run(() => {
    for (const player of world.getAllPlayers()) {
        registerKnownPlayer(player.name);
    }
});
