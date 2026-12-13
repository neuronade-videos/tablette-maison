create extension if not exists pg_cron;
create extension if not exists pg_net;

insert into public.app_secrets(key, value)
values ('cron_secret', encode(extensions.gen_random_bytes(24), 'hex'))
on conflict (key) do nothing;

select cron.schedule(
  'synchro-google',
  '*/2 * * * *',
  $$
  select net.http_post(
    url := 'https://deucryxvecyssyzsnurf.supabase.co/functions/v1/google-sync',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select value from public.app_secrets where key = 'cron_secret')),
    body := '{}'::jsonb
  )
  where exists (select 1 from public.google_links where refresh_token is not null);
  $$
);
