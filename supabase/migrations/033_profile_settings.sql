-- 033 (6d, approved plan docs/plans/phase-6d-profile-settings.md, reduced scope): own name, CMS logo, institution info.
--
--   1. platform_settings: ONE row (id = true) holding the CMS logo path. Every signed-in user may read it (both shells
--      show the logo); nobody may write it directly (no insert/update/delete grant): only the two functions below.
--   2. _media_name_ok / _media_can_read / _media_can_write (030) replaced: a new folder `platform/<uuid>.webp|jpg`
--      (one file, no PDF copy). Read = any active signed-in admin; add/remove = Super Admin only. Other folders: the
--      030 rules, unchanged.
--   3. set_platform_logo(path) / clear_platform_logo(): Super Admin only, file must exist, row lock, audited, return the
--      old path so the server deletes the old file (as in 030).
--   4. set_my_name(name): any active admin, own name only, 2–100 characters, audited (profile_rename, from/to).
--   5. update_institution_info(...): Super Admin only. Name, Bengali name, address, phone, EIIN, board code, year.
--      Code (immutable, trigger from 011), status and logo are not arguments. Audit lists only the changed fields.
--
-- No enum, no new index (one-row table; institutions is tiny). Does not need to run alone. Safe to run again.
-- No applied migration is edited. Run after 032.

-- ───────────────────────── 1. platform_settings ─────────────────────────
create table if not exists platform_settings (
  id boolean primary key default true check (id),
  logo_path text,
  updated_at timestamptz,
  updated_by uuid references profiles(id)
);
insert into platform_settings (id) values (true) on conflict (id) do nothing;
alter table platform_settings enable row level security;
revoke all on platform_settings from public, anon, authenticated;
grant select on platform_settings to authenticated;
drop policy if exists platform_settings_select on platform_settings;
create policy platform_settings_select on platform_settings for select to authenticated using (true);

-- ───────────────────────── 2. media rules (030) + platform/ ─────────────────────────
create or replace function _media_name_ok(p_name text) returns boolean
language sql immutable set search_path = public as $$
  select p_name ~ '^students/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}(-t)?\.(webp|jpg)$'
      or p_name ~ '^logos/[0-9a-f-]{36}/[0-9a-f-]{36}(\.(webp|jpg)|-pdf\.png)$'
      or p_name ~ '^avatars/[0-9a-f-]{36}/[0-9a-f-]{36}(-t)?\.(webp|jpg)$'
      or p_name ~ '^platform/[0-9a-f-]{36}\.(webp|jpg)$';
$$;
grant execute on function _media_name_ok(text) to authenticated;

create or replace function _media_can_read(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select case (storage.foldername(p_name))[1]
    when 'students' then coalesce(is_super_admin() or (storage.foldername(p_name))[2] = my_institution_id()::text, false)
    when 'logos'    then coalesce(is_super_admin() or (storage.foldername(p_name))[2] = my_institution_id()::text, false)
    when 'avatars'  then (storage.foldername(p_name))[2] = auth.uid()::text
    when 'platform' then exists (select 1 from profiles p where p.id = auth.uid() and p.is_active)
    else false end;
$$;
create or replace function _media_can_write(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select _media_name_ok(p_name) and case (storage.foldername(p_name))[1]
    when 'students' then coalesce((storage.foldername(p_name))[2] = my_institution_id()::text
                           and exists (select 1 from students s where s.id::text = (storage.foldername(p_name))[3]
                                         and s.institution_id = my_institution_id()), false)
    when 'logos'    then coalesce(is_super_admin() or (storage.foldername(p_name))[2] = my_institution_id()::text, false)
    when 'avatars'  then (storage.foldername(p_name))[2] = auth.uid()::text
                         and exists (select 1 from profiles p where p.id = auth.uid() and p.is_active)
    when 'platform' then coalesce(is_super_admin(), false)
    else false end;
$$;
revoke all on function _media_can_read(text), _media_can_write(text) from public, anon;
grant execute on function _media_can_read(text), _media_can_write(text) to authenticated;

-- ───────────────────────── 3. CMS logo ─────────────────────────
create or replace function set_platform_logo(p_path text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s platform_settings%rowtype;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_path is null or left(p_path, 9) <> 'platform/' or not _media_name_ok(p_path) then raise exception 'invalid_path'; end if;
  if not _media_exists(p_path) then raise exception 'file_missing'; end if;
  insert into platform_settings (id) values (true) on conflict (id) do nothing;
  select * into s from platform_settings where id for update;
  update platform_settings set logo_path = p_path, updated_at = now(), updated_by = auth.uid() where id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), null, case when s.logo_path is null then 'platform_logo_set' else 'platform_logo_replace' end,
          'platform', null, null);
  return jsonb_build_object('old', to_jsonb(array_remove(array[s.logo_path], null)));
end $$;

create or replace function clear_platform_logo() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s platform_settings%rowtype;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into s from platform_settings where id for update;
  if not found or s.logo_path is null then raise exception 'no_photo'; end if;
  update platform_settings set logo_path = null, updated_at = now(), updated_by = auth.uid() where id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), null, 'platform_logo_remove', 'platform', null, null);
  return jsonb_build_object('old', to_jsonb(array[s.logo_path]));
