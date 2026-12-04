"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  camposRegra, camposEndereco, cenariosNfce, configuracaoVazia, enderecoVazio, regraVazia,
  type AmbienteNfce, type ConfiguracaoNfce, type CenarioNfce, type EnderecoNfce,
  type NotaNfceResumo, type PedidoNfceResumo, type RegraNfce,
} from "@/lib/fiscal/nfce/modelo";

type Painel = {
  configuracao: ConfiguracaoNfce; revisao: string;
  emitente: { nome: string; uf: string } | null;
  segredosSalvos: { a1: boolean; homologacao: boolean; producao: boolean };
  faltas: { homologacao: string[]; producao: string[] };
  homologada: boolean; ativa: boolean; podeAtivar: boolean; transmissaoDisponivel: boolean;
  pedidos: PedidoNfceResumo[]; pedidoFicticio: string;
  historico: Array<NotaNfceResumo & { pedido: string; cenario?: CenarioNfce }>;
};
type Resposta = Partial<Painel> & { ok?: boolean; error?: string; nota?: NotaNfceResumo };
const api = "/api/fiscal/nfce";
const botao = "rounded-lg border border-[var(--border)] px-4 py-2 font-semibold hover:bg-[var(--background)] disabled:opacity-50";
const input = "w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2";
const grid = "grid gap-3 sm:grid-cols-2";
const tituloAmbiente = { simulacao: "Simulação", homologacao: "Homologação", producao: "Produção" };
const rotuloCenario: Record<CenarioNfce, string> = {
  autorizar: "Autorização simulada", rejeitar: "Rejeição simulada",
  sem_resposta: "Envio sem resposta", reenvio: "Chave ausente antes do reenvio",
};
const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

async function requisitar(url = api, dados?: object): Promise<Resposta> {
  const r = await fetch(url, dados ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(dados), cache: "no-store",
  } : { cache: "no-store" });
  const json: Resposta = await r.json().catch(() => ({}));
  if (!r.ok || !json.ok) throw new Error(json.error ?? "Área fiscal indisponível.");
  return json;
}

function Caixa({ titulo, children }: { titulo: string; children: ReactNode }) {
  return <section className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
    <h2 className="font-bold">{titulo}</h2>
    {children}
  </section>;
}

function CamposEndereco({ valor, onChange, prefixo }: {
  valor: EnderecoNfce; onChange: (v: EnderecoNfce) => void; prefixo: string;
}) {
  return <div className={grid}>{camposEndereco.map(([k, label]) => <label key={k} className="grid gap-1 text-sm">
    {prefixo} {label}
    <input className={input} value={valor[k]} onChange={e => onChange({ ...valor, [k]: e.target.value })} />
  </label>)}</div>;
}

function lerBase64(arquivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Não foi possível ler o A1."));
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.readAsDataURL(arquivo);
  });
}

