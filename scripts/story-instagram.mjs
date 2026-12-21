// Robô do story automático no Instagram (roda no GitHub Actions a cada 15
// min — ver .github/workflows/story-instagram.yml).
//
//   node scripts/story-instagram.mjs --verificar
//       Renova o token do Instagram quando estiver perto de vencer e diz
//       (GITHUB_OUTPUT pendente=true|false) se há show pra publicar agora.
//       Leve: não abre navegador.
//   node scripts/story-instagram.mjs --publicar
//       Gera a arte (mesmo código do botão "Compartilhar" do site, num
//       Chromium sem tela), sobe o JPEG no Storage e publica o story.
//   node scripts/story-instagram.mjs --teste <arquivo.jpg> [--evento <id>]
//       Só gera a imagem do próximo show (ou do id) num arquivo local —
//       não publica nem marca nada.
//
// Regra: show público (bar, restaurante, evento público) com "story
// automático" ligado e ainda sem story publicado entra na fila quando faltam
// 23h ou menos pro início — e sai se o show já começou. Sem hora cadastrada,
// considera 19h. Cada show tenta no máximo 3 vezes.
//
// Variáveis: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Dois tipos de token, reconhecidos pelo prefixo:
//  - "IG…": login do Instagram → graph.instagram.com, vale 60 dias e se renova
//  - "EAA…": login unificado (token de usuário do sistema do portfólio
//    empresarial) → graph.facebook.com, sem renovação (configurado sem validade)
const ehTokenInstagram = (token) => /^IG/.test(token ?? "");
const apiDo = (token) =>
  ehTokenInstagram(token) ? "https://graph.instagram.com/v27.0" : "https://graph.facebook.com/v27.0";
const ANTECEDENCIA_H = 23;
const HORA_PADRAO = "19:00:00";
const MAX_TENTATIVAS = 3;
const FUSO = "-03:00"; // Brasília (sem horário de verão desde 2019)
const DIA_MS = 86400000;

const SUPABASE_URL = (process.env.SUPABASE_URL ?? "").replace(/\/$/, "");
const CHAVE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

/* ------------------------- SUPABASE (REST) ------------------------- */

