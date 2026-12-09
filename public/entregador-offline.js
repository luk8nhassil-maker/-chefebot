'use strict';
const chave = 'chefe_entrega_ativa_v1';
const estado = document.querySelector('#estado');
const corrida = document.querySelector('#corrida');
const registrar = document.querySelector('#registrar');
let rota;
function ler() {
  // Um novo convite não é uma retomada do acesso verificado neste aparelho.
  if (location.hash || location.search) return null;
  try {
    const r = JSON.parse(localStorage.getItem(chave) || 'null');
    const agora = Date.now();
    if (r && typeof r.pedidoId === 'string' && typeof r.dono === 'string' &&
        typeof r.endereco === 'string' && r.endereco.length <= 380 && Number.isFinite(r.limite) &&
        r.limite > agora && r.limite <= agora + 4 * 60 * 60_000 && typeof r.versao === 'string' &&
        typeof r.semPino === 'boolean' && typeof r.pendente === 'boolean') return r;
    localStorage.removeItem(chave);
  } catch {}
  return null;
}
function atualizar() {
  rota = ler();
  corrida.hidden = !rota;
  if (!rota) { estado.textContent = 'Não há entrega salva neste celular. Volte quando a internet voltar.'; return; }
  estado.textContent = rota.pendente ? 'Entrega aguardando envio. Abra o painel quando a internet voltar para confirmar na loja.' :
    'Última entrega salva neste celular. Confira o endereço; os dados podem ter mudado.';
  document.querySelector('#bilhete').textContent = Number.isSafeInteger(rota.numero) && rota.numero > 0 ?
    'Entrega #' + rota.numero : 'Entrega em andamento';
  document.querySelector('#endereco').textContent = rota.endereco;
  registrar.disabled = rota.pendente;
  const pontos = rota.trajeto;
  const valido = Array.isArray(pontos) && pontos.length >= 2 && pontos.length <= 250 && pontos.every(p => Array.isArray(p) &&
    p.length === 2 && typeof p[0] === 'number' && Math.abs(p[0]) <= 180 && typeof p[1] === 'number' && Math.abs(p[1]) <= 90);
  document.querySelector('#figura').hidden = !valido;
  if (!valido) return;
  const x = pontos.map(p => p[0]), y = pontos.map(p => p[1]);
  const minX = Math.min(...x), maxY = Math.max(...y);
  const escala = Math.min(270 / Math.max(Math.max(...x) - minX, 1e-7), 120 / Math.max(maxY - Math.min(...y), 1e-7));
  const svg = pontos.map(([lng, lat]) => [15 + (lng - minX) * escala, 15 + (maxY - lat) * escala]);
  document.querySelector('#trajeto').setAttribute('points', svg.map(p => p.map(n => n.toFixed(1)).join(',')).join(' '));
  document.querySelector('#destino').setAttribute('cx', String(svg.at(-1)[0]));
  document.querySelector('#destino').setAttribute('cy', String(svg.at(-1)[1]));
}
registrar.addEventListener('click', () => {
  const atual = ler();
  if (!atual || !rota || atual.pedidoId !== rota.pedidoId || atual.versao !== rota.versao || atual.pendente) { atualizar(); return; }
  try { localStorage.setItem(chave, JSON.stringify({...atual, pendente: true})); atualizar(); }
  catch { estado.textContent = 'Não consegui guardar a confirmação. Tente novamente quando houver internet.'; }
});
document.querySelector('#limpar').addEventListener('click', () => {
  try { localStorage.removeItem(chave); } catch {}
  atualizar();
});
window.addEventListener('storage', atualizar);
window.addEventListener('online', () => {
  if (ler()) location.replace('/entregador');
});
setInterval(atualizar, 30_000);
atualizar();
