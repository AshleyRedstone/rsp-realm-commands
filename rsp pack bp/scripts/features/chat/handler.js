import { system, world } from "@minecraft/server";
import { getFormattedName } from "./prefix.js";
import { processPing } from "./ping.js";

const processors = new Map();

export function registerChatProcessor({ id, priority = 0, process }) {
    if (!id || typeof process !== "function" || processors.has(id)) {
        throw new Error(`Invalid or duplicate chat processor: ${id}`);
    }
    processors.set(id, { priority, process });
}

registerChatProcessor({ id: "ping", priority: 200, process: processPing });

function relayToDiscord(username, message) {
    try {
        const payload = encodeURIComponent(JSON.stringify({ username, message }));
        world.getDimension("overworld").runCommand(`scriptevent rsp:original_chat ${payload}`);
    } catch (error) {
        console.warn(`[RSP Chat] Failed to relay message to DiscordCC: ${error}`);
    }
}

let queue = Promise.resolve();

async function deliverChat(chat) {
    const ordered = [...processors.values()].sort((a, b) => a.priority - b.priority);
    await Promise.all(chat.recipientIds.map(async id => {
        const recipient = world.getAllPlayers().find(player => player.id === id);
        if (!recipient) return;
        const context = { ...chat, recipient, message: chat.originalMessage };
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
            if (recipient.isValid) recipient.sendMessage(`${chat.senderName} ${context.message}`);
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
        relayToDiscord(sender.name, originalMessage);
        try { chat.senderName = getFormattedName(sender); } catch (error) {
            console.warn(`[RSP Chat] Prefix formatting failed: ${error}`);
        }
        queue = queue.then(() => deliverChat(chat)).catch(error => {
            console.warn(`[RSP Chat] Delivery failed: ${error}`);
        });
    });
});
