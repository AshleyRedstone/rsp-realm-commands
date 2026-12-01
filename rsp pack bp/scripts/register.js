import { CommandPermissionLevel, CustomCommandParamType, system } from "@minecraft/server";
import { handlePlaceCommand } from "./commands/place.js";
import { handleBackCommand } from "./commands/back.js";
import { handlePlotCommand, handleShortPlotCommand } from "./commands/plots.js";
import { handleGamemodeCommand } from "./commands/gamemode.js";
import { handleNameCommand } from "./commands/name.js";
import { handleInputCommand } from "./commands/wireless_input.js";
import { handleSpawnCommand } from "./commands/spawn.js";
import { handleStructureCleanupCommand } from "./commands/worldedit_structure_cleanup.js";
import { handleSettingsCommand } from "./commands/settings.js";
import { handleDebugCommand } from "./commands/debug.js";
import { handleWrCommand } from "./commands/wr";
import { handleMaintenanceModeCommand, handleDeveloperCommand } from "./commands/maintenance_mode";
import { handleMailCommand } from "./commands/mail.js";
import { handlePrefixCommand } from "./commands/prefix.js";
import { handleKmsCommand } from "./commands/suicide commands.js";

system.beforeEvents.startup.subscribe((event) => {
    const registry = event.customCommandRegistry;
    registry.registerEnum("rsp:plot_mode", ["visit", "home", "list", "admin"]);
    registry.registerEnum("rsp:short_mode", ["v", "h", "l", "a"]);
    registry.registerEnum("rsp:admin_action", ["set", "remove"]);
    registry.registerEnum("rsp:rod_direction", [
        "down",
        "up",
        "north",
        "south",
        "west",
        "east",
    ]);
    registry.registerEnum("rsp:ping_mode", [
        "whitelist",
        "blacklist",
        "toggle",
    ]);
    registry.registerEnum("rsp:ping_action", [
        "add",
        "remove",
        "list",
        "clear",
    ]);
    registry.registerEnum("rsp:gamemode", [
        "survival",
        "creative",
        "adventure",
        "spectator",
        "s",
        "c",
        "a",
        "sp",
        "0",
        "1",
        "2",
        "3",
    ]);
    registry.registerEnum("rsp:input_mode", [
        "wireless",
        "cooldown"
    ]);

    registry.registerEnum("rsp:input_edge", [
        "rising",
        "falling"
    ]);
    registry.registerEnum("rsp:developer_action", [
        "add",
        "remove",
        "list"
    ]);
    registry.registerEnum("rsp:mail_action", [
        "clear",
        "delete",
        "read",
        "send"
    ]);
    const placeCommand = {
    name: "rsp:place",
    description: "Place plot objects",
    permissionLevel: CommandPermissionLevel.Any,
    cheatsRequired: false,
};

registry.registerCommand(placeCommand, handlePlaceCommand);
    const backCommand = {
        name: "rsp:back",
        description: "Return to your previous location",
        permissionLevel: CommandPermissionLevel.Any,
        cheatsRequired: false,
    };
    const shortBackCommand = {
        name: "rsp:b",
        description: "Short alias for /back",
        permissionLevel: CommandPermissionLevel.Any,
        cheatsRequired: false,
    };
    registry.registerCommand(backCommand, handleBackCommand);
    registry.registerCommand(shortBackCommand, handleBackCommand);
    const plotCommand = {
        name: "rsp:plot",
        description: "Visit or manage plot destinations",
        permissionLevel: CommandPermissionLevel.Any,
        cheatsRequired: false,
        mandatoryParameters: [
            {
                name: "rsp:plot_mode",
                type: CustomCommandParamType.Enum,
            },
        ],
        optionalParameters: [
            {
                name: "argument",
                type: CustomCommandParamType.String,
            },
            {
                name: "destination",
                type: CustomCommandParamType.String,
            },
            {
                name: "x",
                type: CustomCommandParamType.Float,
            },
            {
                name: "y",
                type: CustomCommandParamType.Float,
            },
            {
                name: "z",
                type: CustomCommandParamType.Float,
            },
        ],
    };
    const shortPlotCommand = {
        name: "rsp:p",
        description: "Short alias for /plot",
        permissionLevel: CommandPermissionLevel.Any,
        cheatsRequired: false,
        mandatoryParameters: [
            {
                name: "rsp:short_mode",
                type: CustomCommandParamType.Enum,
            },
        ],
        optionalParameters: [
            {
                name: "argument",
                type: CustomCommandParamType.String,
            },
            {
                name: "destination",
                type: CustomCommandParamType.String,
            },
            {
                name: "x",
                type: CustomCommandParamType.Float,
            },
            {
                name: "y",
                type: CustomCommandParamType.Float,
            },
            {
                name: "z",
                type: CustomCommandParamType.Float,
            },
        ],
    };
    registry.registerCommand(plotCommand, handlePlotCommand);
    registry.registerCommand(shortPlotCommand, handleShortPlotCommand);
    const gamemodeCommand = {
        name: "rsp:gm",
        description: "Shorthand for /gamemode",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        cheatsRequired: true,
        mandatoryParameters: [
            {
                name: "rsp:gamemode",
                type: CustomCommandParamType.Enum,
            },
        ],
    };
    registry.registerCommand(gamemodeCommand, handleGamemodeCommand);

    const nameCommand = {
        name: "rsp:name",
        description: "Name held items",
        permissionLevel: CommandPermissionLevel.Any,
        cheatsRequired: false,
        mandatoryParameters: [
            {
                name: "name",
                type: CustomCommandParamType.String
            }
        ]
    }
    registry.registerCommand(nameCommand, handleNameCommand);
    const inputCommand = {
        name: "rsp:input",
        description: "Link a wireless input or configure its cooldown",
        permissionLevel: CommandPermissionLevel.Any,
        cheatsRequired: true,
        mandatoryParameters: [
            {
                name: "rsp:input_mode",
                type: CustomCommandParamType.Enum
            }
        ],
        optionalParameters: [
            {
                name: "rsp:input_edge",
                type: CustomCommandParamType.Enum
            },
            {
                name: "ticks",
                type: CustomCommandParamType.Integer
            }
        ]
    };
    registry.registerCommand(inputCommand, handleInputCommand);
    const spawnCommand = {
        name: "rsp:spawn",
        description: "Teleports you to spawn",
        permissionLevel: CommandPermissionLevel.Any,
        cheatsRequired: true
    }
    registry.registerCommand(spawnCommand, handleSpawnCommand);
    registry.registerCommand({
        name: "rsp:structurecleanup",
        description: "Delete all temporary buffer structures",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        cheatsRequired: true
    }, handleStructureCleanupCommand);
    registry.registerCommand({
        name: "rsp:debug",
        description: "Inspect and delete dynamic properties",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        cheatsRequired: false
    }, handleDebugCommand);
    registry.registerCommand({
        name: "rsp:settings",
        description: "Open your personal settings",
        permissionLevel: CommandPermissionLevel.Any,
        cheatsRequired: false
    }, handleSettingsCommand);
    const wrCommand = {
        name: "rsp:wr",
        description: "Teleports you to the wr plot",
        permissionLevel: CommandPermissionLevel.Any,
        cheatsRequired: true
    }
    registry.registerCommand(wrCommand, handleWrCommand);
    const maintenanceMode = {
        name: "rsp:maintenance",
        description: "Toggles maintenance mode",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        cheatsRequired: true
    }
    registry.registerCommand(maintenanceMode, handleMaintenanceModeCommand);
    registry.registerCommand({
        name: "rsp:developer",
        description: "Manage server developers",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        cheatsRequired: true,
        mandatoryParameters: [
            {
                name: "rsp:developer_action",
                type: CustomCommandParamType.Enum
            }
        ],
        optionalParameters: [
            {
                name: "player",
                type: CustomCommandParamType.String
            }
        ]
    }, handleDeveloperCommand);
    const mailCommand = {
        name: "rsp:mail",
        description: "Manage your mailbox",
        permissionLevel: CommandPermissionLevel.Any,
        cheatsRequired: false,
        mandatoryParameters: [
            {
                name: "rsp:mail_action",
                type: CustomCommandParamType.Enum
            }
        ],
        optionalParameters: [
            {
                name: "playerOrNumber",
                type: CustomCommandParamType.String
            },
            {
                name: "message",
                type: CustomCommandParamType.String
            }
        ]
    };
    registry.registerCommand(mailCommand, handleMailCommand);
    const prefixCommand = {
        name: "rsp:prefix",
        description: "Set a name prefix",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        cheatsRequired: false,
        mandatoryParameters: [
            {
                name: "prefixName",
                type: CustomCommandParamType.String
            },
            {
                name: "prefixColour",
                type: CustomCommandParamType.String
            }
        ]
    }
    registry.registerCommand(prefixCommand, handlePrefixCommand);
    registry.registerCommand({
        name: "rsp.kms",
        description: "find a short rope and a tall ladder",
        permissionLevel: CommandPermissionLevel.Any,
        cheatsRequired: true
    }, handleKmsCommand);
/*    registry.registerCommand({
        name: "rsp.kys",
        permissionLevel: CommandPermissionLevel.Any,
        cheatsRequired: true
    }, handleKysCommand);*/
});
