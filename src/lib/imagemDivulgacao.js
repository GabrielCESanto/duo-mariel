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
 * @returns Promise<Blob> PNG
 */
export async function gerarImagemDivulgacao(ev, formato = "feed", logoSrc) {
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
  let y = story ? 330 : 140;

  // Logo
  if (logo) {
    const lw = story ? 560 : 500;
    const lh = (logo.height / logo.width) * lw;
    ctx.drawImage(logo, cx - lw / 2, y, lw, lh);
    y += lh + 70 * esc;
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
  y += 90 * esc;

  // Data: dia da semana, número grande, mês
  const [ano, mes, dia] = ev.data.split("-").map(Number);
  const d = new Date(ano, mes - 1, dia);
  ctx.font = '400 40px "Jost", sans-serif';
  ctx.fillStyle = COR.creme;
  textoEspacado(ctx, DIAS[d.getDay()].toUpperCase(), cx, y, 10);
  y += 230 * esc;

  ctx.font = '500 250px "Cinzel", serif';
  ctx.fillStyle = gradienteOuro(ctx, y - 200, y);
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = 30;
  ctx.fillText(String(d.getDate()), cx, y);
  ctx.shadowBlur = 0;
  y += 80 * esc;

  ctx.font = '500 52px "Cinzel", serif';
  ctx.fillStyle = COR.ouro1;
  textoEspacado(ctx, MESES[d.getMonth()].toUpperCase(), cx, y, 14);
  y += 70 * esc;

  linhaDourada(ctx, cx, y, 560);
  y += 105 * esc;

  // Local (título do show)
  ctx.font = '600 76px "Cinzel", serif';
  const linhas = quebrarLinhas(ctx, ev.titulo, w - 220).slice(0, 2);
  ctx.fillStyle = gradienteOuro(ctx, y - 70, y + 90 * (linhas.length - 1));
  linhas.forEach((l, i) => ctx.fillText(l, cx, y + i * 92));
  y += 92 * (linhas.length - 1) + 78 * esc;

  // Hora · cidade
  const hora = ev.hora ? ev.hora.slice(0, 5).replace(":", "h") : null;
  const linhaInfo = [hora, ev.local].filter(Boolean).join(" · ");
  if (linhaInfo) {
    ctx.font = '400 42px "Jost", sans-serif';
    ctx.fillStyle = COR.creme;
    textoEspacado(ctx, linhaInfo.toUpperCase(), cx, y, 5);
    y += 64 * esc;
  }

  if (ev.observacao) {
    ctx.font = 'italic 300 34px "Jost", sans-serif';
    ctx.fillStyle = COR.cremeSuave;
    // Só o que couber sem encostar no rodapé (@duo.mariel)
    const limite = h - (story ? 260 : 165);
    quebrarLinhas(ctx, ev.observacao, w - 260)
      .slice(0, 2)
      .forEach((l, i) => y + i * 44 <= limite && ctx.fillText(l, cx, y + i * 44));
  }

  // Rodapé
  ctx.font = '400 32px "Jost", sans-serif';
  ctx.fillStyle = COR.cremeSuave;
  textoEspacado(ctx, "@DUO.MARIEL", cx, h - (story ? 170 : 100), 8);

  return new Promise((ok) => canvas.toBlob(ok, "image/png"));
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
