-- Rotadle: günlük skorlar ve oyuncu karşılaştırması.
-- Supabase panelinde SQL Editor'a yapıştırıp çalıştır (Run). Tekrar çalıştırmak güvenli:
-- tablo zaten varsa yalnızca eksik kısımlar (Randevu için "game" sütunu) eklenir.

-- Her oyuncunun (tarayıcının) her gün ve her oyun için tek bir skoru olur.
create table if not exists public.scores (
  day        date        not null,
  player     uuid        not null,
  score      smallint    not null check (score between 0 and 500 and score % 5 = 0),
  rounds     smallint[]  not null check (cardinality(rounds) = 5),
  created_at timestamptz not null default now(),
  primary key (day, player)
);

-- Randevu modu: aynı tablo, "game" sütunuyla ('rota' = günlük bulmaca, 'randevu' = Randevu).
alter table public.scores add column if not exists game text not null default 'rota' check (game in ('rota', 'randevu'));
do $$
begin
  -- birincil anahtar (gün, oyuncu) ise (gün, oyuncu, oyun) yap
  if (select array_length(conkey, 1) from pg_constraint where conrelid = 'public.scores'::regclass and contype = 'p') = 2 then
    alter table public.scores drop constraint scores_pkey;
    alter table public.scores add constraint scores_pkey primary key (day, player, game);
  end if;
end $$;

alter table public.scores enable row level security;

-- Herkes yalnızca bugünün skorunu ekleyebilir (saat dilimi farkı için ±1 gün).
-- Okuma izni yok: satırların kendisi kimseye görünmez.
drop policy if exists "add todays score" on public.scores;
create policy "add todays score" on public.scores
  for insert to anon
  with check (day between current_date - 1 and current_date + 1);

grant insert on public.scores to anon;

-- Dağılım: bir gün için her puandan kaç oyuncu var. Yalnızca sayıları döndürür.
-- score_histogram(d): günlük bulmaca; score_histogram(d, g): seçilen oyun ('randevu').
create or replace function public.score_histogram(d date)
returns table (score smallint, n bigint)
language sql stable security definer set search_path = public
as $$
  select s.score, count(*) from public.scores s where s.day = d and s.game = 'rota' group by s.score order by s.score;
$$;

create or replace function public.score_histogram(d date, g text)
returns table (score smallint, n bigint)
language sql stable security definer set search_path = public
as $$
  select s.score, count(*) from public.scores s where s.day = d and s.game = g group by s.score order by s.score;
$$;

revoke all on function public.score_histogram(date) from public;
grant execute on function public.score_histogram(date) to anon;
revoke all on function public.score_histogram(date, text) from public;
grant execute on function public.score_histogram(date, text) to anon;
