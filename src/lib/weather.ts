import { useEffect, useState } from 'react'

// Météo gratuite Open-Meteo (sans compte). On n'envoie que les coordonnées de la ville.
export type Weather = { now: number; code: number; min: number; max: number; rain: number | null; isDay: boolean }

export function useWeather(lat: number | null | undefined, lon: number | null | undefined) {
  const key = `tm-weather-${lat}-${lon}`
  const [w, setW] = useState<Weather | null>(() => {
    try { return JSON.parse(localStorage.getItem(key) ?? 'null') } catch { return null }
  })
  useEffect(() => {
    if (lat == null || lon == null) return
    let stop = false
    async function load() {
      try {
        const u = new URL('https://api.open-meteo.com/v1/forecast')
        u.search = new URLSearchParams({
          latitude: String(lat), longitude: String(lon), timezone: 'Europe/Paris', forecast_days: '1',
          current: 'temperature_2m,weather_code,is_day',
          daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max',
        }).toString()
        const r = await fetch(u)
        const j = await r.json()
        const v: Weather = {
          now: Math.round(j.current.temperature_2m), code: j.current.weather_code, isDay: !!j.current.is_day,
          min: Math.round(j.daily.temperature_2m_min[0]), max: Math.round(j.daily.temperature_2m_max[0]),
          rain: j.daily.precipitation_probability_max?.[0] ?? null,
        }
        if (!stop) { setW(v); localStorage.setItem(key, JSON.stringify(v)) }
      } catch { /* hors ligne : on garde la dernière météo */ }
    }
    load()
    const t = setInterval(load, 30 * 60000)
    return () => { stop = true; clearInterval(t) }
  }, [lat, lon, key])
  return w
}

/** Code météo WMO → pictogramme + mot simple */
export function describe(code: number, isDay = true): { icon: string; label: string } {
  if (code === 0) return isDay ? { icon: '☀️', label: 'Soleil' } : { icon: '🌙', label: 'Ciel clair' }
  if (code <= 2) return { icon: isDay ? '🌤️' : '☁️', label: 'Quelques nuages' }
  if (code === 3) return { icon: '☁️', label: 'Nuageux' }
  if (code <= 48) return { icon: '🌫️', label: 'Brouillard' }
  if (code <= 57) return { icon: '🌦️', label: 'Bruine' }
  if (code <= 67) return { icon: '🌧️', label: 'Pluie' }
  if (code <= 77) return { icon: '❄️', label: 'Neige' }
  if (code <= 82) return { icon: '🌦️', label: 'Averses' }
  if (code <= 86) return { icon: '🌨️', label: 'Averses de neige' }
  return { icon: '⛈️', label: 'Orage' }
}

export type Place = { name: string; admin: string; lat: number; lon: number }

export async function searchCity(q: string): Promise<Place[]> {
  const u = new URL('https://geocoding-api.open-meteo.com/v1/search')
  u.search = new URLSearchParams({ name: q, count: '6', language: 'fr', countryCode: 'FR' }).toString()
  const r = await fetch(u)
  const j = await r.json()
  // deno-lint-ignore no-explicit-any
  return (j.results ?? []).map((x: any) => ({ name: x.name, admin: [x.postcodes?.[0], x.admin2 ?? x.admin1].filter(Boolean).join(' · '), lat: x.latitude, lon: x.longitude }))
}
