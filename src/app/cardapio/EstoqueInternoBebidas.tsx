"use client";

import { useRef, useState, type FormEvent } from "react";
import { ArteBebidaSemCadastro } from "./ArteBebidaSemCadastro";

const API = "/api/cardapio/estoque-interno-bebidas";
type ItemInterno = { id: string; nome: string };

function ContagemBebida({ item, salvo, onSalvar }: {
  item: ItemInterno;
  salvo: number | undefined;
  onSalvar: (id: string, quantidade: number) => Promise<void>;
}) {
  const [rascunho, setRascunho] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const emCurso = useRef(false);
  const valor = rascunho ?? (salvo === undefined ? "" : String(salvo));

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (emCurso.current || !/^\d+$/.test(valor)) return;
    emCurso.current = true;
    setSalvando(true);
    setErro("");
    try {
      await onSalvar(item.id, Number(valor));
      setRascunho(null);
    } catch {
      setErro("Não deu para salvar. Tente de novo.");
    } finally {
      emCurso.current = false;
      setSalvando(false);
    }
  }

  return (
    <li style={{ borderTop: "1px solid var(--border)", padding: "10px 0", display: "grid", gap: 4 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <ArteBebidaSemCadastro varianteId={item.id} />
        <div style={{ display: "grid", gap: 2 }}>
          <strong>{item.nome}</strong>
          <span aria-live="polite" style={{ color: "var(--foreground-secondary)", fontSize: 13 }}>
            {salvo === undefined ? "Ainda não contado" : salvo === 0 ? "Sem estoque · 0 unidades" : `${salvo} ${salvo === 1 ? "unidade" : "unidades"} em estoque`}
          </span>
        </div>
      </div>
      <form onSubmit={enviar} style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <input type="number" min={0} max={100000} step={1} required inputMode="numeric" placeholder="Unidades"
          aria-label={`Unidades de ${item.nome}`} disabled={salvando} value={valor}
          onChange={evento => { setRascunho(evento.target.value); setErro(""); }}
          style={{ width: 110, minHeight: 44, borderRadius: 8, padding: "0 8px", color: "var(--foreground)", background: "var(--surface)", border: "1px solid var(--border)" }} />
        <button type="submit" disabled={salvando || valor === "" || Number(valor) === salvo}
          style={{ minHeight: 44, padding: "0 12px", borderRadius: 8, border: "1px solid var(--border)", color: "var(--foreground)", background: "var(--surface-secondary)" }}>
          {salvando ? "Salvando…" : "Salvar contagem"}
        </button>
      </form>
      {erro && <p role="alert">{erro}</p>}
    </li>
  );
}

export function EstoqueInternoBebidas({ itens }: { itens: ItemInterno[] }) {
  const [quantidades, setQuantidades] = useState<Record<string, number> | null>(null);
  const [erro, setErro] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const lendo = useRef(false);

  async function carregar() {
    if (lendo.current) return;
    lendo.current = true;
    setCarregando(true);
    setErro(false);
    try {
      const r = await fetch(API, { cache: "no-store" });
      const x = await r.json();
      if (!r.ok || !x?.ok || !x.quantidades || typeof x.quantidades !== "object") throw Error();
      setQuantidades(x.quantidades);
    } catch { setErro(true); }
    finally { lendo.current = false; setCarregando(false); }
  }

  async function salvar(id: string, quantidade: number) {
    const r = await fetch(API, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, quantidade }) });
    const x = await r.json();
    if (!r.ok || !x?.ok || x.id !== id || x.quantidade !== quantidade) throw Error();
    setQuantidades(prev => ({ ...prev, [id]: quantidade }));
  }

  return (
    <details className="cbGridFull" onToggle={evento => {
      if (evento.currentTarget.open && quantidades === null && !erro) void carregar();
    }}>
      <summary>Controle interno de bebidas · {itens.length}</summary>
      <p>Conte o que tem na loja. Salvar aqui não coloca a bebida à venda.</p>
      {carregando && <p role="status">Carregando contagens…</p>}
      {erro && <p role="alert">Não deu para carregar. <button type="button" onClick={() => void carregar()}>Tentar novamente</button></p>}
      {quantidades && <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {itens.map(item => <ContagemBebida key={item.id} item={item} salvo={quantidades[item.id]} onSalvar={salvar} />)}
      </ul>}
    </details>
  );
}
