import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { FABRICS } from '../config'
import { reducedMotion, useStore } from '../store'
import { createChair, type Dims } from './geometry'
import { live, targetDims } from './live'
import { SHELLS, tintFabric, useChairMaterials } from './materials'

const KEYS: (keyof Dims)[] = ['w', 'd', 'h', 'seat', 'metal']

export function Armchair() {
  const mats = useChairMaterials()
  const { frame, fabric, color } = useStore()
  const chair = useMemo(() => {
    const c = createChair()
    c.update(live.dims)
    for (const g of [c.seat, c.back]) {
      const shell = Float32Array.from({ length: SHELLS }, (_, i) => i / (SHELLS - 1))
      g.setAttribute('aShell', new THREE.InstancedBufferAttribute(shell, 1))
    }
    return c
  }, [])
  const seat = useRef<THREE.InstancedMesh>(null!)
  const back = useRef<THREE.InstancedMesh>(null!)
  const first = useRef(true)

  useEffect(() => {
    const m = new THREE.Matrix4()
    for (const mesh of [seat.current, back.current]) {
      for (let i = 0; i < SHELLS; i++) mesh.setMatrixAt(i, m)
      mesh.instanceMatrix.needsUpdate = true
      mesh.frustumCulled = false
    }
  }, [])

  useFrame((_, dt) => {
    const s = useStore.getState()
    const t = targetDims(s.size, s.frame)
    let moving = false
    for (const k of KEYS) {
      const diff = t[k] - live.dims[k]
      if (diff === 0) continue
      moving = true
      live.dims[k] = Math.abs(diff) < 2e-4 || reducedMotion ? t[k] : THREE.MathUtils.damp(live.dims[k], t[k], 5.5, Math.min(dt, 0.05))
    }
    if (moving) chair.update(live.dims)
    if (moving || first.current)
      for (const [mesh, p] of [[seat.current, chair.pose.seat], [back.current, chair.pose.back]] as const) {
        mesh.position.copy(p.position)
        mesh.rotation.copy(p.rotation)
      }
    const k = first.current ? 1 : 1 - Math.exp(-7 * dt)
    for (const id of ['boucle', 'velour'] as const)
      if (id === s.fabric) tintFabric(mats.fabric[id], id, FABRICS[id].colors[s.color].hex, k)
    first.current = false
  })

  // При смене ткани новый материал стартует с цвета старого и плавно перекрашивается.
  const prev = useRef(fabric)
  useEffect(() => {
    if (prev.current !== fabric) {
      mats.fabric[fabric].color.copy(mats.fabric[prev.current].color)
      mats.fabric[fabric].sheenColor.copy(mats.fabric[prev.current].sheenColor)
      prev.current = fabric
    }
  }, [fabric, color, mats])

  const count = fabric === 'boucle' ? SHELLS : 1
  return (
    <group>
      <mesh geometry={chair.frame} material={mats.frame[frame]} castShadow receiveShadow />
      <instancedMesh ref={seat} args={[chair.seat, undefined, SHELLS]} count={count} material={mats.fabric[fabric]} castShadow receiveShadow />
      <instancedMesh ref={back} args={[chair.back, undefined, SHELLS]} count={count} material={mats.fabric[fabric]} castShadow receiveShadow />
    </group>
  )
}
