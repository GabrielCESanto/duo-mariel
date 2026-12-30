import { useCallback, useEffect, useRef, useState } from "react";
import { urlFeedback } from "../hooks/useFeedbacks";

// Quanto tempo cada par de feedbacks fica na tela antes de trocar sozinho
const INTERVALO = 9000;
const POR_PAGINA = 2;

function formatarTempo(s) {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

function Foto({ feedback, grande = false }) {
  const url = urlFeedback(feedback.foto_path);
  const iniciais = feedback.nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
  // No card: faixa com ~35% da largura, colada na borda e da altura do
  // card; a foto aparece inteira na largura (sem corte), sobrando espaço
  // em cima/embaixo quando ela for mais deitada que a faixa
  const tamanho = grande
    ? "w-full aspect-square sm:w-56 sm:h-56 rounded-2xl ring-1 ring-gold-700/40 shadow-[0_6px_18px_-6px_rgba(0,0,0,0.8)]"
    : "self-stretch w-[35%] border-r border-gold-700/30 flex items-center";
  return (
    <div className={`relative shrink-0 ${tamanho} overflow-hidden bg-noir-800`}>
      {url ? (
        <img
          src={url}
          alt=""
          loading="lazy"
          className={grande ? "w-full h-full object-cover" : "w-full h-full object-contain"}
        />
      ) : (
        <div
          className={`w-full h-full flex items-center justify-center font-display text-gold-300 ${
            grande ? "text-6xl" : "text-2xl"
          }`}
        >
          {iniciais}
        </div>
      )}
    </div>
  );
}

function PlayerAudio({ src, tocando, onTocar, onParar }) {
  const audioRef = useRef(null);
  const [tempo, setTempo] = useState(0);
  const [duracao, setDuracao] = useState(0);

  // Só um áudio toca por vez: quando outro card assume, este pausa
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    if (tocando) a.play().catch(() => onParar());
    else a.pause();
  }, [tocando, onParar]);

  const progresso = duracao ? (tempo / duracao) * 100 : 0;

  const buscar = (e) => {
    const a = audioRef.current;
    if (!a || !duracao) return;
    const r = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1) * duracao;
    setTempo(a.currentTime);
  };

  return (
    <div className="flex items-center gap-3 mt-4">
      <button
        type="button"
        onClick={tocando ? onParar : onTocar}
        aria-label={tocando ? "Pausar áudio" : "Ouvir áudio"}
        className="shrink-0 w-11 h-11 rounded-full bg-gold-500 text-noir-950 flex items-center justify-center hover:bg-gold-400 transition"
      >
        {tocando ? (
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="w-4 h-4 ml-0.5" fill="currentColor">
            <path d="M7 4.5v15l12-7.5z" />
          </svg>
        )}
      </button>
      <div className="flex-1 min-w-0">
        <div
          role="slider"
          aria-label="Posição do áudio"
          aria-valuemin={0}
          aria-valuemax={Math.round(duracao)}
          aria-valuenow={Math.round(tempo)}
          tabIndex={-1}
          onClick={buscar}
          className="relative h-4 flex items-center cursor-pointer group"
        >
          <div className="w-full h-1 rounded-full bg-noir-700 overflow-hidden">
            <div className="h-full bg-gold-400" style={{ width: `${progresso}%` }} />
          </div>
          <div
            className="absolute w-2.5 h-2.5 rounded-full bg-gold-300 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition"
            style={{ left: `${progresso}%` }}
          />
        </div>
        <div className="flex justify-between text-[11px] text-cream-muted tabular-nums">
          <span>{formatarTempo(tempo)}</span>
          <span>{formatarTempo(duracao)}</span>
        </div>
      </div>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => setDuracao(e.currentTarget.duration)}
        onDurationChange={(e) => setDuracao(e.currentTarget.duration)}
        onTimeUpdate={(e) => setTempo(e.currentTarget.currentTime)}
        onEnded={() => {
          onParar();
          setTempo(0);
        }}
      />
    </div>
  );
}

function IconeExpandir() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="14 4 20 4 20 10" />
      <polyline points="10 20 4 20 4 14" />
      <line x1="20" y1="4" x2="13.5" y2="10.5" />
      <line x1="4" y1="20" x2="10.5" y2="13.5" />
    </svg>
  );
}

function CardFeedback({ feedback, tocando, onTocar, onParar, onAbrir }) {
  const audio = feedback.tipo === "audio" ? urlFeedback(feedback.audio_path) : null;
  return (
    <article className="relative h-full min-h-44 sm:min-h-48 flex items-stretch overflow-hidden rounded-2xl border border-noir-700 bg-gradient-to-br from-noir-800/80 to-noir-900/60 transition hover:border-gold-700/60">
      <button
        type="button"
        onClick={onAbrir}
        aria-label={`Ver relato completo de ${feedback.nome}`}
        title="Ver relato completo"
        className="absolute top-3 right-3 w-8 h-8 rounded-full flex items-center justify-center text-cream-muted hover:text-gold-300 hover:bg-noir-700/60 transition"
      >
        <IconeExpandir />
      </button>
      <Foto feedback={feedback} />
      <div className="flex-1 min-w-0 self-center py-5 pl-4 pr-10 sm:pl-5">
        <p className="text-cream text-base font-medium truncate">{feedback.nome}</p>
        {feedback.contexto && (
          <p className="text-xs uppercase tracking-[0.15em] text-gold-600 truncate">
            {feedback.contexto}
          </p>
        )}
        {audio ? (
          <PlayerAudio src={audio} tocando={tocando} onTocar={onTocar} onParar={onParar} />
        ) : (
          <button
            type="button"
            onClick={onAbrir}
            className="block text-left mt-3 text-[15px] text-cream/90 italic leading-relaxed line-clamp-5 hover:text-cream transition cursor-pointer"
          >
            “{feedback.texto}”
          </button>
        )}
      </div>
    </article>
  );
}

