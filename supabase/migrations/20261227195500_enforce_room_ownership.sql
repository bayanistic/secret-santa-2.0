-- Enforce room ownership and membership invariants.
-- Apply after 20261227193000_initial_schema.sql.
-- Existing affected tables were verified empty before this migration.

begin;

-- This UNIQUE constraint is redundant: (room_id, user_id) is already unique.
-- No foreign key references the (room_id, user_id, id) key.
alter table public.room_members
  drop constraint room_members_room_user_id_unique;

-- The room owner must be an active organizer member of that same room.
-- Generated constant columns let a composite FK enforce both role and status.
alter table public.rooms
  add column owner_role public.member_role
    generated always as ('organizer'::public.member_role) stored,
  add column owner_member_status public.member_status
    generated always as ('active'::public.member_status) stored;

-- Required as the exact referenced key for the composite ownership FK.
alter table public.room_members
  add constraint room_members_room_user_role_status_unique
    unique (room_id, user_id, role, status);

-- A room can have at most one organizer. Combined with the FK below,
-- that organizer must be the room owner.
create unique index room_members_one_organizer_per_room_idx
  on public.room_members (room_id)
  where role = 'organizer'::public.member_role;

-- Deferred so room + organizer membership can be inserted in one transaction.
alter table public.rooms
  add constraint rooms_owner_organizer_member_fk
    foreign key (id, owner_user_id, owner_role, owner_member_status)
    references public.room_members (room_id, user_id, role, status)
    deferrable initially deferred;

-- The user who starts a draw must be a member of that room.
-- Deferred to support multi-row transactional operations.
alter table public.draws
  add constraint draws_started_by_member_fk
    foreign key (room_id, started_by_user_id)
    references public.room_members (room_id, user_id)
    deferrable initially deferred;

create index draws_room_started_by_idx
  on public.draws (room_id, started_by_user_id);

-- The creator of an invite must be a member of the invited room.
alter table public.room_invites
  add constraint room_invites_creator_member_fk
    foreign key (room_id, created_by_user_id)
    references public.room_members (room_id, user_id)
    deferrable initially deferred;

create index room_invites_room_creator_idx
  on public.room_invites (room_id, created_by_user_id);

commit;
