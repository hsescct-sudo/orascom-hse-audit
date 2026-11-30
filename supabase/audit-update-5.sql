-- Corporate HSE Audits, update 5
-- Run once in Supabase: SQL Editor, New query, paste all of this, Run.
--
-- People who had a sign-in in the old Flash Audit system can now get a
-- sign-in from Auditors and users like everyone else. Before, the system
-- stopped and said "already has a sign-in", and nothing changed.
-- Now the administrator's temporary password replaces the old password,
-- and the person sets their own at the first sign-in.

create or replace function public.ha_admin_set_login(p_email text, p_password text)
returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  e text := lower(trim(coalesce(p_email, '')));
  uid uuid;
  ours boolean;
begin
  if public.ha_role() is distinct from 'admin' then
    raise exception 'Only an administrator can make sign-ins.';
  end if;
  if not exists (select 1 from public.ha_members where lower(email) = e) then
    raise exception 'Add this person under Auditors and users first.';
  end if;
  if length(coalesce(p_password, '')) < 8 then
    raise exception 'The password needs at least 8 characters.';
  end if;
  if e = lower(coalesce(auth.jwt() ->> 'email', '')) then
    raise exception 'Change your own password from Settings, Change my password.';
  end if;
  select u.id, coalesce((u.raw_app_meta_data ->> 'ha_created')::boolean, false)
    into uid, ours
    from auth.users u where lower(u.email) = e limit 1;

  if uid is null then
    uid := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, email_change, email_change_token_new, recovery_token)
    values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', e,
            crypt(p_password, gen_salt('bf')), now(),
            jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'ha_created', true),
            '{}'::jsonb, now(), now(), '', '', '', '');
    insert into auth.identities (user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (uid, uid::text, jsonb_build_object('sub', uid::text, 'email', e, 'email_verified', true),
            'email', now(), now(), now());
    update public.ha_members set must_change = true where lower(email) = e;
    return 'created';
  end if;

  -- An existing sign-in: ours (a new password) or from the old Flash Audit (taken over).
  update auth.users
     set encrypted_password = crypt(p_password, gen_salt('bf')),
         email_confirmed_at = coalesce(email_confirmed_at, now()),
         raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('ha_created', true),
         banned_until = null,
         updated_at = now()
   where id = uid;
  if not exists (select 1 from auth.identities where user_id = uid and provider = 'email') then
    insert into auth.identities (user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (uid, uid::text, jsonb_build_object('sub', uid::text, 'email', e, 'email_verified', true),
            'email', now(), now(), now());
  end if;
  update public.ha_members set must_change = true where lower(email) = e;
  return case when ours then 'reset' else 'taken' end;
end;
$$;

revoke all on function public.ha_admin_set_login(text, text) from public, anon;
grant execute on function public.ha_admin_set_login(text, text) to authenticated;
