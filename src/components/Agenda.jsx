import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabase, supabaseConfigured } from "../lib/supabase";
import { gerarImagemDivulgacao, compartilharImagem } from "../lib/imagemDivulgacao";

const LOGO_SRC = `${import.meta.env.BASE_URL}img/logo-hero.png`;

const MESES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const MESES_ABREV = MESES.map((m) => m.slice(0, 3));
const DIAS_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

// Sem duração pública cadastrada, o "salvar na agenda" assume 2h de show
const DURACAO_PADRAO_H = 2;
const FUSO = "America/Sao_Paulo";

const EVENTOS_DEMO = [
  { id: "demo-1", tipo: "bar", titulo: "Bar do Exemplo", cidade: "Curitiba", locais: { logradouro: "Rua XV de Novembro", numero: "1000", bairro: "Centro", cidade: "Curitiba", uf: "PR", cep: "80020-310" }, data: dataDaqui(2), hora: "20:00:00", observacao: "Couvert artístico R$ 15" },
  { id: "demo-2", tipo: "restaurante", titulo: "Cantina Demonstração", cidade: "Curitiba", data: dataDaqui(6), hora: "21:30:00" },
  { id: "demo-3", tipo: "privado", titulo: "Casamento Ana & João", cidade: "Ponta Grossa", data: dataDaqui(12), hora: "18:30:00" },
  { id: "demo-4", tipo: "bar", titulo: "Pub Demonstração", cidade: "Curitiba", data: dataDaqui(26), hora: "19:00:00" },
  { id: "demo-5", tipo: "publico", titulo: "Festival de Inverno", local: "Praça Central", cidade: "Lapa", data: dataDaqui(41), hora: null },
];

const CAMPOS_BASE = "id, titulo, subtitulo, local, data, hora, observacao";
const CAMPOS_TIPO = `${CAMPOS_BASE}, tipo, cidade`;
// Endereço do local cadastrado (tabela locais) vem junto pelo vínculo local_id
const CAMPOS = `${CAMPOS_TIPO}, local_id, locais(logradouro, numero, bairro, cidade, uf, cep)`;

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
  // Local cadastrado: endereço completo pro mapa e pro "salvar na agenda"
  const l = ev.locais;
  const endereco = l
    ? juntar([juntar([l.logradouro, l.numero], ", "), l.bairro, juntar([l.cidade, l.uf], " - "), l.cep], ", ")
    : null;
  const cidade = ev.cidade ?? l?.cidade ?? null;
  return {
    ...ev,
    cidade,
    local: juntar([localProprio, l?.bairro, cidade], " · "),
    endereco,
    mapa: endereco ? `${ev.titulo}, ${endereco}` : juntar([ehLugar ? ev.titulo : null, localProprio, cidade], ", "),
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
    location: ev.endereco ? `${ev.titulo}, ${ev.endereco}` : ev.local ?? "",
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
    ev.endereco || ev.local ? `LOCATION:${esc(ev.endereco ? `${ev.titulo}, ${ev.endereco}` : ev.local)}` : null,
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

function textoDivulgacao(ev) {
  const d = dataLocal(ev.data);
  return (
    `Duo Mariel — ${ev.titulo}\n` +
    `${DIAS_SEMANA[d.getDay()]}, ${d.getDate()} de ${MESES[d.getMonth()].toLowerCase()}` +
    (ev.hora ? ` às ${formatarHora(ev.hora)}` : "") +
    (ev.local ? `\n📍 ${ev.local}` : "")
  );
}

async function compartilhar(ev) {
  const texto = textoDivulgacao(ev);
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
      for (const campos of [CAMPOS, CAMPOS_TIPO]) {
        const r = await montar(campos);
        if (!r.error) return r;
      }
      return montar(CAMPOS_BASE);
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
  );
}

/* ------------------------- DESTAQUE (PRÓXIMO / SELECIONADO) ------------------------- */

