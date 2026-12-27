# Architecture

## Components

- `bot/`: Python application using aiogram 3. It handles Telegram commands, callbacks, invoices, and notifications.
- `miniapp/`: React + TypeScript Telegram Mini App.
- `supabase/`: PostgreSQL schema, migrations, and Edge Functions.

Both user interfaces call the same backend operations. Business rules and authorization must not be implemented only in the clients.

## Authentication

- The Mini App sends Telegram `initData` to a server endpoint.
- The backend validates the Telegram signature and freshness before trusting the Telegram user identity.
- Bot updates are accepted only through a protected server-side integration.
- Never put bot tokens or the Supabase service-role key in browser code.

## Authorization and privacy

- Enforce room membership and role checks on every backend operation.
- Participants can read only their own draw assignment.
- Organizers can manage a room but cannot retrieve the complete assignment mapping.
- Keep payment records and processed Telegram updates private.
- Use Row Level Security as an additional database boundary; privileged server operations must still perform explicit authorization checks.

## Draw transaction

A draw must find a valid perfect matching subject to exclusions and no-self-assignment. Persist the draw, all assignments, and room state atomically. If no valid matching exists, do not persist a partial draw.

## Payments and update processing

Telegram Stars payments must be matched to a server-created order and verified before being marked paid. Payment handling and Telegram update processing must be idempotent.

## Deployment

- Mini App: Vercel.
- Database and backend operations: Supabase.
- Bot hosting: to be selected after implementation; do not assume a free host provides uninterrupted 24/7 execution.
