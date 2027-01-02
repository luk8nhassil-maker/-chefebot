import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  LIMITES_PONTO_PIZZARIA,
  mesmoPonto,
  moverPonto,
  pontoPizzariaValido,
  pontoSalvoDaConfig,
} from "./pontoPizzaria";

// Mesmo padrão dos demais testes desta tela: requisitos de UI travados
// estruturalmente na fonte + regra pura do ponto testada de verdade.
const fonte = readFileSync(fileURLToPath(new URL("./PontoPizzaria.tsx", import.meta.url)), "utf-8");
const pagina = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf-8");

describe("ponto da pizzaria — regra pura", () => {
  test("aceita só ponto completo dentro da área da cidade (mesma da API)", () => {
    expect(pontoPizzariaValido({ lat: -4.21, lng: -44.456 })).toBe(true);
    expect(pontoPizzariaValido({ lat: LIMITES_PONTO_PIZZARIA.latMin, lng: LIMITES_PONTO_PIZZARIA.lngMax })).toBe(true);
    expect(pontoPizzariaValido({ lat: -4.3, lng: -44.456 })).toBe(false);
    expect(pontoPizzariaValido({ lat: -4.21, lng: -44.3 })).toBe(false);
    expect(pontoPizzariaValido({ lat: Number.NaN, lng: -44.456 })).toBe(false);
    expect(pontoPizzariaValido(null)).toBe(false);
  });

  test("sem ponto salvo nada é inventado; ponto pela metade não vira origem", () => {
    expect(pontoSalvoDaConfig({})).toBeNull();
    expect(pontoSalvoDaConfig({ enderecoLat: -4.21 })).toBeNull();
    expect(pontoSalvoDaConfig({ enderecoLat: -4.21, enderecoLng: -44.456 })).toEqual({ lat: -4.21, lng: -44.456 });
  });

  test("ajuste fino move pouco e nunca sai da área", () => {
    const movido = moverPonto({ lat: -4.21, lng: -44.456 }, 0.00009, 0);
    expect(movido.lat).toBeCloseTo(-4.20991, 8);
    expect(moverPonto({ lat: LIMITES_PONTO_PIZZARIA.latMax, lng: -44.456 }, 1, 0).lat)
      .toBe(LIMITES_PONTO_PIZZARIA.latMax);
    expect(mesmoPonto({ lat: -4.21, lng: -44.456 }, { lat: -4.21, lng: -44.456 })).toBe(true);
    expect(mesmoPonto(null, { lat: -4.21, lng: -44.456 })).toBe(false);
  });
});

