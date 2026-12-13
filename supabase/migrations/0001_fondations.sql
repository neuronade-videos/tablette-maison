-- Tablette Maison : fondations (famille, membres, accès, événements, Google Agenda)

create extension if not exists pgcrypto;

-- Une famille
create table public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  timezone text not null default 'Europe/Paris',
  created_at timestamptz not null default now()
);

-- Les membres (parents et enfants). Un enfant n'a pas de compte.
create table public.members (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  name text not null,
  role text not null check (role in ('parent','child')),
  color text not null default '#6b8afd',
  emoji text,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.members(family_id);

-- Qui (quel compte) a accès à quelle famille : un parent, ou la tablette murale
create table public.family_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  family_id uuid not null references public.families(id) on delete cascade,
  kind text not null check (kind in ('parent','tablet')),
  member_id uuid references public.members(id) on delete set null,
  label text,
  created_at timestamptz not null default now()
);
create index on public.family_access(family_id);

-- Codes d'appairage : un parent crée un code, la tablette (ou l'autre parent) le saisit
create table public.pairing_codes (
  code text primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  kind text not null check (kind in ('parent','tablet')),
  member_id uuid references public.members(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  expires_at timestamptz not null default now() + interval '30 minutes',
  used_at timestamptz
);

-- Échecs de saisie de code (protection contre les essais au hasard)
create table public.pairing_failures (
  id bigint generated always as identity primary key,
  user_id uuid,
  at timestamptz not null default now()
);

-- Événements du calendrier familial
create table public.events (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  all_day boolean not null default false,
  member_ids uuid[] not null default '{}',
  notes text,
  source text not null default 'app' check (source in ('app','google')),
  google_event_id text,
  google_etag text,
  google_synced_at timestamptz,
  deleted boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.events(family_id, starts_at);
create unique index events_google_uid on public.events(family_id, google_event_id) where google_event_id is not null;

-- updated_at suit chaque modification. Quand la synchro Google écrit, elle touche
-- google_synced_at : les deux prennent alors la même heure, l'événement est « à jour ».
-- Un événement est « à envoyer à Google » quand updated_at > google_synced_at.
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.updated_at := now();
    if new.google_synced_at is not null then new.google_synced_at := now(); end if;
  else
    if new is not distinct from old then return new; end if;
    new.updated_at := now();
    if new.google_synced_at is distinct from old.google_synced_at and new.google_synced_at is not null then
      new.google_synced_at := now();
    end if;
  end if;
  return new;
end $$;
create trigger events_touch before insert or update on public.events
  for each row execute function public.touch_updated_at();

-- Lien avec Google Agenda (jetons : lisibles seulement par le serveur)
create table public.google_links (
  family_id uuid primary key references public.families(id) on delete cascade,
  calendar_id text,
  calendar_name text,
  google_email text,
  refresh_token text,
  sync_token text,
  last_sync_at timestamptz,
  last_error text,
  oauth_state text,
  created_at timestamptz not null default now()
);

-- Réglages serveur (identifiants Google, secret du cron). Jamais lisibles par l'appli.
create table public.app_secrets (
  key text primary key,
  value text not null
);

-- Fonctions d'aide pour la sécurité
create or replace function public.my_family_id() returns uuid
language sql stable security definer set search_path = public as $$
  select family_id from public.family_access where user_id = auth.uid()
$$;

create or replace function public.i_am_parent() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.family_access where user_id = auth.uid() and kind = 'parent')
$$;

-- Sécurité ligne par ligne
alter table public.families enable row level security;
alter table public.members enable row level security;
alter table public.family_access enable row level security;
alter table public.pairing_codes enable row level security;
alter table public.events enable row level security;
alter table public.google_links enable row level security;
alter table public.app_secrets enable row level security;
alter table public.pairing_failures enable row level security;

create policy "famille lisible" on public.families for select using (id = public.my_family_id());
create policy "famille modifiable par parent" on public.families for update using (id = public.my_family_id() and public.i_am_parent());

create policy "membres lisibles" on public.members for select using (family_id = public.my_family_id());
create policy "membres gérés par parent" on public.members for all
  using (family_id = public.my_family_id() and public.i_am_parent())
  with check (family_id = public.my_family_id() and public.i_am_parent());

create policy "accès lisibles" on public.family_access for select using (family_id = public.my_family_id());
create policy "accès supprimables par parent" on public.family_access for delete using (family_id = public.my_family_id() and public.i_am_parent());

create policy "codes lisibles par parent" on public.pairing_codes for select using (family_id = public.my_family_id() and public.i_am_parent());

-- La tablette et les parents peuvent lire et écrire les événements de la famille
create policy "événements lisibles" on public.events for select using (family_id = public.my_family_id());
create policy "événements ajout" on public.events for insert with check (family_id = public.my_family_id());
create policy "événements modif" on public.events for update using (family_id = public.my_family_id()) with check (family_id = public.my_family_id());

-- google_links : seulement un résumé via une fonction (pas le jeton)
create or replace function public.google_status() returns table(connected boolean, calendar_name text, google_email text, last_sync_at timestamptz, last_error text)
language sql stable security definer set search_path = public as $$
  select g.refresh_token is not null, g.calendar_name, g.google_email, g.last_sync_at, g.last_error
  from public.google_links g where g.family_id = public.my_family_id()
$$;

-- Création de la famille par le premier parent
create or replace function public.create_family(family_name text, me_name text, others jsonb default '[]'::jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare fid uuid; mid uuid; o jsonb; i int := 1;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if exists(select 1 from family_access where user_id = auth.uid()) then raise exception 'Déjà dans une famille'; end if;
  insert into families(name) values (family_name) returning id into fid;
  insert into members(family_id, name, role, color, sort) values (fid, me_name, 'parent', '#3b82f6', 0) returning id into mid;
  insert into family_access(user_id, family_id, kind, member_id) values (auth.uid(), fid, 'parent', mid);
  for o in select * from jsonb_array_elements(others) loop
    insert into members(family_id, name, role, color, emoji, sort)
    values (fid, o->>'name', coalesce(o->>'role','child'), coalesce(o->>'color','#94a3b8'), o->>'emoji', i);
    i := i + 1;
  end loop;
  return fid;
end $$;

-- Un parent crée un code d'appairage (tablette, ou autre parent)
create or replace function public.create_pairing_code(code_kind text, for_member uuid default null)
returns text language plpgsql security definer set search_path = public as $$
declare c text; fid uuid := my_family_id();
begin
  if not i_am_parent() then raise exception 'Réservé aux parents'; end if;
  if code_kind not in ('parent','tablet') then raise exception 'Type inconnu'; end if;
  loop
    c := lpad((floor(random()*1000000))::int::text, 6, '0');
    exit when not exists(select 1 from pairing_codes where code = c and used_at is null and expires_at > now());
  end loop;
  delete from pairing_codes where code = c;
  insert into pairing_codes(code, family_id, kind, member_id, created_by) values (c, fid, code_kind, for_member, auth.uid());
  return c;
end $$;

-- Le compte connecté utilise un code pour rejoindre la famille
create or replace function public.redeem_pairing_code(the_code text, device_label text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare p pairing_codes;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if (select count(*) from pairing_failures where at > now() - interval '15 minutes') >= 20 then
    raise exception 'Trop d''essais, réessaie dans 15 minutes';
  end if;
  select * into p from pairing_codes where code = the_code and used_at is null and expires_at > now() for update;
  if not found then
    insert into pairing_failures(user_id) values (auth.uid());
    raise exception 'Code invalide ou expiré';
  end if;
  insert into family_access(user_id, family_id, kind, member_id, label)
  values (auth.uid(), p.family_id, p.kind, p.member_id, device_label)
  on conflict (user_id) do update set family_id = excluded.family_id, kind = excluded.kind, member_id = excluded.member_id, label = excluded.label;
  update pairing_codes set used_at = now() where code = the_code;
  return p.family_id;
end $$;

revoke all on function public.create_family(text, text, jsonb) from public, anon;
revoke all on function public.create_pairing_code(text, uuid) from public, anon;
revoke all on function public.redeem_pairing_code(text, text) from public, anon;
grant execute on function public.create_family(text, text, jsonb) to authenticated;
grant execute on function public.create_pairing_code(text, uuid) to authenticated;
grant execute on function public.redeem_pairing_code(text, text) to authenticated;

-- Temps réel
alter publication supabase_realtime add table public.events, public.members;
alter table public.events replica identity full;
