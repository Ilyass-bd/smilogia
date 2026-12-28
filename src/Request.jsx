import { useEffect, useRef, useState } from 'react'
import config from '../site.config.json'
import { checkRequest, toTime, whatsappUrl } from '../shared/rules.js'
import { longDate } from './i18n.js'
import Card from './Card.jsx'

export default function Request({ t, lang, treatment, price, date, start, back }) {
  const [form, setForm] = useState({ name: '', phone: '', website: '' })
  const [errors, setErrors] = useState([])
  const [state, setState] = useState('edit')
  const heading = useRef(null)
  useEffect(() => { heading.current.focus({ preventScroll: true }) }, [state === 'ok'])

  const field = (name) => ({ name, value: form[name], onChange: (e) => setForm({ ...form, [name]: e.target.value }), 'aria-invalid': errors.includes(name) || undefined, 'aria-describedby': errors.includes(name) ? `err-${name}` : undefined })
  const problem = (name) => errors.includes(name) && <span className="error" id={`err-${name}`}>{t.errors[name]}</span>

  async function send(e) {
    e.preventDefault()
    const body = { ...form, treatment: treatment.id, date, start }
    const found = form.website ? [] : checkRequest(config, body).errors ?? []
    setErrors(found)
    if (found.length) return e.target.querySelector(`[name="${found[0]}"]`)?.focus()
    setState('sending')
    try {
      const reply = await fetch('/api/requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      setState(reply.ok ? 'ok' : reply.status === 429 ? 'tooMany' : reply.status === 409 ? 'taken' : 'failed')
    } catch {
      setState('failed')
    }
  }

  const card = <Card title={t.card} price={price} rows={[[t.treatment, treatment.name[lang], true], [t.day, longDate(date, lang), true], [t.hour, <bdi dir="ltr">{toTime(start)}</bdi>, true]]} />

  return (
    <section className="request">
      <button className="link" onClick={() => back(state === 'ok')}>{t.back}</button>
      <h1 ref={heading} tabIndex={-1} role={state === 'ok' ? 'status' : undefined}>{state === 'ok' ? t.ok : t.almost} <strong>{state === 'ok' ? t.okBold : t.almostBold}</strong></h1>
      {card}
      {state === 'ok' ? (
        <>
          <p className="after">{t.okText}</p>
          <button className="button" onClick={() => back(true)}>{t.site}</button>
        </>
      ) : (
        <form onSubmit={send} noValidate>
          {problem('time')}
          <label>{t.name}<input autoComplete="name" {...field('name')} />{problem('name')}</label>
          <label>{t.phone}<input type="tel" dir="ltr" autoComplete="tel" placeholder="06 12 34 56 78" {...field('phone')} />{problem('phone')}</label>
          <label className="trap" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" {...field('website')} /></label>
          {['failed', 'tooMany', 'taken'].includes(state) && <p className="error" role="alert">{t[state]} <a href={whatsappUrl(config.whatsappNumber, t.hello)}>WhatsApp</a></p>}
          <p className="muted">{t.confirmNote}</p>
          <button className="button" disabled={state === 'sending'}>{state === 'sending' ? t.sending : t.send}</button>
        </form>
      )}
    </section>
  )
}
