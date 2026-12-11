# Deploying Udhaari with Dokploy

One Dokploy **Docker Compose** service runs everything from `compose.dokploy.yaml`:
Postgres, a one-shot `migrate`, the Go `api`, the Angular + nginx `web`, and a nightly `backup`.
Traefik (inside Dokploy) gives HTTPS and routes the domain to `web`; nginx forwards `/api/*` to the API.
So the web app and the mobile app share one URL: `https://<your-domain>/api/v1`.

## 1. DNS
Add an **A record** for your domain (e.g. `udhaari.example.com`) pointing to the VPS IP.

## 2. Create the service in Dokploy
1. **Projects → Create project** `udhaari` → **Create service → Compose**.
2. **General → Provider: GitHub**, repo `rvtheblackpearl/udhaari`, branch `main`,
   **Compose path** `./compose.dokploy.yaml`.

## 3. Environment (Environment tab)
```
POSTGRES_USER=udhaari
POSTGRES_PASSWORD=<long random>            # openssl rand -hex 24
POSTGRES_DB=udhaari

APP_NAME=Udhaari
APP_KEY=base64:<32 random bytes>           # echo "base64:$(openssl rand -base64 32)"
APP_URL=https://udhaari.example.com
SESSION_DRIVER=database
CACHE_STORE=database
QUEUE_CONNECTION=database
BCRYPT_ROUNDS=12

LLM_PROVIDER=groq
STT_PROVIDER=groq
GROQ_API_KEY=<your Groq key>

BACKUP_KEEP_DAYS=14

# Email (confirmation and password reset codes) via Resend
MAIL_MAILER=resend
RESEND_API_KEY=<your Resend API key>
MAIL_FROM_ADDRESS=no-reply@udhaari.techrokket.com
MAIL_FROM_NAME=Udhaari

# Optional: daily AI limits (defaults shown)
AI_DAILY_PER_USER=50
AI_DAILY_TOTAL=2000
```
Use new production secrets, not the ones from your local `.env`.

## 4. Domain (Domains tab)
Host `udhaari.example.com`, **Service `web`**, **Port `80`**, Path `/`, **HTTPS on**, certificate **Let's Encrypt**.

## 5. Deploy
Press **Deploy**. The first build takes a few minutes (Go + Angular). Then open the domain and register.
Turn on **Auto Deploy** (or add the webhook in GitHub) to redeploy on every push to `main`.

## Checks
- `https://<domain>/healthz` → `ok` (nginx)
- `https://<domain>/api/v1/version` → JSON (API)
- Dokploy → Logs: `migrate` should end with exit code 0.

## Backups
`backup` writes a gzip dump to the `backups` volume every 24 h.
Also set up **Volume Backups** in Dokploy for `pgdata` / `backups` to S3-compatible storage, so a copy lives off the VPS.

## Never
Don't tick "delete volumes" when stopping/removing the service in Dokploy: it runs `docker compose down --volumes`
and the database is gone.
