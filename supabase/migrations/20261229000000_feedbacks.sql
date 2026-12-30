-- ---------- TABELA: feedbacks (depoimentos na página inicial) ----------
-- Cada feedback tem foto de quem falou e OU um texto OU um áudio.
-- Foto e áudio ficam no bucket público "feedbacks".
create table if not exists public.feedbacks (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  contexto text,                         -- ex.: "Casamento · Curitiba, out/2026"
  tipo text not null default 'texto' check (tipo in ('texto', 'audio')),
  texto text,
  foto_path text,
  audio_path text,
  ordem int not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.feedbacks enable row level security;

-- Visitante só lê os ativos; logado lê todos
drop policy if exists "feedbacks: leitura publica" on public.feedbacks;
create policy "feedbacks: leitura publica"
  on public.feedbacks for select
  using (ativo or auth.role() = 'authenticated');

drop policy if exists "feedbacks: insert autenticado" on public.feedbacks;
create policy "feedbacks: insert autenticado"
  on public.feedbacks for insert to authenticated with check (true);

drop policy if exists "feedbacks: update autenticado" on public.feedbacks;
create policy "feedbacks: update autenticado"
  on public.feedbacks for update to authenticated using (true);

drop policy if exists "feedbacks: delete autenticado" on public.feedbacks;
create policy "feedbacks: delete autenticado"
  on public.feedbacks for delete to authenticated using (true);

insert into storage.buckets (id, name, public)
values ('feedbacks', 'feedbacks', true)
on conflict (id) do nothing;

drop policy if exists "feedbacks: upload autenticado" on storage.objects;
create policy "feedbacks: upload autenticado"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'feedbacks');

drop policy if exists "feedbacks: update objeto autenticado" on storage.objects;
create policy "feedbacks: update objeto autenticado"
  on storage.objects for update to authenticated
  using (bucket_id = 'feedbacks');

drop policy if exists "feedbacks: delete objeto autenticado" on storage.objects;
create policy "feedbacks: delete objeto autenticado"
  on storage.objects for delete to authenticated
  using (bucket_id = 'feedbacks');
