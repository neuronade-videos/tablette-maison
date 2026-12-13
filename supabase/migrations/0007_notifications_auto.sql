-- Chaque minute, le serveur regarde s'il y a des notifications à envoyer.
select cron.schedule(
  'notifications',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://deucryxvecyssyzsnurf.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select value from public.app_secrets where key = 'cron_secret')),
    body := '{}'::jsonb
  )
  where exists (select 1 from public.push_subscriptions);
  $$
);
