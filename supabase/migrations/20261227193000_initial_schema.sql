-- Initial schema for Secret Santa 2.0
-- This migration creates the relational model only.
-- RLS is enabled, but client policies/grants are intentionally not added here.
-- Apply through Supabase SQL Editor only after reviewing this file.

create extension if not exists pgcrypto;

create type public.room_status as enum ('waiting', 'started', 'finished', 'cancelled');
create type public.member_role as enum ('organizer', 'participant');
create type public.member_status as enum ('active', 'left', 'removed');
create type public.draw_status as enum ('processing', 'completed', 'failed');
create type public.payment_status as enum ('pending', 'paid', 'failed', 'refunded');

create table public.users (
  id uuid primary key default gen_random_uuid(),
  telegram_id bigint not null unique,
  first_name text not null,
  last_name text,
  username text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint users_telegram_id_positive check (telegram_id > 0)
);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references public.users(id) on delete restrict,
  name text not null,
  join_code varchar(6) not null unique,
  status public.room_status not null default 'waiting',
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rooms_name_not_blank check (length(btrim(name)) > 0),
  constraint rooms_join_code_format check (join_code ~ '^[0-9]{6}$'),
  unique (id, owner_user_id)
);

create table public.room_members (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete restrict,
  display_name text not null,
  role public.member_role not null default 'participant',
  status public.member_status not null default 'active',
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  constraint room_members_display_name_not_blank check (length(btrim(display_name)) > 0),
  constraint room_members_room_user_unique unique (room_id, user_id),
  constraint room_members_room_user_id_unique unique (room_id, user_id, id)
);

create table public.wish_items (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null,
  user_id uuid not null,
  item_text text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint wish_items_text_not_blank check (length(btrim(item_text)) > 0),
  constraint wish_items_position_nonnegative check (position >= 0),
  constraint wish_items_member_fk foreign key (room_id, user_id)
    references public.room_members(room_id, user_id) on delete cascade
);

create table public.room_exclusions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null,
  user_id uuid not null,
  excluded_user_id uuid not null,
  created_at timestamptz not null default now(),
  constraint room_exclusions_not_self check (user_id <> excluded_user_id),
  constraint room_exclusions_unique unique (room_id, user_id, excluded_user_id),
  constraint room_exclusions_giver_fk foreign key (room_id, user_id)
    references public.room_members(room_id, user_id) on delete cascade,
  constraint room_exclusions_recipient_fk foreign key (room_id, excluded_user_id)
    references public.room_members(room_id, user_id) on delete cascade
);

create table public.draws (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  status public.draw_status not null default 'processing',
  started_by_user_id uuid not null references public.users(id) on delete restrict,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  failure_reason text,
  created_at timestamptz not null default now(),
  constraint draws_id_room_unique unique (id, room_id)
);

create table public.draw_assignments (
  id uuid primary key default gen_random_uuid(),
  draw_id uuid not null,
  room_id uuid not null,
  giver_user_id uuid not null,
  recipient_user_id uuid not null,
  created_at timestamptz not null default now(),
  constraint draw_assignments_not_self check (giver_user_id <> recipient_user_id),
  constraint draw_assignments_draw_room_fk foreign key (draw_id, room_id)
    references public.draws(id, room_id) on delete cascade,
  constraint draw_assignments_giver_fk foreign key (room_id, giver_user_id)
    references public.room_members(room_id, user_id) on delete restrict,
  constraint draw_assignments_recipient_fk foreign key (room_id, recipient_user_id)
    references public.room_members(room_id, user_id) on delete restrict,
  constraint draw_assignments_giver_unique unique (draw_id, giver_user_id),
  constraint draw_assignments_recipient_unique unique (draw_id, recipient_user_id)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete restrict,
  room_id uuid references public.rooms(id) on delete set null,
  amount bigint not null,
  currency text not null default 'XTR',
  status public.payment_status not null default 'pending',
  invoice_payload text not null unique,
  telegram_payment_charge_id text unique,
  provider_payment_charge_id text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  constraint payments_amount_positive check (amount > 0),
  constraint payments_currency_xtr check (currency = 'XTR')
);

create table public.processed_updates (
  id uuid primary key default gen_random_uuid(),
  source text not null default 'telegram',
  update_id text not null,
  processed_at timestamptz not null default now(),
  constraint processed_updates_source_not_blank check (length(btrim(source)) > 0),
  constraint processed_updates_update_unique unique (source, update_id)
);

create table public.room_events (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  actor_user_id uuid references public.users(id) on delete set null,
  event_type text not null,
  event_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint room_events_type_not_blank check (length(btrim(event_type)) > 0)
);

create table public.room_invites (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  created_by_user_id uuid not null references public.users(id) on delete restrict,
  token_hash text not null unique,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint room_invites_hash_not_blank check (length(btrim(token_hash)) > 0)
);

-- Indexes for foreign keys and common lookup paths.
create index rooms_owner_user_id_idx on public.rooms(owner_user_id);
create index room_members_user_id_idx on public.room_members(user_id);
create index room_members_room_status_idx on public.room_members(room_id, status);
create index wish_items_room_user_position_idx on public.wish_items(room_id, user_id, position);
create index room_exclusions_room_user_idx on public.room_exclusions(room_id, user_id);
create index room_exclusions_room_excluded_user_idx on public.room_exclusions(room_id, excluded_user_id);
create index draws_room_created_at_idx on public.draws(room_id, created_at desc);
create index draw_assignments_room_draw_idx on public.draw_assignments(room_id, draw_id);
create index payments_user_created_at_idx on public.payments(user_id, created_at desc);
create index payments_room_id_idx on public.payments(room_id);
create index room_events_room_created_at_idx on public.room_events(room_id, created_at desc);
create index room_invites_room_id_idx on public.room_invites(room_id);
create index room_invites_expires_at_idx on public.room_invites(expires_at);

-- Default-deny at the table level. Explicit policies and grants will be added
-- in a later migration after the server-side API contract is defined.
alter table public.users enable row level security;
alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.wish_items enable row level security;
alter table public.room_exclusions enable row level security;
alter table public.draws enable row level security;
alter table public.draw_assignments enable row level security;
alter table public.payments enable row level security;
alter table public.processed_updates enable row level security;
alter table public.room_events enable row level security;
alter table public.room_invites enable row level security;
