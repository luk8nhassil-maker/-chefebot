import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const fonte=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
it("carrega lista novamente ao abrir e distingue lista indisponível da vazia",()=>{
 const lista=fonte.slice(fonte.indexOf("async function carregarEntregadores(pedidoId: string)"),fonte.indexOf("function confirmarEscolhaEntregador"));
 expect(lista).toContain('fetch(`/api/entregadores?pedidoId=${encodeURIComponent(pedidoId)}`, { cache: "no-store", signal: consulta.signal })');
 expect(lista).toContain('if (!resposta.ok)');
 expect(lista).toContain('estado: "erro", lista: []');
 expect(lista).toContain('.filter((e: Entregador) => e.ativo)');
 expect(lista).toContain('void carregarEntregadores(pedidoId)');
});
it("o modal abre pelo avanço, pendência e status manual sem usar a lista como condição",()=>{
 expect(fonte).toMatch(/destino === "saiu_entrega" && !isPedidoDineIn\(pedido\) && !isPedidoRetirada\(pedido\)\) \{\s*abrirEscolhaEntregador\(pedido.id, estadoVisto, "avancar"\)/);
 expect(fonte).toContain("avancarStatus(p.id, opt.value)");
 expect(fonte).toMatch(/opcao.status === "saiu_entrega" && pendencia.modalidade === "delivery"\) \{\s*abrirEscolhaEntregador/);
 expect(fonte).toMatch(/novoStatus === "saiu_entrega"[^\n]+!opcoes\?\.escolhaEntregaConfirmada[^\n]+\) \{\s*abrirEscolhaEntregador/);
});
it("só lista pronta confirma e o PATCH envia apenas a identificação",()=>{
 const confirmacao=fonte.slice(fonte.indexOf("function confirmarEscolhaEntregador"),fonte.indexOf("// Fila, comanda e detalhe"));
 expect(confirmacao).toContain('entregadores.estado !== "pronto"');
 expect(confirmacao).toContain("escolhaEntregaConfirmada: true");
 expect(confirmacao).toContain("entregador ? { id: entregador.id } : undefined");
 const modal=fonte.slice(fonte.indexOf("{/* A lista é atualizada ao abrir;"),fonte.indexOf("{/* Confirmação: arquivar entregues"));
 expect(modal.indexOf('entregadores.estado === "pronto"')).toBeLessThan(modal.indexOf("Sair sem enviar link · cliente vê a rota até a casa"));
 // A atendente vê a consequência na escolha: sem link, cliente abre o mapa
 expect(fonte).toContain("Saiu sem motoboy acionado, cliente no mapa aguardando localização");
 expect(fonte).not.toContain("cliente sem mapa");
 expect(modal).not.toMatch(/montarLinkAcesso|window\.open/);
});
