// Toggle do robô novo (pacote ChefBot), controlado pelo botão Ativar/Pausar
// do card WhatsApp na tela de Pedidos. Desligado (padrão), o robô antigo
// roda exatamente como antes; ligado, o pacote novo assume o atendimento.
export const CHAVE_ROBO_NOVO = "robo_novo_ativo";

type RedisMinimo = { get: <T>(chave: string) => Promise<T | null> };

export async function lerRoboNovoAtivo(redis: RedisMinimo): Promise<boolean> {
  try {
    return (await redis.get<boolean>(CHAVE_ROBO_NOVO)) === true;
  } catch {
    return false;
  }
}
