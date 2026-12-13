-- Rappels sur mesure (F1)
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  title text not null,
  notes text,
  recipients uuid[] not null default '{}',          -- membres concernés (vide = les deux parents)
  repeat text not null default 'once' check (repeat in ('once','daily','weekly','monthly','yearly')),
  start_date date not null,                          -- 1re occurrence (ou date unique)
  days int[] not null default '{}',                  -- jours de la semaine pour weekly (0 = dimanche)
  at_time time not null default '08:00',
  nag boolean not null default false,                -- insiste chaque jour jusqu'à « fait »
  done_at timestamptz,                               -- pour un rappel unique / qui insiste
  archived boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.reminders(family_id);

-- « Fait » pour une occurrence d'un rappel qui se répète
create table public.reminder_done (
  reminder_id uuid not null references public.reminders(id) on delete cascade,
  family_id uuid not null references public.families(id) on delete cascade,
  day date not null,
  done boolean not null default true,              -- décocher = done à false (pas d'effacement)
  done_by uuid references public.members(id) on delete set null,
  done_at timestamptz not null default now(),
  primary key (reminder_id, day)
);

-- Rappels attachés aux événements : [{"d":1,"t":"19:00"}, {"m":60}]
alter table public.events add column if not exists alerts jsonb not null default '[]'::jsonb;

-- Abonnements aux notifications (un par téléphone)
create table public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  family_id uuid not null references public.families(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

-- Journal des notifications envoyées (évite les doublons)
create table public.notification_log (
  key text primary key,
  family_id uuid,
  sent_at timestamptz not null default now()
);

alter table public.reminders enable row level security;
alter table public.reminder_done enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.notification_log enable row level security;

create policy "rappels lisibles" on public.reminders for select using (family_id = public.my_family_id());
create policy "rappels ajout" on public.reminders for insert with check (family_id = public.my_family_id());
create policy "rappels modif" on public.reminders for update using (family_id = public.my_family_id()) with check (family_id = public.my_family_id());

create policy "faits lisibles" on public.reminder_done for select using (family_id = public.my_family_id());
create policy "faits ajout" on public.reminder_done for insert with check (family_id = public.my_family_id());
create policy "faits modif" on public.reminder_done for update using (family_id = public.my_family_id()) with check (family_id = public.my_family_id());

create policy "abonnement perso lecture" on public.push_subscriptions for select using (user_id = auth.uid());
create policy "abonnement perso ajout" on public.push_subscriptions for insert with check (user_id = auth.uid() and family_id = public.my_family_id());
create policy "abonnement perso modif" on public.push_subscriptions for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.touch_reminder() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger reminders_touch before update on public.reminders
  for each row execute function public.touch_reminder();

alter publication supabase_realtime add table public.reminders, public.reminder_done;
