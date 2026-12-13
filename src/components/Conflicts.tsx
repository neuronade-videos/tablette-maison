import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { requestGoogleSync, setDayCode } from '../lib/data'
import { hm, TZ } from '../lib/dates'
import { SHIFT, type Conflict } from '../lib/shifts'
import type { FamilyEvent, Member } from '../lib/types'

function when(e: FamilyEvent) {
  const d = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(e.starts_at))
  return `${d} à ${hm(e.starts_at)}`
}

/** Liste des conflits avec le 3×8, et une solution en un toucher pour chacun. */
export function Conflicts({ conflicts, members, canEdit, onOpen, compact = false }: {
  conflicts: Conflict[]; members: Member[]; canEdit: boolean; onOpen: (e: FamilyEvent) => void; compact?: boolean
}) {
  const [busy, setBusy] = useState<string | null>(null)
  if (conflicts.length === 0) return null

  async function run(id: string, f: () => PromiseLike<unknown>) {
    setBusy(id)
    await f()
    requestGoogleSync()
    setBusy(null)
  }

  return (
    <section className="conflicts card stack">
      <h2>⚠️ {conflicts.length === 1 ? 'Un événement tombe mal' : `${conflicts.length} événements tombent mal`} avec le 3×8</h2>
      {conflicts.map((c) => {
        const e = c.event
        const other = members.find((m) => m.role === 'parent' && m.id !== c.member.id)
        const why = c.busy.kind === 'sommeil'
          ? `${c.member.name} dort après sa nuit (jusqu'à 14h)`
          : `${c.member.name} travaille (${SHIFT[c.busy.code].label.toLowerCase()} ${SHIFT[c.busy.code].start!.replace(':', 'h')} – ${SHIFT[c.busy.code].end!.replace(':', 'h')})`
        const explicit = e.member_ids.includes(c.member.id)
        const id = e.id
        return (
          <div key={id + c.busy.from} className="conflict">
            <p><strong>{e.title}</strong> · {when(e)}<br /><span className="muted">{why}</span></p>
            {canEdit && !compact && (
              <div className="row wrap">
                <button className="secondary" onClick={() => onOpen(e)}>🕑 Décaler</button>
                {explicit && other && (
                  <button className="secondary" disabled={busy === id} onClick={() => run(id, () =>
                    supabase.from('events').update({ member_ids: [...new Set(e.member_ids.map((x) => (x === c.member.id ? other.id : x)))] }).eq('id', id))}>
                    🤝 Confier à {other.name}
                  </button>
                )}
                <button className="secondary" disabled={busy === id} onClick={() => run(id, () => setDayCode(c.plan, c.busy.day, 'C'))}>🏖️ Poser un congé</button>
                <button className="secondary" disabled={busy === id} onClick={() => run(id, () => supabase.from('events').update({ shift_ok: true }).eq('id', id))}>👍 Garder tel quel</button>
              </div>
            )}
          </div>
        )
      })}
      {compact && canEdit && <p className="muted small">Les solutions sont dans l'onglet 3×8.</p>}
    </section>
  )
}
