'use client'
import { useState } from 'react'
import { Ranking3Experience, type PainelRanking3 } from '@/app/cliente/Ranking3Experience'

export default function Ranking3Preview() {
  const [comPremio, setComPremio] = useState(false)
  const painel: PainelRanking3 = {
    atualizando: false, liga: 1, posicao: 4, score: 12,
    janela: { id: 'r3-2026-10-20-0', indice: 0, inicio: '2026-10-20T06:00:00.000Z', fim: '2026-11-19T06:00:00.000Z' },
    conquistaAnterior: null,
    lista: [{ posicao: 1, score: 30, eVoce: false }, { posicao: 4, score: 12, eVoce: true }],
    premios: comPremio ? [{ id: 'r3-2026-10-20-0-liga-1', temporadaId: 'r3-2026-10-20-0', liga: 1, tetoCents: 5000, concedidoEm: '2026-11-19T06:00:00.000Z', estado: 'disponivel', proximoAvisoEm: 0, revisao: 0, pedidoId: undefined }] : [],
  }
  return <main style={{ width: '100%', maxWidth: 540, margin: '0 auto', padding: 16 }}>
    <p role="status">AMBIENTE SINTÉTICO · sem clientes, Redis, Pix, WhatsApp ou pedidos reais</p>
    <label style={{ display: 'block', padding: 12 }}><input type="checkbox" checked={comPremio} onChange={(e) => setComPremio(e.target.checked)} /> Demonstrar prêmio disponível</label>
    <Ranking3Experience painel={painel} onClose={() => setComPremio(false)} previewSeguro />
  </main>
}
