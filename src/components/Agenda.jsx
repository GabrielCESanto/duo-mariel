import { useEffect, useMemo, useState } from "react";
import { supabase, supabaseConfigured } from "../lib/supabase";

const MESES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const MESES_ABREV = MESES.map((m) => m.slice(0, 3));
const DIAS_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const DIAS_SEMANA_INICIAL = ["D", "S", "T", "Q", "Q", "S", "S"];

// Sem duração pública cadastrada, o "salvar na agenda" assume 2h de show
const DURACAO_PADRAO_H = 2;
const FUSO = "America/Sao_Paulo";

const EVENTOS_DEMO = [
  { id: "demo-1", tipo: "bar", titulo: "Bar do Exemplo", cidade: "Curitiba", data: dataDaqui(2), hora: "20:00:00", observacao: "Couvert artístico R$ 15" },
  { id: "demo-2", tipo: "restaurante", titulo: "Cantina Demonstração", cidade: "Curitiba", data: dataDaqui(6), hora: "21:30:00" },
  { id: "demo-3", tipo: "privado", titulo: "Casamento Ana & João", cidade: "Ponta Grossa", data: dataDaqui(12), hora: "18:30:00" },
  { id: "demo-4", tipo: "bar", titulo: "Pub Demonstração", cidade: "Curitiba", data: dataDaqui(26), hora: "19:00:00" },
  { id: "demo-5", tipo: "publico", titulo: "Festival de Inverno", local: "Praça Central", cidade: "Lapa", data: dataDaqui(41), hora: null },
];

const CAMPOS_BASE = "id, titulo, subtitulo, local, data, hora, observacao";
const CAMPOS = `${CAMPOS_BASE}, tipo, cidade`;

const ROTULO_TIPO = {
  bar: "Bar",
  restaurante: "Restaurante",
  publico: "Evento aberto",
  privado: "Evento privado",
};

// Converte o registro do banco no que o público vê: evento privado vira só
// "Evento privado" + cidade (sem título, local ou observação); bar e
// restaurante usam o nome como título e a cidade como local. "local" passa
// a ser o texto da linha do pino e "mapa" o que vai pro Google Maps.
function paraExibicao(ev) {
  const tipo = ev.tipo ?? null;
  const juntar = (partes, sep) => [...new Set(partes.filter(Boolean))].join(sep) || null;
  if (tipo === "privado") {
    return { ...ev, titulo: "Evento privado", subtitulo: null, observacao: null, local: ev.cidade ?? null, mapa: null, rotuloTipo: ROTULO_TIPO.privado };
  }
  const localProprio = ev.local && ev.local !== ev.titulo ? ev.local : null;
  const ehLugar = tipo === "bar" || tipo === "restaurante";
  return {
    ...ev,
    local: juntar([localProprio, ev.cidade], " · "),
    mapa: juntar([ehLugar ? ev.titulo : null, localProprio, ev.cidade], ", "),
    rotuloTipo: ROTULO_TIPO[tipo] ?? null,
  };
}

/* ------------------------- DATAS ------------------------- */

