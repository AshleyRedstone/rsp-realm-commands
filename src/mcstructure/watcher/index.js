
const fs = require("node:fs/promises");
const path = require("node:path");
const http = require("node:http");
const zlib = require("node:zlib");
const { spawn } = require("node:child_process");
const { Client, GatewayIntentBits } = require("discord.js");
const nbt = require("prismarine-nbt");
const config = require("./config.json");

const SUCCESS_REACTION = "✅";
const FAILURE_REACTION = "❌";

const pendingDirectory = path.resolve(
    __dirname,
    config.pendingDirectory ?? "./pending"
);

const failedDirectory = path.resolve(
    __dirname,
    config.failedDirectory ?? "./failed"
);

const port = config.port ?? 3000;

const serverDirectory = path.resolve(
    __dirname,
    config.serverDirectory ?? "."
);

const serverExecutable =
    config.serverExecutable ??
    (process.platform === "win32"
        ? "bedrock_server.exe"
        : "./bedrock_server");

const consoleChannelId = config.consoleChannelId;
const consoleBatchDelayMs = config.consoleBatchDelayMs ?? 1000;
const consoleMessageLimit = 1900;

let bedrockServer = null;
let consoleChannel = null;
let consoleBuffer = [];
let consoleFlushTimer = null;
let shuttingDown = false;
let apiServer = null;
let finishingShutdown = false;
let forceStopTimer = null;
let restarting = false;

// ============================================================
// Structure utilities
// ============================================================

function safeStructureName(filename) {
    const base = path.basename(filename);

    if (!base.toLowerCase().endsWith(".mcstructure")) {
        return null;
    }

    const stem = base
        .slice(0, -".mcstructure".length)
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, "_")
        .replace(/_+/g, "_")
        .replace(/^[_-]+|[_-]+$/g, "");

    return stem || null;
}

async function setReaction(message, emoji) {
    try {
        await message.react(emoji);
    } catch (error) {
        console.warn(
            `Could not react with ${emoji}: ${error.message}`
        );
    }
}

function simplifyTag(value) {
    return nbt.simplify(value);
}

function parseNbtBuffer(buffer) {
    return new Promise((resolve, reject) => {
        nbt.parse(buffer, "little", (error, data) => {
            if (error) {
                reject(error);
            } else {
                resolve(data);
            }
        });
    });
}

function getByteArrayBuffer(value) {
    if (Buffer.isBuffer(value)) {
        return value;
    }

    if (value instanceof Uint8Array) {
        return Buffer.from(value);
    }

    if (Array.isArray(value)) {
        return Buffer.from(
            value.map(byte => Number(byte) & 0xff)
        );
    }

    throw new Error(
        "Invalid .mcstructure: structure payload is not a byte array."
    );
}

