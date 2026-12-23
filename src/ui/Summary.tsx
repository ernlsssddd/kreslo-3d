import { useEffect, useRef, useState } from 'react'
import { dateRu, daysRu, money, quote } from '../config'
import { exportSpec } from '../export/spec'
import { reducedMotion, useStore } from '../store'

/** Число «докручивается» до нового значения, а не прыгает. */
function useRolling(value: number) {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useEffect(() => {
    if (reducedMotion) return setShown(value)
    const a = from.current
    const t0 = performance.now()
    let id = 0
    const step = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - t0) / 520))
      from.current = a + (value - a) * (1 - Math.pow(1 - k, 3))
      setShown(k === 1 ? value : Math.round(from.current / 100) * 100)
      if (k < 1) id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [value])
  return shown
}

export function Summary() {
  const s = useStore()
  const q = quote(s)
  const total = useRolling(q.total)
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle')

  const run = async () => {
    setState('busy')
    try {
      await exportSpec(s, s.light)
      setState('done')
    } catch (e) {
      console.error(e)
      setState('error')
    }
    setTimeout(() => setState('idle'), 3500)
  }

  return (
    <section className="summary" aria-label="Стоимость и срок">
      <details>
        <summary>
          <span className="price" data-testid="price" data-value={q.total}>
            {money(total)} <small>₸</small>
          </span>
          <span className="more">Из чего цена</span>
        </summary>
        <dl>
          {q.rows.map((r) => (
            <div key={r.label}>
              <dt>{r.label}</dt>
              <dd>{money(r.value)} ₸</dd>
            </div>
          ))}
        </dl>
      </details>
      <p className="lead" data-testid="lead" data-days={q.days}>
        {daysRu(q.days)}, готово к {dateRu(q.ready)}
      </p>
      <p className="demo">Демо, цены условные</p>
      <p className="sr" aria-live="polite">
        {`Цена ${money(q.total)} тенге, срок ${daysRu(q.days)}`}
      </p>
      <button type="button" className="export" onClick={run} disabled={!s.ready || state === 'busy'} data-testid="export" data-state={state}>
        {{ idle: 'Экспорт спецификации', busy: 'Готовим файлы', done: 'PNG и PDF сохранены', error: 'Не получилось, повторите' }[state]}
      </button>
    </section>
  )
}
