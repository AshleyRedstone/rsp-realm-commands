import { Player, system } from "@minecraft/server";
import { success } from "../utils/helper_functions.js";

const COLOURS = [
    ["0", "Black"],
    ["1", "Dark Blue"],
    ["2", "Dark Green"],
    ["3", "Dark Aqua"],
    ["4", "Dark Red"],
    ["5", "Dark Purple"],
    ["6", "Gold"],
    ["7", "Grey"],
    ["8", "Dark Grey"],
    ["9", "Blue"],
    ["a", "Green"],
    ["b", "Aqua"],
    ["c", "Red"],
    ["d", "Light Purple"],
    ["e", "Yellow"],
    ["f", "White"],
    ["g", "Minecoin Gold"],
    ["h", "Quartz"],
    ["i", "Iron"],
    ["j", "Netherite"],
    ["m", "Redstone"],
    ["n", "Copper"],
    ["p", "Gold Material"],
    ["q", "Emerald"],
    ["s", "Diamond"],
    ["t", "Lapis"],
    ["u", "Amethyst"],
    ["v", "Resin"],
    ["w", "Party Blue"]
];

const FORMATTING = [
    ["k", "Obfuscated"],
    ["l", "Bold"],
    ["o", "Italic"],
    ["r", "Reset"]
];

export function handleColoursCommand(origin) {
    const player = origin.sourceEntity;

    if (!(player instanceof Player)) return;

    system.run(() => {
        if (!player.isValid) return;

        const lines = [
            "§6§lColours§r",
            ...COLOURS.map(([code, name]) =>
                `§7&${code} §${code}${name}§r`
            ),
            "",
            "§6§lFormatting§r",
            ...FORMATTING.map(([code, name]) =>
                `§7&${code} §f§${code}${name}§r`
            )
        ];

        player.sendMessage(lines.join("\n"));
    });

    return success();
}