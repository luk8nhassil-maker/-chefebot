/** `aoFalhar` recebe só o tipo da falha (ex.: http_401 = chave, http_429 = crédito ou limite). */
export async function transcreverAudio(
  base64: string,
  mimeType: string,
  aoFalhar: (motivo: string) => Promise<void> | void = () => {},
): Promise<string | null> {
  let motivo: string
  try {
    const buffer = Buffer.from(base64, 'base64')
    const ext = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp4') ? 'mp4' : 'mp3'
    const blob = new Blob([buffer], { type: mimeType })
    const formData = new FormData()
    formData.append('file', blob, `audio.${ext}`)
    formData.append('model', 'whisper-1')
    formData.append('language', 'pt')
    const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: formData,
      signal: AbortSignal.timeout(15_000),
    })
    if (response.ok) {
      const data = await response.json()
      // Áudio sem fala volta vazio: não é falha do serviço.
      return (typeof data.text === 'string' && data.text.trim()) || null
    }
    motivo = `http_${response.status}`
  } catch (err) {
    motivo = err instanceof Error ? err.name : 'erro_desconhecido'
  }
  await aoFalhar(motivo)
  return null
}
