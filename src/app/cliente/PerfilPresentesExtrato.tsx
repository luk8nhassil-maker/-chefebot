import { useEffect, useId, useRef, type ReactNode } from 'react'
import Image from 'next/image'
import { X } from 'lucide-react'

const ilustracoes = {
  presentes: {
    titulo: 'Meus presentes',
    src: '/cardapio/ilustracoes/perfil/presente-pocket.webp',
  },
  extrato: {
    titulo: 'Extrato de estrelas',
    src: '/cardapio/ilustracoes/bilhetes/bilhetes-vazio-3d.webp',
  },
} as const

export function PerfilPresentesExtrato({ kind, onClose, children }: {
  kind: keyof typeof ilustracoes
  onClose: () => void
  children: ReactNode
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const { titulo, src } = ilustracoes[kind]
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const trigger = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className="cf-mobile-sheet cf-profile-pocket-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose() }}
    >
      <button type="button" className="cf-mobile-sheet-close cf-profile-pocket-close" onClick={onClose} aria-label="Fechar">
        <X size={30} strokeWidth={2.5} aria-hidden="true" />
      </button>
      <div className="cf-profile-pocket-hero">
        <Image src={src} alt="" width={320} height={264} unoptimized />
        <h2 id={titleId}>{titulo}</h2>
      </div>
      {children}
    </dialog>
  )
}
