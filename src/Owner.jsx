import { useCallback, useEffect, useState } from 'react'
import config from '../site.config.json'
import { STEP, addDays, cabinetNow, periods, toTime, whatsappUrl } from '../shared/rules.js'
import { longDate, money } from './i18n.js'

const savedKey = () => { try { return sessionStorage.getItem('dental-key') ?? '' } catch { return '' } }

export default function Owner({ t, lang, tools }) {
  const [key, setKey] = useState(savedKey)
  const [typed, setTyped] = useState('')
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const [clash, setClash] = useState(false)
  const [offset, setOffset] = useState(0)
  const date = addDays(cabinetNow(config).date, offset)
  // Every half hour the cabinet is open that day.
  const slots = periods(config, date).flatMap(([from, to]) => Array.from({ length: (to - from) / STEP }, (_, i) => from + i * STEP))
  const treatmentName = (id) => config.treatments.find((s) => s.id === id)?.name[lang] ?? id

  const api = useCallback((path, options) => fetch(`/api/owner/${path}`, { ...options, headers: { Authorization: `Bearer ${key}` } }), [key])
  const load = useCallback(async () => {
    if (!key) return
    try {
      const reply = await api('bookings')
      if (reply.status === 401) { setKey(''); setError(t.wrong); return }
      if (reply.status === 429) { setKey(''); setError(t.lockedOut); return }
      if (!reply.ok) throw new Error()
      setList(await reply.json())
      setError('')
      try { sessionStorage.setItem('dental-key', key) } catch { /* ignore */ }
    } catch { setError(t.loadError) }
  }, [api, key, t])
  useEffect(() => { load(); const timer = setInterval(load, 20000); return () => clearInterval(timer) }, [load])

  async function change(path, options) {
    setClash(false)
    try {
      const reply = await api(path, options)
      if (reply.status === 409) setClash(true)
      else if (!reply.ok) throw new Error()
      await load()
    } catch { setError(t.loadError) }
  }
  const answer = (b, status) => change(`bookings/${b.id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
  const block = (start) => change('blocks', { method: 'POST', body: JSON.stringify({ date, start, end: start + STEP }) })

  if (!key) return (
    <main className="wrap signin">
      {tools}
      <h1>{t.owner}</h1>
      <form onSubmit={(e) => { e.preventDefault(); setError(''); setKey(typed) }}>
        <label>{t.password}<input type="password" autoComplete="current-password" value={typed} onChange={(e) => setTyped(e.target.value)} required /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button">{t.signIn}</button>
      </form>
      <p><a href="#">{t.site}</a></p>
    </main>
  )

  const all = list ?? []
  const waiting = all.filter((b) => b.status === 'new')
  const visits = all.filter((b) => b.status === 'confirmed' && b.date === date)

  return (
    <main className="wrap owner">
      <div className="ownerhead">
        <a href="#">{t.site}</a>
        <button className="link" onClick={() => { try { sessionStorage.removeItem('dental-key') } catch { /* ignore */ } setKey(''); setList(null); setTyped('') }}>{t.signOut}</button>
        {tools}
      </div>
      {error && <p className="error" role="alert">{error} <button className="link" onClick={load}>{t.retry}</button></p>}
      {clash && <p className="error clash" role="alert">{t.clash}</p>}
      {!list && !error && <p role="status">{t.loading}</p>}
      {list && <div className="book">
        <section aria-labelledby="requests">
          <h1 id="requests">{t.requests} ({waiting.length})</h1>
          {!waiting.length && <p className="muted">{t.noRequests}</p>}
          <ul className="requests">
            {waiting.map((b) => (
              <li key={b.id}>
                <p className="when"><bdi dir="ltr">{toTime(b.start)}</bdi> {longDate(b.date, lang)}</p>
                <p><strong><bdi>{b.name}</bdi></strong><br />{treatmentName(b.treatment)}, <bdi>{money(b.price, lang)}</bdi></p>
                <div className="actions">
                  <a className="button line" href={`tel:${b.phone}`} dir="ltr">{b.phone}</a>
                  <a className="button line" href={whatsappUrl(`212${b.phone.slice(1)}`, '')} target="_blank" rel="noreferrer">WhatsApp</a>
                </div>
                <div className="actions">
                  <button className="button" onClick={() => answer(b, 'confirmed')}>{t.confirm}</button>
                  <button className="button line" onClick={() => answer(b, 'cancelled')}>{t.refuse}</button>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="planning">
          <h2 id="planning">{t.planning}</h2>
          <p className="date">{longDate(date, lang)}</p>
          <div className="pair">
            <button className="button line" disabled={offset === 0} onClick={() => setOffset(offset - 1)}>{t.earlier}</button>
            <button className="button line" disabled={offset === config.daysAhead - 1} onClick={() => setOffset(offset + 1)}>{t.later}</button>
          </div>
          {!slots.length && <p className="muted">{t.closed}</p>}
          <ul className="agenda">
            {slots.map((start) => {
              const visit = visits.find((b) => start >= b.start && start < b.end)
              const asked = waiting.some((b) => b.date === date && start >= b.start && start < b.end)
              // A long visit is written once, on its first line.
              const first = visit?.start === start
              return (
                <li key={start} className={visit ? 'taken' : asked ? 'asked' : ''}>
                  <bdi dir="ltr">{toTime(start)}</bdi>
                  <span>{visit ? (first ? (visit.blocked ? t.blocked : <><bdi>{visit.name}</bdi>, {treatmentName(visit.treatment)}</>) : '″') : asked ? t.waiting : t.free}</span>
                  {!visit && <button className="link" aria-label={`${t.block} ${toTime(start)}`} onClick={() => block(start)}>{t.block}</button>}
                  {first && <button className="link" aria-label={`${t.cancel} ${toTime(start)}`} onClick={() => window.confirm(t.confirmCancel.replace('{n}', toTime(start))) && (visit.blocked ? change(`bookings/${visit.id}`, { method: 'DELETE' }) : answer(visit, 'cancelled'))}>{t.cancel}</button>}
                </li>
              )
            })}
          </ul>
        </section>
      </div>}
    </main>
  )
}
