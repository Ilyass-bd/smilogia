import { useCallback, useEffect, useState } from 'react'
import config from '../site.config.json'
import { cabinetNow, freeTimes, openDays, toTime, whatsappUrl } from '../shared/rules.js'
import { longDate, money, shortDate, strings } from './i18n.js'
import Card from './Card.jsx'
import Request from './Request.jsx'
import Owner from './Owner.jsx'
import MadeBy from './MadeBy.jsx'

const languages = { fr: ['FR', 'Français'], en: ['EN', 'English'], ar: ['ع', 'العربية'] }
const read = (key) => { try { return localStorage.getItem(key) } catch { return null } }
const write = (key, value) => { try { localStorage.setItem(key, value) } catch { /* private browsing */ } }
const firstLang = () => [read('dental-lang'), ...navigator.languages].map((c) => c?.slice(0, 2)).find((c) => strings[c]) ?? 'fr'
// With no saved choice, the page follows the phone's light or dark setting.
const firstDark = () => (read('dental-theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark'
const tel = `tel:${config.phone.replaceAll(' ', '')}`

export default function App() {
  const [lang, setLang] = useState(firstLang)
  const [dark, setDark] = useState(firstDark)
  const [hash, setHash] = useState(location.hash)
  const [treatmentId, setTreatment] = useState(config.treatments[0].id)
  const [day, setDay] = useState('')
  const [start, setStart] = useState(null)
  const [busy, setBusy] = useState([])
  const [unknown, setUnknown] = useState(false)
  const [booking, setBooking] = useState(false)
  const t = strings[lang]
  const treatment = config.treatments.find((s) => s.id === treatmentId)
  const days = openDays(config)
  const times = (date) => freeTimes(config, busy, date, treatment.minutes)
  // Until the patient chooses, show the first day that still has a free time.
  const date = day || days.find((d) => times(d).length) || days[0]
  const today = cabinetNow(config).date
  const free = times(date)
  // A time that stopped being free (longer treatment, or taken meanwhile) is dropped.
  const picked = free.includes(start) ? start : null

  const loadBusy = useCallback(async () => {
    try {
      const reply = await fetch('/api/busy')
      if (!reply.ok) throw new Error()
      setBusy(await reply.json())
      setUnknown(false)
    } catch { setUnknown(true) }
  }, [])

  useEffect(() => {
    const follow = () => { setHash(location.hash); setBooking(false) }
    window.addEventListener('hashchange', follow)
    return () => window.removeEventListener('hashchange', follow)
  }, [])
  useEffect(() => { if (hash !== '#/owner') loadBusy() }, [hash, loadBusy])
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    document.title = `${config.name[lang]}, ${config.tagline[lang]}`
  }, [lang])
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  }, [dark])

  const tools = (
    <div className="tools">
      <div role="group" aria-label={t.language} className="languages" dir="ltr">
        {Object.entries(languages).map(([code, [label, full]]) => <button key={code} lang={code} aria-label={full} aria-pressed={lang === code} onClick={() => { setLang(code); write('dental-lang', code) }}>{label}</button>)}
      </div>
      <button className="theme" aria-label={t.darkMode} aria-pressed={dark} onClick={() => { setDark(!dark); write('dental-theme', dark ? 'light' : 'dark') }}>{dark ? '☀' : '☾'}</button>
    </div>
  )

  if (hash === '#/owner') return <Owner t={t} lang={lang} tools={tools} />

  // The two first lines of the card are the choices themselves.
  const rows = [
    [t.treatment, <select aria-label={t.treatment} value={treatmentId} onChange={(e) => setTreatment(e.target.value)}>{config.treatments.map((s) => <option key={s.id} value={s.id}>{s.name[lang]}</option>)}</select>, true],
    [t.day, <select aria-label={t.day} value={date} onChange={(e) => { setDay(e.target.value); setStart(null) }}>{days.map((d) => <option key={d} value={d}>{d === today ? t.today : shortDate(d, lang)}</option>)}</select>, true],
    [t.hour, picked === null ? <a className="todo" href="#times" onClick={(e) => { e.preventDefault(); document.getElementById('times').focus() }}>{t.toChoose}</a> : <bdi dir="ltr">{toTime(picked)}</bdi>, picked !== null],
  ]
  const price = `${treatment.from ? `${t.from} ` : ''}${money(treatment.price, lang)}`
  const groups = [[t.morning, free.filter((m) => m < 13 * 60)], [t.afternoon, free.filter((m) => m >= 13 * 60)]].filter(([, list]) => list.length)

  return (
    <>
      <header className="wrap top">
        <span className="brand"><img src="/logo.svg" alt="" width="30" height="30" /><span>{config.name[lang]}</span></span>
        {tools}
      </header>

      <main className="wrap">
        {booking && picked !== null ? (
          <Request t={t} lang={lang} treatment={treatment} price={price} date={date} start={picked} back={(sent) => { setBooking(false); if (sent) setStart(null); loadBusy() }} />
        ) : (
          <div className="book">
            <div>
              <h1>{t.title} <strong>{t.titleBold}</strong></h1>
              <Card title={t.card} price={price} rows={rows} />
              <p className="day muted">{longDate(date, lang)}, {t.minutes.replace('{n}', treatment.minutes)}</p>
            </div>
            <div>
              <section id="times" tabIndex={-1} aria-label={t.freeTimes}>
                {unknown && <p className="muted" role="status">{t.busyUnknown}</p>}
                {!groups.length && <p className="muted">{t.none}</p>}
                {groups.map(([label, list]) => (
                  <div key={label}>
                    <h2>{label}</h2>
                    <div className="times">
                      {list.map((m) => <button key={m} className="time" aria-pressed={picked === m} onClick={() => setStart(m)}>{toTime(m)}</button>)}
                    </div>
                  </div>
                ))}
              </section>
              <div className="urgent"><span>{t.pain}</span><a href={tel}>{t.call}</a></div>
              <div className="bar" aria-live="polite">
                <button className="button" disabled={picked === null} onClick={() => { setBooking(true); window.scrollTo(0, 0) }}>{picked === null ? t.pick : t.next.replace('{t}', toTime(picked))}</button>
              </div>
            </div>
          </div>
        )}

        <section className="info">
          <div>
            <h2>{t.hours}</h2>
            <p>{t.weekdays}: <bdi dir="ltr">{config.hours.weekdays.map((p) => p.join(' – ')).join(', ')}</bdi></p>
            <p>{t.saturday}: <bdi dir="ltr">{config.hours.saturday.map((p) => p.join(' – ')).join(', ')}</bdi></p>
            <p>{t.sunday}</p>
          </div>
          <div>
            <h2>{t.find}</h2>
            <p>{config.address[lang]}</p>
            <div className="actions">
              <a className="button line" href={tel}>{t.call} <bdi dir="ltr">{config.phone}</bdi></a>
              <a className="button line" href={whatsappUrl(config.whatsappNumber, t.hello)} target="_blank" rel="noreferrer">WhatsApp</a>
            </div>
          </div>
        </section>
      </main>
      <footer className="wrap"><p>{t.sample}</p><a href="#/owner">{t.owner}</a><MadeBy lang={lang} /></footer>
    </>
  )
}
