"use client";

/**
 * Emprego — componentes React isolados (pacote ChefBot, área 10).
 *
 * - BotaoTrabalheConosco: botão no cardápio (âncora p/ o formulário).
 * - FormularioTrabalheConosco: seção id="trabalhe-conosco" do cardápio —
 *   vagas abertas clicáveis + nome/telefone/experiência; sem vaga aberta,
 *   deixa contato/experiência. É pra cá que o link do WhatsApp aponta:
 *   chefedapizza.com.br/cardapio#trabalhe-conosco
 * - PainelVagasCandidatos: dono abre/fecha vagas (título + tipo) e vê os
 *   candidatos pra entrar em contato.
 *
 * Visual: escuro forte, texto legível, toque grande no celular
 * (regra do ChefBot: nada de card branco com texto fraco).
 * Sem dependência nova: estilos inline, sem buscar dados sozinho —
 * quem integra passa `vagas`/`candidaturas` e recebe os envios.
 */

import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from "react";

import {
  ROTULO_TIPO_VAGA,
  TIPOS_VAGA,
  linkWhatsAppCandidato,
  listarCandidatosPainel,
  validarCandidatura,
  validarVaga,
  vagasAbertas,
  type Candidatura,
  type EntradaCandidatura,
  type EntradaVaga,
  type TipoVaga,
  type Vaga,
} from "./modelo";

const CORES = {
  fundo: "#171009",
  cartao: "#241a10",
  cartaoClaro: "#2e2114",
  borda: "#4a3823",
  texto: "#fff7ea",
  textoFraco: "#d8c3a5",
  destaque: "#ffb020",
  destaqueTexto: "#241a00",
  verde: "#3ecf6f",
  vermelho: "#ff7a6b",
};

const estiloCartao: CSSProperties = {
  background: CORES.cartao,
  border: `1px solid ${CORES.borda}`,
  borderRadius: 16,
  padding: 16,
  color: CORES.texto,
  fontFamily: "system-ui, -apple-system, sans-serif",
};

const estiloCampo: CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  minHeight: 52,
  padding: "12px 14px",
  borderRadius: 12,
  border: `1px solid ${CORES.borda}`,
  background: CORES.fundo,
  color: CORES.texto,
  fontSize: 16, // 16px evita zoom automático no iPhone
};

const estiloRotulo: CSSProperties = {
  display: "block",
  fontSize: 15,
  fontWeight: 700,
  margin: "14px 0 6px",
  color: CORES.texto,
};

const estiloBotaoPrincipal: CSSProperties = {
  width: "100%",
  minHeight: 54,
  borderRadius: 14,
  border: "none",
  background: CORES.destaque,
  color: CORES.destaqueTexto,
  fontSize: 17,
  fontWeight: 800,
  cursor: "pointer",
  marginTop: 18,
};

const estiloErro: CSSProperties = { color: CORES.vermelho, fontSize: 14, marginTop: 6, fontWeight: 600 };

/* ------------------------- Botão do cardápio ------------------------- */

export function BotaoTrabalheConosco({ href = "#trabalhe-conosco" }: { href?: string }) {
  return (
    <a
      href={href}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: 52,
        padding: "12px 18px",
        borderRadius: 14,
        border: `2px solid ${CORES.destaque}`,
        background: CORES.cartao,
        color: CORES.destaque,
        fontSize: 16,
        fontWeight: 800,
        textDecoration: "none",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      Trabalhe conosco
    </a>
  );
}

/* ----------------------- Formulário do cardápio ----------------------- */

export interface PropsFormularioTrabalheConosco {
  vagas: Vaga[];
  /** Recebe a candidatura validada; pode ser async (salvar no servidor). */
  onEnviar: (entrada: EntradaCandidatura) => void | Promise<void>;
}

