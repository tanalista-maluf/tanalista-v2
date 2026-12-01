import { EventForm } from '@/features/eventos/components/EventForm'
import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'

// Evento técnico/de teste: cria exatamente como qualquer evento (mesmo
// EventForm/createEventAction), mas sempre com is_test marcado via
// defaultValues — nunca aparece em getEvents() pra usuários comuns.
export default function NovoEventoTecnicoPage() {
  return (
    <div className="max-w-lg space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/admin/eventos" className="text-white/50 hover:text-white">
          <ChevronLeft className="size-5" />
        </Link>
        <div>
          <h1 className="text-xl font-bold text-white">Evento técnico</h1>
          <p className="text-xs text-white/40">Nunca aparece na listagem de usuários comuns</p>
        </div>
      </div>

      <div className="rounded-lg bg-yellow-400/5 border border-yellow-400/20 p-3 text-xs text-yellow-400">
        Este evento nasce marcado como teste da plataforma (is_test). Serve pra verificar
        funcionalidades sem poluir a listagem de ninguém.
      </div>

      <EventForm
        defaultValues={{
          is_test: true,
          notify_group_on_create: false,
          notify_organizer_on_signup: false,
        }}
      />
    </div>
  )
}
