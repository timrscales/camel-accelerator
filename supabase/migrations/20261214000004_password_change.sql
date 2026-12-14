-- Forced password change on first sign-in.
-- The class version let the page clear must_change_password itself, so anyone could skip the
-- change by updating that column directly. Here the flag clears only when the account's
-- password actually changes. The admin function sets it back to true after a reset.

create or replace function private.password_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.members set must_change_password = false where user_id = new.id;
  return new;
end $$;
revoke all on function private.password_changed() from public, anon, authenticated;

create trigger camel_password_changed
  after update of encrypted_password on auth.users
  for each row
  when (old.encrypted_password is distinct from new.encrypted_password)
  execute function private.password_changed();
