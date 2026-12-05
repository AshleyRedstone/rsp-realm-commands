import { system, world } from "@minecraft/server";
import { showGuide } from "./renderer.js";

export function welcomePlayer(player) {
    world.sendMessage({
        translate: "rsp.join.first",
        with: [player.name]
    });

    system.runTimeout(() => {
        if (!player.isValid) return;

        showGuide(player, true);
    }, 60);
}