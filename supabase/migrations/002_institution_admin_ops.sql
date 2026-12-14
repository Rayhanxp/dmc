-- Phase 2: audited institution ops. Writes by Super Admin only.
create or replace function create_institution(p_name text, p_code text, p_location text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not is_super_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into institutions (name, code, location)
  values (trim(p_name), upper(trim(p_code)), nullif(trim(p_location), ''))
  returning id into v_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_id, 'create', 'institution', v_id::text, jsonb_build_object('name', p_name, 'code', p_code));
  return v_id;
end $$;

create or replace function set_institution_status(p_id uuid, p_status institution_status)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_super_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update institutions set status = p_status where id = p_id;
  if not found then raise exception 'institution not found'; end if;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), p_id, 'status_change', 'institution', p_id::text, jsonb_build_object('status', p_status));
end $$;

-- Replace direct write grants: institutions are written only through the functions above.
revoke insert, update on institutions from authenticated;
drop policy if exists inst_insert on institutions;
drop policy if exists inst_update on institutions;

-- Linking an invited user is done by the server (service role) via this function, which also audits.
create or replace function link_institution_admin(p_user uuid, p_full_name text, p_institution uuid, p_actor uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name, role) values (p_user, trim(p_full_name), 'institution_admin');
  insert into institution_admins (user_id, institution_id) values (p_user, p_institution);
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (p_actor, p_institution, 'invite_admin', 'profile', p_user::text, jsonb_build_object('full_name', p_full_name));
end $$;

revoke all on function link_institution_admin(uuid, text, uuid, uuid) from public, anon, authenticated;
grant execute on function create_institution(text, text, text), set_institution_status(uuid, institution_status) to authenticated;
