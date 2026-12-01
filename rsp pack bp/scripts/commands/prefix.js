import { system } from "@minecraft/server";
import { getCommandPlayer, reply } from "../utils/helper_functions";

export function handlePrefixCommand(origin, prefixName, prefixColour) {
    const player = getCommandPlayer(origin);
    const prefixColours = [
        "0", "1", "2", "3", "4", "5", "6", "7",
        "8", "9", "a", "b", "c", "d", "e", "f",
        "g", "h", "i", "j", "m", "n", "p", "q",
        "s", "t", "u", "v", "w"
    ];
    const colour = prefixColour?.[0]?.toLowerCase();
    if (!prefixColours.includes(colour)) {
        return reply(player, "rsp.prefix.noValidColour", [], true);
    }

    system.run(() => {
        player.addTag(`prefix:${prefixName}:${colour}`);
    });

    return reply(player, "rsp.prefix.success", [ `${colour}${prefixName}` ], false);
}