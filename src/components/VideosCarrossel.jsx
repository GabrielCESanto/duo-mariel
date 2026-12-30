import { useCallback, useEffect, useRef, useState } from "react";

// Tempo em cada vídeo antes de passar sozinho pro próximo
const INTERVALO_AUTOPLAY = 6000;
// Depois que a pessoa mexe (arrasta, clica numa seta), espera um pouco mais
// antes de voltar a passar sozinho
const RETOMAR_APOS = 12000;

/*
 * Recorte do embed do Instagram (medido no embed real):
 *  - cabeçalho branco fixo de 54px no topo;
 *  - caixa do vídeo com altura = 1,25 × (largura do iframe − 2px), com o
 *    reel 9:16 centralizado dentro dela (por isso sobravam faixas pretas
 *    nas laterais).
 * Pra o vídeo preencher exatamente um card 9:16 de largura C, o iframe
 * precisa de largura ≈ 1,4222·C + 2px; damos 2% a mais de folga (1,4507)
 * pra nunca sobrar fio preto, e deslocamos pra esquerda/topo o necessário.
 * Tudo em cqw (largura do card), então funciona em qualquer tamanho.
 */
const ESTILO_IFRAME_INSTAGRAM = {
  width: "calc(145.07cqw + 2px)",
  height: "calc(181.33cqw + 400px)",
  left: "calc(-22.535cqw - 1px)",
  top: "calc(-54px - 1.78cqw)",
};

