import { Html } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { useStore } from '../store'
import { live } from './live'

/** Линии живут в отдельном слое, чтобы не попадать в контактную тень. */
export const DIM_LAYER = 1
const T = 0.0028
const TICK = 0.035

export function Dimensions() {
  const camera = useThree((s) => s.camera)
  const group = useRef<THREE.Group>(null!)
  const mat = useRef<THREE.MeshBasicMaterial>(null!)
  const labels = useRef<(HTMLSpanElement | null)[]>([])
  const anchors = useRef<(THREE.Group | null)[]>([])
  const alpha = useRef(0)

  useEffect(() => {
    camera.layers.enable(DIM_LAYER)
    group.current.traverse((o) => (o as THREE.Mesh).isMesh && o.layers.set(DIM_LAYER))
  }, [camera])

  useFrame((_, dt) => {
    const s = useStore.getState()
    const on = !s.exporting && (s.dims || performance.now() - s.sizedAt < 3200)
    alpha.current = THREE.MathUtils.damp(alpha.current, on ? 1 : 0, 8, dt)
    const a = alpha.current < 0.01 ? 0 : alpha.current
    group.current.visible = a > 0
    mat.current.opacity = a * 0.9
    mat.current.color.set(live.light.evening > 0.5 ? '#f3dcc0' : '#1b2022')

    const { w, d, h } = live.dims
    const front = d / 2 + 0.1
    const side = w / 2 + 0.1
    const y = 0.004
    const seg = group.current.children as THREE.Mesh[]
    const bar = (i: number, x: number, yy: number, z: number, sx: number, sy: number, sz: number) => {
      seg[i].position.set(x, yy, z)
      seg[i].scale.set(sx, sy, sz)
    }
    // ширина
    bar(0, 0, y, front, w, T, T)
    bar(1, -w / 2, y, front, T, T, TICK)
    bar(2, w / 2, y, front, T, T, TICK)
    // глубина
    bar(3, side, y, 0, T, T, d)
    bar(4, side, y, -d / 2, TICK, T, T)
    bar(5, side, y, d / 2, TICK, T, T)
    // высота
    bar(6, -side, h / 2, -d / 2, T, h, T)
    bar(7, -side, h, -d / 2, TICK, T, T)
    bar(8, -side, y, -d / 2, TICK, T, T)

    anchors.current[0]?.position.set(0, y, front + 0.075)
    anchors.current[1]?.position.set(side + 0.09, y, 0)
    anchors.current[2]?.position.set(-side - 0.06, h / 2, -d / 2)
    ;[w, d, h].forEach((v, i) => {
      const el = labels.current[i]
      if (!el) return
      el.textContent = `${Math.round(v * 100)} см`
      el.style.opacity = String(a)
    })
  })

  return (
    <>
      <group ref={group}>
        {Array.from({ length: 9 }, (_, i) => (
          <mesh key={i}>
            <boxGeometry />
            {i === 0 ? <meshBasicMaterial ref={mat} transparent /> : <SharedMaterial from={mat} />}
          </mesh>
        ))}
      </group>
      {['Ширина', 'Глубина', 'Высота'].map((name, i) => (
        <group key={name} ref={(g) => void (anchors.current[i] = g)}>
          <Html center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
            <span className="dim" aria-hidden ref={(e) => void (labels.current[i] = e)} />
          </Html>
        </group>
      ))}
    </>
  )
}

function SharedMaterial({ from }: { from: React.RefObject<THREE.MeshBasicMaterial> }) {
  const ref = useRef<THREE.Group>(null)
  useEffect(() => {
    const mesh = ref.current?.parent as THREE.Mesh | undefined
    if (mesh) mesh.material = from.current
  }, [from])
  return <group ref={ref} />
}
