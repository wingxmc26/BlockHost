# Deploying CraftRelay on Render

Because Minecraft bots maintain persistent TCP (Java) and UDP (Bedrock/Geyser) sockets in the Node.js backend, **do not use Render's Free Web Service tier** (which spins down after 15 minutes of HTTP inactivity and does not support Persistent Disks).

## Prerequisites
- A Render account on a paid always-on instance plan (e.g., **Starter** or higher).
- Your CraftRelay repository pushed to GitHub (see `GITHUB_SETUP.md`).

## Option A: Deploy via `render.yaml` Blueprint (Recommended)
1. In the Render Dashboard, click **New +** -> **Blueprint**.
2. Connect your GitHub repository. Render automatically detects `render.yaml`, which provisions:
   - **Service Type**: Persistent Web Service (`plan: starter`)
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `NODE_ENV=production npm start`
   - **Persistent Disk**: `craftrelay-data` mounted at `/data`
   - **Health Check**: `/api/health`
3. After creation, set `APP_URL` to your Render `https://...onrender.com` URL in the service Environment tab.

## Option B: Manual Web Service Setup
1. **New +** -> **Web Service** -> Connect GitHub repo.
2. **Runtime**: Node
3. **Build Command**: `npm install && npm run build`
4. **Start Command**: `NODE_ENV=production npm start`
5. **Disks**: Add a 1 GB persistent disk mounted at `/data`.
6. **Environment Variables**:
   - `NODE_ENV=production`
   - `TRUST_PROXY=true`
   - `DATA_DIR=/data`
   - `APP_URL=https://<your-app>.onrender.com`
   - `MAX_GLOBAL_BOTS=25`
7. **Health Check Path**: `/api/health`

> **Access Note**: CraftRelay opens directly into the control panel without a login wall. If you host it on a public URL, protect the URL via a reverse proxy or access control layer.