async function rest(caminho, { method = "GET", corpo, prefer } = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${caminho}`, {
    method,
    headers: {
      apikey: CHAVE,
      Authorization: `Bearer ${CHAVE}`,
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const texto = await r.text();
  if (!r.ok) throw new Error(`Supabase ${method} ${caminho}: ${r.status} ${texto}`);
  return texto ? JSON.parse(texto) : null;
}

async function subirImagem(nome, buffer) {
  const r = await fetch(`${SUPABASE_URL}/storage/v1/object/divulgacao/${nome}`, {
    method: "POST",
    headers: {
      apikey: CHAVE,
      Authorization: `Bearer ${CHAVE}`,
      "Content-Type": "image/jpeg",
      "x-upsert": "true",
    },
    body: buffer,
  });
  if (!r.ok) throw new Error(`Upload da imagem: ${r.status} ${await r.text()}`);
  return `${SUPABASE_URL}/storage/v1/object/public/divulgacao/${nome}`;
}

/* ------------------------- DATAS ------------------------- */

const isoBrasilia = (ms) => new Date(ms - 3 * 3600000).toISOString().slice(0, 10);
const inicioDoShow = (ev) => Date.parse(`${ev.data}T${ev.hora ?? HORA_PADRAO}${FUSO}`);

function naJanela(ev, agora = Date.now()) {
  const inicio = inicioDoShow(ev);
  return agora >= inicio - ANTECEDENCIA_H * 3600000 && agora < inicio;
}

/* ------------------------- SHOWS ------------------------- */

const CAMPOS =
  "id,tipo,titulo,local,cidade,data,hora,observacao,story_tentativas,locais(bairro,cidade)";

async function showsCandidatos() {
  const agora = Date.now();
  const filtro = [
    `select=${CAMPOS}`,
    "tipo=in.(bar,restaurante,publico)",
    "story_auto=is.true",
    "story_publicado_em=is.null",
    `story_tentativas=lt.${MAX_TENTATIVAS}`,
    `data=gte.${isoBrasilia(agora - DIA_MS)}`,
    `data=lte.${isoBrasilia(agora + 2 * DIA_MS)}`,
    "order=data,hora",
  ].join("&");
  const lista = await rest(`eventos?${filtro}`);
  return lista.filter((ev) => naJanela(ev, agora));
}

// Mesmo texto que a Agenda pública mostra (ver paraExibicao em Agenda.jsx)
function paraExibicao(ev) {
  const juntar = (partes, sep) => [...new Set(partes.filter(Boolean))].join(sep) || null;
  const localProprio = ev.local && ev.local !== ev.titulo ? ev.local : null;
  const cidade = ev.cidade ?? ev.locais?.cidade ?? null;
  return {
    titulo: ev.titulo,
    data: ev.data,
    hora: ev.hora,
    observacao: ev.observacao,
    local: juntar([localProprio, ev.locais?.bairro, cidade], " · "),
  };
}

/* ------------------------- INSTAGRAM ------------------------- */

async function ig(caminho, { method = "GET", params = {} } = {}) {
  const url = new URL(`${apiDo(params.access_token)}/${caminho}`);
  const corpo = new URLSearchParams(params);
  if (method === "GET") corpo.forEach((v, k) => url.searchParams.set(k, v));
  const r = await fetch(url, { method, body: method === "GET" ? undefined : corpo });
  const json = await r.json().catch(() => ({}));
  if (!r.ok || json.error) {
    throw new Error(`Instagram ${caminho}: ${json.error?.message ?? r.status}`);
  }
  return json;
}

async function lerConexao() {
  const [c] = await rest("instagram_conexao?select=*&id=eq.1");
  if (!c?.access_token) return null;
  return c;
}

async function salvarConexao(dados) {
  await rest("instagram_conexao?id=eq.1", {
    method: "PATCH",
    corpo: { ...dados, atualizado_em: new Date().toISOString() },
  });
}

// Token de longa duração vale 60 dias; renova quando faltam menos de 20 (a
// API só deixa renovar token com pelo menos 24h de vida)
async function renovarTokenSePreciso(c) {
  // Token do login unificado não usa essa renovação (e não tem validade)
  if (!ehTokenInstagram(c.access_token) || !c.token_expira_em) return c;
  const faltaMs = Date.parse(c.token_expira_em) - Date.now();
  const idadeMs = Date.now() - Date.parse(c.atualizado_em);
  if (faltaMs > 20 * DIA_MS || idadeMs < DIA_MS) return c;
  const r = await ig("refresh_access_token", {
    params: { grant_type: "ig_refresh_token", access_token: c.access_token },
  });
  const novo = {
    access_token: r.access_token,
    token_expira_em: new Date(Date.now() + r.expires_in * 1000).toISOString(),
  };
  await salvarConexao(novo);
  console.log(`🔑 Token do Instagram renovado (vale até ${novo.token_expira_em.slice(0, 10)}).`);
  return { ...c, ...novo };
}

// O ID da conta profissional vem do próprio token
async function garantirConta(c) {
  if (c.ig_user_id) return c;
  let dados;
  if (ehTokenInstagram(c.access_token)) {
    const eu = await ig("me", { params: { fields: "user_id,username", access_token: c.access_token } });
    dados = { ig_user_id: String(eu.user_id ?? eu.id), username: eu.username ?? null };
  } else {
    // Login unificado: a conta é a atribuída ao usuário do sistema.
    // Login do Facebook (token da Página): a conta é a ligada à Página.
    const conta = await contaDoTokenFacebook(c.access_token);
    if (!conta) throw new Error("Nenhuma conta do Instagram ligada a esse token.");
    dados = { ig_user_id: String(conta.id), username: conta.username ?? null };
  }
  await salvarConexao(dados);
  return { ...c, ...dados };
}

async function contaDoTokenFacebook(token) {
  try {
    const r = await ig("me/assigned_instagram_accounts", { params: { fields: "id,username", access_token: token } });
    if (r.data?.[0]) return r.data[0];
  } catch {
    /* não é token de usuário do sistema — tenta como token de Página */
  }
  const pagina = await ig("me", {
    params: { fields: "instagram_business_account{id,username}", access_token: token },
  });
  return pagina.instagram_business_account ?? null;
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function publicarStory(c, urlImagem) {
  const container = await ig(`${c.ig_user_id}/media`, {
    method: "POST",
    params: { image_url: urlImagem, media_type: "STORIES", access_token: c.access_token },
  });
  // A API recomenda conferir o status antes de publicar
  for (let i = 0; i < 12; i++) {
    const { status_code } = await ig(container.id, {
      params: { fields: "status_code", access_token: c.access_token },
    });
    if (status_code === "FINISHED") break;
    if (status_code === "ERROR" || status_code === "EXPIRED") {
      throw new Error(`Container do story com status ${status_code}`);
    }
    await esperar(5000);
  }
  const publicado = await ig(`${c.ig_user_id}/media_publish`, {
    method: "POST",
    params: { creation_id: container.id, access_token: c.access_token },
  });
  return publicado.id;
}

/* ------------------------- ARTE (CHROMIUM SEM TELA) ------------------------- */

async function abrirGerador() {
  const { chromium } = await import("playwright");
  // CHROME_PATH: usa um navegador já instalado (teste local)
  const navegador = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const pagina = await navegador.newPage();
  // Mesmas fontes do site (Cinzel + Jost)
  await pagina.setContent(
    `<!doctype html><html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cinzel:wght@400..700&family=Jost:ital,wght@0,300..600;1,300..500&display=swap"></head><body></body></html>`,
    { waitUntil: "networkidle" }
  );
  const codigo = fs.readFileSync(path.join(RAIZ, "src/lib/imagemDivulgacao.js"), "utf8");
  await pagina.addScriptTag({ type: "module", content: `${codigo}\nwindow.__gerar = gerarImagemDivulgacao;` });
  await pagina.waitForFunction(() => typeof window.__gerar === "function");
  const logo = `data:image/png;base64,${fs.readFileSync(path.join(RAIZ, "public/img/logo-hero.png")).toString("base64")}`;

  return {
    async gerar(ev) {
      const b64 = await pagina.evaluate(
        async ([ev, logo]) => {
          const blob = await window.__gerar(ev, "story", logo, { tipo: "image/jpeg", qualidade: 0.92 });
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let s = "";
          for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          return btoa(s);
        },
        [ev, logo]
      );
      return Buffer.from(b64, "base64");
    },
    fechar: () => navegador.close(),
  };
}

