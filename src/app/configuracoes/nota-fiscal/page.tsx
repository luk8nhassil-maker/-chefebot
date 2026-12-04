import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import PanelShell from "@/components/PanelShell";
import { verifyToken } from "@/lib/auth";
import { modoHomologacaoLocal } from "@/lib/fiscal/nfce/ambiente.server";
import PainelNfce from "./PainelNfce";

export const dynamic = "force-dynamic";

export default async function NotaFiscalCadastroProprio() {
  const token = (await cookies()).get("auth-token")?.value;
  const user = token ? await verifyToken(token) : null;
  if (!user) redirect("/login?callbackUrl=/configuracoes/nota-fiscal");
  if (user.role !== "admin") redirect("/configuracoes");

  return (
    <PanelShell showGestaoNav>
      <main className="mx-auto grid w-full max-w-4xl gap-5 px-4 py-6 pb-16">
        <Link href="/configuracoes" className="text-sm underline">Voltar às configurações</Link>
        <header>
          <h1 className="text-2xl font-bold">Nota fiscal da pizzaria</h1>
          <p className="mt-1 text-sm">Emissão manual de NFC-e, modelo 65.</p>
        </header>
        <PainelNfce homologacaoLocal={modoHomologacaoLocal()} />
      </main>
    </PanelShell>
  );
}
