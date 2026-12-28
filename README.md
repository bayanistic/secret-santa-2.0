# Secret Santa 2.0

A Secret Santa platform with a Telegram bot and Telegram Mini App backed by Supabase.

## Planned architecture

- **Telegram bot:** Python, aiogram 3
- **Mini App:** React, TypeScript, Vite, Tailwind CSS, Telegram Mini Apps SDK
- **Backend:** Supabase Edge Functions and PostgreSQL
- **Mini App hosting:** GitHub Pages (project site)

## Hosting

The Mini App will be published at:

`https://bayanistic.github.io/secret-santa-2.0/`

The Vite build must use the `/secret-santa-2.0/` base path. GitHub Actions will build and publish the static frontend to GitHub Pages. No custom domain or Vercel account is required.

## Security principles

- Validate Telegram Mini App `initData` on the server.
- Enforce authorization and membership checks on the backend.
- Keep service-role credentials and bot tokens server-side.
- Protect draw assignments so participants can retrieve only their own result.
- Make payment processing and Telegram update handling idempotent.

## Project status

Repository and database migrations are prepared. Mini App scaffold and GitHub Pages deployment workflow are the next frontend setup tasks.
