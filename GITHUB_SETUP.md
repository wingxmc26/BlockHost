# GitHub Setup Guide

Follow these steps to push CraftRelay to GitHub and connect it to Railway or Render.

## 1. Verify `.gitignore`
Ensure `node_modules/`, `dist/`, `.env`, and `data/` are excluded (already configured in `.gitignore`). Never commit `.env` or `data/auth_cache/` to GitHub.

## 2. Initialize & Push to GitHub
```bash
git init
git add .
git commit -m "Initial CraftRelay Minecraft bot hosting platform"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

## 3. Connect Deployment Platform
- **Railway**: Follow `DEPLOYMENT_RAILWAY.md` (`railway.json` is pre-configured).
- **Render**: Follow `DEPLOYMENT_RENDER.md` (`render.yaml` is pre-configured).

## 4. Recommended Post-Deploy Checklist
1. Visit `/api/health` to confirm the server is healthy.
2. Open the web dashboard and create a test bot.
3. Verify persistent storage by restarting the service and confirming the bot configuration remains intact.
