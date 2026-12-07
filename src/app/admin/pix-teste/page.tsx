import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa";
import { autorizarPixTeste } from "@/lib/pixTestePrivado";
import PixTestePanel from "./PixTestePanel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pix de teste | ChefeBot", robots: { index: false, follow: false } };

export default async function PixTestePage() {
  const sessao = await lerSessaoAdministrativa({ cookies: await cookies() });
  if (!autorizarPixTeste(sessao)) notFound();
  return <PixTestePanel />;
}
