# Deploying CraftRelay on Railway

CraftRelay runs as a persistent Node.js backend service that keeps Minecraft bot connections alive independently of browser sessions.

## Prerequisites
- A Railway account with an always-on plan (free/trial tiers sleep or exhaust credits and cannot guarantee 24/7 bot uptime).
- Your CraftRelay repository pushed to GitHub (see `GITHUB_SETUP.md`).
- **Node.js 22+**.

## 1. Create the Service
1. In Railway, click **New Project** -> **Deploy from GitHub repo** and select your CraftRelay repository.
2. Railway automatically reads `railway.json`:
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `NODE_ENV=production npm start`
   - **Healthcheck Path**: `/api/health`

## 2. Attach a Persistent Volume
Bot configurations, preferences, and Microsoft token caches live in `DATA_DIR`:
1. Open your Railway service -> **Volumes** -> **Add Volume**.
2. Set Mount Path to `/data`.
3. Set `DATA_DIR=/data` in **Variables**.

## 3. Configure Environment Variables
Add these variables in Railway -> **Variables**:
- `NODE_ENV=production`
- `TRUST_PROXY=true`
- `DATA_DIR=/data`
- `APP_URL=https://<your-service>.up.railway.app`
- `MAX_GLOBAL_BOTS=25`

> **Access Note**: CraftRelay does not enforce an application login wall. If you expose your Railway URL publicly, place it behind Railway Private Networking or an access proxy (such as Cloudflare Access).

## 4. Verify WebSocket & Health
- Visit `https://<your-service>.up.railway.app/api/health` — it should return `{"status":"ok", ...}`.
- Railway supports `wss://` WebSockets natively on the public HTTPS port.
- Graceful shutdowns on redeploy send `SIGTERM`, which triggers `botManager.shutdownAll()` to disconnect active bots cleanly and save uptime.
