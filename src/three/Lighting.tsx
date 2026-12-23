import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { LightId } from '../config'
import { lite, reducedMotion, useStore } from '../store'
import { footprint } from './geometry'
import { live } from './live'
import { useTextures } from './materials'
import { SHADOW_DEPTH, SHADOW_SPAN } from './softShadows'

/** Светящаяся панель виртуальной студии: где стоит, размер, цвет, яркость. */
type Panel = { at: [number, number, number]; size: [number, number]; color: string; power: number }
type Preset = {
  horizon: string
  zenith: string
  floor: string
  ambient: string
  /** soft: угловой размер источника, чем больше, тем мягче тени */
  key: { at: [number, number, number]; color: string; power: number; soft: number }
  rim: { at: [number, number, number]; color: string; power: number }
  panels: Panel[]
}

const PRESETS: Record<LightId, Preset> = {
  studio: {
    horizon: '#cdd1d2',
    zenith: '#eceeee',
    floor: '#c9cdce',
    ambient: '#6f7375',
    key: { at: [-2.6, 4.4, 2.9], color: '#fffaf3', power: 2.05, soft: 15 },
    rim: { at: [3, 2.6, -3], color: '#e6f0ff', power: 0.9 },
    panels: [
      { at: [0, 6, 0.5], size: [6, 5], color: '#ffffff', power: 2.6 },
      { at: [-6, 2.6, 2], size: [3.4, 4.4], color: '#fffaf2', power: 4 },
      { at: [6, 2.2, 0.5], size: [1, 5], color: '#eef5ff', power: 5 },
      { at: [1.5, 2.4, -6.5], size: [5, 1.4], color: '#ffffff', power: 3 },
    ],
  },
  evening: {
    horizon: '#4b3e37',
    zenith: '#241d1a',
    floor: '#ffffff',
    ambient: '#4a3d39',
    key: { at: [-3.9, 2.35, 2.5], color: '#ffe3c6', power: 4.2, soft: 7 },
    rim: { at: [3.2, 2.4, -2.8], color: '#ffc99c', power: 1.7 },
    panels: [
      { at: [-6.5, 1.8, 3], size: [3, 3.4], color: '#ffd7ae', power: 5 },
      { at: [4.2, 3.4, -4], size: [1.7, 1.7], color: '#ffdfbb', power: 12 },
      { at: [2, 6, 2], size: [4, 3], color: '#ffd9b8', power: 0.9 },
      { at: [7, 2, 4], size: [2, 4], color: '#8ea6dd', power: 2.6 },
    ],
  },
  loft: {
    horizon: '#858b8c',
    zenith: '#b3babc',
    floor: '#a3a6a4',
    ambient: '#4a5053',
    key: { at: [4.3, 4.6, 2.5], color: '#fff0d9', power: 5.2, soft: 2.2 },
    rim: { at: [-3.6, 2.4, -2], color: '#a9c7e6', power: 0.9 },
    panels: [
      ...[-1, 0, 1].flatMap((i) =>
        [0, 1].map((j): Panel => ({ at: [6.6, 1.6 + j * 2.4, 0.8 + i * 2.1], size: [1.8, 2.1], color: '#eaf3ff', power: 4.4 })),
      ),
      { at: [-6, 2, 1], size: [5, 4], color: '#b8c4cc', power: 0.6 },
      { at: [0, 6, 0], size: [7, 7], color: '#cfd9df', power: 0.55 },
    ],
  },
}
const IDS = Object.keys(PRESETS) as LightId[]

const tmp = new THREE.Color()
/** Смешивает значения пресетов по текущим весам. */
function blendColor(out: THREE.Color, pick: (p: Preset) => string) {
  out.setRGB(0, 0, 0)
  for (const id of IDS) out.add(tmp.set(pick(PRESETS[id])).multiplyScalar(live.light[id]))
  return out
}
const blend = (pick: (p: Preset) => number) => IDS.reduce((s, id) => s + pick(PRESETS[id]) * live.light[id], 0)

export const shared = { horizon: { value: new THREE.Color() }, zenith: { value: new THREE.Color() } }

/** Мини-сцена со светящимися панелями, из которой собирается карта отражений. */
function createEnvironmentScene() {
  const scene = new THREE.Scene()
  const room = new THREE.MeshBasicMaterial({ side: THREE.BackSide })
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), room))
  const floor = new THREE.MeshBasicMaterial()
  const ground = new THREE.Mesh(new THREE.CircleGeometry(12, 32).rotateX(-Math.PI / 2), floor)
  ground.position.y = -0.4
  scene.add(ground)
  const items = IDS.flatMap((id) =>
    PRESETS[id].panels.map((p) => {
      const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(...p.size), mat)
      mesh.position.set(...p.at)
      mesh.lookAt(0, 0.5, 0)
      scene.add(mesh)
      return { id, mesh, mat, color: new THREE.Color(p.color).multiplyScalar(p.power) }
    }),
  )
  const update = () => {
    blendColor(room.color, (p) => p.ambient)
    floor.color.copy(room.color).lerp(blendColor(new THREE.Color(), (p) => p.horizon), 0.55).multiplyScalar(0.8)
    for (const i of items) {
      i.mesh.visible = live.light[i.id] > 0.004
      i.mat.color.copy(i.color).multiplyScalar(live.light[i.id])
    }
  }
  return { scene, update }
}

