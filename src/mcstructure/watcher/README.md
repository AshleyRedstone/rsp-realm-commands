# Bedrock Structure Watcher

Watches one Discord channel for `.mcstructure` attachments and saves them into
a Bedrock behavior pack's `structures` directory.

## Setup

1. Install Node.js 18 or newer.
2. Open `config.json`.
3. Set `botToken` to your existing Discord bot token.
4. Set `channelId` to the Discord channel used for structure uploads.
5. Adjust `structureDirectory` if necessary.
6. From this folder run:

   npm install
   npm start

## Default directory layout

If this folder is directly inside your BDS directory, the default configuration
writes structures to:

    ../behavior_packs/ImportStructure/structures

For example, uploading:

    Castle Entrance.mcstructure

is sanitised and saved as:

    castle_entrance.mcstructure

Uploading the same filename again replaces the existing structure atomically.

## Discord permissions

The bot needs access to the configured channel and permission to add reactions.
The watcher uses Discord's normal message events and attachment URLs.

## Configuration

- `botToken`: existing Discord bot token.
- `channelId`: channel to watch.
- `structureDirectory`: output directory, relative to this script or absolute.
- `maxFileSizeBytes`: maximum accepted downloaded file size. Default: 50 MiB.
- `checkNbtHeader`: reject files whose first byte is not NBT TAG_Compound (0x0A).

A successful message gets a ✅ reaction. If one or more attached structures
fail, the message gets ❌.

## Security

Filenames are sanitised and directory components are discarded, preventing
attachments from using names such as `../../file` to escape the configured
structure directory.

Do not commit `config.json` to a public repository while it contains your bot
token.
