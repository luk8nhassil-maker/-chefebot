import Link from 'next/link'

export default function LinkIdentificacoes() {
  return (
    <Link href="/admin/fidelidade/identificacoes" style={{ display: 'inline-block', marginBottom: 10, fontSize: 13, fontWeight: 700, color: 'var(--foreground)', textDecoration: 'underline' }}>
      Conferir quem ganhou prêmio
    </Link>
  )
}
