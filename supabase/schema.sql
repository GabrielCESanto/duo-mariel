-- =============================================================
-- Schema do Site Duo Mariel
-- Execute no SQL Editor do Supabase (Dashboard > SQL Editor)
--
-- O arquivo inteiro é seguro pra rodar de novo a qualquer momento (tabelas,
-- colunas e policies só são criadas "se não existir" — cada "create policy"
-- vem com um "drop policy if exists" antes). Sempre que este arquivo
-- ganhar uma seção nova, é só colar e rodar ele inteiro de novo; não
-- precisa garimpar só o trecho novo.
-- =============================================================

-- ---------- TABELA: musicas ----------
create table if not exists public.musicas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  artista text not null,
  estilo text,
  created_at timestamptz not null default now()
);

-- Favorita (estrela) na tela de cifra — usada pra filtrar na aba Cifras
alter table public.musicas add column if not exists favorito boolean not null default false;

alter table public.musicas enable row level security;

-- Qualquer visitante pode LER o repertório
drop policy if exists "musicas: leitura publica" on public.musicas;
create policy "musicas: leitura publica"
  on public.musicas for select
  using (true);

-- Apenas usuários logados (você e sua parceira) podem alterar
drop policy if exists "musicas: insert autenticado" on public.musicas;
create policy "musicas: insert autenticado"
  on public.musicas for insert
  to authenticated
  with check (true);

drop policy if exists "musicas: update autenticado" on public.musicas;
create policy "musicas: update autenticado"
  on public.musicas for update
  to authenticated
  using (true);

drop policy if exists "musicas: delete autenticado" on public.musicas;
create policy "musicas: delete autenticado"
  on public.musicas for delete
  to authenticated
  using (true);

-- ---------- TABELA: cifra_versoes (múltiplas versões de cifra por música) ----------
-- Antes cada música só tinha 1 conjunto de campos de cifra direto em
-- "musicas". Cada linha aqui é uma versão completa e independente (upload
-- próprio, tom/capotraste/edição próprios), ex.: "Tom original", "Ao vivo".
create table if not exists public.cifra_versoes (
  id uuid primary key default gen_random_uuid(),
  musica_id uuid not null references public.musicas(id) on delete cascade,
  rotulo text not null default 'Versão 1',
  cifra_path text,
  cifra_paginas int not null default 0,
  cifra_versao bigint,
  cifra_cho text,
  ordem int not null default 0,
  created_at timestamptz not null default now()
);

alter table public.cifra_versoes enable row level security;

drop policy if exists "cifra_versoes: leitura publica" on public.cifra_versoes;
create policy "cifra_versoes: leitura publica"
  on public.cifra_versoes for select
  using (true);

drop policy if exists "cifra_versoes: insert autenticado" on public.cifra_versoes;
create policy "cifra_versoes: insert autenticado"
  on public.cifra_versoes for insert
  to authenticated
  with check (true);

drop policy if exists "cifra_versoes: update autenticado" on public.cifra_versoes;
create policy "cifra_versoes: update autenticado"
  on public.cifra_versoes for update
  to authenticated
  using (true);

drop policy if exists "cifra_versoes: delete autenticado" on public.cifra_versoes;
create policy "cifra_versoes: delete autenticado"
  on public.cifra_versoes for delete
  to authenticated
  using (true);

-- Versão que abre por padrão quando ninguém escolheu uma pelo seletor
alter table public.musicas add column if not exists cifra_versao_padrao_id uuid references public.cifra_versoes(id) on delete set null;

-- Migra a cifra que já existia em "musicas" (campo único) pra ser a
-- "Versão 1" de cada música — só roda pra quem ainda não tem nenhuma versão
insert into public.cifra_versoes (musica_id, rotulo, cifra_path, cifra_paginas, cifra_versao, cifra_cho, ordem)
select m.id, 'Versão 1', m.cifra_path, coalesce(m.cifra_paginas, 0), m.cifra_versao, m.cifra_cho, 0
from public.musicas m
where (m.cifra_path is not null or m.cifra_cho is not null)
  and not exists (select 1 from public.cifra_versoes v where v.musica_id = m.id);

