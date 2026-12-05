import { system, world } from "@minecraft/server";
import { getFormattedName, getPlayerPrefixes } from "./prefix.js";
import { processPing } from "./ping.js";

import { getTranslationPreferences, processTranslation } from "./translation.js";
import { requestTranslation } from "../../utils/translation_client.js";

const processors = new Map();

export function registerChatProcessor({ id, priority = 0, process }) {
    if (!id || typeof process !== "function" || processors.has(id)) {
        throw new Error(`Invalid or duplicate chat processor: ${id}`);
    }
    processors.set(id, { priority, process });
}

registerChatProcessor({ id: "translation", priority: 100, process: processTranslation });
registerChatProcessor({ id: "ping", priority: 200, process: processPing });

function relayToDiscord(username, message, displayName) {
    try {
        const payload = encodeURIComponent(JSON.stringify({ username, message, displayName }));
        world.getDimension("overworld").runCommand(`scriptevent rsp:original_chat ${payload}`);
    } catch (error) {
        console.warn(`[RSP Chat] Failed to relay message to DiscordCC: ${error}`);
    }
}

let queue = Promise.resolve();

function formatChatMessage(message) {
    return message.replace(/&([0-9a-w])/gi, (_, code) => {
        return `§${code.toLowerCase()}`;
    });
}

async function deliverChat(chat) {
    const ordered = [...processors.values()].sort((a, b) => a.priority - b.priority);
    const recipients = world.getAllPlayers().filter(player => chat.recipientIds.includes(player.id));
    const preferences = new Map();
    for (const recipient of recipients) {
        if (recipient.id === chat.senderId) continue;
        try { preferences.set(recipient.id, getTranslationPreferences(recipient)); }
        catch (error) { console.warn(`[RSP Translation] Preferences: ${error}`); }
    }
    const targets = [...new Set([...preferences.values()].filter(p => p.enabled).map(p => p.primary))];
    const translationRequest = targets.length ? Promise.all(Array.from({ length: Math.ceil(targets.length / 32) }, (_, i) => requestTranslation(chat.originalMessage, targets.slice(i * 32, i * 32 + 32)).catch(error => {
        console.warn(`[RSP Translation] ${error}`);
        return null;
    }))).then(results => ({
        source: results.find(result => result?.source)?.source,
        translations: Object.assign({}, ...results.map(result => result?.translations ?? {})),
        errors: Object.assign({}, ...results.map(result => result?.errors ?? {}))
    })) : null;
    await Promise.all(recipients.map(async recipient => {
        const context = { ...chat, recipient, message: chat.originalMessage, translationPreferences: preferences.get(recipient.id), translationRequest };
        for (const { process } of ordered) {
            const previous = context.message;
            try {
                await process(context);
            } catch (error) {
                context.message = previous;
                console.warn(`[RSP Chat] Processor failed: ${error}`);
            }
        }
        try {
            if (!recipient.isValid) return;

            const message = formatChatMessage(context.message);

            recipient.sendMessage(
                chat.formatParts
                    ? chat.formatParts.join(message)
                    : `${chat.senderName} ${message}`
            );
        } catch (error) {
            console.warn(`[RSP Chat] Delivery failed: ${error}`);
        }
    }));
}

world.beforeEvents.chatSend.subscribe(event => {
    if (event.cancel) return;
    const sender = event.sender;
    const originalMessage = event.message;
    event.cancel = true;
    system.run(() => {
        const chat = {
            senderId: sender.id,
            senderName: `<${sender.name}>`,
            originalMessage,
            recipientIds: world.getAllPlayers().map(player => player.id)
        };
        let displayName = sender.name;
        try {
            displayName = [...getPlayerPrefixes(sender).map(({ name }) => `[${name}]`), sender.name].join(" ").replace(/§./g, "");
        } catch (error) {
            console.warn(`[RSP Chat] Discord prefix formatting failed: ${error}`);
        }
        relayToDiscord(sender.name, originalMessage, displayName);
        try { chat.senderName = getFormattedName(sender); } catch (error) {
            console.warn(`[RSP Chat] Prefix formatting failed: ${error}`);
        }
        queue = queue.then(() => deliverChat(chat)).catch(error => {
            console.warn(`[RSP Chat] Delivery failed: ${error}`);
        });
    });
});

// Incoming Discord messages use the same queue, without relaying back.
system.afterEvents.scriptEventReceive.subscribe(event => {
    if (event.id !== "rsp:discord_chat") return;
    try {
        const data = JSON.parse(decodeURIComponent(event.message));
        if (typeof data.message !== "string" || !Array.isArray(data.formatParts) ||
            !data.formatParts.every(part => typeof part === "string")) return;
        const chat = {
            senderId: null,
            originalMessage: data.message,
            formatParts: data.formatParts,
            recipientIds: world.getAllPlayers().map(player => player.id)
        };
        queue = queue.then(() => deliverChat(chat)).catch(error => {
            console.warn(`[RSP Chat] Discord delivery failed: ${error}`);
        });
    } catch (error) {
        console.warn(`[RSP Chat] Invalid Discord payload: ${error}`);
    }
});