describe("/configuracoes — atendente marca o ponto da pizzaria uma vez", () => {
  test("a tela mostra o bloco para o atendente (fora do bloco só-admin) e guarda o ponto no estado", () => {
    expect(pagina).toContain("import PontoPizzaria from './PontoPizzaria'");
    expect(pagina).toContain("<PontoPizzaria");
    expect(pagina).toContain("onSalvo={ponto => setConfig(prev => ({ ...prev, ...ponto }))}");
    // O tipo carrega o ponto para o "Salvar Configurações" nunca apagá-lo.
    expect(pagina).toContain("enderecoLat?: number");
    expect(pagina).toContain("enderecoLng?: number");
    const bloco = pagina.slice(pagina.indexOf("{/* Ponto da pizzaria"), pagina.indexOf("{/* Horário */}"));
    expect(bloco).not.toContain("isAdmin");
  });

  test("pino já fixo no centro ao abrir; tocar/arrastar escolhe; nada salva sozinho", () => {
    expect(fonte).toContain("mapa.on('click'");
    expect(fonte).toContain("draggable: true");
    expect(fonte).toContain("marcador.on('dragend'");
    expect(fonte).toContain("Sem ponto");
    expect(fonte).toContain("Salvo ✓");
    expect(fonte).toContain("Não salvo");
    // Sem ponto salvo, o pino já nasce no centro da área ao abrir...
    expect(fonte).toContain("const exibido = rascunho ?? salvo ?? CENTRO_AREA_PIZZARIA");
    expect(fonte).toContain("criarOuMoverMarcador(exibidoRef.current)");
    expect(fonte).toContain("criarOuMoverMarcador(exibido)");
    // ...mas é só ponto de partida visual: salvar segue travado até mexer.
    expect(fonte).toContain("disabled={!alterado || salvando}");
    // Botão redundante de marcar no centro saiu.
    expect(fonte).not.toContain("Marcar no centro do mapa");
    expect(fonte).not.toContain("setCentro");
  });

  test("ajuste fino dentro do mapa, parte inferior, setinhas iguais e menores", () => {
    // Dentro do mapa (sobreposto, parte inferior), nunca fora dele.
    expect(fonte).toContain('aria-label="Ajuste fino do ponto"');
    expect(fonte).toContain("position: 'absolute', left: 10, bottom: 10, zIndex: 1000");
    expect(fonte).not.toContain("Ajuste fino:");
    // Menores para caber: botões de 36px.
    expect(fonte).toContain("width: 36, height: 36");
    // Todas iguais: um desenho só, mesma espessura, só gira a direção.
    expect(fonte).toContain('strokeWidth="2.5"');
    expect(fonte.match(/strokeWidth=/g)).toHaveLength(1);
    expect(fonte).toContain("{seta(0)}");
    expect(fonte).toContain("{seta(-90)}");
    expect(fonte).toContain("{seta(180)}");
    expect(fonte).toContain("{seta(90)}");
    // Tocar na setinha não vira toque no mapa.
    expect(fonte).toContain("e.stopPropagation()");
  });

  test("um botão abaixo do outro: usar minha localização, depois salvar ponto", () => {
    const coluna = fonte.slice(fonte.indexOf("Um botão abaixo do outro"));
    expect(coluna.indexOf("Usar minha localização")).toBeLessThan(coluna.indexOf("Salvar ponto da pizzaria"));
    expect(coluna).toContain("display: 'flex', flexDirection: 'column', gap: 8");
    expect(coluna).not.toContain("ao lado de Salvar");
  });

  test("salvar relê a configuração atual e só troca o ponto — não apaga o resto nem grava edição não salva", () => {
    const corpo = fonte.slice(fonte.indexOf("async function salvarPonto"), fonte.indexOf("const btnSecundario"));
    expect(corpo.indexOf("fetch('/api/configuracoes')")).toBeLessThan(corpo.indexOf("method: 'POST'"));
    expect(corpo).toContain("...atual");
    expect(corpo).toContain("enderecoLat: rascunho.lat");
    expect(corpo).toContain("enderecoLng: rascunho.lng");
    expect(corpo).toContain("horaAbertura: undefined");
    // Só comemora se a resposta trouxer o mesmo ponto gravado.
    expect(corpo).toContain("mesmoPonto(gravado, rascunho)");
    expect(corpo).toContain("Não consegui salvar o ponto. Confira a internet e tente de novo.");
  });

  test("trocar de ponto e voltar ao salvo são explícitos; erro é simples", () => {
    expect(fonte).toContain("Salvar novo ponto");
    expect(fonte).toContain("Voltar ao ponto salvo");
    expect(fonte).toContain("Esse ponto fica fora da área da cidade. Toque dentro do mapa.");
    expect(fonte).toContain("disabled={!alterado || salvando}");
  });

  test("botão de localização usa nome intuitivo e o MESMO pino de dentro do mapa", () => {
    expect(fonte).toContain("Usar minha localização");
    // Fonte única do pino: mapa e botão leem dela, nunca divergem.
    expect(fonte).toContain("const PINO_MAPA = {");
    expect(fonte).toContain("cor: '#d92323'");
    expect(fonte).toContain("raio: '50% 50% 50% 0'");
    // Dentro do mapa (divIcon) e no botão (JSX), os dois usam PINO_MAPA.
    expect(fonte).toContain("background:${PINO_MAPA.cor}");
    expect(fonte).toContain("background: PINO_MAPA.cor");
    expect(fonte).toContain("borderRadius: PINO_MAPA.raio");
    expect(fonte).toContain("rotate(-45deg)");
    // Nada de outro ícone no botão.
    expect(fonte).not.toContain("MapPin");
    expect(fonte).not.toContain("◎");
    expect(fonte).not.toContain("Estou na pizzaria");
    expect(fonte).toContain("onClick={usarMinhaLocalizacao}");
  });

  test("acessível e sem vidro: rótulos, setas de ajuste, aviso ao vivo, fundo sólido", () => {
    expect(fonte).toContain('aria-label="Mapa para marcar o ponto da pizzaria"');
    expect(fonte).toContain('aria-label="Mover pino para o norte"');
    expect(fonte).toContain("aria-live=\"polite\"");
    expect(fonte).toContain("keyboard: true");
    expect(fonte).not.toContain("backdropFilter");
    expect(fonte).not.toContain("blur(");
  });
});

describe("PontoPizzaria — prévia fictícia não salva de verdade", () => {
  test("salvar na prévia só marca na tela, antes de qualquer fetch", () => {
    const corpo = fonte.slice(fonte.indexOf("async function salvarPonto"), fonte.indexOf("const btnSecundario"));
    expect(corpo).toContain("if (previaFicticia)");
    expect(corpo).not.toContain("Prévia fictícia:");
    expect(corpo.indexOf("if (previaFicticia)")).toBeLessThan(corpo.indexOf("fetch('/api/configuracoes')"));
  });
});

describe("PontoPizzaria — card limpo (Lucas, 2027-01-02)", () => {
  test("sem emoji, sem texto longo e sem coordenadas; pino e botões aprovados intactos", () => {
    expect(fonte).not.toContain("📍");
    expect(fonte).not.toContain("ponto-pizzaria-ajuda");
    expect(fonte).not.toContain("toFixed(6)");
    expect(fonte).toContain("PINO_MAPA");
    expect(fonte).toContain("Usar minha localização");
    expect(fonte).toContain("Salvar ponto da pizzaria");
  });
});
