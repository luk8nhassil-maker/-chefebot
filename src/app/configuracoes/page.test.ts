import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Mesmo padrao dos demais page.test.ts do repo (ver src/app/admin/page.test.ts):
// sem jsdom/testing-library, requisitos garantidos estruturalmente na fonte.
const fonte = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf-8");

describe("/configuracoes — cardápio comercial 2026 não é editável pelo painel legado", () => {
  test("editor comercial legado fica desativado e a tela explicita que só bairros/taxas são editáveis", () => {
    expect(fonte).toContain("const EXIBIR_EDITOR_CARDAPIO_LEGADO = false");
    expect(fonte).toContain("O cardápio comercial 2026 é versionado e não pode ser alterado nesta tela");
    expect(fonte).toContain("Salvar bairros e taxas");
  });
});

describe("/configuracoes — trava de clique duplo em adicionarBebida", () => {
  // Mesma causa raiz investigada nos produtos "Teste" R$1,00: dois cliques
  // rapidos no "+ Add" usam o mesmo closure de novoItem/novoPreco, entao sem
  // uma trava sincrona os dois passam pelo `if` e cada um chama setCardapio,
  // duplicando o item a partir de um unico clique.
  test("existe um ref de trava dedicado", () => {
    expect(fonte).toContain("const adicionandoBebidaRef = useRef(false)");
  });

  test("adicionarBebida verifica a trava antes do if e a libera apos o sucesso", () => {
    const corpo = fonte.slice(
      fonte.indexOf("const adicionarBebida = (tipo:"),
      fonte.indexOf("const removerBairro")
    );
    expect(corpo).toContain("if (adicionandoBebidaRef.current) return");
    expect(corpo).toContain("adicionandoBebidaRef.current = true");
    expect(corpo).toContain("adicionandoBebidaRef.current = false");
  });
});

describe("/configuracoes — REGRESSÃO (BLOQUEIO 2, auditoria independente pós-6ª rodada): 'Salvar Cardápio' não apaga flavorsMode do Calzone", () => {
  // POST /api/cardapio substitui o objeto INTEIRO persistido no Redis — o
  // corpo enviado por salvarCardapio precisa incluir `lanches` (com o
  // flavorsMode do Calzone), senão a troca de modo feita via
  // alternarCalzoneModo é apagada no primeiro "Salvar Cardápio" seguinte.
  test("salvarCardapio inclui `lanches` no corpo do POST /api/cardapio", () => {
    const corpo = fonte.slice(fonte.indexOf("const salvarCardapio = async"), fonte.indexOf("const removerSabor"));
    expect(corpo).toContain("body: JSON.stringify({ ...cardapio, lanches })");
  });

  test("o cardápio carregado de GET /api/cardapio popula o estado `lanches` (fonte do POST de salvarCardapio)", () => {
    const corpo = fonte.slice(fonte.indexOf("fetch('/api/cardapio?origem=configuracao')"), fonte.indexOf("function showMsg"));
    expect(corpo).toContain("setLanches(lanchesData)");
  });

  test("alternarCalzoneModo atualiza o MESMO estado `lanches` após salvar — nunca uma segunda fonte de configuração do modo do Calzone", () => {
    const corpo = fonte.slice(fonte.indexOf("const alternarCalzoneModo = async"), fonte.indexOf("const salvarCardapio = async"));
    expect(corpo).toContain("setLanches(prev => prev.map(l => (l.flavorsKey === 'calzoneFlavors' ? { ...l, flavorsMode: novoModo } : l)))");
  });

  test("existe um único estado `lanches` (useState) — não há um segundo array de lanches guardando o modo do Calzone em paralelo", () => {
    const ocorrencias = fonte.match(/useState<Array<Record<string, unknown>>>\(\[\]\)/g) ?? [];
    expect(ocorrencias.length).toBe(1);
  });
});

