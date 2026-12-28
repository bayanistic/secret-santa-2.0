-- Draw scheduling and one-successful-draw-per-room invariant.
-- Apply after 20261228170000_room_registration_and_exclusions.sql.
-- Times are stored as timestamptz (UTC instant); timezone stores the IANA zone
-- selected by the organizer for display and calendar calculations.

begin;

-- A room may have only one successful draw. Failed attempts are not stored
-- in public.draws; the API inserts the completed result atomically.
alter table public.draws
  add constraint draws_one_per_room_unique unique (room_id);

-- Schedule lifecycle. Retry diagnostics stay on the schedule row.
create type public.draw_schedule_status as enum (
  'scheduled',
  'processing',
  'completed',
  'cancelled',
  'failed'
);

create table public.draw_schedules (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null
    references public.rooms(id) on delete cascade,
  created_by_user_id uuid not null,
  scheduled_at timestamptz not null,
  timezone text not null,
  status public.draw_schedule_status not null default 'scheduled',
  attempt_count integer not null default 0,
  last_error text,
  reminder_24h_sent_at timestamptz,
  reminder_1h_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- These generated constants make the creator's active-organizer role
  -- enforceable by the existing composite UNIQUE key on room_members.
  created_by_role public.member_role
    generated always as ('organizer'::public.member_role) stored,
  created_by_member_status public.member_status
    generated always as ('active'::public.member_status) stored,

  constraint draw_schedules_timezone_not_blank
    check (length(btrim(timezone)) between 1 and 100),
  constraint draw_schedules_attempt_count_range
    check (attempt_count between 0 and 5),
  constraint draw_schedules_creator_organizer_fk
    foreign key (
      room_id,
      created_by_user_id,
      created_by_role,
      created_by_member_status
    )
    references public.room_members (room_id, user_id, role, status)
    on delete cascade
);

-- Keep historical schedules, but allow only one active schedule per room.
create unique index draw_schedules_one_active_per_room_idx
  on public.draw_schedules (room_id)
  where status in (
    'scheduled'::public.draw_schedule_status,
    'processing'::public.draw_schedule_status
  );

-- Worker lookup: due schedules only.
create index draw_schedules_due_idx
  on public.draw_schedules (scheduled_at)
  where status = 'scheduled'::public.draw_schedule_status;

-- Useful for room history and organizer-side schedule retrieval.
create index draw_schedules_room_created_at_idx
  on public.draw_schedules (room_id, created_at desc);

alter table public.draw_schedules enable row level security;

commit;
