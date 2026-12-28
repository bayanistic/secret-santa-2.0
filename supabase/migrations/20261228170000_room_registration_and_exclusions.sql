-- Room registration drafts, registration controls, and username-based exclusions.
-- Apply after 20261227195500_enforce_room_ownership.sql.
-- This version intentionally reuses the existing
-- room_exclusions_room_excluded_user_idx from the initial schema.

begin;

-- Room-level registration and exclusion settings.
alter table public.rooms
  add column registration_open boolean not null default true,
  add column exclusions_enabled boolean not null default false;

alter table public.rooms
  add constraint rooms_name_length
    check (length(btrim(name)) between 3 and 50);

-- Active display names must be 1..40 characters.
alter table public.room_members
  add constraint room_members_display_name_length
    check (length(btrim(display_name)) between 1 and 40);

-- Enforce case-insensitive uniqueness among active members only.
create unique index room_members_active_display_name_unique_idx
  on public.room_members (room_id, lower(btrim(display_name)))
  where status = 'active'::public.member_status;

-- Cross-client registration drafts. A draft is not an active membership.
create table public.member_registration_drafts (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null
    references public.rooms(id) on delete cascade,
  user_id uuid not null
    references public.users(id) on delete cascade,
  display_name text,
  pending_exclusion_username text,
  wishes_text text,
  current_step text not null,
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint member_registration_drafts_room_user_unique
    unique (room_id, user_id),
  constraint member_registration_drafts_step_not_blank
    check (length(btrim(current_step)) > 0),
  constraint member_registration_drafts_display_name_length
    check (
      display_name is null
      or length(btrim(display_name)) between 1 and 40
    ),
  constraint member_registration_drafts_pending_username_format
    check (
      pending_exclusion_username is null
      or (
        pending_exclusion_username = lower(pending_exclusion_username)
        and pending_exclusion_username !~ '^@'
        and pending_exclusion_username ~ '^[a-z0-9_]{5,32}$'
      )
    ),
  constraint member_registration_drafts_wishes_length
    check (wishes_text is null or char_length(wishes_text) <= 500),
  constraint member_registration_drafts_expiry_after_update
    check (expires_at > updated_at)
);

create index member_registration_drafts_expires_at_idx
  on public.member_registration_drafts (expires_at);

create index member_registration_drafts_user_id_idx
  on public.member_registration_drafts (user_id);

alter table public.member_registration_drafts enable row level security;

-- A participant may have at most one exclusion, either resolved to a member
-- UUID or pending resolution by Telegram username.
alter table public.room_exclusions
  drop constraint room_exclusions_not_self,
  drop constraint room_exclusions_unique,
  drop constraint room_exclusions_giver_fk,
  drop constraint room_exclusions_recipient_fk;

alter table public.room_exclusions
  alter column excluded_user_id drop not null,
  add column pending_username text;

alter table public.room_exclusions
  add constraint room_exclusions_one_per_member_unique
    unique (room_id, user_id),
  add constraint room_exclusions_exactly_one_target
    check (
      (excluded_user_id is not null and pending_username is null)
      or
      (excluded_user_id is null and pending_username is not null)
    ),
  add constraint room_exclusions_not_self
    check (excluded_user_id is null or user_id <> excluded_user_id),
  add constraint room_exclusions_pending_username_format
    check (
      pending_username is null
      or (
        pending_username = lower(pending_username)
        and pending_username !~ '^@'
        and pending_username ~ '^[a-z0-9_]{5,32}$'
      )
    ),
  add constraint room_exclusions_giver_fk
    foreign key (room_id, user_id)
    references public.room_members (room_id, user_id)
    on delete cascade,
  add constraint room_exclusions_recipient_fk
    foreign key (room_id, excluded_user_id)
    references public.room_members (room_id, user_id)
    on delete cascade;

-- The existing room_exclusions_room_excluded_user_idx is retained.
create index room_exclusions_pending_username_idx
  on public.room_exclusions (pending_username)
  where pending_username is not null;

-- Invites are replaced by the six-digit room join code / Telegram deep link.
alter table public.room_invites
  drop constraint room_invites_creator_member_fk;

drop table public.room_invites;

commit;
