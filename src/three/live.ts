import type { Dims } from './geometry'
import { SIZES, type FrameId, type LightId, type SizeId } from '../config'

export const targetDims = (size: SizeId, frame: FrameId): Dims => {
  const s = SIZES[size]
  return { w: s.w / 100, d: s.d / 100, h: s.h / 100, seat: s.seat / 100, metal: frame === 'metal' ? 1 : 0 }
}

/** Значения, которые анимируются каждый кадр мимо React. */
export const live = {
  dims: targetDims('M', 'walnut'),
  light: { studio: 1, evening: 0, loft: 0 } as Record<LightId, number>,
}