end $$;

-- ───────────────────────── 4. own name ─────────────────────────
create or replace function set_my_name(p_full_name text) returns void
language plpgsql security definer set search_path = public as $$
declare p profiles%rowtype; v_name text := regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
begin
  select * into p from profiles where id = auth.uid() and is_active and role in ('super_admin', 'institution_admin') for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if length(v_name) < 2 or length(v_name) > 100 then raise exception 'invalid_name' using errcode = '22023'; end if;
  if v_name = p.full_name then raise exception 'no_change' using errcode = '22023'; end if;
  update profiles set full_name = v_name where id = p.id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (p.id, my_institution_id(), 'profile_rename', 'profile', p.id::text, jsonb_build_object('from', p.full_name, 'to', v_name));
end $$;

-- ───────────────────────── 5. institution info (Super Admin only) ─────────────────────────
create or replace function update_institution_info(p_inst uuid, p_name text, p_name_bn text, p_address text, p_phone text,
  p_eiin text, p_board_code text, p_year int) returns void
language plpgsql security definer set search_path = public as $$
declare
  i institutions%rowtype;
  v_new jsonb; v_old jsonb; v_diff jsonb := '{}'::jsonb; k text;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if length(trim(coalesce(p_name, ''))) not between 3 and 150 then raise exception 'name_required' using errcode = '22023'; end if;
  if length(trim(coalesce(p_address, ''))) not between 3 and 300 then raise exception 'address_required' using errcode = '22023'; end if;
  if length(coalesce(trim(p_name_bn), '')) > 150 then raise exception 'name_bn_too_long' using errcode = '22023'; end if;
  select * into i from institutions where id = p_inst for update;
  if not found then raise exception 'not_found'; end if;
  v_new := jsonb_build_object('name', trim(p_name), 'name_bn', nullif(trim(p_name_bn), ''), 'address', trim(p_address),
    'phone', nullif(trim(p_phone), ''), 'eiin', nullif(trim(p_eiin), ''), 'board_college_code', nullif(trim(p_board_code), ''),
    'established_year', p_year);
  v_old := jsonb_build_object('name', i.name, 'name_bn', i.name_bn, 'address', i.address, 'phone', i.phone, 'eiin', i.eiin,
    'board_college_code', i.board_college_code, 'established_year', i.established_year);
  for k in select jsonb_object_keys(v_new) loop
    if v_new -> k is distinct from v_old -> k then
      v_diff := v_diff || jsonb_build_object(k, jsonb_build_object('from', v_old -> k, 'to', v_new -> k));
    end if;
  end loop;
  if v_diff = '{}'::jsonb then raise exception 'no_change' using errcode = '22023'; end if;
  begin
    update institutions set name = v_new ->> 'name', name_bn = v_new ->> 'name_bn', address = v_new ->> 'address',
           phone = v_new ->> 'phone', eiin = v_new ->> 'eiin', board_college_code = v_new ->> 'board_college_code',
           established_year = p_year
     where id = p_inst;
  exception
    when unique_violation then
      if sqlerrm like '%eiin%' then raise exception 'eiin_taken' using errcode = '23505'; end if;
      if sqlerrm like '%board%' then raise exception 'board_code_taken' using errcode = '23505'; end if;
      raise;
    when check_violation then
      if sqlerrm like '%eiin%' then raise exception 'invalid_eiin' using errcode = '23514'; end if;
      if sqlerrm like '%board%' then raise exception 'invalid_board_code' using errcode = '23514'; end if;
      if sqlerrm like '%phone%' then raise exception 'invalid_phone' using errcode = '23514'; end if;
      if sqlerrm like '%year%' then raise exception 'invalid_year' using errcode = '23514'; end if;
      raise;
  end;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), p_inst, 'institution_update', 'institution', p_inst::text, v_diff);
end $$;

-- ───────────────────────── grants ─────────────────────────
revoke all on function set_platform_logo(text), clear_platform_logo(), set_my_name(text),
  update_institution_info(uuid, text, text, text, text, text, text, int) from public, anon;
grant execute on function set_platform_logo(text), clear_platform_logo(), set_my_name(text),
  update_institution_info(uuid, text, text, text, text, text, text, int) to authenticated;
