import { lazy, Suspense, useEffect } from 'react'
import { PRODUCT } from '../config'
import { useStore } from '../store'
import { Panel } from './Panel'
import { Summary } from './Summary'

const Stage = lazy(() => import('../three/Stage').then((m) => ({ default: m.Stage })))
const THEME = { studio: '#d3d6d7', evening: '#4b3e37', loft: '#8f9596' }

export function App() {
  const { light, ready, spin, dims, set } = useStore()
  useEffect(() => {
    document.documentElement.dataset.light = light
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', THEME[light])
  }, [light])

  return (
    <main className="app">
      <section className="stage" aria-label="Просмотр кресла">
        <Suspense fallback={null}>
          <Stage />
        </Suspense>
        <div className="veil" data-ready={ready} role="status">
          {ready ? '' : 'Собираем кресло'}
        </div>
        <div className="view-tools">
          <button type="button" aria-pressed={spin} onClick={() => set({ spin: !spin })}>
            <svg viewBox="0 0 20 20" aria-hidden>
              <path d="M16.5 10a6.5 6.5 0 1 1-2.2-4.9M16.6 2.6v3.6H13" />
            </svg>
            <span>Вращение</span>
          </button>
          <button type="button" aria-pressed={dims} onClick={() => set({ dims: !dims, sizedAt: -1e9 })}>
            <svg viewBox="0 0 20 20" aria-hidden>
              <path d="M2.5 10h15M2.5 6.5v7M17.5 6.5v7M6.3 8.6v2.8M10 8.6v2.8M13.7 8.6v2.8" />
            </svg>
            <span>Размеры</span>
          </button>
        </div>
      </section>
      <aside className="panel" aria-label="Настройка кресла">
        <header>
          <h1>Кресло «{PRODUCT.name}»</h1>
          <p>Открытый каркас и съёмные подушки с кантом. Делаем под заказ.</p>
        </header>
        <Panel />
      </aside>
      <Summary />
    </main>
  )
}