update public.musicas m
set cifra_versao_padrao_id = v.id
from public.cifra_versoes v
where v.musica_id = m.id
  and v.rotulo = 'Versão 1'
  and m.cifra_versao_padrao_id is null;

-- ---------- TABELA: pedidos ----------
create table if not exists public.pedidos (
  id uuid primary key default gen_random_uuid(),
  pedido text not null,
  mensagem text,
  atendido boolean not null default false,
  created_at timestamptz not null default now()
);

-- Pedido "ignorado" (decidiu não atender) vai pro Arquivo sem ser excluído
-- — diferente de "atendido" (foi tocado). Dá pra revisar depois quais
-- pedidos chegaram e o que foi feito com cada um.
alter table public.pedidos add column if not exists ignorado boolean not null default false;

alter table public.pedidos enable row level security;

-- Visitantes NÃO acessam a tabela diretamente:
-- a inserção é feita pela Edge Function (service role, ignora RLS).
-- Somente usuários logados leem/gerenciam os pedidos.
drop policy if exists "pedidos: select autenticado" on public.pedidos;
create policy "pedidos: select autenticado"
  on public.pedidos for select
  to authenticated
  using (true);

drop policy if exists "pedidos: update autenticado" on public.pedidos;
create policy "pedidos: update autenticado"
  on public.pedidos for update
  to authenticated
  using (true);

drop policy if exists "pedidos: delete autenticado" on public.pedidos;
create policy "pedidos: delete autenticado"
  on public.pedidos for delete
  to authenticated
  using (true);

-- ---------- TABELA: sugestoes (músicas para aprender) ----------
create table if not exists public.sugestoes (
  id uuid primary key default gen_random_uuid(),
  musica text not null,
  artista text,
  mensagem text,
  origem text not null default 'visitante', -- 'visitante' | 'admin'
  para text not null default 'Ambos',       -- 'Ambos' | 'Gabriel' | 'Mariana'
  created_at timestamptz not null default now()
);

-- (Se a tabela já existia, adiciona a coluna nova)
alter table public.sugestoes add column if not exists para text not null default 'Ambos';

-- Liga uma sugestão de "revisão" à música do repertório que a originou —
-- permite abrir a cifra direto a partir da aba Revisão (antes o vínculo era
-- só pelo nome digitado, sem FK)
alter table public.sugestoes add column if not exists musica_id uuid references public.musicas(id) on delete cascade;

alter table public.sugestoes enable row level security;

-- Visitantes NÃO acessam a tabela diretamente:
-- a inserção é feita pela Edge Function (service role, ignora RLS).
-- Somente usuários logados leem/gerenciam as sugestões.
drop policy if exists "sugestoes: select autenticado" on public.sugestoes;
create policy "sugestoes: select autenticado"
  on public.sugestoes for select
  to authenticated
  using (true);

drop policy if exists "sugestoes: insert autenticado" on public.sugestoes;
create policy "sugestoes: insert autenticado"
  on public.sugestoes for insert
  to authenticated
  with check (true);

drop policy if exists "sugestoes: update autenticado" on public.sugestoes;
create policy "sugestoes: update autenticado"
  on public.sugestoes for update
  to authenticated
  using (true);

drop policy if exists "sugestoes: delete autenticado" on public.sugestoes;
create policy "sugestoes: delete autenticado"
  on public.sugestoes for delete
  to authenticated
  using (true);

-- ---------- TABELA: eventos (agenda de shows) ----------
create table if not exists public.eventos (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  local text,
  data date not null,
  hora time,
  observacao text,
  cache text,   -- privado: só a área admin vê
  duracao text, -- privado: tempo de apresentação combinado
  created_at timestamptz not null default now()
);

-- (Se a tabela já existia, adiciona as colunas novas)
alter table public.eventos add column if not exists cache text;
alter table public.eventos add column if not exists duracao text;

-- Subtítulo do card padrão da Agenda (ver Agenda.jsx) — título, subtítulo e
-- observação (usada como "detalhes") são os três textos editáveis que
-- preenchem o mesmo template visual em todos os shows.
alter table public.eventos add column if not exists subtitulo text;

