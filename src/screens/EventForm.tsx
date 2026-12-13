import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { requestGoogleSync } from '../lib/data'
import { addDays, hm, parisToIso, ymd } from '../lib/dates'
import type { Alert, FamilyEvent, Member } from '../lib/types'

const PRESETS: { a: Alert; label: string; timed?: boolean }[] = [
  { a: { d: 2, t: '19:00' }, label: '2 jours avant (19h)' },
  { a: { d: 1, t: '19:00' }, label: 'La veille (19h)' },
  { a: { d: 0, t: '08:00' }, label: 'Le matin (8h)' },
  { a: { m: 60 }, label: '1h avant', timed: true },
  { a: { m: 15 }, label: '15 min avant', timed: true },
]
const same = (x: Alert, y: Alert) => x.d === y.d && x.t === y.t && x.m === y.m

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
  const [alerts, setAlerts] = useState<Alert[]>(event ? event.alerts ?? [] : [{ d: 1, t: '19:00' }, { m: 60 }])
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
    const kept = allDay ? alerts.filter((a) => a.m == null) : alerts
    const row = { title: title.trim(), starts_at, ends_at, all_day: allDay, member_ids: who, notes: notes.trim() || null, shift_ok: false, alerts: kept }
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
        <div>
          <p className="muted small">🔔 Me le rappeler (notification sur le téléphone des parents concernés)</p>
          <div className="chips">
            {PRESETS.filter((p) => !(allDay && p.timed)).map((p) => {
              const on = alerts.some((a) => same(a, p.a))
              return (
                <button type="button" key={p.label} className={`chip ${on ? 'on' : ''}`} style={{ '--c': '#2f6f5e' } as React.CSSProperties}
                  onClick={() => setAlerts(on ? alerts.filter((a) => !same(a, p.a)) : [...alerts, p.a])}>
                  {p.label}
                </button>
              )
            })}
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
