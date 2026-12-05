import { beforeEvents } from "@minecraft/server-admin";
import { system, world } from "@minecraft/server";
import {
    getCommandPlayer,
    success,
    failure
} from "../utils/helper_functions.js"

const DEVELOPERS_PROPERTY = "rsp:developers";

let maintenanceMode = false;

export function getDevelopers() {
    const stored = world.getDynamicProperty(DEVELOPERS_PROPERTY);

    if (typeof stored !== "string") return [];

    try {
        const parsed = JSON.parse(stored);

        if (!Array.isArray(parsed)) return [];

        return parsed.filter(name => typeof name === "string");
    } catch {
        return [];
    }
}

function saveDevelopers(developers) {
    world.setDynamicProperty(
        DEVELOPERS_PROPERTY,
        JSON.stringify(developers)
    );
}

export function isDeveloper(name) {
    return getDevelopers().some(
        developer => developer.toLowerCase() === name.toLowerCase()
    );
}

export function handleMaintenanceModeCommand(origin) {
    const player = getCommandPlayer(origin);

    if (!player) return failure();

    maintenanceMode = !maintenanceMode;
    const enabled = maintenanceMode;

    system.run(() => {
        player.sendMessage({
            translate: enabled
                ? "rsp.maintenance.enabled"
                : "rsp.maintenance.disabled"
        });

        if (enabled && !isDeveloper(player.name)) {
            player.sendMessage({
                translate: "rsp.maintenance.warning"
            });
        }
    });

    return success();
}

export function handleDeveloperCommand(origin, action, name) {
    const player = getCommandPlayer(origin);

    if (!player) return failure();

    if (action !== "list" && !name?.trim()) {
        system.run(() => {
            player.sendMessage({
                translate: "rsp.developer.name_required"
            });
        });

        return failure();
    }

    system.run(() => {
        const developers = getDevelopers();

        switch (action) {
            case "add": {
                name = name.trim();

                if (isDeveloper(name)) {
                    player.sendMessage({
                        translate: "rsp.developer.exists",
                        with: [name]
                    });
                    return;
                }

                developers.push(name);
                saveDevelopers(developers);

                player.sendMessage({
                    translate: "rsp.developer.added",
                    with: [name]
                });
                break;
            }

            case "remove": {
                name = name.trim();

                if (!isDeveloper(name)) {
                    player.sendMessage({
                        translate: "rsp.developer.not_found",
                        with: [name]
                    });
                    return;
                }

                saveDevelopers(
                    developers.filter(
                        developer =>
                            developer.toLowerCase() !== name.toLowerCase()
                    )
                );

                player.sendMessage({
                    translate: "rsp.developer.removed",
                    with: [name]
                });
                break;
            }

            case "list": {
                if (developers.length === 0) {
                    player.sendMessage({
                        translate: "rsp.developer.empty"
                    });
                    return;
                }

                player.sendMessage({
                    translate: "rsp.developer.list",
                    with: [developers.join(", ")]
                });
                break;
            }
        }
    });

    return success();
}

system.run(() => {
    beforeEvents.asyncPlayerJoin.subscribe(event => {
        if (!maintenanceMode || isDeveloper(event.name)) {
            event.allowJoin();
            return;
        }

        event.disallowJoin(
            "§cServer under maintenance!§r\n\n" +
            "Please try again later."
        );
    });
});
