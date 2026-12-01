// Quando o TáNaLista confere o mínimo de participantes (job event-min-check
// do pg_cron, a cada 15 minutos): normalmente 12 horas antes do início.
//
// Evento criado (ou remarcado) com menos de 24h entre a criação e o início
// não tem conferência nem cancelamento automáticos — o prazo é curto demais
// para contar com o job rodando de fundo, e cancelar por não atingir o
// mínimo bloquearia um evento de última hora sem o organizador poder reagir
// a tempo. Nesses casos min_check_at fica nulo, e o cancelamento por mínimo
// não atingido passa a ser sempre manual, a critério do organizador.
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

export function minCheckAt(startsAt: Date, now = new Date()): Date | null {
  if (startsAt.getTime() - now.getTime() < DAY) return null
  return new Date(startsAt.getTime() - 12 * HOUR)
}
