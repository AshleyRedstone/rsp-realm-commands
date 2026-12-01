import {system, world} from "@minecraft/server";
import {getCommandPlayer} from "../utils/helper_functions";

export function handleKmsCommand(origin) {
    const player = getCommandPlayer(origin);
    kill(player);
    for (const player of world.getAllPlayers()) {
        if (!(player.hasTag("hideDeathMessages"))) { continue; }
        player.sendMessage({translate: "rsp.death.suicide", with: [ player.nameTag ]});
    }
}

function kill(player) {
    system.run(() => {
        player.runCommand("gamemode survival")
        player.kill()
    })
}