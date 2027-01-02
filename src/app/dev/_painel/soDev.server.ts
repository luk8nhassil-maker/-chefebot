import { cookies } from 'next/headers'
import { verifyToken } from '@/lib/auth'

/** Quem está pedindo é desenvolvedor? */
export async function soDev(): Promise<boolean> {
  const token = (await cookies()).get('auth-token')?.value
  return Boolean(token) && (await verifyToken(token!))?.role === 'dev'
}
