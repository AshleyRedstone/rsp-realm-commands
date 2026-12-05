import {system, world} from "@minecraft/server";
import { getFormattedPrefix } from "./chat/prefix";

system.runInterval(() => {
    for (const player of world.getAllPlayers()) {
        const prefix = getFormattedPrefix(player);
        player.nameTag = `${prefix} ${player.name}§r`;
    }
}, 1);
