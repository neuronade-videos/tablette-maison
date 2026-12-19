import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { addDays } from '../lib/dates'
import { setDayCode, type ShiftData } from '../lib/data'
import { codeFor } from '../lib/shifts'
import type { Member } from '../lib/types'

type Kind = 'info' | 'conge' | 'attention' | 'besoin' | 'bravo'
export type Announcement = { id: string; family_id: string; member_id: string | null; kind: Kind; text: string; from_day: string; until_day: string; archived: boolean; created_at: string }

const KINDS: { id: Kind; icon: string; label: string; hint: string }[] = [
  { id: 'info', icon: '💬', label: 'Info', hint: 'Ex. : Mamie vient manger dimanche' },
  { id: 'conge', icon: '🏖️', label: 'Congé', hint: 'Ex. : Je suis en congé, on en profite !' },
  { id: 'attention', icon: '⚠️', label: 'Attention', hint: "Ex. : Pas d'école jeudi (grève)" },
  { id: 'besoin', icon: '🙋', label: "J'ai besoin de…", hint: 'Ex. : 5 € pour la sortie de vendredi' },
  { id: 'bravo', icon: '🎉', label: 'Bravo', hint: 'Ex. : Selma a eu 20/20 en dictée !' },
]
const icon = (k: Kind) => KINDS.find((x) => x.id === k)?.icon ?? '💬'
const fmt = (d: string) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${d}T12:00:00Z`))

/** Les annonces encore d'actualité, en temps réel. */
export function useAnnouncements(familyId: string, today: string) {
  const [list, setList] = useState<Announcement[]>(() => {
    try { return JSON.parse(localStorage.getItem('tm-annonces') ?? '[]') } catch { return [] }
  })
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('announcements').select('*').eq('family_id', familyId).eq('archived', false)
      .gte('until_day', today).order('created_at', { ascending: false }).limit(30)
    if (error) return
    setList(data as Announcement[])
    try { localStorage.setItem('tm-annonces', JSON.stringify(data)) } catch { /* plein */ }
  }, [familyId, today])
  useEffect(() => {
    load()
    const ch = supabase.channel(`annonces-${familyId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements', filter: `family_id=eq.${familyId}` }, () => load())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [familyId, load])
  return { list: list.filter((a) => a.until_day >= today && !a.archived), reload: load }
}

type Props = {
  data: ReturnType<typeof useAnnouncements>
  members: Member[]
  today: string
  familyId: string
  myMemberId: string | null
  isParent: boolean
  shifts: ShiftData
}