// Data local em "YYYY-MM-DD" — toISOString() usaria UTC e, depois das 21h
// no Brasil, já devolveria o dia seguinte
function isoLocal(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dataDaqui(dias) {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return isoLocal(d);
}

// Evita deslocamento de fuso ao converter "YYYY-MM-DD" para Date
function dataLocal(iso) {
  const [ano, mes, dia] = iso.split("-").map(Number);
  return new Date(ano, mes - 1, dia);
}

const chaveMes = (iso) => iso.slice(0, 7);

function formatarHora(hora) {
  if (!hora) return null;
  return hora.slice(0, 5).replace(":", "h");
}

function diasAte(iso) {
  const hoje = dataLocal(dataDaqui(0));
  return Math.round((dataLocal(iso) - hoje) / 86400000);
}

function rotuloContagem(iso) {
  const n = diasAte(iso);
  if (n <= 0) return "É hoje!";
  if (n === 1) return "Amanhã";
  return `Em ${n} dias`;
}

/* ------------------------- AÇÕES (CALENDÁRIO / MAPA) ------------------------- */

const compacto = (d) =>
  `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}` +
  `T${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}00`;
const soData = (d) => compacto(d).slice(0, 8);

function intervaloEvento(ev) {
  const inicio = dataLocal(ev.data);
  if (!ev.hora) {
    const fim = new Date(inicio);
    fim.setDate(fim.getDate() + 1);
    return { inicio, fim, diaInteiro: true };
  }
  const [h, m] = ev.hora.split(":").map(Number);
  inicio.setHours(h, m);
  const fim = new Date(inicio);
  fim.setHours(fim.getHours() + DURACAO_PADRAO_H);
  return { inicio, fim, diaInteiro: false };
}

const descricaoEvento = (ev) =>
  [ev.subtitulo, ev.observacao, "Duo Mariel"].filter(Boolean).join(" — ");

function linkGoogleAgenda(ev) {
  const { inicio, fim, diaInteiro } = intervaloEvento(ev);
  const datas = diaInteiro ? `${soData(inicio)}/${soData(fim)}` : `${compacto(inicio)}/${compacto(fim)}`;
  const p = new URLSearchParams({
    action: "TEMPLATE",
    text: `Duo Mariel — ${ev.titulo}`,
    dates: datas,
    details: descricaoEvento(ev),
    location: ev.local ?? "",
    ctz: FUSO,
  });
  return `https://calendar.google.com/calendar/render?${p}`;
}

// .ics abre direto no Calendário do iPhone, no Outlook e na maioria dos Androids
function baixarIcs(ev) {
  const { inicio, fim, diaInteiro } = intervaloEvento(ev);
  const esc = (s) => String(s ?? "").replace(/([,;\\])/g, "\\$1").replace(/\n/g, "\\n");
  const linhas = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Duo Mariel//Agenda//PT-BR",
    "BEGIN:VEVENT",
    `UID:${ev.id}@duomariel`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    diaInteiro ? `DTSTART;VALUE=DATE:${soData(inicio)}` : `DTSTART;TZID=${FUSO}:${compacto(inicio)}`,
    diaInteiro ? `DTEND;VALUE=DATE:${soData(fim)}` : `DTEND;TZID=${FUSO}:${compacto(fim)}`,
    `SUMMARY:${esc(`Duo Mariel — ${ev.titulo}`)}`,
    `DESCRIPTION:${esc(descricaoEvento(ev))}`,
    ev.local ? `LOCATION:${esc(ev.local)}` : null,
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean);
  const blob = new Blob([linhas.join("\r\n")], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `duo-mariel-${ev.data}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const linkMapa = (local) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(local)}`;

async function compartilhar(ev) {
  const d = dataLocal(ev.data);
  const texto =
    `Duo Mariel — ${ev.titulo}\n` +
    `${DIAS_SEMANA[d.getDay()]}, ${d.getDate()} de ${MESES[d.getMonth()].toLowerCase()}` +
    (ev.hora ? ` às ${formatarHora(ev.hora)}` : "") +
    (ev.local ? `\n📍 ${ev.local}` : "");
  const url = window.location.origin + window.location.pathname + "#agenda";
  try {
    if (navigator.share) {
      await navigator.share({ title: "Duo Mariel", text: texto, url });
      return "ok";
    }
    await navigator.clipboard.writeText(`${texto}\n${url}`);
    return "copiado";
  } catch {
    return null;
  }
}

/* ------------------------- COMPONENTE ------------------------- */

export default function Agenda() {
  const [proximos, setProximos] = useState([]);
  const [realizados, setRealizados] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [verRealizados, setVerRealizados] = useState(false);

  useEffect(() => {
    if (!supabaseConfigured) {
      setProximos(EVENTOS_DEMO.map(paraExibicao));
      setCarregando(false);
      return;
    }
    const hoje = dataDaqui(0);
    // Se as colunas tipo/cidade ainda não existirem no banco (migração não
    // aplicada), refaz a consulta só com as colunas antigas
    const consultar = async (montar) => {
      const r = await montar(CAMPOS);
      return r.error ? montar(CAMPOS_BASE) : r;
    };
    Promise.all([
      consultar((c) => supabase.from("eventos").select(c).gte("data", hoje).order("data").order("hora")),
      // Shows já realizados também — mostra que o duo realmente toca por aí
      consultar((c) =>
        supabase
          .from("eventos")
          .select(c)
          .lt("data", hoje)
          .order("data", { ascending: false })
          .order("hora", { ascending: false })
          .limit(6)
      ),
    ]).then(([{ data: prox, error: e1 }, { data: real, error: e2 }]) => {
      if (!e1) setProximos((prox ?? []).map(paraExibicao));
      if (!e2) setRealizados((real ?? []).map(paraExibicao));
      setCarregando(false);
    });
  }, []);

  // Sem show nenhum (nem futuro, nem passado), a seção não aparece
  if (!carregando && proximos.length === 0 && realizados.length === 0) return null;

  return (
    <section id="agenda" className="border border-noir-700 rounded-2xl p-5 sm:p-6 mt-10 bg-noir-900/50 scroll-mt-6">
      <div className="flex items-center justify-between gap-4 mb-5 flex-wrap">
        <h2 className="section-title text-lg">Agenda de shows</h2>
        {realizados.length > 0 && (
          <div className="flex gap-1 p-1 rounded-full border border-noir-700 bg-noir-950/60">
            {[
              [false, "Próximos"],
              [true, "Já tocamos"],
            ].map(([valor, rotulo]) => (
              <button
                key={rotulo}
                onClick={() => setVerRealizados(valor)}
                className={`px-3 py-1 rounded-full text-xs tracking-wide transition ${
                  verRealizados === valor ? "btn-gold" : "text-cream-muted hover:text-cream"
                }`}
              >
                {rotulo}
              </button>
            ))}
          </div>
        )}
      </div>

      {carregando ? (
        <EsqueletoAgenda />
      ) : verRealizados ? (
        <ListaRealizados eventos={realizados} />
      ) : proximos.length === 0 ? (
        <p className="text-cream-muted text-sm py-4">
          Nenhum show aberto marcado no momento — fique de olho no nosso Instagram!
        </p>
      ) : (
        <AgendaProximos eventos={proximos} />
      )}
    </section>
  );
}

/* ------------------------- PRÓXIMOS ------------------------- */

function AgendaProximos({ eventos }) {
  // Shows agrupados por mês ("2026-11" → [...]) e por dia ("2026-11-14" → [...])
  const porMes = useMemo(() => {
    const m = new Map();
    for (const ev of eventos) {
      const k = chaveMes(ev.data);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(ev);
    }
    return m;
  }, [eventos]);
  const meses = [...porMes.keys()];

  const [selecionadoId, setSelecionadoId] = useState(eventos[0].id);
  const [mes, setMes] = useState(meses[0]);

  const selecionado = eventos.find((e) => e.id === selecionadoId) ?? eventos[0];
  const ehProximo = selecionado.id === eventos[0].id;
  const eventosDoMes = porMes.get(mes) ?? [];

  const selecionar = (ev) => {
    setSelecionadoId(ev.id);
    setMes(chaveMes(ev.data));
  };

  return (
    <div className="space-y-5">
      <Destaque
        ev={selecionado}
        ehProximo={ehProximo}
        onVoltar={!ehProximo ? () => selecionar(eventos[0]) : null}
      />

      {/* Faixa de meses — visão macro: quantos shows tem em cada mês */}
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1" role="tablist" aria-label="Meses com shows">
        {meses.map((k) => {
          const [ano, m] = k.split("-").map(Number);
          const qtd = porMes.get(k).length;
          const ativo = k === mes;
          return (
            <button
              key={k}
              role="tab"
              aria-selected={ativo}
              onClick={() => setMes(k)}
              className={`shrink-0 rounded-xl border px-3.5 py-2 text-left transition ${
                ativo
                  ? "border-gold-500 bg-gold-500/10"
                  : "border-noir-700 hover:border-noir-600"
              }`}
            >
              <span className={`block text-sm font-display tracking-wider ${ativo ? "text-gold-300" : "text-cream"}`}>
                {MESES_ABREV[m - 1]}
                {ano !== new Date().getFullYear() && <span className="text-cream-muted text-xs"> {String(ano).slice(2)}</span>}
              </span>
              <span className="block text-[11px] text-cream-muted">
                {qtd} {qtd === 1 ? "show" : "shows"}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid sm:grid-cols-[minmax(0,15rem)_1fr] gap-5 items-start">
        <CalendarioMes
          chave={mes}
          eventos={eventosDoMes}
          selecionadoId={selecionado.id}
          onSelecionar={selecionar}
        />
        <ul className="space-y-2">
          {eventosDoMes.map((ev) => (
            <LinhaEvento
              key={ev.id}
              ev={ev}
              ativo={ev.id === selecionado.id}
              onClick={() => selecionar(ev)}
            />
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ------------------------- DESTAQUE (PRÓXIMO / SELECIONADO) ------------------------- */

function Destaque({ ev, ehProximo, onVoltar }) {
  const d = dataLocal(ev.data);
  const [aviso, setAviso] = useState(null);
  const [menuAgenda, setMenuAgenda] = useState(false);

  useEffect(() => {
    setAviso(null);
    setMenuAgenda(false);
  }, [ev.id]);

  const aoCompartilhar = async () => {
    const r = await compartilhar(ev);
    if (r === "copiado") {
      setAviso("Copiado!");
      setTimeout(() => setAviso(null), 2000);
    }
  };

  const contagem = rotuloContagem(ev.data);
  const ehHoje = diasAte(ev.data) <= 0;

  return (
    <article className="relative rounded-2xl border border-gold-600/40 bg-gradient-to-br from-noir-800 via-noir-900 to-noir-950 overflow-hidden">
      <div className="pointer-events-none absolute -top-16 -right-16 w-48 h-48 rounded-full bg-gold-500/10 blur-3xl" />

      <div className="relative flex flex-col sm:flex-row">
        {/* Bloco da data */}
        <div className="flex sm:flex-col items-center justify-center gap-3 sm:gap-0 px-5 py-4 sm:py-6 sm:w-36 shrink-0 border-b sm:border-b-0 sm:border-r border-gold-600/25 bg-noir-950/40">
          <span className="text-[11px] uppercase tracking-[0.2em] text-gold-400 sm:order-1">
            {DIAS_SEMANA[d.getDay()]}
          </span>
          <span className="font-display text-5xl sm:text-6xl leading-none text-cream sm:order-2 sm:my-1">
            {d.getDate()}
          </span>
          <span className="text-sm uppercase tracking-[0.2em] text-gold-300 sm:order-3">
            {MESES_ABREV[d.getMonth()]} {d.getFullYear() !== new Date().getFullYear() ? d.getFullYear() : ""}
          </span>
        </div>

        {/* Informações */}
        <div className="flex-1 min-w-0 p-5">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`text-[10px] uppercase tracking-[0.2em] px-2 py-0.5 rounded-full ${
                ehHoje ? "btn-gold" : "border border-gold-600/50 text-gold-300"
              }`}
            >
              {contagem}
            </span>
            <span className="text-[10px] uppercase tracking-[0.2em] text-cream-muted">
              {ehProximo ? "Próximo show" : "Show selecionado"}
              {ev.rotuloTipo && <span className="text-gold-500/80"> · {ev.rotuloTipo}</span>}
            </span>
            {onVoltar && (
              <button onClick={onVoltar} className="text-[11px] text-gold-400 hover:text-gold-300 underline underline-offset-2 ml-auto">
                ver o próximo
              </button>
            )}
          </div>

          <h3 className="font-display text-xl sm:text-2xl tracking-wide leading-snug mt-2 text-gold-300 break-words">
            {ev.titulo}
          </h3>
          {ev.subtitulo && <p className="text-cream-muted italic text-sm mt-0.5 break-words">{ev.subtitulo}</p>}

          <div className="mt-3 space-y-1 text-sm">
            {ev.hora && (
              <p className="flex items-center gap-2 text-cream">
                <IconeRelogio /> {formatarHora(ev.hora)}
              </p>
            )}
            {ev.local && (
              <p className="flex items-center gap-2 text-cream break-words">
                <IconePino /> {ev.local}
              </p>
            )}
            {ev.observacao && <p className="text-cream-muted text-xs pt-1 break-words">{ev.observacao}</p>}
          </div>

          {/* Ações práticas */}
          <div className="flex flex-wrap gap-2 mt-4">
            <div className="relative">
              <button
                onClick={() => setMenuAgenda((v) => !v)}
                aria-expanded={menuAgenda}
                className="btn-gold px-3.5 py-2 rounded-lg text-xs inline-flex items-center gap-1.5"
              >
                <IconeCalendario /> Salvar na agenda
              </button>
              {menuAgenda && (
                <div className="absolute z-10 left-0 mt-1.5 w-52 rounded-xl border border-noir-700 bg-noir-900 shadow-xl overflow-hidden text-sm">
                  <a
                    href={linkGoogleAgenda(ev)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMenuAgenda(false)}
                    className="block px-4 py-2.5 hover:bg-noir-800"
                  >
                    Google Agenda
                  </a>
                  <button
                    onClick={() => {
                      baixarIcs(ev);
                      setMenuAgenda(false);
                    }}
                    className="block w-full text-left px-4 py-2.5 hover:bg-noir-800 border-t border-noir-800"
                  >
                    iPhone / Outlook (.ics)
                  </button>
                </div>
              )}
            </div>
            {ev.mapa && (
              <a
                href={linkMapa(ev.mapa)}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-lg text-xs inline-flex items-center gap-1.5 border border-noir-600 text-cream hover:border-gold-600 transition"
              >
                <IconePino /> Como chegar
              </a>
            )}
            <button
              onClick={aoCompartilhar}
              className="px-3.5 py-2 rounded-lg text-xs inline-flex items-center gap-1.5 border border-noir-600 text-cream hover:border-gold-600 transition"
            >
              <IconeCompartilhar /> {aviso ?? "Compartilhar"}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

/* ------------------------- MINI CALENDÁRIO ------------------------- */

function CalendarioMes({ chave, eventos, selecionadoId, onSelecionar }) {
  const [ano, mes] = chave.split("-").map(Number);
  const primeiroDiaSemana = new Date(ano, mes - 1, 1).getDay();
  const diasNoMes = new Date(ano, mes, 0).getDate();
  const hoje = dataDaqui(0);

  const porDia = new Map();
  for (const ev of eventos) {
    const dia = Number(ev.data.slice(8, 10));
    if (!porDia.has(dia)) porDia.set(dia, []);
    porDia.get(dia).push(ev);
  }
  const diaSelecionado = eventos.find((e) => e.id === selecionadoId)?.data;

  const celulas = [
    ...Array.from({ length: primeiroDiaSemana }, () => null),
    ...Array.from({ length: diasNoMes }, (_, i) => i + 1),
  ];

  return (
    <div className="rounded-xl border border-noir-800 bg-noir-950/40 p-3">
      <p className="text-center font-display text-sm tracking-[0.2em] uppercase text-gold-300 mb-2">
        {MESES[mes - 1]} <span className="text-cream-muted">{ano}</span>
      </p>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {DIAS_SEMANA_INICIAL.map((l, i) => (
          <span key={i} className="text-[10px] text-cream-muted/70 py-1">{l}</span>
        ))}
        {celulas.map((dia, i) => {
          if (dia === null) return <span key={`v${i}`} />;
          const iso = `${chave}-${String(dia).padStart(2, "0")}`;
          const shows = porDia.get(dia);
          const passado = iso < hoje;
          const ehHoje = iso === hoje;
          const ativo = iso === diaSelecionado;

          if (!shows) {
            return (
              <span
                key={iso}
                className={`aspect-square flex items-center justify-center text-xs rounded-full ${
                  ehHoje ? "ring-1 ring-cream-muted/60 text-cream" : passado ? "text-noir-600" : "text-cream-muted"
                }`}
              >
                {dia}
              </span>
            );
          }
          return (
            <button
              key={iso}
              onClick={() => onSelecionar(shows[0])}
              aria-label={`${dia} de ${MESES[mes - 1]}: ${shows.map((s) => s.titulo).join(", ")}`}
              className={`relative aspect-square flex items-center justify-center text-xs rounded-full font-medium transition ${
                ativo
                  ? "btn-gold"
                  : "bg-gold-500/15 text-gold-200 hover:bg-gold-500/30 ring-1 ring-gold-600/50"
              }`}
            >
              {dia}
              {shows.length > 1 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-3.5 h-3.5 px-0.5 rounded-full bg-cream text-noir-950 text-[9px] leading-[14px]">
                  {shows.length}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------- LINHA DO MÊS ------------------------- */

function LinhaEvento({ ev, ativo, onClick }) {
  const d = dataLocal(ev.data);
  return (
    <li>
      <button
        onClick={onClick}
        aria-current={ativo}
        className={`w-full text-left flex items-center gap-3 rounded-xl border px-3 py-2.5 transition ${
          ativo
            ? "border-gold-500/70 bg-gold-500/10"
            : "border-noir-800 hover:border-noir-600 bg-noir-950/30"
        }`}
      >
        <div className="shrink-0 w-11 text-center">
          <p className={`font-display text-xl leading-none ${ativo ? "text-gold-300" : "text-cream"}`}>{d.getDate()}</p>
          <p className="text-[10px] uppercase tracking-wider text-cream-muted mt-0.5">
            {DIAS_SEMANA[d.getDay()].slice(0, 3)}
          </p>
        </div>
        <div className="min-w-0 flex-1 border-l border-noir-800 pl-3">
          <p className={`truncate text-sm ${ativo ? "text-gold-200" : "text-cream"}`}>{ev.titulo}</p>
          <p className="text-cream-muted text-xs truncate">
            {[formatarHora(ev.hora), ev.local].filter(Boolean).join(" • ")}
          </p>
        </div>
        <span className="shrink-0 text-[10px] text-cream-muted/80 whitespace-nowrap">{rotuloContagem(ev.data)}</span>
      </button>
    </li>
  );
}

/* ------------------------- JÁ TOCAMOS ------------------------- */

function ListaRealizados({ eventos }) {
  if (eventos.length === 0) {
    return <p className="text-cream-muted text-sm py-4">Nenhum show realizado ainda.</p>;
  }
  return (
    <ol className="relative border-l border-noir-700 ml-2 space-y-4">
      {eventos.map((ev) => {
        const d = dataLocal(ev.data);
        return (
          <li key={ev.id} className="pl-5 relative">
            <span className="absolute -left-[5px] top-1.5 w-2.5 h-2.5 rounded-full bg-noir-700 ring-4 ring-noir-900" />
            <p className="text-[11px] uppercase tracking-wider text-gold-500/80">
              {d.getDate()} {MESES_ABREV[d.getMonth()]} {d.getFullYear()}
            </p>
            <p className="text-cream-muted">{ev.titulo}</p>
            {ev.local && <p className="text-cream-muted/70 text-xs">{ev.local}</p>}
          </li>
        );
      })}
    </ol>
  );
}

function EsqueletoAgenda() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="h-40 rounded-2xl bg-noir-800/60" />
      <div className="flex gap-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-12 w-20 rounded-xl bg-noir-800/60" />
        ))}
      </div>
    </div>
  );
}

/* ------------------------- ÍCONES ------------------------- */

const Svg = ({ children }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5 shrink-0">
    {children}
  </svg>
);
const IconeCalendario = () => (
  <Svg>
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M16 3v4M8 3v4M3 10h18" />
  </Svg>
);
const IconePino = () => (
  <Svg>
    <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
    <circle cx="12" cy="9.5" r="2.5" />
  </Svg>
);
const IconeRelogio = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Svg>
);
const IconeCompartilhar = () => (
  <Svg>
    <circle cx="18" cy="5" r="2.5" />
    <circle cx="6" cy="12" r="2.5" />
    <circle cx="18" cy="19" r="2.5" />
    <path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4" />
  </Svg>
);
