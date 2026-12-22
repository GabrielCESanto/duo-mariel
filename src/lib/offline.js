// Modo offline das cifras — pra tocar num lugar sem internet.
//
// Três peças:
// 1. Pacote: um retrato dos dados (músicas, versões de cifra com o texto
//    .cho, playlists e pedidos dos próximos eventos) guardado no Cache
//    Storage do aparelho. Atualizado sozinho toda vez que o admin abre com
//    internet. Os ARQUIVOS (imagens/PDFs das cifras) continuam vindo do
//    cache do service worker, preenchido pelo botão "Baixar".
// 2. Sessão: o login do Supabase fica salvo no aparelho e nunca expira por
//    conta própria, mas sem internet o token de 1 h não consegue renovar e o
//    supabase-js responde "sem sessão". Se ainda há um login salvo, isso é
//    falta de rede, não logout — entra direto no modo offline.
// 3. PIN: pra quando não há login salvo (alguém clicou em Sair). Definido
//    no próprio aparelho, guardado só como hash PBKDF2 — nunca no código
//    (o repositório é público) nem no servidor.
//
// O modo offline é só leitura e só enxerga o que já está neste aparelho:
// ele não dá acesso nenhum ao banco de dados.

const CACHE_PACOTE = "offline-pacote-v1";
const URL_PACOTE = "/__offline/pacote.json";
const CHAVE_PIN = "duo-offline-pin";
const CHAVE_FALHAS = "duo-offline-pin-falhas";
const CHAVE_ATIVO = "duo-offline-ativo";
const CHAVE_ARQUIVOS = "duo-offline-arquivos-em";
const ITERACOES = 150000;

/* ------------------------------ pacote ------------------------------ */

let pacoteMemoria = null;

const urlPacote = () => new URL(URL_PACOTE, window.location.origin).href;

export async function lerPacote() {
  if (pacoteMemoria) return pacoteMemoria;
  try {
    if (!("caches" in window)) return null;
    const cache = await caches.open(CACHE_PACOTE);
    const resp = await cache.match(urlPacote());
    if (!resp) return null;
    pacoteMemoria = await resp.json();
    return pacoteMemoria;
  } catch (e) {
    console.error("Pacote offline ilegível:", e);
    return null;
  }
}

async function salvarPacote(pacote) {
  pacoteMemoria = pacote;
  if (!("caches" in window)) return;
  const cache = await caches.open(CACHE_PACOTE);
  await cache.put(
    urlPacote(),
    new Response(JSON.stringify(pacote), { headers: { "Content-Type": "application/json" } })
  );
}

