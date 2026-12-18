# BLACK SHADOW Pairing Portal

Private deployment repository for the BLACK SHADOW WhatsApp device-pairing website.
The portal creates pairing requests; the separate, always-on WhatsApp worker generates
the actual code and updates the shared Supabase queue.

## Required setup

1. In Supabase SQL Editor, run [`pairing_requests.sql`](pairing_requests.sql).
2. Deploy this repository as a web service on a supported host.
3. Configure these server-side environment variables on the portal:
   - `SUPABASE_URL` — same Supabase project as the WhatsApp worker.
   - `SUPABASE_SERVICE_ROLE_KEY` — server-only; never add a `NEXT_PUBLIC_` prefix.
   - `PAIRING_RATE_LIMIT_SECRET` — a separate random secret, at least 32 characters.
4. Make sure the persistent WhatsApp worker is running with the same Supabase URL and
   service-role key. The portal cannot create a pairing code without that worker.
5. Open the public domain, enter the WhatsApp number in international format, and request a code.

The status token shown in Telegram is a private request token. Do not share it.

## Deploy to a host

The portal is a Node.js 22 web app with a Dockerfile and `npm start`.

[Railway](https://railway.com/new?repo=andrewkandala732-cyber%2FBLACK-SHADOW-PAIR) ·
[Vercel](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fandrewkandala732-cyber%2FBLACK-SHADOW-PAIR) ·
[Render](https://dashboard.render.com/blueprint/new?repo=https%3A%2F%2Fgithub.com%2Fandrewkandala732-cyber%2FBLACK-SHADOW-PAIR) ·
[Koyeb](https://app.koyeb.com/deploy?type=git&repository=github.com%2Fandrewkandala732-cyber%2FBLACK-SHADOW-PAIR) ·
[Heroku](https://dashboard.heroku.com/new?template=https%3A%2F%2Fgithub.com%2Fandrewkandala732-cyber%2FBLACK-SHADOW-PAIR)

- **Vercel:** import this private GitHub repo. No subdirectory setting is needed. Add the three
  variables above in Project Settings → Environment Variables, then deploy.
- **Railway:** create a service from this private repo. The included `railway.json` starts the web
  server and provides `/healthz` for health checks. Add the variables, deploy, then Generate Domain.
- **Render:** create a Web Service from this repo, using the included `render.yaml` blueprint. Add
  the variables when prompted, deploy, then configure a public URL.
- **Koyeb:** create a Web Service from the private GitHub repo using the Dockerfile; expose port 3000,
  add the variables, deploy, then assign a public domain.
- **Heroku:** create an app from the private repo using the Dockerfile, set the variables, and deploy
  the web process. Heroku may require a paid plan.

Each host must be authorized to read this private repository in your GitHub integration. Hosting
charges and availability depend on the provider and plan.

Because this repository is private, authorize each provider's GitHub integration to read it. If a
one-click link does not list the repo, create a new service in that provider and select this private
repository from its GitHub integration.

## Session ID safety

This site returns a short-lived pairing code; it does not export WhatsApp credentials as a Base64
session string. Base64 is reversible encoding, not encryption. A serialized WhatsApp session grants
access to the linked account, so keep it only in the worker's persistent private volume at
`/app/session`. Never paste it into a website, Telegram chat, issue, or public log.