export default function PainelNfce({ homologacaoLocal }: { homologacaoLocal: boolean }) {
  const [painel, setPainel] = useState<Painel>();
  const [config, setConfig] = useState(configuracaoVazia);
  const [ambiente, setAmbiente] = useState<AmbienteNfce>(homologacaoLocal ? "homologacao" : "simulacao");
  const [cenario, setCenario] = useState<CenarioNfce>("autorizar");
  const [pedido, setPedido] = useState("");
  const [entrega, setEntrega] = useState(enderecoVazio);
  const [cpf, setCpf] = useState("");
  const [retiradaPresencial, setRetiradaPresencial] = useState(false);
  const [produto, setProduto] = useState("");
  const [nota, setNota] = useState<NotaNfceResumo>();
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [confirmacao, setConfirmacao] = useState("");

  const carregar = useCallback(async () => {
    const p = await requisitar() as Painel;
    setPainel(p);
    setConfig(p.configuracao);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { void carregar().catch(e => setErro(e.message)); }, 0);
    return () => clearTimeout(timer);
  }, [carregar]);

  const selecionado = painel?.pedidos.find(p => p.id === pedido);
  const produtos = [...new Map((painel?.pedidos ?? []).flatMap(p => p.produtos).map(p => [p.codigo, p])).values()];
  const id = ambiente === "simulacao" ? painel?.pedidoFicticio : pedido;
  const urlNota = api + "?" + new URLSearchParams({ ambiente, pedido: id ?? "", cenario }).toString();
  const podeTransmitir = ambiente === "simulacao" || (painel?.transmissaoDisponivel &&
    (ambiente === "homologacao" ? !painel.faltas.homologacao.length : painel.ativa));
  const podeEnviar = podeTransmitir && (ambiente === "simulacao" || !!selecionado) &&
    (selecionado?.modalidade !== "retirada" || retiradaPresencial || ambiente === "simulacao");
  const temArtefato = nota?.estado === "simulada" || nota?.estado === "autorizada";
  const regra = config.regras[produto] ?? regraVazia;

  async function executar(operacao: () => Promise<void>) {
    setOcupado(true);
    setErro("");
    setMensagem("");
    try { await operacao(); }
    catch (e) { setErro(e instanceof Error ? e.message : "Falha na operação fiscal."); }
    finally { setOcupado(false); }
  }

  function configurar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formulario = e.currentTarget;
    const dados = new FormData(formulario);
    const file = dados.get("a1");
    void executar(async () => {
      if (file instanceof File && file.size > 75_000) throw new Error("O arquivo A1 deve ter até 75 KB.");
      const pfx = file instanceof File && file.size ? await lerBase64(file) : "";
      await requisitar(api, { acao: "configurar", configuracao: config, revisao: painel?.revisao, credenciais: {
        pfx, senha: dados.get("senha"), homologacao: dados.get("csc-homologacao"), producao: dados.get("csc-producao"),
      } });
      for (const name of ["a1", "senha", "csc-homologacao", "csc-producao"]) {
        const field = formulario.elements.namedItem(name);
        if (field instanceof HTMLInputElement) field.value = "";
      }
      await carregar();
      setMensagem("Configuração salva.");
    });
  }

  function acaoNota(acao: "emitir" | "consultar" | "reenviar") {
    void executar(async () => {
      const r = await requisitar(api, { acao, ambiente, pedido: id, cenario, retiradaPresencial,
        ...(ambiente !== "simulacao" && selecionado?.modalidade === "delivery" ? { entrega: { cpf, endereco: entrega } } : {}),
      });
      setNota(r.nota);
      if (r.nota) {
        const atualizado = await requisitar() as Painel;
        const homologou = r.nota.ambiente === "homologacao" && r.nota.estado === "autorizada";
        setPainel({ ...atualizado, revisao: homologou ? atualizado.revisao : painel?.revisao ?? atualizado.revisao });
      }
    });
  }

  function ativar(desligar: boolean) {
    void executar(async () => {
      await requisitar(api, { acao: desligar ? "desativar" : "ativar", confirmacao });
      setConfirmacao("");
      await carregar();
      setMensagem(desligar ? "Emissão real desligada." : "Emissão manual em produção liberada.");
    });
  }

  function editarRegra(k: keyof RegraNfce, v: string) {
    setConfig({ ...config, regras: { ...config.regras, [produto]: { ...regra, [k]: v } } });
  }

  return <div className="grid gap-4">
    <div aria-live="polite">
      {erro ? <p role="alert" className="rounded-lg border border-red-500 p-3">{erro}</p> : null}
      {mensagem ? <p role="status">{mensagem}</p> : null}
      {!painel && !erro ? <p>Carregando configuração fiscal…</p> : null}
    </div>
    {painel ? <>
      {homologacaoLocal ? <p className="rounded-lg border border-[var(--border)] p-3">
        Homologação da SEFAZ · um pedido fictício, sem consumidor identificado. Produção bloqueada.
      </p> : null}
      <Caixa titulo="Emitente e situação">
        <p>{painel.emitente ? painel.emitente.nome + " — " + painel.emitente.uf : "Cadastre o emitente para começar."}</p>
        <Link href="/configuracoes/nota-fiscal/dados" className="w-fit text-sm font-semibold underline">Editar dados do emitente e abrir formulário do contador</Link>
        <p><strong>{painel.ativa ? "Emissão real liberada para uso manual" : "Emissão real bloqueada"}</strong></p>
        <p>{painel.homologada ? "Homologação autorizada pela SEFAZ para esta configuração." : "Aguardando autorização em homologação."}</p>
        {(["homologacao", "producao"] as const).filter(a => !homologacaoLocal || a === "homologacao").map(a => <div key={a} className="text-sm">
          <strong>{tituloAmbiente[a]}</strong>
          {painel.faltas[a].length ? <ul className="list-disc pl-5">{painel.faltas[a].map(f => <li key={f}>{f}</li>)}</ul>
            : <p>Dados básicos preenchidos.</p>}
        </div>)}
      </Caixa>
      <form onSubmit={configurar} className="grid gap-4">
        <fieldset disabled={ocupado} className="grid gap-4">
          <Caixa titulo="Operação fiscal">
            <label className="grid gap-1 text-sm">Natureza da operação
              <input className={input} value={config.natureza} maxLength={60}
                onChange={e => setConfig({ ...config, natureza: e.target.value })} />
            </label>
          </Caixa>
          <Caixa titulo="Séries, certificado e CSC">
            <div className={grid}>
              <label className="grid gap-1 text-sm">Arquivo de certificado A1 (.pfx ou .p12)
                <input className={input} type="file" name="a1" accept=".pfx,.p12" />
                {painel.segredosSalvos.a1 ? <span>Certificado salvo. Informe outro arquivo apenas para substituir.</span> : null}
              </label>
              <label className="grid gap-1 text-sm">Senha do A1
                <input className={input} name="senha" type="password" autoComplete="new-password" />
              </label>
            </div>
            {(["homologacao", "producao"] as const).filter(a => !homologacaoLocal || a === "homologacao").map(a => <div key={a} className="grid gap-2 border-t border-[var(--border)] pt-2">
              <h3 className="font-semibold">{tituloAmbiente[a]}</h3>
              <div className={grid}>
                <label className="grid gap-1 text-sm">{tituloAmbiente[a]} · Versão do QR Code
                  <select className={input} value={config.series[a].qrVersao}
                    onChange={e => setConfig({ ...config, series: { ...config.series,
                      [a]: { ...config.series[a], qrVersao: e.target.value as "2" | "3" },
                    } })}>
                    <option value="3">Versão 3</option><option value="2">Versão 2 com CSC</option>
                  </select>
                </label>
                {([["serie", "Série"], ["inicio", "Número inicial"], ["cscId", "ID do CSC"]] as const).map(([k, label]) => <label key={k} className="grid gap-1 text-sm">
                  {tituloAmbiente[a]} · {label}
                  <input className={input} inputMode="numeric" value={config.series[a][k]} onChange={e => setConfig({
                    ...config, series: { ...config.series, [a]: { ...config.series[a], [k]: e.target.value } },
                  })} />
                </label>)}
                <label className="grid gap-1 text-sm">{tituloAmbiente[a]} · CSC
                  <input className={input} type="password" name={"csc-" + a} autoComplete="new-password" />
                  {painel.segredosSalvos[a] ? <span>CSC salvo.</span> : null}
                </label>
              </div>
            </div>)}
          </Caixa>
          <Caixa titulo="Regras fiscais dos produtos">
            <p className="text-sm">Preencha conforme a contabilidade. Esta versão atende regras compatíveis com Simples Nacional e identifica os itens pelos pedidos com valores oficiais.</p>
            <label className="grid gap-1 text-sm">Produto ou configuração do pedido
              <select className={input} value={produto} onChange={e => setProduto(e.target.value)}>
                <option value="">Selecione um produto</option>
                {produtos.map(p => <option key={p.codigo} value={p.codigo}>{p.nome + (p.precisaRegra ? " · fiscal pendente" : "")}</option>)}
              </select>
            </label>
            {produto ? <div className={grid}>{camposRegra.map(([k, label]) => <label key={k} className="grid gap-1 text-sm">
              {label}<input className={input} value={regra[k]} onChange={e => editarRegra(k, e.target.value)} />
            </label>)}</div> : null}
          </Caixa>
          <div><button className={botao} type="submit">Salvar configuração fiscal</button></div>
        </fieldset>
      </form>
      <Caixa titulo="Emitir ou consultar uma nota">
        <fieldset disabled={ocupado} className="grid gap-3">
          {homologacaoLocal ? <p>Ambiente de homologação</p> : <label className="grid gap-1 text-sm">Ambiente
            <select className={input} value={ambiente} onChange={e => { setAmbiente(e.target.value as AmbienteNfce); setNota(undefined); }}>
              <option value="simulacao">Simulação · pedido fictício</option>
              <option value="homologacao">Homologação · SEFAZ</option>
              <option value="producao">Produção · nota real</option>
            </select>
          </label>}
          {ambiente === "simulacao" ? <label className="grid gap-1 text-sm">Cenário de teste
            <select className={input} value={cenario} onChange={e => { setCenario(e.target.value as CenarioNfce); setNota(undefined); }}>
              {cenariosNfce.map(c => <option value={c} key={c}>{rotuloCenario[c]}</option>)}
            </select>
          </label> : <>
            <label className="grid gap-1 text-sm">Pedido
              <select className={input} value={pedido} onChange={e => {
                setPedido(e.target.value); setNota(undefined); setEntrega(enderecoVazio); setCpf(""); setRetiradaPresencial(false);
              }}>
                <option value="">Selecione um pedido</option>
                {painel.pedidos.map(p => <option key={p.id} value={p.id}>#{p.numero ?? p.id} · {moeda.format(p.totalCents / 100)}</option>)}
              </select>
            </label>
            {selecionado?.produtos.some(p => p.precisaRegra) ? <p className="text-sm">
              Regra fiscal pendente para {selecionado.produtos.filter(p => p.precisaRegra).map(p => p.nome).join(", ")}.
            </p> : null}
            {selecionado?.modalidade === "retirada" ? <label className="flex gap-2 text-sm">
              <input type="checkbox" checked={retiradaPresencial} onChange={e => setRetiradaPresencial(e.target.checked)} />
              Confirmo que a venda com retirada aconteceu presencialmente.
            </label> : null}
            {selecionado?.modalidade === "delivery" ? <div className="grid gap-2">
              <p className="text-sm">Endereço no pedido: {selecionado.endereco || "indisponível"}</p>
              <label className="grid gap-1 text-sm">CPF do destinatário
                <input className={input} value={cpf} onChange={e => setCpf(e.target.value)} inputMode="numeric" autoComplete="off" />
              </label>
              <CamposEndereco valor={entrega} onChange={setEntrega} prefixo="Entrega ·" />
            </div> : null}
          </>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={botao} disabled={!podeEnviar} onClick={() => acaoNota("emitir")}>
              {ambiente === "simulacao" ? "Simular emissão" : ambiente === "homologacao" ? "Enviar nota de homologação" : "Emitir NFC-e real"}
            </button>
            <button type="button" className={botao} disabled={!id} onClick={() => acaoNota("consultar")}>Consultar situação</button>
            {nota?.estado === "indeterminada" ? <button type="button" className={botao} disabled={!podeTransmitir}
              onClick={() => acaoNota("reenviar")}>Consultar e reenviar o mesmo XML</button> : null}
          </div>
        </fieldset>
        {nota ? <div className="grid gap-2 border-t border-[var(--border)] pt-2" role="status">
          <strong>{nota.mensagem}</strong>
          <p className="break-all text-sm">Nº {nota.numero} · {nota.chave}</p>
          {nota.protocolo ? <p className="text-sm">Protocolo {nota.protocolo}</p> : null}
          {temArtefato ? <div className="flex gap-4 text-sm font-semibold underline">
            <a href={urlNota + "&arquivo=xml"}>Baixar XML</a>
            <a href={urlNota + "&arquivo=danfe"} target="_blank" rel="noopener noreferrer">Abrir DANFE</a>
          </div> : null}
        </div> : null}
      </Caixa>
      {painel.historico.some(n => n.ambiente !== "simulacao") ? <Caixa titulo="Notas recentes">
        <ul className="grid gap-2 text-sm">
          {painel.historico.filter(n => n.ambiente !== "simulacao").map(n => {
            const url = api + "?" + new URLSearchParams({ pedido: n.pedido, ambiente: n.ambiente });
            return <li key={n.chave} className="flex flex-wrap items-baseline gap-3">
              <span>{tituloAmbiente[n.ambiente]} · nº {n.numero} · {n.mensagem}</span>
              {n.estado === "autorizada" ? <>
                <a className="underline" href={url + "&arquivo=xml"}>Baixar XML</a>
                <a className="underline" href={url + "&arquivo=danfe"} target="_blank" rel="noopener noreferrer">Abrir DANFE</a>
              </> : <button type="button" className="underline" onClick={() => {
                setAmbiente(n.ambiente); setPedido(n.pedido); setNota(n);
              }}>Selecionar nota</button>}
            </li>;
          })}
        </ul>
      </Caixa> : null}
      {!homologacaoLocal ? <Caixa titulo="Ativação da emissão real">
        {painel.ativa ? <button type="button" disabled={ocupado} className={botao} onClick={() => ativar(true)}>Desligar emissão real</button>
          : painel.podeAtivar ? <>
            <label className="grid gap-1 text-sm">Digite ATIVAR EMISSÃO REAL para liberar a emissão manual
              <input className={input} value={confirmacao} onChange={e => setConfirmacao(e.target.value)} />
            </label>
            <button type="button" className={botao} disabled={ocupado || confirmacao !== "ATIVAR EMISSÃO REAL"}
              onClick={() => ativar(false)}>Confirmar ativação</button>
          </> : <p className="text-sm">A ativação fica disponível após completar os dados de produção e obter autorização em homologação.</p>}
      </Caixa> : null}
    </> : null}
  </div>;
}
