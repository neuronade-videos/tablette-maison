// Envoie les notifications : rappels d'événements, rappels sur mesure, « Walid travaille ce soir ».
// Appelée chaque minute par le serveur (pg_cron), ou par l'appli pour une notification de test.
import webpush from 'npm:web-push@3.6.7'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { admin, cors, json, secret, userFromRequest } from '../_shared/util.ts'
import { parisDate, parisMidnight } from '../_shared/google.ts'

const WINDOW_MS = 15 * 60000 // on rattrape jusqu'à 15 min de retard
const APP_URL = 'https://tablette-maison.vercel.app/'

type Msg = { title: string; body: string; tag?: string }
type Member = { id: string; name: string; role: string }
type Plan = { id: string; member_id: string; start_date: string; pattern: string }

function at(day: string, hhmm: string) {
  // « 2026-12-14 » + « 19:00 » à Paris → Date
  const base = new Date(parisMidnight(day)).getTime()
  const [h, m] = hhmm.split(':').map(Number)
  // on recalcule via midi pour éviter les décalages du changement d'heure
  const guess = new Date(base + (h * 60 + m) * 60000)
  const back = parisDate(guess.toISOString())
  return back === day ? guess : new Date(parisMidnight(day))
}
function addDays(day: string, n: number) {
  const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10)
}
function hm(d: Date) {
  return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(d)
}
function codeFor(plan: Plan, ov: Map<string, string>, day: string) {
  if (ov.has(day)) return ov.get(day)!
  const n = plan.pattern.length
  const k = Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${plan.start_date}T12:00:00Z`)) / 86400000)
  return plan.pattern[((k % n) + n) % n]
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const db = admin()
  webpush.setVapidDetails('mailto:contact@tablette-maison.local', (await secret(db, 'vapid_public'))!, (await secret(db, 'vapid_private'))!)

  // Notification de test pour le téléphone qui la demande
  const cron = req.headers.get('x-cron-secret')
  if (!cron || cron !== (await secret(db, 'cron_secret'))) {
    const user = await userFromRequest(req)
    if (!user) return json({ error: 'Non connecté' }, 401)
    const asked = await req.json().catch(() => ({}))
    if (asked?.announcement_id) return json(await announce(db, user.id, asked.announcement_id))
    const errors: string[] = []
    const n = await sendToUsers(db, [user.id], { title: 'Tablette Maison', body: 'Les notifications marchent sur ce téléphone ✅', tag: 'test' }, errors)
    return json({ sent: n, errors })
  }

  // Diagnostic (serveur seulement) : essai vers un utilisateur précis, avec le détail des erreurs
  const body = await req.json().catch(() => ({}))
  if (body?.test_user) {
    const errors: string[] = []
    const n = await sendToUsers(db, [body.test_user], { title: 'Tablette Maison', body: 'Essai de notification ✅', tag: 'test' }, errors)
    return json({ sent: n, errors })
  }

  const now = Date.now()
  const today = parisDate(new Date(now).toISOString())
  const { data: families } = await db.from('families').select('id')
  let total = 0
  for (const f of families ?? []) total += await runFamily(db, f.id, now, today)
  return json({ sent: total })
})

async function runFamily(db: SupabaseClient, fid: string, now: number, today: string) {
  const [{ data: members }, { data: access }, { data: plans }, { data: ovs }] = await Promise.all([
    db.from('members').select('id,name,role').eq('family_id', fid),
    db.from('family_access').select('user_id,member_id,kind').eq('family_id', fid),
    db.from('shift_plans').select('*').eq('family_id', fid),
    db.from('shift_overrides').select('*').eq('family_id', fid),
  ])
  const ms = (members ?? []) as Member[]
  const parents = ms.filter((m) => m.role === 'parent')
  const usersOf = (memberId: string) => (access ?? []).filter((a) => a.kind === 'parent' && a.member_id === memberId).map((a) => a.user_id)
  const ovMap = new Map<string, Map<string, string>>()
  for (const o of ovs ?? []) { if (!ovMap.has(o.plan_id)) ovMap.set(o.plan_id, new Map()); ovMap.get(o.plan_id)!.set(o.day, o.code) }
  const planOf = (memberId: string) => (plans ?? []).find((p) => p.member_id === memberId) as Plan | undefined

  /** Pas de notification pendant le sommeil après une nuit : on la repousse au réveil (14 h). */
  const effective = (memberId: string, t: Date) => {
    const p = planOf(memberId)
    if (!p) return t
    const day = parisDate(t.toISOString())
    if (codeFor(p, ovMap.get(p.id) ?? new Map(), addDays(day, -1)) !== 'N') return t
    const from = at(day, '06:10'), to = at(day, '14:00')
    return t >= from && t < to ? to : t
  }
  /** Les parents à prévenir (les enfants n'ont pas de téléphone : on prévient les parents). */
  const targets = (ids: string[]) => {
    const p = parents.filter((m) => ids.includes(m.id))
    return p.length ? p : parents
  }
  const names = (ids: string[]) => ids.map((id) => ms.find((m) => m.id === id)?.name).filter(Boolean).join(', ')

  let sent = 0
  const fire = async (key: string, memberId: string, t: Date, msg: Msg, before?: Date) => {
    const eff = effective(memberId, t)
    if (before && eff >= before) return // repoussé après le début : inutile
    if (eff.getTime() > now || eff.getTime() <= now - WINDOW_MS) return
    const fullKey = `${key}:${memberId}`
    const { error } = await db.from('notification_log').insert({ key: fullKey, family_id: fid })
    if (error) return // déjà envoyée
    sent += await sendToUsers(db, usersOf(memberId), msg)
  }

  // 1. Rappels attachés aux événements
  const { data: events } = await db.from('events').select('id,title,starts_at,all_day,member_ids,alerts')
    .eq('family_id', fid).eq('deleted', false)
    .gte('starts_at', new Date(now - 3600000).toISOString()).lte('starts_at', new Date(now + 15 * 86400000).toISOString())
  for (const e of events ?? []) {
    const alerts = (e.alerts ?? []) as { d?: number; t?: string; m?: number }[]
    const start = new Date(e.starts_at)
    const startDay = parisDate(e.starts_at)
    for (const a of alerts) {
      const t = a.m != null ? new Date(start.getTime() - a.m * 60000) : at(addDays(startDay, -(a.d ?? 0)), a.t ?? '19:00')
      const dayTxt = startDay === parisDate(new Date(now).toISOString()) ? "Aujourd'hui" : startDay === addDays(parisDate(new Date(now).toISOString()), 1) ? 'Demain' : new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' }).format(start)
      const who = e.member_ids?.length ? ` · ${names(e.member_ids)}` : ''
      const msg = { title: `📅 ${e.title}`, body: `${dayTxt}${e.all_day ? '' : ` à ${hm(start)}`}${who}`, tag: `evt-${e.id}` }
      const k = a.m != null ? `m${a.m}` : `d${a.d ?? 0}-${a.t ?? '19:00'}`
      for (const m of targets(e.member_ids ?? [])) await fire(`evt:${e.id}:${k}:${e.starts_at}`, m.id, t, msg, start)
    }
  }

  // 2. Rappels sur mesure
  const { data: reminders } = await db.from('reminders').select('*').eq('family_id', fid).eq('archived', false)
  const { data: dones } = await db.from('reminder_done').select('reminder_id,day,done').eq('family_id', fid).eq('day', today)
  const doneToday = new Set((dones ?? []).filter((d) => d.done).map((d) => d.reminder_id))
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay()
  for (const r of reminders ?? []) {
    if (today < r.start_date) continue
    let due = false
    if (r.nag) due = !r.done_at
    else if (r.repeat === 'once') due = r.start_date === today && !r.done_at
    else if (r.repeat === 'daily') due = true
    else if (r.repeat === 'weekly') due = (r.days ?? []).includes(dow)
    else if (r.repeat === 'monthly') {
      const want = Number(r.start_date.slice(8))
      const last = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate()
      due = Number(today.slice(8)) === Math.min(want, last)
    } else if (r.repeat === 'yearly') due = r.start_date.slice(5) === today.slice(5)
    if (!due || doneToday.has(r.id)) continue
    const t = at(today, String(r.at_time).slice(0, 5))
    const msg = { title: `🔔 ${r.title}`, body: r.notes || (r.nag ? 'À faire (je te le redemande chaque jour jusqu\'à ce que ce soit fait)' : 'Rappel'), tag: `rem-${r.id}` }
    for (const m of targets(r.recipients ?? [])) await fire(`rem:${r.id}:${today}`, m.id, t, msg)
  }

  // 3. « Walid travaille ce soir / cette nuit » pour l'autre parent, à 13 h
  for (const p of (plans ?? []) as Plan[]) {
    const c = codeFor(p, ovMap.get(p.id) ?? new Map(), today)
    if (c !== 'S' && c !== 'N') continue
    const who = ms.find((m) => m.id === p.member_id)?.name ?? '?'
    const msg = c === 'S'
      ? { title: `🌆 ${who} travaille ce soir`, body: '14h00 – 22h10 : prévois la soirée avec les enfants.', tag: 'shift' }
      : { title: `🌙 ${who} travaille cette nuit`, body: '22h00 – 6h10, puis sommeil demain jusqu\'à 14h.', tag: 'shift' }
    for (const m of parents.filter((x) => x.id !== p.member_id)) await fire(`shift:${p.id}:${today}`, m.id, at(today, '13:00'), msg)
  }
  return sent
}

const KIND_ICON: Record<string, string> = { info: '💬', conge: '🏖️', attention: '⚠️', besoin: '🙋', bravo: '🎉' }

/** Nouvelle annonce « Un truc à dire ? » : on prévient les parents (sauf celui qui l'a écrite). */
async function announce(db: SupabaseClient, userId: string, id: string) {
  const { data: acc } = await db.from('family_access').select('family_id').eq('user_id', userId).maybeSingle()
  const { data: a } = await db.from('announcements').select('*').eq('id', id).maybeSingle()
  if (!acc || !a || a.family_id !== acc.family_id) return { sent: 0 }
  const fresh = Date.now() - new Date(a.created_at).getTime() < 10 * 60000
  if (!fresh) return { sent: 0 }
  const { error } = await db.from('notification_log').insert({ key: `annonce:${a.id}`, family_id: a.family_id })
  if (error) return { sent: 0 } // déjà envoyée
  const { data: who } = a.member_id ? await db.from('members').select('name').eq('id', a.member_id).maybeSingle() : { data: null }
  const { data: parents } = await db.from('family_access').select('user_id').eq('family_id', a.family_id).eq('kind', 'parent')
  const targets = (parents ?? []).map((p) => p.user_id).filter((u) => u !== userId)
  const fmt = (d: string) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'long' }).format(new Date(`${d}T12:00:00Z`))
  const when = a.kind === 'conge' ? ` (du ${fmt(a.from_day)} au ${fmt(a.until_day)})` : ''
  const sent = await sendToUsers(db, targets, { title: `${KIND_ICON[a.kind] ?? '📣'} ${who?.name ?? 'Annonce'} a un truc à dire`, body: `${a.text}${when}`, tag: `annonce-${a.id}` })
  return { sent }
}

async function sendToUsers(db: SupabaseClient, userIds: string[], msg: Msg, errors: string[] = []) {
  if (!userIds.length) return 0
  const { data: subs } = await db.from('push_subscriptions').select('*').in('user_id', userIds)
  let n = 0
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ ...msg, url: APP_URL }), { TTL: 3600 })
      n++
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode
      const detail = `${code ?? '?'} ${(e as { body?: string }).body ?? (e as Error).message ?? e}`
      console.error('push refusé', s.endpoint.slice(0, 40), detail)
      errors.push(detail)
      if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint) // téléphone désabonné
    }
  }
  return n
}
