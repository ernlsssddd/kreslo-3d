import * as THREE from 'three'
import { useTexture } from '@react-three/drei'
import { useMemo } from 'react'
import { lite } from '../store'
import type { FabricId, FrameId } from '../config'

const url = (n: string) => `${import.meta.env.BASE_URL}textures/${n}.webp`
const NAMES = [
  'oak-color', 'oak-normal', 'oak-rough', 'walnut-color', 'walnut-normal', 'walnut-rough',
  'metal-normal', 'metal-rough', 'boucle-color', 'boucle-normal', 'boucle-height',
  'velour-color', 'velour-normal', 'concrete-color', 'concrete-rough', 'planks-color', 'planks-rough',
] as const
type Name = (typeof NAMES)[number]
const FILES = Object.fromEntries(NAMES.map((n) => [n, url(n)])) as Record<Name, string>
useTexture.preload(Object.values(FILES))

/** Размер одного повтора текстуры в метрах. */
const TILE: Record<string, [number, number]> = {
  oak: [0.9, 0.22], walnut: [0.9, 0.22], metal: [0.12, 0.12], boucle: [0.15, 0.15],
  velour: [0.34, 0.34], concrete: [2.6, 2.6], planks: [2.1, 2.1],
}

/** Сколько слоёв ворса рисуем для букле. */
export const SHELLS = lite ? 5 : 12

export function useTextures() {
  const t = useTexture(FILES)
  return useMemo(() => {
    for (const n of NAMES) {
      const x = t[n]
      const [u, v] = TILE[n.split('-')[0]]
      x.wrapS = x.wrapT = THREE.RepeatWrapping
      x.repeat.set(1 / u, 1 / v)
      x.anisotropy = 8
      x.colorSpace = /oak-color|walnut-color|planks-color/.test(n) ? THREE.SRGBColorSpace : THREE.NoColorSpace
      x.needsUpdate = true
    }
    return t
  }, [t])
}

export function useChairMaterials() {
  const t = useTextures()
  return useMemo(() => {
    const wood = (n: 'oak' | 'walnut') =>
      new THREE.MeshPhysicalMaterial({
        map: t[`${n}-color`],
        normalMap: t[`${n}-normal`],
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: t[`${n}-rough`],
        roughness: 1,
        clearcoat: 0.18, // тонкая масляная плёнка
        clearcoatRoughness: 0.42,
        envMapIntensity: 1,
      })
    const frame: Record<FrameId, THREE.MeshPhysicalMaterial> = {
      oak: wood('oak'),
      walnut: wood('walnut'),
      metal: new THREE.MeshPhysicalMaterial({
        color: '#3b3d41',
        metalness: 0.72,
        roughness: 0.86,
        clearcoat: 0.35,
        clearcoatRoughness: 0.38,
        roughnessMap: t['metal-rough'],
        normalMap: t['metal-normal'],
        normalScale: new THREE.Vector2(0.35, 0.35),
        envMapIntensity: 1.5,
      }),
    }

    const boucle = new THREE.MeshPhysicalMaterial({
      map: t['boucle-color'],
      normalMap: t['boucle-normal'],
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughness: 0.96,
      sheen: 0.2,
      sheenRoughness: 0.7,
      vertexColors: true,
    })
    // Ворс: копии поверхности приподняты вдоль нормали, лишнее вырезается по карте высот.
    boucle.onBeforeCompile = (s) => {
      s.uniforms.uHeight = { value: t['boucle-height'] }
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aShell;\nvarying float vShell;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShell = aShell;\ntransformed += objectNormal * aShell * 0.0056;')
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uHeight;\nvarying float vShell;')
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           float loopH = texture2D(uHeight, vMapUv).r;
           if (vShell > 0.001 && loopH < 0.24 + vShell * 0.7) discard;
           diffuseColor.rgb *= mix(0.8, 1.04, smoothstep(0.0, 0.7, max(vShell, loopH * 0.6)));`,
        )
    }

    const velour = new THREE.MeshPhysicalMaterial({
      map: t['velour-color'],
      normalMap: t['velour-normal'],
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.82,
      sheen: 1,
      sheenRoughness: 0.32,
      vertexColors: true,
    })
    const fabric: Record<FabricId, THREE.MeshPhysicalMaterial> = { boucle, velour }
    return { frame, fabric }
  }, [t])
}

const C = new THREE.Color()
/** Плавно подводит цвет ткани и её ворсового блика к выбранному. */
export function tintFabric(m: THREE.MeshPhysicalMaterial, id: FabricId, hex: string, k: number) {
  C.set(hex)
  m.color.lerp(C, k)
  if (id === 'velour') {
    const hsl = { h: 0, s: 0, l: 0 }
    C.getHSL(hsl)
    C.setHSL(hsl.h, Math.min(1, hsl.s * 0.9), Math.min(0.62, hsl.l * 1.9 + 0.12))
  } else C.lerp(new THREE.Color('#ffffff'), 0.25)
  m.sheenColor.lerp(C, k)
}
