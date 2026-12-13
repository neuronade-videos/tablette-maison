import { useEffect, useState } from 'react'
import { configured } from './lib/supabase'
import { useEvents, useHome, useSession, type Live } from './lib/data'
import { ymd } from './lib/dates'
import type { FamilyEvent } from './lib/types'
import { Welcome } from './screens/Welcome'
import { Setup } from './screens/Setup'
import { Today } from './screens/Today'
import { EventForm } from './screens/EventForm'
import { Settings } from './screens/Settings'

export default function App() {
  const session = useSession()
  if (!configured) return <Message text="L'appli n'est pas encore reliée à sa base de données." />
  if (session === undefined) return <Message text="Chargement…" />
  if (!session) return <Welcome />
  return <Signed userId={session.user.id} />
}

function Signed({ userId }: { userId: string }) {
  const { home, reload } = useHome(userId)
  if (home === undefined) return <Message text="Chargement…" />
  if (home === null) return <Setup onDone={reload} />
  return <Main home={home} reload={reload} />
}

function Main({ home, reload }: { home: NonNullable<ReturnType<typeof useHome>['home']>; reload: () => void }) {
  const { events, live } = useEvents(home.family.id)
  const [tab, setTab] = useState<'today' | 'settings'>('today')
  const [editing, setEditing] = useState<{ event?: FamilyEvent; date: string } | null>(null)
  const isParent = home.access.kind === 'parent'
  useWakeLock(!isParent)

  // Retour de Google après « Relier Google Agenda »
  const [googleMsg, setGoogleMsg] = useState<string | null>(null)
  useEffect(() => {
    const p = new URLSearchParams(location.search)
    const g = p.get('google')
    if (!g) return
    setGoogleMsg(g === 'ok' ? 'Google Agenda est relié ✅' : g === 'annule' ? 'Liaison Google annulée.' : 'La liaison Google a échoué.')
    setTab('settings')
    history.replaceState(null, '', location.pathname)
  }, [])

  return (
    <div className={`app ${isParent ? 'is-parent' : 'is-tablet'}`}>
      {googleMsg && <div className="banner" onClick={() => setGoogleMsg(null)}>{googleMsg}</div>}
      <main>
        {tab === 'today' && (
          <Today events={events} members={home.members}
            onOpen={(event) => setEditing({ event, date: ymd(new Date(event.starts_at)) })}
            onAdd={(date) => setEditing({ date })} />
        )}
        {tab === 'settings' && isParent && <Settings home={home} onChanged={reload} />}
      </main>
      <nav className="tabbar">
        <button className={tab === 'today' ? 'on' : ''} onClick={() => setTab('today')}>📅 Agenda</button>
        <button className="fab" onClick={() => setEditing({ date: ymd(new Date()) })}>＋ Ajouter</button>
        {isParent && <button className={tab === 'settings' ? 'on' : ''} onClick={() => setTab('settings')}>⚙️ Réglages</button>}
        <LiveDot live={live} />
      </nav>
      {editing && (
        <EventForm familyId={home.family.id} members={home.members} event={editing.event}
          defaultDate={editing.date} onClose={() => setEditing(null)} />
      )}
    </div>
  )
}

/** Sur la tablette murale : l'écran ne se met pas en veille. */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    const take = () => navigator.wakeLock.request('screen').then((l) => { lock = l }).catch(() => {})
    take()
    const onVis = () => document.visibilityState === 'visible' && take()
    document.addEventListener('visibilitychange', onVis)
    return () => { document.removeEventListener('visibilitychange', onVis); lock?.release().catch(() => {}) }
  }, [on])
}

function LiveDot({ live }: { live: Live }) {
  const label = live === 'live' ? 'En direct' : live === 'offline' ? 'Hors ligne' : 'Connexion…'
  return <span className={`live ${live}`} title={label}><i />{label}</span>
}

function Message({ text }: { text: string }) {
  return <div className="center-page"><p className="muted">{text}</p></div>
}
