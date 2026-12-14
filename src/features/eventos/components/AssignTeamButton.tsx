'use client'

import { useState } from 'react'
import { Users, X } from 'lucide-react'
import { TeamSelector } from './TeamSelector'
import { assignParticipantTeamAction } from '../actions'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useRouter } from 'next/navigation'

interface Team {
  id: string
  name: string
  capacity: number
  confirmed_count: number
}

interface AssignTeamButtonProps {
  participationId: string
  teams: Team[]
}

// Pro organizador atribuir time a quem já está inscrito sem nenhum — caso de
// um evento que ganhou times depois de já ter gente confirmada. Ao contrário
// do ChangeTeamButton (do próprio participante), não tem limite de trocas:
// é o organizador arrumando a casa.
export function AssignTeamButton({ participationId, teams }: AssignTeamButtonProps) {
  const [open, setOpen] = useState(false)
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  async function handleConfirm() {
    if (!selectedTeamId) return
    setLoading(true)
    const result = await assignParticipantTeamAction(participationId, selectedTeamId)
    setLoading(false)

    if ('error' in result) {
      toast.error(result.error)
    } else {
      toast.success('Time atribuído!')
      setOpen(false)
      router.refresh()
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-[10px] text-primary hover:text-primary/80 flex items-center gap-1 transition-colors"
      >
        <Users className="size-3" />
        Atribuir time
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm" onClick={() => setOpen(false)}>
          <div
            className="w-full max-w-lg bg-[#0D1A14] border border-white/10 rounded-t-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-white">Atribuir time</h3>
              <button onClick={() => setOpen(false)} className="text-white/40 hover:text-white">
                <X className="size-5" />
              </button>
            </div>

            <TeamSelector teams={teams} selectedTeamId={selectedTeamId} onSelect={setSelectedTeamId} disabled={loading} />

            <Button className="w-full" disabled={!selectedTeamId || loading} onClick={handleConfirm}>
              Confirmar
            </Button>
          </div>
        </div>
      )}
    </>
  )
}
