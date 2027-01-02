"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useLiveMenu } from "@/app/cardapio/liveMenu";
import type { MenuType } from "@/app/cardapio/page";
import {
  extrairPagamentoComposto,
  montarPagamentoComposto,
  pagamentoAindaValido,
} from "@/lib/pagamentoComposto";
import { nextFlavorSelection } from "@/lib/pizzaSabores";
import type { ItemApp } from "@/lib/pedidoAppItens";
import type { PizzaSizeCode } from "@/lib/catalog/officialMenu2026";
import type { SimpleCatalogProduct } from "@/lib/catalog/simpleProducts";
import { resolverItemComSelecaoEstruturada, resolverItemComSelecaoSimplesEstruturada } from "@/lib/pedidoAppSelecaoEstruturada";
import { useDialogA11y } from "@/components/useDialogA11y";
import { Bike, Check, ChevronDown, Clock, Store, TriangleAlert, UtensilsCrossed } from "lucide-react";
import { ChevronRight, Plus, X } from "lucide-react";
import { IconeCartao, IconeDinheiro, IconePix } from "@/app/cardapio/PagamentoIcones";

type TipoEntrega = "delivery" | "retirada" | "dine_in";

type IniciarResposta = {
  ok: boolean;
  error?: string;
  editSessionId?: string;
  revision?: number;
  editExpiresAt?: string;
  pedido?: {
    id: string;
    numero?: number;
    cliente: string;
    telefone: string;
    itens: string[];
    itensDetalhados: ItemApp[] | null;
    total: number;
    tipoEntrega?: TipoEntrega;
    bairro?: string;
    rua?: string;
    enderecoNumero?: string;
    referencia?: string;
    endereco: string;
    pagamento?: string;
    troco?: string;
    observacao?: string;
  };
};

const money = (v: number) => "R$ " + v.toFixed(2).replace(".", ",");

// Mesmo padrão da tela de status (Lucas, 2027-01-01): informações
// adicionais escondidas atrás da setinha; tocar abre para baixo,
// tocar de novo encolhe, setinha gira para cima. Item de nome único,
// sem detalhe, não tem setinha. Hierarquia igual à do status: título
// do detalhe (sabor/borda/adicional/opção) 14px/700 sem competir com
// o nome (15,5px); ingredientes leves, recuados, cor quente de areia.
// Texto do detalhe não muda: nada é inventado nem escondido por chute.
type LinhaDetalhe = { titulo: string; ingredientes?: string };
function linhasDoDetalhe(detail?: string): LinhaDetalhe[] {
  return (detail ?? "").split(/\n| · /).map((linha) => linha.trim()).filter(Boolean).map((linha) => {
    const corte = linha.indexOf(":");
    if (corte > 0) {
      const titulo = linha.slice(0, corte).trim();
      const resto = linha.slice(corte + 1).trim();
      if (titulo && resto.includes(",")) return { titulo, ingredientes: resto };
    }
    return { titulo: linha };
  });
}

function computeTaxa(tipoEntrega: TipoEntrega | undefined, bairro: string | undefined, neighborhoods: MenuType["neighborhoods"]): number {
  if (tipoEntrega !== "delivery" || !bairro) return 0;
  const b = neighborhoods.find((n) => n.name.toLowerCase().trim() === bairro.toLowerCase().trim());
  return b?.fee ?? 0;
}

const btnBase: React.CSSProperties = {
  height: 44,
  borderRadius: 12,
  fontSize: 14,
  fontWeight: 800,
  cursor: "pointer",
};

// Prévia fictícia local da edição (Lucas, 2027-01-01): mesmo pedido
// exemplo das telas recebido/preparando/saiu/entregue, só em
// desenvolvimento, sem buscar, salvar ou descartar pedido real.
// Produção não tem: id e token precisam ser os dois fictícios.
function ehPreviaFicticia(id: string | null, token: string | null): boolean {
  return process.env.NODE_ENV === "development" && (id === "exemplo-ficticio" || id === "exemplo-ficticio-recebido" || id === "exemplo-ficticio-preparando") && token === "exemplo-ficticio";
}

