import { useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { ICONS, MOMENTS, REWARD_TEMPLATES, TEMPLATES, currentMoment, dow, type Moment, type Reward, type Routine } from '../lib/routines'
import type { useRoutines } from '../lib/routines'
import type { Member } from '../lib/types'

type R = ReturnType<typeof useRoutines>
type Props = { data: R; members: Member[]; today: string; isParent: boolean; familyId: string; userId: string }

const WEEK = [1, 2, 3, 4, 5, 6, 0]
const WD = ['D', 'L', 'M', 'M', 'J', 'V', 'S']

export function Routines({ data, members, today, isParent, familyId, userId }: Props) {
  const [moment, setMoment] = useState<Moment>(() => currentMoment())
  const [editing, setEditing] = useState(false)
  const [pop, setPop] = useState<{ id: string; n: number } | null>(null)
  const [exchange, setExchange] = useState<Reward | null>(null)
  const [bonusFor, setBonusFor] = useState<Member | null>(null)
  const d = dow(today)

  const people = useMemo(() => members
    .map((m) => ({ m, items: data.routines.filter((r) => r.member_id === m.id && r.moment === moment && r.days.includes(d)) }))
    .filter((p) => p.items.length > 0)
    .sort((a, b) => Number(a.m.role === 'parent') - Number(b.m.role === 'parent') || a.m.sort - b.m.sort), [members, data.routines, moment, d])

  async function tap(r: Routine) {
    const nowDone = await data.toggle(r)
    if (nowDone && r.stars > 0) {
      setPop({ id: r.id, n: r.stars })
      setTimeout(() => setPop((p) => (p?.id === r.id ? null : p)), 1200)
    }
  }

  const kids = members.filter((m) => m.role === 'child')
  const hasAny = data.routines.length > 0

  return (
    <div className="routines stack">
      <div className="moments">
        {MOMENTS.map((x) => (
          <button key={x.id} className={moment === x.id ? 'on' : ''} onClick={() => setMoment(x.id)}>{x.icon} {x.label}</button>
        ))}
        {isParent && <button className="secondary edit-btn" onClick={() => setEditing(true)}>✏️ Régler</button>}
      </div>

      {!hasAny && (
        <section className="card stack">
          <h2>Pas encore de routines</h2>
          <p className="muted">{isParent ? 'Touche « ✏️ Régler » pour choisir, pour chaque enfant, ce qu\'il fait chaque matin, après l\'école et le soir. Des modèles tout prêts sont proposés.' : 'Un parent doit d\'abord les régler depuis son téléphone.'}</p>
        </section>
      )}
      {hasAny && people.length === 0 && <p className="muted center">Rien de prévu pour ce moment aujourd'hui.</p>}

      <div className="kid-grid">
        {people.map(({ m, items }) => {
          const ok = items.filter((r) => data.isDone(r)).length
          const all = ok === items.length
          return (
            <section key={m.id} className={`kid card ${all ? 'all-done' : ''}`} style={{ '--c': m.color } as React.CSSProperties}>
              <header className="kid-head">
                <span className="avatar sm" style={{ background: m.color }}><span>{m.emoji ?? m.name[0]}</span></span>
                <strong className="grow">{m.name}</strong>
                <span className="stars-count">⭐ {data.balances.get(m.id) ?? 0}</span>
              </header>
              <div className="progress"><i style={{ width: `${(ok / items.length) * 100}%` }} /></div>
              {all && <p className="bravo">Bravo {m.name} ! 🎉</p>}
              <div className="tiles">
                {items.map((r) => {
                  const done = data.isDone(r)
                  return (
                    <button key={r.id} className={`tile ${done ? 'done' : ''}`} onClick={() => tap(r)} aria-pressed={done}>
                      <span className="tile-icon">{r.icon}</span>
                      <span className="tile-label">{r.title}</span>
                      {done && <span className="tile-check">✓</span>}
                      {pop?.id === r.id && <span className="pop">+{pop.n} ⭐</span>}
                    </button>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>

      {(data.rewards.length > 0 || isParent) && (
        <section className="card stack rewards">
          <h2>🎁 Les récompenses</h2>
          {data.rewards.length === 0 && <p className="muted">Aucune pour l'instant. Ajoute-les dans « ✏️ Régler ».</p>}
          <div className="reward-list">
            {data.rewards.map((w) => (
              <div key={w.id} className="reward">
                <span className="tile-icon">{w.icon}</span>
                <span className="grow"><strong>{w.title}</strong><br /><span className="muted">{w.cost} ⭐</span></span>
                <span className="reward-kids">
                  {kids.map((k) => {
                    const have = data.balances.get(k.id) ?? 0
                    return <span key={k.id} className={`mini ${have >= w.cost ? 'ready' : ''}`} style={{ background: have >= w.cost ? k.color : '#cbd5e1' }} title={`${k.name} : ${have >= w.cost ? 'peut l\'avoir !' : `encore ${w.cost - have} ⭐`}`}>{k.emoji ?? k.name[0]}</span>
                  })}
                </span>
                {isParent && <button className="secondary" onClick={() => setExchange(w)}>Donner</button>}
              </div>
            ))}
          </div>
          {isParent && (
            <div className="row wrap">
              <span className="muted small">Étoiles bonus :</span>
              {kids.map((k) => <button key={k.id} className="chip" onClick={() => setBonusFor(k)}>{k.emoji} {k.name}</button>)}
            </div>
          )}
        </section>
      )}

      {editing && <RoutineEditor data={data} members={members} familyId={familyId} startMoment={moment} onClose={() => { setEditing(false); data.reload() }} />}
      {exchange && <ExchangeSheet reward={exchange} kids={kids} balances={data.balances} familyId={familyId} userId={userId} onClose={() => { setExchange(null); data.reload() }} />}
      {bonusFor && <BonusSheet kid={bonusFor} familyId={familyId} userId={userId} onClose={() => { setBonusFor(null); data.reload() }} />}
    </div>
  )
}

function ExchangeSheet({ reward, kids, balances, familyId, userId, onClose }: { reward: Reward; kids: Member[]; balances: Map<string, number>; familyId: string; userId: string; onClose: () => void }) {
  const [msg, setMsg] = useState<string | null>(null)
  async function give(k: Member) {
    const { error } = await supabase.from('star_moves').insert({ family_id: familyId, member_id: k.id, amount: -reward.cost, reason: `${reward.icon} ${reward.title}`, reward_id: reward.id, created_by: userId })
    if (error) return setMsg('Pas enregistré (internet ?).')
    onClose()
  }
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet stack" onClick={(e) => e.stopPropagation()}>
        <h2>{reward.icon} {reward.title} ({reward.cost} ⭐)</h2>
        <p className="muted">Qui reçoit cette récompense ? Les étoiles seront retirées de son compteur.</p>
        {kids.map((k) => {
          const have = balances.get(k.id) ?? 0
          return (
            <button key={k.id} className="secondary left" disabled={have < reward.cost} onClick={() => give(k)}>
              {k.emoji} {k.name} · {have} ⭐ {have < reward.cost && <span className="muted small">(il en manque {reward.cost - have})</span>}
            </button>
          )
        })}
        {msg && <p className="note">{msg}</p>}
        <button className="secondary" onClick={onClose}>Annuler</button>
      </div>
    </div>
  )
}

function BonusSheet({ kid, familyId, userId, onClose }: { kid: Member; familyId: string; userId: string; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  async function add(n: number) {
    const { error } = await supabase.from('star_moves').insert({ family_id: familyId, member_id: kid.id, amount: n, reason: reason.trim() || (n > 0 ? 'Bonus' : 'Retrait'), created_by: userId })
    if (error) return setMsg('Pas enregistré (internet ?).')
    onClose()
  }
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet stack" onClick={(e) => e.stopPropagation()}>
        <h2>Étoiles pour {kid.emoji} {kid.name}</h2>
        <label>Pourquoi ? (facultatif)<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex. : a aidé sa sœur" /></label>
        <div className="row wrap">
          {[1, 3, 5].map((n) => <button key={n} onClick={() => add(n)}>+{n} ⭐</button>)}
          <button className="danger" onClick={() => add(-1)}>−1 ⭐</button>
        </div>
        {msg && <p className="note">{msg}</p>}
        <button className="secondary" onClick={onClose}>Fermer</button>
      </div>
    </div>
  )
}

function RoutineEditor({ data, members, familyId, startMoment, onClose }: { data: R; members: Member[]; familyId: string; startMoment: Moment; onClose: () => void }) {
  const ordered = [...members].sort((a, b) => Number(a.role === 'parent') - Number(b.role === 'parent') || a.sort - b.sort)
  const [who, setWho] = useState<string>(ordered[0]?.id ?? '')
  const [tab, setTab] = useState<Moment | 'rewards'>(startMoment)
  const [icon, setIcon] = useState('⭐')
  const [title, setTitle] = useState('')
  const [cost, setCost] = useState(10)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [copyOpen, setCopyOpen] = useState(false)

  const list = tab === 'rewards' ? [] : data.routines.filter((r) => r.member_id === who && r.moment === tab)
  const nextSort = () => (list.length ? Math.max(...list.map((r) => r.sort)) + 1 : 0)

  async function run(p: PromiseLike<{ error: unknown }>) {
    setBusy(true); setMsg(null)
    const { error } = await p
    setBusy(false)
    if (error) setMsg('Pas enregistré (internet ?).')
    data.reload()
  }
  const addRoutine = (ic: string, t: string) => tab !== 'rewards' && run(supabase.from('routines').insert({ family_id: familyId, member_id: who, title: t, icon: ic, moment: tab, sort: nextSort() }))
  const patch = (r: Routine, p: Partial<Routine>) => run(supabase.from('routines').update(p).eq('id', r.id))
  const addReward = (ic: string, t: string, c: number) => run(supabase.from('rewards').insert({ family_id: familyId, title: t, icon: ic, cost: c }))

  async function copyTo(targetId: string) {
    if (tab === 'rewards' || !list.length) return
    const have = new Set(data.routines.filter((r) => r.member_id === targetId && r.moment === tab).map((r) => r.title))
    const rows = list.filter((r) => !have.has(r.title)).map((r) => ({ family_id: familyId, member_id: targetId, title: r.title, icon: r.icon, moment: r.moment, days: r.days, stars: r.stars, sort: r.sort }))
    if (rows.length) await run(supabase.from('routines').insert(rows))
    setCopyOpen(false)
    setMsg(`Copié pour ${members.find((m) => m.id === targetId)?.name} ✅`)
  }

  function submitCustom(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    if (tab === 'rewards') addReward(icon === '⭐' ? '🎁' : icon, title.trim(), cost)
    else addRoutine(icon, title.trim())
    setTitle('')
  }

  const existing = new Set(list.map((r) => r.title))
  const rewardNames = new Set(data.rewards.map((w) => w.title))

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet stack wide" onClick={(e) => e.stopPropagation()}>
        <div className="row"><h2 className="grow">Régler les routines</h2><button onClick={onClose}>Terminé</button></div>
        <div className="moments small">
          {MOMENTS.map((x) => <button key={x.id} className={tab === x.id ? 'on' : ''} onClick={() => setTab(x.id)}>{x.icon} {x.label}</button>)}
          <button className={tab === 'rewards' ? 'on' : ''} onClick={() => setTab('rewards')}>🎁 Récompenses</button>
        </div>

        {tab !== 'rewards' && (
          <>
            <div className="chips">
              {ordered.map((m) => (
                <button key={m.id} type="button" className={`chip ${who === m.id ? 'on' : ''}`} style={{ '--c': m.color } as React.CSSProperties} onClick={() => setWho(m.id)}>
                  {m.emoji} {m.name}
                </button>
              ))}
            </div>
            {list.length === 0 && <p className="muted">Rien pour l'instant. Touche les modèles ci-dessous pour les ajouter.</p>}
            {list.map((r) => (
              <div key={r.id} className="edit-row">
                <span className="tile-icon sm">{r.icon}</span>
                <span className="grow"><strong>{r.title}</strong>
                  <span className="days">
                    {WEEK.map((wd) => (
                      <button key={wd} type="button" className={r.days.includes(wd) ? 'on' : ''} disabled={busy}
                        onClick={() => patch(r, { days: r.days.includes(wd) ? r.days.filter((x) => x !== wd) : [...r.days, wd].sort() })}>{WD[wd]}</button>
                    ))}
                  </span>
                </span>
                <select className="stars-select" value={r.stars} onChange={(e) => patch(r, { stars: Number(e.target.value) })} aria-label="Étoiles">
                  {[0, 1, 2, 3, 5].map((n) => <option key={n} value={n}>{n} ⭐</option>)}
                </select>
                <button className="link" onClick={() => patch(r, { archived: true })} aria-label="Retirer">✕</button>
              </div>
            ))}
            {list.length > 0 && (
              <div className="row wrap">
                <button className="secondary" onClick={() => setCopyOpen(!copyOpen)}>📋 Copier pour un autre enfant</button>
                {copyOpen && ordered.filter((m) => m.id !== who).map((m) => (
                  <button key={m.id} className="chip" onClick={() => copyTo(m.id)}>{m.emoji} {m.name}</button>
                ))}
              </div>
            )}
            <p className="muted small">Modèles (touche pour ajouter) :</p>
            <div className="chips">
              {TEMPLATES[tab].filter(([, t]) => !existing.has(t)).map(([ic, t]) => (
                <button key={t} className="chip" disabled={busy} onClick={() => addRoutine(ic, t)}>{ic} {t}</button>
              ))}
            </div>
          </>
        )}

        {tab === 'rewards' && (
          <>
            {data.rewards.map((w) => (
              <div key={w.id} className="edit-row">
                <span className="tile-icon sm">{w.icon}</span>
                <span className="grow"><strong>{w.title}</strong></span>
                <select className="stars-select" value={w.cost} onChange={(e) => run(supabase.from('rewards').update({ cost: Number(e.target.value) }).eq('id', w.id))}>
                  {[5, 10, 15, 20, 25, 30, 40, 50, 75, 100].map((n) => <option key={n} value={n}>{n} ⭐</option>)}
                </select>
                <button className="link" onClick={() => run(supabase.from('rewards').update({ archived: true }).eq('id', w.id))} aria-label="Retirer">✕</button>
              </div>
            ))}
            <p className="muted small">Idées (touche pour ajouter) :</p>
            <div className="chips">
              {REWARD_TEMPLATES.filter(([, t]) => !rewardNames.has(t)).map(([ic, t, c]) => (
                <button key={t} className="chip" disabled={busy} onClick={() => addReward(ic, t, c)}>{ic} {t} · {c} ⭐</button>
              ))}
            </div>
          </>
        )}

        <form className="stack custom" onSubmit={submitCustom}>
          <p className="muted small">{tab === 'rewards' ? 'Ou une récompense à toi :' : 'Ou une routine à toi : choisis une image, puis écris le nom'}</p>
          <div className="icon-pick">
            {ICONS.map((ic) => <button type="button" key={ic} className={icon === ic ? 'on' : ''} onClick={() => setIcon(ic)}>{ic}</button>)}
          </div>
          <div className="row">
            <span className="tile-icon sm">{icon}</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tab === 'rewards' ? 'Ex. : Soirée pizza' : 'Ex. : Ranger ses chaussures'} />
            {tab === 'rewards' && <input type="number" min={1} max={500} value={cost} onChange={(e) => setCost(Number(e.target.value))} style={{ width: '5.5em' }} aria-label="Étoiles" />}
            <button disabled={busy || !title.trim()}>Ajouter</button>
          </div>
        </form>
        {msg && <p className="note">{msg}</p>}
      </div>
    </div>
  )
}
