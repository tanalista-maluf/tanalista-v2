// Quando o TáNaLista confere o mínimo de participantes (job event-min-check
// do pg_cron, a cada 15 minutos): normalmente 6 horas antes do início. Era
// 12h, mas as inscrições de última hora são as que mais entram — reduzindo
// a janela, menos gente é pega por um cancelamento que ainda ia atingir o
// mínimo, e ainda sobra uma antecedência razoável pra avisar quem já tinha
// se inscrito, caso o evento seja mesmo cancelado.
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
  return new Date(startsAt.getTime() - 6 * HOUR)
}
