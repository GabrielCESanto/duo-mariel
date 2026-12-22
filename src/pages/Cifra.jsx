import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { supabase, supabaseConfigured } from "../lib/supabase";
import { desativarModoOffline, lerPacote, sequenciaDoPacote, verificarAcesso } from "../lib/offline";
import {
  parseChordPro,
  transporTexto,
  extrairCapoDoTexto,
  definirCapoNoTexto,
} from "../lib/chordpro";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const VELOCIDADE_MIN = 5; // px/s
const VELOCIDADE_MAX = 120;
const VELOCIDADE_PASSO = 5;
// Arrastar 1 dedo na tela de texto ajusta a velocidade (direita = mais
// rápido, esquerda = mais devagar — como segurar o botão "+"/"−"). Só entra
// em ação depois desse tanto de movimento lateral, e só se o gesto for
// claramente mais horizontal que vertical, pra não atrapalhar o scroll
// manual pra cima/baixo.
const ARRASTE_VELOCIDADE_LIMIAR_PX = 12;
const ZOOM_MIN = 0.6;
const ZOOM_MAX = 2.5;
// Resolução "nativa" da imagem renderizada — deliberadamente menor que
// ZOOM_MAX. Zoom acima disso ainda funciona (só fica um pouco mais suave),
// mas manter isso mais baixo reduz bastante o tempo de render+codificação
// em CPU de celular, que é o gargalo real do carregamento.
const ZOOM_RENDER_ALVO = 2.0;
const TIMEOUT_CARREGAMENTO_MS = 15_000;
const TIMEOUT_RENDER_PAGINA_MS = 20_000;

const distanciaEntreToques = (touches) => {
  const [a, b] = touches;
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
};