// Relato completo, em destaque sobre a página
function RelatoAmpliado({ feedback, onFechar }) {
  const [tocando, setTocando] = useState(false);
  const parar = useCallback(() => setTocando(false), []);
  const audio = feedback.tipo === "audio" ? urlFeedback(feedback.audio_path) : null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Relato de ${feedback.nome}`}
      onClick={onFechar}
      className="fixed inset-0 z-50 bg-noir-950/85 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto animate-[feedbackEntrar_.3s_ease-out]"
    >
      <article
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-2xl my-auto rounded-3xl border border-gold-700/40 bg-gradient-to-br from-noir-800 to-noir-900 p-6 sm:p-10 shadow-2xl shadow-black/60"
      >
        <button
          type="button"
          onClick={onFechar}
          aria-label="Fechar"
          autoFocus
          className="absolute top-4 right-4 w-9 h-9 rounded-full border border-noir-600 text-cream-muted text-xl leading-none hover:text-gold-300 hover:border-gold-700 transition"
        >
          ×
        </button>
        <div className="flex flex-col sm:flex-row gap-6 sm:gap-8 sm:items-center">
          <div className="w-44 self-center sm:w-auto">
            <Foto feedback={feedback} grande />
          </div>
          <div className="flex-1 min-w-0 text-center sm:text-left">
            {audio ? (
              <PlayerAudio
                src={audio}
                tocando={tocando}
                onTocar={() => setTocando(true)}
                onParar={parar}
              />
            ) : (
              <p className="text-lg sm:text-xl text-cream italic leading-relaxed whitespace-pre-line">
                <span className="text-gold-400">“</span>
                {feedback.texto.trim()}
                <span className="text-gold-400">”</span>
              </p>
            )}
            <div className="mt-6 h-px w-16 bg-gold-700/60 mx-auto sm:mx-0" />
            <p className="mt-4 text-cream font-medium">{feedback.nome}</p>
            {feedback.contexto && (
              <p className="text-xs uppercase tracking-[0.18em] text-gold-600">{feedback.contexto}</p>
            )}
          </div>
        </div>
      </article>
    </div>
  );
}

export default function FeedbacksCarrossel({ feedbacks }) {
  const paginas = Math.ceil(feedbacks.length / POR_PAGINA);
  const [pagina, setPagina] = useState(0);
  const [tocandoId, setTocandoId] = useState(null);
  const [pausado, setPausado] = useState(false);
  const [aberto, setAberto] = useState(null);

  // Esc fecha o relato; a página não rola por trás enquanto ele está aberto
  useEffect(() => {
    if (!aberto) return;
    const aoTeclar = (e) => e.key === "Escape" && setAberto(null);
    window.addEventListener("keydown", aoTeclar);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", aoTeclar);
      document.body.style.overflow = overflow;
    };
  }, [aberto]);

  const abrir = (f) => {
    setTocandoId(null); // o áudio do card para; o relato tem o próprio player
    setAberto(f);
  };

  const parar = useCallback(() => setTocandoId(null), []);

  // Troca sozinho, mas segura enquanto tem áudio tocando ou o mouse em cima
  useEffect(() => {
    if (paginas < 2 || tocandoId || pausado || aberto) return;
    const t = setTimeout(() => setPagina((p) => (p + 1) % paginas), INTERVALO);
    return () => clearTimeout(t);
  }, [pagina, paginas, tocandoId, pausado, aberto]);

  const ir = (p) => {
    setTocandoId(null);
    setPagina(((p % paginas) + paginas) % paginas);
  };

  const atual = Math.min(pagina, Math.max(paginas - 1, 0));
  const visiveis = feedbacks.slice(atual * POR_PAGINA, atual * POR_PAGINA + POR_PAGINA);

  return (
    <div onMouseEnter={() => setPausado(true)} onMouseLeave={() => setPausado(false)}>
      <div key={atual} className="grid gap-3 sm:grid-cols-2 animate-[feedbackEntrar_.5s_ease-out]">
        {visiveis.map((f) => (
          <CardFeedback
            key={f.id}
            feedback={f}
            tocando={tocandoId === f.id}
            onTocar={() => setTocandoId(f.id)}
            onParar={parar}
            onAbrir={() => abrir(f)}
          />
        ))}
      </div>

      {aberto && <RelatoAmpliado feedback={aberto} onFechar={() => setAberto(null)} />}

      {paginas > 1 && (
        <div className="mt-4 flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={() => ir(atual - 1)}
            aria-label="Feedbacks anteriores"
            className="w-8 h-8 rounded-full border border-noir-700 text-cream-muted hover:text-gold-300 hover:border-gold-700 transition"
          >
            ‹
          </button>
          <div className="flex gap-1.5">
            {Array.from({ length: paginas }, (_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => ir(i)}
                aria-label={`Ir para o grupo ${i + 1}`}
                className={`h-1.5 rounded-full transition-all ${
                  i === atual ? "w-5 bg-gold-400" : "w-1.5 bg-noir-600 hover:bg-gold-700"
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => ir(atual + 1)}
            aria-label="Próximos feedbacks"
            className="w-8 h-8 rounded-full border border-noir-700 text-cream-muted hover:text-gold-300 hover:border-gold-700 transition"
          >
            ›
          </button>
        </div>
      )}
    </div>
  );
}
