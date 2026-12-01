import { z } from 'zod'

const now = () => new Date()

export const teamSchema = z.object({
  name: z.string().min(1, 'Nome obrigatório').max(50),
  capacity: z.number().int().min(1, 'Mínimo 1 vaga'),
})

export type TeamSchema = z.infer<typeof teamSchema>

export const eventSchema = z.object({
  title: z.string().min(3, 'Mínimo 3 caracteres').max(40, 'Máximo 40 caracteres'),
  description: z.string().max(2000).optional().or(z.literal('')),
  address: z.string().min(5, 'Informe o endereço completo').max(300),
  city: z.string().min(2, 'Informe a cidade').max(100),
  category: z.string().max(50).optional().or(z.literal('')),
  price: z
    .string()
    .regex(/^\d+([.,]\d{1,2})?$/, 'Valor inválido')
    .refine((v) => parseFloat(v.replace(',', '.')) >= 0, 'Valor deve ser positivo'),
  capacity: z
    .number({ error: 'Informe a capacidade' })
    .int()
    .min(2, 'Mínimo 2 participantes')
    .max(10000),
  min_participants: z
    .number({ error: 'Informe o mínimo' })
    .int()
    .min(1, 'Mínimo 1'),
  starts_at: z.string().min(1, 'Informe a data e hora'),
  // Obrigatório: é o horário usado pelo repasse automático ao organizador
  // (ver migration 20261115000001_automatic_event_payout)
  ends_at: z.string().min(1, 'Informe o horário de término'),
  // Opcional: em branco, inscrições ficam abertas até o início do evento
  registration_deadline: z.string().optional().or(z.literal('')),
  organizer_exempt: z.boolean(),
  group_id: z.string().uuid('Grupo inválido').optional(),
  recurrence: z.enum(['none', 'weekly', 'biweekly', 'monthly']),
  recurrence_count: z.number().int().min(1).max(52).optional(),
  use_teams: z.boolean().optional(),
  teams: z.array(teamSchema).max(10, 'No máximo 10 times').optional(),
  // Salva sem publicar: só o organizador vê, até publicar
  as_draft: z.boolean().optional(),
  // Preenchido só quando o formulário veio de "Duplicar": createEventAction
  // copia a capa do evento de origem pro novo (ver src/app/(app)/eventos/novo)
  duplicate_from: z.string().uuid().optional(),
  // Foto de capa escolhida já na criação (como o app já fazia); createEventAction
  // faz o upload antes de redirecionar, em vez de exigir uma segunda visita à página
  cover: z.object({ base64: z.string(), mimeType: z.string() }).optional(),
  // Edição de rascunho pelo app: refaz times e série recorrente
  draft_series: z.boolean().optional(),
  // Edição de rascunho: salva e publica de uma vez
  publish_draft: z.boolean().optional(),
  visibility: z.enum(['PUBLIC', 'PRIVATE']).optional(),
  cancel_before_hours: z.number().int().min(0).max(720).nullable().optional(),
  // O criador do evento pode desligar essas duas notificações (valor padrão
  // vem do defaultValues do formulário, como organizer_exempt)
  notify_group_on_create: z.boolean(),
  notify_organizer_on_signup: z.boolean(),
  // Popup mostrado ao participante assim que a inscrição é confirmada
  // (regras, como chegar, etc). Desativado por padrão; só editável depois
  // que o evento já existe (ver EventForm, seção só visível em edição)
  post_signup_message_enabled: z.boolean().optional(),
  post_signup_message: z.string().max(500, 'Máximo 500 caracteres').optional().or(z.literal('')),
  // Regras/diretrizes personalizadas do evento (aba "Regras"). Se preenchidas,
  // substituem o texto padrão. rules_confirmation_required liga a exigência
  // de marcar "Li e concordo" antes do botão de inscrição ativar.
  custom_rules: z.string().max(8000, 'Máximo 8.000 caracteres').optional().or(z.literal('')),
  rules_confirmation_required: z.boolean().optional(),
  // Evento técnico/de teste do admin (/admin/eventos/novo). createEventAction
  // só honra isto de verdade se quem chamou estiver em ADMIN_EMAILS — vindo
  // de qualquer outro lugar, o campo é ignorado.
  is_test: z.boolean().optional(),
}).superRefine((d, ctx) => {
  const starts = new Date(d.starts_at)
  const deadline = d.registration_deadline ? new Date(d.registration_deadline) : null
  const ends = new Date(d.ends_at)

  if (Number.isNaN(starts.getTime())) {
    ctx.addIssue({ code: 'custom', path: ['starts_at'], message: 'Data de início inválida' })
  } else if (starts <= now()) {
    ctx.addIssue({ code: 'custom', path: ['starts_at'], message: 'Data de início deve ser no futuro' })
  }
  if (deadline && Number.isNaN(deadline.getTime())) {
    ctx.addIssue({ code: 'custom', path: ['registration_deadline'], message: 'Prazo de inscrição inválido' })
  } else if (deadline && deadline >= starts) {
    ctx.addIssue({ code: 'custom', path: ['registration_deadline'], message: 'Prazo de inscrição deve ser antes do início' })
  }
  if (Number.isNaN(ends.getTime())) {
    ctx.addIssue({ code: 'custom', path: ['ends_at'], message: 'Data de término inválida' })
  } else if (ends <= starts) {
    ctx.addIssue({ code: 'custom', path: ['ends_at'], message: 'Término deve ser após o início' })
  }
  if (d.min_participants > d.capacity) {
    ctx.addIssue({ code: 'custom', path: ['min_participants'], message: 'Mínimo não pode ser maior que a capacidade' })
  }
  if (d.rules_confirmation_required && !d.custom_rules?.trim()) {
    ctx.addIssue({ code: 'custom', path: ['custom_rules'], message: 'Escreva as regras antes de exigir a confirmação de leitura' })
  }
})

export const eventSearchSchema = z.object({
  q: z.string().optional(),
  city: z.string().optional(),
  category: z.string().optional(),
  group_id: z.string().optional(),
  cursor_created_at: z.string().optional(),
  cursor_id: z.string().optional(),
})

export type EventSchema       = z.infer<typeof eventSchema>
export type EventSearchSchema = z.infer<typeof eventSearchSchema>