// Busca tudo o que o modo offline precisa e guarda no aparelho. Só grava se
// TODAS as consultas derem certo — um pacote pela metade é pior que o antigo.
export async function atualizarPacoteOffline(supabase) {
  const hoje = new Date();
  hoje.setDate(hoje.getDate() - 1);
  const ontem = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(
    hoje.getDate()
  ).padStart(2, "0")}`;

  const [ms, vs, pls, evs] = await Promise.all([
    supabase.from("musicas").select("id, nome, artista, estilo, favorito, cifra_versao_padrao_id"),
    supabase
      .from("cifra_versoes")
      .select("id, musica_id, rotulo, cifra_path, cifra_paginas, cifra_versao, cifra_cho, ordem"),
    supabase.from("playlists").select("id, nome, itens"),
    supabase.from("eventos").select("id, titulo, data").gte("data", ontem).order("data"),
  ]);
  if (ms.error || vs.error || pls.error || evs.error) return null;

  const idsEventos = (evs.data ?? []).map((e) => e.id);
  let pedidos = [];
  if (idsEventos.length > 0) {
    const pe = await supabase
      .from("pedidos_evento")
      .select("evento_id, musica_id, nome, artista, ordem, created_at")
      .in("evento_id", idsEventos)
      .is("tocada_em", null);
    if (pe.error) return null;
    pedidos = pe.data ?? [];
  }

  const pacote = {
    salvoEm: new Date().toISOString(),
    musicas: ms.data ?? [],
    versoes: vs.data ?? [],
    playlists: pls.data ?? [],
    eventos: evs.data ?? [],
    pedidos,
  };
  await salvarPacote(pacote);
  return pacote;
}

// Sequência de músicas de uma playlist/evento ("playlist:<id>" | "evento:<id>")
export function sequenciaDoPacote(pacote, voltar) {
  const [tipo, alvoId] = (voltar ?? "").split(":");
  if (!pacote || !alvoId) return null;
  if (tipo === "playlist") {
    const p = pacote.playlists.find((x) => x.id === alvoId);
    return p ? (p.itens ?? []).filter((it) => !it.tocada).map((it) => it.musica_id).filter(Boolean) : null;
  }
  if (tipo === "evento") {
    return pedidosDoEvento(pacote, alvoId).map((p) => p.musica_id).filter(Boolean);
  }
  return null;
}

export function pedidosDoEvento(pacote, eventoId) {
  return (pacote?.pedidos ?? [])
    .filter((p) => p.evento_id === eventoId)
    .sort(
      (a, b) =>
        (a.ordem ?? Infinity) - (b.ordem ?? Infinity) ||
        String(a.created_at).localeCompare(String(b.created_at))
    );
}

export const marcarArquivosBaixados = () => localStorage.setItem(CHAVE_ARQUIVOS, new Date().toISOString());
export const arquivosBaixadosEm = () => localStorage.getItem(CHAVE_ARQUIVOS);

/* ------------------------------ sessão ------------------------------ */

// Há um login do Supabase salvo neste aparelho? (chave sb-<projeto>-auth-token)
export function sessaoGuardada() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const chave = localStorage.key(i);
      if (!/^sb-.+-auth-token$/.test(chave)) continue;
      const valor = JSON.parse(localStorage.getItem(chave) ?? "null");
      if (valor?.refresh_token) return true;
    }
  } catch {
    // localStorage indisponível/corrompido — trata como sem sessão
  }
  return false;
}

export const modoOfflineAtivo = () => sessionStorage.getItem(CHAVE_ATIVO) === "1";
export const ativarModoOffline = () => sessionStorage.setItem(CHAVE_ATIVO, "1");
export const desativarModoOffline = () => sessionStorage.removeItem(CHAVE_ATIVO);

// Decide como abrir a área restrita: { sessao, offline }
export async function verificarAcesso(supabase) {
  // Aparelho sabidamente sem rede + login salvo: nem tenta (o supabase-js
  // fica até ~30 s insistindo em renovar o token antes de desistir)
  if (!navigator.onLine && sessaoGuardada()) {
    ativarModoOffline();
    return { sessao: null, offline: true };
  }
  let resultado = { data: { session: null }, error: null };
  try {
    resultado = await Promise.race([
      supabase.auth.getSession(),
      new Promise((_, rejeitar) => setTimeout(() => rejeitar(new Error("TIMEOUT_SESSAO")), 4000)),
    ]);
  } catch (e) {
    // Rede ruim/sem resposta: se a renovação terminar depois, o
    // onAuthStateChange de quem chamou recebe a sessão e sai do offline
    resultado = { data: { session: null }, error: e };
  }
  const sessao = resultado.data?.session ?? null;
  if (sessao) {
    desativarModoOffline();
    return { sessao, offline: false };
  }
  if (modoOfflineAtivo()) return { sessao: null, offline: true };
  // Login salvo + falha de rede = sem internet, não logout. (Se o login
  // tivesse sido revogado de verdade, o supabase-js já teria apagado ele
  // do aparelho antes de responder, e sessaoGuardada() daria false.)
  if (sessaoGuardada() && (resultado.error || !navigator.onLine)) {
    ativarModoOffline();
    return { sessao: null, offline: true };
  }
  return { sessao: null, offline: false };
}

/* -------------------------------- PIN -------------------------------- */

const paraHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const deHex = (hex) => new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));

async function derivar(pin, sal, iteracoes) {
  const chave = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: iteracoes },
    chave,
    256
  );
  return paraHex(bits);
}

export const pinDefinido = () => Boolean(localStorage.getItem(CHAVE_PIN));

export const pinValido = (pin) => /^\d{4,8}$/.test(pin);

export async function definirPin(pin) {
  if (!pinValido(pin)) throw new Error("O PIN precisa ter de 4 a 8 números.");
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivar(pin, sal, ITERACOES);
  localStorage.setItem(CHAVE_PIN, JSON.stringify({ sal: paraHex(sal), hash, iteracoes: ITERACOES }));
  localStorage.removeItem(CHAVE_FALHAS);
}

export const removerPin = () => {
  localStorage.removeItem(CHAVE_PIN);
  localStorage.removeItem(CHAVE_FALHAS);
};

// Depois de 5 erros seguidos, espera crescente (30 s, 60 s, 120 s...)
export function esperaPin() {
  const f = JSON.parse(localStorage.getItem(CHAVE_FALHAS) ?? "null");
  if (!f?.ate) return 0;
  return Math.max(0, Math.ceil((f.ate - Date.now()) / 1000));
}

export async function conferirPin(pin) {
  const salvo = JSON.parse(localStorage.getItem(CHAVE_PIN) ?? "null");
  if (!salvo) return false;
  if (esperaPin() > 0) return false;
  const hash = await derivar(pin, deHex(salvo.sal), salvo.iteracoes);
  if (hash === salvo.hash) {
    localStorage.removeItem(CHAVE_FALHAS);
    return true;
  }
  const f = JSON.parse(localStorage.getItem(CHAVE_FALHAS) ?? '{"n":0}');
  const n = (f.n ?? 0) + 1;
  const ate = n >= 5 ? Date.now() + 30000 * 2 ** (n - 5) : null;
  localStorage.setItem(CHAVE_FALHAS, JSON.stringify({ n, ate }));
  return false;
}