async function parseMcstructure(buffer) {
    const outerTag = await parseNbtBuffer(buffer);
    const outer = simplifyTag(outerTag);

    if (
        !Array.isArray(outer.size) ||
        outer.size.length !== 3
    ) {
        throw new Error(
            "Invalid .mcstructure: missing size[3]."
        );
    }

    const [x, y, z] = outer.size.map(Number);

    if (
        ![x, y, z].every(
            value => Number.isInteger(value) && value > 0
        )
    ) {
        throw new Error(
            `Invalid .mcstructure: invalid dimensions ${outer.size}.`
        );
    }

    let structure;

    // Support both direct NBT compounds and compressed
    // structure payloads.

    if (
        outer.structure &&
        !Array.isArray(outer.structure) &&
        !Buffer.isBuffer(outer.structure) &&
        !(outer.structure instanceof Uint8Array) &&
        typeof outer.structure === "object"
    ) {
        structure = outer.structure;
    } else {
        const compression = Number(outer.compression ?? 0);

        const compressedBytes = getByteArrayBuffer(
            outer.structure
        );

        let innerBytes;

        if (compression === 1) {
            try {
                innerBytes = zlib.inflateSync(compressedBytes);
            } catch (error) {
                throw new Error(
                    `Could not decompress .mcstructure payload: ${error.message}`
                );
            }
        } else if (compression === 0) {
            innerBytes = compressedBytes;
        } else {
            throw new Error(
                `Unsupported .mcstructure compression type: ${compression}.`
            );
        }

        let innerTag;

        try {
            innerTag = await parseNbtBuffer(innerBytes);
        } catch (error) {
            throw new Error(
                `Could not parse the inner .mcstructure NBT: ${error.message}`
            );
        }

        structure = simplifyTag(innerTag);
    }

    const paletteRoot = structure?.palette?.default;

    if (
        !Array.isArray(paletteRoot?.block_palette) ||
        !Array.isArray(structure?.block_indices)
    ) {
        throw new Error(
            "Invalid .mcstructure: missing structure palette or block indices."
        );
    }

    const palette = paletteRoot.block_palette.map(
        (entry, index) => ({
            index,
            name: entry.name,
            states: entry.states ?? {},
            version: entry.version
        })
    );

    if (palette.length === 0) {
        throw new Error(
            "Invalid .mcstructure: block palette is empty."
        );
    }

    const expectedBlockCount = x * y * z;
    const blockIndices = structure.block_indices;

    if (
        !Array.isArray(blockIndices[0]) ||
        blockIndices[0].length !== expectedBlockCount
    ) {
        throw new Error(
                      `Invalid .mcstructure: first block_indices layer contains ` +
                        `${blockIndices[0]?.length ?? 0} entries; ` +
            `expected ${expectedBlockCount}.`
        );
    }

    return {
        formatVersion: outer.format_version,
        size: { x, y, z },
        palette,
        blockIndices,
        blockPositionData:
            paletteRoot.block_position_data ?? {},
        entities:
            structure.entities ?? []
    };
}

// ============================================================
// Structure downloads
// ============================================================

async function downloadAndQueue(attachment, name) {
    const response = await fetch(attachment.url);

    if (!response.ok) {
        throw new Error(
            `Discord CDN returned HTTP ` +
            `${response.status} ${response.statusText}`
        );
    }

    const buffer = Buffer.from(
        await response.arrayBuffer()
    );

    if (buffer.length === 0) {
        throw new Error("Downloaded file is empty.");
    }

    if (
        Number.isFinite(config.maxFileSizeBytes) &&
        config.maxFileSizeBytes > 0 &&
        buffer.length > config.maxFileSizeBytes
    ) {
        throw new Error(
            `File is ${buffer.length} bytes; ` +
            `limit is ${config.maxFileSizeBytes} bytes.`
        );
    }

    if (
        config.checkNbtHeader !== false &&
        buffer[0] !== 0x0a
    ) {
        throw new Error(
            `File does not look like an .mcstructure ` +
            `(first byte 0x${buffer[0]
                .toString(16)
                .padStart(2, "0")}, expected 0x0a).`
        );
    }

    const parsed = await parseMcstructure(buffer);

    await fs.mkdir(
        pendingDirectory,
        { recursive: true }
    );

    const destination = path.join(
        pendingDirectory,
        `${name}.json`
    );

    const temporary = `${destination}.tmp`;

    try {
        await fs.writeFile(
            temporary,
            JSON.stringify(parsed)
        );

        await fs.rename(temporary, destination);
    } catch (error) {
        await fs.rm(
            temporary,
            { force: true }
        ).catch(() => {});

        throw error;
    }

    return {
        bytes: buffer.length,
        parsed,
        destination
    };
}

// ============================================================
// Pending structure API
// ============================================================

async function listPending() {
    await fs.mkdir(
        pendingDirectory,
        { recursive: true }
    );

    const entries = await fs.readdir(
        pendingDirectory,
        { withFileTypes: true }
    );

    const result = [];

    for (const entry of entries) {
        if (
            !entry.isFile() ||
            !entry.name.endsWith(".json")
        ) {
            continue;
        }

        const name = entry.name.slice(0, -5);

        const file = path.join(
            pendingDirectory,
            entry.name
        );

        const stat = await fs.stat(file);

        result.push({
            name,
            updatedAt: stat.mtimeMs
        });
    }

    result.sort(
        (a, b) => a.name.localeCompare(b.name)
    );

    return result;
}

