'use client'

import { useState } from 'react'
import { useForm, useFieldArray } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Users, Loader2, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useRouter } from 'next/navigation'
import { createEventTeamsAction } from '../actions'
import { teamSchema } from '../schemas'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const formSchema = z.object({ teams: z.array(teamSchema).min(2).max(10) })
type FormValues = z.infer<typeof formSchema>

// Evento que nasceu "sem times" (lista corrida) pode ganhar times depois de
// já publicado — ao contrário da edição normal, que só mexe em times num
// rascunho (replaceEventTeams é destrutivo e apagaria o time de quem já
// está inscrito). Aqui é só criação: uma vez que os times existem, quem já
// se inscreveu entra na seção "Sem time" da lista de participantes, e tanto
// o organizador (AssignTeamButton) quanto a própria pessoa (ChangeTeamButton)
// escolhem o time dela a partir daí.
export function CreateEventTeamsForm({ eventId }: { eventId: string }) {
  const [open, setOpen] = useState(false)
  const router = useRouter()

  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { teams: [{ name: '', capacity: 10 }, { name: '', capacity: 10 }] },
  })

  const { fields, replace } = useFieldArray({ name: 'teams', control })

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full flex items-center justify-center gap-2 p-3 rounded-xl border border-dashed border-white/15 text-sm text-white/50 hover:text-primary hover:border-primary/40 transition-colors"
      >
        <Plus className="size-4" />
        Criar times para este evento
      </button>
    )
  }

  function changeTeamCount(value: string) {
    const count = Number(value)
    const current = fields
    const next = Array.from({ length: count }, (_, i) => current[i] ?? { name: '', capacity: 10 })
    replace(next)
  }

  async function onSubmit(values: FormValues) {
    const result = await createEventTeamsAction(eventId, values.teams)
    if (result && 'error' in result) {
      toast.error(result.error)
      return
    }
    toast.success('Times criados! Quem já está inscrito pode escolher o time na lista de participantes.')
    setOpen(false)
    router.refresh()
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-3 p-4 rounded-xl border border-white/10 bg-white/[0.02]">
      <div className="flex items-center gap-2 text-sm font-semibold text-white">
        <Users className="size-4" />
        Criar times
      </div>
      <div className="space-y-1.5">
        <Label>Número de times</Label>
        <Select defaultValue="2" onValueChange={(v) => changeTeamCount(v ?? '2')}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Array.from({ length: 9 }, (_, i) => i + 2).map((n) => (
              <SelectItem key={n} value={String(n)}>{n} times</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        {fields.map((field, index) => (
          <div key={field.id} className="flex items-center gap-2">
            <div className="flex-1">
              <Input placeholder={`Time ${index + 1}`} {...register(`teams.${index}.name`)} />
            </div>
            <div className="w-24">
              <Input
                type="number"
                min={1}
                placeholder="Vagas"
                {...register(`teams.${index}.capacity`, { valueAsNumber: true })}
              />
            </div>
          </div>
        ))}
      </div>
      {errors.teams && <p className="text-xs text-destructive">Confira o nome e as vagas de cada time.</p>}

      <div className="flex gap-2">
        <Button type="button" variant="ghost" className="flex-1" onClick={() => setOpen(false)} disabled={isSubmitting}>
          Cancelar
        </Button>
        <Button type="submit" className="flex-1" disabled={isSubmitting}>
          {isSubmitting ? <Loader2 className="size-4 animate-spin" /> : 'Criar times'}
        </Button>
      </div>
    </form>
  )
}
