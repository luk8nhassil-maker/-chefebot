import { describe, expect, it, vi } from 'vitest'
import { consultarAdmin } from './carregamento'

describe('Prazo da consulta do Admin', () => {
  it('cancela uma consulta travada sem exigir API nova de abortamento', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async (_: string, opts: RequestInit) => new Promise((_resolve, reject) => {
      opts.signal?.addEventListener('abort', () => reject(new Error('tempo de espera excedido')), { once: true })
    })))
    try {
      const resultado = expect(consultarAdmin('/api/orders?historico=true', Array.isArray)).rejects.toThrow('tempo de espera excedido')
      await vi.advanceTimersByTimeAsync(12000)
      await resultado
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })
})
