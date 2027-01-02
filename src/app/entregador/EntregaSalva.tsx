import { lerRotaOffline } from './rotaOffline'

// Cópia da entrega em andamento guardada neste celular (até 4 h). Aparece
// quando a lista da loja não está disponível, para o entregador não perder o
// endereço no meio da rua. Só é montada no navegador, depois do primeiro
// carregamento, então ler o armazenamento aqui não diverge do servidor.
export default function EntregaSalva({ semSessao = false }: { semSessao?: boolean }) {
  const rota = lerRotaOffline()
  if (!rota) return null
  const nome = rota.numero ? `Entrega #${rota.numero}` : 'Entrega em andamento'
  return (
    <section aria-label="Entrega salva neste celular" style={{ width: '100%', maxWidth: '360px', margin: '20px auto 0', background: 'var(--surface)', border: '1px solid var(--primary)', borderRadius: '14px', padding: '18px', color: 'var(--foreground)' }}>
      <h2 style={{ fontSize: '17px', fontWeight: 700, marginBottom: '8px' }}>{nome}</h2>
      <p style={{ fontSize: '15px', fontWeight: 500, lineHeight: 1.5 }}>📍 {rota.endereco}</p>
      <p role="status" style={{ marginTop: '10px', fontSize: '13px', lineHeight: 1.5, color: rota.pendente ? 'var(--attention-text)' : 'var(--foreground-secondary)' }}>
        {rota.pendente
          ? semSessao
            ? 'Seu acesso venceu e a loja ainda não recebeu a confirmação desta entrega. Ela está guardada aqui e será enviada quando você entrar com o novo link.'
            : 'A confirmação desta entrega está guardada aqui e será enviada quando o sinal voltar.'
          : 'Endereço salvo neste celular. Os dados podem ter mudado.'}
      </p>
      {!rota.pendente && <a href="/entregador-offline.html" style={{ display: 'block', marginTop: '12px', padding: '12px', borderRadius: '10px', background: 'var(--surface-secondary)', color: 'var(--foreground)', fontSize: '14px', fontWeight: 700, textAlign: 'center' }}>Registrar entrega sem internet</a>}
    </section>
  )
}
