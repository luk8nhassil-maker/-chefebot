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
function campoFiscal(atual: string, salvo: string | undefined, necessario = true) {
  const cor = salvo && atual === salvo ? "border-emerald-700" :
    necessario && !atual.trim() ? "border-red-700" : "border-[var(--border)]";
  return input.replace("border-[var(--border)]", cor);
}
const grid = "grid gap-3 sm:grid-cols-2";
const tituloAmbiente = { simulacao: "Simulação", homologacao: "Homologação", producao: "Produção" };
const rotuloCenario: Record<CenarioNfce, string> = {
  autorizar: "Autorização simulada", rejeitar: "Rejeição simulada",
  sem_resposta: "Envio sem resposta", reenvio: "Chave ausente antes do reenvio",
};
const nomeEtapa = { homologacao: "Teste na SEFAZ", producao: "Emissão oficial" };
const ajudaRegra: Record<keyof RegraNfce, { titulo: string; dica: string }> = {
  ncm: { titulo: "Código do produto na tabela fiscal (NCM)", dica: "São 8 números. Para revenda, confira a nota de compra do mesmo produto. Para um prato feito aqui, consulte o código do prato pronto, não o dos ingredientes." },
  cfop: { titulo: "Código do tipo de venda (CFOP)", dica: "Identifica esta venda. Não copie o código da compra do fornecedor." },
  csosn: { titulo: "Código do ICMS no Simples Nacional (CSOSN)", dica: "Indica como o ICMS entra na nota desta venda." },
  origem: { titulo: "Código de origem do produto", dica: "Indica a origem fiscal do item vendido, por exemplo, nacional ou importado." },
  pis: { titulo: "Código do PIS (CST)", dica: "Indica como o PIS entra na nota deste item." },
  cofins: { titulo: "Código da Cofins (CST)", dica: "Indica como a Cofins entra na nota deste item." },
  unidade: { titulo: "Como o produto é vendido (unidade)", dica: "Informe a sigla da unidade usada na venda, por exemplo, UN para uma unidade." },
  gtin: { titulo: "Código de barras (GTIN)", dica: "Informe o código do produto vendido. Se não tiver código de barras, escreva SEM GTIN." },
  cest: { titulo: "Código de substituição tributária (CEST)", dica: "Preencha apenas se esse código se aplicar ao item. Não é um campo obrigatório para todos os produtos." },
};
const nomesPendencias: Record<string, string> = {
  "Cadastro do emitente": "Cadastrar a empresa que vai emitir a nota",
  "Emitente do Maranhão, Simples Nacional, CNPJ numérico, IE e nomes válidos para o leiaute": "Conferir UF, regime, CNPJ, inscrição estadual e nomes da empresa",
  "Endereço fiscal completo": "Completar o endereço da empresa",
  "Natureza da operação": "Preencher a descrição da venda",
  "Série do contribuinte e número inicial": "Preencher a série e o próximo número de nota",
  "CSC e ID do CSC": "Preencher o código do QR versão 2 e seu identificador",
  "Regra fiscal de pelo menos um produto": "Completar os códigos de pelo menos um produto",
};
function Obrigatorio({ quando = true }: { quando?: boolean }) {
  return quando ? <><span aria-hidden="true" className="ml-1 font-bold text-red-600 dark:text-red-400">*</span><span className="sr-only"> (obrigatório)</span></> : null;
}

function SituacaoCampo({ estado, texto }: { estado: "salvo" | "pendente" | "novo"; texto?: string }) {
  return <span className={estado === "salvo"
    ? "w-fit text-sm font-semibold text-emerald-800 dark:text-emerald-300"
    : estado === "pendente"
      ? "w-fit rounded-md bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-900"
      : "w-fit text-xs font-semibold text-[var(--foreground)]"}>
    {estado === "salvo" ? <span aria-hidden="true">✓ </span> : null}
    {texto ?? (estado === "salvo" ? "Salvo" : estado === "novo" ? "Alteração não salva" : "Pendente")}
  </span>;
}
function EstadoValor({ atual, salvo, obrigatorio = true }: { atual: string; salvo?: string; obrigatorio?: boolean }) {
  if (atual !== (salvo ?? "")) return <SituacaoCampo estado="novo" />;
  if (salvo) return <span className="sr-only">Salvo</span>;
  return obrigatorio ? <SituacaoCampo estado="pendente" /> : null;
}

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const modalidadesPedido: Partial<Record<string, string>> = {
  delivery: "Entrega", retirada: "Retirada", dine_in: "Salão",
};

