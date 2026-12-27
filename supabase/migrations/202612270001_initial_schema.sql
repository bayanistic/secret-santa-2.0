-- Secret Santa 2.0
-- Initial schema migration. Client-facing RLS policies are intentionally added
-- in a later migration after the server API contract is defined.

create table public.users (
  id uuid primary key default gen_random_uuid(),
  telegram_id bigint not null unique,
  first_name text not null,
  last_name text,
  username text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_user_id uuid not null references public.users(id) on delete restrict,
  join_code text not null unique check (join_code ~ '^[0-9]{6}$'),
  status text not null default 'waiting'
    check (status in ('waiting', 'started', 'finished', 'cancelled')),
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create table public.room_members (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete restrict,
  display_name text not null,
  role text not null default 'member' check (role in ('owner', 'organizer', 'member')),
  status text not null default 'active' check (status in ('active', 'left')),
  joined_at timestamptz not null default now(),
  unique (room_id, user_id),
  unique (room_id, id)
);

create table public.wish_items (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null,
  user_id uuid not null,
  item_text text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint wish_items_member_fk
    foreign key (room_id, user_id)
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
  constraint room_exclusions_user_fk
    foreign key (room_id, user_id)
    references public.room_members(room_id, user_id) on delete cascade,
  constraint room_exclusions_excluded_user_fk
    foreign key (room_id, excluded_user_id)
    references public.room_members(room_id, user_id) on delete cascade
);

create table public.draws (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete restrict,
  draw_number integer not null check (draw_number > 0),
  status text not null default 'processing'
    check (status in ('processing', 'completed', 'failed')),
  created_by_user_id uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  error_code text,
  unique (room_id, draw_number),
  unique (id, room_id)
);

create table public.draw_assignments (
  id uuid primary key default gen_random_uuid(),
  draw_id uuid not null,
  room_id uuid not null,
  giver_user_id uuid not null,
  recipient_user_id uuid not null,
  created_at timestamptz not null default now(),
  constraint draw_assignments_not_self check (giver_user_id <> recipient_user_id),
  constraint draw_assignments_draw_fk
    foreign key (draw_id, room_id)
    references public.draws(id, room_id) on delete cascade,
  constraint draw_assignments_giver_fk
    foreign key (room_id, giver_user_id)
    references public.room_members(room_id, user_id) on delete restrict,
  constraint draw_assignments_recipient_fk
    foreign key (room_id, recipient_user_id)
    references public.room_members(room_id, user_id) on delete restrict,
  constraint draw_assignments_one_recipient_per_draw unique (draw_id, recipient_user_id),
  constraint draw_assignments_one_giver_per_draw unique (draw_id, giver_user_id)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete restrict,
  room_id uuid references public.rooms(id) on delete set null,
  provider text not null default 'telegram_stars' check (provider = 'telegram_stars'),
  currency text not null default 'XTR' check (currency = 'XTR'),
  amount bigint not null check (amount > 0),
  payload text not null unique,
  telegram_payment_charge_id text unique,
  provider_payment_charge_id text,
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'refunded')),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create table public.processed_updates (
  id uuid primary key default gen_random_uuid(),
  source text not null default 'telegram' check (source = 'telegram'),
  update_id bigint not null,
  processed_at timestamptz not null default now(),
  unique (source, update_id)
);

create table public.room_events (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  actor_user_id uuid references public.users(id) on delete set null,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.room_invites (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  token_hash text not null unique,
  created_by_user_id uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  constraint room_invites_creator_member_fk
    foreign key (room_id, created_by_user_id)
    references public.room_members(room_id, user_id) on delete restrict
);

create index rooms_owner_user_id_idx on public.rooms(owner_user_id);
create index rooms_status_idx on public.rooms(status);
create index room_members_user_id_idx on public.room_members(user_id);
create index room_members_room_status_idx on public.room_members(room_id, status);
create index wish_items_room_user_idx on public.wish_items(room_id, user_id);
create index room_exclusions_room_user_idx on public.room_exclusions(room_id, user_id);
create index draws_room_created_idx on public.draws(room_id, created_at desc);
create index draw_assignments_room_draw_idx on public.draw_assignments(room_id, draw_id);
create index payments_user_created_idx on public.payments(user_id, created_at desc);
create index payments_status_idx on public.payments(status);
create index room_events_room_created_idx on public.room_events(room_id, created_at desc);
create index room_invites_room_expiry_idx on public.room_invites(room_id, expires_at);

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

-- No client policies are created in this migration. With RLS enabled and no
-- policies, anon/authenticated clients cannot access these rows via the API.
