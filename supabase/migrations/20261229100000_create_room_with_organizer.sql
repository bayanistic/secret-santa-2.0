-- Atomic room creation for the custom-JWT application API.
-- The Edge Function validates the JWT and supplies the trusted users.id.
-- This function is executable only by service_role.

begin;

create or replace function public.create_room_with_organizer(
  p_owner_user_id uuid,
  p_room_name text,
  p_display_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_room_id uuid;
  v_join_code varchar(6);
  v_attempt integer := 0;
  v_room record;
begin
  if p_owner_user_id is null then
    raise exception using errcode = '22023', message = 'owner_user_id_required';
  end if;

  if p_room_name is null or char_length(btrim(p_room_name)) not between 3 and 50 then
    raise exception using errcode = '22023', message = 'invalid_room_name';
  end if;

  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 40 then
    raise exception using errcode = '22023', message = 'invalid_display_name';
  end if;

  if not exists (select 1 from public.users u where u.id = p_owner_user_id) then
    raise exception using errcode = '23503', message = 'owner_user_not_found';
  end if;

  -- ON CONFLICT handles concurrent attempts to claim the same six-digit code.
  -- The room and organizer insert remain in this function's single transaction.
  loop
    v_attempt := v_attempt + 1;
    if v_attempt > 100 then
      raise exception using errcode = 'P0001', message = 'join_code_generation_failed';
    end if;

    v_join_code := lpad(floor(random() * 1000000)::bigint::text, 6, '0');

    insert into public.rooms (owner_user_id, name, join_code)
    values (p_owner_user_id, btrim(p_room_name), v_join_code)
    on conflict (join_code) do nothing
    returning id into v_room_id;

    exit when v_room_id is not null;
  end loop;

  insert into public.room_members (
    room_id, user_id, display_name, role, status
  )
  values (
    v_room_id, p_owner_user_id, btrim(p_display_name),
    'organizer'::public.member_role, 'active'::public.member_status
  );

  select
    r.id, r.owner_user_id, r.name, r.join_code, r.status,
    r.registration_open, r.exclusions_enabled, r.created_at, r.updated_at,
    rm.display_name, rm.role, rm.status as member_status
  into v_room
  from public.rooms r
  join public.room_members rm
    on rm.room_id = r.id and rm.user_id = p_owner_user_id
  where r.id = v_room_id;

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
      'display_name', v_room.display_name,
      'role', v_room.role,
      'status', v_room.member_status
    )
  );
end;
$$;

revoke all on function public.create_room_with_organizer(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.create_room_with_organizer(uuid, text, text)
  to service_role;

commit;
