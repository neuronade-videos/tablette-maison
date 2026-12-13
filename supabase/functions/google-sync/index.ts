// Synchronisation dans les deux sens entre les événements de l'appli et l'agenda Google d'essai.
// Appelée par l'appli (après un ajout ou une modification) et toutes les 2 minutes par le serveur.
// Règle en cas de modification des deux côtés en même temps : la modification faite dans l'appli gagne.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { admin, cors, json, secret, userFromRequest } from '../_shared/util.ts'
import { accessToken, gfetch, parisDate, parisMidnight, TZ } from '../_shared/google.ts'

const API = 'https://www.googleapis.com/calendar/v3'

type Link = { family_id: string; calendar_id: string; refresh_token: string; sync_token: string | null }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const db = admin()
  let families: string[] = []

  const cron = req.headers.get('x-cron-secret')
  if (cron && cron === (await secret(db, 'cron_secret'))) {
    const { data } = await db.from('google_links').select('family_id').not('refresh_token', 'is', null)
    families = (data ?? []).map((r) => r.family_id)
  } else {
    const user = await userFromRequest(req)
    if (!user) return json({ error: 'Non connecté' }, 401)
    const { data: acc } = await db.from('family_access').select('family_id').eq('user_id', user.id).maybeSingle()
    if (!acc) return json({ error: 'Pas de famille' }, 403)
    families = [acc.family_id]
  }

  const results: Record<string, unknown> = {}
  for (const fid of families) {
    const { data: link } = await db.from('google_links').select('*').eq('family_id', fid).maybeSingle()
    if (!link?.refresh_token || !link.calendar_id) { results[fid] = 'pas relié'; continue }
    try {
      const token = await accessToken(db, link.refresh_token)
      const pulled = await pull(db, token, link as Link)
      const pushed = await push(db, token, link as Link)
      await db.from('google_links').update({ last_sync_at: new Date().toISOString(), last_error: null }).eq('family_id', fid)
      results[fid] = { pulled, pushed }
    } catch (e) {
      await db.from('google_links').update({ last_error: String(e).slice(0, 500) }).eq('family_id', fid)
      results[fid] = { error: String(e) }
    }
  }
  return json(results)
})

// ---------- Google → appli ----------
async function pull(db: SupabaseClient, token: string, link: Link): Promise<number> {
  let pageToken: string | undefined
  let syncToken = link.sync_token
  let count = 0
  let nextSync: string | undefined
  while (true) {
    const q = new URLSearchParams({ singleEvents: 'true', showDeleted: 'true', maxResults: '250' })
    if (syncToken) q.set('syncToken', syncToken)
    else q.set('timeMin', new Date(Date.now() - 60 * 86400000).toISOString())
    if (pageToken) q.set('pageToken', pageToken)
    const r = await gfetch(token, `${API}/calendars/${encodeURIComponent(link.calendar_id)}/events?${q}`)
    if (r.status === 410) { syncToken = null; pageToken = undefined; continue } // jeton périmé : tout relire
    const j = await r.json()
    if (!r.ok) throw new Error(`Lecture Google : ${j.error?.message ?? r.status}`)
    for (const item of j.items ?? []) { await applyGoogleItem(db, link.family_id, item); count++ }
    if (j.nextPageToken) { pageToken = j.nextPageToken; continue }
    nextSync = j.nextSyncToken
    break
  }
  if (nextSync) await db.from('google_links').update({ sync_token: nextSync }).eq('family_id', link.family_id)
  return count
}

