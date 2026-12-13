create table public.shift_plans (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  start_date date not null,
  pattern text not null check (pattern ~ '^[MSNR]+$'),
  created_at timestamptz not null default now(),
  unique (member_id)
);

create table public.shift_overrides (
  plan_id uuid not null references public.shift_plans(id) on delete cascade,
  family_id uuid not null references public.families(id) on delete cascade,
  day date not null,
  code text not null check (code in ('M','S','N','R','C')),
  primary key (plan_id, day)
);

alter table public.events add column if not exists shift_ok boolean not null default false;

alter table public.shift_plans enable row level security;
alter table public.shift_overrides enable row level security;

create policy "plans lisibles" on public.shift_plans for select using (family_id = public.my_family_id());
create policy "plans gérés par parent" on public.shift_plans for all
  using (family_id = public.my_family_id() and public.i_am_parent())
  with check (family_id = public.my_family_id() and public.i_am_parent());

create policy "jours lisibles" on public.shift_overrides for select using (family_id = public.my_family_id());
create policy "jours gérés par parent" on public.shift_overrides for all
  using (family_id = public.my_family_id() and public.i_am_parent())
  with check (family_id = public.my_family_id() and public.i_am_parent());

alter publication supabase_realtime add table public.shift_plans, public.shift_overrides;
alter table public.shift_overrides replica identity full;
