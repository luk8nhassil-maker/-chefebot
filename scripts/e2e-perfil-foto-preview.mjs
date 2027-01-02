import fs from "node:fs/promises";
import path from "node:path";

function falhar(mensagem) {
  throw new Error(mensagem);
}

const playwrightPath = process.env.PLAYWRIGHT_MODULE_PATH;
if (!playwrightPath) falhar("PLAYWRIGHT_MODULE_PATH ausente");
const { chromium } = await import(playwrightPath);

const baseUrl = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
const outDir = process.env.PREVIEW_OUTPUT_DIR || "/tmp/perfil-foto-preview";
await fs.mkdir(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });

try {
  // Pontos, presentes, foto de perfil e ranking saíram das telas do cliente
  // (Brito, 2027-01-02). Este roteiro antes percorria essa tela; agora prova,
  // no navegador, que ela não volta e que a entrada dos bilhetes funciona.
  const proibidos = /pontos|estrela|ranking|fidelidade|presente|recompensa/i;
  const conferir = async (nome) => {
    const texto = await page.locator("body").innerText();
    const achado = texto.match(proibidos);
    if (achado) falhar(`${nome}: a tela do cliente voltou a falar de "${achado[0]}"`);
    await page.screenshot({ path: path.join(outDir, `${nome}.png`), fullPage: true });
  };

  for (const largura of [320, 390, 430]) {
    await page.setViewportSize({ width: largura, height: 844 });
    await page.goto(`${baseUrl}/cliente`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.getByRole("heading", { name: "Meus bilhetes" }).waitFor({ state: "visible", timeout: 60000 });
    await page.getByRole("button", { name: "Receber código no WhatsApp" }).waitFor({ state: "visible" });
    if (await page.getByRole("button", { name: /Preview local/ }).count()) falhar("Preview de fidelidade voltou à tela");
    const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (sobra > 0) falhar(`Entrada passa ${sobra}px da tela em ${largura}px`);
    await conferir(`entrada-bilhetes-${largura}`);
  }

  // Endereços antigos levam aos bilhetes, nunca a uma tela quebrada.
  for (const antigo of ["/cliente/jornada", "/cliente/ranking/campeoes"]) {
    const resposta = await page.request.get(`${baseUrl}${antigo}`, { maxRedirects: 0, timeout: 60000 });
    if (resposta.status() !== 307 || !(resposta.headers().location || "").endsWith("/cliente/pedidos")) {
      falhar(`${antigo} não levou aos bilhetes (${resposta.status()})`);
    }
  }

  await fs.writeFile(path.join(outDir, "resultado.json"), JSON.stringify({
    ok: true,
    baseUrl,
    validacoes: ["cliente_sem_pontos_nem_ranking", "entrada_dos_bilhetes", "enderecos_antigos_redirecionam"],
  }, null, 2));
} finally {
  await browser.close();
}
