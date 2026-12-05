import { format as dateFnsFormat } from 'date-fns'
import { ptBR } from 'date-fns/locale'

type InviteEvent = {
  title: string
  address: string
  city: string
  starts_at: string
  confirmed_all: Array<{ name: string; teamId: string | null }>
  teams: Array<{ id: string; name: string }>
}

// Primeiro nome + sobrenome (último nome), sem os do meio — mantém a lista
// de confirmados curta e ainda assim identifica quem é quem
function shortName(full: string) {
  const parts = full.trim().split(/\s+/)
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]}` : parts[0]
}

// Sem acento e com "+" no lugar de espaço — mesmo endereço, mas sem os
// %C3%A3/%20 que deixam o link gigante quando a mensagem é compartilhada como texto
function mapsQuery(text: string) {
  const ascii = text.normalize('NFD').replace(/[̀-ͯ]/g, '')
  return encodeURIComponent(ascii).replace(/%20/g, '+').replace(/%2C/g, ',')
}

export function buildParticipantsListText(event: Pick<InviteEvent, 'confirmed_all' | 'teams'>) {
  const byTeam = new Map<string, string[]>()
  const noTeam: string[] = []

  for (const p of event.confirmed_all) {
    const n = shortName(p.name)
    if (p.teamId) {
      if (!byTeam.has(p.teamId)) byTeam.set(p.teamId, [])
      byTeam.get(p.teamId)!.push(n)
    } else {
      noTeam.push(n)
    }
  }

  const numbered = (names: string[]) => names.map((n, i) => `${i + 1}- ${n}`).join('\n')

  if (event.teams.length > 0) {
    const blocks = event.teams
      .map(t => ({ name: t.name, names: byTeam.get(t.id) ?? [] }))
      .filter(t => t.names.length > 0)
      .map(t => `${t.name}:\n${numbered(t.names)}`)
    if (noTeam.length > 0) blocks.push(`Sem time:\n${numbered(noTeam)}`)
    return blocks.join('\n\n')
  }

  return numbered(noTeam)
}

export function buildInviteMessage(event: InviteEvent, shareUrl: string) {
  const participantsListText = buildParticipantsListText(event)
  const startsAt = new Date(event.starts_at)
  const dayLabel = dateFnsFormat(startsAt, "EEE, dd 'de' MMMM", { locale: ptBR })
  const timeLabel = dateFnsFormat(startsAt, 'HH:mm', { locale: ptBR })
  // Mesmo formato de URL do mapa embutido no site (EventLocationMap.tsx)
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${mapsQuery(`${event.address}, ${event.city}`)}`
  return [
    `Quem já confirmou no "${event.title}":`,
    '',
    participantsListText || 'Ainda ninguém confirmado — seja o primeiro!',
    '',
    `📅 ${dayLabel}`,
    `🕒 ${timeLabel}`,
    `📍 ${event.address} - ${event.city}`,
    `👉 Inscreva-se: ${shareUrl}`,
    `🗺️ Como chegar: ${mapsUrl}`,
  ].join('\n')
}
