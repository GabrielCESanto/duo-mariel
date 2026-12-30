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

function Foto({ feedback, onAmpliar }) {
  const url = urlFeedback(feedback.foto_path);
  const iniciais = feedback.nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
  const moldura =
    "relative shrink-0 w-20 h-20 sm:w-24 sm:h-24 rounded-xl overflow-hidden bg-noir-800 ring-1 ring-gold-700/40 shadow-[0_6px_18px_-6px_rgba(0,0,0,0.8)]";
  if (url)
    return (
      <button
        type="button"
        onClick={() => onAmpliar(url)}
        aria-label={`Ampliar foto de ${feedback.nome}`}
        className={`${moldura} group cursor-zoom-in focus-visible:outline-2 focus-visible:outline-gold-400`}
      >
        <img
          src={url}
          alt=""
          loading="lazy"
          className="w-full h-full object-cover transition duration-300 group-hover:scale-105"
        />
        <span className="absolute bottom-1 right-1 w-6 h-6 rounded-full bg-noir-950/70 text-gold-300 flex items-center justify-center opacity-80 group-hover:opacity-100 transition">
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="10.5" cy="10.5" r="6" />
            <line x1="15" y1="15" x2="20" y2="20" />
            <line x1="10.5" y1="8" x2="10.5" y2="13" />
            <line x1="8" y1="10.5" x2="13" y2="10.5" />
          </svg>
        </span>
      </button>
    );
  return (
    <div className={moldura}>
      <div className="w-full h-full flex items-center justify-center font-display text-gold-300 text-2xl">
        {iniciais}
      </div>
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

function CardFeedback({ feedback, tocando, onTocar, onParar, onAmpliar }) {
  const audio = feedback.tipo === "audio" ? urlFeedback(feedback.audio_path) : null;
  return (
    <article className="h-full min-h-36 flex gap-4 sm:gap-5 items-start rounded-2xl border border-noir-700 bg-gradient-to-br from-noir-800/80 to-noir-900/60 p-5 sm:p-6">
      <Foto feedback={feedback} onAmpliar={onAmpliar} />
      <div className="flex-1 min-w-0">
        <p className="text-cream text-base font-medium truncate">{feedback.nome}</p>
        {feedback.contexto && (
          <p className="text-xs uppercase tracking-[0.15em] text-gold-600 truncate">
            {feedback.contexto}
          </p>
        )}
        {audio ? (
          <PlayerAudio src={audio} tocando={tocando} onTocar={onTocar} onParar={onParar} />
        ) : (
          <p className="mt-3 text-[15px] text-cream/90 italic leading-relaxed line-clamp-5">
            “{feedback.texto}”
          </p>
        )}
      </div>
    </article>
  );
}

export default function FeedbacksCarrossel({ feedbacks }) {
  const paginas = Math.ceil(feedbacks.length / POR_PAGINA);
  const [pagina, setPagina] = useState(0);
  const [tocandoId, setTocandoId] = useState(null);
  const [pausado, setPausado] = useState(false);
  const [ampliada, setAmpliada] = useState(null);

  // Esc fecha a foto ampliada
  useEffect(() => {
    if (!ampliada) return;
    const aoTeclar = (e) => e.key === "Escape" && setAmpliada(null);
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [ampliada]);

  const parar = useCallback(() => setTocandoId(null), []);

  // Troca sozinho, mas segura enquanto tem áudio tocando ou o mouse em cima
  useEffect(() => {
    if (paginas < 2 || tocandoId || pausado || ampliada) return;
    const t = setTimeout(() => setPagina((p) => (p + 1) % paginas), INTERVALO);
    return () => clearTimeout(t);
  }, [pagina, paginas, tocandoId, pausado, ampliada]);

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
            onAmpliar={setAmpliada}
          />
        ))}
      </div>

      {ampliada && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Foto ampliada"
          onClick={() => setAmpliada(null)}
          className="fixed inset-0 z-50 bg-noir-950/90 backdrop-blur-sm flex items-center justify-center p-4 cursor-zoom-out animate-[feedbackEntrar_.25s_ease-out]"
        >
          <img
            src={ampliada}
            alt=""
            className="max-w-full max-h-[85vh] rounded-2xl ring-1 ring-gold-700/50 shadow-2xl object-contain"
          />
          <button
            type="button"
            onClick={() => setAmpliada(null)}
            aria-label="Fechar"
            className="absolute top-4 right-4 w-10 h-10 rounded-full border border-noir-600 bg-noir-900/80 text-cream text-xl hover:text-gold-300 hover:border-gold-700 transition"
          >
            ×
          </button>
        </div>
      )}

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