-- Tipo do show (define os campos do cadastro e a exibição pública) e cidade
-- (ver migrations/20261111000000_eventos_tipo_cidade.sql)
alter table public.eventos add column if not exists tipo text;
alter table public.eventos add column if not exists cidade text;
alter table public.eventos add column if not exists notas text; -- privado (sem grant pro anon)
alter table public.eventos drop constraint if exists eventos_tipo_check;
alter table public.eventos add constraint eventos_tipo_check
  check (tipo is null or tipo in ('bar', 'restaurante', 'publico', 'privado'));

-- Senha da playlist pública desse evento (ver seção "PLAYLIST DE EVENTO"
-- mais abaixo) — cada show tem a sua própria, em vez de uma senha única
-- compartilhada entre todos. Null/vazia = playlist desativada pra esse
-- evento. Assim como cache/duracao, é privada: nunca exposta ao anon (nem
-- pela policy de leitura pública, nem pelo grant de colunas logo abaixo) —
-- só a Edge Function (service role) lê pra conferir o login do contratante.
alter table public.eventos add column if not exists senha text;

alter table public.eventos enable row level security;

-- Qualquer visitante pode LER a agenda, mas SEM as colunas privadas
-- (cache, duracao e senha ficam visíveis apenas para usuários logados /
-- a Edge Function com service role)
drop policy if exists "eventos: leitura publica" on public.eventos;
create policy "eventos: leitura publica"
  on public.eventos for select
  using (true);

revoke select on table public.eventos from anon;
grant select (id, titulo, subtitulo, local, data, hora, observacao, tipo, cidade)
  on table public.eventos to anon;

drop policy if exists "eventos: insert autenticado" on public.eventos;
create policy "eventos: insert autenticado"
  on public.eventos for insert
  to authenticated
  with check (true);

drop policy if exists "eventos: update autenticado" on public.eventos;
create policy "eventos: update autenticado"
  on public.eventos for update
  to authenticated
  using (true);

drop policy if exists "eventos: delete autenticado" on public.eventos;
create policy "eventos: delete autenticado"
  on public.eventos for delete
  to authenticated
  using (true);

-- ---------- TABELA: locais (bares/restaurantes frequentes) ----------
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

-- ---------- TABELA: videos ----------
create table if not exists public.videos (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  youtube_id text,      -- vídeo do YouTube OU...
  instagram_id text,    -- ...reel do Instagram
  created_at timestamptz not null default now()
);

-- (Se a tabela já existia, ajusta para aceitar reels)
alter table public.videos alter column youtube_id drop not null;
alter table public.videos add column if not exists instagram_id text;

alter table public.videos enable row level security;

-- Qualquer visitante pode LER os vídeos
drop policy if exists "videos: leitura publica" on public.videos;
create policy "videos: leitura publica"
  on public.videos for select
  using (true);

drop policy if exists "videos: insert autenticado" on public.videos;
create policy "videos: insert autenticado"
  on public.videos for insert
  to authenticated
  with check (true);

drop policy if exists "videos: update autenticado" on public.videos;
create policy "videos: update autenticado"
  on public.videos for update
  to authenticated
  using (true);

drop policy if exists "videos: delete autenticado" on public.videos;
create policy "videos: delete autenticado"
  on public.videos for delete
  to authenticated
  using (true);

-- ---------- CIFRAS (PDFs no Storage) ----------
-- Coluna que liga a música ao arquivo de cifra no bucket
alter table public.musicas add column if not exists cifra_path text;

-- Quantidade de páginas já convertidas em imagem (arquivos
-- "<id>-imgs<cifra_versao>-p1.jpg", "-p2.jpg" etc. no mesmo bucket).
-- Null/0 = cifra antiga que ainda só tem o PDF; nesse caso o app renderiza
-- o PDF na hora, mais devagar.
alter table public.musicas add column if not exists cifra_paginas integer;

-- Marca de versão (timestamp) de quando as imagens foram geradas/regeradas.
-- Entra no nome do arquivo: sem isso, reprocessar uma cifra reaproveitaria
-- o mesmo nome de arquivo de antes, e o cache do navegador (CacheFirst)
-- continuaria servindo pra sempre a resposta antiga (ou corrompida, de uma
-- tentativa que falhou no meio) em vez de buscar a nova.
alter table public.musicas add column if not exists cifra_versao bigint;

