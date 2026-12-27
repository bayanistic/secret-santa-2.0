# Secret Santa 2.0

A Secret Santa platform with a Telegram bot and Telegram Mini App backed by Supabase.

## Planned architecture

- **Telegram bot:** Python, aiogram 3
- **Mini App:** React, TypeScript, Vite, Tailwind CSS, Telegram Mini Apps SDK
- **Backend:** Supabase Edge Functions and PostgreSQL
- **Hosting:** Vercel for the Mini App; bot hosting to be selected separately

## Security principles

- Validate Telegram Mini App `initData` on the server.
- Enforce authorization and membership checks on the backend.
- Keep service-role credentials and bot tokens server-side.
- Protect draw assignments so participants can retrieve only their own result.
- Make payment processing and Telegram update handling idempotent.

## Project status

Initial repository setup. Implementation will be added incrementally.
