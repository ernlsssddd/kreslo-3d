import { OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { Suspense, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import type { OrbitControls as Controls } from 'three-stdlib'
import { bindCapture } from '../export/capture'
import { lite, useStore } from '../store'
import { Armchair } from './Armchair'
import { Dimensions } from './Dimensions'
import { Backdrop, Floor, Lighting } from './Lighting'
import { live } from './live'
import { installSoftShadows } from './softShadows'

installSoftShadows()

const FOV = 27
const DIR = new THREE.Vector3(0.62, 0.34, 0.86).normalize()

/** Камера: авто-вращение замирает от касания и возвращается через 4 секунды покоя. */
function Rig() {
  const ref = useRef<Controls>(null!)
  const { camera, size } = useThree()
  const spin = useStore((s) => s.spin)
  const idleAt = useRef(0)
  const speed = useRef(0)

  // подбираем дистанцию так, чтобы кресло помещалось в экран любой формы
  const aspect = size.width / size.height
  useEffect(() => {
    const half = Math.tan(THREE.MathUtils.degToRad(FOV / 2))
    const dist = Math.max(0.7 / half, 0.74 / (half * aspect))
    camera.position.sub(ref.current.target).setLength(dist).add(ref.current.target)
    ref.current.maxDistance = dist * 1.35
    ref.current.minDistance = dist * 0.42
    ref.current.update()
  }, [aspect, camera])

  useFrame((_, dt) => {
    const c = ref.current
    const active = spin && !useStore.getState().exporting && performance.now() > idleAt.current
    speed.current = THREE.MathUtils.damp(speed.current, active ? 0.75 : 0, 3, dt)
    c.autoRotate = speed.current > 0.002
    c.autoRotateSpeed = speed.current
    c.target.y = THREE.MathUtils.damp(c.target.y, live.dims.h * 0.39, 5, dt)
  }, -2)

  return (
    <OrbitControls
      ref={ref}
      makeDefault
      target={[0, 0.37, 0]}
      enablePan={false}
      enableDamping
      dampingFactor={0.06}
      rotateSpeed={0.75}
      zoomSpeed={0.6}
      minPolarAngle={0.55}
      maxPolarAngle={Math.PI / 2 - 0.035}
      onStart={() => {
        idleAt.current = Infinity
        speed.current = 0
      }}
      onEnd={() => (idleAt.current = performance.now() + 4000)}
    />
  )
}

function Ready() {
  const get = useThree((s) => s.get)
  const n = useRef(0)
  useEffect(() => bindCapture(get), [get])
  useFrame(() => {
    if (++n.current === 4) useStore.getState().set({ ready: true })
  })
  return null
}

export function Stage() {
  const light = useStore((s) => s.light)
  const [dpr] = useState<[number, number]>(lite ? [1, 1.75] : [1, 2])
  return (
    <Canvas
      shadows={{ type: THREE.BasicShadowMap }}
      dpr={dpr}
      camera={{ fov: FOV, position: DIR.clone().multiplyScalar(2.6).add(new THREE.Vector3(0, 0.37, 0)).toArray(), near: 0.1, far: 60 }}
      gl={{ antialias: lite, powerPreference: 'high-performance', toneMapping: THREE.NeutralToneMapping }}
      fallback={<p className="nogl">Браузер не поддерживает WebGL, поэтому 3D-модель не показана. Цена и спецификация работают.</p>}
      aria-label="3D-модель кресла. Потяните, чтобы повернуть."
      role="img"
    >
      <Suspense fallback={null}>
        <Backdrop />
        <Lighting />
        <Floor />
        <Armchair />
        <Dimensions />
        <Ready />
      </Suspense>
      <Rig />
      {!lite && (
        <EffectComposer multisampling={4} enableNormalPass={false}>
          <N8AO aoRadius={0.16} distanceFalloff={0.7} intensity={2.4} quality="medium" color="#0b0705" />
          <Bloom mipmapBlur intensity={0.22} luminanceThreshold={0.95} luminanceSmoothing={0.3} />
          <Vignette offset={0.32} darkness={light === 'evening' ? 0.5 : 0.2} />
          <ToneMapping mode={ToneMappingMode.NEUTRAL} />
          <SMAA />
        </EffectComposer>
      )}
    </Canvas>
  )
}
