import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { WEEKDAYS, describeRepeat, isDone, isDue, type DoneRow, type Reminder, type Repeat } from '../lib/reminders'
import type { Member } from '../lib/types'

type ListProps = {
  reminders: Reminder[]
  done: DoneRow[]
  today: string
  members: Member[]
  onToggle: (r: Reminder) => void
  onOpen?: (r: Reminder) => void
}

/** Les rappels du jour, à cocher (affiché aussi sur l'écran d'accueil). */
export function TodayReminders({ reminders, done, today, members, onToggle, compact = false }: ListProps & { compact?: boolean }) {
  const due = reminders.filter((r) => isDue(r, today)).sort((a, b) => a.at_time.localeCompare(b.at_time))
  if (!due.length) return compact ? null : <p className="muted">Rien pour aujourd'hui.</p>
  const byId = new Map(members.map((m) => [m.id, m]))
  return (
    <section className={`card stack reminders-today ${compact ? 'compact' : ''}`}>
      {compact && <h2>🔔 Rappels du jour</h2>}
      {due.map((r) => {
        const ok = isDone(r, today, done)
        return (
          <button key={r.id} className={`rem-row ${ok ? 'done' : ''}`} onClick={() => onToggle(r)}>
            <span className="box">{ok ? '✓' : ''}</span>
            <span className="rem-when">{r.at_time.slice(0, 5).replace(':', 'h')}</span>
            <span className="rem-what">{r.title}{r.nag && r.start_date < today && <span className="tag warn">en attente</span>}</span>
            <span className="who">
              {r.recipients.map((id) => byId.get(id)).filter(Boolean).map((m) => (
                <span key={m!.id} className="mini" style={{ background: m!.color }} title={m!.name}>{m!.emoji ?? m!.name[0]}</span>
              ))}
            </span>
          </button>
        )
      })}
    </section>
  )
}

export function Reminders(props: ListProps & { onAdd: () => void }) {
  const { reminders, today, onOpen, onAdd } = props
  const regular = reminders.filter((r) => r.repeat !== 'once' && !r.nag)
  const single = reminders.filter((r) => (r.repeat === 'once' || r.nag) && !r.done_at && (r.nag || r.start_date >= today))
  const row = (r: Reminder) => (
    <button key={r.id} className="event" onClick={() => onOpen?.(r)}>
      <span className="what">{r.title}<br /><span className="muted small">{describeRepeat(r)}</span></span>
    </button>
  )
  return (
    <div className="reminders stack">
      <h2>Aujourd'hui</h2>
      <TodayReminders {...props} />
      <div className="row"><h2 className="grow">Rappels qui reviennent</h2><button className="secondary" onClick={onAdd}>＋ Nouveau rappel</button></div>
      {regular.length ? regular.map(row) : <p className="muted">Aucun. Exemples : « Sortir les poubelles » chaque mardi, « Payer la cantine » chaque mois.</p>}
      <h2>Une seule fois / à faire</h2>
      {single.length ? single.map(row) : <p className="muted">Aucun.</p>}
    </div>
  )
}

type FormProps = { familyId: string; members: Member[]; reminder?: Reminder; today: string; onClose: () => void }

export function ReminderForm({ familyId, members, reminder, today, onClose }: FormProps) {
  const [title, setTitle] = useState(reminder?.title ?? '')
  const [who, setWho] = useState<string[]>(reminder?.recipients ?? [])
  const [repeat, setRepeat] = useState<Repeat>(reminder?.repeat ?? 'once')
  const [date, setDate] = useState(reminder?.start_date ?? today)
  const [days, setDays] = useState<number[]>(reminder?.days ?? [])
  const [time, setTime] = useState(reminder?.at_time.slice(0, 5) ?? '08:00')
  const [nag, setNag] = useState(reminder?.nag ?? false)
  const [notes, setNotes] = useState(reminder?.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (repeat === 'weekly' && !days.length) return setMsg('Choisis au moins un jour de la semaine.')
    const row = {
      title: title.trim(), recipients: who, repeat, start_date: date, days: repeat === 'weekly' ? days : [],
      at_time: time, nag: repeat === 'once' && nag, notes: notes.trim() || null,
      ...(reminder && (reminder.start_date !== date || reminder.repeat !== repeat) ? { done_at: null } : {}),
    }
    setBusy(true)
    const { error } = reminder
      ? await supabase.from('reminders').update(row).eq('id', reminder.id)
      : await supabase.from('reminders').insert({ ...row, family_id: familyId })
    setBusy(false)
    if (error) return setMsg('Pas enregistré (internet coupé ?). Réessaie.')
    onClose()
  }

  async function remove() {
    if (!reminder) return
    setBusy(true)
    const { error } = await supabase.from('reminders').update({ archived: true }).eq('id', reminder.id)
    setBusy(false)
    if (error) return setMsg('Pas supprimé (internet coupé ?).')
    onClose()
  }

  const dateLabel = repeat === 'once' ? 'Quel jour ?' : repeat === 'monthly' ? 'À partir du (même jour chaque mois)' : repeat === 'yearly' ? 'Quelle date ?' : 'À partir du'

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet stack" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>{reminder ? 'Modifier le' : 'Nouveau'} rappel</h2>
        <label>Quoi ?<input value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Ex. : Sortir les poubelles" autoFocus /></label>
        <label>Quand ?
          <select value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)}>
            <option value="once">Une seule fois</option>
            <option value="daily">Chaque jour</option>
            <option value="weekly">Certains jours de la semaine</option>
            <option value="monthly">Chaque mois</option>
            <option value="yearly">Chaque année</option>
          </select>
        </label>
        {repeat === 'weekly' && (
          <div className="chips">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <button type="button" key={d} className={`chip ${days.includes(d) ? 'on' : ''}`} style={{ '--c': '#2f6f5e' } as React.CSSProperties}
                onClick={() => setDays(toggle(days, d))}>{WEEKDAYS[d]}</button>
            ))}
          </div>
        )}
        <div className="row">
          <label className="grow">{dateLabel}<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
          <label>À quelle heure ?<input type="time" value={time} onChange={(e) => setTime(e.target.value)} required /></label>
        </div>
        {repeat === 'once' && (
          <label className="check"><input type="checkbox" checked={nag} onChange={(e) => setNag(e.target.checked)} /> Me le redemander chaque jour tant que ce n'est pas coché « fait »</label>
        )}
        <div>
          <p className="muted small">Pour qui ? (personne = les deux parents ; pour un enfant, ce sont les parents qui reçoivent la notification)</p>
          <div className="chips">
            {members.map((m) => (
              <button type="button" key={m.id} className={`chip ${who.includes(m.id) ? 'on' : ''}`}
                style={{ '--c': m.color } as React.CSSProperties} onClick={() => setWho(toggle(who, m.id))}>
                {m.emoji} {m.name}
              </button>
            ))}
          </div>
        </div>
        <label>Détail (facultatif, s'affiche dans la notification)<textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} /></label>
        {msg && <p className="note">{msg}</p>}
        <div className="row end">
          {reminder && <button type="button" className="danger" onClick={remove} disabled={busy}>Supprimer</button>}
          <span className="grow" />
          <button type="button" className="secondary" onClick={onClose}>Annuler</button>
          <button disabled={busy}>Enregistrer</button>
        </div>
      </form>
    </div>
  )
}
