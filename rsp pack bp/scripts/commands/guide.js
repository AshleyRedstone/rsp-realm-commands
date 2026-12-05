import { Player, system } from "@minecraft/server";
import { showGuide } from "../features/guide/renderer.js";

export function handleGuideCommand(origin) {
    const player = origin.sourceEntity;

    if (!(player instanceof Player)) return;

    system.run(() => {
        showGuide(player);
    });
}