// deno-lint-ignore no-explicit-any
async function applyGoogleItem(db: SupabaseClient, fid: string, item: any) {
  const { data: local } = await db.from('events').select('*').eq('family_id', fid).eq('google_event_id', item.id).maybeSingle()
  const localDirty = local && (!local.google_synced_at || local.updated_at > local.google_synced_at)
  if (local && local.google_etag === item.etag) return // déjà connu
  if (localDirty) return // modifié dans l'appli entre-temps : l'appli gagne, on renverra sa version

  if (item.status === 'cancelled') {
    if (local && !local.deleted) {
      await db.from('events').update({ deleted: true, google_etag: item.etag, google_synced_at: new Date().toISOString() }).eq('id', local.id)
    }
    return
  }
  // « Pour : Selma, Waël » en première ligne de la description → personnes concernées
  let notes: string | null = item.description ?? null
  let member_ids: string[] | undefined
  const m = notes?.match(/^Pour : (.*)(\n|$)/)
  if (m) {
    const { data: members } = await db.from('members').select('id,name').eq('family_id', fid)
    const wanted = m[1].split(',').map((x: string) => x.trim().toLowerCase())
    member_ids = (members ?? []).filter((x) => wanted.includes(x.name.toLowerCase())).map((x) => x.id)
    notes = notes!.slice(m[0].length) || null
  }
  const allDay = !!item.start?.date
  const starts_at = allDay ? parisMidnight(item.start.date) : new Date(item.start.dateTime).toISOString()
  const ends_at = allDay ? parisMidnight(item.end.date) : new Date(item.end.dateTime).toISOString()
  const fields = {
    title: item.summary ?? '(sans titre)', notes, ...(member_ids ? { member_ids } : {}), starts_at, ends_at, all_day: allDay,
    deleted: false, google_etag: item.etag, google_synced_at: new Date().toISOString(),
  }
  if (local) await db.from('events').update(fields).eq('id', local.id)
  else {
    // Un événement créé dans l'appli porte son identifiant dans les propriétés privées
    const appId = item.extendedProperties?.private?.tmId
    if (appId) {
      const { data: byApp } = await db.from('events').select('id').eq('id', appId).eq('family_id', fid).maybeSingle()
      if (byApp) { await db.from('events').update({ ...fields, google_event_id: item.id }).eq('id', appId); return }
    }
    await db.from('events').insert({ ...fields, family_id: fid, source: 'google', google_event_id: item.id })
  }
}

// ---------- appli → Google ----------
async function push(db: SupabaseClient, token: string, link: Link): Promise<number> {
  const { data: rows } = await db.from('events').select('*').eq('family_id', link.family_id)
  const { data: members } = await db.from('members').select('id,name').eq('family_id', link.family_id)
  const names = new Map((members ?? []).map((m) => [m.id, m.name]))
  const dirty = (rows ?? []).filter((e) => !e.google_synced_at || e.updated_at > e.google_synced_at)
  const base = `${API}/calendars/${encodeURIComponent(link.calendar_id)}/events`
  let n = 0
  for (const e of dirty) {
    if (e.deleted) {
      if (e.google_event_id) {
        const r = await gfetch(token, `${base}/${encodeURIComponent(e.google_event_id)}`, { method: 'DELETE' })
        if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error(`Suppression Google : ${r.status}`)
      }
      await db.from('events').update({ google_synced_at: new Date().toISOString() }).eq('id', e.id)
      n++
      continue
    }
    const who = (e.member_ids ?? []).map((id: string) => names.get(id)).filter(Boolean).join(', ')
    const body = {
      summary: e.title,
      description: [who ? `Pour : ${who}` : null, e.notes].filter(Boolean).join('\n') || undefined,
      start: e.all_day ? { date: parisDate(e.starts_at) } : { dateTime: e.starts_at, timeZone: TZ },
      end: e.all_day ? { date: parisDate(e.ends_at) } : { dateTime: e.ends_at, timeZone: TZ },
      extendedProperties: { private: { tmId: e.id } },
    }
    let r = e.google_event_id
      ? await gfetch(token, `${base}/${encodeURIComponent(e.google_event_id)}`, { method: 'PATCH', body: JSON.stringify(body) })
      : await gfetch(token, base, { method: 'POST', body: JSON.stringify(body) })
    if (r.status === 404 || r.status === 410) r = await gfetch(token, base, { method: 'POST', body: JSON.stringify(body) })
    const j = await r.json()
    if (!r.ok) throw new Error(`Envoi Google : ${j.error?.message ?? r.status}`)
    await db.from('events').update({ google_event_id: j.id, google_etag: j.etag, google_synced_at: new Date().toISOString() }).eq('id', e.id)
    n++
  }
  return n
}