describe("/configuracoes — REGRESSÃO (BLOQUEIO 2, auditoria independente pós-7ª rodada): 'Salvar Cardápio' não apaga calzoneFlavors/miniPizzaFlavors/payments customizados", () => {
  // A 7ª rodada só cobriu `lanches`. A tela ainda não preservava
  // calzoneFlavors/miniPizzaFlavors/payments: um "Salvar Cardápio" depois de
  // qualquer customização nessas 3 seções (mesmo a tela não as editando
  // diretamente) apagava a customização porque POST /api/cardapio substitui
  // o objeto inteiro. O contrato `Cardapio` (tipo) agora as enumera
  // explicitamente.
  test("o tipo `Cardapio` inclui calzoneFlavors, miniPizzaFlavors e payments", () => {
    const corpo = fonte.slice(fonte.indexOf("type Cardapio = {"), fonte.indexOf("const CARDAPIO_PADRAO"));
    expect(corpo).toContain("calzoneFlavors: string[]");
    expect(corpo).toContain("miniPizzaFlavors: string[]");
    expect(corpo).toContain("payments: string[]");
  });

  test("o cardápio carregado de GET /api/cardapio popula calzoneFlavors, miniPizzaFlavors e payments no estado `cardapio`", () => {
    const corpo = fonte.slice(fonte.indexOf("fetch('/api/cardapio?origem=configuracao')"), fonte.indexOf("function showMsg"));
    expect(corpo).toContain("calzoneFlavors: data.calzoneFlavors || []");
    expect(corpo).toContain("miniPizzaFlavors: data.miniPizzaFlavors || []");
    expect(corpo).toContain("payments: data.payments || []");
  });

  test("salvarCardapio envia o estado `cardapio` inteiro (já com calzoneFlavors/miniPizzaFlavors/payments) junto com `lanches`", () => {
    const corpo = fonte.slice(fonte.indexOf("const salvarCardapio = async"), fonte.indexOf("const removerSabor"));
    expect(corpo).toContain("body: JSON.stringify({ ...cardapio, lanches })");
  });
});

describe("/configuracoes — prévia fictícia local sem login", () => {
  test("prévia não busca API nem redireciona; sem prévia o login continua", () => {
    expect(fonte).toContain("previaFicticiaLocalNaUrlAtual()");
    const efeito = fonte.slice(fonte.indexOf("useEffect(() => {"), fonte.indexOf("function showMsg"));
    expect(efeito).toContain("if (previaFicticia)");
    expect(efeito.indexOf("if (previaFicticia)")).toBeLessThan(efeito.indexOf("fetch('/api/configuracoes')"));
    expect(fonte).toContain("router.push('/login?callbackUrl=/configuracoes')");
    expect(fonte).toContain("previaFicticia={previaFicticia}");
  });

  test("salvar fica bloqueado na prévia em todas as funções", () => {
    for (const nome of ["const salvar = async", "const alternarCalzoneModo = async", "const salvarCardapio = async"]) {
      const trecho = fonte.slice(fonte.indexOf(nome), fonte.indexOf(nome) + 220);
      expect(trecho).toContain("if (previaFicticia)");
    }
  });
});

describe("sem card de prévia e voltar certo (Lucas, 2027-01-02)", () => {
  test("nenhum aviso/card/botão de prévia visível; trava interna continua", () => {
    expect(fonte).not.toContain("AVISO_PREVIA_FICTICIA");
    expect(fonte).not.toContain("Prévia — não salva nada");
    expect(fonte).not.toContain("(prévia fictícia)");
    expect(fonte).toContain("'Salvar Configurações'");
    expect(fonte).toContain("if (previaFicticia) return");
  });
  test("voltar do Mais do admin vai para o Mais, não Painel; atendente volta para a tela dela", () => {
    expect(fonte).toContain("de === 'admin-mais'");
    expect(fonte).toContain("/admin?previa=ficticia&aba=mais");
    expect(fonte).toContain("['/pedidos', '/conversas', '/cardapio']");
  });
});

describe("Configuração dentro do Admin e separação (Lucas, 2027-01-02)", () => {
  test("pelo Mais continua no Admin: menu admin, Mais selecionado, cabeçalho do dono", () => {
    expect(fonte).toContain("const veioDoAdmin = origem === 'admin-mais'");
    expect(fonte).toContain("menuAdmin={mundoAdmin}");
    expect(fonte).toContain("adminAba={mundoAdmin ? 'mais' : undefined}");
    expect(fonte).toContain("Área do dono · Admin");
    expect(fonte).toContain('src="/logo-chefe-da-pizza.jpg"');
    expect(fonte).toContain("/admin?previa=ficticia&aba=mais");
  });
  test("Admin tem tudo; atendente só tempo, horário e ponto; sem Pix/identidade", () => {
    expect(fonte).toContain("const ehAdminConfig = previaFicticia ? veioDoAdmin : isAdmin");
    expect(fonte).not.toContain("veioDoAdmin || (!previaFicticia && isAdmin)");
    // Identidade e Pix atrás do ehAdminConfig; ponto/horário/tempo livres.
    const identidade = fonte.indexOf("Identidade: só do dono");
    expect(fonte.slice(identidade, identidade + 120)).toContain("ehAdminConfig");
    const pix = fonte.indexOf("Pagamento: Pix automático");
    expect(fonte.slice(pix, pix + 220)).toContain("ehAdminConfig");
    for (const livre of ["PontoPizzaria", "Horário de Funcionamento", "Tempo Estimado de Entrega"])
      expect(fonte).toContain(livre);
    expect(fonte).toContain("setIsAdmin(veioDoAdmin)");
  });
  test("Fidelidade não existe no momento", () => {
    expect(fonte).not.toContain("Salvar Fidelidade");
    expect(fonte).not.toContain("/api/fidelidade/config");
  });
});

