import { ArrowLeft } from "lucide-react"
import { cookies } from "next/headers"
import Link from "next/link"
import { redirect } from "next/navigation"
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa"
import { areasMapaEditor, REVISAO_MAPA_BASE } from "@/lib/editorAreasMapa.server"
import EditorAreas from "./EditorAreas"
import styles from "./mapa.module.css"

export default async function MapaDeEntrega() {
  if (!await lerSessaoAdministrativa({ cookies: await cookies() })) redirect("/login?callbackUrl=%2Fpedidos%2Fmapa")
  return (
    <main className={styles.pagina}>
      <Link href="/pedidos" prefetch={false} className={styles.voltar}>
        <ArrowLeft size={18} aria-hidden="true" /> Voltar aos pedidos
      </Link>
      <h1>Mapa de entrega</h1>
      <p>Edite os limites dos bairros e salve um rascunho. O mapa dos clientes e as taxas não mudam.</p>
      <EditorAreas areas={areasMapaEditor} base={REVISAO_MAPA_BASE} />
    </main>
  )
}