-- Cifra em ChordPro (texto puro, com acordes entre colchetes embutidos na
-- letra) — alternativa ao PDF, guardada direto na linha (arquivo pequeno,
-- não precisa de Storage). Quando preenchida, Cifra.jsx renderiza o texto
-- em vez do PDF/imagens; as duas colunas podem conviver (ex.: durante a
-- migração de uma cifra de PDF para .cho).
alter table public.musicas add column if not exists cifra_cho text;

-- As cifras são "restritas aos integrantes do duo" (ver Cifra.jsx) — mas
-- isso até aqui era só um gate de UI: a policy "musicas: leitura publica"
-- (using true, sem filtro de coluna) deixava cifra_path/cifra_paginas/
-- cifra_versao/cifra_cho legíveis por QUALQUER UM via API REST direta com
-- a anon key (que já é pública no bundle JS), sem passar pelo login nem
-- pela tela. Mesma técnica já usada em "eventos" pra esconder cache/
-- duracao do público: revoga o select geral do anon e libera de volta só
-- as colunas que a página pública realmente usa.
revoke select on table public.musicas from anon;
grant select (id, nome, artista, estilo) on table public.musicas to anon;

-- Bucket público para leitura (URLs estáveis = funciona offline no PWA);
-- escrita somente autenticada.
insert into storage.buckets (id, name, public)
values ('cifras', 'cifras', true)
on conflict (id) do nothing;

drop policy if exists "cifras: upload autenticado" on storage.objects;
create policy "cifras: upload autenticado"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'cifras');

drop policy if exists "cifras: update autenticado" on storage.objects;
create policy "cifras: update autenticado"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'cifras');

drop policy if exists "cifras: delete autenticado" on storage.objects;
create policy "cifras: delete autenticado"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'cifras');

-- ---------- Confirmação dupla nas sugestões "Ambos" ----------
-- A música só vai ao repertório quando Gabs E Mari confirmarem
alter table public.sugestoes add column if not exists ok_gabs boolean not null default false;
alter table public.sugestoes add column if not exists ok_mari boolean not null default false;

-- ---------- TABELA: gorjeta (config única — pix + qrcode + liga/desliga) ----------
-- Linha única (id sempre true) com os dados de gorjeta configurados pela
-- dupla — pix_qrcode_path aponta pro bucket "gorjeta" no Storage. Quando
-- ativo=true, o site mostra o convite de gorjeta no modal de pedido e o
-- botão na página principal.
create table if not exists public.gorjeta (
  id boolean primary key default true,
  pix_chave text,
  pix_qrcode_path text,
  ativo boolean not null default false,
  constraint gorjeta_singleton check (id)
);
insert into public.gorjeta (id) values (true) on conflict (id) do nothing;

alter table public.gorjeta enable row level security;

-- Qualquer visitante lê (precisa ver se está ativo e os dados do pix) —
-- só usuários logados alteram
drop policy if exists "gorjeta: leitura publica" on public.gorjeta;
create policy "gorjeta: leitura publica"
  on public.gorjeta for select
  using (true);

drop policy if exists "gorjeta: update autenticado" on public.gorjeta;
create policy "gorjeta: update autenticado"
  on public.gorjeta for update
  to authenticated
  using (true);

-- Bucket público para o QR code (mesma lógica do bucket "cifras")
insert into storage.buckets (id, name, public)
values ('gorjeta', 'gorjeta', true)
on conflict (id) do nothing;

drop policy if exists "gorjeta: upload autenticado" on storage.objects;
create policy "gorjeta: upload autenticado"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'gorjeta');

drop policy if exists "gorjeta: update objeto autenticado" on storage.objects;
create policy "gorjeta: update objeto autenticado"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'gorjeta');

drop policy if exists "gorjeta: delete objeto autenticado" on storage.objects;
create policy "gorjeta: delete objeto autenticado"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'gorjeta');

-- ---------- TABELA: perfis_ocultar (perfis de ocultação por casa) ----------
-- Cada perfil guarda o que ficar oculto do repertório público quando
-- aplicado (ex.: "Casamento Silva" oculta o estilo "Sertanejo" e 3 músicas
-- específicas) — reaproveitável toda vez que a dupla tocar naquela casa de
-- novo, sem reconfigurar a ocultação do zero.
create table if not exists public.perfis_ocultar (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  musicas_ids uuid[] not null default '{}',
  estilos text[] not null default '{}',
  artistas text[] not null default '{}',
  created_at timestamptz not null default now()
);

