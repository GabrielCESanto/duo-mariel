-- Token do login unificado da Meta (usuário do sistema do portfólio
-- empresarial, prefixo "EAA") não vence em 60 dias como o do login do
-- Instagram: salvar_instagram passa a aceitar token sem validade
-- (token_expira_em = null), e o robô não tenta renovar esse tipo.
drop function if exists public.salvar_instagram(text, text, text);

create or replace function public.salvar_instagram(
  p_token text,
  p_ig_user_id text default null,
  p_username text default null,
  p_sem_validade boolean default false
)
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
  values (
    1, nullif(trim(p_token), ''), p_ig_user_id, p_username,
    case when p_sem_validade then null else now() + interval '60 days' end,
    now()
  )
  on conflict (id) do update set
    access_token = excluded.access_token,
    -- Token novo pode ser de outra conta: não reaproveita a conta antiga (se
    -- vier vazia, o robô descobre a conta pelo próprio token)
    ig_user_id = excluded.ig_user_id,
    username = excluded.username,
    token_expira_em = excluded.token_expira_em,
    atualizado_em = now();
end;
$$;

revoke all on function public.salvar_instagram(text, text, text, boolean) from public, anon;
grant execute on function public.salvar_instagram(text, text, text, boolean) to authenticated;
