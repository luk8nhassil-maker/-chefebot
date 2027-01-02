// Agenda de recuperação das filas do WhatsApp (entrada e saída) no QStash.
//
// É só rede de segurança: o caminho normal acorda o processador na hora, a
// cada mensagem. De 5 em 5 minutos, as duas agendas juntas gastavam 576 dos
// 1.000 avisos diários do plano, mesmo com a loja fechada, e em 30 e
// 31/12/2026 a cota acabou por volta das 21h, com clientes sendo atendidos
// (falha ao vigiar Pix e ao agendar o lembrete). De 15 em 15 são 192 por dia.
export const CRON_RECUPERACAO_FILA_WHATSAPP = "*/15 * * * *";

// A agenda gravada no QStash só é atualizada na primeira mensagem depois da
// publicação. Até lá a antiga continua válida, não é defeito.
const CRONS_ACEITOS: readonly unknown[] = [CRON_RECUPERACAO_FILA_WHATSAPP, "*/5 * * * *"];
export const cronRecuperacaoAceito = (cron: unknown) => CRONS_ACEITOS.includes(cron);

// Duas rodadas da agenda mais folga: uma rodada perdida não vira alarme.
export const MINUTOS_PROCESSADOR_RECENTE = 35;
