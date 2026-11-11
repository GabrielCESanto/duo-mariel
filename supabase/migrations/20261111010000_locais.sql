-- Locais frequentes (bares/restaurantes onde o duo toca sempre). O admin
-- cadastra só nome, CEP e número — rua, bairro, cidade e UF vêm do ViaCEP.
-- O show aponta pro local (eventos.local_id) e a Agenda pública usa o
-- endereço completo no "Como chegar".
create table if not exists public.locais (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  tipo text not null default 'restaurante' check (tipo in ('bar', 'restaurante')),
  cep text,
  numero text,
  logradouro text,
  bairro text,
  cidade text,
  uf text,
  created_at timestamptz not null default now()
);

alter table public.locais enable row level security;

-- Endereço de bar/restaurante é informação pública: qualquer visitante lê
drop policy if exists "locais: leitura publica" on public.locais;
create policy "locais: leitura publica"
  on public.locais for select
  using (true);

drop policy if exists "locais: insert autenticado" on public.locais;
create policy "locais: insert autenticado"
  on public.locais for insert
  to authenticated
  with check (true);

drop policy if exists "locais: update autenticado" on public.locais;
create policy "locais: update autenticado"
  on public.locais for update
  to authenticated
  using (true);

drop policy if exists "locais: delete autenticado" on public.locais;
create policy "locais: delete autenticado"
  on public.locais for delete
  to authenticated
  using (true);

grant select on table public.locais to anon;

-- Vínculo do show com o local cadastrado (apagar o local não apaga o show)
alter table public.eventos
  add column if not exists local_id uuid references public.locais(id) on delete set null;
grant select (local_id) on table public.eventos to anon;
