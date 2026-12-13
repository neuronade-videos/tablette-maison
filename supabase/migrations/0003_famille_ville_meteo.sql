alter table public.families add column if not exists city text, add column if not exists lat double precision, add column if not exists lon double precision;
alter publication supabase_realtime add table public.families;
