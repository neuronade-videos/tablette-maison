import { useEffect, useState } from 'react'
import { configured } from './lib/supabase'
import { useEvents, useHome, useSession, useShifts, type Live } from './lib/data'
import { ymd } from './lib/dates'
import type { FamilyEvent } from './lib/types'
import { Welcome } from './screens/Welcome'
import { Setup } from './screens/Setup'
import { Today } from './screens/Today'
import { EventForm } from './screens/EventForm'
import { Settings } from './screens/Settings'
import { Shifts } from './screens/Shifts'
import { ReminderForm, Reminders, TodayReminders } from './screens/Reminders'
import { useReminders, type Reminder } from './lib/reminders'
import { Routines } from './screens/Routines'
import { useRoutines } from './lib/routines'
import { Announcements, useAnnouncements } from './components/Announcements'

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
  const shifts = useShifts(home.family.id)
  const [tab, setTab] = useState<'today' | 'shifts' | 'routines' | 'reminders' | 'settings'>('today')
  const [editing, setEditing] = useState<{ event?: FamilyEvent; date: string } | null>(null)
  const [editingRem, setEditingRem] = useState<{ reminder?: Reminder } | null>(null)
  const today = useToday()
  const rem = useReminders(home.family.id, today)
  const toggleRem = (r: Reminder) => rem.toggle(r, today, home.access.member_id)
  const routines = useRoutines(home.family.id, today)
  const annonces = useAnnouncements(home.family.id, today)
  const isParent = home.access.kind === 'parent'
  useWakeLock(!isParent)
  const night = useNight()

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
    <div className={`app ${isParent ? 'is-parent' : 'is-tablet'} ${night ? 'night' : ''}`}>
      {!isParent && <FullscreenButton />}
      {googleMsg && <div className="banner" onClick={() => setGoogleMsg(null)}>{googleMsg}</div>}
      <main>
        {tab === 'today' && (
          <Today family={home.family} shifts={shifts} canEdit={isParent} events={events} members={home.members}
            onOpen={(event) => setEditing({ event, date: ymd(new Date(event.starts_at)) })}
            onAdd={(date) => setEditing({ date })}
            announcements={<Announcements data={annonces} members={home.members} today={today} familyId={home.family.id}
              myMemberId={home.access.member_id} isParent={isParent} shifts={shifts} />}
            reminders={<TodayReminders reminders={rem.reminders} done={rem.done} today={today} members={home.members} onToggle={toggleRem} compact />} />
        )}
        {tab === 'routines' && (
          <Routines data={routines} members={home.members} today={today} isParent={isParent} familyId={home.family.id} userId={home.access.user_id} />
        )}
        {tab === 'reminders' && (
          <Reminders reminders={rem.reminders} done={rem.done} today={today} members={home.members} onToggle={toggleRem}
            onOpen={(reminder) => setEditingRem({ reminder })} onAdd={() => setEditingRem({})} />
        )}
        {tab === 'shifts' && (
          <Shifts shifts={shifts} members={home.members} events={events} canEdit={isParent}
            onOpen={(event) => setEditing({ event, date: ymd(new Date(event.starts_at)) })} onChanged={shifts.reload} />
        )}
        {tab === 'settings' && isParent && <Settings home={home} onChanged={reload} />}
      </main>
      <nav className="tabbar">
        <Tab on={tab === 'today'} icon="📅" label="Agenda" onClick={() => setTab('today')} />
        {shifts.plans.length > 0 && <Tab on={tab === 'shifts'} icon="🔁" label="3×8" onClick={() => setTab('shifts')} />}
        <Tab on={tab === 'routines'} icon="⭐" label="Routines" onClick={() => setTab('routines')} />
        <button className="fab" onClick={() => (tab === 'reminders' ? setEditingRem({}) : setEditing({ date: ymd(new Date()) }))}>＋<span className="tl"> Ajouter</span></button>
        <Tab on={tab === 'reminders'} icon="🔔" label="Rappels" onClick={() => setTab('reminders')} />
        {isParent && <Tab on={tab === 'settings'} icon="⚙️" label="Réglages" onClick={() => setTab('settings')} />}
        <LiveDot live={live} />
      </nav>
      {editing && (
        <EventForm familyId={home.family.id} members={home.members} event={editing.event}
          defaultDate={editing.date} onClose={() => setEditing(null)} />
      )}
      {editingRem && (
        <ReminderForm familyId={home.family.id} members={home.members} reminder={editingRem.reminder}
          today={today} onClose={() => { setEditingRem(null); rem.reload() }} />
      )}
    </div>
  )
}

/** La date du jour (AAAA-MM-JJ, Paris), qui change toute seule à minuit. */
function useToday() {
  const [today, setToday] = useState(() => ymd(new Date()))
  useEffect(() => {
    const t = setInterval(() => setToday(ymd(new Date())), 60000)
    return () => clearInterval(t)
  }, [])
  return today
}

/** Mode nuit : écran sombre de 21 h à 7 h (heure de Paris). */
function useNight() {
  const calc = () => {
    const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date()).find((p) => p.type === 'hour')!.value)
    return h >= 21 || h < 7
  }
  const [night, setNight] = useState(calc)
  useEffect(() => {
    const t = setInterval(() => setNight(calc()), 60000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    document.documentElement.classList.toggle('night', night)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', night ? '#0b0f14' : '#2f6f5e')
  }, [night])
  return night
}

/** Plein écran sur la tablette (le navigateur exige un premier toucher). */
function FullscreenButton() {
  const [full, setFull] = useState(() => !!document.fullscreenElement)
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])
  if (full || !document.documentElement.requestFullscreen) return null
  return (
    <button className="fullscreen" onClick={() => document.documentElement.requestFullscreen().catch(() => {})}>
      ⛶ Plein écran
    </button>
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

function Tab({ on, icon, label, onClick }: { on: boolean; icon: string; label: string; onClick: () => void }) {
  return <button className={`tab ${on ? 'on' : ''}`} onClick={onClick}><span className="ti">{icon}</span><span className="tl">{label}</span></button>
}

function LiveDot({ live }: { live: Live }) {
  const label = live === 'live' ? 'En direct' : live === 'offline' ? 'Hors ligne' : 'Connexion…'
  return <span className={`live ${live}`} title={label}><i />{label}</span>
}

function Message({ text }: { text: string }) {
  return <div className="center-page"><p className="muted">{text}</p></div>
}