/** « 📣 Un truc à dire ? » sur l'accueil et la tablette. */
export function Announcements({ data, members, today, familyId, myMemberId, isParent, shifts }: Props) {
  const [writing, setWriting] = useState(false)
  const byId = new Map(members.map((m) => [m.id, m]))
  async function remove(a: Announcement) {
    await supabase.from('announcements').update({ archived: true }).eq('id', a.id)
    data.reload()
  }
  return (
    <section className="card stack announcements">
      <div className="row">
        <h2 className="grow">📣 Un truc à dire ?</h2>
        <button className="secondary" onClick={() => setWriting(true)}>＋ Écrire</button>
      </div>
      {data.list.length === 0 && <p className="muted small">Rien pour l'instant. Une info, un congé, un besoin ? Écris-le ici, toute la famille le verra.</p>}
      {data.list.map((a) => {
        const m = a.member_id ? byId.get(a.member_id) : undefined
        const upcoming = a.from_day > today
        return (
          <div key={a.id} className={`annonce k-${a.kind}`}>
            <span className="annonce-icon">{icon(a.kind)}</span>
            <span className="grow">
              <span className="annonce-who">{m ? <><span className="mini" style={{ background: m.color }}>{m.emoji ?? m.name[0]}</span> {m.name}</> : 'Quelqu’un'}</span>
              <span className="annonce-text">{a.text}</span>
              {a.kind === 'conge'
                ? <span className="muted small">{upcoming ? 'Bientôt : ' : ''}du {fmt(a.from_day)} au {fmt(a.until_day)}</span>
                : a.from_day > today ? <span className="muted small">À partir du {fmt(a.from_day)}</span> : null}
            </span>
            <button className="link" onClick={() => remove(a)} aria-label="Retirer">✕</button>
          </div>
        )
      })}
      {writing && <AnnouncementForm members={members} today={today} familyId={familyId} myMemberId={myMemberId} isParent={isParent} shifts={shifts}
        onClose={() => { setWriting(false); data.reload() }} />}
    </section>
  )
}

function AnnouncementForm({ members, today, familyId, myMemberId, isParent, shifts, onClose }: Omit<Props, 'data'> & { onClose: () => void }) {
  const [who, setWho] = useState<string | null>(myMemberId)
  const [kind, setKind] = useState<Kind>('info')
  const [text, setText] = useState('')
  const [from, setFrom] = useState(today)
  const [until, setUntil] = useState(addDays(today, 3))
  const [mark, setMark] = useState(true)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const plan = who ? shifts.plans.find((p) => p.member_id === who) : undefined
  const k = KINDS.find((x) => x.id === kind)!

  function pickKind(id: Kind) {
    setKind(id)
    if (id === 'conge' && until < addDays(from, 1)) setUntil(addDays(from, 4))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!who) return setMsg('Choisis qui parle.')
    const body = text.trim() || (kind === 'conge' ? 'En congé' : '')
    if (!body) return setMsg('Écris le message.')
    const end = until < from ? from : until
    setBusy(true); setMsg(null)
    const { data: row, error } = await supabase.from('announcements')
      .insert({ family_id: familyId, member_id: who, kind, text: body, from_day: kind === 'conge' ? from : today, until_day: end })
      .select('id').single()
    if (error || !row) { setBusy(false); return setMsg('Pas enregistré (internet ?). Réessaie.') }
    // Congé : on marque aussi les jours de travail en « congé » dans le 3×8
    if (kind === 'conge' && plan && mark && isParent) {
      const ov = shifts.overrides.get(plan.id) ?? new Map()
      for (let d = from; d <= end; d = addDays(d, 1)) {
        const c = codeFor(plan, ov, d)
        if (c === 'M' || c === 'S' || c === 'N') await setDayCode(plan, d, 'C')
      }
    }
    supabase.functions.invoke('notify', { body: { announcement_id: row.id } }).catch(() => {})
    setBusy(false)
    onClose()
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet stack" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>📣 Un truc à dire ?</h2>
        <div>
          <p className="muted small">Qui parle ?</p>
          <div className="chips">
            {members.map((m) => (
              <button type="button" key={m.id} className={`chip ${who === m.id ? 'on' : ''}`} style={{ '--c': m.color } as React.CSSProperties} onClick={() => setWho(m.id)}>
                {m.emoji} {m.name}
              </button>
            ))}
          </div>
        </div>
        <div className="chips">
          {KINDS.map((x) => (
            <button type="button" key={x.id} className={`chip ${kind === x.id ? 'on' : ''}`} style={{ '--c': '#2f6f5e' } as React.CSSProperties} onClick={() => pickKind(x.id)}>
              {x.icon} {x.label}
            </button>
          ))}
        </div>
        <label>Le message{kind === 'conge' ? ' (facultatif)' : ''}<textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder={k.hint} maxLength={500} autoFocus /></label>
        {kind === 'conge' ? (
          <div className="row">
            <label className="grow">Du<input type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (until < e.target.value) setUntil(e.target.value) }} required /></label>
            <label className="grow">Au (inclus)<input type="date" value={until} min={from} onChange={(e) => setUntil(e.target.value)} required /></label>
          </div>
        ) : (
          <label>Afficher jusqu'au<input type="date" value={until} min={today} onChange={(e) => setUntil(e.target.value)} required /></label>
        )}
        {kind === 'conge' && plan && isParent && (
          <label className="check"><input type="checkbox" checked={mark} onChange={(e) => setMark(e.target.checked)} /> Marquer aussi ces jours en congé dans le 3×8</label>
        )}
        <p className="muted small">Les parents reçoivent une notification sur leur téléphone.</p>
        {msg && <p className="note">{msg}</p>}
        <div className="row end">
          <button type="button" className="secondary" onClick={onClose}>Annuler</button>
          <button disabled={busy}>Publier</button>
        </div>
      </form>
    </div>
  )
}
