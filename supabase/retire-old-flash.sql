-- Optional. The old Flash sign-in page is gone, so nobody signed out
-- needs the old project list any more. This stops visitors who are not
-- signed in from reading it. Safe to run more than once.
revoke execute on function public.login_projects() from anon;
revoke execute on function public.login_projects() from public;
