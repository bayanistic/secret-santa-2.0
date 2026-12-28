-- Atomic mutual exclusions managed by the room organizer.
-- Reuses the existing room_exclusions table and its one-exclusion-per-member constraint.

begin;

create or replace function public.set_room_exclusion_pair(
  p_actor_user_id uuid,
  p_room_id uuid,
  p_first_member_id uuid,
  p_second_member_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_room public.rooms%rowtype;
  v_first_user_id uuid;
  v_second_user_id uuid;
begin
  if p_actor_user_id is null or p_room_id is null
     or p_first_member_id is null or p_second_member_id is null
     or p_first_member_id = p_second_member_id then
    raise exception using errcode = '22023', message = 'invalid_exclusion_pair';
  end if;

  select r.* into v_room
  from public.rooms r
  where r.id = p_room_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'room_not_found';
  end if;
  if v_room.status <> 'waiting'::public.room_status then
    raise exception using errcode = 'P0001', message = 'room_settings_locked';
  end if;
  if not v_room.exclusions_enabled then
    raise exception using errcode = 'P0001', message = 'exclusions_disabled';
  end if;
  if not exists (
    select 1 from public.room_members rm
    where rm.room_id = p_room_id
      and rm.user_id = p_actor_user_id
      and rm.role = 'organizer'::public.member_role
      and rm.status = 'active'::public.member_status
  ) then
    raise exception using errcode = '42501', message = 'organizer_required';
  end if;

  select rm.user_id into v_first_user_id
  from public.room_members rm
  where rm.id = p_first_member_id
    and rm.room_id = p_room_id
    and rm.status = 'active'::public.member_status;

  select rm.user_id into v_second_user_id
  from public.room_members rm
  where rm.id = p_second_member_id
    and rm.room_id = p_room_id
    and rm.status = 'active'::public.member_status;

  if v_first_user_id is null or v_second_user_id is null then
    raise exception using errcode = 'P0001', message = 'active_members_required';
  end if;
  if v_first_user_id = v_second_user_id then
    raise exception using errcode = '22023', message = 'invalid_exclusion_pair';
  end if;

  if exists (
    select 1 from public.room_exclusions re
    where re.room_id = p_room_id
      and re.user_id in (v_first_user_id, v_second_user_id)
  ) then
    raise exception using errcode = '23505', message = 'member_already_has_exclusion';
  end if;

  insert into public.room_exclusions (room_id, user_id, excluded_user_id)
  values
    (p_room_id, v_first_user_id, v_second_user_id),
    (p_room_id, v_second_user_id, v_first_user_id);

  return jsonb_build_object('room_id', p_room_id, 'created', true);
end;
$$;

create or replace function public.remove_room_exclusion_pair(
  p_actor_user_id uuid,
  p_room_id uuid,
  p_first_member_id uuid,
  p_second_member_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_room public.rooms%rowtype;
  v_first_user_id uuid;
  v_second_user_id uuid;
begin
  if p_actor_user_id is null or p_room_id is null
     or p_first_member_id is null or p_second_member_id is null
     or p_first_member_id = p_second_member_id then
    raise exception using errcode = '22023', message = 'invalid_exclusion_pair';
  end if;

  select r.* into v_room
  from public.rooms r
  where r.id = p_room_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'room_not_found';
  end if;
  if v_room.status <> 'waiting'::public.room_status then
    raise exception using errcode = 'P0001', message = 'room_settings_locked';
  end if;
  if not exists (
    select 1 from public.room_members rm
    where rm.room_id = p_room_id
      and rm.user_id = p_actor_user_id
      and rm.role = 'organizer'::public.member_role
      and rm.status = 'active'::public.member_status
  ) then
    raise exception using errcode = '42501', message = 'organizer_required';
  end if;

  select rm.user_id into v_first_user_id
  from public.room_members rm
  where rm.id = p_first_member_id and rm.room_id = p_room_id;

  select rm.user_id into v_second_user_id
  from public.room_members rm
  where rm.id = p_second_member_id and rm.room_id = p_room_id;

  if v_first_user_id is null or v_second_user_id is null then
    raise exception using errcode = 'P0001', message = 'members_not_found';
  end if;

  delete from public.room_exclusions re
  where re.room_id = p_room_id
    and (
      (re.user_id = v_first_user_id and re.excluded_user_id = v_second_user_id)
      or
      (re.user_id = v_second_user_id and re.excluded_user_id = v_first_user_id)
    );

  return jsonb_build_object('room_id', p_room_id, 'removed', true);
end;
$$;

revoke all on function public.set_room_exclusion_pair(uuid, uuid, uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.remove_room_exclusion_pair(uuid, uuid, uuid, uuid)
  from public, anon, authenticated;

grant execute on function public.set_room_exclusion_pair(uuid, uuid, uuid, uuid)
  to service_role;
grant execute on function public.remove_room_exclusion_pair(uuid, uuid, uuid, uuid)
  to service_role;

commit;
