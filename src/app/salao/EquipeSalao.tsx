"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { UserRoundPlus } from "lucide-react"
import { formatarTelefoneExibicao, normalizarTelefoneBrasil } from "@/lib/telefone"
import css from "./equipe-salao.module.css"

type Pessoa = { id: string; nome: string; whatsapp: string }
const api = "/api/salao/equipe"
function lerPessoas(dados: unknown): Pessoa[] {
  if (!dados || typeof dados !== "object" || !("pessoas" in dados) || !Array.isArray(dados.pessoas)) throw new Error("Lista inválida")
  return dados.pessoas.filter((p): p is Pessoa => !!p && typeof p.id === "string" && typeof p.nome === "string" && typeof p.whatsapp === "string")
}

export function useAcessoEquipeSalao(controleExterno?: boolean) {
  const [autorizado, setAutorizado] = useState(false)
  useEffect(() => {
    if (controleExterno !== undefined) return
    const ctrl = new AbortController()
    const prazo = setTimeout(() => ctrl.abort(), 8000)
    void fetch(api + "?capacidade=1", { cache: "no-store", credentials: "same-origin", signal: ctrl.signal })
      .then(r => { if (!ctrl.signal.aborted && r.ok) setAutorizado(true) })
      .catch(() => {})
      .finally(() => clearTimeout(prazo))
    return () => { clearTimeout(prazo); ctrl.abort() }
  }, [controleExterno])
  return controleExterno ?? autorizado
}

export default function EquipeSalao({ autorizado: controleExterno }: { autorizado?: boolean }) {
  const autorizado = useAcessoEquipeSalao(controleExterno)
  const [aberto, setAberto] = useState(false)
  const [pessoas, setPessoas] = useState<Pessoa[]>([])
  const [nome, setNome] = useState("")
  const [telefone, setTelefone] = useState("")
  const [carregando, setCarregando] = useState(false)
  const [falhaLista, setFalhaLista] = useState(false)
  const [aviso, setAviso] = useState("")
  const [erro, setErro] = useState("")
  const [ocupado, setOcupado] = useState<string | null>(null)
  const gravando = useRef(false)
  const numero = normalizarTelefoneBrasil(telefone)?.nacional



  async function carregar() {
    const ctrl = new AbortController()
    const prazo = setTimeout(() => ctrl.abort(), 8000)
    setCarregando(true)
    setFalhaLista(false)
    try {
      const res = await fetch(api, { cache: "no-store", credentials: "same-origin", signal: ctrl.signal })
      if (res.status === 401 || res.status === 403) {
        setErro("Sua conta da equipe não está disponível. Volte pelo Atendimento e entre novamente.")
        setFalhaLista(true)
        return
      }
      if (!res.ok) throw new Error("Lista indisponível")
      setPessoas(lerPessoas(await res.json()))
    } catch {
      setFalhaLista(true)
      setErro("Não consegui carregar a equipe. Tente de novo.")
    } finally {
      clearTimeout(prazo)
      setCarregando(false)
    }
  }

  function alternar() {
    if (gravando.current || carregando) return
    setAberto(!aberto)
    if (!aberto) {
      setErro("")
      setAviso("")
      void carregar()
    }
  }

  async function executar(acao: "cadastrar" | "enviar", pessoa?: Pessoa) {
    if (gravando.current || (acao === "cadastrar" && (!numero || !nome.trim())) || (acao === "enviar" && !pessoa)) return
    gravando.current = true
    setOcupado(pessoa?.id ?? "salvando")
    setErro("")
    setAviso("")
    const ctrl = new AbortController()
    const prazo = setTimeout(() => ctrl.abort(), 10000)
    try {
      const res = await fetch(api, {
        method: "POST", credentials: "same-origin", signal: ctrl.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(acao === "cadastrar" ? { acao, nome: nome.trim(), whatsapp: numero } : { acao, id: pessoa?.id }),
      })
      const dados = await res.json().catch(() => null)
      if (!res.ok || dados?.ok !== true) {
        setErro(typeof dados?.error === "string" ? dados.error : "Não consegui confirmar a ação. Confira antes de tentar de novo.")
        return
      }
      if (acao === "enviar") {
        if (dados.linkEnviado === true) setAviso("Link enviado pelo WhatsApp.")
        else setErro("Não consegui confirmar se o link foi enviado.")
      } else {
        setNome("")
        setTelefone("")
        setAviso("Pessoa cadastrada. Nenhum link foi enviado.")
        await carregar()
      }
    } catch {
      setErro("Não consegui confirmar. Confira antes de tentar de novo.")
    } finally {
      clearTimeout(prazo)
      gravando.current = false
      setOcupado(null)
    }
  }

  function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    void executar("cadastrar")
  }

  if (!autorizado) return null
  return (
    <section className={css.area} aria-label="Equipe do Salão">
      <button type="button" className={css.atalho} aria-expanded={aberto} aria-controls="salao-equipe-cadastro" disabled={!!ocupado} onClick={alternar}><UserRoundPlus size={18} aria-hidden="true" /> Equipe do Salão</button>
      {aberto && <div className={css.conteudo} id="salao-equipe-cadastro">
        <h2>Acesso pelo celular</h2>
        <p>Cadastre o WhatsApp de cada pessoa. Só quem receber o convite pode entrar pelo link.</p>
        {carregando && <p role="status">Carregando equipe…</p>}
        {aviso && <p role="status">{aviso}</p>}
        {erro && <p role="alert" className={css.erro}>{erro}</p>}
        {falhaLista && !carregando && <button type="button" onClick={() => { setErro(""); void carregar() }}>Tentar de novo</button>}
        {!carregando && !falhaLista && <>
          <form className={css.form} onSubmit={salvar}>
            <label>Nome<input required autoComplete="off" maxLength={80} value={nome} disabled={!!ocupado} onChange={e => setNome(e.target.value)} /></label>
            <label>WhatsApp com DDD<input type="tel" required autoComplete="off" value={telefone} disabled={!!ocupado} onChange={e => setTelefone(e.target.value.replace(/[^0-9+ ().-]/g, "").slice(0, 22))} /></label>
            <button type="submit" className={css.primario} disabled={!!ocupado || !numero || !nome.trim()}>{ocupado === "salvando" ? "Salvando…" : "Cadastrar"}</button>
          </form>
          {pessoas.length > 0 && <ul className={css.lista} aria-label="Pessoas cadastradas">
            {pessoas.map(p => <li key={p.id}>
              <div><strong>{p.nome}</strong><small>{formatarTelefoneExibicao(p.whatsapp)}</small></div>
              <button type="button" aria-label={"Enviar link para " + p.nome} disabled={!!ocupado} onClick={() => void executar("enviar", p)}>{ocupado === p.id ? "Enviando…" : "Enviar link"}</button>
            </li>)}
          </ul>}
        </>}
      </div>}
    </section>
  )
}
