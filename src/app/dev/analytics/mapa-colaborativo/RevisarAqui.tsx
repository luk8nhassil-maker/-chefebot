'use client'
import { useContext, useState, type ReactNode } from 'react'
import { AquiContexto } from '@/components/TelaAqui'

/** Confirmar ou ignorar sem sair da página em que o mapa foi aberto. */
export default function RevisarAqui({ salvar, children }: { salvar: (form: FormData) => Promise<string>; children: ReactNode }) {
  const { ir } = useContext(AquiContexto)
  const [salvando, setSalvando] = useState(false)
  return <form action={async form => {
    if (salvando) return
    setSalvando(true)
    const resultado = await salvar(form).catch(() => 'indisponivel')
    ir?.('?revisao=' + resultado)
    setSalvando(false)
  }}><fieldset disabled={salvando} style={{ display: 'flex', gap: 8, border: 'none', margin: 0, padding: 0, opacity: salvando ? 0.5 : 1 }}>{children}</fieldset></form>
}