function sendJson(res, status, value) {
    const body = JSON.stringify(value);

    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(body),
        "Cache-Control": "no-store"
    });

    res.end(body);
}

function decodeStructureName(pathname) {
    const prefix = "/structures/";

    if (!pathname.startsWith(prefix)) {
        return null;
    }

    const encoded = pathname.slice(prefix.length);

    if (!encoded || encoded.includes("/")) {
        return null;
    }

    let name;

    try {
        name = decodeURIComponent(encoded);
    } catch {
        return null;
    }

    return /^[a-z0-9_-]+$/.test(name)
        ? name
        : null;
}

async function startApi() {
    await fs.mkdir(
        pendingDirectory,
        { recursive: true }
    );

    apiServer = http.createServer(async (req, res) => {
        try {
            const url = new URL(
                req.url,
                `http://${req.headers.host ?? "127.0.0.1"}`
            );

            // Health check

            if (
                req.method === "GET" &&
                url.pathname === "/health"
            ) {
                return sendJson(res, 200, { ok: true });
            }

            // List pending imports

            if (
                req.method === "GET" &&
                url.pathname === "/structures"
            ) {
                return sendJson(
                    res,
                    200,
                    await listPending()
                );
            }

            const isFailure = url.pathname.endsWith("/fail");

            const structurePath = isFailure
                ? url.pathname.slice(0, -5)
                : url.pathname;

            const name = decodeStructureName(structurePath);

            // Archive unsuccessful imports

            if (
                name &&
                isFailure &&
                req.method === "POST"
            ) {
                await fs.mkdir(
                    failedDirectory,
                    { recursive: true }
                );

                const source = path.join(
                    pendingDirectory,
                    `${name}.json`
                );

                let target = path.join(
                    failedDirectory,
                    `${name}.json`
                );

                try {
                    await fs.access(target);

                    target = path.join(
                        failedDirectory,
                        `${name}-${Date.now()}.json`
                    );
                } catch (error) {
                    if (error.code !== "ENOENT") {
                        throw error;
                    }
                }

                try {
                    await fs.rename(source, target);
                } catch (error) {
                    if (error.code !== "ENOENT") {
                        throw error;
                    }

                    return sendJson(res, 200, {
                        ok: true,
                        name,
                        alreadyRemoved: true
                    });
                }

                console.warn(
                    `Archived failed structure ${name}.`
                );

                return sendJson(res, 200, {
                    ok: true,
                    name,
                    archived: true
                });
            }

            // Retrieve an individual pending structure

            if (
                name &&
                !isFailure &&
                req.method === "GET"
            ) {
                const file = path.join(
                    pendingDirectory,
                    `${name}.json`
                );

                try {
                    const body = await fs.readFile(file);

                    res.writeHead(200, {
                        "Content-Type":
                            "application/json; charset=utf-8",
                        "Content-Length": body.length,
                        "Cache-Control": "no-store"
                    });

                    return res.end(body);
                } catch (error) {
                    if (error.code === "ENOENT") {
                        return sendJson(res, 404, {
                            error: "Structure not found."
                        });
                    }

                    throw error;
                }
            }

            // Acknowledge a successful import

            if (
                name &&
                !isFailure &&
                req.method === "DELETE"
            ) {
                const file = path.join(
                    pendingDirectory,
                    `${name}.json`
                );

                try {
                    await fs.unlink(file);

                    console.log(
                        `Acknowledged ${name}; removed it from pending.`
                    );

                    return sendJson(res, 200, {
                        ok: true,
                        name
                    });
                } catch (error) {
                    if (error.code === "ENOENT") {
                        return sendJson(res, 200, {
                            ok: true,
                            name,
                            alreadyRemoved: true
                        });
                    }

                    throw error;
                }
            }

            return sendJson(res, 404, {
                error: "Not found."
            });

        } catch (error) {
            console.error("API request failed:", error);

            return sendJson(res, 500, {
                error: "Internal server error."
            });
        }
    });

    apiServer.listen(port, "127.0.0.1", () => {
        console.log(
            `Structure API: http://127.0.0.1:${port}`
        );

        console.log(
            `Pending directory: ${pendingDirectory}`
        );
    });
}

// ============================================================
// Discord console mirror
// ============================================================