/** Оконный переплёт: сам невидим, но отбрасывает тень лофтового окна на пол. */
function windowShape() {
  const s = new THREE.Shape([new THREE.Vector2(-5, -5), new THREE.Vector2(5, -5), new THREE.Vector2(5, 5), new THREE.Vector2(-5, 5)])
  const w = 0.8
  const h = 0.66
  const gap = 0.075
  for (let i = -2; i < 2; i++)
    for (let j = -2; j < 2; j++) {
      const x = i * (w + gap) + gap / 2
      const y = j * (h + gap) + gap / 2
      s.holes.push(new THREE.Path([new THREE.Vector2(x, y), new THREE.Vector2(x, y + h), new THREE.Vector2(x + w, y + h), new THREE.Vector2(x + w, y)]))
    }
  return new THREE.ShapeGeometry(s)
}

export function Lighting() {
  const { gl, scene } = useThree()
  const key = useRef<THREE.DirectionalLight>(null!)
  const rim = useRef<THREE.DirectionalLight>(null!)
  const gobo = useRef<THREE.Mesh>(null!)
  const env = useMemo(createEnvironmentScene, [])
  const pmrem = useMemo(() => new THREE.PMREMGenerator(gl), [gl])
  const goboGeometry = useMemo(windowShape, [])
  const target = useRef<THREE.WebGLRenderTarget | null>(null)
  const dirty = useRef(true)
  const tick = useRef(0)

  useEffect(
    () => () => {
      scene.environment = null
      target.current?.dispose()
      target.current = null
      dirty.current = true
    },
    [scene, pmrem],
  )

  useFrame((_, dt) => {
    const want = useStore.getState().light
    for (const id of IDS) {
      const to = id === want ? 1 : 0
      const now = live.light[id]
      if (now === to) continue
      live.light[id] = Math.abs(now - to) < 0.004 || reducedMotion ? to : THREE.MathUtils.damp(now, to, 4.2, Math.min(dt, 0.05))
      dirty.current = true
    }
    if (!dirty.current) return
    const settled = IDS.every((id) => live.light[id] === (id === want ? 1 : 0))

    const top = Math.max(...IDS.map((id) => live.light[id]))
    // пока источник переезжает, прямой свет приглушается: тени не «скачут»
    const dip = THREE.MathUtils.smoothstep(top, 0.52, 1)
    blendColor(shared.horizon.value, (p) => p.horizon)
    blendColor(shared.zenith.value, (p) => p.zenith)
    for (const [light, name] of [[key.current, 'key'], [rim.current, 'rim']] as const) {
      const p = [0, 1, 2].map((i) => blend((x) => x[name].at[i]))
      light.position.set(p[0], p[1], p[2])
      blendColor(light.color, (x) => x[name].color)
      light.intensity = blend((x) => x[name].power) * (name === 'key' ? dip : 1)
    }
    key.current.shadow.radius = blend((p) => p.key.soft)
    gobo.current.visible = live.light.loft > 0.5
    scene.environmentIntensity = blend((p) => (p === PRESETS.evening ? 0.85 : p === PRESETS.loft ? 0.8 : 0.92))

    // карту отражений обновляем через кадр, а в конце перехода - обязательно
    if (settled || tick.current++ % 2 === 0) {
      env.update()
      const next = pmrem.fromScene(env.scene, 0.015, 0.1, 60)
      scene.environment = next.texture
      target.current?.dispose()
      target.current = next
    }
    dirty.current = !settled
  }, -1)

  const [gx, gy, gz] = PRESETS.loft.key.at
  return (
    <>
      <directionalLight
        ref={key}
        castShadow
        shadow-mapSize={lite ? 1536 : 3072}
        shadow-bias={-0.0009}
        shadow-normalBias={0.02}
                shadow-camera-left={-SHADOW_SPAN / 2}
        shadow-camera-right={SHADOW_SPAN / 2}
        shadow-camera-top={SHADOW_SPAN / 2}
        shadow-camera-bottom={-SHADOW_SPAN / 2}
        shadow-camera-near={0.3}
        shadow-camera-far={0.3 + SHADOW_DEPTH}
      />
      <directionalLight ref={rim} />
      <mesh
        ref={gobo}
        geometry={goboGeometry}
        position={[gx * 0.62, gy * 0.62 + 0.1, gz * 0.62]}
        onUpdate={(m) => m.lookAt(0, 0.1, 0)}
        castShadow
      >
        <meshBasicMaterial colorWrite={false} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </>
  )
}

