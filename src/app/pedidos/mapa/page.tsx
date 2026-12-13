import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa"
import styles from "./mapa.module.css"

export default async function MapaDeEntrega() {
  if (!await lerSessaoAdministrativa({ cookies: await cookies() })) redirect("/login?callbackUrl=%2Fpedidos%2Fmapa")
  return (
    <main className={styles.pagina}>
      <h1 className="sr-only">Mapa de entrega</h1>
      <iframe className={styles.editorMapa} title="Editor de bairros e taxas" src="/api/atendimento/mapa/editor" />
    </main>
  )
}