export default function EditarPedidoPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const { menu } = useLiveMenu();
  const [id, setId] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  // Preparando (Lucas, 2027-01-01): Editar permanece, mas só o
  // pagamento — pagamento=1 esconde itens, receber, recado e resumo;
  // só aparece a opção de pagamento. Salvar continua mandando o
  // pedido inteiro igual (na prévia, sem API nenhuma).
  const [soPagamento, setSoPagamento] = useState(false);
  const previaFicticia = ehPreviaFicticia(id, token);

  const [carregando, setCarregando] = useState(true);
  const [erroInicio, setErroInicio] = useState<string | null>(null);
  const [editSessionId, setEditSessionId] = useState<string | null>(null);
  const [revision, setRevision] = useState<number>(1);
  const [editExpiresAt, setEditExpiresAt] = useState<string | null>(null);
  const [numero, setNumero] = useState<number | undefined>(undefined);
  const [totalServidor, setTotalServidor] = useState<number | null>(null);
  const [cliente, setCliente] = useState("");
  const [telefone, setTelefone] = useState("");

  const [itens, setItens] = useState<ItemApp[]>([]);
  const [tipoEntrega, setTipoEntrega] = useState<TipoEntrega>("retirada");
  const [bairro, setBairro] = useState("");
  const [rua, setRua] = useState("");
  const [numeroEndereco, setNumeroEndereco] = useState("");
  const [referencia, setReferencia] = useState("");
  const [pagamento, setPagamento] = useState<string>("Pix");
  const [troco, setTroco] = useState("");
  const [trocoOpcao, setTrocoOpcao] = useState<"nao" | "sim">("nao");
  const [mistoPix, setMistoPix] = useState("");
  const [mistoDinheiro, setMistoDinheiro] = useState("");
  const [observacao, setObservacao] = useState("");

  const [addModalAberto, setAddModalAberto] = useState(false);
  const [detalhesAbertos, setDetalhesAbertos] = useState<ReadonlySet<number>>(new Set());
  const [confirmarDescarte, setConfirmarDescarte] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [descartando, setDescartando] = useState(false);
  const [erroSalvar, setErroSalvar] = useState<string | null>(null);
  const [salvo, setSalvo] = useState<{ total: number } | null>(null);
  const [tempoRestanteMs, setTempoRestanteMs] = useState<number | null>(null);
  const [erroFatal, setErroFatal] = useState<string | null>(null);

  useEffect(() => {
    params.then((p) => setId(p.id));
    queueMicrotask(() => {
      try {
        const sp = new URLSearchParams(window.location.search);
        setToken(sp.get("token"));
        setSoPagamento(sp.get("pagamento") === "1");
      } catch {}
    });
  }, [params]);

  useEffect(() => {
    if (!id || token === null) return;
    if (!token) {
      queueMicrotask(() => {
        setErroInicio("Link inválido. Volte para o acompanhamento do pedido e toque em Editar pedido de novo.");
        setCarregando(false);
      });
      return;
    }
    if (ehPreviaFicticia(id, token)) {
      queueMicrotask(() => {
        setEditSessionId("exemplo-ficticio");
        setRevision(1);
        setEditExpiresAt(new Date(Date.now() + 5 * 60 * 1000).toISOString());
        setNumero(9999);
        setTotalServidor(105);
        setCliente("Cliente exemplo");
        setTelefone("");
        setItens([
          { kind: "pizza", name: "Pizza grande", detail: "Metade Calabresa: calabresa, mussarela, cebola e orégano\nMetade Frango com catupiry: frango desfiado, catupiry, mussarela e orégano\nBorda recheada de catupiry\nAdicional: bacon crocante\nMassa bem assada", price: 90, qty: 1 },
          { kind: "simple", name: "Coca-Cola 2 litros", detail: "", price: 15, qty: 1 },
        ]);
        setTipoEntrega("delivery");
        setBairro("Bairro exemplo");
        setRua("Rua Exemplo");
        setNumeroEndereco("123");
        setReferencia("Casa exemplo");
        setPagamento("Pix");
        setObservacao("");
        setCarregando(false);
      });
      return;
    }
    let ativo = true;
    (async () => {
      try {
        const somentePagamento = new URLSearchParams(window.location.search).get("pagamento") === "1";
        setSoPagamento(somentePagamento);
        const r = await fetch(`/api/pedido-app/${id}/editar/iniciar`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ statusToken: token, somentePagamento }),
        });
        const data = (await r.json()) as IniciarResposta;
        if (!ativo) return;
        if (!r.ok || !data.ok || !data.pedido) {
          setErroInicio(data.error || "Não foi possível iniciar a edição.");
          setCarregando(false);
          return;
        }
        const p = data.pedido;
        setEditSessionId(data.editSessionId || null);
        setRevision(data.revision ?? 1);
        setEditExpiresAt(data.editExpiresAt || null);
        setNumero(p.numero);
        setTotalServidor(typeof p.total === "number" ? p.total : null);
        setCliente(p.cliente);
        setTelefone(p.telefone);
        setItens(Array.isArray(p.itensDetalhados) && p.itensDetalhados.length > 0 ? p.itensDetalhados : []);
        setTipoEntrega((p.tipoEntrega === "delivery" || p.tipoEntrega === "dine_in" ? p.tipoEntrega : "retirada"));
        setBairro(p.bairro || "");
        setRua(p.rua || "");
        setNumeroEndereco(p.enderecoNumero || "");
        setReferencia(p.referencia || "");
        const pag = p.pagamento || "Pix";
        setPagamento(pag);
        const hibrido = extrairPagamentoComposto(pag);
        if (hibrido) {
          setMistoPix(hibrido.pix.toFixed(2).replace(".", ","));
          setMistoDinheiro(hibrido.dinheiro.toFixed(2).replace(".", ","));
        }
        setTroco(p.troco || "");
        setTrocoOpcao(p.troco && !/sem\s*troco/i.test(p.troco) ? "sim" : "nao");
        setObservacao(p.observacao || "");
        setCarregando(false);
      } catch {
        if (ativo) {
          setErroInicio("Erro de conexão. Tente novamente.");
          setCarregando(false);
        }
      }
    })();
    return () => { ativo = false; };
  }, [id, token]);

  // Contagem regressiva — só de exibição; a fonte da verdade é o servidor.
  useEffect(() => {
    if (!editExpiresAt) return;
    const tick = () => {
      const rest = new Date(editExpiresAt).getTime() - Date.now();
      setTempoRestanteMs(rest);
    };
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [editExpiresAt]);

  // Salvo (Lucas, 2027-01-01): a tela toda de editar compacta, o
  // botão Salvar alterações se transforma num check verde, só o
  // check, desliza suave e elegante até o meio da tela, lá cresce
  // e some, e em seguida abre o bilhete Recebido sozinho, onde
  // Editar pedido continua disponível enquanto a loja não aceita.
  useEffect(() => {
    if (!salvo) return;
    const t = setTimeout(() => voltarParaAcompanhamento(true), 2150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salvo]);

  const expirado = tempoRestanteMs !== null && tempoRestanteMs <= 0;

  const neighborhoods = previaFicticia
    ? [{ name: "Bairro exemplo", fee: 0 }, ...(menu?.neighborhoods || []).filter((b) => b.name !== "Bairro exemplo")]
    : menu?.neighborhoods || [];
  const taxa = useMemo(() => computeTaxa(tipoEntrega, bairro, neighborhoods), [tipoEntrega, bairro, neighborhoods]);
  const subtotal = useMemo(() => itens.reduce((s, it) => s + it.price * it.qty, 0), [itens]);
  // Só pagamento: o total é o do servidor (itens não mudam aqui).
  const totalEstimado = soPagamento && totalServidor != null ? totalServidor : subtotal + taxa;

  // Ao tirar um produto, o detalhe aberto acompanha o produto dele:
  // índices depois do removido descem um, o removido fecha.
  function ajustarDetalhesAposRemover(idx: number) {
    setDetalhesAbertos((anteriores) => new Set([...anteriores].filter((i) => i !== idx).map((i) => (i > idx ? i - 1 : i))));
  }
  function atualizarQty(idx: number, delta: number) {
    if ((itens[idx]?.qty ?? 0) + delta <= 0) ajustarDetalhesAposRemover(idx);
    setItens((prev) => {
      const novo = [...prev];
      const q = novo[idx].qty + delta;
      if (q <= 0) return novo.filter((_, i) => i !== idx);
      novo[idx] = { ...novo[idx], qty: q };
      return novo;
    });
  }
  function removerItem(idx: number) {
    ajustarDetalhesAposRemover(idx);
    setItens((prev) => prev.filter((_, i) => i !== idx));
  }

  // A string canônica do pagamento misto nunca é montada aqui: quem valida e
  // formata é montarPagamentoComposto (src/lib/pagamentoComposto.ts). Antes
  // esta tela gravava "R$ 30.00" com ponto decimal, que os helpers do servidor
  // leem como separador de milhar — R$ 3.000 na cobrança Pix e no troco.
  const compostoEditado = useMemo(
    () => (pagamento === "Misto" ? montarPagamentoComposto(mistoPix, mistoDinheiro, totalEstimado) : null),
    [pagamento, mistoPix, mistoDinheiro, totalEstimado]
  );

  function pagamentoFinal(): string {
    if (pagamento === "Misto") return compostoEditado?.ok ? compostoEditado.valor : pagamento;
    return pagamento;
  }

  function temDinheiro(pag: string): boolean {
    return /dinheiro/i.test(pag);
  }

  // Revalidação contra o total ATUAL, recalculado a cada mudança de item: um
  // pagamento misto que fechava na criação pode deixar de fechar aqui. O
  // servidor rejeita de qualquer forma (fonte da verdade), mas o cliente
  // precisa saber ANTES de tocar em salvar, e com a instrução do que ajustar.
  const erroPagamento =
    pagamento === "Misto"
      ? compostoEditado && !compostoEditado.ok
        ? compostoEditado.erro
        : null
      : !pagamentoAindaValido(pagamento, totalEstimado)
        ? "A divisão entre Pix e dinheiro não fecha com o total atual. Toque em “Misto” e ajuste os valores."
        : null;

  const podeSalvar =
    !carregando && !expirado && !salvando && (soPagamento || itens.length > 0) &&
    (soPagamento || tipoEntrega !== "delivery" || (bairro.trim() && rua.trim() && numeroEndereco.trim())) &&
    !erroPagamento &&
    (!temDinheiro(pagamentoFinal()) || (trocoOpcao === "nao" || troco.trim()));

  async function salvar() {
    if (!id || !token || !editSessionId || salvando) return;
    if (previaFicticia) {
      setSalvo({ total: totalEstimado });
      return;
    }
    setSalvando(true);
    setErroSalvar(null);
    try {
      const body = soPagamento ? {
        statusToken: token,
        editSessionId,
        revision,
        somentePagamento: true,
        pagamento: pagamentoFinal(),
        troco: temDinheiro(pagamentoFinal()) ? (trocoOpcao === "nao" ? "Sem troco" : troco.trim()) : undefined,
      } : {
        statusToken: token,
        editSessionId,
        revision,
        itens,
        tipoEntrega,
        bairro: tipoEntrega === "delivery" ? bairro : undefined,
        rua: tipoEntrega === "delivery" ? rua : undefined,
        numero: tipoEntrega === "delivery" ? numeroEndereco : undefined,
        referencia: tipoEntrega === "delivery" ? referencia : undefined,
        pagamento: pagamentoFinal(),
        troco: temDinheiro(pagamentoFinal()) ? (trocoOpcao === "nao" ? "Sem troco" : troco.trim()) : undefined,
        observacao: observacao.trim() || undefined,
      };
      const r = await fetch(`/api/pedido-app/${id}/editar/salvar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await r.json();
      if (!r.ok || !data.ok) {
        if (r.status === 410) {
          setErroFatal("O tempo para editar terminou. Seu pedido original foi mantido.");
        } else {
          setErroSalvar(data.error || "Não foi possível salvar as alterações.");
        }
        setSalvando(false);
        return;
      }
      setSalvo({ total: data.total });
      setSalvando(false);
    } catch {
      setErroSalvar("Erro de conexão. Tente novamente.");
      setSalvando(false);
    }
  }

  async function descartar() {
    if (!id || !token || !editSessionId || descartando) return;
    if (previaFicticia) {
      voltarParaAcompanhamento();
      return;
    }
    setDescartando(true);
    try {
      await fetch(`/api/pedido-app/${id}/editar/descartar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ statusToken: token, editSessionId }),
      });
    } catch {}
    setDescartando(false);
    voltarParaAcompanhamento();
  }

  // aposSalvar só é true vindo do check de salvo: é o que marca o selo
  // "Editado" no Recebido da prévia fictícia. Descartar, voltar e os
  // cards de erro chamam sem o marcador — nada foi editado ali. No
  // pedido real o selo vem da verdade do servidor (editStatus
  // "edited" via /api/pedido-status), nunca da URL.
  function voltarParaAcompanhamento(aposSalvar = false) {
    if (!id) return;
    if (previaFicticia) {
      // Editou só o pagamento no Preparando: volta para o Preparando,
      // não para o Recebido. Só o salvar marca pagamentoEditado=1:
      // é o que fica 2 segundos no Preparando e passa sozinho ao
      // Saiu para entrega. Descartar/voltar caem no Preparando sem
      // marcador e ficam ali — nada foi editado.
      if (soPagamento) {
        router.push(`/rastrear/exemplo-ficticio-preparando?token=exemplo-ficticio${aposSalvar ? "&pagamentoEditado=1" : ""}`);
        return;
      }
      router.push(`/rastrear/exemplo-ficticio-recebido?token=exemplo-ficticio${aposSalvar ? "&editado=1" : ""}`);
      return;
    }
    router.push(`/rastrear/${id}${token ? `?token=${encodeURIComponent(token)}` : ""}`);
  }

  if (carregando) {
    return (
      <div style={pageWrap}>
        <p style={{ color: "var(--foreground-secondary)", fontSize: 14, fontWeight: 700 }}>Carregando pedido…</p>
      </div>
    );
  }

  // Cards de fim da edição no padrão aprovado (Lucas, 2027-01-01):
  // erro = âmbar de pendente; tempo esgotado = vermelho de alerta.
  // Salvo não é card: a tela compacta no check verde do botão Salvar
  // e abre o Recebido (ver CSS .editar-salvar-btn abaixo).
  const fimCard = (veu: string): React.CSSProperties => ({
    ...cardStyle, width: "min(440px, 100%)", boxSizing: "border-box",
    padding: 18, borderRadius: 20,
    background: `color-mix(in srgb, ${veu} 6%, var(--surface))`,
  });
  const fimIcone = (cor: string, fundo: string): React.CSSProperties => ({
    width: 44, height: 44, flexShrink: 0, borderRadius: "50%", display: "grid", placeItems: "center",
    color: cor, background: fundo,
  });
  const fimTitulo = (cor: string): React.CSSProperties => ({
    fontSize: 22, fontWeight: 650, letterSpacing: "-.03em", lineHeight: 1.12, margin: 0, color: cor,
  });
  const fimTexto: React.CSSProperties = { fontSize: 14, color: "var(--foreground-secondary)", lineHeight: 1.5, margin: "6px 0 0" };
  const fimBotao: React.CSSProperties = { ...btnBase, ...primaryBtn, width: "100%", height: 52, borderRadius: 14, fontSize: 15.5, fontWeight: 800, marginTop: 14 };

  if (erroInicio) {
    return (
      <div style={pageWrap}>
        <div style={fimCard("#b96a00")}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}><div style={fimIcone("color-mix(in srgb, #f0a832 62%, var(--foreground))", "color-mix(in srgb, #f0a832 20%, transparent)")} aria-hidden><TriangleAlert size={22} strokeWidth={2} /></div><p style={fimTitulo("var(--foreground)")}>Não foi possível editar</p></div>
          <p style={fimTexto}>{erroInicio}</p>
          <button style={fimBotao} onClick={() => voltarParaAcompanhamento()}>Voltar ao acompanhamento</button>
        </div>
      </div>
    );
  }

  if (erroFatal) {
    return (
      <div style={pageWrap}>
        <div style={fimCard("var(--danger)")}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}><div style={fimIcone("var(--danger-text)", "color-mix(in srgb, var(--danger) 14%, transparent)")} aria-hidden><Clock size={22} strokeWidth={2} /></div><p style={fimTitulo("var(--foreground)")}>Tempo esgotado</p></div>
          <p style={fimTexto}>{erroFatal}</p>
          <button style={fimBotao} onClick={() => voltarParaAcompanhamento()}>Voltar ao acompanhamento</button>
        </div>
      </div>
    );
  }

  // Cronômetro rolando (Lucas, 2027-01-01): o tempo restante desce
  // segundo a segundo em m:ss, de bater o olho, em vez de só "X min".
  // A contagem já era por timestamp (editExpiresAt - Date.now(), no
  // efeito acima), então aba em segundo plano não atrasa o relógio:
  // ao voltar, o próximo tick já mostra o tempo certo.
  const segundosRestantes = tempoRestanteMs !== null ? Math.max(0, Math.ceil(tempoRestanteMs / 1000)) : 5 * 60;
  const cronometro = `${Math.floor(segundosRestantes / 60)}:${String(segundosRestantes % 60).padStart(2, "0")}`;
  const ultimoMinuto = !expirado && tempoRestanteMs !== null && segundosRestantes <= 60;
  // Cor do selo conta o tempo de bater o olho (Lucas, 2027-01-01):
  // verde calmo com tempo de sobra, âmbar de pendente na metade,
  // vermelho de alerta no último minuto (e expirado). Só a cor muda:
  // tamanho do selo e cronômetro ficam iguais, sem pulo de layout.
  const faseCronometro = expirado || segundosRestantes <= 60 ? "vermelho" : segundosRestantes <= 150 ? "ambar" : "verde";
  const corCronometro = faseCronometro === "verde" ? "var(--success-text)" : faseCronometro === "ambar" ? "var(--crono-ambar)" : "var(--danger-text)";
  const fundoCronometro = faseCronometro === "verde" ? "var(--success-surface)" : faseCronometro === "ambar" ? "color-mix(in srgb, var(--crono-ambar) 14%, var(--surface))" : "color-mix(in srgb, var(--danger) 16%, var(--surface))";
  const bordaCronometro = faseCronometro === "verde" ? "transparent" : faseCronometro === "ambar" ? "color-mix(in srgb, var(--crono-ambar) 45%, transparent)" : "var(--danger-border)";
  const opcao = (sel: boolean): React.CSSProperties => ({
    ...btnBase, width: "100%", height: 52, display: "flex", alignItems: "center", justifyContent: "space-between",
    padding: "0 16px", textAlign: "left",
    border: `1px solid ${sel ? "var(--primary)" : "var(--surface-secondary)"}`,
    background: sel ? "color-mix(in srgb, var(--primary) 12%, transparent)" : "transparent",
    color: "var(--foreground)", fontWeight: sel ? 750 : 600,
  });
  const selo = (sel: boolean) => (
    <span aria-hidden style={{ width: 22, height: 22, borderRadius: "50%", flexShrink: 0, display: "grid", placeItems: "center", fontSize: 12, fontWeight: 900, border: `1px solid ${sel ? "var(--primary)" : "var(--surface-secondary)"}`, background: sel ? "var(--primary)" : "transparent", color: "var(--primary-foreground)" }}>{sel ? "✓" : ""}</span>
  );
  const grupo = (titulo: string, ajuda: string, filhos: React.ReactNode) => (
    <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div>
        <p style={{ fontSize: 16.5, fontWeight: 750, margin: 0 }}>{titulo}</p>
        <p style={{ fontSize: 12.5, color: "var(--foreground-muted)", margin: "2px 0 0" }}>{ajuda}</p>
      </div>
      {filhos}
    </section>
  );

  return (
    <div data-salvo={salvo ? "true" : undefined} style={{ ...pageWrap, alignItems: "stretch", padding: "0 16px 132px" }}>
      {/* Mesma animação da tela de status: detalhe cresce para baixo e
          encolhe ao fechar, setinha gira para cima ao abrir. */}
      <style>{`
        .editar-item-seta{transition:transform .28s ease}
        .editar-item-seta[data-aberto="true"]{transform:rotate(180deg)}
        .editar-item-detalhe{display:grid;grid-template-rows:0fr;opacity:0;transition:grid-template-rows .28s ease,opacity .22s ease}
        .editar-item-detalhe[data-aberto="true"]{grid-template-rows:1fr;opacity:1}
        .editar-cronometro{--crono-ambar:#945600;transition:background-color .6s ease,color .6s ease,border-color .6s ease}
        :root[data-theme="dark"] .editar-cronometro{--crono-ambar:#f0a832}
        .editar-cronometro-urgente{animation:editar-cronometro-pulso 1.2s ease-in-out infinite alternate}
        @keyframes editar-cronometro-pulso{from{transform:scale(1)}to{transform:scale(1.035)}}
        @media (prefers-reduced-motion:reduce){.editar-item-seta,.editar-item-detalhe,.editar-cronometro{transition:none}.editar-cronometro-urgente{animation:none}}
        /* Salvar vira check (Lucas, 2027-01-01): ao salvar, tudo que
           está editando compacta para baixo, sumindo, o botão Salvar
           alterações encolhe até virar só um círculo verde com check
           (nasce no botão), desliza suave e elegante até o meio da
           tela, lá cresce e some, e depois abre o bilhete Recebido.
           Sem card. O deslize é calculado a partir do canto onde o
           botão mora: centro horizontal da tela (container de até
           480px) e centro vertical (barra de baixo com respiro de
           12px + metade dos 56px do check). Linha do tempo (2,35s):
           nasce no botão, desliza com desaceleração longa até o meio
           (~1,6s), respira, cresce até 1,9x apagando; a navegação
           entra aos 2,15s, no fim do sumiço, sem tela vazia. */
        .editar-conteudo{transition:transform .6s cubic-bezier(.2,.8,.2,1),opacity .45s ease,filter .45s ease;transform-origin:82% 100%}
        [data-salvo="true"] .editar-conteudo{transform:translateY(30px) scale(.86);opacity:0;filter:blur(2px);pointer-events:none}
        .editar-barra{transition:background-color .45s ease,border-color .45s ease}
        [data-salvo="true"] .editar-barra{background:transparent!important;border-top-color:transparent!important}
        .editar-descartar{transition:opacity .3s ease,transform .45s ease;white-space:nowrap}
        [data-salvo="true"] .editar-descartar{opacity:0;transform:translateX(-14px);pointer-events:none}
        .editar-salvar-btn{position:relative;overflow:hidden;will-change:transform,opacity;transition:width .6s cubic-bezier(.22,1,.36,1),border-radius .6s cubic-bezier(.22,1,.36,1),background-color .45s ease}
        [data-salvo="true"] .editar-salvar-btn{z-index:41;animation:editar-check-desliza 2.35s both}
        @keyframes editar-check-desliza{0%{transform:translate(0,0) scale(1);opacity:1;box-shadow:0 0 0 rgba(0,0,0,0)}21%{transform:translate(0,0) scale(1);opacity:1;box-shadow:0 10px 28px color-mix(in srgb,var(--success) 32%,transparent);animation-timing-function:cubic-bezier(.22,1,.36,1)}68%{transform:translate(max(-212px,calc(44px - 50vw)),calc(-50vh + 40px + env(safe-area-inset-bottom))) scale(1);opacity:1;box-shadow:0 14px 36px color-mix(in srgb,var(--success) 30%,transparent);animation-timing-function:cubic-bezier(.4,0,.2,1)}80%{transform:translate(max(-212px,calc(44px - 50vw)),calc(-50vh + 40px + env(safe-area-inset-bottom))) scale(1.12);opacity:1;box-shadow:0 18px 44px color-mix(in srgb,var(--success) 22%,transparent)}100%{transform:translate(max(-212px,calc(44px - 50vw)),calc(-50vh + 40px + env(safe-area-inset-bottom))) scale(1.9);opacity:0;box-shadow:0 24px 60px color-mix(in srgb,var(--success) 0%,transparent)}}
        .editar-salvar-texto{display:inline-block;transition:opacity .25s ease,transform .35s ease}
        [data-salvo="true"] .editar-salvar-texto{opacity:0;transform:translateY(8px) scale(.92)}
        .editar-salvar-check{position:absolute;inset:0;display:grid;place-items:center;opacity:0;transform:scale(.4) rotate(-12deg);transition:opacity .25s ease .25s,transform .55s cubic-bezier(.22,1,.36,1) .25s}
        [data-salvo="true"] .editar-salvar-check{opacity:1;transform:scale(1) rotate(0deg);animation:editar-check-pop .55s cubic-bezier(.22,1,.36,1) .25s both}
        @keyframes editar-check-pop{0%{transform:scale(.4) rotate(-12deg)}60%{transform:scale(1.04) rotate(0deg)}100%{transform:scale(1) rotate(0deg)}}
        @media (prefers-reduced-motion:reduce){.editar-conteudo,.editar-barra,.editar-descartar,.editar-salvar-btn,.editar-salvar-texto,.editar-salvar-check{transition:none}[data-salvo="true"] .editar-salvar-btn{animation:none;transform:translate(max(-212px,calc(44px - 50vw)),calc(-50vh + 40px + env(safe-area-inset-bottom))) scale(1);opacity:1}[data-salvo="true"] .editar-salvar-check{animation:none}}
        /* Pagamento no padrão aprovado (Lucas, 2027-01-01): mesmo
           ícone desenhado e mesma cor do cardápio/bilhete — Pix
           verde-água, dinheiro verde escuro, cartão âmbar, misto
           metade/metade. A cor mora só no ícone e no fundo suave
           dele; selecionado continua no contorno fino universal. */
        .editar-pagamento{--pag-pix:#079b8d;--pag-dinheiro:#1e7a3c;--pag-cartao:#cf7d00}
        :root[data-theme="dark"] .editar-pagamento{--pag-pix:#25c2b2;--pag-dinheiro:#4cc96f;--pag-cartao:#f0a832}
      `}</style>
      <div className="editar-conteudo" aria-hidden={salvo ? true : undefined} style={{ maxWidth: 480, width: "100%", margin: "0 auto", display: "flex", flexDirection: "column", gap: 28 }}>
        {/* Topo fixo (Lucas, 2027-01-01), mesmo padrão sticky do
            cardápio (.header-min): voltar, título e cronômetro sempre
            à vista enquanto o meio rola. Fundo sólido da página para
            o conteúdo não vazar por baixo; sem sombra/borda, igual ao
            padrão aprovado. zIndex abaixo da barra de baixo e dos
            modais. A margem negativa compensa o respiro lateral da
            página e mantém o espaço até o primeiro grupo. */}
        <header className="editar-topo" style={{ position: "sticky", top: 0, zIndex: 30, background: "var(--background)", padding: "calc(20px + env(safe-area-inset-top)) 16px 12px", margin: "0 -16px -12px" }}>
          <button onClick={() => voltarParaAcompanhamento()} aria-label="Voltar" style={{ width: 40, height: 40, borderRadius: "50%", border: "none", background: "var(--surface-secondary)", color: "var(--foreground)", fontSize: 20, cursor: "pointer", display: "grid", placeItems: "center" }}>←</button>
          <p style={{ fontSize: 22, fontWeight: 650, letterSpacing: "-.03em", lineHeight: 1.12, margin: "20px 0 0", whiteSpace: "nowrap" }}>{soPagamento ? "Editar pagamento" : "Editar pedido"}{numero != null ? ` #${numero}` : ""}</p>
          {/* Cronômetro rolando: número tabular (largura não pula) e
              com peso, sem competir com o título. Verde calmo,
              âmbar na metade, vermelho e pulso suave no último
              minuto, sem assustar. Leitor de
              tela não ouve cada segundo (aria-live desligado e o
              relógio visual escondido dele); só os marcos — último
              minuto e tempo esgotado — são anunciados uma vez. */}
          <p aria-live="off" data-fase={faseCronometro} className={ultimoMinuto ? "editar-cronometro editar-cronometro-urgente" : "editar-cronometro"} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 700, color: corCronometro, background: fundoCronometro, border: `1px solid ${bordaCronometro}`, borderRadius: 999, padding: "6px 12px", margin: "10px 0 0", whiteSpace: "nowrap" }}>
            <Clock aria-hidden size={14} strokeWidth={2.2} style={{ flexShrink: 0 }} />
            <span aria-hidden>
              {expirado ? "O tempo para editar terminou." : <>Você tem <span style={{ fontSize: 13.5, fontWeight: 850, fontVariantNumeric: "tabular-nums" }}>{cronometro}</span> para editar</>}
            </span>
            <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>
              {expirado ? "O tempo para editar terminou." : "Você tem poucos minutos para editar o pedido."}
            </span>
          </p>
          {ultimoMinuto && <span role="status" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>Falta menos de um minuto para editar.</span>}
          {expirado && <span role="status" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>O tempo para editar terminou.</span>}
        </header>

        {!soPagamento && grupo("O que você pediu", "Toque em − ou + para mudar a quantidade.", (
          <div style={cardStyle}>
            {itens.length === 0 && <p style={{ fontSize: 13, color: "var(--foreground-secondary)", margin: 0 }}>Nenhum item — adicione ao menos um item para salvar.</p>}
            {itens.map((it, i) => {
              const linhasDetalhe = linhasDoDetalhe(it.detail);
              const aberto = detalhesAbertos.has(i);
              return (
              <div key={i} style={{ padding: i > 0 ? "14px 0 0" : 0, marginTop: i > 0 ? 14 : 0, borderTop: i > 0 ? "1px solid var(--surface-secondary)" : "none" }}>
                {/* Setinha depois do valor, no canto direito (Lucas,
                    2027-01-01): nome, valor e setinha nessa ordem.
                    Item sem detalhe reserva o mesmo espaço da setinha
                    para os valores ficarem alinhados na mesma coluna. */}
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  {linhasDetalhe.length > 0 ? (
                    <button type="button" aria-expanded={aberto} aria-controls={`editar-item-detalhe-${i}`} aria-label={`${aberto ? "Fechar" : "Ver"} detalhes de ${it.name}`} onClick={() => setDetalhesAbertos((anteriores) => { const proximos = new Set(anteriores); if (proximos.has(i)) proximos.delete(i); else proximos.add(i); return proximos; })} style={{ flex: 1, minWidth: 0, minHeight: 48, padding: "8px 0", boxSizing: "border-box", display: "flex", alignItems: "center", gap: 10, textAlign: "left", border: "none", background: "transparent", color: "inherit", font: "inherit", cursor: "pointer", WebkitTapHighlightColor: "transparent" }}>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 15.5, fontWeight: 750, lineHeight: 1.3 }}>{it.qty}× {it.name}</span>
                      <span style={{ fontSize: 15, fontWeight: 750, whiteSpace: "nowrap", flexShrink: 0 }}>{money(it.price * it.qty)}</span>
                      <span className="editar-item-seta" data-aberto={aberto || undefined} aria-hidden style={{ display: "grid", placeItems: "center", width: 30, height: 30, flexShrink: 0, borderRadius: "50%", background: "color-mix(in srgb, var(--foreground) 8%, transparent)", color: "var(--foreground-secondary)" }}>
                        <ChevronDown size={18} strokeWidth={2.4} />
                      </span>
                    </button>
                  ) : (
                    <div style={{ flex: 1, minWidth: 0, minHeight: 48, padding: "8px 0", boxSizing: "border-box", display: "flex", alignItems: "center", gap: 10 }}>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 15.5, fontWeight: 750, lineHeight: 1.3 }}>{it.qty}× {it.name}</span>
                      <span style={{ fontSize: 15, fontWeight: 750, whiteSpace: "nowrap", flexShrink: 0 }}>{money(it.price * it.qty)}</span>
                      <span aria-hidden style={{ width: 30, height: 30, flexShrink: 0 }} />
                    </div>
                  )}
                </div>
                {linhasDetalhe.length > 0 && (
                  <div id={`editar-item-detalhe-${i}`} className="editar-item-detalhe" data-aberto={aberto || undefined} aria-hidden={!aberto}>
                    <div style={{ overflow: "hidden", minHeight: 0 }}>
                      {linhasDetalhe.map((detalhe, j) => (
                        <span key={j} style={{ display: "block", paddingBottom: j === linhasDetalhe.length - 1 ? 12 : 8 }}>
                          <span style={{ display: "block", fontSize: 14, fontWeight: 700, lineHeight: 1.3, color: "var(--foreground)" }}>{detalhe.titulo}</span>
                          {detalhe.ingredientes && <span style={{ display: "block", marginTop: 2, paddingInlineStart: 12, fontSize: 12.5, fontWeight: 400, lineHeight: 1.4, color: "color-mix(in srgb, var(--foreground-muted) 75%, var(--brand-text))" }}>{detalhe.ingredientes}</span>}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 10 }}>
                  {/* Remover em pílula maior, selo opaco ocupando todo o
                      espaço até o contador, mesma cor em toda a pílula
                      (Lucas, 2027-01-01). Altura igual à do contador. */}
                  <button type="button" aria-label={`Remover ${it.name}`} onClick={() => removerItem(i)} style={{ flex: 1, minWidth: 0, height: 48, marginRight: 12, border: "none", borderRadius: 999, background: "color-mix(in srgb, var(--danger) 14%, var(--surface))", color: "var(--danger)", fontSize: 14, fontWeight: 750, cursor: "pointer", WebkitTapHighlightColor: "transparent" }}>Remover</button>
                  <div style={{ display: "flex", alignItems: "center", gap: 4, background: "var(--surface-secondary)", borderRadius: 999, padding: 4 }}>
                    <button style={qtyBtn} onClick={() => atualizarQty(i, -1)} aria-label="Diminuir">−</button>
                    <span style={{ fontSize: 15, fontWeight: 800, minWidth: 22, textAlign: "center" }}>{it.qty}</span>
                    <button style={qtyBtn} onClick={() => atualizarQty(i, 1)} aria-label="Aumentar">+</button>
                  </div>
                </div>
              </div>
              );
            })}
            <button style={{ ...btnBase, width: "100%", height: 48, marginTop: 16, border: "1px dashed var(--surface-secondary)", background: "transparent", color: "var(--foreground-secondary)", fontWeight: 650 }} onClick={() => setAddModalAberto(true)}>
              + Adicionar item
            </button>
          </div>
        ))}

        {!soPagamento && grupo("Como prefere receber?", "Escolha uma opção.", (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {(["delivery", "retirada", "dine_in"] as const).map((t) => {
              const sel = tipoEntrega === t;
              // Ícones de receber (Lucas, 2027-01-01): mesmos ícones do
              // cardápio — moto na entrega, loja no buscar, talheres no
              // consumo no local — na mesma caixinha 38px e altura 64px
              // do pagamento, nome 15px e linha curta do cardápio.
              // Receber não tem cor de identidade: ícone neutro, fundo
              // suave; selecionado continua no contorno fino universal.
              const metas: Record<TipoEntrega, { rotulo: string; ajuda: string; icone: React.ReactNode }> = {
                delivery: { rotulo: "Entrega", ajuda: "Levamos até você", icone: <Bike size={22} aria-hidden="true" /> },
                retirada: { rotulo: "Buscar na loja", ajuda: "Sem taxa de entrega", icone: <Store size={22} aria-hidden="true" /> },
                dine_in: { rotulo: "Consumo no local", ajuda: "Comer aqui na pizzaria", icone: <UtensilsCrossed size={22} aria-hidden="true" /> },
              };
              const meta = metas[t];
              return (
                <button key={t} type="button" data-receber={t} onClick={() => setTipoEntrega(t)} aria-pressed={tipoEntrega === t} style={{ ...opcao(sel), height: 64, padding: "11px 14px", justifyContent: "flex-start", gap: 12, background: sel ? "color-mix(in srgb, var(--primary) 12%, transparent)" : "color-mix(in srgb, var(--foreground) 2%, transparent)", border: `1px solid ${sel ? "var(--primary)" : "color-mix(in srgb, var(--foreground) 9%, transparent)"}` }}>
                  <span aria-hidden style={{ width: 38, height: 38, flexShrink: 0, display: "grid", placeItems: "center", borderRadius: 12, color: sel ? "var(--foreground)" : "var(--foreground-secondary)", background: `color-mix(in srgb, var(--foreground) ${sel ? 10 : 6}%, transparent)` }}>{meta.icone}</span>
                  <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontSize: 15, fontWeight: sel ? 750 : 600, letterSpacing: "-.01em", lineHeight: 1.25 }}>{meta.rotulo}</span>
                    <span style={{ fontSize: 12.5, fontWeight: 400, color: "var(--foreground-muted)", lineHeight: 1.35 }}>{meta.ajuda}</span>
                  </span>
                  {selo(sel)}
                </button>
              );
            })}
            {tipoEntrega === "delivery" && (
              <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: 12, marginTop: 4 }}>
                <label style={rotulo}>Bairro
                  <select value={bairro} onChange={(e) => setBairro(e.target.value)} style={inputStyle}>
                    <option value="">Selecione o bairro</option>
                    {neighborhoods.map((b, i) => <option key={i} value={b.name}>{b.name} — {money(b.fee)}</option>)}
                  </select>
                </label>
                <div style={{ display: "flex", gap: 8 }}>
                  <label style={{ ...rotulo, flex: 3 }}>Rua<input style={inputStyle} placeholder="Rua" value={rua} onChange={(e) => setRua(e.target.value)} /></label>
                  <label style={{ ...rotulo, flex: 1 }}>Número<input style={inputStyle} placeholder="Nº" value={numeroEndereco} onChange={(e) => setNumeroEndereco(e.target.value)} /></label>
                </div>
                <label style={rotulo}>Complemento / referência<input style={inputStyle} placeholder="Ex.: casa azul" value={referencia} onChange={(e) => setReferencia(e.target.value)} /></label>
              </div>
            )}
          </div>
        ))}

        {grupo("Pagamento", "Escolha como vai pagar.", (
          <div className="editar-pagamento" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {["Pix", "Dinheiro", "Cartao", "Misto"].map((p) => {
              const sel = pagamento === p || (p === "Misto" && !!extrairPagamentoComposto(pagamento));
              // Mesmo padrão das opções do cardápio: ícone desenhado
              // na cor da forma, caixinha 38px com fundo suave, nome
              // 15px e linha curta explicando; só o selecionado ganha
              // peso (750) e fundo do ícone mais forte. Altura 64px
              // igual nas quatro: nada pula ao trocar.
              const metas: Record<string, { rotulo: string; ajuda: string; cor: string; fundo: string; icone: React.ReactNode }> = {
                Pix: { rotulo: "Pix", ajuda: "A loja confirma o Pix.", cor: "var(--pag-pix)", fundo: `color-mix(in srgb, var(--pag-pix) ${sel ? 20 : 12}%, transparent)`, icone: <IconePix size={22} /> },
                Dinheiro: { rotulo: "Dinheiro ao receber", ajuda: "Escolha se precisa de troco.", cor: "var(--pag-dinheiro)", fundo: `color-mix(in srgb, var(--pag-dinheiro) ${sel ? 20 : 12}%, transparent)`, icone: <IconeDinheiro size={22} /> },
                Cartao: { rotulo: "Cartão ao receber", ajuda: "Pague na maquininha.", cor: "var(--pag-cartao)", fundo: `color-mix(in srgb, var(--pag-cartao) ${sel ? 22 : 14}%, transparent)`, icone: <IconeCartao size={22} /> },
                Misto: { rotulo: "Pagamento misto", ajuda: "Parte no Pix, parte em dinheiro.", cor: "var(--foreground)", fundo: `linear-gradient(90deg, color-mix(in srgb, var(--pag-pix) ${sel ? 22 : 14}%, transparent) 50%, color-mix(in srgb, var(--pag-dinheiro) ${sel ? 22 : 14}%, transparent) 50%)`, icone: (<span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}><span style={{ display: "inline-flex", color: "var(--pag-pix)" }}><IconePix size={16} /></span><span style={{ display: "inline-flex", color: "var(--pag-dinheiro)" }}><IconeDinheiro size={17} /></span></span>) },
              };
              const meta = metas[p]!;
              return (
                <button key={p} type="button" data-pagamento={p.toLowerCase()} onClick={() => setPagamento(p)} aria-pressed={sel} style={{ ...opcao(sel), height: 64, padding: "11px 14px", justifyContent: "flex-start", gap: 12, background: sel ? "color-mix(in srgb, var(--primary) 12%, transparent)" : "color-mix(in srgb, var(--foreground) 2%, transparent)", border: `1px solid ${sel ? "var(--primary)" : "color-mix(in srgb, var(--foreground) 9%, transparent)"}` }}>
                  <span aria-hidden style={{ width: 38, height: 38, flexShrink: 0, display: "grid", placeItems: "center", borderRadius: 12, color: meta.cor, background: meta.fundo }}>{meta.icone}</span>
                  <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontSize: 15, fontWeight: sel ? 750 : 600, letterSpacing: "-.01em", lineHeight: 1.25 }}>{meta.rotulo}</span>
                    <span style={{ fontSize: 12.5, fontWeight: 400, color: "var(--foreground-muted)", lineHeight: 1.35 }}>{meta.ajuda}</span>
                  </span>
                  {selo(sel)}
                </button>
              );
            })}
            {pagamento === "Misto" && (
              <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                <label style={{ ...rotulo, flex: 1 }}><span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><span aria-hidden style={{ display: "inline-flex", color: "var(--pag-pix)" }}><IconePix size={18} /></span>Valor no Pix</span><input style={inputStyle} placeholder="0,00" value={mistoPix} onChange={(e) => setMistoPix(e.target.value)} inputMode="decimal" /></label>
                <label style={{ ...rotulo, flex: 1 }}><span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><span aria-hidden style={{ display: "inline-flex", color: "var(--pag-dinheiro)" }}><IconeDinheiro size={18} /></span>Valor em dinheiro</span><input style={inputStyle} placeholder="0,00" value={mistoDinheiro} onChange={(e) => setMistoDinheiro(e.target.value)} inputMode="decimal" /></label>
              </div>
            )}
            {erroPagamento && <p role="status" aria-live="polite" style={{ fontSize: 12.5, fontWeight: 700, color: "var(--attention-text)", margin: 0 }}>{erroPagamento}</p>}
            {temDinheiro(pagamentoFinal()) && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
                <p style={{ fontSize: 13, fontWeight: 700, margin: 0 }}>Precisa de troco?</p>
                <div style={{ display: "flex", gap: 8 }}>
                  <button aria-pressed={trocoOpcao === "nao"} style={{ ...opcao(trocoOpcao === "nao"), flex: 1, justifyContent: "center" }} onClick={() => setTrocoOpcao("nao")}>Sem troco</button>
                  <button aria-pressed={trocoOpcao === "sim"} style={{ ...opcao(trocoOpcao === "sim"), flex: 1, justifyContent: "center" }} onClick={() => setTrocoOpcao("sim")}>Preciso</button>
                </div>
                {trocoOpcao === "sim" && <label style={rotulo}>Troco para quanto?<input style={inputStyle} placeholder="Ex.: 100,00" value={troco} onChange={(e) => setTroco(e.target.value)} inputMode="decimal" /></label>}
              </div>
            )}
          </div>
        ))}

        {soPagamento && (pagamento === "Pix" || pagamento === "Misto") && (
          <p role="status" style={{ margin: 0, padding: "12px 14px", borderRadius: 14, background: "color-mix(in srgb, #f0a832 14%, var(--surface))", border: "1px solid color-mix(in srgb, #f0a832 45%, transparent)", color: "var(--foreground)", fontSize: 13.5, lineHeight: 1.45 }}>
            <strong>{pagamento === "Misto" ? "Só falta pagar a parte do Pix." : "Só falta pagar o Pix."}</strong>{" "}
            <span style={{ color: "var(--foreground-secondary)" }}>Essa parte só confirma quando o Pix cair.</span>
          </p>
        )}

        {!soPagamento && grupo("Recado pra cozinha", "Opcional.", (
          <textarea style={{ ...inputStyle, height: "auto", minHeight: 64, padding: 12, resize: "vertical" }} value={observacao} onChange={(e) => setObservacao(e.target.value)} placeholder="Sem cebola, bem assada..." />
        ))}

        {!soPagamento && (
        <section style={cardStyle} aria-label="Resumo">
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--foreground-secondary)" }}><span>Subtotal</span><span>{money(subtotal)}</span></div>
          {taxa > 0 && <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--foreground-secondary)", marginTop: 6 }}><span>Taxa de entrega</span><span>{money(taxa)}</span></div>}
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 18, fontWeight: 800, marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--surface-secondary)" }}><span>Total</span><span>{money(totalEstimado)}</span></div>
          <p style={{ fontSize: 11.5, color: "var(--foreground-muted)", margin: "6px 0 0" }}>O valor final é recalculado pela loja ao salvar.</p>
        </section>
        )}

        {erroSalvar && (
          <div style={{ background: "var(--attention-surface)", border: "1px solid var(--attention-border)", borderRadius: 12, padding: "10px 12px" }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: "var(--attention-text)" }}>{erroSalvar}</span>
          </div>
        )}
      </div>

      <div className="editar-barra" style={{ position: "fixed", bottom: 0, left: 0, right: 0, zIndex: 40, background: "var(--surface)", borderTop: "1px solid var(--surface-secondary)", padding: "12px 16px calc(12px + env(safe-area-inset-bottom))" }}>
        <div style={{ maxWidth: 480, margin: "0 auto", display: "flex", alignItems: "center", gap: 12 }}>
          <button className="editar-descartar" style={{ border: "none", background: "transparent", color: "var(--foreground-muted)", fontSize: 13, fontWeight: 650, cursor: "pointer", padding: "12px 4px" }} onClick={() => setConfirmarDescarte(true)} disabled={descartando || !!salvo} tabIndex={salvo ? -1 : undefined} aria-hidden={salvo ? true : undefined}>
            Descartar alterações
          </button>
          <div style={{ flex: 1, display: "flex", justifyContent: "flex-end" }}>
            <button className="editar-salvar-btn" data-check={salvo ? "true" : undefined} aria-label={salvo ? "Alterações salvas" : undefined} style={{ ...btnBase, width: salvo ? 56 : "100%", height: 56, borderRadius: salvo ? 999 : 16, border: "none", background: salvo ? "var(--success)" : "var(--primary)", color: salvo ? "#ffffff" : "var(--primary-foreground)", fontWeight: 800, opacity: podeSalvar || salvo ? 1 : 0.5 }} disabled={!podeSalvar || !!salvo} onClick={salvar}>
              <span className="editar-salvar-texto" aria-hidden={salvo ? true : undefined}>{salvando ? "Salvando…" : "Salvar alterações"}</span>
              <span className="editar-salvar-check" aria-hidden><Check size={28} strokeWidth={3} /></span>
            </button>
          </div>
        </div>
        {salvo && <span role="status" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>Alterações salvas. Abrindo seu pedido.</span>}
      </div>

      {confirmarDescarte && (
        <div style={overlayStyle}>
          <div className="editar-modal-caixa" style={{ ...cardStyle, maxWidth: 340, width: "100%" }}>
            <p style={{ fontSize: 17, fontWeight: 800, margin: 0 }}>Descartar as mudanças?</p>
            <p style={{ fontSize: 13, color: "var(--foreground-secondary)", margin: "8px 0 16px" }}>Seu pedido original será mantido.</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button style={{ ...btnBase, ...primaryBtn }} onClick={() => setConfirmarDescarte(false)}>Continuar editando</button>
              <button style={{ ...btnBase, border: "none", background: "transparent", color: "var(--danger)" }} onClick={descartar} disabled={descartando}>{descartando ? "Descartando…" : "Descartar alterações"}</button>
            </div>
          </div>
        </div>
      )}

      {addModalAberto && menu && (
        <AdicionarItemModal
          menu={menu}
          onFechar={() => setAddModalAberto(false)}
          onAdicionar={(item) => { setItens((prev) => [...prev, item]); setAddModalAberto(false); }}
        />
      )}
    </div>
  );
}