// Ícone de olho (traço fino, respeita a cor do site via currentColor) —
// marca a música como "em revisão" (precisa ser reensaiada)
function IconeOlho({ className = "w-5 h-5" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

// Ícone de lápis — abre/fecha o painel de tom/capotraste/edição do texto
function IconeEditar({ className = "w-5 h-5" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4L16.5 3.5z" />
    </svg>
  );
}

// "dvh" (altura real da viewport, ajustada à barra de endereço dinâmica do
// celular) não existe em navegadores/webviews mais antigos — nesses casos
// cai pro "vh" tradicional em vez de ficar sem altura nenhuma. Decidido via
// feature-detection (não dá pra confiar na ordem das classes do Tailwind
// no CSS gerado pra fazer esse fallback via cascata).
const ALTURA_TELA_CLASSE =
  typeof CSS !== "undefined" && CSS.supports?.("height", "100dvh") ? "h-dvh" : "h-screen";

// Descarta os <img> da renderização anterior e libera a memória das
// object URLs (senão elas vazam a cada troca de música)
const limparPaginas = (container) => {
  if (!container) return;
  for (const el of container.children) {
    if (el.tagName === "IMG" && el.src.startsWith("blob:")) {
      URL.revokeObjectURL(el.src);
    }
  }
  container.innerHTML = "";
};

// Uma linha de letra com acordes: cada segmento é um pedacinho de texto com,
// no máximo, um acorde grudado no começo dele — renderizado como uma coluna
// (acorde em cima, texto embaixo) pra manter o acorde alinhado com a sílaba
// certa mesmo variando o tamanho da fonte com o zoom.
function LinhaCho({ segmentos }) {
  return (
    <div className="flex flex-wrap items-end">
      {segmentos.map((seg, i) => (
        <span key={i} className="inline-flex flex-col items-start max-w-full min-w-0">
          <span className="text-gold-400 font-semibold leading-none text-[0.72em] h-[1.3em] select-none">
            {seg.chord || " "}
          </span>
          <span className="whitespace-pre-wrap break-words leading-snug">{seg.texto || " "}</span>
        </span>
      ))}
    </div>
  );
}

// Cifra em ChordPro (texto), alternativa às imagens/PDF — mesma área de
// rolagem e zoom (via fontSize no container pai), só troca o que tem dentro.
function CifraChoView({ blocos }) {
  return (
    <div className="max-w-2xl mx-auto px-1 pb-4 text-cream">
      {blocos.map((b, i) => {
        if (b.tipo === "vazio") return <div key={i} className="h-4" />;
        if (b.tipo === "meta") {
          return (
            <p key={i} className="text-cream-muted/70 text-[0.7em] italic mb-2">
              {b.texto}
            </p>
          );
        }
        if (b.tipo === "secao") {
          return (
            <h3
              key={i}
              className="mt-6 mb-2 first:mt-0 text-gold-300 font-display uppercase tracking-wide text-[0.85em]"
            >
              {b.texto}
            </h3>
          );
        }
        return <LinhaCho key={i} segmentos={b.segmentos} />;
      })}
    </div>
  );
}

// Pra onde o botão "Voltar" leva, e o que buscar pra montar Anterior/Próxima
// — depende de onde a tela da cifra foi aberta (aba Cifras, Revisão, ou uma
// playlist/evento específica), levado na URL via ?voltar=
const destinoVoltar = (voltar) => {
  if (voltar === "revisao") return "/admin?aba=revisao";
  if (voltar?.startsWith("playlist:")) {
    return `/admin?aba=playlists&abrir=${voltar}`;
  }
  if (voltar?.startsWith("evento:")) {
    return `/admin?aba=playlists&abrir=${voltar}`;
  }
  return "/admin?aba=cifras";
};

export default function Cifra() {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const voltar = searchParams.get("voltar");
  const [sessao, setSessao] = useState(undefined); // undefined = verificando
  // Sem internet: lê tudo do pacote guardado no aparelho, só leitura
  const [offline, setOffline] = useState(false);
  const [musica, setMusica] = useState(null);
  // Versões da cifra desta música (uma música pode ter mais de uma — ex.
  // "Tom original", "Ao vivo") e qual delas está selecionada
  const [versoes, setVersoes] = useState([]);
  const [versaoId, setVersaoId] = useState(null);
  // Painel de tom/capotraste/edição do texto — só existe pra cifra em .cho
  const [painelAberto, setPainelAberto] = useState(false);
  const [transposicao, setTransposicao] = useState(0); // semitons, a partir do texto salvo
  const [modoEdicao, setModoEdicao] = useState(false);
  const [textoEdicao, setTextoEdicao] = useState("");
  const [salvandoTexto, setSalvandoTexto] = useState(false);
  const [statusEdicao, setStatusEdicao] = useState("");
  // id da entrada em "sugestoes" (aba Aprender) enquanto a música está
  // marcada para revisão; null quando não está marcada
  const [revisaoId, setRevisaoId] = useState(null);
  const [erro, setErro] = useState("");
  const [tentativa, setTentativa] = useState(0); // botão "Tentar de novo" incrementa isso
  const [rodando, setRodando] = useState(false);
  const [velocidade, setVelocidade] = useState(15);
  // Cada página do PDF é renderizada em canvas UMA ÚNICA VEZ (na abertura),
  // convertida pra <img> e o canvas é descartado imediatamente. Zoom nunca
  // mais recria canvas — é só CSS (width) por cima das imagens já prontas.
  // Isso existe porque, em celulares mais fracos, recriar canvas grande a
  // cada zoom eventualmente corrompia (tela verde/branca) ou travava sem
  // nem lançar uma exceção (a promise do render simplesmente não resolvia
  // nunca), o que nenhum try/catch conseguia evitar.
  const [zoom, setZoom] = useState(1.8); // abre em 180%
  const [renderizando, setRenderizando] = useState(true);
  const [resolucaoLimitada, setResolucaoLimitada] = useState(false);
  // Mostra "(180% • 15px/s)" ao lado do título por 5s sempre que o usuário
  // mexe no zoom ou na velocidade, depois some sozinho
  const [mostrarInfoRapida, setMostrarInfoRapida] = useState(false);
  // Barra de velocidade (eixo −/+ com uma bolinha) que aparece enquanto o
  // usuário arrasta 1 dedo pra ajustar a velocidade, e some sozinha depois
  // de alguns segundos parado (mesmo sem soltar o dedo)
  const [mostrarBarraArraste, setMostrarBarraArraste] = useState(false);
  const [progresso, setProgresso] = useState({ atual: 0, total: 0 }); // pra "Renderizando página X de Y"

  const scrollRef = useRef(null);
  const paginasRef = useRef(null);
  const docRef = useRef(null);
  const rodandoRef = useRef(false);
  const renderizandoRef = useRef(true);
  const velocidadeRef = useRef(velocidade);
  const zoomAnteriorRef = useRef(zoom); // para compensar a velocidade quando o zoom muda
  const renderTasksRef = useRef([]);
  const pinchRef = useRef(null); // { distancia, zoomBase, dedos } enquanto os dedos estão na tela
  const gestoOcorreuRef = useRef(false); // evita alternar play/pause ao soltar o pinça
  // { x0, y0, velocidadeBase, ativo } enquanto 1 dedo arrasta pra ajustar a
  // velocidade — só usado na visão de texto (no PDF/imagem, 1 dedo já é o
  // gesto de "arrastar pra ver o zoom", então não disputa com ele aqui)
  const arrasteVelocidadeRef = useRef(null);
  const barraArrasteTimerRef = useRef(null); // some a barra ~2.5s depois da última mudança
  const montadoRef = useRef(true); // false assim que a tela é desmontada (ex.: botão Voltar)

  // Mostra a barra de velocidade e reinicia o contador de 2.5s pra escondê-la
  const dispararBarraArraste = () => {
    setMostrarBarraArraste(true);
    clearTimeout(barraArrasteTimerRef.current);
    barraArrasteTimerRef.current = setTimeout(() => setMostrarBarraArraste(false), 2500);
  };

  rodandoRef.current = rodando;
  renderizandoRef.current = renderizando;
  velocidadeRef.current = velocidade;

  // --- Interrompe a renderização de verdade ao sair da tela ---
  // Sem isso, apertar "Voltar" no meio do carregamento não parava o
  // trabalho: ele continuava rodando em segundo plano até terminar ou dar
  // erro, gastando CPU/GPU do aparelho à toa — e, se o usuário abrisse
  // outra cifra rápido, competindo por recursos com a nova renderização.
  useEffect(() => {
    return () => {
      montadoRef.current = false;
      clearTimeout(barraArrasteTimerRef.current);
    };
  }, []);

  // --- Sessão (área restrita) ---
  useEffect(() => {
    if (!supabaseConfigured) {
      setSessao(null);
      return;
    }
    verificarAcesso(supabase).then(({ sessao: s, offline: off }) => {
      setOffline(off);
      // No modo offline o "acesso" vale como sessão pra liberar a tela
      setSessao(s ?? (off ? { offline: true } : null));
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_evento, s) => {
      if (s) {
        desativarModoOffline();
        setOffline(false);
        // Mantém a sessão que já liberou a tela: trocar o objeto (a cada
        // renovação do token, ou ao voltar a internet) recarregaria a cifra
        // no meio da música
        setSessao((anterior) => anterior ?? s);
      }
    });

    // Pede ao sistema para NÃO descartar o cache das cifras
    // quando o dispositivo precisar liberar espaço
    navigator.storage?.persist?.().catch(() => {});
    return () => listener.subscription.unsubscribe();
  }, []);

  // --- Renderiza cada página do PDF em canvas, converte pra <img> e
  // descarta o canvas — uma única vez por música (não depende do zoom) ---
  const renderIdRef = useRef(0);
  const renderizar = async (doc) => {
    const container = paginasRef.current;
    if (!container) return;
    const meuRender = ++renderIdRef.current; // cancela renders anteriores
    setRenderizando(true);

    try {
      renderTasksRef.current.forEach((tarefa) => tarefa.cancel?.());
      renderTasksRef.current = [];
      limparPaginas(container);

      const larguraBase = Math.min(scrollRef.current?.clientWidth || window.innerWidth, 1000);
      const dpr = window.devicePixelRatio || 1;
      let algumaPaginaLimitada = false;
      setProgresso({ atual: 0, total: doc.numPages });

      for (let i = 1; i <= doc.numPages; i++) {
        if (renderIdRef.current !== meuRender || !montadoRef.current) return;
        setProgresso({ atual: i, total: doc.numPages });

        const pagina = await doc.getPage(i);
        const base = pagina.getViewport({ scale: 1 });

        // Renderiza numa resolução alta o bastante pra cobrir o zoom "alvo"
        // com nitidez — depois disso o zoom nunca mais toca o canvas de
        // novo, só redimensiona a imagem já pronta via CSS (zoom acima do
        // alvo ainda funciona, só fica um pouco mais suave)
        let escalaRender = (larguraBase * ZOOM_RENDER_ALVO * dpr) / base.width;
        const MAX_PIXELS = 12_000_000;
        const MAX_DIMENSAO = 4096;
        const pixels = base.width * escalaRender * (base.height * escalaRender);
        if (pixels > MAX_PIXELS) {
          escalaRender *= Math.sqrt(MAX_PIXELS / pixels);
          algumaPaginaLimitada = true;
        }
        const maiorLado = Math.max(base.width, base.height) * escalaRender;
        if (maiorLado > MAX_DIMENSAO) {
          escalaRender *= MAX_DIMENSAO / maiorLado;
          algumaPaginaLimitada = true;
        }

        const viewport = pagina.getViewport({ scale: escalaRender });

        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;

        const tarefa = pagina.render({ canvasContext: canvas.getContext("2d"), viewport });
        renderTasksRef.current.push(tarefa);

        // Trava de segurança: em GPUs de celular sob pressão de memória, o
        // render pode nunca resolver NEM rejeitar — sem timeout, isso
        // prende "Carregando cifra..." pra sempre, sem nenhum erro pra
        // capturar
        await Promise.race([
          tarefa.promise,
          new Promise((_, rejeitar) =>
            setTimeout(() => rejeitar(new Error("RENDER_TRAVADO")), TIMEOUT_RENDER_PAGINA_MS)
          ),
        ]);

        if (renderIdRef.current !== meuRender || !montadoRef.current) return;

        // Converte pra imagem e descarta o canvas — imagem é bem mais leve
        // e resistente na GPU de celular que canvas ao vivo. JPEG em vez de
        // PNG: para uma página cheia de texto/detalhe (o pior caso pra
        // compressão sem perdas), codificar em PNG é MUITO mais lento —
        // era o principal motivo do carregamento demorar tanto em CPU de
        // celular. Em qualidade alta o texto continua nítido.
        const blob = await Promise.race([
          new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92)),
          new Promise((_, rejeitar) =>
            setTimeout(() => rejeitar(new Error("RENDER_TRAVADO")), TIMEOUT_RENDER_PAGINA_MS)
          ),
        ]);
        canvas.width = 0;
        canvas.height = 0;

        if (renderIdRef.current !== meuRender || !montadoRef.current) return;
        if (!blob) throw new Error("Falha ao converter página em imagem");

        const img = document.createElement("img");
        img.src = URL.createObjectURL(blob);
        img.alt = `Página ${i} da cifra`;
        img.width = base.width;
        img.height = base.height;
        img.className = "w-full block mb-2 rounded-lg";

        if (renderIdRef.current !== meuRender || !montadoRef.current) {
          URL.revokeObjectURL(img.src);
          return;
        }
        container.appendChild(img);

        // Devolve o controle ao navegador entre páginas — sem isso, o toque
        // e a rolagem ficavam sem resposta até TODAS as páginas terminarem,
        // mesmo com a primeira já visível na tela
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }

      if (renderIdRef.current === meuRender && montadoRef.current) {
        setResolucaoLimitada(algumaPaginaLimitada);
        setRenderizando(false);
      }
    } catch (e) {
      if (e?.name === "RenderingCancelledException" || renderIdRef.current !== meuRender) {
        return;
      }
      console.error(e);
      setErro(
        e?.message === "RENDER_TRAVADO"
          ? "O aparelho travou ao desenhar essa cifra. Toque em tentar de novo."
          : "Não foi possível exibir essa cifra."
      );
      setRenderizando(false);
    }
  };

  // --- Exibe as imagens das páginas já prontas (geradas no upload) — nada
  // de PDF.js aqui, é só apontar os <img> pras imagens já hospedadas ---
  const mostrarImagensProntas = (m, aoFalhar) => {
    const container = paginasRef.current;
    if (!container) return;
    limparPaginas(container);
    let jaFalhou = false;

    for (let i = 1; i <= m.cifra_paginas; i++) {
      const { data: pub } = supabase.storage
        .from("cifras")
        .getPublicUrl(`${m.id}-imgs${m.cifra_versao}-p${i}.jpg`);
      const img = document.createElement("img");
      img.alt = `Página ${i} da cifra`;
      // Reserva o espaço da página (chute de proporção) ANTES da imagem
      // carregar — sem isso, a <img> não tem altura nenhuma até terminar de
      // baixar (ou falhar), e a tela toda "colapsa", parecendo uma área
      // preta vazia. object-contain garante que, se essa proporção-chute
      // não bater com a da página de verdade, a imagem só fica com uma
      // borda vazia (letterbox) em vez de ser esticada/achatada — sem isso
      // o texto saía distorcido sempre que a página não era 0.77 de
      // proporção.
      img.style.aspectRatio = "0.77";
      img.className = "w-full h-auto block mb-2 rounded-lg bg-noir-900 object-contain";
      img.onload = () => {
        // Ajusta pra proporção real da imagem assim que ela carrega, pra
        // não sobrar espaço vazio (o object-contain acima já garantia que
        // nunca distorcia, isso só deixa o encaixe exato)
        if (img.naturalWidth && img.naturalHeight) {
          img.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`;
        }
      };
      img.onerror = () => {
        // Se a imagem pré-gerada não existir/estiver quebrada, cai pro PDF
        // direto em vez de deixar a tela vazia
        if (jaFalhou) return;
        jaFalhou = true;
        console.warn(`Imagem da página ${i} de "${m.nome}" não carregou — usando o PDF direto.`);
        limparPaginas(container);
        aoFalhar?.();
      };
      img.src = pub.publicUrl;
      container.appendChild(img);
    }
    setRenderizando(false);
  };

  // --- Carrega música + PDF ---
  const versaoQuery = searchParams.get("versao");
  useEffect(() => {
    if (!sessao) return;
    let cancelado = false;
    let timeoutId;
    const containerAtual = paginasRef.current;
    setErro("");
    setTransposicao(0); // volta o "Tom" ao original da música que está abrindo
    setModoEdicao(false);

    // Baixa e renderiza o PDF direto — usado tanto pra cifras antigas (sem
    // imagens pré-geradas) quanto como reserva, se as imagens prontas de
    // uma cifra nova estiverem quebradas por algum motivo
    const carregarViaPdf = async (m) => {
      const { data: pub } = supabase.storage.from("cifras").getPublicUrl(m.cifra_path);
      try {
        // Sem timeout, uma internet ruim (comum fora de casa) deixava
        // "Carregando cifra..." parado pra sempre, sem indicar se travou
        // ou só está lento — e sem jeito de tentar de novo
        const doc = await Promise.race([
          pdfjs.getDocument(pub.publicUrl).promise,
          new Promise((_, rejeitar) => {
            timeoutId = setTimeout(
              () => rejeitar(new Error("TIMEOUT_CARREGAMENTO")),
              TIMEOUT_CARREGAMENTO_MS
            );
          }),
        ]);
        clearTimeout(timeoutId);
        if (cancelado) return;
        docRef.current = doc;
        await renderizar(doc);
      } catch (e) {
        clearTimeout(timeoutId);
        console.error(e);
        if (cancelado) return;
        if (e?.message === "TIMEOUT_CARREGAMENTO") {
          setErro("Demorou demais pra carregar. Verifique sua internet e tente de novo.");
        } else if (!navigator.onLine) {
          setErro(
            "Sem internet, e essa cifra ainda não está salva neste aparelho. Conecte-se e tente de novo."
          );
        } else {
          setErro("Não foi possível abrir o PDF. Tente de novo.");
        }
      }
    };

    (async () => {
      let m = null;
      let vs = null;
      let error = null;
      let erroVersoes = null;
      if (!offline) {
        [{ data: m, error }, { data: vs, error: erroVersoes }] = await Promise.all([
          supabase
            .from("musicas")
            .select("id, nome, artista, favorito, cifra_versao_padrao_id")
            .eq("id", id)
            .single(),
          supabase
            .from("cifra_versoes")
            .select("id, rotulo, cifra_path, cifra_paginas, cifra_versao, cifra_cho")
            .eq("musica_id", id)
            .order("ordem", { ascending: true }),
        ]);
      }
      // Sem internet (modo offline, ou a rede caiu com o login ainda
      // válido): usa o pacote guardado no aparelho
      if (offline || error || erroVersoes) {
        const pacote = await lerPacote();
        const doPacote = pacote?.musicas.find((x) => x.id === id);
        if (doPacote) {
          m = doPacote;
          vs = pacote.versoes
            .filter((v) => v.musica_id === id)
            .sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
          error = null;
          erroVersoes = null;
        }
      }

      if (cancelado) return;
      if (error || !m) {
        setErro("Música não encontrada.");
        return;
      }

      // A música em revisão manda uma entrada pra "sugestoes" (aba Revisão)
      if (!offline) supabase
        .from("sugestoes")
        .select("id")
        .eq("musica_id", m.id)
        .eq("origem", "revisao")
        .limit(1)
        .maybeSingle()
        .then(({ data: rev }) => {
          if (!cancelado) setRevisaoId(rev?.id ?? null);
        });

      setMusica(m);
      const lista = erroVersoes ? [] : vs ?? [];
      setVersoes(lista);

      if (lista.length === 0) {
        setErro(
          "Essa música ainda não tem cifra. Envie o PDF na aba Músicas, ou crie uma versão em texto aqui mesmo (botão \"+ Versão\" acima)."
        );
        return;
      }

      // A versão escolhida vem da URL (?versao=), senão a padrão da música,
      // senão a primeira da lista
      const pedida = versaoQuery;
      const escolhida =
        lista.find((v) => v.id === pedida) ??
        lista.find((v) => v.id === m.cifra_versao_padrao_id) ??
        lista[0];
      setVersaoId(escolhida.id);

      // Objeto "achatado" com a identidade da música + os campos de cifra da
      // versão escolhida — mostrarImagensProntas/carregarViaPdf só precisam
      // disso (o nome de arquivo das imagens já usa o id da MÚSICA, não da
      // versão, então continua único entre versões pelo timestamp cifra_versao)
      const alvo = {
        id: m.id,
        nome: m.nome,
        cifra_path: escolhida.cifra_path,
        cifra_paginas: escolhida.cifra_paginas,
        cifra_versao: escolhida.cifra_versao,
        cifra_cho: escolhida.cifra_cho,
      };

      if (!alvo.cifra_path && !alvo.cifra_cho) {
        setErro("Essa versão ainda não tem cifra enviada.");
        return;
      }

      if (alvo.cifra_cho) {
        // Cifra em ChordPro: não tem PDF pra renderizar (o texto é
        // parseado direto no corpo do componente, a partir da versão ativa)
        setRenderizando(false);
        return;
      }

      if (alvo.cifra_paginas > 0) {
        // Cifra já tem as páginas convertidas em imagem (geradas no upload,
        // na aba Músicas) — abre quase instantâneo, sem processar PDF
        // nenhum neste aparelho. Se alguma imagem estiver quebrada, cai
        // pro PDF direto em vez de deixar a tela vazia.
        mostrarImagensProntas(alvo, () => {
          if (!cancelado) carregarViaPdf(alvo);
        });
        return;
      }

      await carregarViaPdf(alvo);
    })();

    return () => {
      cancelado = true;
      clearTimeout(timeoutId);
      docRef.current?.destroy?.();
      // Sem isso, um render que dispare logo depois da troca de música
      // ainda vê o doc antigo (já destruído) e chama getPage nele, travando
      // "Carregando cifra..." pra sempre na música nova
      docRef.current = null;
      limparPaginas(containerAtual);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessao, id, tentativa, versaoQuery]);

  // --- Anterior/Próxima: quando a cifra foi aberta a partir de uma playlist
  // ou de um evento (?voltar=playlist:<id> / evento:<id>), busca a sequência
  // de músicas dessa playlist/evento pra saber quem vem antes/depois ---
  const [navItens, setNavItens] = useState(null); // ids em ordem, ou null quando não se aplica
  useEffect(() => {
    let cancelado = false;
    const [tipo, alvoId] = (voltar ?? "").split(":");
    const doPacote = () =>
      lerPacote().then((p) => {
        if (!cancelado) setNavItens(sequenciaDoPacote(p, voltar));
      });
    if (offline && alvoId) {
      doPacote();
    } else if (tipo === "playlist" && alvoId) {
      supabase
        .from("playlists")
        .select("itens")
        .eq("id", alvoId)
        .single()
        .then(({ data, error }) => {
          if (cancelado) return;
          if (error) return doPacote();
          setNavItens((data.itens ?? []).filter((it) => !it.tocada).map((it) => it.musica_id).filter(Boolean));
        });
    } else if (tipo === "evento" && alvoId) {
      supabase
        .from("pedidos_evento")
        .select("musica_id")
        .eq("evento_id", alvoId)
        .is("tocada_em", null)
        .order("ordem", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true })
        .then(({ data, error }) => {
          if (cancelado) return;
          if (error) return doPacote();
          setNavItens((data ?? []).map((it) => it.musica_id).filter(Boolean));
        });
    } else {
      setNavItens(null);
    }
    return () => {
      cancelado = true;
    };
  }, [voltar, offline]);

  const posicaoNav = navItens ? navItens.indexOf(id) : -1;
  const idAnterior = posicaoNav > 0 ? navItens[posicaoNav - 1] : null;
  const idProximo =
    posicaoNav !== -1 && posicaoNav < (navItens?.length ?? 0) - 1
      ? navItens[posicaoNav + 1]
      : null;

  // --- Zoom mudou → ajusta a velocidade proporcionalmente (com um pequeno
  // atraso pra não acumular erro de arredondamento a cada frame de um
  // pinça), senão a mesma velocidade em px/s passa a rolar por menos (ou
  // mais) música por segundo conforme o tamanho do conteúdo muda ---
  useEffect(() => {
    const timer = setTimeout(() => {
      const anterior = zoomAnteriorRef.current;
      if (anterior && anterior !== zoom) {
        setVelocidade((v) => {
          const nova = Math.round(v * (zoom / anterior));
          return Math.min(VELOCIDADE_MAX, Math.max(VELOCIDADE_MIN, nova));
        });
      }
      zoomAnteriorRef.current = zoom;
    }, 150);
    return () => clearTimeout(timer);
  }, [zoom]);

  // --- Mostra o "(180% • 20px/s)" por 5s ao mexer no zoom ou na velocidade ---
  useEffect(() => {
    setMostrarInfoRapida(true);
    const timer = setTimeout(() => setMostrarInfoRapida(false), 5000);
    return () => clearTimeout(timer);
  }, [zoom, velocidade]);

  // --- Loop da rolagem automática ---
  useEffect(() => {
    let rafId;
    let ultimoT = null;
    // Acumula frações de pixel: em velocidades baixas o avanço por quadro
    // é < 1px e seria perdido no arredondamento do scrollTop
    let acumulado = 0;

    const passo = (t) => {
      // Pausa a rolagem (sem acumular pixels) enquanto o PDF está sendo
      // renderizado — sem essa trava a "chegada ao fim" disparava falso
      // positivo (ou os pixels acumulados causavam um salto quando o
      // conteúdo novo aparecesse)
      if (
        ultimoT !== null &&
        rodandoRef.current &&
        !renderizandoRef.current &&
        scrollRef.current
      ) {
        const dt = (t - ultimoT) / 1000;
        const el = scrollRef.current;
        acumulado += velocidadeRef.current * dt;
        const inteiro = Math.floor(acumulado);
        if (inteiro >= 1) {
          el.scrollTop += inteiro;
          acumulado -= inteiro;
        }
        // Chegou ao fim → pausa
        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
          setRodando(false);
        }
      }
      ultimoT = t;
      rafId = requestAnimationFrame(passo);
    };
    rafId = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // --- Bloqueia o zoom de pinça nativo do navegador (o zoom da página é
  // feito por nós, com botões/pinça próprios) ---
  // O touch-action abaixo já é o que realmente bloqueia isso em navegadores
  // modernos (inclusive iOS, onde o Safari ignora user-scalable=no desde a
  // v10). Mantemos o ajuste no <meta> como reforço para navegadores mais
  // antigos que ainda dependem dele.
  useEffect(() => {
    const meta = document.querySelector('meta[name="viewport"]');
    const original = meta?.getAttribute("content");
    meta?.setAttribute(
      "content",
      "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"
    );
    return () => {
      if (meta && original) meta.setAttribute("content", original);
    };
  }, []);

  // --- Tela sempre acesa enquanto rola (tablets) ---
  useEffect(() => {
    let wakeLock = null;
    const pedirWakeLock = () => {
      if (rodando && navigator.wakeLock) {
        navigator.wakeLock
          .request("screen")
          .then((wl) => (wakeLock = wl))
          .catch(() => {});
      }
    };
    pedirWakeLock();

    // O sistema solta o wake lock sozinho quando a aba fica em segundo
    // plano (troca de app, notificação) — sem isso, a tela pode voltar a
    // apagar no meio do show mesmo com a música ainda "rolando"
    const aoVoltarVisivel = () => {
      if (document.visibilityState === "visible") pedirWakeLock();
    };
    document.addEventListener("visibilitychange", aoVoltarVisivel);

    return () => {
      document.removeEventListener("visibilitychange", aoVoltarVisivel);
      wakeLock?.release?.().catch(() => {});
    };
  }, [rodando]);

  // --- Teclado / pedal Bluetooth ---
  useEffect(() => {
    const aoTeclar = (e) => {
      const el = scrollRef.current;
      switch (e.key) {
        case " ":
        case "Enter":
          e.preventDefault();
          setRodando((r) => !r);
          break;
        case "ArrowUp":
          e.preventDefault();
          setVelocidade((v) => Math.min(VELOCIDADE_MAX, v + VELOCIDADE_PASSO));
          break;
        case "ArrowDown":
          e.preventDefault();
          setVelocidade((v) => Math.max(VELOCIDADE_MIN, v - VELOCIDADE_PASSO));
          break;
        case "PageDown":
        case "ArrowRight":
          e.preventDefault();
          el?.scrollBy({ top: el.clientHeight * 0.8, behavior: "smooth" });
          break;
        case "PageUp":
        case "ArrowLeft":
          e.preventDefault();
          el?.scrollBy({ top: -el.clientHeight * 0.8, behavior: "smooth" });
          break;
        default:
      }
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, []);

  // --- Favorito (estrela) ---
  const alternarFavorito = async () => {
    if (offline) return;
    if (!musica) return;
    const novoValor = !musica.favorito;
    setMusica((m) => ({ ...m, favorito: novoValor })); // otimista
    const { error } = await supabase.from("musicas").update({ favorito: novoValor }).eq("id", id);
    if (error) {
      console.error(error);
      setMusica((m) => ({ ...m, favorito: !novoValor })); // desfaz se der erro
    }
  };

  // --- Em revisão (ícone de olho) — manda a música pra aba Revisão, até
  // alguém marcar como revisada por lá ---
  const alternarRevisao = async () => {
    if (offline) return;
    if (!musica) return;
    if (revisaoId) {
      const idAntigo = revisaoId;
      setRevisaoId(null); // otimista
      const { error } = await supabase.from("sugestoes").delete().eq("id", idAntigo);
      if (error) {
        console.error(error);
        setRevisaoId(idAntigo); // desfaz se der erro
      }
      return;
    }
    const { data, error } = await supabase
      .from("sugestoes")
      .insert({
        musica: musica.nome,
        artista: musica.artista,
        musica_id: musica.id,
        origem: "revisao",
        para: "Ambos",
      })
      .select("id")
      .single();
    if (error) {
      console.error(error);
      return;
    }
    setRevisaoId(data.id);
  };

  // --- Versão selecionada, tom/capotraste/edição do texto (só existe pra
  // cifra em .cho) ---
  const versaoAtual = versoes.find((v) => v.id === versaoId) ?? null;
  // textoExibido é sempre calculado a partir do texto SALVO (nunca de uma
  // transposição anterior) — evita transpor em cima de transposição já
  // aplicada se o usuário clicar +/- várias vezes
  const textoBase = versaoAtual?.cifra_cho ?? null;
  const textoExibido = transposicao ? transporTexto(textoBase, transposicao) : textoBase;
  const choBlocos = textoExibido ? parseChordPro(textoExibido).blocos : null;
  const capoAtual = extrairCapoDoTexto(textoBase);

  const trocarVersao = (novoId) => {
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.set("versao", novoId);
        return p;
      },
      { replace: true }
    );
  };

  // Depois de criar uma versão nova, ela só existe de verdade no estado
  // (versaoAtual) quando o efeito de carregamento (abaixo) terminar de
  // buscá-la do banco — essa flag pede pra abrir o modo de edição assim
  // que isso acontecer, em vez de tentar abrir na hora (que seria
  // desfeito pelo próprio efeito, que reseta modoEdicao ao trocar de versão)
  const abrirEdicaoAoTrocarRef = useRef(false);
  useEffect(() => {
    if (abrirEdicaoAoTrocarRef.current && versaoAtual) {
      abrirEdicaoAoTrocarRef.current = false;
      abrirEdicao();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [versaoId]);

  // Cria uma versão nova da cifra — opcionalmente copiando o texto da
  // versão atual (já com tom/capo aplicados) como ponto de partida pra
  // ajustar, ou em branco
  const criarNovaVersao = async () => {
    if (offline) return;
    if (!musica) return;
    const rotulo = window.prompt(
      "Nome desta nova versão (ex.: Tom mais grave, Ao vivo, Simplificada):",
      `Versão ${versoes.length + 1}`
    );
    if (rotulo === null) return; // cancelou

    const copiarAtual =
      textoExibido != null &&
      window.confirm(
        'Começar a partir do texto da versão atual (já com o tom/capo daqui) pra ajustar?\n\n"OK" copia o texto atual.\n"Cancelar" começa uma versão em branco.'
      );

    // Nunca grava cifra_cho vazio — uma versão sem nenhum conteúdo cai no
    // mesmo caso de "essa versão ainda não tem cifra enviada" (pra PDFs que
    // falharam no upload), então uma versão nova em branco já entra com o
    // modelo mínimo, do mesmo jeito que abrirEdicao() faz
    const cifraChoInicial = copiarAtual
      ? textoExibido
      : `{title: ${musica.nome}}\n{artist: ${musica.artista}}\n\n`;

    const { data, error } = await supabase
      .from("cifra_versoes")
      .insert({
        musica_id: id,
        rotulo: rotulo.trim() || `Versão ${versoes.length + 1}`,
        cifra_cho: cifraChoInicial,
        ordem: versoes.length,
      })
      .select("id")
      .single();

    if (error) {
      console.error(error);
      window.alert("Não foi possível criar a versão. Tente de novo.");
      return;
    }

    abrirEdicaoAoTrocarRef.current = true;
    trocarVersao(data.id);
  };

  // Grava um novo texto em cifra_cho — usado tanto por "Salvar tom" quanto
  // por mudar o capotraste e pelo modo de edição livre
  const salvarCifraCho = async (novoTexto) => {
    if (offline) return;
    if (!versaoId) return;
    setSalvandoTexto(true);
    setStatusEdicao("⏳ Salvando...");
    const { error } = await supabase
      .from("cifra_versoes")
      .update({ cifra_cho: novoTexto })
      .eq("id", versaoId);
    if (error) {
      console.error(error);
      setStatusEdicao("❌ Erro ao salvar.");
    } else {
      setVersoes((vs) => vs.map((v) => (v.id === versaoId ? { ...v, cifra_cho: novoTexto } : v)));
      setTransposicao(0); // já virou o novo "0" — a transposição foi incorporada ao texto
      setStatusEdicao("✅ Salvo!");
      setTimeout(() => setStatusEdicao(""), 2000);
    }
    setSalvandoTexto(false);
  };

  const mudarCapo = (novaCasa) => {
    if (!textoBase || salvandoTexto) return;
    salvarCifraCho(definirCapoNoTexto(textoBase, novaCasa));
  };

  const abrirEdicao = () => {
    setTextoEdicao(
      textoExibido ?? `{title: ${musica?.nome ?? ""}}\n{artist: ${musica?.artista ?? ""}}\n\n`
    );
    setModoEdicao(true);
    setRodando(false);
  };

  const salvarEdicao = async () => {
    await salvarCifraCho(textoEdicao);
    setModoEdicao(false);
  };

  if (sessao === undefined) {
    return (
      <p className="text-cream-muted text-center py-20">Verificando acesso...</p>
    );
  }

  if (!sessao) {
    return (
      <div className="text-center py-20">
        <p className="text-cream-muted mb-4">
          As cifras são restritas aos integrantes do duo.
        </p>
        <Link to="/admin?aba=cifras" className="btn-gold px-6 py-3 rounded-xl text-sm">
          Fazer login
        </Link>
      </div>
    );
  }

  return (
    <div className={`${ALTURA_TELA_CLASSE} flex flex-col`}>
      {/* Barra superior — controles numa linha, título/artista embaixo.
          Tamanhos crescem em telas maiores (md: = tablet) pra aproveitar o
          espaço que sobra num celular fica menor, num tablet fica maior. */}
      <header className="border-b border-noir-800 bg-noir-900/90 shrink-0 px-3 py-3 md:px-6 md:py-5">
        <div className="grid grid-cols-3 items-center gap-2 md:gap-4">
          <div className="justify-self-start flex items-center flex-wrap gap-2">
            <Link
              to={destinoVoltar(voltar)}
              className="shrink-0 h-14 md:h-20 px-4 md:px-6 flex items-center rounded-xl border border-noir-700 text-cream-muted text-base md:text-xl font-medium hover:text-gold-300 hover:border-gold-600 transition"
            >
              ‹ Voltar
            </Link>
            {navItens && (idAnterior || idProximo) && (
              <>
                <Link
                  to={idAnterior ? `/cifra/${idAnterior}?voltar=${voltar}` : "#"}
                  aria-disabled={!idAnterior}
                  onClick={(e) => !idAnterior && e.preventDefault()}
                  className={`shrink-0 h-14 md:h-20 px-3 md:px-4 flex items-center rounded-xl border border-noir-700 text-sm md:text-lg font-medium transition ${
                    idAnterior
                      ? "text-cream-muted hover:text-gold-300 hover:border-gold-600"
                      : "text-noir-700 pointer-events-none"
                  }`}
                >
                  ‹ Anterior
                </Link>
                <Link
                  to={idProximo ? `/cifra/${idProximo}?voltar=${voltar}` : "#"}
                  aria-disabled={!idProximo}
                  onClick={(e) => !idProximo && e.preventDefault()}
                  className={`shrink-0 h-14 md:h-20 px-3 md:px-4 flex items-center rounded-xl border border-noir-700 text-sm md:text-lg font-medium transition ${
                    idProximo
                      ? "text-cream-muted hover:text-gold-300 hover:border-gold-600"
                      : "text-noir-700 pointer-events-none"
                  }`}
                >
                  Próxima ›
                </Link>
              </>
            )}
          </div>

          {!erro && !modoEdicao && (
            <>
              <div className="flex items-center gap-2 md:gap-3 justify-self-center">
                <button
                  onClick={() =>
                    setVelocidade((v) => Math.max(VELOCIDADE_MIN, v - VELOCIDADE_PASSO))
                  }
                  aria-label="Mais devagar"
                  className="w-10 h-10 md:w-16 md:h-16 rounded-lg border border-noir-700 text-cream text-lg md:text-2xl hover:border-gold-600 transition"
                >
                  −
                </button>

                <button
                  onClick={() => setRodando((r) => !r)}
                  aria-label={rodando ? "Pausar" : "Rolar"}
                  className="btn-gold w-24 h-10 md:w-40 md:h-16 rounded-2xl text-2xl md:text-4xl"
                >
                  {rodando ? "❚❚" : "▶"}
                </button>

                <button
                  onClick={() =>
                    setVelocidade((v) => Math.min(VELOCIDADE_MAX, v + VELOCIDADE_PASSO))
                  }
                  aria-label="Mais rápido"
                  className="w-10 h-10 md:w-16 md:h-16 rounded-lg border border-noir-700 text-cream text-lg md:text-2xl hover:border-gold-600 transition"
                >
                  +
                </button>
              </div>

              <div
                className="flex items-center gap-2 md:gap-3 justify-self-end"
                title={
                  resolucaoLimitada
                    ? "Nitidez reduzida neste zoom para não travar em aparelhos mais fracos"
                    : undefined
                }
              >
                <button
                  onClick={() => setZoom((z) => Math.max(ZOOM_MIN, +(z - 0.15).toFixed(2)))}
                  aria-label="Diminuir zoom"
                  className="w-10 h-10 md:w-16 md:h-16 rounded-lg border border-noir-700 text-cream text-lg md:text-2xl hover:border-gold-600 transition"
                >
                  A−
                </button>
                <button
                  onClick={() => setZoom((z) => Math.min(ZOOM_MAX, +(z + 0.15).toFixed(2)))}
                  aria-label="Aumentar zoom"
                  className="w-10 h-10 md:w-16 md:h-16 rounded-lg border border-noir-700 text-cream text-lg md:text-2xl hover:border-gold-600 transition"
                >
                  A+
                </button>
              </div>
            </>
          )}
        </div>

        <div className="gold-rule my-3 md:my-4" />

        <div className="relative flex items-center justify-center gap-2 px-1">
          {!offline && <button
            onClick={alternarRevisao}
            aria-label={revisaoId ? "Remover da revisão" : "Marcar para revisão"}
            title={revisaoId ? "Em revisão — está na aba Revisão" : "Marcar para revisão"}
            className={`absolute left-1 shrink-0 transition ${
              revisaoId ? "text-gold-400" : "text-noir-600 hover:text-gold-300"
            }`}
          >
            <IconeOlho className="w-5 h-5 md:w-6 md:h-6" />
          </button>}
          <button
            onClick={alternarFavorito}
            disabled={offline}
            aria-label={musica?.favorito ? "Remover dos favoritos" : "Marcar como favorita"}
            className={`shrink-0 text-xl md:text-2xl leading-none transition ${
              musica?.favorito ? "text-gold-400" : "text-noir-600 hover:text-gold-300"
            }`}
          >
            {musica?.favorito ? "★" : "☆"}
          </button>
          <div className="min-w-0 truncate">
            <span className="font-display text-gold-300 text-base md:text-xl tracking-wide">
              {musica?.nome}
            </span>
            {musica?.artista && (
              <>
                <span className="text-cream-muted mx-2">—</span>
                <span className="text-cream-muted italic text-base md:text-xl">
                  {musica.artista}
                </span>
              </>
            )}
          </div>
          {!modoEdicao && !erro?.startsWith("Música não encontrada") && (
            <>
              {versoes.length > 1 && (
                <select
                  value={versaoId ?? ""}
                  onChange={(e) => trocarVersao(e.target.value)}
                  aria-label="Versão da cifra"
                  className="shrink-0 bg-noir-900 border border-noir-700 rounded-lg text-cream-muted text-xs md:text-sm px-2 py-1 max-w-[9rem] md:max-w-none"
                >
                  {versoes.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.rotulo}
                    </option>
                  ))}
                </select>
              )}
              {!offline && <button
                onClick={criarNovaVersao}
                title="Criar uma nova versão desta cifra"
                className="shrink-0 text-cream-muted hover:text-gold-300 text-xs md:text-sm border border-noir-700 hover:border-gold-600 rounded-lg px-2 py-1 transition"
              >
                + Versão
              </button>}
            </>
          )}
          <div className="absolute right-1 flex items-center gap-2 md:gap-3">
            {mostrarInfoRapida && !modoEdicao && (
              <span className="text-cream-muted/50 text-xs md:text-sm transition-opacity">
                ({Math.round(zoom * 100)}% • {velocidade}px/s)
              </span>
            )}
            {choBlocos && !modoEdicao && (
              <button
                onClick={() => setPainelAberto((v) => !v)}
                aria-label={painelAberto ? "Ocultar tom, capotraste e edição" : "Tom, capotraste e edição"}
                title="Tom, capotraste e edição do texto"
                className={`shrink-0 transition ${
                  painelAberto ? "text-gold-400" : "text-noir-600 hover:text-gold-300"
                }`}
              >
                <IconeEditar className="w-5 h-5 md:w-6 md:h-6" />
              </button>
            )}
          </div>
        </div>

        {painelAberto && choBlocos && !modoEdicao && (
          <div className="mt-3 pt-3 border-t border-noir-800 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm">
            <div className="flex items-center gap-2">
              <span className="text-cream-muted text-[11px] uppercase tracking-wider">Tom</span>
              <button
                onClick={() => setTransposicao((t) => Math.max(-11, t - 1))}
                aria-label="Baixar o tom"
                className="w-8 h-8 rounded-lg border border-noir-700 text-cream hover:border-gold-600 transition"
              >
                −
              </button>
              <span className="w-8 text-center text-gold-300 tabular-nums">
                {transposicao > 0 ? `+${transposicao}` : transposicao}
              </span>
              <button
                onClick={() => setTransposicao((t) => Math.min(11, t + 1))}
                aria-label="Subir o tom"
                className="w-8 h-8 rounded-lg border border-noir-700 text-cream hover:border-gold-600 transition"
              >
                +
              </button>
              {transposicao !== 0 && (
                <button
                  onClick={() => salvarCifraCho(textoExibido)}
                  disabled={salvandoTexto || offline}
                  className="ml-1 px-3 py-1.5 rounded-lg border border-gold-600 text-gold-300 text-xs hover:bg-noir-800 transition disabled:opacity-50"
                >
                  Salvar tom
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-cream-muted text-[11px] uppercase tracking-wider">Capotraste</span>
              <button
                onClick={() => mudarCapo(Math.max(0, capoAtual - 1))}
                disabled={salvandoTexto || capoAtual === 0}
                aria-label="Diminuir a casa do capotraste"
                className="w-8 h-8 rounded-lg border border-noir-700 text-cream hover:border-gold-600 transition disabled:opacity-30 disabled:pointer-events-none"
              >
                −
              </button>
              <span className="w-16 text-center text-gold-300 tabular-nums">
                {capoAtual > 0 ? `${capoAtual}ª casa` : "sem"}
              </span>
              <button
                onClick={() => mudarCapo(Math.min(11, capoAtual + 1))}
                disabled={salvandoTexto || offline}
                aria-label="Aumentar a casa do capotraste"
                className="w-8 h-8 rounded-lg border border-noir-700 text-cream hover:border-gold-600 transition disabled:opacity-50"
              >
                +
              </button>
            </div>

            <button
              onClick={abrirEdicao}
              className={`${offline ? "hidden" : "inline-flex"} items-center gap-1.5 px-4 py-1.5 rounded-lg border border-noir-700 text-cream-muted text-xs hover:text-gold-300 hover:border-gold-600 transition`}
            >
              <IconeEditar className="w-3.5 h-3.5" />
              Editar texto
            </button>

            {statusEdicao && <span className="text-cream-muted text-xs">{statusEdicao}</span>}
          </div>
        )}
      </header>

      {/* Área do PDF — toque alterna play/pause; pinça com 2 dedos dá zoom */}
      <div
        ref={scrollRef}
        onClick={() => {
          if (gestoOcorreuRef.current) {
            gestoOcorreuRef.current = false;
            return;
          }
          if (!erro && !modoEdicao) setRodando((r) => !r);
        }}
        onTouchStart={(e) => {
          if (e.touches.length >= 2) {
            pinchRef.current = {
              distancia: distanciaEntreToques(e.touches),
              zoomBase: zoom,
              dedos: e.touches.length,
            };
            gestoOcorreuRef.current = true;
            arrasteVelocidadeRef.current = null;
          } else if (e.touches.length === 1 && choBlocos && !modoEdicao) {
            const t = e.touches[0];
            arrasteVelocidadeRef.current = {
              x0: t.clientX,
              y0: t.clientY,
              velocidadeBase: velocidadeRef.current,
              ativo: false,
            };
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length >= 2) {
            // Mudou a quantidade de dedos (3º dedo encostou, ou um soltou e
            // ainda sobraram 2) — recomeça a referência em vez de saltar
            if (!pinchRef.current || pinchRef.current.dedos !== e.touches.length) {
              pinchRef.current = {
                distancia: distanciaEntreToques(e.touches),
                zoomBase: zoom,
                dedos: e.touches.length,
              };
              return;
            }
            const distancia = distanciaEntreToques(e.touches);
            const fator = distancia / pinchRef.current.distancia;
            const novoZoom = Math.max(
              ZOOM_MIN,
              Math.min(ZOOM_MAX, +(pinchRef.current.zoomBase * fator).toFixed(2))
            );
            // Como o zoom agora só redimensiona imagens já prontas via CSS
            // (não recria canvas), pode aplicar direto a cada frame do
            // gesto — instantâneo, linear, sem custo de re-renderização
            setZoom(novoZoom);
            return;
          }
          if (e.touches.length === 1 && arrasteVelocidadeRef.current) {
            const arraste = arrasteVelocidadeRef.current;
            const t = e.touches[0];
            const dx = t.clientX - arraste.x0;
            const dy = t.clientY - arraste.y0;
            if (!arraste.ativo) {
              // só "assume" o gesto como ajuste de velocidade quando o
              // movimento lateral já é claramente maior que o vertical —
              // um scroll normal pra cima/baixo não deve disparar isso
              if (Math.abs(dx) < ARRASTE_VELOCIDADE_LIMIAR_PX || Math.abs(dx) < Math.abs(dy) * 1.5) {
                return;
              }
              arraste.ativo = true;
              gestoOcorreuRef.current = true; // reaproveita a trava do onClick de play/pause
              dispararBarraArraste();
            }
            // Arrastar até a metade da largura da tela cobre toda a faixa
            // MIN–MAX — pra direita aumenta (como segurar o "+"), pra
            // esquerda diminui (como segurar o "−")
            const alcance = (scrollRef.current?.clientWidth || 300) / 2;
            const delta = Math.round((dx / alcance) * (VELOCIDADE_MAX - VELOCIDADE_MIN));
            const nova = Math.max(VELOCIDADE_MIN, Math.min(VELOCIDADE_MAX, arraste.velocidadeBase + delta));
            setVelocidade(nova);
            dispararBarraArraste();
          }
        }}
        onTouchEnd={(e) => {
          if (e.touches.length < 2) pinchRef.current = null;
          if (e.touches.length === 0) arrasteVelocidadeRef.current = null;
        }}
        onTouchCancel={(e) => {
          if (e.touches.length < 2) pinchRef.current = null;
          if (e.touches.length === 0) arrasteVelocidadeRef.current = null;
        }}
        className="flex-1 overflow-auto bg-noir-950 px-2 py-3 cursor-pointer"
        style={{ touchAction: "pan-x pan-y" }}
      >
        {erro ? (
          <div className="text-center py-16 px-4">
            <p className="text-cream-muted mb-4">{erro}</p>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setTentativa((t) => t + 1);
              }}
              className="btn-gold px-5 py-2.5 rounded-xl text-sm"
            >
              🔄 Tentar de novo
            </button>
          </div>
        ) : modoEdicao ? (
          <div
            className="max-w-2xl mx-auto h-full flex flex-col gap-3 cursor-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <textarea
              className="input-noir flex-1 resize-none font-mono text-sm leading-relaxed"
              value={textoEdicao}
              onChange={(e) => setTextoEdicao(e.target.value)}
              spellCheck={false}
              autoFocus
            />
            <div className="flex items-center gap-3 justify-end shrink-0 pb-1">
              {statusEdicao && <span className="text-cream-muted text-xs mr-auto">{statusEdicao}</span>}
              <button
                onClick={() => setModoEdicao(false)}
                className="px-4 py-2 rounded-xl border border-noir-700 text-sm text-cream-muted hover:text-cream transition"
              >
                Cancelar
              </button>
              <button
                onClick={salvarEdicao}
                disabled={salvandoTexto || offline}
                className="btn-gold px-5 py-2 rounded-xl text-sm disabled:opacity-60"
              >
                Salvar
              </button>
            </div>
          </div>
        ) : (
          <>
            {renderizando && (
              <p className="text-cream-muted text-center py-8 text-sm">
                {progresso.total > 0
                  ? `Preparando página ${progresso.atual} de ${progresso.total}...`
                  : "Carregando cifra..."}
              </p>
            )}
            {choBlocos && (
              <div style={{ fontSize: `${zoom}rem` }}>
                <CifraChoView blocos={choBlocos} />
              </div>
            )}
          </>
        )}
        {/* Container das páginas (imagens/PDF) fica SEMPRE montado, só
            escondido quando não é ele que está à mostra. O efeito de
            carregamento roda ainda com o estado da cifra ANTERIOR na tela
            (troca de versão, Anterior/Próxima, "Tentar de novo") — se ela
            era .cho, estava em erro ou em edição, esta div não existia,
            paginasRef.current era null e as imagens da nova cifra nunca
            eram desenhadas (só aparecia depois de recarregar a página). */}
        <div
          ref={paginasRef}
          hidden={Boolean(erro || modoEdicao || choBlocos)}
          className="mx-auto"
          style={{ width: `${zoom * 100}%` }}
        />
        {!erro && !modoEdicao && <div className="h-[40vh]" />} {/* respiro para terminar a música */}
      </div>

      {/* Barra de velocidade — aparece enquanto o dedo arrasta lateralmente
          pra ajustar a velocidade, some sozinha ~2.5s depois de parar */}
      {mostrarBarraArraste && !modoEdicao && (
        <div
          className="fixed left-1/2 bottom-10 -translate-x-1/2 z-20 flex items-center gap-2 pointer-events-none transition-opacity duration-300"
        >
          <span className="text-cream-muted text-sm">−</span>
          <div className="relative w-40 h-1.5 rounded-full bg-noir-700">
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-gold-400 shadow"
              style={{
                left: `${((velocidade - VELOCIDADE_MIN) / (VELOCIDADE_MAX - VELOCIDADE_MIN)) * 100}%`,
              }}
            />
          </div>
          <span className="text-cream-muted text-sm">+</span>
        </div>
      )}
    </div>
  );
}
