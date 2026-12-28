-- Atomic room joining by six-digit invitation code.
-- Apply through Supabase SQL Editor before enabling the Mini App join flow.

begin;

create or replace function public.join_room_with_code(
  p_user_id uuid,
  p_join_code text,
  p_display_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_room public.rooms%rowtype;
  v_member public.room_members%rowtype;
  v_existing public.room_members%rowtype;
begin
  if p_user_id is null or not exists (
    select 1 from public.users u where u.id = p_user_id
  ) then
    raise exception using errcode = '23503', message = 'user_not_found';
  end if;

  if p_join_code is null or btrim(p_join_code) !~ '^[0-9]{6}$' then
    raise exception using errcode = '22023', message = 'invalid_join_code';
  end if;

  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 40 then
    raise exception using errcode = '22023', message = 'invalid_display_name';
  end if;

  select r.* into v_room
  from public.rooms r
  where r.join_code = btrim(p_join_code)
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'room_not_found';
  end if;

  if v_room.status <> 'waiting'::public.room_status then
    raise exception using errcode = 'P0001', message = 'room_not_accepting_members';
  end if;

  if not v_room.registration_open then
    raise exception using errcode = 'P0001', message = 'registration_closed';
  end if;

  select rm.* into v_existing
  from public.room_members rm
  where rm.room_id = v_room.id and rm.user_id = p_user_id
  for update;

  if found and v_existing.status = 'active'::public.member_status then
    raise exception using errcode = 'P0001', message = 'already_member';
  end if;

  begin
    if found then
      update public.room_members
      set display_name = btrim(p_display_name),
          status = 'active'::public.member_status,
          joined_at = now(),
          left_at = null
      where id = v_existing.id
      returning * into v_member;
    else
      insert into public.room_members (
        room_id, user_id, display_name, role, status
      )
      values (
        v_room.id, p_user_id, btrim(p_display_name),
        'participant'::public.member_role, 'active'::public.member_status
      )
      returning * into v_member;
    end if;
  exception
    when unique_violation then
      raise exception using errcode = 'P0001', message = 'display_name_taken';
  end;

  insert into public.room_events (room_id, actor_user_id, event_type, event_data)
  values (
    v_room.id,
    p_user_id,
    'member_joined',
    jsonb_build_object('member_id', v_member.id, 'display_name', v_member.display_name)
  );

  return jsonb_build_object(
    'id', v_room.id,
    'owner_user_id', v_room.owner_user_id,
    'name', v_room.name,
    'join_code', v_room.join_code,
    'status', v_room.status,
    'registration_open', v_room.registration_open,
    'exclusions_enabled', v_room.exclusions_enabled,
    'created_at', v_room.created_at,
    'updated_at', v_room.updated_at,
    'member', jsonb_build_object(
      'display_name', v_member.display_name,
      'role', v_member.role,
      'status', v_member.status,
      'joined_at', v_member.joined_at
    )
  );
end;
$$;

revoke all on function public.join_room_with_code(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.join_room_with_code(uuid, text, text)
  to service_role;

commit;