const pageWrap: React.CSSProperties = {
  minHeight: "100dvh",
  background: "var(--background)",
  color: "var(--foreground)",
  fontFamily: "Archivo, sans-serif",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 20,
};
const cardStyle: React.CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--surface-secondary)",
  borderRadius: 20,
  padding: 16,
};
const rotulo: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 6, fontSize: 12.5, fontWeight: 700, color: "var(--foreground-secondary)" };
const inputStyle: React.CSSProperties = { height: 52, borderRadius: 14, border: "1px solid var(--surface-secondary)", background: "var(--background)", color: "var(--foreground)", padding: "0 12px", fontSize: 14, width: "100%", boxSizing: "border-box" };
const qtyBtn: React.CSSProperties = { width: 40, height: 40, borderRadius: "50%", border: "none", background: "var(--surface)", color: "var(--foreground)", fontSize: 18, fontWeight: 800, cursor: "pointer" };
const primaryBtn: React.CSSProperties = { border: "none", background: "var(--primary)", color: "var(--primary-foreground)" };
const overlayStyle: React.CSSProperties = { position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 20 };

// Mesmo cardápio e mesmo cálculo que o servidor usa ao salvar: as opções e os
// preços vêm do catálogo oficial (menu.pizzaCatalog / menu.catalog) e o item
// segue com os IDs. As listas antigas (menu.saltyFlavors, menu.lanches...) não
// entram aqui: têm nomes e preços que o cardápio da loja não usa mais.
type AbaAdicionar = "pizza" | "lanche" | "macarronada" | "bebida" | "suco" | "calzone";

