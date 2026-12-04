import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ler = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const page = ler("./page.tsx");
const settings = ler("../page.tsx");
const shell = ler("../../../components/PanelShell.tsx");

describe("Nota fiscal: autoatendimento do dono, sem liberar emissões", () => {
  it("exige sessão verificada e papel de dono no servidor", () => {
    expect(page).toContain("verifyToken(token)");
    expect(page).toContain('user.role !== "admin"');
    expect(page).toContain('redirect("/login?callbackUrl=/configuracoes/nota-fiscal")');
  });
  it("reaproveita a rota, o cadastro do emitente e o painel de emissão", () => {
    const painel = ler("./PainelNfce.tsx");
    expect(page).toContain("<PainelNfce homologacaoLocal={modoHomologacaoLocal()} />");
    expect(painel).toContain('href="/configuracoes/nota-fiscal/dados"');
    expect(painel).toContain("Aguardando autorização em homologação.");
    expect(painel).toContain("Emissão real bloqueada");
  });
  it("mostra Nota fiscal na sidebar Gestão somente para admin, com destaque na rota", () => {
    expect(shell).toContain('admin = JSON.parse(decoded)?.role === "admin"');
    expect(shell).toContain("{mostrarNotaFiscal && (");
    expect(shell).toContain('router.push("/configuracoes/nota-fiscal")');
    expect(shell).toContain('aria-current={onNotaFiscal ? "page" : undefined}');
    expect(shell).toContain('pathname.startsWith("/configuracoes") && !onNotaFiscal');
  });
  it("apenas dono vê acesso na tela de configurações", () => {
    expect(settings).toContain("getUserRole() === 'admin'");
    expect(settings).toContain("router.push('/configuracoes/nota-fiscal')");
  });
});
