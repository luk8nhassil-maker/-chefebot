// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { guardarRotaOffline, lerRotaOffline } from './rotaOffline'

const raiz = process.cwd()
const html = readFileSync(resolve(raiz, 'public/entregador-offline.html'), 'utf8')
const script = readFileSync(resolve(raiz, 'public/entregador-offline.js'), 'utf8')
const sw = readFileSync(resolve(raiz, 'public/sw.js'), 'utf8')
const iniciarShell = (url: string) => {
  const shellEventos = new EventTarget()
  new Function('document', 'localStorage', 'location', 'window', 'setInterval', script)(
    document, localStorage, new URL(url, 'https://teste.local'), shellEventos, vi.fn()
  )
}
afterEach(() => { localStorage.clear(); document.body.innerHTML = '' })
it('abre só a cópia estática do entregador, sem interceptar API, e permite registrar intenção offline sem simular baixa',()=>{
  expect(sw).toContain('if (url.pathname.startsWith("/api/")) return;')
  expect(sw).toContain('if (url.pathname === "/entregador")')
  expect(sw).toContain('const ENTREGADOR_OFFLINE_URL = "/entregador-offline.html"')
  document.body.innerHTML = new DOMParser().parseFromString(html,'text/html').body.innerHTML
  guardarRotaOffline({dono:'r1',pedidoId:'p1',numero:44,endereco:'Rua fictícia, 99',limite:Date.now()+60_000,
    versao:'a'.repeat(64),semPino:false,pendente:false,trajeto:[[-44.45,-4.21],[-44.449,-4.209],[-44.448,-4.208]]})
  iniciarShell('/entregador')
  expect(document.querySelector('#corrida')).not.toHaveAttribute('hidden')
  expect(document.querySelector('#bilhete')).toHaveTextContent('Entrega #44')
  expect(document.querySelector('#endereco')).toHaveTextContent('Rua fictícia, 99')
  expect(document.querySelector('#trajeto')).toHaveAttribute('points',expect.stringMatching(/^[\d .,]+$/))
  document.querySelector<HTMLButtonElement>('#registrar')!.click()
  expect(document.querySelector('#estado')).toHaveTextContent('Entrega aguardando envio')
  expect(lerRotaOffline()?.pendente).toBe(true)
  iniciarShell('/entregador')
  expect(document.querySelector('#registrar')).toBeDisabled()
  iniciarShell('/entregador#acesso=novo-convite')
  expect(document.querySelector('#corrida')).toHaveAttribute('hidden')
})