function produtosDaAba(catalog: NonNullable<MenuType["catalog"]>, aba: AbaAdicionar): SimpleCatalogProduct[] {
  const lista = aba === "lanche" ? [...catalog.hamburgueres, ...catalog.lanches, ...catalog.pastelForno]
    : aba === "macarronada" ? catalog.macarronadas
    : aba === "bebida" ? catalog.bebidas
    : aba === "suco" ? [...catalog.sucos, ...catalog.vitaminas]
    : aba === "calzone" ? catalog.calzone
    : [];
  return lista.filter((p) => p.available);
}

function AdicionarItemModal({ menu, onFechar, onAdicionar }: { menu: MenuType; onFechar: () => void; onAdicionar: (item: ItemApp) => void }) {
  const { pizzaCatalog, catalog } = menu;
  const [aba, setAba] = useState<AbaAdicionar>("pizza");
  const [size, setSize] = useState<string>("P");
  const [f1, setF1] = useState<string | null>(null);
  const [f2, setF2] = useState<string | null>(null);
  const [border, setBorder] = useState<string | null>(null);
  const [produtoSel, setProdutoSel] = useState<string | null>(null);
  // ESC/armadilha de foco: o modal de adicionar item só fechava clicando fora.
  const modalRef = useDialogA11y(true, onFechar);

  const tamanho = pizzaCatalog?.sizes.find((s) => s.code === size);
  const sabores = (pizzaCatalog?.flavors ?? []).filter((f) => f.available && !!tamanho && f.pricesBySizeCode[tamanho.code] !== undefined);
  // Mini nunca leva borda (regra do cardápio oficial).
  const bordas = size === "MINI" ? [] : (pizzaCatalog?.borders ?? []).filter((b) => b.available);

  // Mesma regra do Cardápio Público, literalmente a mesma função
  // (@/lib/pizzaSabores): até 2 sabores, tocar num sabor já escolhido
  // desmarca, e com o limite atingido o 3º toque não muda nada (antes esta
  // tela tinha uma cópia própria que, no 3º toque, apagava OS DOIS sabores e
  // ficava só com o novo).
  function pickFlavor(f: string) {
    const next = nextFlavorSelection({ f1, f2 }, f, false);
    setF1(next.f1);
    setF2(next.f2);
  }

  // Nem todo sabor existe em todo tamanho (ex.: especiais na Mini): ao trocar
  // de tamanho, sai da escolha o que não vale mais.
  function escolherTamanho(code: string) {
    const serve = (nome: string | null) => !!nome && !!pizzaCatalog?.flavors.some((f) => f.name === nome && f.pricesBySizeCode[code as PizzaSizeCode] !== undefined);
    const mantidos = [f1, f2].filter(serve);
    setSize(code);
    setF1(mantidos[0] ?? null);
    setF2(mantidos[1] ?? null);
    if (code === "MINI") setBorder(null);
  }

  // Nome, detalhe e preço saem do mesmo resolvedor do servidor.
  function montarPizza(): ItemApp | null {
    if (!pizzaCatalog || !tamanho || !f1) return null;
    const flavorIds = [f1, f2].flatMap((nome) => sabores.find((f) => f.name === nome)?.id ?? []);
    const borderId = bordas.find((b) => b.label === border)?.id;
    if (flavorIds.length !== (f2 ? 2 : 1) || (border && !borderId)) return null;
    const pizzaSelection = { sizeId: tamanho.id, flavorIds, ...(borderId ? { borderId } : {}) };
    const resolvido = resolverItemComSelecaoEstruturada({ kind: "pizza", name: "", price: 0, qty: 1, pizzaSelection }, pizzaCatalog);
    return resolvido.ok ? { ...resolvido.item, pizzaSelection } : null;
  }
  const pizzaPronta = montarPizza();

  function montarSimples(simpleSelection: NonNullable<ItemApp["simpleSelection"]>): ItemApp | null {
    if (!catalog) return null;
    const resolvido = resolverItemComSelecaoSimplesEstruturada({ kind: "simple", name: "", price: 0, qty: 1, simpleSelection }, catalog);
    return resolvido.ok ? { ...resolvido.item, simpleSelection } : null;
  }

  // Escolhas que o produto exige (tamanho, sabor ou leite); vazio = direto.
  function opcoesDoProduto(p: SimpleCatalogProduct): { chave: string; rotulo: string; item: ItemApp }[] {
    const opcoes = p.strategy === "size" ? (p.sizes ?? []).map((s) => ({ chave: s.id, rotulo: `Tamanho ${s.code}`, item: montarSimples({ productId: p.id, sizeId: s.id }) }))
      : p.strategy === "milk" ? (["sem", "com"] as const).map((milk) => ({ chave: milk, rotulo: milk === "com" ? "Com leite" : "Sem leite", item: montarSimples({ productId: p.id, milk }) }))
      : p.strategy === "single_flavor" || p.strategy === "flavor_priced" ? (p.flavors ?? []).filter((f) => f.available).map((f) => ({ chave: f.id, rotulo: f.name, item: montarSimples({ productId: p.id, flavorId: f.id }) }))
      : [];
    return opcoes.flatMap((o) => (o.item ? [{ ...o, item: o.item }] : []));
  }

  const produtos = catalog ? produtosDaAba(catalog, aba) : [];
  // Um produto só na aba (Calzone) já abre nas opções dele.
  const produtoAberto = produtos.find((p) => p.id === produtoSel) ?? (produtos.length === 1 && produtos[0].strategy !== "fixed" ? produtos[0] : undefined);
  // Mesmo desenho das opções da tela (Lucas, 2027-01-01): linha de 52px,
  // contorno fino no selecionado e selo redondo à direita.
  const linha = (sel = false): React.CSSProperties => ({
    ...btnBase, width: "100%", height: "auto", minHeight: 52, padding: "8px 14px", display: "flex", alignItems: "center", gap: 12, textAlign: "left",
    fontSize: 15, fontWeight: sel ? 750 : 600, color: "var(--foreground)",
    border: `1px solid ${sel ? "var(--primary)" : "color-mix(in srgb, var(--foreground) 9%, transparent)"}`,
    background: sel ? "color-mix(in srgb, var(--primary) 12%, transparent)" : "color-mix(in srgb, var(--foreground) 2%, transparent)",
  });
  const pilula = (sel: boolean): React.CSSProperties => ({
    ...btnBase, flexShrink: 0, padding: "0 16px", borderRadius: 999, whiteSpace: "nowrap", fontWeight: sel ? 750 : 600, color: "var(--foreground)",
    border: `1px solid ${sel ? "var(--primary)" : "transparent"}`,
    background: sel ? "color-mix(in srgb, var(--primary) 12%, transparent)" : "var(--surface-secondary)",
  });
  const marca = (sel: boolean) => (
    <span aria-hidden style={{ width: 22, height: 22, borderRadius: "50%", flexShrink: 0, display: "grid", placeItems: "center", border: `1px solid ${sel ? "var(--primary)" : "var(--surface-secondary)"}`, background: sel ? "var(--primary)" : "transparent", color: "var(--primary-foreground)" }}>{sel && <Check size={14} strokeWidth={3} />}</span>
  );
  const nome: React.CSSProperties = { flex: 1, minWidth: 0, lineHeight: 1.3 };
  const valor: React.CSSProperties = { whiteSpace: "nowrap", fontWeight: 750 };
  const redondo: React.CSSProperties = { width: 40, height: 40, flexShrink: 0, borderRadius: "50%", border: "none", background: "var(--surface-secondary)", color: "var(--foreground)", display: "grid", placeItems: "center", cursor: "pointer" };
  const secao = (titulo: string, ajuda: string, filhos: React.ReactNode) => (
    <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div>
        <p style={{ fontSize: 16.5, fontWeight: 750, margin: 0 }}>{titulo}</p>
        {ajuda && <p style={{ fontSize: 12.5, color: "var(--foreground-muted)", margin: "2px 0 0" }}>{ajuda}</p>}
      </div>
      {filhos}
    </section>
  );
  const ajudaProduto = !produtoAberto ? "" : produtoAberto.strategy === "size" ? "Escolha o tamanho." : produtoAberto.strategy === "milk" ? "Com ou sem leite?" : "Escolha 1 sabor.";

  return (
    <div className="editar-adicionar-fundo" onClick={onFechar}>
      {/* Celular: folha que sobe de baixo; computador: caixa no centro. Topo
          e botão ficam fixos e só o meio rola. */}
      <style>{`
        .editar-adicionar-fundo{position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.6);display:flex;align-items:flex-end;justify-content:center}
        .editar-adicionar{width:100%;max-width:480px;height:88dvh;box-sizing:border-box;display:flex;flex-direction:column;overflow:hidden;background:var(--surface);color:var(--foreground);border-radius:24px 24px 0 0;animation:editar-adicionar-sobe .28s cubic-bezier(.22,1,.36,1)}
        .editar-adicionar-rolagem{display:flex;gap:8px;overflow-x:auto;margin:0 -16px;padding:2px 16px;scrollbar-width:none}
        .editar-adicionar-rolagem::-webkit-scrollbar{display:none}
        @keyframes editar-adicionar-sobe{from{transform:translateY(24px);opacity:0}to{transform:none;opacity:1}}
        @media (min-width:640px){.editar-adicionar-fundo{align-items:center;padding:20px}.editar-adicionar{height:min(760px,88dvh);border-radius:24px}.editar-adicionar-rolagem{flex-wrap:wrap}}
        @media (prefers-reduced-motion:reduce){.editar-adicionar{animation:none}}
      `}</style>
      <div ref={modalRef} className="editar-adicionar" role="dialog" aria-modal="true" aria-label="Adicionar item ao pedido" onClick={(e) => e.stopPropagation()}>
        <div style={{ padding: "18px 16px 12px", borderBottom: "1px solid var(--surface-secondary)" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 14 }}>
            <p style={{ fontSize: 22, fontWeight: 650, letterSpacing: "-.03em", lineHeight: 1.12, margin: 0 }}>Adicionar item</p>
            <button type="button" aria-label="Fechar" onClick={onFechar} style={redondo}><X size={20} aria-hidden /></button>
          </div>
          <div className="editar-adicionar-rolagem">
            {([
              ["pizza", "Pizza"],
              ["lanche", "Lanches"],
              ["macarronada", "Macarronada"],
              ["bebida", "Bebidas"],
              ["suco", "Sucos"],
              ["calzone", "Calzone"],
            ] as const).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={aba === k} onClick={() => { setAba(k); setProdutoSel(null); }} style={pilula(aba === k)}>{label}</button>
            ))}
          </div>
        </div>

        <div key={`${aba}-${produtoAberto?.id ?? ""}`} style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", padding: "18px 16px 24px", display: "flex", flexDirection: "column", gap: 24 }}>
          {(!pizzaCatalog || !catalog) && <p role="status" style={{ fontSize: 14, color: "var(--foreground-secondary)", margin: 0 }}>Carregando o cardápio…</p>}

          {aba === "pizza" && pizzaCatalog && (
            <>
              {secao("Tamanho", "", (
                <div className="editar-adicionar-rolagem">
                  {pizzaCatalog.sizes.map((s) => (
                    <button key={s.id} type="button" aria-pressed={size === s.code} onClick={() => escolherTamanho(s.code)} style={pilula(size === s.code)}>{s.label}</button>
                  ))}
                </div>
              ))}
              {bordas.length > 0 && tamanho && secao("Borda", "Opcional.", (
                <div className="editar-adicionar-rolagem">
                  <button type="button" aria-pressed={!border} onClick={() => setBorder(null)} style={pilula(!border)}>Sem borda</button>
                  {bordas.map((b) => (
                    <button key={b.id} type="button" aria-pressed={border === b.label} onClick={() => setBorder(b.label)} style={pilula(border === b.label)}>
                      {b.label} + {money(b.pricesBySizeCode[tamanho.code as Exclude<PizzaSizeCode, "MINI">] / 100)}
                    </button>
                  ))}
                </div>
              ))}
              {tamanho && secao("Sabor", "Escolha 1 ou 2 sabores.", (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {sabores.map((f) => {
                    const sel = f1 === f.name || f2 === f.name;
                    return (
                      <button key={f.id} type="button" aria-pressed={sel} onClick={() => pickFlavor(f.name)} style={linha(sel)}>
                        <span style={nome}>{f.name}</span>
                        <span style={valor}>{money((f.pricesBySizeCode[tamanho.code] ?? 0) / 100)}</span>
                        {marca(sel)}
                      </button>
                    );
                  })}
                </div>
              ))}
            </>
          )}

          {aba !== "pizza" && catalog && !produtoAberto && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {produtos.length === 0 && <p style={{ fontSize: 14, color: "var(--foreground-secondary)", margin: 0 }}>Nada disponível aqui agora.</p>}
              {produtos.map((p) => {
                const direto = p.strategy === "fixed";
                return (
                  <button key={p.id} type="button" style={linha()} onClick={() => {
                    if (!direto) { setProdutoSel(p.id); return; }
                    const item = montarSimples({ productId: p.id });
                    if (item) onAdicionar(item);
                  }}>
                    <span style={nome}>{p.name}</span>
                    {direto ? <><span style={valor}>{money(p.priceCents / 100)}</span><Plus size={20} aria-hidden /></> : <ChevronRight size={20} aria-hidden />}
                  </button>
                );
              })}
            </div>
          )}

          {aba !== "pizza" && produtoAberto && secao(produtoAberto.name, ajudaProduto, (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {opcoesDoProduto(produtoAberto).map((o) => (
                <button key={o.chave} type="button" style={linha()} onClick={() => onAdicionar(o.item)}>
                  <span style={nome}>{o.rotulo}</span><span style={valor}>{money(o.item.price)}</span><Plus size={20} aria-hidden />
                </button>
              ))}
              {produtos.length > 1 && <button type="button" style={{ ...btnBase, border: "none", background: "transparent", color: "var(--foreground-secondary)" }} onClick={() => setProdutoSel(null)}>Ver outros produtos</button>}
            </div>
          ))}
        </div>

        {aba === "pizza" && pizzaCatalog && (
          <div style={{ padding: "12px 16px calc(12px + env(safe-area-inset-bottom))", borderTop: "1px solid var(--surface-secondary)" }}>
            <button type="button" style={{ ...btnBase, ...primaryBtn, width: "100%", height: 56, borderRadius: 16, fontSize: 15.5, opacity: pizzaPronta ? 1 : 0.5 }} disabled={!pizzaPronta} onClick={() => { if (pizzaPronta) onAdicionar(pizzaPronta); }}>
              {pizzaPronta ? `Adicionar pizza · ${money(pizzaPronta.price)}` : "Escolha o sabor"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
