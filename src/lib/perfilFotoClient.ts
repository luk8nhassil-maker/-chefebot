/** A imagem original fica no aparelho; apenas o avatar reencodado é enviado. */
const LIMITE_ORIGINAL = 32 * 1024 * 1024
const LIMITE_AVATAR = 160 * 1024
const LADO_AVATAR = 512
const MAX_PIXELS = 55_000_000
const BRANDS_AVIF = new Set(['avif', 'avis'])
const BRANDS_HEIC = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs'])

export function identificarTipoFotoPerfil(bytes: Uint8Array): string | null {
  const ascii = (inicio: number, fim: number) => String.fromCharCode(...bytes.subarray(inicio, fim))
  const prefixo = (...valores: number[]) => bytes.length >= valores.length && valores.every((n, i) => bytes[i] === n)
  if (prefixo(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (prefixo(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return 'image/gif'
  if (ascii(0, 2) === 'BM') return 'image/bmp'
  if (prefixo(0, 0, 1, 0)) return 'image/x-icon'
  if (prefixo(0x49, 0x49, 0x2a, 0) || prefixo(0x4d, 0x4d, 0, 0x2a)) return 'image/tiff'
  if (prefixo(0xff, 0x0a) || prefixo(0, 0, 0, 12, 0x4a, 0x58, 0x4c, 0x20, 0x0d, 0x0a, 0x87, 0x0a)) return 'image/jxl'
  if (bytes.length >= 16 && ascii(4, 8) === 'ftyp') {
    const fim = Math.min(bytes.length, new DataView(bytes.buffer, bytes.byteOffset).getUint32(0))
    const marcas = [ascii(8, 12)]
    for (let i = 16; i + 4 <= fim; i += 4) marcas.push(ascii(i, i + 4))
    if (marcas.some((marca) => BRANDS_AVIF.has(marca))) return 'image/avif'
    if (marcas.some((marca) => BRANDS_HEIC.has(marca))) return 'image/heic'
    if (marcas.some((marca) => marca === 'mif1' || marca === 'msf1')) return 'image/heif'
  }
  return null
}

async function decodificarFoto(origem: Blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(origem, { imageOrientation: 'from-image' })
      return { fonte: bitmap, largura: bitmap.width, altura: bitmap.height, liberar: () => bitmap.close() }
    } catch {
      // Safari pode abrir formatos na tag de imagem que não abre via ImageBitmap.
    }
  }
  const url = URL.createObjectURL(origem)
  try {
    const imagem = new Image()
    await new Promise<void>((resolve, reject) => {
      imagem.onload = () => resolve()
      imagem.onerror = () => reject(new Error('Este navegador não conseguiu abrir essa imagem. Tente usar JPG ou PNG.'))
      imagem.src = url
    })
    return { fonte: imagem, largura: imagem.naturalWidth, altura: imagem.naturalHeight, liberar: () => URL.revokeObjectURL(url) }
  } catch (erro) {
    URL.revokeObjectURL(url)
    throw erro
  }
}

export async function prepararFotoPerfil(file: File): Promise<File> {
  if (!file.size) throw new Error('Escolha um arquivo de imagem válido.')
  if (file.size > LIMITE_ORIGINAL) throw new Error('Escolha uma imagem de até 32 MB.')
  const tipoOriginal = identificarTipoFotoPerfil(new Uint8Array(await file.slice(0, 256).arrayBuffer()))
  if (!tipoOriginal) throw new Error('Escolha um arquivo de imagem válido. Documentos e SVG não são aceitos.')

  // Não dependemos de file.type ou da extensão (alguns seletores informam MIME vazio ou genérico).
  const { fonte, largura, altura, liberar } = await decodificarFoto(file.slice(0, file.size, tipoOriginal))
  const canvas = document.createElement('canvas')
  try {
    if (!largura || !altura || largura * altura > MAX_PIXELS) {
      throw new Error('A imagem é grande demais. Escolha uma com até 55 megapixels.')
    }
    const lado = Math.min(largura, altura)
    canvas.width = canvas.height = Math.min(lado, LADO_AVATAR)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Não conseguimos preparar essa foto.')
    // O canvas cria uma foto nova, recortada, sem EXIF/GPS nem animação.
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(fonte, Math.floor((largura - lado) / 2), Math.floor((altura - lado) / 2), lado, lado, 0, 0, canvas.width, canvas.height)
  } finally {
    liberar()
  }

  const gerar = (tipo: string, qualidade: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, tipo, qualidade))
  for (const [tipo, qualidade] of [['image/webp', 0.82], ['image/webp', 0.68], ['image/jpeg', 0.75], ['image/jpeg', 0.6]] as const) {
    const blob = await gerar(tipo, qualidade)
    if (blob && blob.type === tipo && blob.size > 0 && blob.size <= LIMITE_AVATAR) {
      return new File([blob], tipo === 'image/webp' ? 'perfil.webp' : 'perfil.jpg', { type: blob.type })
    }
  }
  throw new Error('Não conseguimos reduzir essa foto. Escolha outra imagem.')
}