/** Фон: мягкий градиент от горизонта к зениту, одинаковый с любого ракурса. */
export function Backdrop() {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: { uH: shared.horizon, uZ: shared.zenith },
        vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform vec3 uH; uniform vec3 uZ; varying vec3 vP;
          void main(){
            float t = smoothstep(0.0, 0.62, normalize(vP).y);
            float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
            gl_FragColor = vec4(mix(uH, uZ, t) * (1.0 + n * 0.012), 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    [],
  )
  return (
    <mesh material={mat} renderOrder={-1} frustumCulled={false}>
      <sphereGeometry args={[30, 32, 24]} />
    </mesh>
  )
}

/** Пол плавно превращается из циклорамы в доски или бетон и растворяется в фоне. */
export function Floor() {
  const t = useTextures()
  const uniforms = useMemo(
    () => ({
      uW: { value: new THREE.Vector3(1, 0, 0) },
      uTint: { value: new THREE.Color() },
      uHorizon: shared.horizon,
      uPlanks: { value: t['planks-color'] },
      uPlanksR: { value: t['planks-rough'] },
      uConcrete: { value: t['concrete-color'] },
      uConcreteR: { value: t['concrete-rough'] },
      uLegs: { value: new THREE.Vector4() }, // x, z передних, z задних, полуширина ножки
      uSeat: { value: new THREE.Vector3() }, // полуширина, центр z, полудлина
      uContact: { value: 0.6 },
    }),
    [t],
  )
  const mat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ roughness: 1 })
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms)
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vXZ;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvXZ = (modelMatrix * vec4(position, 1.0)).xz;')
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec2 vXZ; uniform vec3 uW; uniform vec3 uTint; uniform vec3 uHorizon;
           uniform sampler2D uPlanks, uPlanksR, uConcrete, uConcreteR;
           uniform vec4 uLegs; uniform vec3 uSeat; uniform float uContact;
           float contactAO(vec2 p) {
             p.x = abs(p.x); // кресло симметрично, хватает двух ножек
             float a = 1.0;
             for (int i = 0; i < 2; i++) {
               vec2 q = abs(p - vec2(uLegs.x, i == 0 ? uLegs.y : uLegs.z));
               float d = length(max(q - uLegs.w * 0.8, 0.0));
               a *= 1.0 - uContact * (0.5 * exp(-d * d / 0.0002) + 0.42 * exp(-d / 0.035));
             }
             vec2 s = smoothstep(vec2(0.24), vec2(-0.24), vec2(p.x - uSeat.x, abs(p.y - uSeat.y) - uSeat.z));
             return a * (1.0 - uContact * 0.62 * s.x * s.y);
           }`,
        )
        .replace(
          '#include <map_fragment>',
          `vec2 pq = mat2(0.819, -0.574, 0.574, 0.819) * vXZ / 2.1;
           vec2 cq = vXZ / 2.6 + 0.31;
           vec3 plank = texture2D(uPlanks, pq).rgb;
           float conc = texture2D(uConcrete, cq).r;
           diffuseColor.rgb = uTint * (uW.x + uW.z * conc * conc * 1.25) + mix(vec3(dot(plank, vec3(0.33))), plank, 0.42) * uW.y;`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor = 0.78 * uW.x + (texture2D(uPlanksR, pq).r + 0.06) * uW.y + (texture2D(uConcreteR, cq).r * 0.8 + 0.16) * uW.z;',
        )
        .replace(
          '#include <opaque_fragment>',
          `#include <opaque_fragment>
           gl_FragColor.rgb *= contactAO(vXZ);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, uHorizon, smoothstep(mix(1.0, 1.5, uW.y + uW.z), mix(3.4, 4.6, uW.y + uW.z), length(vXZ)));`,
        )
    }
    return m
  }, [uniforms])
  const studio = useMemo(() => new THREE.Color(PRESETS.studio.floor), [])
  const loft = useMemo(() => new THREE.Color(PRESETS.loft.floor), [])
  useFrame(() => {
    const { studio: a, evening: b, loft: c } = live.light
    uniforms.uW.value.set(a, b, c)
    const f = footprint(live.dims)
    uniforms.uLegs.value.set(f.x, f.front, f.back, f.foot)
    uniforms.uSeat.value.set(f.x, f.z, f.half)
    uniforms.uContact.value = 0.72 * a + 0.9 * b + 0.8 * c
    uniforms.uTint.value.copy(studio).lerp(loft, c / Math.max(1e-3, a + c))
  })
  return (
    <mesh rotation-x={-Math.PI / 2} material={mat} receiveShadow>
      <circleGeometry args={[9, 64]} />
    </mesh>
  )
}
