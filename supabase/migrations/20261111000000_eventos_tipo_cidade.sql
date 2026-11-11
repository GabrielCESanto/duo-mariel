-- Cadastro rápido da agenda: cada show tem um tipo, que define quais campos
-- o admin pede (bar/restaurante = nome + cidade; público = nome, local e
-- cidade; privado = título + cidade) e como a Agenda pública exibe o show
-- (privado aparece só como "Evento privado" + cidade).
-- Shows antigos ficam com tipo null e são tratados como "publico".
alter table public.eventos add column if not exists tipo text;
alter table public.eventos add column if not exists cidade text;
-- Observação interna (privada como cache/duracao: o anon NÃO recebe grant).
-- Usada nos eventos privados, cuja observação nunca vai pro site.
alter table public.eventos add column if not exists notas text;

alter table public.eventos drop constraint if exists eventos_tipo_check;
alter table public.eventos add constraint eventos_tipo_check
  check (tipo is null or tipo in ('bar', 'restaurante', 'publico', 'privado'));

-- Libera as colunas novas pro anon (grant é aditivo por coluna)
grant select (tipo, cidade) on table public.eventos to anon;