function stripAnsi(text) {
    return text.replace(
        /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g,
        ""
    );
}

function escapeDiscordCodeBlock(text) {
    return text.replace(/```/g, "'''");
}

function queueConsoleText(text) {
    const cleaned = stripAnsi(
        String(text)
    ).replace(/\r/g, "");

    if (!cleaned) {
        return;
    }

    consoleBuffer.push(cleaned);

    if (consoleFlushTimer === null) {
        consoleFlushTimer = setTimeout(() => {
            consoleFlushTimer = null;
            void flushConsoleToDiscord();
        }, consoleBatchDelayMs);
    }
}

async function sendConsoleChunk(text) {
    if (!consoleChannel || !text) {
        return;
    }

    try {
        await consoleChannel.send({
            content:
                "```\n" +
                escapeDiscordCodeBlock(text) +
                "\n```",

            allowedMentions: {
                parse: []
            }
        });
    } catch (error) {
        process.stderr.write(
            `Failed to send BDS console output ` +
            `to Discord: ${error}\n`
        );
    }
}

async function flushConsoleToDiscord() {
    if (consoleBuffer.length === 0) {
        return;
    }

    const text = consoleBuffer.join("");
    consoleBuffer = [];

    if (!consoleChannel) {
        return;
    }

    const lines = text.split("\n");
    let chunk = "";

    for (const line of lines) {
        const addition = `${line}\n`;

        if (addition.length > consoleMessageLimit) {
            if (chunk) {
                await sendConsoleChunk(chunk.trimEnd());
                chunk = "";
            }

            for (
                let i = 0;
                i < addition.length;
                i += consoleMessageLimit
            ) {
                const part = addition.slice(
                    i,
                    i + consoleMessageLimit
                );

                if (part.trim()) {
                    await sendConsoleChunk(part.trimEnd());
                }
            }

            continue;
        }

        if (
            (chunk + addition).length >
            consoleMessageLimit
        ) {
            await sendConsoleChunk(chunk.trimEnd());
            chunk = "";
        }

        chunk += addition;
    }

    if (chunk.trim()) {
        await sendConsoleChunk(chunk.trimEnd());
    }
}

// ============================================================
// Discord console channel
// ============================================================

async function prepareConsoleChannel() {
    if (!consoleChannelId) {
        console.warn(
            "consoleChannelId is not set; " +
            "BDS console mirroring is disabled."
        );

        return;
    }

    try {
        const channel = await client.channels.fetch(
            consoleChannelId
        );

        if (!channel || !channel.isTextBased()) {
            throw new Error(
                "Configured consoleChannelId " +
                "is not a text-based Discord channel."
            );
        }

        consoleChannel = channel;

        console.log(
            `Mirroring BDS console to Discord channel ${consoleChannelId}`
        );
    } catch (error) {
        console.error(
            "Could not initialise Discord console channel:",
            error
        );
    }
}

// ============================================================
// Bedrock Dedicated Server
// ============================================================

async function announceServerLifecycle(content) {
    const channelId = config.relayChannelId ?? config.channelId;
    if (!channelId) return;

    try {
        const channel = await client.channels.fetch(channelId);

        if (!channel?.isTextBased()) {
            throw new Error("Invalid relay channel");
        }

        await channel.send({
            content,
            allowedMentions: { parse: [] }
        });
    } catch (error) {
        console.warn(
            "[BDS] Lifecycle notification failed:",
            error.message
        );
    }
}

function restartBedrockServer() {
    if (restarting || shuttingDown) {
        return;
    }

    if (!bedrockServer?.stdin?.writable) {
        return;
    }

    restarting = true;

    console.log("[BDS] Restarting server...");
    queueConsoleText("[BDS] Restarting server...\n");

    bedrockServer.stdin.write("stop\n");
}