/* ------------------------- MODOS ------------------------- */

function saidaGithub(chave, valor) {
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${chave}=${valor}\n`);
}

async function verificar() {
  let conexao = await lerConexao();
  if (!conexao) {
    console.log("Instagram não conectado (cole o token no admin → Agenda). Nada a fazer.");
    saidaGithub("pendente", "false");
    return;
  }
  conexao = await renovarTokenSePreciso(conexao);
  const shows = await showsCandidatos();
  console.log(
    shows.length
      ? `📲 ${shows.length} show(s) na janela de ${ANTECEDENCIA_H}h: ${shows.map((s) => `${s.titulo} (${s.data})`).join(", ")}`
      : "Nenhum show na janela agora."
  );
  saidaGithub("pendente", shows.length ? "true" : "false");
}

async function publicar() {
  let conexao = await lerConexao();
  if (!conexao) return console.log("Instagram não conectado.");
  conexao = await garantirConta(await renovarTokenSePreciso(conexao));
  const shows = await showsCandidatos();
  if (!shows.length) return console.log("Nenhum show na janela agora.");

  const gerador = await abrirGerador();
  let falhas = 0;
  try {
    for (const ev of shows) {
      try {
        const jpeg = await gerador.gerar(paraExibicao(ev));
        const url = await subirImagem(`stories/${ev.id}-${Date.now()}.jpg`, jpeg);
        const mediaId = await publicarStory(conexao, url);
        await rest(`eventos?id=eq.${ev.id}`, {
          method: "PATCH",
          corpo: { story_publicado_em: new Date().toISOString(), story_media_id: mediaId, story_erro: null },
        });
        console.log(`✅ Story publicado: ${ev.titulo} (${ev.data}) → ${mediaId}`);
      } catch (e) {
        falhas++;
        console.error(`❌ ${ev.titulo} (${ev.data}): ${e.message}`);
        await rest(`eventos?id=eq.${ev.id}`, {
          method: "PATCH",
          corpo: { story_erro: e.message.slice(0, 500), story_tentativas: (ev.story_tentativas ?? 0) + 1 },
        });
      }
    }
  } finally {
    await gerador.fechar();
  }
  // Falha faz o GitHub avisar por e-mail
  if (falhas) process.exitCode = 1;
}

async function teste(arquivo, eventoId) {
  const campos = "id,tipo,titulo,local,cidade,data,hora,observacao,locais(bairro,cidade)";
  const filtro = eventoId
    ? `eventos?select=${campos}&id=eq.${eventoId}`
    : `eventos?select=${campos}&tipo=in.(bar,restaurante,publico)&data=gte.${isoBrasilia(Date.now())}&order=data,hora&limit=1`;
  const [ev] = await rest(filtro);
  if (!ev) return console.log("Nenhum show encontrado pra testar.");
  const gerador = await abrirGerador();
  try {
    fs.writeFileSync(arquivo, await gerador.gerar(paraExibicao(ev)));
    console.log(`Imagem de teste de "${ev.titulo}" (${ev.data}) salva em ${arquivo}`);
  } finally {
    await gerador.fechar();
  }
}

/* ------------------------- MAIN ------------------------- */

const args = process.argv.slice(2);
if (!SUPABASE_URL || !CHAVE) {
  console.error("Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}
try {
  if (args.includes("--verificar")) await verificar();
  else if (args.includes("--publicar")) await publicar();
  else if (args.includes("--teste")) {
    const i = args.indexOf("--evento");
    await teste(args[args.indexOf("--teste") + 1] ?? "story-teste.jpg", i >= 0 ? args[i + 1] : null);
  } else console.log("Use --verificar, --publicar ou --teste <arquivo.jpg>");
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