alter table public.perfis_ocultar enable row level security;

drop policy if exists "perfis_ocultar: select autenticado" on public.perfis_ocultar;
create policy "perfis_ocultar: select autenticado"
  on public.perfis_ocultar for select
  to authenticated
  using (true);

drop policy if exists "perfis_ocultar: insert autenticado" on public.perfis_ocultar;
create policy "perfis_ocultar: insert autenticado"
  on public.perfis_ocultar for insert
  to authenticated
  with check (true);

drop policy if exists "perfis_ocultar: update autenticado" on public.perfis_ocultar;
create policy "perfis_ocultar: update autenticado"
  on public.perfis_ocultar for update
  to authenticated
  using (true);

drop policy if exists "perfis_ocultar: delete autenticado" on public.perfis_ocultar;
create policy "perfis_ocultar: delete autenticado"
  on public.perfis_ocultar for delete
  to authenticated
  using (true);

-- ---------- TABELA: ocultar_ativo (qual perfil está aplicado agora) ----------
-- Linha única (id sempre true): perfil_id é o perfil em uso no show de
-- hoje; expira_em (opcional) é quando o repertório completo deve voltar
-- sozinho — sem prazo definido, fica oculto até alguém desativar na mão.
create table if not exists public.ocultar_ativo (
  id boolean primary key default true,
  perfil_id uuid references public.perfis_ocultar(id) on delete set null,
  ativado_em timestamptz,
  expira_em timestamptz,
  constraint ocultar_ativo_singleton check (id)
);
insert into public.ocultar_ativo (id) values (true) on conflict (id) do nothing;

alter table public.ocultar_ativo enable row level security;

drop policy if exists "ocultar_ativo: select autenticado" on public.ocultar_ativo;
create policy "ocultar_ativo: select autenticado"
  on public.ocultar_ativo for select
  to authenticated
  using (true);

drop policy if exists "ocultar_ativo: update autenticado" on public.ocultar_ativo;
create policy "ocultar_ativo: update autenticado"
  on public.ocultar_ativo for update
  to authenticated
  using (true);

-- View pública com só o que está oculto AGORA — nunca os nomes dos perfis
-- nem os perfis inativos (isso é informação interna da dupla, não pro
-- visitante). Ela mesma "expira": se expira_em já passou, devolve listas
-- vazias sem precisar de nenhum job/cron rodando por fora. Views rodam com
-- o privilégio de quem criou (o dono das tabelas), então funciona mesmo com
-- RLS de "só autenticado" nas duas tabelas de baixo — só o SELECT nesta
-- view é liberado pro público.
create or replace view public.ocultos_ativos as
select
  case when a.expira_em is not null and a.expira_em <= now()
       then '{}'::uuid[] else coalesce(p.musicas_ids, '{}') end as musicas_ids,
  case when a.expira_em is not null and a.expira_em <= now()
       then '{}'::text[] else coalesce(p.estilos, '{}') end as estilos,
  case when a.expira_em is not null and a.expira_em <= now()
       then '{}'::text[] else coalesce(p.artistas, '{}') end as artistas
from public.ocultar_ativo a
left join public.perfis_ocultar p on p.id = a.perfil_id
where a.id = true;

grant select on public.ocultos_ativos to anon, authenticated;

-- ---------- TABELA: playlists (setlists com ordem definida) ----------
-- musicas_ids é um array ORDENADO — a posição no array é a ordem de
-- execução. Ferramenta só do admin (roteiro de show), sem leitura pública.
create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  musicas_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

-- Itens da playlist, em ordem (a posição no array é a ordem de execução) —
-- substitui musicas_ids, que fica só para compatibilidade com playlists
-- antigas (o admin migra sozinho pra "itens" na primeira alteração de cada
-- uma). Cada elemento tem um de dois formatos:
--   { "musica_id": uuid }                               referência ao repertório (tabela musicas)
--   { "extra_id": uuid, "nome", "artista", "estilo" }    música avulsa, exclusiva desta
--                                                        playlist — não entra no repertório
alter table public.playlists add column if not exists itens jsonb not null default '[]';

