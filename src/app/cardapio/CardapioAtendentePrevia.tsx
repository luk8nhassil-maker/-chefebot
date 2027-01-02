"use client";

// Cardápio do ATENDENTE na prévia fictícia local/dev (Lucas, 2027-01-02).
// O código real já existe: logado como equipe, /cardapio abre o
// AdminCardapio (esgotar/disponibilizar) e "Gerenciar bebidas" abre
// /cardapio/bebidas-comerciais (adicionar/editar preço/arquivar bebida).
// Na prévia sem login caía no cardápio do CLIENTE; aqui a aba Cardápio
// mostra a tela do atendente com produtos fictícios e as mesmas ações
// (adicionar, editar, remover, esgotar) só na tela — nenhuma API é chamada,
// nada é salvo e produção/cliente ficam intocados.
import { useMemo, useState, type FormEvent } from "react";
import { Pencil, Plus, Search, Trash2, X } from "lucide-react";
import PanelShell from "@/components/PanelShell";
import "./cardapioAtendentePrevia.css";

type ProdutoPrevia = {
  id: string;
  nome: string;
  categoria: string;
  preco: number;
  esgotado: boolean;
};

const CATEGORIAS = ["Tradicionais", "Especiais", "Doces", "Lanches", "Bebidas"] as const;

const PRODUTOS_INICIAIS: ProdutoPrevia[] = [
  { id: "previa-pizza-calabresa", nome: "Pizza Calabresa", categoria: "Tradicionais", preco: 58, esgotado: false },
  { id: "previa-pizza-mussarela", nome: "Pizza Mussarela", categoria: "Tradicionais", preco: 52, esgotado: false },
  { id: "previa-pizza-frango", nome: "Pizza Frango com catupiry", categoria: "Especiais", preco: 62, esgotado: false },
  { id: "previa-pizza-chocolate", nome: "Pizza Chocolate", categoria: "Doces", preco: 55, esgotado: true },
  { id: "previa-calzone", nome: "Calzone", categoria: "Lanches", preco: 34, esgotado: false },
  { id: "previa-coca-2l", nome: "Coca-Cola 2 litros", categoria: "Bebidas", preco: 15, esgotado: false },
  { id: "previa-guarana-1l", nome: "Guaraná 1 litro", categoria: "Bebidas", preco: 12, esgotado: true },
];

const reais = (valor: number) =>
  valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const semAcento = (texto: string) =>
  texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

type Editor =
  | { acao: "adicionar" }
  | { acao: "editar"; produto: ProdutoPrevia }
  | { acao: "remover"; produto: ProdutoPrevia };

