-- "Já tocadas" na playlist de evento: o botão "Atendida" do admin deixa de
-- apagar o pedido e só marca quando ele foi tocado — dá pra ver a lista do
-- que já saiu e devolver uma música pra fila. Nulo = ainda não tocada.
-- (UPDATE pelo admin autenticado já tem policy desde 20260815020000.)
alter table public.pedidos_evento add column if not exists tocada_em timestamptz;
