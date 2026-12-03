-- Story automático no Instagram: um robô (GitHub Actions, a cada 15 min —
-- ver .github/workflows/story-instagram.yml e scripts/story-instagram.mjs)
-- publica a arte de divulgação como story quando faltam 23h pra um show
-- público (bar, restaurante ou evento público).

-- ---------- Controle por show (privado: o anon não recebe grant) ----------
alter table public.eventos add column if not exists story_auto boolean not null default true;
alter table public.eventos add column if not exists story_publicado_em timestamptz;
alter table public.eventos add column if not exists story_media_id text;
alter table public.eventos add column if not exists story_erro text;
alter table public.eventos add column if not exists story_tentativas int not null default 0;

-- ---------- Conexão com o Instagram (linha única) ----------
-- Token de longa duração (60 dias) da conta profissional do duo. O robô
-- renova sozinho antes de vencer. RLS ligado e SEM policies: só a service
-- role (o robô) lê e escreve direto; o admin usa as funções abaixo, que
-- nunca devolvem o token.
create table if not exists public.instagram_conexao (
  id int primary key default 1 check (id = 1),
  access_token text,
  ig_user_id text,
  username text,
  token_expira_em timestamptz,
  atualizado_em timestamptz not null default now()
);
alter table public.instagram_conexao enable row level security;
revoke all on table public.instagram_conexao from anon, authenticated;

-- Admin cola o token (e, se já souber, o usuário/ID validados no navegador)
create or replace function public.salvar_instagram(p_token text, p_ig_user_id text default null, p_username text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'login necessário';
  end if;
  insert into public.instagram_conexao (id, access_token, ig_user_id, username, token_expira_em, atualizado_em)
  values (1, nullif(trim(p_token), ''), p_ig_user_id, p_username, now() + interval '60 days', now())
  on conflict (id) do update set
    access_token = excluded.access_token,
    ig_user_id = coalesce(excluded.ig_user_id, public.instagram_conexao.ig_user_id),
    username = coalesce(excluded.username, public.instagram_conexao.username),
    token_expira_em = excluded.token_expira_em,
    atualizado_em = now();
end;
$$;

-- Status pro admin, sem expor o token
create or replace function public.status_instagram()
returns table (conectado boolean, username text, token_expira_em timestamptz, atualizado_em timestamptz)
language sql
security definer
set search_path = public
as $$
  select c.access_token is not null, c.username, c.token_expira_em, c.atualizado_em
  from public.instagram_conexao c
  where auth.uid() is not null and c.id = 1;
$$;

revoke all on function public.salvar_instagram(text, text, text) from public, anon;
revoke all on function public.status_instagram() from public, anon;
grant execute on function public.salvar_instagram(text, text, text) to authenticated;
grant execute on function public.status_instagram() to authenticated;

-- ---------- Imagens dos stories ----------
-- A API do Instagram baixa a imagem de uma URL pública: o robô sobe o JPEG
-- aqui (com a service role) antes de publicar.
insert into storage.buckets (id, name, public)
values ('divulgacao', 'divulgacao', true)
on conflict (id) do nothing;
