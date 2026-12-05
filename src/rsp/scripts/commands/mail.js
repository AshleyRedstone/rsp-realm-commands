
import { system, world } from "@minecraft/server";
import {
    getCommandPlayer,
    success,
    failure
} from "../utils/helper_functions.js";
import { getKnownPlayer } from "../utils/known_players.js";

const MAIL_PROPERTY = "rsp:mail:";
const MAX_MAIL = 100;
const MAX_MESSAGE_LENGTH = 256;

function getMailProperty(name) {
    return MAIL_PROPERTY + encodeURIComponent(
        name.trim().toLowerCase()
    );
}

function loadMail(name) {
    const stored = world.getDynamicProperty(
        getMailProperty(name)
    );

    if (typeof stored !== "string") return [];

    const parsed = JSON.parse(stored);

    if (!Array.isArray(parsed)) {
        throw new Error("Invalid mailbox data");
    }

    return parsed;
}

function saveMail(name, mail) {
    world.setDynamicProperty(
        getMailProperty(name),
        mail.length > 0
            ? JSON.stringify(mail)
            : undefined
    );
}

function sendTranslated(player, key, ...args) {
    player.sendMessage({
        translate: `rsp.mail.${key}`,
        with: args.map(String)
    });
}

function listMail(player) {
    const mail = loadMail(player.name);

    if (mail.length === 0) {
        sendTranslated(player, "empty");
        return;
    }

    const unread = mail.filter(entry => !entry.read).length;

    sendTranslated(
        player,
        "list.title",
        mail.length,
        unread
    );

    for (const [index, entry] of mail.entries()) {
        sendTranslated(
            player,
            entry.read
                ? "list.read"
                : "list.unread",
            index + 1,
            entry.sender
        );
    }
}

function readMail(player, number) {
    const mail = loadMail(player.name);
    const index = Number(number) - 1;

    if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= mail.length
    ) {
        sendTranslated(player, "invalid_number");
        return;
    }

    const entry = mail[index];

    entry.read = true;
    saveMail(player.name, mail);

    sendTranslated(player, "read.title", index + 1);
    sendTranslated(player, "read.sender", entry.sender);
    sendTranslated(
        player,
        "read.date",
        new Date(entry.timestamp)
            .toISOString()
            .replace("T", " ")
            .slice(0, 16) + " UTC"
    );

    sendTranslated(player, "read.message", entry.message);
}

function sendMail(player, recipient, message) {
    recipient = recipient?.trim();
    message = message?.trim();

    if (!recipient || !message) {
        sendTranslated(player, "send.usage");
        return;
    }

    const knownPlayer = getKnownPlayer(recipient);

    if (!knownPlayer) {
        sendTranslated(
            player,
            "send.unknown_player",
            recipient
        );
        return;
    }

    recipient = knownPlayer;

    if (message.length > MAX_MESSAGE_LENGTH) {
        sendTranslated(
            player,
            "send.too_long",
            MAX_MESSAGE_LENGTH
        );
        return;
    }

    const mail = loadMail(recipient);

    if (mail.length >= MAX_MAIL) {
        sendTranslated(player, "send.full", recipient);
        return;
    }

    mail.push({
        sender: player.name,
        message,
        timestamp: Date.now(),
        read: false
    });

    saveMail(recipient, mail);

    sendTranslated(player, "send.success", recipient);

    const target = world.getAllPlayers().find(
        target =>
            target.name.toLowerCase() ===
            recipient.toLowerCase()
    );

    if (target) {
        sendTranslated(
            target,
            "notification.received",
            player.name
        );
    }
}

function deleteMail(player, number) {
    const mail = loadMail(player.name);
    const index = Number(number) - 1;

    if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= mail.length
    ) {
        sendTranslated(player, "invalid_number");
        return;
    }

    mail.splice(index, 1);
    saveMail(player.name, mail);

    sendTranslated(player, "delete.success", index + 1);
}

function clearMail(player) {
    const mail = loadMail(player.name);

    saveMail(player.name, []);

    sendTranslated(player, "clear.success", mail.length);
}

export function handleMailCommand(
    origin,
    action,
    argument,
    message
) {
    const player = getCommandPlayer(origin);

    if (!player) return failure();

    system.run(() => {
        try {
            switch (action) {
                case "read":
                    if (argument === undefined) {
                        listMail(player);
                    } else {
                        readMail(player, argument);
                    }
                    break;

                case "send":
                    sendMail(player, argument, message);
                    break;

                case "delete":
                    deleteMail(player, argument);
                    break;

                case "clear":
                    clearMail(player);
                    break;

                default:
                    sendTranslated(player, "invalid_action");
                    break;
            }
        } catch (error) {
            console.warn(`[Mail] ${error}`);
            sendTranslated(player, "error");
        }
    });

    return success();
}

world.afterEvents.playerSpawn.subscribe(event => {
    if (!event.initialSpawn) return;

    const player = event.player;

    system.runTimeout(() => {
        if (!player.isValid) return;

        try {
            const unread = loadMail(player.name)
                .filter(entry => !entry.read)
                .length;

            if (unread > 0) {
                sendTranslated(
                    player,
                    "notification.unread",
                    unread
                );
            }
        } catch (error) {
            console.warn(`[Mail] ${error}`);
        }
    }, 20);
});
