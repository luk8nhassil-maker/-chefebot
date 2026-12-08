import { describe, expect, it, vi } from 'vitest'
import { identificarTipoFotoPerfil, prepararFotoPerfil } from './perfilFotoClient'

const ascii = (texto: string) => [...texto].map((c) => c.charCodeAt(0))
const ftyp = (major: string, compativel: string) => new Uint8Array([0, 0, 0, 20, ...ascii('ftyp' + major), 0, 0, 0, 0, ...ascii(compativel)])

describe('identificação do formato de foto pelo conteúdo', () => {
  it.each([
    [new Uint8Array([255, 216, 255]), 'image/jpeg'],
    [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), 'image/png'],
    [new Uint8Array(ascii('RIFF0000WEBP')), 'image/webp'],
    [new Uint8Array(ascii('GIF89a')), 'image/gif'],
    [new Uint8Array(ascii('BM')), 'image/bmp'],
    [ftyp('mif1', 'avif'), 'image/avif'],
    [ftyp('mif1', 'heix'), 'image/heic'],
    [ftyp('mif1', 'mif1'), 'image/heif'],
    [ftyp('mp42', 'isom'), null],
    [new Uint8Array(ascii('<svg')), null],
    [new Uint8Array(ascii('%PDF-')), null],
    [new Uint8Array([]), null],
  ])('identifica %s como %s', (bytes, mime) => {
    expect(identificarTipoFotoPerfil(bytes)).toBe(mime)
  })

  it('rejeita arquivo executivo, documento e SVG antes de qualquer decodificação', async () => {
    for (const texto of ['MZ', '%PDF-', '<svg xmlns="http://www.w3.org/2000/svg"/>']) {
      await expect(prepararFotoPerfil(new File([texto], 'disfarce.jpg', { type: 'image/jpeg' }))).rejects.toThrow('arquivo de imagem válido')
    }
  })

  it('rejeita um original muito grande antes de ler seu conteúdo', async () => {
    const slice = vi.fn()
    await expect(prepararFotoPerfil({ size: 33 * 1024 * 1024, slice } as unknown as File)).rejects.toThrow('32 MB')
    expect(slice).not.toHaveBeenCalled()
  })
})
