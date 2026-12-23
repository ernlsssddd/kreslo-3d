import type { RootState } from '@react-three/fiber'
import { useStore } from '../store'

let get: (() => RootState) | null = null
export const bindCapture = (g: () => RootState) => {
  get = g
  return () => void (get = null)
}

const frames = (n: number) =>
  new Promise<void>((ok) => {
    const step = () => (n-- > 0 ? requestAnimationFrame(step) : ok())
    step()
  })

/** Снимок текущего ракурса в двойной плотности, без размерных линий. */
export async function captureView(): Promise<HTMLCanvasElement> {
  if (!get) throw new Error('3D-сцена ещё не готова')
  const { setDpr, viewport } = get()
  const before = viewport.dpr
  useStore.getState().set({ exporting: true })
  try {
    setDpr(Math.max(2, before))
    await frames(2)
    await new Promise((ok) => setTimeout(ok, 700)) // линии размеров успевают погаснуть
    const state = get()
    state.advance(performance.now()) // рендер и чтение в одном такте, иначе буфер уже очищен
    const src = state.gl.domElement
    const out = document.createElement('canvas')
    out.width = src.width
    out.height = src.height
    out.getContext('2d')!.drawImage(src, 0, 0)
    return out
  } finally {
    setDpr(before)
    useStore.getState().set({ exporting: false })
  }
}
