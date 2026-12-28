/** The appointment card a dental cabinet hands out. rows: [label, value, done]. */
export default function Card({ title, price, rows }) {
  return (
    <div className="card">
      <div className="cardhead"><h2>{title}</h2><bdi>{price}</bdi></div>
      <svg className="smile" viewBox="0 0 100 14" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0H100V1Q50 27 0 1Z" /></svg>
      <dl>
        {rows.map(([label, value, done]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}<span className={done ? 'tick on' : 'tick'} aria-hidden="true">✓</span></dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