export function FormularioTrabalheConosco({ vagas, onEnviar }: PropsFormularioTrabalheConosco) {
  const abertas = vagasAbertas(vagas);
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [experiencia, setExperiencia] = useState("");
  const [vagaId, setVagaId] = useState<string | null>(abertas[0]?.id ?? null);
  // Já escolheu na mão? Sem escolher, a pré-seleção acompanha a lista
  // (vaga que chega depois do mount entra pré-selecionada); escolhendo,
  // a escolha do candidato nunca é trocada por atualização da lista.
  const [escolheuVaga, setEscolheuVaga] = useState(false);
  const [avisoVaga, setAvisoVaga] = useState<string | null>(null);
  // Vaga que fechou com a tela aberta: se reabrir, volta a ser a escolhida
  // e o aviso de fechamento some (tela não se contradiz).
  const [vagaQueFechou, setVagaQueFechou] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  // Trava síncrona contra duplo submit: o estado `enviando` só muda no
  // próximo render, dois submits seguidos chamariam onEnviar 2x.
  const enviandoRef = useRef(false);
  const [enviado, setEnviado] = useState(false);
  const idBase = useId();

  // Reconcilia vagaId quando a prop `vagas` muda com a tela aberta:
  // vaga escolhida/pré-selecionada que fechou ou sumiu cai pra interesse
  // geral (null) COM aviso visível — nunca erro invisível no enviar, e
  // nunca troca silenciosa pra outra vaga que o candidato não escolheu.
  const idsAbertas = abertas.map((v) => v.id).join(",");
  useEffect(() => {
    if (vagaId && !abertas.some((v) => v.id === vagaId)) {
      setVagaQueFechou(vagaId);
      setVagaId(null);
      setAvisoVaga("Essa vaga acabou de fechar. Você pode deixar seu contato mesmo assim, ou escolher outra vaga aberta.");
      return;
    }
    // Reabriu a vaga que tinha fechado: restaura a escolha e limpa o aviso.
    if (vagaQueFechou && abertas.some((v) => v.id === vagaQueFechou)) {
      if (vagaId === null) setVagaId(vagaQueFechou);
      setVagaQueFechou(null);
      setAvisoVaga(null);
      return;
    }
    if (!escolheuVaga && vagaId === null && abertas.length > 0) {
      setVagaId(abertas[0].id);
      setAvisoVaga(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsAbertas]);

  function escolherVaga(id: string | null) {
    setEscolheuVaga(true);
    setVagaId(id);
    setVagaQueFechou(null);
    setAvisoVaga(null);
    setErros((atual) => ({ ...atual, vaga: "" }));
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (enviandoRef.current) return; // duplo submit/clique: um envio só
    const entrada: EntradaCandidatura = { nome, telefone, experiencia, vagaId, origem: "cardapio" };
    const validacao = validarCandidatura(entrada, vagas);
    if (!validacao.ok) {
      setErros(validacao.erros);
      return;
    }
    setErros({});
    enviandoRef.current = true;
    setEnviando(true);
    try {
      await onEnviar(entrada);
      setEnviado(true);
    } catch {
      setErros({ geral: "Não deu pra enviar agora. Tente de novo em instantes." });
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  }

  if (enviado) {
    return (
      <section id="trabalhe-conosco" style={estiloCartao} aria-label="Trabalhe conosco">
        <h2 style={{ margin: "0 0 8px", fontSize: 22 }}>Recebido! 😊</h2>
        <p style={{ margin: 0, fontSize: 16, lineHeight: 1.5, color: CORES.textoFraco }}>
          Obrigado pelo interesse. A loja olha com calma e entra em contato se der certo.
        </p>
      </section>
    );
  }

  return (
    <section id="trabalhe-conosco" style={estiloCartao} aria-label="Trabalhe conosco">
      <h2 style={{ margin: "0 0 4px", fontSize: 22 }}>Trabalhe conosco</h2>
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: CORES.textoFraco }}>
        {abertas.length > 0
          ? "Escolha a vaga, preencha rapidinho e a loja entra em contato."
          : "No momento não temos vaga aberta, mas deixe seu contato e sua experiência. Quando abrir, a loja olha a lista."}
      </p>

      <form onSubmit={enviar} noValidate>
        {abertas.length > 0 && (
          <>
            <span style={estiloRotulo}>Vaga</span>
            <div role="radiogroup" aria-label="Vaga" style={{ display: "grid", gap: 8 }}>
              {abertas.map((vaga) => {
                const escolhida = vagaId === vaga.id;
                return (
                  <button
                    key={vaga.id}
                    type="button"
                    role="radio"
                    aria-checked={escolhida}
                    onClick={() => escolherVaga(vaga.id)}
                    style={{
                      textAlign: "left",
                      minHeight: 52,
                      padding: "12px 14px",
                      borderRadius: 12,
                      border: `2px solid ${escolhida ? CORES.destaque : CORES.borda}`,
                      background: escolhida ? CORES.cartaoClaro : CORES.fundo,
                      color: CORES.texto,
                      fontSize: 16,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    {vaga.titulo}
                    <span style={{ display: "block", fontSize: 13, fontWeight: 600, color: CORES.verde }}>
                      Vaga aberta · {ROTULO_TIPO_VAGA[vaga.tipo]}
                    </span>
                    {vaga.descricao && (
                      <span style={{ display: "block", fontSize: 14, fontWeight: 400, color: CORES.textoFraco, marginTop: 4 }}>
                        {vaga.descricao}
                      </span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                role="radio"
                aria-checked={vagaId === null}
                onClick={() => escolherVaga(null)}
                style={{
                  textAlign: "left",
                  minHeight: 52,
                  padding: "12px 14px",
                  borderRadius: 12,
                  border: `2px solid ${vagaId === null ? CORES.destaque : CORES.borda}`,
                  background: vagaId === null ? CORES.cartaoClaro : CORES.fundo,
                  color: CORES.texto,
                  fontSize: 16,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Outra área / interesse geral
              </button>
            </div>
          </>
        )}

        <label style={estiloRotulo} htmlFor={`${idBase}-nome`}>Seu nome</label>
        <input
          id={`${idBase}-nome`}
          style={estiloCampo}
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          autoComplete="name"
          placeholder="Ex.: Maria Silva"
        />
        {erros.nome && <p style={estiloErro}>{erros.nome}</p>}

        <label style={estiloRotulo} htmlFor={`${idBase}-telefone`}>Seu telefone (WhatsApp)</label>
        <input
          id={`${idBase}-telefone`}
          style={estiloCampo}
          value={telefone}
          onChange={(e) => setTelefone(e.target.value)}
          autoComplete="tel"
          inputMode="tel"
          placeholder="Ex.: 86 98888-7777"
        />
        {erros.telefone && <p style={estiloErro}>{erros.telefone}</p>}

        <label style={estiloRotulo} htmlFor={`${idBase}-experiencia`}>
          Sua experiência <span style={{ fontWeight: 400, color: CORES.textoFraco }}>(se não tiver, pode deixar vazio)</span>
        </label>
        <textarea
          id={`${idBase}-experiencia`}
          style={{ ...estiloCampo, minHeight: 96, resize: "vertical" }}
          value={experiencia}
          onChange={(e) => setExperiencia(e.target.value)}
          placeholder="Ex.: trabalhei 2 anos como atendente em pizzaria"
        />
        {erros.experiencia && <p style={estiloErro}>{erros.experiencia}</p>}
        {avisoVaga && !erros.vaga && (
          <p style={{ ...estiloErro, color: CORES.destaque }} role="status">{avisoVaga}</p>
        )}
        {erros.vaga && <p style={estiloErro} role="alert">{erros.vaga}</p>}
        {erros.geral && <p style={estiloErro}>{erros.geral}</p>}

        <button type="submit" style={{ ...estiloBotaoPrincipal, opacity: enviando ? 0.6 : 1 }} disabled={enviando}>
          {enviando ? "Enviando..." : abertas.length > 0 ? "Me candidatar" : "Deixar meu contato"}
        </button>
      </form>
    </section>
  );
}

/* --------------------------- Painel da loja --------------------------- */

export interface PropsPainelVagasCandidatos {
  vagas: Vaga[];
  candidaturas: Candidatura[];
  onCriarVaga: (entrada: EntradaVaga) => void | Promise<void>;
  onFecharVaga: (vaga: Vaga) => void | Promise<void>;
  onReabrirVaga: (vaga: Vaga) => void | Promise<void>;
  onMarcarContatado?: (candidatura: Candidatura) => void | Promise<void>;
}

export function PainelVagasCandidatos({
  vagas,
  candidaturas,
  onCriarVaga,
  onFecharVaga,
  onReabrirVaga,
  onMarcarContatado,
}: PropsPainelVagasCandidatos) {
  const [titulo, setTitulo] = useState("");
  const [tipo, setTipo] = useState<TipoVaga>("pizzaiolo");
  const [descricao, setDescricao] = useState("");
  const [erroVaga, setErroVaga] = useState<string | null>(null);
  const [erroPainel, setErroPainel] = useState<string | null>(null);
  const [criandoVaga, setCriandoVaga] = useState(false);
  const [acoesEmAndamento, setAcoesEmAndamento] = useState<ReadonlySet<string>>(new Set());
  // Travas síncronas contra duplo submit/clique (estado muda só no render):
  // sem elas, dois submits criavam a vaga 2x no painel. A trava de ação é
  // por vaga/candidato — marcar "já chamei" não bloqueia fechar a vaga.
  const criandoVagaRef = useRef(false);
  const acoesPainelRef = useRef(new Set<string>());
  const idBase = useId();
  const candidatos = listarCandidatosPainel(candidaturas);

  async function abrirVaga(e: FormEvent) {
    e.preventDefault();
    if (criandoVagaRef.current) return;
    const entrada: EntradaVaga = { titulo: titulo.trim(), tipo, descricao: descricao.trim() || undefined };
    const validacao = validarVaga(entrada);
    if (!validacao.ok) {
      setErroVaga(validacao.erros.titulo ?? validacao.erros.descricao ?? validacao.erros.tipo ?? "Confira os dados da vaga.");
      return;
    }
    setErroVaga(null);
    criandoVagaRef.current = true;
    setCriandoVaga(true);
    try {
      await onCriarVaga(entrada);
      setTitulo("");
      setDescricao("");
    } catch {
      // Falha do servidor aparece pro dono; campos ficam pra tentar de novo.
      setErroVaga("Não deu pra abrir a vaga agora. Tente de novo em instantes.");
    } finally {
      criandoVagaRef.current = false;
      setCriandoVaga(false);
    }
  }

  async function acaoPainel(chave: string, acao: () => void | Promise<void>, mensagemErro: string) {
    if (acoesPainelRef.current.has(chave)) return; // duplo clique na mesma ação
    acoesPainelRef.current.add(chave);
    setAcoesEmAndamento(new Set(acoesPainelRef.current));
    setErroPainel(null);
    try {
      await acao();
    } catch {
      setErroPainel(mensagemErro);
    } finally {
      acoesPainelRef.current.delete(chave);
      setAcoesEmAndamento(new Set(acoesPainelRef.current));
    }
  }

  return (
    <section style={{ ...estiloCartao, display: "grid", gap: 20 }} aria-label="Vagas e candidatos">
      <div>
        <h2 style={{ margin: "0 0 4px", fontSize: 22 }}>Vagas e candidatos</h2>
        <p style={{ margin: 0, fontSize: 15, color: CORES.textoFraco }}>
          {vagasAbertas(vagas).length} vaga(s) aberta(s) · {candidaturas.filter((c) => c.status === "novo").length} candidato(s) novo(s)
        </p>
      </div>

      <form onSubmit={abrirVaga} noValidate>
        <h3 style={{ margin: 0, fontSize: 17 }}>Abrir vaga</h3>
        <label style={estiloRotulo} htmlFor={`${idBase}-titulo`}>Nome da vaga</label>
        <input
          id={`${idBase}-titulo`}
          style={estiloCampo}
          value={titulo}
          onChange={(e) => setTitulo(e.target.value)}
          placeholder="Ex.: Pizzaiolo — noite"
        />
        <label style={estiloRotulo} htmlFor={`${idBase}-tipo`}>Tipo</label>
        <select
          id={`${idBase}-tipo`}
          style={estiloCampo}
          value={tipo}
          onChange={(e) => setTipo(e.target.value as TipoVaga)}
        >
          {TIPOS_VAGA.map((t) => (
            <option key={t} value={t}>{ROTULO_TIPO_VAGA[t]}</option>
          ))}
        </select>
        <label style={estiloRotulo} htmlFor={`${idBase}-descricao`}>Detalhe (opcional)</label>
        <input
          id={`${idBase}-descricao`}
          style={estiloCampo}
          value={descricao}
          onChange={(e) => setDescricao(e.target.value)}
          placeholder="Ex.: sexta a domingo, das 17h às 23h"
        />
        {erroVaga && <p style={estiloErro} role="alert">{erroVaga}</p>}
        <button
          type="submit"
          style={{ ...estiloBotaoPrincipal, opacity: criandoVaga ? 0.6 : 1 }}
          disabled={criandoVaga}
        >
          {criandoVaga ? "Abrindo..." : "Abrir vaga"}
        </button>
      </form>

      {erroPainel && <p style={{ ...estiloErro, margin: 0 }} role="alert">{erroPainel}</p>}

      <div>
        <h3 style={{ margin: "0 0 8px", fontSize: 17 }}>Vagas</h3>
        {vagas.length === 0 && (
          <p style={{ margin: 0, color: CORES.textoFraco, fontSize: 15 }}>
            Nenhuma vaga ainda. Quem procurar emprego pode deixar contato mesmo assim.
          </p>
        )}
        <div style={{ display: "grid", gap: 8 }}>
          {vagas.map((vaga) => (
            <div
              key={vaga.id}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                padding: "12px 14px",
                borderRadius: 12,
                border: `1px solid ${CORES.borda}`,
                background: CORES.fundo,
              }}
            >
              <div>
                <strong style={{ fontSize: 16 }}>{vaga.titulo}</strong>
                <span style={{ display: "block", fontSize: 13, fontWeight: 700, color: vaga.status === "aberta" ? CORES.verde : CORES.vermelho }}>
                  {vaga.status === "aberta" ? "Aberta" : "Fechada"} · {ROTULO_TIPO_VAGA[vaga.tipo]} ·{" "}
                  {candidaturas.filter((c) => c.vagaId === vaga.id).length} candidato(s)
                </span>
              </div>
              <button
                type="button"
                disabled={acoesEmAndamento.has(`vaga-${vaga.id}`)}
                onClick={() =>
                  void acaoPainel(
                    `vaga-${vaga.id}`,
                    () => (vaga.status === "aberta" ? onFecharVaga(vaga) : onReabrirVaga(vaga)),
                    vaga.status === "aberta"
                      ? "Não deu pra fechar a vaga agora. Ela continua aberta — tente de novo."
                      : "Não deu pra reabrir a vaga agora. Tente de novo em instantes.",
                  )
                }
                style={{
                  minHeight: 48,
                  padding: "10px 16px",
                  borderRadius: 12,
                  border: `2px solid ${CORES.destaque}`,
                  background: "transparent",
                  color: CORES.destaque,
                  fontSize: 15,
                  fontWeight: 800,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                {vaga.status === "aberta" ? "Fechar" : "Reabrir"}
              </button>
            </div>
          ))}
        </div>
      </div>

      <div>
        <h3 style={{ margin: "0 0 8px", fontSize: 17 }}>Candidatos</h3>
        {candidatos.length === 0 && (
          <p style={{ margin: 0, color: CORES.textoFraco, fontSize: 15 }}>Nenhum candidato ainda.</p>
        )}
        <div style={{ display: "grid", gap: 8 }}>
          {candidatos.map((c) => (
            <article
              key={c.id}
              style={{ padding: "12px 14px", borderRadius: 12, border: `1px solid ${CORES.borda}`, background: CORES.fundo }}
            >
              <strong style={{ fontSize: 16 }}>{c.nome}</strong>
              {c.status === "novo" && (
                <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 800, color: CORES.destaque }}>NOVO</span>
              )}
              <span style={{ display: "block", fontSize: 14, color: CORES.textoFraco, marginTop: 2 }}>
                {c.vagaTitulo ?? "Sem vaga aberta — deixou contato"} · {c.telefone}
              </span>
              {c.experiencia && (
                <p style={{ margin: "6px 0 0", fontSize: 15, lineHeight: 1.45 }}>{c.experiencia}</p>
              )}
              <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                <a
                  href={linkWhatsAppCandidato(c)}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    minHeight: 48,
                    padding: "10px 16px",
                    borderRadius: 12,
                    background: CORES.verde,
                    color: "#06280f",
                    fontSize: 15,
                    fontWeight: 800,
                    textDecoration: "none",
                  }}
                >
                  Chamar no WhatsApp
                </a>
                {onMarcarContatado && c.status === "novo" && (
                  <button
                    type="button"
                    disabled={acoesEmAndamento.has(`cand-${c.id}`)}
                    onClick={() =>
                      void acaoPainel(
                        `cand-${c.id}`,
                        () => onMarcarContatado(c),
                        "Não deu pra marcar como chamado agora. Tente de novo em instantes.",
                      )
                    }
                    style={{
                      minHeight: 48,
                      padding: "10px 16px",
                      borderRadius: 12,
                      border: `2px solid ${CORES.borda}`,
                      background: "transparent",
                      color: CORES.texto,
                      fontSize: 15,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    Já chamei
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