function normalizarBusca(valor: string) {
  return valor.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR").replace(/#/g, "").trim();
}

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
    <span>{prefixo} {k === "logradouro" ? "Rua ou avenida" : k === "codigoMunicipio" ? "Código da cidade (IBGE)" : label}<Obrigatorio /></span>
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
  const [buscaPedido, setBuscaPedido] = useState("");
  const [trocandoPedido, setTrocandoPedido] = useState(false);
  const [limitePedidos, setLimitePedidos] = useState(6);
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
  const termosPedido = normalizarBusca(buscaPedido).split(/\s+/).filter(Boolean);
  const pedidosEncontrados = (painel?.pedidos ?? []).filter(p => {
    const texto = normalizarBusca([
      String(p.numero ?? p.id), modalidadesPedido[p.modalidade] ?? "",
      ...p.produtos.map(item => item.nome),
    ].join(" "));
    if (termosPedido.length === 1 && /^\d+$/.test(termosPedido[0])) return String(p.numero ?? p.id) === termosPedido[0];
    return termosPedido.every(termo => texto.includes(termo));
  });
  const selecionarPedido = (id: string) => {
    setPedido(id); setNota(undefined); setEntrega(enderecoVazio); setCpf("");
    setRetiradaPresencial(false); setTrocandoPedido(false);
  };
  const produtos = [...new Map((painel?.pedidos ?? []).flatMap(p => p.produtos).map(p => [p.codigo, p])).values()];
  const id = ambiente === "simulacao" ? painel?.pedidoFicticio : pedido;
  const urlNota = api + "?" + new URLSearchParams({ ambiente, pedido: id ?? "", cenario }).toString();
  const podeTransmitir = ambiente === "simulacao" || (painel?.transmissaoDisponivel &&
    (ambiente === "homologacao" ? !painel.faltas.homologacao.length : painel.ativa));
  const podeEnviar = podeTransmitir && (ambiente === "simulacao" || (!!selecionado && !trocandoPedido)) &&
    (selecionado?.modalidade !== "retirada" || retiradaPresencial || ambiente === "simulacao");
  const temArtefato = nota?.estado === "simulada" || nota?.estado === "autorizada";
  const regra = config.regras[produto] ?? regraVazia;
  const produtoSalvo = painel?.pedidos.flatMap(p => p.produtos).find(p => p.codigo === produto);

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
      <Caixa titulo="Empresa e situação das notas">
        <p>{painel.emitente ? painel.emitente.nome + " — " + painel.emitente.uf : "Cadastre o emitente para começar."}</p>
        <Link href="/configuracoes/nota-fiscal/dados" className="w-fit text-sm font-semibold underline">Editar dados da empresa</Link>
        <p><strong>{painel.ativa ? "Emissão real liberada para uso manual" : "Emissão real bloqueada"}</strong></p>
        <p>{painel.homologada ? "Homologação autorizada pela SEFAZ para esta configuração." : "Aguardando autorização em homologação."}</p>
        {(["homologacao", "producao"] as const).filter(a => !homologacaoLocal || a === "homologacao").map(a => <div key={a} className="text-sm">
          <strong>{nomeEtapa[a]}</strong>
          {painel.faltas[a].length ? <ul className="list-disc pl-5">{painel.faltas[a].map(f => <li key={f}>{nomesPendencias[f] ?? f}</li>)}</ul>
            : <p>Dados básicos preenchidos.</p>}
        </div>)}
      </Caixa>
      <form onSubmit={configurar} className="grid gap-4">
        <fieldset disabled={ocupado} className="grid gap-4">
          <Caixa titulo="1. Descrição da venda">
            <p className="text-sm"><Obrigatorio /> Obrigatório para a etapa indicada. Borda verde: dado salvo. Pendência em vermelho: falta preencher. Salvo não quer dizer aprovado pela SEFAZ. Você pode completar depois.</p>
            <label className="grid gap-1 text-sm"><span>O que aparece na nota (natureza da operação)<Obrigatorio /></span>
              <input className={campoFiscal(config.natureza, painel.configuracao.natureza)} value={config.natureza} maxLength={60}
                onChange={e => setConfig({ ...config, natureza: e.target.value })} />
              <span>Exemplo: Venda ao consumidor.</span>
              <EstadoValor atual={config.natureza} salvo={painel.configuracao.natureza} />
            </label>
          </Caixa>
          <Caixa titulo="2. Certificado e numeração das notas">
            <div className={grid}>
              <label className="grid gap-1 text-sm"><span>Arquivo para assinar a nota (certificado A1)<Obrigatorio quando={!painel.segredosSalvos.a1} /></span>
                <span>Escolha o arquivo .pfx ou .p12.</span>
                <input className={campoFiscal(painel.segredosSalvos.a1 ? "salvo" : "", painel.segredosSalvos.a1 ? "salvo" : undefined)} type="file" name="a1" accept=".pfx,.p12" />
                {painel.segredosSalvos.a1
                  ? <><SituacaoCampo estado="salvo" texto="Certificado salvo" /><span>Envie outro arquivo só se quiser substituir o certificado.</span></>
                  : <SituacaoCampo estado="pendente" texto="Pendente · adicione o certificado" />}
              </label>
              <label className="grid gap-1 text-sm"><span>Senha do arquivo do certificado<Obrigatorio quando={!painel.segredosSalvos.a1} /></span>
                <input className={campoFiscal(painel.segredosSalvos.a1 ? "salvo" : "", painel.segredosSalvos.a1 ? "salvo" : undefined)} name="senha" type="password" autoComplete="new-password" />
                <SituacaoCampo estado={painel.segredosSalvos.a1 ? "salvo" : "pendente"} texto={painel.segredosSalvos.a1 ? "Senha guardada" : "Pendente · informe a senha"} />
              </label>
            </div>
            {(["homologacao", "producao"] as const).filter(a => !homologacaoLocal || a === "homologacao").map(a => <div key={a} className="grid gap-2 border-t border-[var(--border)] pt-2">
              <h3 className="font-semibold">{nomeEtapa[a]}</h3>
              <p className="text-sm">{a === "homologacao" ? "Preencha esta parte para testar com a SEFAZ, sem emitir nota oficial." : "Preencha só quando for emitir notas oficiais. Não copie a numeração usada no teste."}</p>
              <div className={grid}>
                <label className="grid gap-1 text-sm"><span>Versão do QR da nota<Obrigatorio /></span>
                  <select className={input} value={config.series[a].qrVersao}
                    onChange={e => setConfig({ ...config, series: { ...config.series,
                      [a]: { ...config.series[a], qrVersao: e.target.value as "2" | "3" },
                    } })}>
                    <option value="3">Versão 3</option><option value="2">Versão 2 com CSC</option>
                  </select>
                  {painel.configuracao.series[a].serie && painel.configuracao.series[a].inicio ? <EstadoValor atual={config.series[a].qrVersao} salvo={painel.configuracao.series[a].qrVersao} /> : null}
                </label>
                {([
                  ["serie", "Série das notas", "Identifica qual sequência de notas a empresa usa nesta etapa."],
                  ["inicio", "Próximo número de nota", "Informe o próximo número ainda não usado nessa série."],
                  ["cscId", "Identificador do código do QR (ID do CSC)", "Só é necessário com o QR versão 2."],
                ] as const).map(([k, label, dica]) => <label key={k} className="grid gap-1 text-sm">
                  <span>{label}<Obrigatorio quando={k !== "cscId" || config.series[a].qrVersao === "2"} /></span>
                  <input className={campoFiscal(config.series[a][k], painel.configuracao.series[a][k], k !== "cscId" || config.series[a].qrVersao === "2")} inputMode="numeric" value={config.series[a][k]} onChange={e => setConfig({
                    ...config, series: { ...config.series, [a]: { ...config.series[a], [k]: e.target.value } },
                  })} />
                  <span>{dica}</span>
                  <EstadoValor atual={config.series[a][k]} salvo={painel.configuracao.series[a][k]} obrigatorio={k !== "cscId" || config.series[a].qrVersao === "2"} />
                </label>)}
                <label className="grid gap-1 text-sm"><span>Código secreto do QR (CSC)<Obrigatorio quando={config.series[a].qrVersao === "2" && !painel.segredosSalvos[a]} /></span>
                  <span>Só é necessário com o QR versão 2.</span>
                  <input className={campoFiscal(painel.segredosSalvos[a] ? "salvo" : "", painel.segredosSalvos[a] ? "salvo" : undefined, config.series[a].qrVersao === "2")} type="password" name={"csc-" + a} autoComplete="new-password" />
                  {painel.segredosSalvos[a] ? <SituacaoCampo estado="salvo" texto="CSC salvo" />
                    : config.series[a].qrVersao === "2" ? <SituacaoCampo estado="pendente" texto="Pendente · adicione o código" /> : null}
                </label>
              </div>
            </div>)}
          </Caixa>
          <Caixa titulo="3. Códigos dos produtos na nota">
            <p className="text-sm">Escolha um produto por vez. Cadastre os códigos do que você vende ao cliente, não dos ingredientes usados na cozinha. Para o primeiro teste, comece pelo produto do pedido escolhido.</p>
            <label className="grid gap-1 text-sm">Produto e tamanho
              <select className={input} value={produto} onChange={e => setProduto(e.target.value)}>
                <option value="">Selecione um produto</option>
                {produtos.map(p => <option key={p.codigo} value={p.codigo}>{p.nome + (p.precisaRegra ? " · faltam códigos" : "")}</option>)}
              </select>
            </label>
            {produtoSalvo ? <SituacaoCampo estado={produtoSalvo.precisaRegra ? "pendente" : "salvo"} texto={produtoSalvo.precisaRegra ? "Pendente · confira os códigos do produto" : "Códigos do produto salvos"} /> : null}
            {produto ? <div className={grid}>{camposRegra.map(([k]) => <div key={k} className="grid content-start gap-1 text-sm">
              <label className="grid gap-1">
              <span>{ajudaRegra[k].titulo}<Obrigatorio quando={k !== "cest"} /></span>
              <input className={campoFiscal(regra[k], painel.configuracao.regras[produto]?.[k], k !== "cest")} value={regra[k]} onChange={e => editarRegra(k, e.target.value)} />
              <span>{ajudaRegra[k].dica}</span>
              <EstadoValor atual={regra[k]} salvo={painel.configuracao.regras[produto]?.[k]} obrigatorio={k !== "cest"} />
              </label>
              {k === "ncm" ? <a className="w-fit font-semibold underline" href="https://www.gov.br/receitafederal/pt-br/assuntos/aduana-e-comercio-exterior/classificacao-fiscal-de-mercadorias/classif" target="_blank" rel="noopener noreferrer">Abrir tabela da Receita Federal</a> : null}
            </div>)}</div> : null}
          </Caixa>
          <div><button className={botao} type="submit">Salvar dados da nota fiscal</button></div>
        </fieldset>
      </form>
      <Caixa titulo="4. Testar, emitir ou consultar uma nota">
        <fieldset disabled={ocupado} className="grid gap-3">
          {homologacaoLocal ? <p>Ambiente de homologação</p> : <label className="grid gap-1 text-sm">Ambiente
            <select className={input} value={ambiente} onChange={e => { setAmbiente(e.target.value as AmbienteNfce); setNota(undefined); }}>
              <option value="simulacao">Simular sem enviar à SEFAZ</option>
              <option value="homologacao">Testar na SEFAZ (homologação)</option>
              <option value="producao">Emitir nota oficial (produção)</option>
            </select>
          </label>}
          {ambiente === "simulacao" ? <label className="grid gap-1 text-sm">Cenário de teste
            <select className={input} value={cenario} onChange={e => { setCenario(e.target.value as CenarioNfce); setNota(undefined); }}>
              {cenariosNfce.map(c => <option value={c} key={c}>{rotuloCenario[c]}</option>)}
            </select>
          </label> : <>
            {(!selecionado || trocandoPedido) ? <div className="grid gap-2" role="group" aria-label="Escolher pedido">
              <p className="font-semibold">Escolha um pedido<Obrigatorio /></p>
              <label className="grid gap-1 text-sm">
                <span className="font-semibold">Buscar pedido pelo produto ou número</span>
                <input className={input} type="search" autoComplete="off" value={buscaPedido}
                  placeholder="Ex.: Macarronada ou 30" onChange={e => { setBuscaPedido(e.target.value); setLimitePedidos(6); }} />
              </label>
              {pedidosEncontrados.length ? <>
                <p className="text-sm" role="status">{termosPedido.length ? "Pedidos encontrados" : "Pedidos disponíveis"}: {pedidosEncontrados.length}. Toque no pedido para escolher.</p>
                <ul className="grid gap-2" aria-label="Resultados da busca de pedidos">
                  {pedidosEncontrados.slice(0, limitePedidos).map(p => <li key={p.id}>
                    <button type="button" onClick={() => selecionarPedido(p.id)}
                      className="grid w-full min-w-0 gap-1 rounded-lg border border-[var(--border)] p-3 text-left hover:bg-[var(--background)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
                      <span className="break-words font-semibold">{p.produtos.map(item => item.nome).join(" · ") || "Produto não listado"}</span>
                      <span className="text-sm">Pedido #{p.numero ?? p.id} · {moeda.format(p.totalCents / 100)}{modalidadesPedido[p.modalidade] ? " · " + modalidadesPedido[p.modalidade] : ""}</span>
                    </button>
                  </li>)}
                </ul>
                {pedidosEncontrados.length > limitePedidos ? <button type="button" className={botao}
                  onClick={() => setLimitePedidos(n => n + 6)}>Mostrar mais pedidos</button> : null}
              </> : <p className="text-sm" role="status">
                {termosPedido.length ? "Nenhum pedido encontrado. Tente outro produto ou número." : "Nenhum pedido disponível por aqui."}
              </p>}
              {selecionado ? <button type="button" className={botao} onClick={() => setTrocandoPedido(false)}>Voltar ao pedido selecionado</button> : null}
            </div> : <div className="grid min-w-0 gap-2 rounded-lg border border-[var(--border)] p-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <strong>Pedido selecionado: #{selecionado.numero ?? selecionado.id} · {moeda.format(selecionado.totalCents / 100)}{modalidadesPedido[selecionado.modalidade] ? " · " + modalidadesPedido[selecionado.modalidade] : ""}</strong>
                <button type="button" className={botao} onClick={() => { setTrocandoPedido(true); setBuscaPedido(""); setLimitePedidos(6); }}>Trocar pedido</button>
              </div>
              {selecionado.produtos.length ? <ul className="list-disc break-words pl-5">
                {selecionado.produtos.map(item => <li key={item.codigo}>{item.nome}</li>)}
              </ul> : null}
            </div>}
            {!trocandoPedido && selecionado?.produtos.some(p => p.precisaRegra) ? <p className="text-sm">
              Faltam códigos de nota para {selecionado.produtos.filter(p => p.precisaRegra).map(p => p.nome).join(", ")}.
            </p> : null}
            {!trocandoPedido && selecionado?.modalidade === "retirada" ? <label className="flex gap-2 text-sm">
              <input type="checkbox" checked={retiradaPresencial} onChange={e => setRetiradaPresencial(e.target.checked)} />
              <span>Confirmo que a venda com retirada aconteceu presencialmente.<Obrigatorio /></span>
            </label> : null}
            {!trocandoPedido && selecionado?.modalidade === "delivery" ? <div className="grid gap-2">
              <p className="text-sm">Endereço no pedido: {selecionado.endereco || "indisponível"}</p>
              <label className="grid gap-1 text-sm"><span>CPF de quem recebe a entrega<Obrigatorio /></span>
                <input className={input} value={cpf} onChange={e => setCpf(e.target.value)} inputMode="numeric" autoComplete="off" />
              </label>
              <CamposEndereco valor={entrega} onChange={setEntrega} prefixo="Entrega ·" />
            </div> : null}
          </>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={botao} disabled={!podeEnviar} onClick={() => acaoNota("emitir")}>
              {ambiente === "simulacao" ? "Simular emissão" : ambiente === "homologacao" ? "Enviar nota de teste à SEFAZ" : "Emitir NFC-e real"}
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
          </> : <p className="text-sm">Para liberar notas oficiais, complete os dados de emissão oficial e receba a aprovação de uma nota no teste da SEFAZ.</p>}
      </Caixa> : null}
    </> : null}
  </div>;
}