function Destaque({ ev, ehProximo, onVoltar }) {
  const d = dataLocal(ev.data);
  const [aviso, setAviso] = useState(null);
  // Menu aberto: null | "agenda" | "compartilhar"
  const [menu, setMenu] = useState(null);
  const [gerando, setGerando] = useState(false);
  // Imagem gerada, mostrada numa prévia antes de enviar
  const [previa, setPrevia] = useState(null); // { blob, url, formato }
  const acoesRef = useRef(null);

  useEffect(() => {
    setAviso(null);
    setMenu(null);
  }, [ev.id]);

  // Fecha o menu ao clicar fora dele ou apertar Esc
  useEffect(() => {
    if (!menu) return;
    const fora = (e) =>
      !acoesRef.current?.contains(e.target) && !e.target.closest?.("[data-menu-acoes]") && setMenu(null);
    const esc = (e) => e.key === "Escape" && setMenu(null);
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);

  const mostrarAviso = (texto) => {
    setAviso(texto);
    setTimeout(() => setAviso(null), 2500);
  };

  const aoCompartilharTexto = async () => {
    setMenu(null);
    const r = await compartilhar(ev);
    if (r === "copiado") mostrarAviso("Copiado!");
  };

  // Gera a arte e abre a prévia. O envio sai de um toque na prévia: o
  // navegador (principalmente o Safari do iPhone) só abre o compartilhar
  // logo após um toque, e gerar a imagem leva um instante.
  const aoGerarImagem = async (formato) => {
    setMenu(null);
    setGerando(true);
    try {
      const blob = await gerarImagemDivulgacao(ev, formato, LOGO_SRC);
      setPrevia({ blob, url: URL.createObjectURL(blob), formato });
    } catch (e) {
      console.error(e);
      mostrarAviso("Não deu pra gerar");
    } finally {
      setGerando(false);
    }
  };

  const fecharPrevia = () => {
    if (previa) URL.revokeObjectURL(previa.url);
    setPrevia(null);
  };

  const contagem = rotuloContagem(ev.data);
  const ehHoje = diasAte(ev.data) <= 0;
  const ehPrivado = ev.tipo === "privado";

  const itemMenu = "block w-full text-left px-4 py-3 sm:py-2.5 hover:bg-noir-800";

  return (
    // Sem overflow-hidden aqui: os menus de "Salvar" e "Compartilhar" precisam
    // vazar pra fora do quadro. O brilho decorativo fica num recorte próprio.
    <article className="relative z-20 rounded-2xl border border-gold-600/40 bg-gradient-to-br from-noir-800 via-noir-900 to-noir-950">
      <div className="pointer-events-none absolute inset-0 rounded-2xl overflow-hidden">
        <div className="absolute -top-16 -right-16 w-48 h-48 rounded-full bg-gold-500/10 blur-3xl" />
      </div>

      <div className="relative flex flex-col sm:flex-row">
        {/* Bloco da data */}
        <div className="flex sm:flex-col items-center justify-center gap-3 sm:gap-0 px-5 py-4 sm:py-6 sm:w-36 shrink-0 border-b sm:border-b-0 sm:border-r border-gold-600/25 bg-noir-950/40 rounded-t-2xl sm:rounded-tr-none sm:rounded-l-2xl">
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
          <div ref={acoesRef} className="flex flex-wrap gap-2 mt-4">
            <div className="relative">
              <button
                onClick={() => setMenu((m) => (m === "agenda" ? null : "agenda"))}
                aria-expanded={menu === "agenda"}
                className="btn-gold px-3.5 py-2 rounded-lg text-xs inline-flex items-center gap-1.5"
              >
                <IconeCalendario /> Salvar na agenda
              </button>
              {menu === "agenda" && (
                <MenuAcoes titulo="Salvar na agenda" largura="w-52" onFechar={() => setMenu(null)}>
                  <a
                    href={linkGoogleAgenda(ev)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMenu(null)}
                    className={itemMenu}
                  >
                    Google Agenda
                  </a>
                  <button
                    onClick={() => {
                      baixarIcs(ev);
                      setMenu(null);
                    }}
                    className={`${itemMenu} border-t border-noir-800`}
                  >
                    iPhone / Outlook (.ics)
                  </button>
                </MenuAcoes>
              )}
            </div>
            {ev.mapa && (
              <a
                href={linkMapa(ev.mapa)}
                target="_blank"
                rel="noopener noreferrer"
                title={ev.endereco ?? undefined}
                className="px-3.5 py-2 rounded-lg text-xs inline-flex items-center gap-1.5 border border-noir-600 text-cream hover:border-gold-600 transition"
              >
                <IconePino /> Como chegar
              </a>
            )}
            <div className="relative">
              <button
                onClick={() => (ehPrivado ? aoCompartilharTexto() : setMenu((m) => (m === "compartilhar" ? null : "compartilhar")))}
                aria-expanded={menu === "compartilhar"}
                disabled={gerando}
                className="px-3.5 py-2 rounded-lg text-xs inline-flex items-center gap-1.5 border border-noir-600 text-cream hover:border-gold-600 transition disabled:opacity-60"
              >
                <IconeCompartilhar /> {gerando ? "Gerando imagem..." : aviso ?? "Compartilhar"}
              </button>
              {menu === "compartilhar" && (
                <MenuAcoes titulo="Compartilhar" largura="w-60" onFechar={() => setMenu(null)}>
                  <p className="px-4 pt-2.5 pb-1 text-[10px] uppercase tracking-[0.2em] text-gold-500/80">Imagem de divulgação</p>
                  <button onClick={() => aoGerarImagem("feed")} className={itemMenu}>
                    Feed / WhatsApp <span className="text-cream-muted text-xs">(4:5)</span>
                  </button>
                  <button onClick={() => aoGerarImagem("story")} className={itemMenu}>
                    Story / Status <span className="text-cream-muted text-xs">(9:16)</span>
                  </button>
                  <button onClick={aoCompartilharTexto} className={`${itemMenu} border-t border-noir-800`}>
                    Só texto e link
                  </button>
                </MenuAcoes>
              )}
            </div>
          </div>
        </div>
      </div>
      {previa && (
        <PreviaImagem
          previa={previa}
          nomeArquivo={`duo-mariel-${ev.data}-${previa.formato}.png`}
          texto={textoDivulgacao(ev)}
          onFechar={fecharPrevia}
        />
      )}
    </article>
  );
}

/* ------------------------- PRÉVIA DA IMAGEM ------------------------- */

function PreviaImagem({ previa, nomeArquivo, texto, onFechar }) {
  const [status, setStatus] = useState(null);
  const podeCompartilhar = useMemo(() => {
    try {
      const f = new File([previa.blob], nomeArquivo, { type: "image/png" });
      return Boolean(navigator.canShare?.({ files: [f] }));
    } catch {
      return false;
    }
  }, [previa, nomeArquivo]);

  useEffect(() => {
    const esc = (e) => e.key === "Escape" && onFechar();
    document.addEventListener("keydown", esc);
    const overflowAntes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", esc);
      document.body.style.overflow = overflowAntes;
    };
  }, [onFechar]);

  const enviar = async () => {
    const r = await compartilharImagem(previa.blob, nomeArquivo, texto);
    if (r === "baixado") setStatus("Imagem baixada!");
    else if (r === "compartilhado") onFechar();
  };

  const baixar = () => {
    const a = document.createElement("a");
    a.href = previa.url;
    a.download = nomeArquivo;
    a.click();
    setStatus("Imagem baixada!");
  };

  return createPortal(
    <div data-menu-acoes className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-6">
      <button aria-label="Fechar" onClick={onFechar} className="absolute inset-0 bg-black/75 animate-[fadeIn_.15s_ease-out]" />
      <div
        role="dialog"
        aria-label="Imagem de divulgação"
        className="relative w-full sm:w-auto sm:max-w-md max-h-[100dvh] flex flex-col rounded-t-2xl sm:rounded-2xl border-t sm:border border-gold-600/40 bg-noir-900 animate-[subir_.2s_ease-out] sm:animate-[fadeIn_.15s_ease-out]"
      >
        <div className="flex items-center justify-between px-4 pt-3 pb-2 shrink-0">
          <span className="font-display text-sm tracking-[0.2em] uppercase text-gold-300">Imagem de divulgação</span>
          <button onClick={onFechar} aria-label="Fechar" className="w-8 h-8 flex items-center justify-center text-cream-muted hover:text-cream">
            ✕
          </button>
        </div>
        <div className="px-4 min-h-0 flex-1 flex justify-center">
          <img
            src={previa.url}
            alt="Prévia da imagem de divulgação do show"
            className="max-h-[62dvh] w-auto max-w-full rounded-lg border border-noir-700 object-contain"
          />
        </div>
        <div className="flex gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shrink-0">
          {podeCompartilhar && (
            <button onClick={enviar} className="btn-gold flex-1 py-3 rounded-xl text-sm inline-flex items-center justify-center gap-2">
              <IconeCompartilhar /> Enviar
            </button>
          )}
          <button
            onClick={baixar}
            className={`${podeCompartilhar ? "flex-1 border border-noir-600 text-cream hover:border-gold-600" : "btn-gold flex-1"} py-3 rounded-xl text-sm transition`}
          >
            {status ?? "Baixar imagem"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/* ------------------------- MENU DAS AÇÕES ------------------------- */

// No computador: menu suspenso logo abaixo do botão. No celular: gaveta que
// sobe do rodapé, com fundo escurecido, na largura toda da tela (o menu
// suspenso vazava pra fora da tela quando o botão quebrava de linha). A
// gaveta vai por portal pro <body> pra não ficar presa no quadro.
function MenuAcoes({ titulo, largura, onFechar, children }) {
  const [ehCelular, setEhCelular] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const aoMudar = () => setEhCelular(mq.matches);
    mq.addEventListener("change", aoMudar);
    return () => mq.removeEventListener("change", aoMudar);
  }, []);

  if (!ehCelular) {
    return (
      <div
        data-menu-acoes
        className={`absolute z-30 left-0 top-full mt-1.5 ${largura} rounded-xl border border-noir-700 bg-noir-900 shadow-2xl shadow-black/60 overflow-hidden text-sm`}
      >
        {children}
      </div>
    );
  }

  return createPortal(
    <div data-menu-acoes className="fixed inset-0 z-50 flex flex-col justify-end">
      <button aria-label="Fechar" onClick={onFechar} className="absolute inset-0 bg-black/60 animate-[fadeIn_.15s_ease-out]" />
      <div
        role="dialog"
        aria-label={titulo}
        className="relative rounded-t-2xl border-t border-gold-600/40 bg-noir-900 text-cream text-[15px] pb-[max(1rem,env(safe-area-inset-bottom))] animate-[subir_.2s_ease-out]"
      >
        <div className="flex items-center justify-between px-4 pt-3 pb-2">
          <span className="font-display text-sm tracking-[0.2em] uppercase text-gold-300">{titulo}</span>
          <button onClick={onFechar} aria-label="Fechar" className="w-8 h-8 flex items-center justify-center text-cream-muted hover:text-cream">
            ✕
          </button>
        </div>
        <div className="border-t border-noir-800">{children}</div>
      </div>
    </div>,
    document.body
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
