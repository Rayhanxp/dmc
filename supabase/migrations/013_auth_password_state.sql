-- 013: password state for invite / reset / change, and audit events for in-app auth links (Option A).
-- Links themselves are never stored anywhere: only the fact that one was created, for whom, and by whom.

-- null = this user has never chosen a password (invited, or seeded with a temporary one).
-- The app sends such users to /set-password before anything else.
alter table profiles add column password_set_at timestamptz;

-- Anyone who has already signed in keeps working (the current Super Admin is not locked out).
update profiles p set password_set_at = now()
from auth.users u
where u.id = p.id and u.last_sign_in_at is not null;

-- The caller's own row only. Clients still have no UPDATE grant on profiles.
create or replace function mark_password_set(p_kind text) returns void
language plpgsql security definer set search_path = public as $$
declare v_inst uuid;
begin
  if auth.uid() is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_kind is null or p_kind not in ('set', 'reset', 'changed') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  update profiles set password_set_at = now() where id = auth.uid();
  if not found then raise exception 'no_profile' using errcode = '42501'; end if;
  select institution_id into v_inst from institution_admins where user_id = auth.uid();
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id)
  values (auth.uid(), v_inst, 'password_' || p_kind, 'profile', auth.uid()::text);
end $$;

-- Called by the Super Admin's own session right after the server generated a link.
create or replace function log_auth_link(p_user uuid, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
declare v_inst uuid;
begin
  if not is_super_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_kind is null or p_kind not in ('invite', 'recovery') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  if not exists (select 1 from profiles where id = p_user) then
    raise exception 'no_profile' using errcode = '22023';
  end if;
  select institution_id into v_inst from institution_admins where user_id = p_user;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id)
  values (auth.uid(), v_inst, case p_kind when 'invite' then 'invite_link_created' else 'reset_link_created' end,
          'profile', p_user::text);
end $$;

revoke all on function mark_password_set(text) from public, anon;
revoke all on function log_auth_link(uuid, text) from public, anon;
grant execute on function mark_password_set(text), log_auth_link(uuid, text) to authenticated;
