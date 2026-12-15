-- Rotadle: günlük skorlar ve oyuncu karşılaştırması.
-- Supabase panelinde SQL Editor'a yapıştırıp bir kez çalıştır (Run).

-- Her oyuncunun (tarayıcının) her gün için tek bir skoru olur.
create table if not exists public.scores (
  day        date        not null,
  player     uuid        not null,
  score      smallint    not null check (score between 0 and 500 and score % 5 = 0),
  rounds     smallint[]  not null check (cardinality(rounds) = 5),
  created_at timestamptz not null default now(),
  primary key (day, player)
);

alter table public.scores enable row level security;

-- Herkes yalnızca bugünün skorunu ekleyebilir (saat dilimi farkı için ±1 gün).
-- Okuma izni yok: satırların kendisi kimseye görünmez.
drop policy if exists "add todays score" on public.scores;
create policy "add todays score" on public.scores
  for insert to anon
  with check (day between current_date - 1 and current_date + 1);

grant insert on public.scores to anon;

-- Dağılım: bir gün için her puandan kaç oyuncu var. Yalnızca sayıları döndürür.
create or replace function public.score_histogram(d date)
returns table (score smallint, n bigint)
language sql stable security definer set search_path = public
as $$
  select s.score, count(*) from public.scores s where s.day = d group by s.score order by s.score;
$$;

revoke all on function public.score_histogram(date) from public;
grant execute on function public.score_histogram(date) to anon;