describe("sem engrenagem/Geral (Lucas, 2027-01-02)", () => {
  test("tela abre direto no conteúdo nos dois mundos; bairros só no uso real", () => {
    expect(fonte).not.toContain("Geral");
    expect(fonte).not.toContain("⚙");
    expect(fonte).toContain("CONTEÚDO DA CONFIGURAÇÃO");
    expect(fonte).toContain("Bairros e taxas de entrega ›");
    expect(fonte).toContain("aba === 'cardapio' && !previaFicticia");
    expect(fonte).toContain("← Voltar para configuração");
  });
});

describe("Horário no topo e tempo estimado intuitivo (Lucas, 2027-01-02)", () => {
  test("Horário de Funcionamento é o primeiro card, antes de nota/identidade/ponto/tempo", () => {
    const horario = fonte.indexOf("Horário de Funcionamento");
    for (const depois of ["Nota fiscal da pizzaria", "Identidade: só do dono", "<PontoPizzaria", "Tempo Estimado de Entrega"])
      expect(horario).toBeLessThan(fonte.indexOf(depois));
  });
  test("tempo de X a Y min grande, -/+ de 5 em 5, texto gravado igual", () => {
    expect(fonte).toContain("{de} a {ate}");
    // Limpo (Lucas): um controle só move a faixa; sem De/Até, sem preview.
    expect(fonte).toContain("mover(-5)");
    expect(fonte).toContain("mover(5)");
    expect(fonte).not.toContain("grupo('De'");
    expect(fonte).not.toContain("Preview da mensagem");
    expect(fonte).toContain('titulo="Retirada na loja" quieto');
    expect(fonte).toContain("`${de}-${ate} minutos`");
    expect(fonte).not.toContain('placeholder="Ex: 40-60 minutos"');
  });
  test("tempo salva sozinho via PATCH parcial, prévia não grava", () => {
    const corpo = fonte.slice(fonte.indexOf("const mudarTempoEstimado"), fonte.indexOf("const alternarCalzoneModo"));
    expect(corpo).toContain("method: 'PATCH'");
    expect(corpo).toContain("if (previaFicticia) return");
    expect(corpo).toContain("setTimeout");
  });
});

describe("Identidade limpa (Lucas, 2027-01-02)", () => {
  test("logo verdadeira, nome e WhatsApp formatado, sem emoji nem texto poluído", () => {
    const card = fonte.slice(fonte.indexOf("{/* Identidade: só do dono"), fonte.indexOf("{/* Ponto da pizzaria no mapa"));
    expect(card).toContain('src="/logo-chefe-da-pizza.jpg"');
    expect(card).toContain('label="Nome da pizzaria"');
    expect(card).toContain('label="WhatsApp"');
    expect(card).toContain("formatarWhatsapp(config.whatsappPizzaria)");
    expect(card).not.toContain("🍕");
    expect(card).not.toContain("📱");
    expect(card).not.toContain("inclua o código do país");
  });
  test("identidade salva sozinha via PATCH parcial, prévia não grava", () => {
    const corpo = fonte.slice(fonte.indexOf("const mudarIdentidade"), fonte.indexOf("const alternarCalzoneModo"));
    expect(corpo).toContain("method: 'PATCH'");
    expect(corpo).toContain("if (previaFicticia) return");
    expect(corpo).toContain("JSON.stringify(identidade)");
  });
});