export default function CardapioAtendentePrevia() {
  const [produtos, setProdutos] = useState<ProdutoPrevia[]>(PRODUTOS_INICIAIS);
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState<string>("todas");
  const [status, setStatus] = useState<"todos" | "disponivel" | "esgotado">("todos");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [nome, setNome] = useState("");
  const [preco, setPreco] = useState("");
  const [categoriaNova, setCategoriaNova] = useState<string>(CATEGORIAS[0]);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");

  const totalEsgotados = produtos.filter((p) => p.esgotado).length;
  const lista = useMemo(
    () =>
      produtos
        .filter((p) => !busca || semAcento(p.nome).includes(semAcento(busca)))
        .filter((p) => categoria === "todas" || p.categoria === categoria)
        .filter((p) => status === "todos" || (status === "esgotado") === p.esgotado)
        .sort((a, b) => Number(b.esgotado) - Number(a.esgotado)),
    [produtos, busca, categoria, status],
  );

  function abrirEditor(novo: Editor) {
    setErro("");
    setAviso("");
    if (novo.acao === "editar") {
      setNome(novo.produto.nome);
      setPreco(novo.produto.preco.toFixed(2).replace(".", ","));
      setCategoriaNova(novo.produto.categoria);
    } else {
      setNome("");
      setPreco("");
      setCategoriaNova(CATEGORIAS[0]);
    }
    setEditor(novo);
  }

  function salvar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (!editor) return;
    if (editor.acao === "remover") {
      setProdutos((atual) => atual.filter((p) => p.id !== editor.produto.id));
      setAviso(`${editor.produto.nome} removido.`);
      setEditor(null);
      return;
    }
    const valor = Number(preco.replace(",", "."));
    if (!nome.trim()) return setErro("Digite o nome do produto.");
    if (!Number.isFinite(valor) || valor <= 0) return setErro("Informe um preço válido.");
    if (editor.acao === "adicionar") {
      setProdutos((atual) => [
        { id: `previa-produto-${Date.now()}`, nome: nome.trim(), categoria: categoriaNova, preco: valor, esgotado: false },
        ...atual,
      ]);
      setAviso(`${nome.trim()} adicionado.`);
    } else {
      setProdutos((atual) =>
        atual.map((p) =>
          p.id === editor.produto.id ? { ...p, nome: nome.trim(), categoria: categoriaNova, preco: valor } : p,
        ),
      );
      setAviso(`${nome.trim()} atualizado.`);
    }
    setEditor(null);
  }

  function alternarEsgotado(produto: ProdutoPrevia) {
    setProdutos((atual) =>
      atual.map((p) => (p.id === produto.id ? { ...p, esgotado: !p.esgotado } : p)),
    );
    setAviso(
      produto.esgotado
        ? `${produto.nome} disponível. Já pode vender.`
        : `${produto.nome} esgotado. Não vende esse produto.`,
    );
  }

  const tituloEditor =
    editor?.acao === "adicionar"
      ? "Adicionar produto"
      : editor?.acao === "editar"
        ? "Editar produto"
        : "Remover produto";

  return (
    <PanelShell>
      <header className="cb-header">
        <div className="cbTitleRow">
          <h1>Cardápio</h1>
          <button type="button" className="cap-adicionar" onClick={() => abrirEditor({ acao: "adicionar" })}>
            <Plus size={18} aria-hidden="true" /> Produto
          </button>
        </div>

        <div className="cbStockSearch" role="search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            aria-label="Buscar produto"
            placeholder="Buscar produto…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          {busca && (
            <button type="button" aria-label="Limpar busca" onClick={() => setBusca("")}>
              ×
            </button>
          )}
        </div>

        <div className="cbStatusFilters" role="group" aria-label="Disponibilidade">
          {(
            [
              ["todos", "Todos", produtos.length],
              ["disponivel", "Disponíveis", produtos.length - totalEsgotados],
              ["esgotado", "Esgotados", totalEsgotados],
            ] as const
          ).map(([valor, rotulo, total]) => (
            <button
              key={valor}
              type="button"
              data-filter={valor}
              aria-pressed={status === valor}
              onClick={() => setStatus(valor)}
            >
              {rotulo}
              <span>{total}</span>
            </button>
          ))}
        </div>

        <div className="cbCategories" role="group" aria-label="Categorias">
          {["todas", ...CATEGORIAS].map((cat) => (
            <button
              key={cat}
              type="button"
              aria-pressed={categoria === cat}
              onClick={() => setCategoria(cat)}
            >
              {cat === "todas" ? "Todas" : cat}
            </button>
          ))}
        </div>
      </header>

      <main className="cb-main cbCardGrid">
        {aviso && (
          <p className="cbGridFull cap-aviso" role="status">
            {aviso}
          </p>
        )}
        {lista.length === 0 && (
          <p className="cbGridFull cap-vazio">Nenhum produto aqui.</p>
        )}
        {lista.map((produto) => (
          <article key={produto.id} className="cbItem">
            <div className="cbItemInfo">
              <div className="cbItemText">
                <h2>{produto.nome}</h2>
                <p className="cbItemCategory">
                  {produto.categoria} · <span className="cap-preco">{reais(produto.preco)}</span>
                </p>
                <span className="cbItemStatus" data-sold={produto.esgotado || undefined}>
                  {produto.esgotado ? "Esgotado" : "Disponível"}
                </span>
              </div>
            </div>
            <div className="cbItemActions">
              <button
                type="button"
                className="cbStockAction"
                data-sold={produto.esgotado || undefined}
                onClick={() => alternarEsgotado(produto)}
              >
                {produto.esgotado ? "Disponibilizar" : "Esgotar"}
              </button>
              <button
                type="button"
                className="cbStockEdit"
                aria-label={`Editar ${produto.nome}`}
                onClick={() => abrirEditor({ acao: "editar", produto })}
              >
                <Pencil size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="cbStockEdit cap-remover"
                aria-label={`Remover ${produto.nome}`}
                onClick={() => abrirEditor({ acao: "remover", produto })}
              >
                <Trash2 size={17} aria-hidden="true" />
              </button>
            </div>
          </article>
        ))}
      </main>

      {editor && (
        <div className="cap-fundo" role="presentation" onClick={() => setEditor(null)}>
          <div
            className="cap-folha"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cap-titulo"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cap-folha-topo">
              <h2 id="cap-titulo">{tituloEditor}</h2>
              <button type="button" className="cap-fechar" aria-label="Fechar" onClick={() => setEditor(null)}>
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <form className="cap-form" onSubmit={salvar}>
              {editor.acao === "remover" ? (
                <p>
                  Remover <strong>{editor.produto.nome}</strong> do cardápio?
                </p>
              ) : (
                <>
                  <label htmlFor="cap-nome">Nome do produto</label>
                  <input
                    id="cap-nome"
                    value={nome}
                    maxLength={70}
                    onChange={(e) => setNome(e.target.value)}
                    required
                  />
                  <label htmlFor="cap-categoria">Categoria</label>
                  <select
                    id="cap-categoria"
                    value={categoriaNova}
                    onChange={(e) => setCategoriaNova(e.target.value)}
                  >
                    {CATEGORIAS.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <label htmlFor="cap-preco">Preço (R$)</label>
                  <input
                    id="cap-preco"
                    inputMode="decimal"
                    value={preco}
                    maxLength={9}
                    onChange={(e) => setPreco(e.target.value)}
                    required
                  />
                </>
              )}
              {erro && (
                <p className="cap-erro" role="alert">
                  {erro}
                </p>
              )}
              <footer>
                <button type="button" className="cap-cancelar" onClick={() => setEditor(null)}>
                  Cancelar
                </button>
                <button
                  type="submit"
                  className={editor.acao === "remover" ? "cap-confirmar-remover" : "cap-salvar"}
                >
                  {editor.acao === "adicionar"
                    ? "Adicionar"
                    : editor.acao === "editar"
                      ? "Salvar"
                      : "Remover"}
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}
    </PanelShell>
  );
}
