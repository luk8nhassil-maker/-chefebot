"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, Archive, Pencil, Plus, RotateCcw, X } from "lucide-react";
import { useDialogA11y } from "@/components/useDialogA11y";
import { menuIllustration } from "../menuIllustrations";
import { MAX_PRECO_BEBIDA, type AcaoBebidaComercial, type BebidaComercial } from "@/lib/catalog/bebidasComerciais";
import "./bebidasComerciais.css";

type Lista = { revisao: string; bebidas: BebidaComercial[] };
type Editor = { acao: "cadastrar" } | { acao: "preco" | "arquivar" | "reativar"; item: BebidaComercial };
const endpoint = "/api/cardapio/bebidas-comerciais";
const reais = (centavos: number) => (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function parsePreco(raw: string): number | undefined {
  const valor = raw.trim();
  if (!/^\d{1,4}(?:[,.]\d{1,2})?$/.test(valor)) return;
  const [ini, resto] = valor.replace(",", ".").split(".");
  const total = Number(ini) * 100 + Number((resto ?? "").padEnd(2, "0"));
  if (total >= 1 && total <= MAX_PRECO_BEBIDA) return total;
}

export default function BebidasComerciaisPage() {
  const [lista, setLista] = useState<Lista | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [erroLeitura, setErroLeitura] = useState("");
  const [aviso, setAviso] = useState("");
  const [editando, setEditando] = useState<Editor | null>(null);
  const [nome, setNome] = useState("");
  const [preco, setPreco] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const emVoo = useRef(false);
  const abriuAtalho = useRef(false);

  useEffect(() => {
    const abort = new AbortController();
    async function carregar() {
      try {
        const r = await fetch(endpoint, { cache: "no-store", signal: abort.signal });
        const d = await r.json();
        if (abort.signal.aborted) return;
        if (!r.ok || !d.ok || !Array.isArray(d.bebidas)) {
          setErroLeitura(d.erro || "Não consegui abrir o catálogo de bebidas.");
          return;
        }
        setLista(d);
        setErroLeitura("");
        if (!abriuAtalho.current) {
          abriuAtalho.current = true;
          const id = new URLSearchParams(window.location.search).get("editar");
          const item = d.bebidas.find((bebida: BebidaComercial) => bebida.id === id);
          if (id && item) {
            setPreco((item.priceCents / 100).toFixed(2).replace(".", ","));
            setEditando({ acao: "preco", item });
          }
        }
      } catch {
        if (!abort.signal.aborted) setErroLeitura("Não consegui abrir o catálogo. Confira a conexão.");
      }
    }
    void carregar();
    return () => abort.abort();
  }, [tentativa]);

  function fechar() {
    if (!emVoo.current) setEditando(null);
  }
  const modal = useDialogA11y(!!editando, fechar);
  function abrir(e: Editor) {
    setAviso("");
    setErro("");
    setNome("");
    setPreco(e.acao === "preco" ? (e.item.priceCents / 100).toFixed(2).replace(".", ",") : "");
    setEditando(e);
  }

  async function salvar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (!editando || !lista || emVoo.current) return;
    setErro("");
    const priceCents = parsePreco(preco);
    let acao: AcaoBebidaComercial;
    if (editando.acao === "cadastrar" || editando.acao === "preco") {
      if (!priceCents) return setErro("Informe um preço entre R$ 0,01 e R$ 1.000,00.");
      if (editando.acao === "cadastrar" && !nome.trim()) return setErro("Digite o nome da bebida.");
      acao = editando.acao === "cadastrar" ? { acao: "cadastrar", name: nome.trim(), priceCents }
        : { acao: "preco", id: editando.item.id, priceCents };
    } else acao = { acao: editando.acao, id: editando.item.id };
    emVoo.current = true;
    setSalvando(true);
    try {
      const r = await fetch(endpoint, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...acao, revisao: lista.revisao }) });
      const d = await r.json();
      if (!r.ok || !d.ok || !Array.isArray(d.bebidas)) return setErro(d.erro || "Não consegui salvar a alteração.");
      setLista(d);
      setAviso("Alteração registrada no cardápio.");
      setEditando(null);
    } catch {
      setErro("Não consegui confirmar. Recarregue a lista antes de tentar novamente.");
    } finally {
      emVoo.current = false;
      setSalvando(false);
    }
  }

  const titulo = editando?.acao === "cadastrar" ? "Cadastrar bebida" : editando?.acao === "preco" ? "Editar preço" : editando?.acao === "arquivar" ? "Arquivar bebida" : "Reativar bebida";
  return <main className="cb-bebidas-comercial">
    <header>
      <Link href="/cardapio" className="cb-estoque-acao cb-estoque-link"><ArrowLeft size={16} aria-hidden="true" /> Cardápio</Link>
      {lista && <button type="button" className="cb-estoque-acao cb-estoque-link" data-tom="primario" onClick={() => abrir({ acao: "cadastrar" })}><Plus size={17} aria-hidden="true" /> Nova bebida</button>}
    </header>
    <h1>Cadastro oficial de bebidas</h1>
    <p>O preço atualizado vale para novos pedidos. Pedidos já registrados não mudam automaticamente.</p>
    {erroLeitura && <div role="alert"><p>{erroLeitura}</p><button type="button" className="cb-estoque-acao" onClick={() => setTentativa(t => t + 1)}>Tentar novamente</button></div>}
    {aviso && <p role="status">{aviso}</p>}
    {!lista && !erroLeitura && <p role="status">Carregando bebidas…</p>}
    {lista && <ul className="cb-bebidas-comercial-lista">
      {lista.bebidas.map(item => <li key={item.id} className="cb-estoque-card" data-esgotado={item.arquivada}>
        <Image className="cb-estoque-art" src={menuIllustration(item.id) ?? "/cardapio/ilustracoes/bebidas/bebida.webp"} alt="" width={52} height={52} loading="lazy" unoptimized />
        <div className="cb-estoque-copy"><h2 className="cb-estoque-name">{item.name}</h2><p className="cb-estoque-meta">{reais(item.priceCents)}</p>
          {item.arquivada && <span className="cb-estoque-selo">Arquivada</span>}
        </div>
        <div className="cb-bebidas-comercial-acoes">
          <button type="button" className="cb-estoque-editar" aria-label={`Editar preço de ${item.name}`} onClick={() => abrir({ acao: "preco", item })}><Pencil size={17} aria-hidden="true" /></button>
          {item.origem === "cadastrada" && <button type="button" className="cb-estoque-editar" aria-label={`${item.arquivada ? "Reativar" : "Arquivar"} ${item.name}`} onClick={() => abrir({ acao: item.arquivada ? "reativar" : "arquivar", item })}>{item.arquivada ? <RotateCcw size={17} aria-hidden="true" /> : <Archive size={17} aria-hidden="true" />}</button>}
        </div>
      </li>)}
    </ul>}
    {editando && <div className="cb-estoque-modal-fundo">
      <div ref={modal} tabIndex={-1} className="cb-estoque-modal" role="dialog" aria-modal="true" aria-labelledby="cb-bebidas-editar">
        <div className="cb-estoque-modal-topo"><h2 id="cb-bebidas-editar">{titulo}</h2><button type="button" className="cb-estoque-fechar" aria-label="Fechar" onClick={fechar} disabled={salvando}><X size={20} aria-hidden="true" /></button></div>
        {editando.acao !== "cadastrar" && <p>{editando.item.name}</p>}
        <form className="cb-estoque-form" onSubmit={salvar}>
          {editando.acao === "cadastrar" && <><label htmlFor="cb-bebida-nome">Nome da bebida</label><input id="cb-bebida-nome" value={nome} maxLength={70} onChange={e => setNome(e.target.value)} required disabled={salvando} /><p>Inclua o tamanho no nome. Por enquanto, o nome fica fixo depois do cadastro.</p></>}
          {(editando.acao === "cadastrar" || editando.acao === "preco") && <><label htmlFor="cb-bebida-preco">Preço (R$)</label><input id="cb-bebida-preco" inputMode="decimal" value={preco} maxLength={7} onChange={e => setPreco(e.target.value)} required disabled={salvando} /></>}
          {editando.acao === "arquivar" && <p>Retira dos próximos pedidos. O histórico e os pedidos já confirmados ficam guardados.</p>}
          {erro && <p className="cb-estoque-erro" role="alert">{erro}</p>}
          <footer>
            <button type="button" className="cb-estoque-acao" disabled={salvando} onClick={fechar}>Cancelar</button>
            <button type="submit" className="cb-estoque-acao" data-tom={editando.acao === "arquivar" ? "erro" : "primario"} disabled={salvando}>{salvando ? "Salvando…" : editando.acao === "arquivar" ? "Confirmar arquivamento" : "Salvar"}</button>
          </footer>
        </form>
      </div>
    </div>}
  </main>;
}
