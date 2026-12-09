"use client"

import { useCallback } from "react"
import { useParams, useRouter } from "next/navigation"
import ReceberContaSalao from "../../ReceberContaSalao"

export default function ReceberContaSalaoPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const comandaId = typeof params?.id === "string" ? params.id : ""
  const voltar = useCallback(() => router.replace("/salao"), [router])
  const sessaoExpirada = useCallback(() => router.replace("/salao/login"), [router])
  return <ReceberContaSalao key={comandaId} comandaId={comandaId} onVoltar={voltar} onSessaoExpirada={sessaoExpirada} />
}