function startBedrockServer() {
    if (bedrockServer || shuttingDown) {
        return;
    }

    const executablePath = path.isAbsolute(serverExecutable)
        ? serverExecutable
        : path.resolve(serverDirectory, serverExecutable);

    console.log(`Starting BDS: ${executablePath}`);

    bedrockServer = spawn(executablePath, [], {
        cwd: serverDirectory,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"]
    });

    bedrockServer.stdin.on("error", error => {
        if (!shuttingDown && error.code !== "EPIPE") {
            console.error("BDS stdin error:", error);
        }
    });

    bedrockServer.stdout.setEncoding("utf8");
    bedrockServer.stderr.setEncoding("utf8");

    let started = false;
let startupBuffer = "";
let startupAnnouncement = Promise.resolve();

bedrockServer.stdout.on("data", data => {
    if (!started) {
        startupBuffer = (startupBuffer + data).slice(-4096);

        if (/Server started\./i.test(startupBuffer)) {
            started = true;
            startupBuffer = "";

            startupAnnouncement = announceServerLifecycle(
                "✅ **Server has started**"
            );
        }
    }

    process.stdout.write(data);
    queueConsoleText(data);
});

    bedrockServer.stderr.on("data", data => {
        process.stderr.write(data);
        queueConsoleText(data);
    });

    bedrockServer.on("error", error => {
        console.error("Failed to start BDS:", error);
    });

    // Automatically stop the watcher when BDS exits.

    bedrockServer.on("close", async (code, signal) => {
    const message =
        `[BDS] Process exited ` +
        `(code=${code ?? "null"}, ` +
        `signal=${signal ?? "none"}).`;

    console.log(message);
    queueConsoleText(`${message}\n`);

    await startupAnnouncement;

    if (started || code !== 0 || signal) {
        await announceServerLifecycle(
            code === 0 && !signal
                ? "🛑 **Server has stopped**"
                : started
                    ? "⚠️ **Server has crashed**"
                    : "⚠️ **Server failed to start**"
        );
    }

    bedrockServer = null;

    if (restarting && !shuttingDown) {
        restarting = false;

        console.log("[BDS] Starting server again...");

        startBedrockServer();
        return;
    }

    await finishShutdown(code === 0 ? 0 : 1);
});

}
    // Forward terminal input directly to BDS.

    process.stdin.setEncoding("utf8");
process.stdin.resume();

process.stdin.on("data", data => {
    if (data.trim().toLowerCase() === "restart") {
        restartBedrockServer();
        return;
    }

    if (bedrockServer?.stdin?.writable) {
        bedrockServer.stdin.write(data);
    }
});

// ============================================================
// Graceful shutdown
// ============================================================

async function finishShutdown(exitCode = 0) {
    if (finishingShutdown) {
        return;
    }

    finishingShutdown = true;
    shuttingDown = true;

    clearTimeout(forceStopTimer);
    clearTimeout(consoleFlushTimer);

    consoleFlushTimer = null;

    // Release terminal input.

    process.stdin.pause();

    console.log("[Watcher] Shutting down...");

    // Ensure Node.js exits even if Discord or HTTP hangs.

    const deadline = setTimeout(() => {
        process.exit(exitCode);
    }, 5000);

    try {
        await Promise.allSettled([
            flushConsoleToDiscord(),

            new Promise(resolve => {
                if (!apiServer) {
                    return resolve();
                }

                apiServer.close(() => resolve());
                apiServer.closeAllConnections?.();
            })
        ]);

    } finally {
        try {
            await client.destroy();
        } finally {
            clearTimeout(deadline);
            process.exit(exitCode);
        }
    }
}

async function shutdown() {
    if (shuttingDown) {
        return;
    }

    shuttingDown = true;

    const server = bedrockServer;

    if (!server) {
        await finishShutdown();
        return;
    }

    console.log("Stopping BDS...");

    // Request a normal Minecraft shutdown first.

    if (server.stdin?.writable) {
        server.stdin.write("stop\n", error => {
            if (
                error &&
                server.exitCode === null &&
                server.signalCode === null
            ) {
                server.kill();
            }
        });
    }

    // Force termination only if BDS fails to stop.

    forceStopTimer = setTimeout(() => {
        if (
            server.exitCode === null &&
            server.signalCode === null
        ) {
            console.warn(
                "BDS did not stop in time; terminating process."
            );

            server.kill("SIGKILL");
        }
    }, 15000);

    // The BDS close event finishes watcher shutdown.
}

