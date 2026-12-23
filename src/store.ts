import { create } from 'zustand'
import type { Config, LightId } from './config'

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
/** Телефоны и планшеты получают облегчённый рендер без постобработки. */
export const lite = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600

type State = Config & {
  light: LightId
  spin: boolean
  dims: boolean
  /** Время последней смены размера: по нему размерные линии ненадолго появляются сами. */
  sizedAt: number
  ready: boolean
  exporting: boolean
  set: (p: Partial<State>) => void
}

export const useStore = create<State>((set) => ({
  frame: 'walnut',
  fabric: 'boucle',
  color: 0,
  size: 'M',
  light: 'studio',
  spin: !reducedMotion,
  dims: false,
  sizedAt: -1e9,
  ready: false,
  exporting: false,
  set: (p) => set(p.size ? { ...p, sizedAt: performance.now() } : p),
}))
