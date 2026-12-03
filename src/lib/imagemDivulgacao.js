// Gera a arte de divulgação de um show (PNG) direto no navegador, num
// <canvas>, com a identidade do site: fundo noir, dourado, Cinzel + Jost,
// moldura dupla com ✦ nos cantos e a logo. Dois formatos:
//   "feed"  1080×1350 (4:5) — feed do Instagram e WhatsApp
//   "story" 1080×1920 (9:16) — story/status

const MESES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const DIAS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];

const COR = {
  fundo: "#0b0908",
  fundo2: "#1f1913",
  creme: "#f3ede3",
  cremeSuave: "#a79885",
  ouro1: "#ecd9b4",
  ouro2: "#d4ad74",
  ouro3: "#a37a45",
};

const FORMATOS = {
  feed: { w: 1080, h: 1350 },
  story: { w: 1080, h: 1920 },
};

function carregarImagem(src) {
  return new Promise((ok, falha) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = falha;
    img.src = src;
  });
}

// Garante que as fontes do site estão prontas antes de desenhar
async function carregarFontes() {
  if (!document.fonts?.load) return;
  await Promise.all([
    document.fonts.load('500 120px "Cinzel"'),
    document.fonts.load('700 120px "Cinzel"'),
    document.fonts.load('400 40px "Jost"'),
    document.fonts.load('300 40px "Jost"'),
  ]).catch(() => {});
}

// Texto com espaçamento entre letras (ctx.letterSpacing ainda não é
// suportado em todo navegador), centralizado em x
function textoEspacado(ctx, texto, x, y, espaco) {
  const letras = [...texto];
  const larguras = letras.map((l) => ctx.measureText(l).width);
  const total = larguras.reduce((a, b) => a + b, 0) + espaco * (letras.length - 1);
  let cx = x - total / 2;
  const alinhamento = ctx.textAlign;
  ctx.textAlign = "left";
  letras.forEach((l, i) => {
    ctx.fillText(l, cx, y);
    cx += larguras[i] + espaco;
  });
  ctx.textAlign = alinhamento;
  return total;
}

// Largura do texto já contando o espaçamento entre letras
function larguraEspacada(ctx, texto, espaco) {
  const letras = [...texto];
  return letras.reduce((t, l) => t + ctx.measureText(l).width, 0) + espaco * Math.max(0, letras.length - 1);
}

// Maior tamanho de fonte (entre max e min) em que o texto cabe na largura;
// devolve o tamanho escolhido e já deixa ctx.font configurado
function ajustarFonte(ctx, texto, fonte, max, min, largura, espaco = 0) {
  let tam = max;
  for (; tam > min; tam -= 2) {
    ctx.font = fonte(tam);
    if (larguraEspacada(ctx, texto, espaco) <= largura) return tam;
  }
  ctx.font = fonte(min);
  return min;
}

function quebrarLinhas(ctx, texto, larguraMax) {
  const palavras = texto.split(/\s+/);
  const linhas = [];
  let atual = "";
  for (const p of palavras) {
    const teste = atual ? `${atual} ${p}` : p;
    if (ctx.measureText(teste).width > larguraMax && atual) {
      linhas.push(atual);
      atual = p;
    } else {
      atual = teste;
    }
  }
  if (atual) linhas.push(atual);
  return linhas;
}

function gradienteOuro(ctx, y0, y1) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, COR.ouro1);
  g.addColorStop(0.55, COR.ouro2);
  g.addColorStop(1, COR.ouro3);
  return g;
}

function linhaDourada(ctx, cx, y, largura) {
  const g = ctx.createLinearGradient(cx - largura / 2, 0, cx + largura / 2, 0);
  g.addColorStop(0, "rgba(193,150,92,0)");
  g.addColorStop(0.5, "rgba(193,150,92,1)");
  g.addColorStop(1, "rgba(193,150,92,0)");
  ctx.fillStyle = g;
  ctx.fillRect(cx - largura / 2, y, largura, 2);
  // losango no centro
  ctx.save();
  ctx.translate(cx, y + 1);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = COR.ouro2;
  ctx.fillRect(-7, -7, 14, 14);
  ctx.restore();
}

