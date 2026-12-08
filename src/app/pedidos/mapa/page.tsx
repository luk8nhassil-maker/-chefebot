import { ArrowLeft, ExternalLink, MapPinned } from "lucide-react"
import { cookies } from "next/headers"
import Link from "next/link"
import { redirect } from "next/navigation"
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa"
import styles from "./mapa.module.css"

function urlEditorPiloto() {
  try {
    const url = new URL(process.env.EDITOR_MAPA_PILOTO_URL ?? "")
    if (url.protocol === "https:" && url.hostname.endsWith(".chatgpt.site") &&
      url.pathname === "/bairros" && !url.username && !url.password && !url.port && !url.search && !url.hash) {
      return url.href
    }
  } catch { /* Sem um destino válido, não abrir a ferramenta. */ }
  return null
}

export default async function MapaDeEntrega() {
  const sessao = await lerSessaoAdministrativa({ cookies: await cookies() })
  if (!sessao) redirect("/login?callbackUrl=%2Fpedidos%2Fmapa")
  if (sessao.role !== "admin" && sessao.role !== "dev") redirect("/pedidos")

  const editor = urlEditorPiloto()

  return (
    <main className={styles.pagina}>
      <Link href="/pedidos" prefetch={false} className={styles.voltar}>
        <ArrowLeft size={18} aria-hidden="true" /> Voltar aos pedidos
      </Link>
      <section className={styles.card} aria-labelledby="titulo-mapa">
        <MapPinned size={26} aria-hidden="true" />
        <h1 id="titulo-mapa">Mapa de entrega</h1>
        <p>Desenhe e ajuste os limites dos bairros no editor privado. Alterações feitas no piloto não mudam as áreas nem as taxas da loja.</p>
        {editor ? (
          <>
            <a className={styles.abrir} href={editor} target="_blank" rel="noopener noreferrer">
              Abrir editor do mapa <ExternalLink size={16} aria-hidden="true" />
            </a>
            <p className={styles.nota}>Abre em outra aba. O editor mantém o acesso da conta do ChatGPT autorizada no piloto.</p>
          </>
        ) : <p role="status">O acesso ao editor ainda não foi configurado neste ambiente.</p>}
      </section>
    </main>
  )
}
