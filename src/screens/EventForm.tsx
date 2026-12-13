import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { requestGoogleSync } from '../lib/data'
import { addDays, hm, parisToIso, ymd } from '../lib/dates'
import type { FamilyEvent, Member } from '../lib/types'

type Props = {
  familyId: string
  members: Member[]
  event?: FamilyEvent
  defaultDate: string
  onClose: () => void
}

export function EventForm({ familyId, members, event, defaultDate, onClose }: Props) {
  const [title, setTitle] = useState(event?.title ?? '')
  const [date, setDate] = useState(event ? ymd(new Date(event.starts_at)) : defaultDate)
  const [allDay, setAllDay] = useState(event?.all_day ?? false)
  const [start, setStart] = useState(event && !event.all_day ? hm(event.starts_at) : '09:00')
  const [end, setEnd] = useState(event && !event.all_day ? hm(event.ends_at) : '10:00')
  const [who, setWho] = useState<string[]>(event?.member_ids ?? [])
  const [notes, setNotes] = useState(event?.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  function toggle(id: string) {
    setWho(who.includes(id) ? who.filter((x) => x !== id) : [...who, id])
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const starts_at = allDay ? parisToIso(date) : parisToIso(date, start)
    let ends_at = allDay ? parisToIso(addDays(date, 1)) : parisToIso(date, end)
    if (!allDay && ends_at <= starts_at) ends_at = parisToIso(addDays(date, 1), end) // finit le lendemain (ex. nuit)
    const row = { title: title.trim(), starts_at, ends_at, all_day: allDay, member_ids: who, notes: notes.trim() || null, shift_ok: false }
    setBusy(true)
    const { error } = event
      ? await supabase.from('events').update(row).eq('id', event.id)
      : await supabase.from('events').insert({ ...row, family_id: familyId })
    setBusy(false)
    if (error) return setMsg("Pas enregistré (internet coupé ?). Réessaie.")
    requestGoogleSync()
    onClose()
  }

  async function remove() {
    if (!event) return
    setBusy(true)
    const { error } = await supabase.from('events').update({ deleted: true }).eq('id', event.id)
    setBusy(false)
    if (error) return setMsg('Pas supprimé (internet coupé ?).')
    requestGoogleSync()
    onClose()
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet stack" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>{event ? 'Modifier' : 'Ajouter'} un événement</h2>
        <label>Quoi ?<input value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Ex. : Dentiste de Sajid" autoFocus /></label>
        <label>Quel jour ?<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
        <label className="check"><input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> Toute la journée</label>
        {!allDay && (
          <div className="row">
            <label>Début<input type="time" value={start} onChange={(e) => setStart(e.target.value)} required /></label>
            <label>Fin<input type="time" value={end} onChange={(e) => setEnd(e.target.value)} required /></label>
          </div>
        )}
        <div>
          <p className="muted small">Pour qui ? (personne = toute la famille)</p>
          <div className="chips">
            {members.map((m) => (
              <button type="button" key={m.id} className={`chip ${who.includes(m.id) ? 'on' : ''}`}
                style={{ '--c': m.color } as React.CSSProperties} onClick={() => toggle(m.id)}>
                {m.emoji} {m.name}
              </button>
            ))}
          </div>
        </div>
        <label>Note (facultatif)<textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} /></label>
        {msg && <p className="note">{msg}</p>}
        <div className="row end">
          {event && <button type="button" className="danger" onClick={remove} disabled={busy}>Supprimer</button>}
          <span className="grow" />
          <button type="button" className="secondary" onClick={onClose}>Annuler</button>
          <button disabled={busy}>Enregistrer</button>
        </div>
      </form>
    </div>
  )
}
