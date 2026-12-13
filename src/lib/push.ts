import { supabase } from './supabase'

// Clé publique des notifications (pas secrète : elle identifie notre serveur auprès du téléphone)
const VAPID_PUBLIC = 'BEFIRqVpB_7N7jZv3r__R0ReY1U_-aemYsKAo_UzbSPnlphr5U64N9oyuPWssSlA0DcKAOsDebbSzFu51QKYizs'

export type PushState = 'checking' | 'ios-install' | 'unsupported' | 'denied' | 'off' | 'on'

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isInstalled = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

function keyBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

export async function pushState(): Promise<PushState> {
  const ok = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  if (!ok) return isIos() && !isInstalled() ? 'ios-install' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  return sub && Notification.permission === 'granted' ? 'on' : 'off'
}

async function saveSub(sub: PushSubscription, userId: string, familyId: string) {
  const j = sub.toJSON()
  return supabase.from('push_subscriptions').upsert({
    endpoint: j.endpoint!, user_id: userId, family_id: familyId, p256dh: j.keys!.p256dh, auth: j.keys!.auth,
  })
}

/** Demande l'autorisation et abonne ce téléphone. */
export async function enablePush(userId: string, familyId: string): Promise<PushState> {
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off'
  const reg = await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC) }))
  const { error } = await saveSub(sub, userId, familyId)
  if (error) throw error
  return 'on'
}

/** Ré-enregistre l'abonnement (au cas où le téléphone l'aurait renouvelé). */
export async function refreshPush(userId: string, familyId: string) {
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (sub) await saveSub(sub, userId, familyId)
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration()
  await (await reg?.pushManager.getSubscription())?.unsubscribe()
}

export async function testPush() {
  const { data, error } = await supabase.functions.invoke('notify', { body: {} })
  if (error) throw error
  return (data as { sent: number }).sent
}
