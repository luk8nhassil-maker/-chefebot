"use client";

import { useState, type CSSProperties, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Barras, Bloco, border, botao, dataHora, Detalhes, Faixa, hora, lista, muted, Numeros, Painel, SemDados, TelaSimples, texto } from "@/components/TelaSimples";
import { resumirJornada, type RespostaJornada } from "@/lib/resumoJornadaCliente";

const campo: CSSProperties = { boxSizing: "border-box", width: "100%", minHeight: 48, padding: "0 14px", borderRadius: 12, border, background: "var(--background)", color: "var(--foreground)", fontFamily: "inherit", fontSize: 16 };
const rotulo: CSSProperties = { display: "grid", gap: 6, fontSize: 14, fontWeight: 700 };

const MOTIVO: Record<number, string> = {
  400: "Confira o telefone: precisa do DDD e do número.",
  401: "Entre de novo com o login Dev.",
  404: "O registro das visitas está desligado.",
};

/** Nomes dos produtos, para não mostrar código. Sem eles a tela funciona igual. */
async function lerNomesProdutos(): Promise<Map<string, string>> {
  const nomes = new Map<string, string>();
  try {
    const menu = await fetch("/api/cardapio").then(r => r.ok ? r.json() : null);
    for (const lista of [menu?.pizzaCatalog?.flavors, ...Object.values(menu?.catalog ?? {})]) {
      if (Array.isArray(lista)) for (const p of lista) if (typeof p?.id === "string" && typeof p?.name === "string") nomes.set(p.id, p.name);
    }
  } catch { /* segue sem os nomes */ }
  return nomes;
}

export default function MonitoramentoUsuarios() {
  const [telefone, setTelefone] = useState("");
  const [periodo, setPeriodo] = useState(30);
  const [dados, setDados] = useState<{ resposta: RespostaJornada; produtos: Map<string, string> } | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function consultar(e: FormEvent) {
    e.preventDefault(); setCarregando(true); setErro(null); setDados(null);
    try {
      const [response, produtos] = await Promise.all([
        fetch("/api/dev/comportamento/cliente", {
          method: "POST", headers: { "Content-Type": "application/json" },
          cache: "no-store", body: JSON.stringify({ telefone, periodo }),
        }),
        lerNomesProdutos(),
      ]);
      const resposta = await response.json().catch(() => null);
      if (!response.ok || !resposta?.ok) setErro(MOTIVO[response.status] ?? "O sistema não respondeu. Tente de novo.");
      else setDados({ resposta: resposta as RespostaJornada, produtos });
    } catch {
      setErro("Confira a internet deste aparelho.");
    } finally { setCarregando(false); }
  }

  const r = dados && resumirJornada(dados.resposta, dados.produtos);
  return <TelaSimples nome="Jornada dos usuários" pergunta="O que este cliente fez no site? Até onde ele chegou?">
    <form onSubmit={consultar} style={{ border, background: "var(--surface)", borderRadius: 16, padding: 18, marginBottom: 18, display: "flex", flexWrap: "wrap", alignItems: "end", gap: 12 }}>
      <label style={{ ...rotulo, flex: "1 1 220px" }}>Telefone do cliente
        <input value={telefone} onChange={e => setTelefone(e.target.value)} type="tel" autoComplete="off" inputMode="tel" required maxLength={24} placeholder="DDD + número" style={campo} />
      </label>
      <label style={{ ...rotulo, flex: "0 1 170px" }}>Procurar nos últimos
        <select value={periodo} onChange={e => setPeriodo(Number(e.target.value))} style={campo}>
          {[7, 30, 60, 90].map(d => <option key={d} value={d}>{d} dias</option>)}
        </select>
      </label>
      <button disabled={carregando} style={{ ...botao, minHeight: 48, flex: "1 1 150px", border: "none", background: "var(--primary)", color: "var(--primary-foreground)", fontSize: 16, cursor: carregando ? "wait" : "pointer" }}>{carregando ? "Procurando…" : "Ver o que fez"}</button>
    </form>

    {erro && <SemDados erro={erro} />}
    {r && <>
      <Faixa rotulo="Resumo do cliente" nivel={r.nivel} titulo={r.titulo} acao={r.frase}>
        {r.ultima && <div style={{ padding: "12px 16px 8px", background: "var(--surface)" }}>
          <p style={{ ...texto, marginBottom: 6 }}>Última visita: <strong style={{ color: "var(--foreground)" }}>{dataHora(r.ultima.inicio)}. {r.ultima.etapa}.</strong></p>
          <Numeros linhas={r.numeros} />
        </div>}
      </Faixa>

      {r.ultima && <Painel nome="Passo a passo de cada visita">
        {r.incompleto && <p role="status" style={{ ...texto, color: "var(--attention-text)", fontWeight: 700, marginBottom: 8 }}>Este cliente tem registros demais. Aqui só aparece uma parte: escolha menos dias.</p>}
        {r.visitas.map((v, n) => <details key={v.id} open={n === 0} style={{ borderTop: n ? border : "none" }}>
          <summary style={{ cursor: "pointer", padding: "12px 0", fontSize: 15, lineHeight: 1.45 }}>
            <strong>{dataHora(v.inicio)}</strong> <span style={{ color: muted }}>{v.etapa}{v.falhas > 0 && (v.pediu ? ", depois de um erro" : ", deu erro")}</span>
          </summary>
          <ol style={{ ...lista, paddingBottom: 12 }}>
            {v.passos.map(p => <li key={p.id} style={{ display: "grid", gridTemplateColumns: "52px minmax(0, 1fr)", gap: 10, padding: "5px 0", fontSize: 14, lineHeight: 1.45 }}>
              <time style={{ color: muted, fontVariantNumeric: "tabular-nums" }}>{hora(p.em)}</time>
              <span style={p.erro ? { color: "var(--danger-text)", fontWeight: 700 } : p.pedido ? { color: "var(--success-text)", fontWeight: 700 } : undefined}>
                {p.erro && <AlertTriangle size={15} aria-hidden="true" style={{ display: "inline", verticalAlign: "-2px", marginRight: 5 }} />}
                {p.pedido && <CheckCircle2 size={15} aria-hidden="true" style={{ display: "inline", verticalAlign: "-2px", marginRight: 5 }} />}
                {p.texto}{p.vezes > 1 && <span style={{ color: muted }}> ({p.vezes} vezes)</span>}
              </span>
            </li>)}
          </ol>
        </details>)}
      </Painel>}

      <Painel nome="Quando costuma comprar">
        <p style={{ margin: "0 0 4px", fontSize: 15, fontWeight: 700 }}>{r.costume.titulo}</p>
        <p style={texto}>{r.costume.texto}{r.costume.certeza && ` ${r.costume.certeza}`}</p>
      </Painel>

      <Detalhes>
        <Bloco nome="O que esta tela mostra">
          <p style={texto}>Só aparece o que o site conseguiu guardar. Se uma ação não está aqui, não quer dizer que o cliente não fez: a internet ou o celular podem ter atrapalhado. Pedido feito direto na conversa do WhatsApp não conta como visita. O telefone serve só para achar o cliente. Nome e endereço não aparecem.</p>
        </Bloco>
        {r.ultima && <Bloco nome="Outros números">
          <Numeros linhas={r.outros} />
          <p style={{ ...texto, marginTop: 6 }}>Tempo usando o site: {r.tempo}. {r.volta} {r.repetido}</p>
        </Bloco>}
        {r.costume.meses && <Bloco nome="Pedidos por época do mês"><Barras linhas={r.costume.meses} /></Bloco>}
      </Detalhes>
    </>}
  </TelaSimples>;
}