describe("/configuracoes — Pagamento Pix automático Mercado Pago (Lucas, 2027-01-02)", () => {
  const comp = readFileSync(fileURLToPath(new URL("./PagamentoMercadoPago.tsx", import.meta.url)), "utf-8");
  test("Pix manual eliminado; card é o automático do Mercado Pago", () => {
    expect(fonte).not.toContain('label="Chave Pix"');
    expect(fonte).not.toContain('label="Quem recebe"');
    expect(fonte).toContain("<PagamentoMercadoPago");
    expect(comp).toContain("Pix automático · Mercado Pago");
    expect(comp).toContain("/api/admin/integracoes/mercadopago");
    expect(comp).toContain("/api/admin/integracoes/mercadopago/test");
  });
  test("chave nunca aparece: só mascarada e campo de senha", () => {
    expect(comp).toContain("tokenMasked");
    expect(comp).toContain('type="password"');
    expect(comp).not.toContain("accessTokenEncrypted");
  });
  test("botões essenciais que funcionam hoje (Lucas, 2027-01-02)", () => {
    expect(comp).toContain("Salvar no Mercado Pago");
    expect(comp).toContain("Desligar Pix automático");
    expect(comp).toContain("Testar Mercado Pago");
    expect(comp).toContain("Desconectar Mercado Pago");
    // Desligar grava enabled; desconectar apaga a chave guardada.
    expect(comp).toContain("guardar({ enabled })");
    expect(comp).toContain("clearToken: true");
    expect(comp).toContain("/api/admin/integracoes/mercadopago/test");
  });
});


describe("botão Salvar Configurações essencial (Lucas, 2027-01-02)", () => {
  test("presente, limpo sólido e salvando como hoje", () => {
    expect(fonte).toContain("'Salvar Configurações'");
    expect(fonte).toContain("onClick={salvar}");
    const salvar = fonte.slice(fonte.indexOf("const salvar = async"), fonte.indexOf("const salvar = async") + 700);
    expect(salvar).toContain("fetch('/api/configuracoes', { method: 'POST'");
    expect(salvar).toContain("Configurações salvas ✓");
    const botao = fonte.slice(fonte.indexOf("Botão essencial de hoje"), fonte.indexOf("Botão essencial de hoje") + 1200);
    expect(botao).toContain("background: 'var(--primary)'");
    expect(botao).not.toContain("linear-gradient");
  });
});

describe("furos fechados: ?de=admin-mais não dá poder e salvar travado sem leitura", () => {
  test("atendente com ?de=admin-mais não vê identidade/Pix/limite nem o mundo Admin", () => {
    // Quem manda é o papel real; o parâmetro só diz de onde veio.
    expect(fonte).toContain("const ehAdminConfig = previaFicticia ? veioDoAdmin : isAdmin");
    expect(fonte).toContain("const mundoAdmin = veioDoAdmin && ehAdminConfig");
    expect(fonte).toContain("menuAdmin={mundoAdmin}");
    expect(fonte).not.toContain("menuAdmin={veioDoAdmin}");
    const identidade = fonte.indexOf("Identidade: só do dono");
    expect(fonte.slice(identidade, identidade + 120)).toContain("ehAdminConfig");
    const pix = fonte.indexOf("Pagamento: Pix automático");
    expect(fonte.slice(pix, pix + 220)).toContain("ehAdminConfig");
    // Voltar também não joga a atendente para o Admin.
    expect(fonte).toContain("router.push(donoDeVerdade ? '/admin' : '/pedidos')");
  });

  test("GET que falha (rede, status ou erro) trava salvar e os autosaves", () => {
    expect(fonte).toContain("const [configLida, setConfigLida] = useState(false)");
    expect(fonte).toContain("if (!r.ok) throw new Error(`configuracoes ${r.status}`)");
    expect(fonte).toContain("'error' in data");
    expect(fonte).toContain("setConfigLida(true)");
    // Botão travado e aviso simples na tela.
    expect(fonte).toContain("disabled={salvando || !configLida}");
    expect(fonte).toContain("Não consegui ler a configuração salva. Recarregue a página para salvar");
    // Trava dentro das funções, não só no botão.
    for (const nome of ["const salvar = async", "const mudarTempoEstimado", "const mudarIdentidade"]) {
      const trecho = fonte.slice(fonte.indexOf(nome), fonte.indexOf(nome) + 320);
      expect(trecho).toContain("configLida");
    }
    // Horário já era travado sem leitura e continua.
    expect(fonte).toContain("previaFicticia || horarioLido");
  });

  test("GET do cardápio que falha trava salvar bairros/taxas (não apaga preço)", () => {
    expect(fonte).toContain("const [cardapioLido, setCardapioLido] = useState(false)");
    expect(fonte).toContain("if (!r.ok) throw new Error(`cardapio ${r.status}`)");
    expect(fonte).toContain("disabled={salvando || !cardapioLido}");
    const salvar = fonte.slice(fonte.indexOf("const salvarCardapio = async"), fonte.indexOf("const salvarCardapio = async") + 320);
    expect(salvar).toContain("if (!cardapioLido)");
  });
});
