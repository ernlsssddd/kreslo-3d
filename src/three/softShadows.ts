import * as THREE from 'three'
import { lite } from '../store'

/**
 * PCSS: полутень растёт с расстоянием от предмета до пола, как у настоящего софтбокса.
 * light.shadow.radius здесь означает тангенс углового размера источника, умноженный на 100.
 */
export const SHADOW_SPAN = 6.2 // ширина области тени, м
export const SHADOW_DEPTH = 10.7 // глубина камеры тени, м

const [BLOCKERS, TAPS] = lite ? [8, 14] : [20, 44]

const pcss = /* glsl */ `
  float tanA = shadowRadius * 0.01;
  float spin = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  float reach = tanA * 2.4 / ${SHADOW_SPAN.toFixed(2)};
  float sum = 0.0;
  float hits = 0.0;
  for (int i = 0; i < ${BLOCKERS}; i++) {
    float r = sqrt((float(i) + 0.5) / ${BLOCKERS}.0);
    float a = float(i) * 2.39996323 + spin;
    float z = textureLod(shadowMap, shadowCoord.xy + vec2(cos(a), sin(a)) * r * reach, 0.0).r;
    if (z < shadowCoord.z - r * reach * ${(1.7 * SHADOW_SPAN / SHADOW_DEPTH).toFixed(4)}) { sum += z; hits += 1.0; }
  }
  {
    // фильтр работает всегда, иначе на границе полутени появляется зерно
    float gap = (hits < 0.5 ? 0.0 : shadowCoord.z - sum / hits) * ${SHADOW_DEPTH.toFixed(1)};
    float pen = clamp(gap * tanA / ${SHADOW_SPAN.toFixed(2)}, min(reach, 0.013 / ${SHADOW_SPAN.toFixed(2)}), reach);
    shadow = 0.0;
    for (int i = 0; i < ${TAPS}; i++) {
      float r = sqrt((float(i) + 0.5) / ${TAPS}.0);
      float a = float(i) * 2.39996323 + spin;
      float z = textureLod(shadowMap, shadowCoord.xy + vec2(cos(a), sin(a)) * r * pen, 0.0).r;
      shadow += step(shadowCoord.z - r * pen * ${(1.7 * SHADOW_SPAN / SHADOW_DEPTH).toFixed(4)}, z);
    }
    shadow /= ${TAPS}.0;
  }
`

export function installSoftShadows() {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment
  if (chunk.includes('tanA')) return
  const from = chunk.indexOf('float depth = texture2D( shadowMap, shadowCoord.xy ).r;', chunk.indexOf('SHADOWMAP_TYPE_BASIC'))
  const to = chunk.indexOf('#endif', from)
  if (from < 0 || to < 0) {
    console.warn('Мягкие тени: шейдер Three.js изменился, остаются обычные')
    return
  }
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk.slice(0, from) + pcss + chunk.slice(to + '#endif'.length)
}