function estrela(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const raio = i % 2 === 0 ? r : r * 0.28;
    const a = (Math.PI / 4) * i - Math.PI / 2;
    ctx.lineTo(x + Math.cos(a) * raio, y + Math.sin(a) * raio);
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * @param ev  show já no formato de exibição da Agenda (titulo, data, hora,
 *            local, observacao)
 * @param formato "feed" | "story"
 * @param saida { tipo, qualidade } — PNG por padrão; o story automático do
 *            Instagram usa JPEG (único formato que a API aceita)
 * @returns Promise<Blob>
 */
export async function gerarImagemDivulgacao(ev, formato = "feed", logoSrc, saida = {}) {
  const { w, h } = FORMATOS[formato];
  const story = formato === "story";
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  await carregarFontes();
  const logo = logoSrc ? await carregarImagem(logoSrc).catch(() => null) : null;

  const cx = w / 2;

  // Fundo: preto quente com brilho dourado discreto no alto e embaixo
  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, w, h);
  const brilho = ctx.createRadialGradient(cx, h * 0.38, 0, cx, h * 0.38, h * 0.7);
  brilho.addColorStop(0, "rgba(61,47,33,0.95)");
  brilho.addColorStop(0.55, "rgba(31,25,19,0.6)");
  brilho.addColorStop(1, "rgba(11,9,8,0)");
  ctx.fillStyle = brilho;
  ctx.fillRect(0, 0, w, h);
  const brilho2 = ctx.createRadialGradient(cx, h, 0, cx, h, w * 0.7);
  brilho2.addColorStop(0, "rgba(193,150,92,0.16)");
  brilho2.addColorStop(1, "rgba(193,150,92,0)");
  ctx.fillStyle = brilho2;
  ctx.fillRect(0, 0, w, h);

  // Moldura dupla + ✦ nos cantos
  const m1 = 44;
  const m2 = 62;
  ctx.strokeStyle = "rgba(193,150,92,0.75)";
  ctx.lineWidth = 3;
  ctx.strokeRect(m1, m1, w - m1 * 2, h - m1 * 2);
  ctx.strokeStyle = "rgba(193,150,92,0.35)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(m2, m2, w - m2 * 2, h - m2 * 2);
  ctx.fillStyle = COR.ouro2;
  for (const [x, y] of [
    [m1, m1],
    [w - m1, m1],
    [m1, h - m1],
    [w - m1, h - m1],
  ]) {
    estrela(ctx, x, y, 18);
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  // Distribuição vertical: no story sobra mais espaço entre os blocos
  const esc = story ? 1.24 : 1;
  let y = story ? 300 : 115;
  // Largura útil: dentro da moldura interna, com respiro dos dois lados
  const larguraUtil = w - 2 * m2 - 130;

  // Logo
  if (logo) {
    const lw = story ? 560 : 460;
    const lh = (logo.height / logo.width) * lw;
    ctx.drawImage(logo, cx - lw / 2, y, lw, lh);
    y += lh + 62 * esc;
  } else {
    ctx.font = '600 72px "Cinzel", serif';
    ctx.fillStyle = gradienteOuro(ctx, y, y + 72);
    textoEspacado(ctx, "DUO MARIEL", cx, y + 72, 14);
    y += 150 * esc;
  }

  // "AO VIVO"
  ctx.font = '400 34px "Jost", sans-serif';
  ctx.fillStyle = COR.ouro2;
  const largAoVivo = textoEspacado(ctx, "AO VIVO", cx, y, 16);
  ctx.fillRect(cx - largAoVivo / 2 - 110, y - 12, 80, 2);
  ctx.fillRect(cx + largAoVivo / 2 + 30, y - 12, 80, 2);
  y += 82 * esc;

  // Data: dia da semana, número grande, mês
  const [ano, mes, dia] = ev.data.split("-").map(Number);
  const d = new Date(ano, mes - 1, dia);
  ctx.font = '400 40px "Jost", sans-serif';
  ctx.fillStyle = COR.creme;
  textoEspacado(ctx, DIAS[d.getDay()].toUpperCase(), cx, y, 10);
  y += 215 * esc;

  ctx.font = '500 236px "Cinzel", serif';
  ctx.fillStyle = gradienteOuro(ctx, y - 200, y);
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = 30;
  ctx.fillText(String(d.getDate()), cx, y);
  ctx.shadowBlur = 0;
  y += 74 * esc;

  ctx.font = '500 50px "Cinzel", serif';
  ctx.fillStyle = COR.ouro1;
  textoEspacado(ctx, MESES[d.getMonth()].toUpperCase(), cx, y, 14);
  y += 62 * esc;

  linhaDourada(ctx, cx, y, 560);
  y += 98 * esc;

  // Três linhas, do maior pro menor: programa (nome do local/evento),
  // hora e cidade. Cada uma encolhe até caber dentro da moldura.
  const fonteTitulo = (t) => `600 ${t}px "Cinzel", serif`;
  let tamTitulo = ajustarFonte(ctx, ev.titulo, fonteTitulo, 78, 58, larguraUtil);
  let linhas = [ev.titulo];
  if (larguraEspacada(ctx, ev.titulo, 0) > larguraUtil) {
    // Nem no menor tamanho coube numa linha: quebra em duas
    tamTitulo = 64;
    ctx.font = fonteTitulo(tamTitulo);
    linhas = quebrarLinhas(ctx, ev.titulo, larguraUtil).slice(0, 2);
    tamTitulo = Math.min(...linhas.map((l) => ajustarFonte(ctx, l, fonteTitulo, 64, 44, larguraUtil)));
    ctx.font = fonteTitulo(tamTitulo);
  }
  const alturaLinhaTitulo = tamTitulo * 1.18;
  ctx.fillStyle = gradienteOuro(ctx, y - tamTitulo, y + alturaLinhaTitulo * (linhas.length - 1));
  linhas.forEach((l, i) => ctx.fillText(l, cx, y + i * alturaLinhaTitulo));
  y += alturaLinhaTitulo * (linhas.length - 1) + (linhas.length > 1 ? 82 : 72) * esc;

  const hora = ev.hora ? ev.hora.slice(0, 5).replace(":", "h").toUpperCase() : null;
  if (hora) {
    ajustarFonte(ctx, hora, (t) => `400 ${t}px "Jost", sans-serif`, 50, 36, larguraUtil, 8);
    ctx.fillStyle = COR.creme;
    textoEspacado(ctx, hora, cx, y, 8);
    y += 58 * esc;
  }

  if (ev.local) {
    const cidade = ev.local.toUpperCase();
    const fonteCidade = (t) => `300 ${t}px "Jost", sans-serif`;
    const tam = ajustarFonte(ctx, cidade, fonteCidade, 38, 26, larguraUtil, 6);
    ctx.fillStyle = COR.ouro1;
    if (larguraEspacada(ctx, cidade, 6) <= larguraUtil) {
      textoEspacado(ctx, cidade, cx, y, 6);
    } else {
      // Muito longo até no menor tamanho: centraliza sem espaçamento
      ctx.font = fonteCidade(tam);
      ctx.fillText(cidade, cx, y, larguraUtil);
    }
    y += 56 * esc;
  }

  if (ev.observacao) {
    ctx.font = 'italic 300 30px "Jost", sans-serif';
    ctx.fillStyle = COR.cremeSuave;
    // Só o que couber sem encostar no rodapé (@duo.mariel)
    const limite = h - (story ? 260 : 165);
    const todas = quebrarLinhas(ctx, ev.observacao, larguraUtil);
    const cabem = todas.slice(0, 2).filter((_, i) => y + i * 42 <= limite);
    // Cortou alguma coisa: termina a última linha visível com reticências
    if (cabem.length && cabem.length < todas.length) {
      let ultima = cabem[cabem.length - 1];
      while (ultima.includes(" ") && ctx.measureText(ultima + "…").width > larguraUtil) {
        ultima = ultima.slice(0, ultima.lastIndexOf(" "));
      }
      cabem[cabem.length - 1] = ultima.replace(/[s,.;:-]+$/, "") + "…";
    }
    cabem.forEach((l, i) => ctx.fillText(l, cx, y + i * 42));
  }

  // Rodapé
  ctx.font = '400 32px "Jost", sans-serif';
  ctx.fillStyle = COR.cremeSuave;
  textoEspacado(ctx, "@DUO.MARIEL", cx, h - (story ? 170 : 100), 8);

  const { tipo = "image/png", qualidade } = saida;
  return new Promise((ok) => canvas.toBlob(ok, tipo, qualidade));
}

// Compartilha a imagem (WhatsApp/Instagram pelo menu do celular) ou, onde
// não dá pra compartilhar arquivo (computador), baixa o PNG
export async function compartilharImagem(blob, nomeArquivo, texto) {
  const arquivo = new File([blob], nomeArquivo, { type: "image/png" });
  if (navigator.canShare?.({ files: [arquivo] })) {
    try {
      await navigator.share({ files: [arquivo], text: texto });
      return "compartilhado";
    } catch (e) {
      if (e?.name === "AbortError") return "cancelado";
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nomeArquivo;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "baixado";
}