// ============================================================
// Discord client
// ============================================================

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent
    ]
});

client.once("clientReady", async () => {
    console.log(
        `Logged in as ${client.user.tag}`
    );

    console.log(
        `Watching Discord channel ${config.channelId}`
    );

    await prepareConsoleChannel();

    startBedrockServer();
});

// ============================================================
// Discord message listener
// ============================================================

client.on("messageCreate", async message => {

    // =========================================================
    // Discord console commands
    // =========================================================

    if (message.channelId === consoleChannelId) {
        if (message.author.bot || message.webhookId) {
            return;
        }

        const prefix = config.consoleCommandPrefix ?? "!";

        if (
            !prefix ||
            !message.content.startsWith(prefix)
        ) {
            return;
        }

        const command = message.content
            .slice(prefix.length)
            .trim();

        if (!command || /[\r\n\0]/.test(command)) {
            await message.reply(
                "❌ Invalid console command."
            );

            return;
        }

        if (!bedrockServer?.stdin?.writable) {
            await message.reply(
                "❌ The Bedrock server is not running."
            );

            return;
        }

        if (command.toLowerCase() === "restart") {
    restartBedrockServer();
    await message.react("🔄");
    return;
}

        try {
            bedrockServer.stdin.write(command + "\n");

            console.log(
                `[DISCORD CONSOLE] ${message.author.tag}: ${command}`
            );

            await message.react("✅");

        } catch (error) {
            console.error(
                "Discord console command failed:",
                error
            );

            await message.reply(
                "❌ Could not submit the command to BDS."
            );
        }

        return;
    }

    // =========================================================
    // Structure upload handling
    // =========================================================

    if (message.channelId !== config.channelId) {
        return;
    }

    console.log(
        `[MESSAGE] ` +
        `channel=${message.channelId} ` +
        `author=${message.author?.tag} ` +
        `attachments=${message.attachments.size}`
    );

    for (const attachment of message.attachments.values()) {
        console.log(
            `[ATTACHMENT] ` +
            `name=${attachment.name} ` +
            `size=${attachment.size}`
        );
    }

    const structures = [
        ...message.attachments.values()
    ].filter(
        attachment =>
            attachment.name &&
            attachment.name
                .toLowerCase()
                .endsWith(".mcstructure")
    );

    if (structures.length === 0) {
        return;
    }

    console.log(
        `[IMPORT] Found ${structures.length} structure attachment(s)`
    );

    let failed = false;

    for (const attachment of structures) {
        const name = safeStructureName(attachment.name);

        if (!name) {
            failed = true;

            console.error(
                `Could not derive a safe structure name ` +
                `from "${attachment.name}".`
            );

            continue;
        }

        try {
            console.log(
                `Parsing ${attachment.name} ` +
                `from ${message.author.tag}...`
            );

            const { bytes, parsed } =
                await downloadAndQueue(attachment, name);

            console.log(
                `Queued ${name}: ` +
                `${parsed.size.x}x` +
                `${parsed.size.y}x` +
                `${parsed.size.z}, ` +
                `${parsed.palette.length} palette entries ` +
                `(${bytes} source bytes)`
            );

        } catch (error) {
            failed = true;

            console.error(
                `Failed to queue ${attachment.name}:`,
                error
            );
        }
    }

    await setReaction(
        message,
        failed ? FAILURE_REACTION : SUCCESS_REACTION
    );
});

// ============================================================
// Error handling
// ============================================================

client.on("error", error => {
    console.error("Discord client error:", error);
});

process.on("unhandledRejection", error => {
    console.error("Unhandled rejection:", error);
});

process.on("SIGINT", () => {
    void shutdown();
});

process.on("SIGTERM", () => {
    void shutdown();
});

// ============================================================
// Configuration checks
// ============================================================

if (
    !config.botToken ||
    config.botToken === "YOUR_BOT_TOKEN"
) {
    throw new Error("Set botToken in config.json.");
}

if (
    !config.channelId ||
    config.channelId === "YOUR_STRUCTURE_CHANNEL_ID"
) {
    throw new Error("Set channelId in config.json.");
}

// ============================================================
// Start
// ============================================================

void startApi();

void client.login(config.botToken);