alter table public.playlists enable row level security;

drop policy if exists "playlists: select autenticado" on public.playlists;
create policy "playlists: select autenticado"
  on public.playlists for select
  to authenticated
  using (true);

drop policy if exists "playlists: insert autenticado" on public.playlists;
create policy "playlists: insert autenticado"
  on public.playlists for insert
  to authenticated
  with check (true);

drop policy if exists "playlists: update autenticado" on public.playlists;
create policy "playlists: update autenticado"
  on public.playlists for update
  to authenticated
  using (true);

drop policy if exists "playlists: delete autenticado" on public.playlists;
create policy "playlists: delete autenticado"
  on public.playlists for delete
  to authenticated
  using (true);

-- ---------- PLAYLIST DE EVENTO (pedidos do cliente contratante) ----------
-- Ferramenta pública, mas protegida por senha: quem contratou o duo escolhe
-- o show na agenda (botão acima da Agenda, na página pública) e, com a
-- senha combinada, monta a playlist de músicas que quer ouvir no evento.
-- Diferente de "playlists" (roteiro interno do duo, só com músicas do
-- próprio repertório): aqui o contratante pode pedir QUALQUER música
-- encontrada no iTunes, não só as que o duo já toca.
create table if not exists public.pedidos_evento (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.eventos(id) on delete cascade,
  nome text not null,
  artista text not null,
  capa text,
  itunes_track_id bigint,
  preview_url text,
  created_at timestamptz not null default now()
);

-- Ordem das músicas dentro da playlist do evento — igual ao que já existe em
-- playlists.itens, mas aqui como coluna (a tabela é linha-por-música).
-- Pedidos existentes mantêm a ordem de chegada (created_at) até serem
-- reordenados pela primeira vez na tela.
alter table public.pedidos_evento add column if not exists ordem int;

-- "Já tocadas": quando o admin marcou como Atendida (nulo = ainda na fila)
alter table public.pedidos_evento add column if not exists tocada_em timestamptz;

alter table public.pedidos_evento enable row level security;

-- Sem policy nenhuma pro anon: o visitante só lê/insere/remove passando
-- pela Edge Function (tipo evento_login/evento_lista/evento_add/
-- evento_remover), que confere a senha no servidor com a service role
-- (ignora RLS). Assim, mesmo com a anon key pública no bundle JS, ninguém
-- acessa a playlist de um evento sem saber a senha certa. Só o admin
-- logado (authenticated) vê/gerencia tudo direto, pra moderar/consultar.
drop policy if exists "pedidos_evento: select autenticado" on public.pedidos_evento;
create policy "pedidos_evento: select autenticado"
  on public.pedidos_evento for select
  to authenticated
  using (true);

drop policy if exists "pedidos_evento: delete autenticado" on public.pedidos_evento;
create policy "pedidos_evento: delete autenticado"
  on public.pedidos_evento for delete
  to authenticated
  using (true);

-- OBSOLETA: senha única que era compartilhada entre todos os eventos.
-- Substituída pela coluna eventos.senha (uma por show) — o app não lê nem
-- escreve mais nesta tabela; mantida só pra não perder o histórico sem
-- precisar de um DROP TABLE.
create table if not exists public.evento_config (
  id boolean primary key default true,
  senha text not null default 'trocaressa',
  constraint evento_config_singleton check (id)
);
insert into public.evento_config (id) values (true) on conflict (id) do nothing;

alter table public.evento_config enable row level security;

drop policy if exists "evento_config: select autenticado" on public.evento_config;
create policy "evento_config: select autenticado"
  on public.evento_config for select
  to authenticated
  using (true);

drop policy if exists "evento_config: update autenticado" on public.evento_config;
create policy "evento_config: update autenticado"
  on public.evento_config for update
  to authenticated
  using (true);

-- ---------- (Opcional) Repertório inicial ----------
-- insert into public.musicas (nome, artista, estilo) values
--   ('Trevo (Tu)', 'Anavitória', 'MPB'),
--   ('Wave', 'Tom Jobim', 'Bossa Nova');

-- ---------- STORY AUTOMÁTICO NO INSTAGRAM ----------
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
