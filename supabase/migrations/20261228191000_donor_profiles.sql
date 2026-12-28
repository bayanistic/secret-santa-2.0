-- Donor public profiles and public-name moderation history.
-- Apply after 20261228190000_notification_queue.sql.
-- Public visibility is allowed only for an approved, non-empty name.
-- Disabling visibility does not reset approval, so the same approved name
-- can be made public again without another moderation cycle.

begin;

create type public.donor_name_moderation_status as enum (
  'pending',
  'approved',
  'rejected'
);

create table public.donor_profiles (
  user_id uuid primary key
    references public.users(id) on delete cascade,
  is_public boolean not null default false,
  public_name text,
  moderation_status public.donor_name_moderation_status
    not null default 'pending',
  updated_at timestamptz not null default now(),

  constraint donor_profiles_public_name_length
    check (
      public_name is null
      or length(btrim(public_name)) between 1 and 40
    ),
  constraint donor_profiles_public_visibility_approved
    check (
      not is_public
      or (
        public_name is not null
        and moderation_status = 'approved'::public.donor_name_moderation_status
      )
    )
);

create index donor_profiles_public_approved_idx
  on public.donor_profiles (updated_at desc)
  where is_public
    and moderation_status = 'approved'::public.donor_name_moderation_status;

create table public.donor_name_moderation_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null
    references public.users(id) on delete cascade,
  proposed_name text not null,
  status public.donor_name_moderation_status not null default 'pending',
  admin_user_id uuid
    references public.users(id) on delete set null,
  reason text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,

  constraint donor_name_moderation_history_name_length
    check (length(btrim(proposed_name)) between 1 and 40),
  constraint donor_name_moderation_history_reason_length
    check (reason is null or char_length(reason) <= 500),
  constraint donor_name_moderation_history_decision_consistency
    check (
      (status = 'pending'::public.donor_name_moderation_status
        and decided_at is null)
      or
      (status in (
        'approved'::public.donor_name_moderation_status,
        'rejected'::public.donor_name_moderation_status
      ) and decided_at is not null)
    ),
  constraint donor_name_moderation_history_admin_consistency
    check (
      (status = 'pending'::public.donor_name_moderation_status
        and admin_user_id is null)
      or
      (status in (
        'approved'::public.donor_name_moderation_status,
        'rejected'::public.donor_name_moderation_status
      ) and admin_user_id is not null)
    )
);

-- At most one moderation request may be awaiting a decision per donor.
create unique index donor_name_moderation_one_pending_per_user_idx
  on public.donor_name_moderation_history (user_id)
  where status = 'pending'::public.donor_name_moderation_status;

create index donor_name_moderation_user_created_at_idx
  on public.donor_name_moderation_history (user_id, created_at desc);

create index donor_name_moderation_status_created_at_idx
  on public.donor_name_moderation_history (status, created_at)
  where status = 'pending'::public.donor_name_moderation_status;

alter table public.donor_profiles enable row level security;
alter table public.donor_name_moderation_history enable row level security;

commit;
