import { useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { setDayCode, type ShiftData } from '../lib/data'
import { addDays, ymd } from '../lib/dates'
import { SHIFT, blocks, codeFor, cycleCode, findConflicts, type Code, type Plan } from '../lib/shifts'
import type { FamilyEvent, Member } from '../lib/types'
import { Conflicts } from '../components/Conflicts'

const CODES: Code[] = ['M', 'S', 'N', 'R', 'C']
const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']

export function Shifts({ shifts, members, events, canEdit, onOpen, onChanged }: {
  shifts: ShiftData; members: Member[]; events: FamilyEvent[]; canEdit: boolean; onOpen: (e: FamilyEvent) => void; onChanged: () => void
}) {
  const today = ymd(new Date())
  const conflicts = useMemo(() => findConflicts(events, shifts.plans, shifts.overrides, members, today, 45), [events, shifts, members, today])
  if (shifts.plans.length === 0) return <p className="muted center">Aucun planning 3×8 pour l'instant.</p>
  return (
    <div className="stack shifts">
      <Conflicts conflicts={conflicts} members={members} canEdit={canEdit} onOpen={onOpen} />
      {shifts.plans.map((p) => (
        <PlanView key={p.id} plan={p} ov={shifts.overrides.get(p.id) ?? new Map()} member={members.find((m) => m.id === p.member_id)} today={today} canEdit={canEdit} onChanged={onChanged} />
      ))}
    </div>
  )
}

function PlanView({ plan, ov, member, today, canEdit, onChanged }: {
  plan: Plan; ov: Map<string, Code>; member?: Member; today: string; canEdit: boolean; onChanged: () => void
}) {
  const [picking, setPicking] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  // 5 semaines à partir du lundi de cette semaine
  const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7
  const first = addDays(today, -dow)
  const days = Array.from({ length: 35 }, (_, i) => addDays(first, i))

  return (
    <section className="card stack">
      <div className="row wrap">
        <h2 className="grow">Postes de {member?.name ?? '?'}</h2>
        {canEdit && <button className="link" onClick={() => setEditing(!editing)}>{editing ? 'Fermer' : 'Modifier le cycle'}</button>}
      </div>
      <div className="legend">
        {blocks(plan.pattern).map((b, i) => <span key={i} className="pill" style={{ background: SHIFT[b.code].color }}>{b.n} {SHIFT[b.code].label}</span>)}
      </div>
      {editing && <CycleEditor plan={plan} onDone={() => { setEditing(false); onChanged() }} />}
      <div className="grid7">
        {WEEKDAYS.map((w) => <div key={w} className="wd">{w}</div>)}
        {days.map((d) => {
          const c = codeFor(plan, ov, d)
          const changed = ov.has(d)
          return (
            <button key={d} className={`cell ${d === today ? 'today' : ''} ${d < today ? 'past' : ''}`} style={{ '--c': SHIFT[c].color } as React.CSSProperties}
              onClick={() => canEdit && setPicking(d)} disabled={!canEdit}>
              <span className="num">{Number(d.slice(8))}{d.slice(8) === '01' ? ` ${new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`))}` : ''}</span>
              <span className="ic">{SHIFT[c].icon}</span>
              <span className="lb">{SHIFT[c].label}{changed ? ' ✎' : ''}</span>
            </button>
          )
        })}
      </div>
      <p className="muted small">✎ = jour modifié à la main. {canEdit ? 'Touche un jour pour poser un congé ou noter un échange.' : ''}</p>
      {picking && (
        <div className="sheet-backdrop" onClick={() => setPicking(null)}>
          <div className="sheet stack" onClick={(e) => e.stopPropagation()}>
            <h2>{new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${picking}T12:00:00Z`))}</h2>
            <p className="muted">Prévu par le cycle : {SHIFT[cycleCode(plan, picking)].icon} {SHIFT[cycleCode(plan, picking)].label}</p>
            <div className="chips">
              {CODES.map((c) => (
                <button key={c} className={`chip big-chip ${codeFor(plan, ov, picking) === c ? 'on' : ''}`} style={{ '--c': SHIFT[c].color } as React.CSSProperties}
                  onClick={async () => { await setDayCode(plan, picking, c); setPicking(null); onChanged() }}>
                  {SHIFT[c].icon} {SHIFT[c].label}
                </button>
              ))}
            </div>
            {ov.has(picking) && <button className="secondary" onClick={async () => { await setDayCode(plan, picking, null); setPicking(null); onChanged() }}>↩︎ Revenir au cycle normal</button>}
            <button className="link" onClick={() => setPicking(null)}>Fermer</button>
          </div>
        </div>
      )}
    </section>
  )
}

function CycleEditor({ plan, onDone }: { plan: Plan; onDone: () => void }) {
  const [start, setStart] = useState(plan.start_date)
  const [list, setList] = useState(blocks(plan.pattern))
  const [msg, setMsg] = useState<string | null>(null)
  async function save() {
    const pattern = list.filter((b) => b.n > 0).map((b) => b.code.repeat(b.n)).join('')
    if (!pattern) return setMsg('Le cycle est vide.')
    const { error } = await supabase.from('shift_plans').update({ start_date: start, pattern }).eq('id', plan.id)
    if (error) return setMsg("Pas enregistré (internet ?).")
    onDone()
  }
  return (
    <div className="stack editor">
      <label>Premier jour du cycle<input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
      {list.map((b, i) => (
        <div key={i} className="row">
          <input type="number" min={1} max={31} value={b.n} className="num-input" onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, n: Number(e.target.value) } : x)))} />
          <select value={b.code} className="code-select" onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, code: e.target.value as Code } : x)))}>
            {(['M', 'S', 'N', 'R'] as Code[]).map((c) => <option key={c} value={c}>{SHIFT[c].label}</option>)}
          </select>
          <button className="secondary" onClick={() => setList(list.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <button className="secondary" onClick={() => setList([...list, { code: 'R', n: 1 }])}>+ Ajouter une période</button>
      <p className="muted small">Cycle de {list.reduce((a, b) => a + (b.n || 0), 0)} jours, qui se répète tout seul.</p>
      {msg && <p className="note">{msg}</p>}
      <button onClick={save}>Enregistrer le cycle</button>
    </div>
  )
}