export default function VideosCarrossel({ videos }) {
  const trilhoRef = useRef(null);
  const slidesRef = useRef([]);
  const [ativo, setAtivo] = useState(0);
  // Vídeo que a pessoa abriu/tocou: segura o autoplay enquanto ela assiste
  const [assistindo, setAssistindo] = useState(null);
  // Chave por vídeo: trocar a chave remonta o iframe, o que para o vídeo
  // que ficou tocando quando a pessoa passa pra outro
  const [versoes, setVersoes] = useState({});
  const pausaAteRef = useRef(0);
  const N = videos.length;

  const irPara = useCallback(
    (i, { suave = true } = {}) => {
      const alvo = slidesRef.current[((i % N) + N) % N];
      const trilho = trilhoRef.current;
      if (!alvo || !trilho) return;
      const esquerda = alvo.offsetLeft - (trilho.clientWidth - alvo.clientWidth) / 2;
      trilho.scrollTo({ left: esquerda, behavior: suave ? "smooth" : "auto" });
    },
    [N]
  );

  const pausarUmPouco = () => {
    pausaAteRef.current = Date.now() + RETOMAR_APOS;
  };

  // Slide ativo = o mais próximo do centro do trilho (atualiza no arraste)
  useEffect(() => {
    const trilho = trilhoRef.current;
    if (!trilho) return;
    let raf = 0;
    const aoRolar = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const centro = trilho.scrollLeft + trilho.clientWidth / 2;
        let melhor = 0;
        let menor = Infinity;
        slidesRef.current.forEach((el, i) => {
          if (!el) return;
          const d = Math.abs(el.offsetLeft + el.clientWidth / 2 - centro);
          if (d < menor) {
            menor = d;
            melhor = i;
          }
        });
        setAtivo(melhor);
      });
    };
    trilho.addEventListener("scroll", aoRolar, { passive: true });
    return () => {
      trilho.removeEventListener("scroll", aoRolar);
      cancelAnimationFrame(raf);
    };
  }, []);

  // Saiu do vídeo que estava sendo assistido → para ele (remonta o iframe)
  // e libera o autoplay de novo
  useEffect(() => {
    if (assistindo === null || assistindo === ativo) return;
    const id = videos[assistindo]?.id;
    setVersoes((v) => ({ ...v, [id]: (v[id] ?? 0) + 1 }));
    setAssistindo(null);
    pausarUmPouco();
  }, [ativo, assistindo, videos]);

  // Clique dentro de um iframe (outro domínio) não gera evento aqui, mas tira
  // o foco da janela — é assim que dá pra saber que a pessoa deu play
  useEffect(() => {
    const aoPerderFoco = () => {
      setTimeout(() => {
        const el = document.activeElement;
        if (el?.tagName !== "IFRAME") return;
        const i = slidesRef.current.findIndex((s) => s?.contains(el));
        if (i < 0) return;
        setAssistindo(i);
        if (i !== ativo) irPara(i);
      }, 0);
    };
    window.addEventListener("blur", aoPerderFoco);
    return () => window.removeEventListener("blur", aoPerderFoco);
  }, [ativo, irPara]);

  // Autoplay: passa sozinho, a não ser que alguém esteja assistindo, com o
  // mouse em cima, ou tenha mexido há pouco
  const [mouseEmCima, setMouseEmCima] = useState(false);
  useEffect(() => {
    if (N < 2 || assistindo !== null || mouseEmCima) return;
    const t = setInterval(() => {
      if (Date.now() < pausaAteRef.current) return;
      if (document.hidden) return;
      irPara(ativo + 1);
    }, INTERVALO_AUTOPLAY);
    return () => clearInterval(t);
  }, [N, ativo, assistindo, mouseEmCima, irPara]);

  // Setas do teclado quando o carrossel está em foco
  const aoTeclar = (e) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      pausarUmPouco();
      irPara(ativo + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      pausarUmPouco();
      irPara(ativo - 1);
    }
  };

  if (N === 0) return null;

  return (
    <div
      className="relative"
      onMouseEnter={() => setMouseEmCima(true)}
      onMouseLeave={() => setMouseEmCima(false)}
    >
      <div
        ref={trilhoRef}
        tabIndex={0}
        onKeyDown={aoTeclar}
        onPointerDown={pausarUmPouco}
        onTouchStart={pausarUmPouco}
        aria-roledescription="carrossel"
        aria-label="Vídeos do duo"
        className="flex gap-4 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-2 outline-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={{ paddingInline: "calc(50% - min(39vw, 170px))" }}
      >
        {videos.map((v, i) => {
          const ehAtivo = i === ativo;
          return (
            <div
              key={v.id}
              ref={(el) => (slidesRef.current[i] = el)}
              role="group"
              aria-roledescription="vídeo"
              aria-label={`${i + 1} de ${N}: ${v.titulo}`}
              className={`snap-center shrink-0 w-[min(78vw,340px)] transition duration-500 ${
                ehAtivo ? "opacity-100 scale-100" : "opacity-45 scale-[0.94]"
              }`}
            >
              <div className="rounded-2xl overflow-hidden border border-gold-600/30 bg-noir-950 shadow-xl shadow-black/40">
                {v.instagram_id ? (
                  <div className="relative w-full aspect-[9/16] overflow-hidden" style={{ containerType: "inline-size" }}>
                    <iframe
                      key={versoes[v.id] ?? 0}
                      loading="lazy"
                      scrolling="no"
                      className="absolute border-0"
                      style={ESTILO_IFRAME_INSTAGRAM}
                      src={`https://www.instagram.com/reel/${v.instagram_id}/embed`}
                      title={v.titulo}
                      allowFullScreen
                    />
                    {/* Nos vizinhos, o toque leva o vídeo pro centro em vez de dar play */}
                    {!ehAtivo && (
                      <button
                        className="absolute inset-0 cursor-pointer"
                        aria-label={`Ver ${v.titulo}`}
                        onClick={() => {
                          pausarUmPouco();
                          irPara(i);
                        }}
                      />
                    )}
                  </div>
                ) : (
                  // Mesmo formato vertical dos reels (os vídeos do duo no YouTube são Shorts)
                  <div className="relative w-full aspect-[9/16] bg-black">
                    <iframe
                      key={versoes[v.id] ?? 0}
                      loading="lazy"
                      className="absolute inset-0 w-full h-full border-0"
                      src={`https://www.youtube.com/embed/${v.youtube_id}?rel=0&playsinline=1`}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      title={v.titulo}
                      allowFullScreen
                    />
                    {!ehAtivo && (
                      <button
                        className="absolute inset-0 cursor-pointer"
                        aria-label={`Ver ${v.titulo}`}
                        onClick={() => {
                          pausarUmPouco();
                          irPara(i);
                        }}
                      />
                    )}
                  </div>
                )}
                <p className="px-3 py-3 text-center text-xs tracking-wider uppercase text-cream-muted truncate">
                  {v.titulo}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {N > 1 && (
        <>
          <button
            onClick={() => {
              pausarUmPouco();
              irPara(ativo - 1);
            }}
            aria-label="Vídeo anterior"
            className="hidden sm:flex items-center justify-center absolute left-1 top-[45%] -translate-y-1/2 w-10 h-10 rounded-full border border-gold-600/60 bg-noir-900/90 text-gold-300 hover:bg-noir-800 transition"
          >
            <Seta />
          </button>
          <button
            onClick={() => {
              pausarUmPouco();
              irPara(ativo + 1);
            }}
            aria-label="Próximo vídeo"
            className="hidden sm:flex items-center justify-center absolute right-1 top-[45%] -translate-y-1/2 w-10 h-10 rounded-full border border-gold-600/60 bg-noir-900/90 text-gold-300 hover:bg-noir-800 transition"
          >
            <Seta className="rotate-180" />
          </button>

          <div className="flex justify-center items-center gap-2 mt-3">
            {videos.map((v, i) => (
              <button
                key={v.id}
                onClick={() => {
                  pausarUmPouco();
                  irPara(i);
                }}
                aria-label={`Ir para o vídeo ${i + 1}: ${v.titulo}`}
                aria-current={i === ativo}
                className="p-1.5"
              >
                <span
                  className={`block h-1.5 rounded-full transition-all ${
                    i === ativo ? "w-6 bg-gold-400" : "w-1.5 bg-noir-600"
                  }`}
                />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Seta({ className = "" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`w-4 h-4 ${className}`}
    >
      <polyline points="15 6 9 12 15 18" />
    </svg>
  );
}
