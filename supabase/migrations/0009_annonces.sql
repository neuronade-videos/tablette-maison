-- « Un truc à dire ? » : petites annonces de la famille (congé, info, bonne nouvelle…)
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  member_id uuid references public.members(id) on delete set null,   -- qui parle
  kind text not null default 'info' check (kind in ('info','conge','attention','besoin','bravo')),
  text text not null check (length(text) between 1 and 500),
  from_day date not null default current_date,      -- concerné à partir de
  until_day date not null default current_date + 3, -- affiché jusqu'au (inclus)
  archived boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.announcements(family_id, until_day);

alter table public.announcements enable row level security;
-- Tout le monde dans la famille (y compris la tablette) peut lire, écrire et retirer une annonce
create policy "annonces lisibles" on public.announcements for select using (family_id = public.my_family_id());
create policy "annonces ajout" on public.announcements for insert with check (family_id = public.my_family_id());
create policy "annonces modif" on public.announcements for update using (family_id = public.my_family_id()) with check (family_id = public.my_family_id());

alter publication supabase_realtime add table public.announcements;
