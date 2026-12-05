# CraftRelay — Minecraft Bot Hosting Platform

CraftRelay is a full-stack Minecraft bot hosting platform built with React, TypeScript, Tailwind CSS, Express, WebSockets, Mineflayer (Java Edition), and `bedrock-protocol` (Bedrock Edition & Geyser/Floodgate).

## Core Capabilities

- **Direct Management Workspace**: Opens directly into the dashboard, bot manager, live console, and AFK settings without a login gate.
- **Dual-Protocol Bot Engines**:
  - **Java Edition (`mineflayer`)**: Full TCP Minecraft client supporting physics, chat, inventory/world block inspection, walking, jumping, sneaking, looking, and permitted block breaking.
  - **Bedrock & Geyser/Floodgate (`bedrock-protocol`)**: Native RakNet UDP client supporting Bedrock Dedicated Servers and Java servers running GeyserMC + Floodgate.
- **Smart AFK Controller**:
  - Randomized, jittered intervals for random walking, jumping, sneaking, looking around, and explicit opt-in block breaking (Java only).
  - Task mutex prevents overlapping movement routines; all timers stop cleanly on disconnect/stop.
- **Legitimate Authentication**:
  - Supports Offline/Cracked mode (where permitted by server rules) and official **Microsoft Device Code OAuth** via `prismarine-auth`.
  - Microsoft tokens remain cached privately on the server inside `DATA_DIR/auth_cache/` and are never exposed in frontend code or console logs.
- **Isolated Multi-Bot Architecture**:
  - Each bot runs in an isolated `BotSession` with its own uptime counter, console ring buffer, AFK controller, and exponential-backoff reconnection controller.
  - Uncaught socket/protocol errors in one bot do not crash other bots or the host server.
- **Real-Time WebSocket Console**:
  - `/ws` stream pushing live connection states, coordinates/health telemetry, chat messages, and separate safe bot commands (`help`, `status`, `pos`, `players`, `jump`, `sneak`, `look`, `afk start`, `afk stop`, `respawn`, `reconnect`, `clear`).
  - Arbitrary server-side shell execution is never exposed.

---

## Project Structure

```text
├── server.ts                       # Express + WebSocket + Vite/Static entry point
├── server/
│   ├── bot/
│   │   ├── afkController.ts        # Randomized non-overlapping AFK scheduler
│   │   ├── botManager.ts           # Centralized multi-bot lifecycle & resource limits
│   │   ├── botSession.ts           # Isolated bot runtime, uptime, logs, reconnects
│   │   └── engines/
│   │       ├── types.ts            # Common adapter interface
│   │       ├── javaEngine.ts       # Mineflayer Java Edition implementation
│   │       └── bedrockEngine.ts    # bedrock-protocol Bedrock & Geyser implementation
│   ├── config/env.ts               # Validated runtime environment configuration
│   ├── middleware/security.ts      # Rate limiters & Zod input validation schemas
│   ├── routes/
│   │   ├── settingsRoutes.ts       # Persistent hosting preferences
│   │   └── botRoutes.ts            # Bot CRUD, start/stop/restart, logs, chat, commands
│   ├── storage/store.ts            # Atomic JSON persistence & isolated auth caches
│   └── ws/wsServer.ts              # Real-time WebSocket broadcaster
└── src/
    ├── shared/types.ts             # Shared TypeScript interfaces & defaults
    ├── lib/                        # API client & formatters
    ├── hooks/useRealtimeBots.ts    # WebSocket client & live uptime clock sync
    └── components/                 # Dashboard, Bot Manager, Console, Settings
```

---

## Java vs. Geyser/Floodgate vs. Native Bedrock

| Feature | Java Direct (`mineflayer`) | Geyser / Floodgate (`bedrock-protocol`) | Native Bedrock (`bedrock-protocol`) |
| --- | --- | --- | --- |
| Transport | TCP (default `25565`) | RakNet UDP (default `19132`) | RakNet UDP (default `19132`) |
| Target Server | Vanilla / Paper / Spigot / Fabric / Forge | Java server with GeyserMC + Floodgate | Bedrock Dedicated Server / Nukkit |
| Offline Mode | Supported if `online-mode=false` | Supported if Geyser `auth-type: offline` | Supported if `online-mode=false` |
| Microsoft Auth | Official Java Microsoft OAuth | Xbox Live / Bedrock Microsoft OAuth | Xbox Live / Bedrock Microsoft OAuth |
| AFK Walk/Jump/Sneak/Look | Full physics support | Packet-level (`move_player` / `player_action`) | Packet-level (`move_player` / `player_action`) |
| AFK Block Breaking | Supported (explicit opt-in + allowlist) | Disabled gracefully (requires chunk state) | Disabled gracefully (requires chunk state) |

---

## Local Development

Requires **Node.js 22+**.

```bash
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:3000` directly into the CraftRelay dashboard.

### Production Build & Run

```bash
npm run build
NODE_ENV=production npm start
```

---

## Deployment Guides

- [GitHub Setup Guide](./GITHUB_SETUP.md)
- [Railway Deployment Guide](./DEPLOYMENT_RAILWAY.md)
- [Render Deployment Guide](./DEPLOYMENT_RENDER.md)
