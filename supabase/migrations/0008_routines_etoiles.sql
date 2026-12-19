-- Routines par personne (F4) : les mêmes choses chaque jour, cochées sur la tablette, qui rapportent des étoiles
create table public.routines (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  title text not null,
  icon text not null default '⭐',                    -- l'image (emoji) que touchent les enfants
  moment text not null default 'matin' check (moment in ('matin','apres','soir')),
  days int[] not null default '{0,1,2,3,4,5,6}',      -- jours de la semaine (0 = dimanche)
  stars int not null default 1 check (stars between 0 and 10),
  sort int not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.routines(family_id);

-- Une coche par routine et par jour (décocher = done à false, pas d'effacement)
create table public.routine_done (
  routine_id uuid not null references public.routines(id) on delete cascade,
  family_id uuid not null references public.families(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  day date not null,
  done boolean not null default true,
  stars int not null default 1,                       -- étoiles gagnées (figées au moment de la coche)
  done_at timestamptz not null default now(),
  primary key (routine_id, day)
);
create index on public.routine_done(family_id, day);

-- Récompenses à gagner avec les étoiles
create table public.rewards (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  title text not null,
  icon text not null default '🎁',
  cost int not null check (cost > 0),
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

-- Mouvements d'étoiles décidés par un parent : récompense échangée (négatif) ou bonus (positif)
create table public.star_moves (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  amount int not null,
  reason text not null,
  reward_id uuid references public.rewards(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.star_moves(family_id);

alter table public.routines enable row level security;
alter table public.routine_done enable row level security;
alter table public.rewards enable row level security;
alter table public.star_moves enable row level security;

create policy "routines lisibles" on public.routines for select using (family_id = public.my_family_id());
create policy "routines ajout parents" on public.routines for insert with check (family_id = public.my_family_id() and public.i_am_parent());
create policy "routines modif parents" on public.routines for update using (family_id = public.my_family_id() and public.i_am_parent()) with check (family_id = public.my_family_id());

-- La tablette (les enfants) peut cocher
create policy "coches lisibles" on public.routine_done for select using (family_id = public.my_family_id());
create policy "coches ajout" on public.routine_done for insert with check (family_id = public.my_family_id());
create policy "coches modif" on public.routine_done for update using (family_id = public.my_family_id()) with check (family_id = public.my_family_id());

create policy "recompenses lisibles" on public.rewards for select using (family_id = public.my_family_id());
create policy "recompenses ajout parents" on public.rewards for insert with check (family_id = public.my_family_id() and public.i_am_parent());
create policy "recompenses modif parents" on public.rewards for update using (family_id = public.my_family_id() and public.i_am_parent()) with check (family_id = public.my_family_id());

create policy "etoiles lisibles" on public.star_moves for select using (family_id = public.my_family_id());
create policy "etoiles ajout parents" on public.star_moves for insert with check (family_id = public.my_family_id() and public.i_am_parent());

-- Solde d'étoiles par personne
create or replace function public.star_balances()
returns table(member_id uuid, stars bigint)
language sql stable security invoker set search_path = public as $$
  select t.member_id, sum(t.n)::bigint from (
    select d.member_id, d.stars as n from public.routine_done d where d.done and d.family_id = public.my_family_id()
    union all
    select s.member_id, s.amount from public.star_moves s where s.family_id = public.my_family_id()
  ) t group by t.member_id
$$;

alter publication supabase_realtime add table public.routines, public.routine_done, public.rewards, public.star_moves;
