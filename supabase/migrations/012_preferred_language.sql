-- 012: language preference (bn | en) that follows the user across devices.
-- Before login the language lives in the `kosh-lang` cookie; after login profiles.preferred_language wins.
-- null = not chosen yet (the cookie decides). Not audited: it is a display preference, not money or access.

alter table profiles add column preferred_language text
  constraint profiles_preferred_language_check check (preferred_language in ('bn', 'en'));

-- Clients still have no UPDATE grant on profiles (role must never be self-changed). This function changes only
-- the caller's own language and nothing else.
create or replace function set_my_language(p_lang text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_lang is null or p_lang not in ('bn', 'en') then raise exception 'invalid_language' using errcode = '22023'; end if;
  update profiles set preferred_language = p_lang where id = auth.uid();
end $$;

revoke all on function set_my_language(text) from public, anon;
grant execute on function set_my_language(text) to authenticated;
