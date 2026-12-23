import * as THREE from 'three'

/**
 * Процедурная геометрия кресла. Топология постоянная, поэтому при смене размера
 * пересчитываются только координаты: фаски и радиусы остаются настоящими, а не растягиваются.
 * Единицы: метры. UV тоже в метрах, масштаб текстуры задаёт texture.repeat.
 */

export type Dims = {
  w: number
  d: number
  h: number
  seat: number
  /** 0 - деревянный каркас, 1 - тонкий стальной профиль */
  metal: number
}

const { clamp, lerp, smoothstep } = THREE.MathUtils
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)

/** Пишет вершины в заранее выделенные буферы. Индекс строится один раз. */
class Writer {
  readonly geometry = new THREE.BufferGeometry()
  private pos: Float32Array
  private nor: Float32Array
  private uv: Float32Array
  private col: Float32Array
  private index: number[] = []
  private built = false
  n = 0

  constructor(capacity: number) {
    this.pos = new Float32Array(capacity * 3)
    this.nor = new Float32Array(capacity * 3)
    this.uv = new Float32Array(capacity * 2)
    this.col = new Float32Array(capacity * 3).fill(1)
  }
  begin() {
    this.n = 0
  }
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, shade = 1) {
    const i = this.n++
    this.pos.set([x, y, z], i * 3)
    this.nor.set([nx, ny, nz], i * 3)
    this.uv.set([u, v], i * 2)
    this.col.fill(shade, i * 3, i * 3 + 3)
    return i
  }
  tri(a: number, b: number, c: number) {
    if (!this.built) this.index.push(a, b, c)
  }
  getPos(i: number, out: THREE.Vector3) {
    return out.fromArray(this.pos, i * 3)
  }
  setNormal(i: number, n: THREE.Vector3) {
    n.toArray(this.nor, i * 3)
  }
  end() {
    const g = this.geometry
    if (!this.built) {
      const cut = (a: Float32Array, k: number) => a.subarray(0, this.n * k)
      g.setAttribute('position', new THREE.BufferAttribute(cut(this.pos, 3), 3))
      g.setAttribute('normal', new THREE.BufferAttribute(cut(this.nor, 3), 3))
      g.setAttribute('uv', new THREE.BufferAttribute(cut(this.uv, 2), 2))
      g.setAttribute('color', new THREE.BufferAttribute(cut(this.col, 3), 3))
      g.setIndex(this.index)
      this.built = true
    }
    for (const a of Object.values(g.attributes)) (a as THREE.BufferAttribute).needsUpdate = true
    g.computeBoundingSphere()
  }
}

/* ------------------------------------------------------------------ */
/* Каркас: выдавливание скруглённого сечения вдоль кривой               */
/* ------------------------------------------------------------------ */

type Section = { p: THREE.Vector3; w: number; h: number; r: number }
type LoftOptions = {
  /** направление ширины сечения */
  side: THREE.Vector3
  steps?: number
  /** радиус скругления торцов */
  cap?: number
  seed?: number
}

const CORNER = 5
const RING = 4 * (CORNER + 1)
const CAP = 5

function loft(o: Writer, at: (t: number) => Section, { side, steps = 16, cap = 0.004, seed = 0 }: LoftOptions) {
  let len = 0
  let prev = at(0).p
  for (let i = 1; i <= 16; i++) {
    const q = at(i / 16).p
    len += q.distanceTo(prev)
    prev = q
  }

  const st: { t: number; inset: number; phi: number; dir: number }[] = []
  for (let i = 0; i < CAP; i++) {
    const phi = ((i / CAP) * Math.PI) / 2
    st.push({ t: (cap * (1 - Math.cos(phi))) / len, inset: cap * (1 - Math.sin(phi)), phi, dir: -1 })
  }
  for (let i = 0; i <= steps; i++) st.push({ t: cap / len + (1 - (2 * cap) / len) * (i / steps), inset: 0, phi: -1, dir: 0 })
  for (let i = CAP - 1; i >= 0; i--) {
    const phi = ((i / CAP) * Math.PI) / 2
    st.push({ t: 1 - (cap * (1 - Math.cos(phi))) / len, inset: cap * (1 - Math.sin(phi)), phi, dir: 1 })
  }

  // длина по периметру нужна для UV, берём её из среднего сечения
  const mid = at(0.5)
  const flatW = Math.max(0, mid.w - 2 * mid.r)
  const flatH = Math.max(0, mid.h - 2 * mid.r)
  const arc = (mid.r * Math.PI) / 2

  const T = V()
  const X = V()
  const Y = V()
  const P = V()
  const N = V()
  const rings: number[] = []
  const flat: THREE.Vector3[] = []
  const axis: THREE.Vector3[] = []
  const uOff = (seed * 0.377) % 1
  const vOff = (seed * 0.0831) % 1

  for (const s of st) {
    const c = at(s.t)
    T.subVectors(at(Math.min(1, s.t + 0.01)).p, at(Math.max(0, s.t - 0.01)).p).normalize()
    X.copy(side).addScaledVector(T, -side.dot(T)).normalize()
    Y.crossVectors(T, X)
    axis.push(T.clone())
    const hw = c.w / 2 - s.inset
    const hh = c.h / 2 - s.inset
    const r = Math.max(0.0004, Math.min(c.r - s.inset * 0.6, hw, hh))
    rings.push(o.n)
    let per = 0
    for (let j = 0; j <= RING; j++) {
      const jj = j % RING
      const k = Math.floor(jj / (CORNER + 1))
      const q = jj % (CORNER + 1)
      const a = ((k + q / CORNER) * Math.PI) / 2
      const cx = (k === 0 || k === 3 ? 1 : -1) * (hw - r)
      const cy = (k < 2 ? 1 : -1) * (hh - r)
      const ca = Math.cos(a)
      const sa = Math.sin(a)
      if (j > 0) per += q === 0 ? (k % 2 ? flatW : flatH) : arc / CORNER
      P.copy(c.p).addScaledVector(X, cx + ca * r).addScaledVector(Y, cy + sa * r)
      N.copy(X).multiplyScalar(ca).addScaledVector(Y, sa)
      flat.push(N.clone())
      if (s.phi >= 0) N.multiplyScalar(Math.sin(s.phi)).addScaledVector(T, s.dir * Math.cos(s.phi)).normalize()
      o.vert(P.x, P.y, P.z, N.x, N.y, N.z, s.t * len + uOff, per + vOff)
    }
  }

  // нормали с учётом сужения профиля
  const A = V()
  const B = V()
  for (let i = CAP; i <= CAP + steps; i++) {
    for (let j = 0; j <= RING; j++) {
      const i0 = Math.max(CAP, i - 1)
      const i1 = Math.min(CAP + steps, i + 1)
      o.getPos(rings[i0] + j, A)
      o.getPos(rings[i1] + j, B)
      B.sub(A).normalize()
      N.copy(flat[i * (RING + 1) + j])
      N.addScaledVector(B, -N.dot(B)).normalize()
      o.setNormal(rings[i] + j, N)
    }
  }

  for (let i = 0; i < st.length - 1; i++)
    for (let j = 0; j < RING; j++) {
      const a = rings[i] + j
      const b = rings[i + 1] + j
      o.tri(a, a + 1, b)
      o.tri(a + 1, b + 1, b)
    }
  for (const e of [0, st.length - 1]) {
    const p = at(e ? 1 : 0).p
    const t = axis[e]
    const s = e ? 1 : -1
    const c = o.vert(p.x, p.y, p.z, t.x * s, t.y * s, t.z * s, e ? len + uOff : uOff, vOff)
    const ring0 = o.n
    for (let j = 0; j < RING; j++) {
      o.getPos(rings[e] + j, P)
      o.vert(P.x, P.y, P.z, t.x * s, t.y * s, t.z * s, (e ? len : 0) + uOff + (P.x - p.x), vOff + (P.z - p.z))
    }
    for (let j = 0; j < RING; j++) {
      const a = ring0 + j
      const b = ring0 + ((j + 1) % RING)
      if (e) o.tri(c, a, b)
      else o.tri(c, b, a)
    }
  }
}

/** Опорные точки, общие для каркаса и подушек. */
function layout({ w, d, h, seat, metal: m }: Dims) {
  const armW = lerp(0.076, 0.046, m)
  const armH = lerp(0.027, 0.013, m)
  const leg = lerp(0.04, 0.022, m)
  const xs = w / 2 - armW / 2
  const zF = d / 2
  const zB = -d / 2
  const railY = seat - 0.137
  const up = lerp(0.03, 0.02, m)
  const armRear = lerp(0.046, 0.034, m)
  const xu = xs - armRear / 2 - up / 2 + 0.001
  const base = V(0, seat - 0.185, zB + 0.225)
  const top = V(0, h - 0.028, zB + 0.034)
  const armFront = seat + 0.172
  const armBack = seat + 0.142
  const frontFoot = V(0, 0, zF - 0.062)
  const frontTop = V(0, armFront - armH * 0.6, zF - 0.1)
  const backFoot = V(0, 0, zB + 0.045)
  const backTop = V(0, armBack - armH * 0.3, zB + 0.185)
  return { armW, armH, leg, xs, zF, zB, railY, up, armRear, xu, base, top, armFront, armBack, frontFoot, frontTop, backFoot, backTop }
}

/** Центры четырёх ножек и пятно сиденья на полу: по ним пол считает контактные тени. */
export function footprint(D: Dims) {
  const L = layout(D)
  const z0 = L.base.z
  return { x: L.xs, front: L.frontFoot.z, back: L.backFoot.z, foot: L.leg * lerp(0.36, 0.5, D.metal), z: (z0 + L.zF) / 2, half: (L.zF - z0) / 2 }
}

/** Точка на линии спинки: s = 0 у сиденья, 1 у верхней планки. Лёгкий выгиб назад. */
const backLine = (L: ReturnType<typeof layout>, s: number, x = 0) =>
  V(x, lerp(L.base.y, L.top.y, s), lerp(L.base.z, L.top.z, s) - Math.sin(s * Math.PI) * -0.012)

const RIGHT = V(1, 0, 0)

function buildFrame(o: Writer, D: Dims) {
  const L = layout(D)
  const m = D.metal
  const r = (wood: number) => lerp(wood, 0.0045, m)
  o.begin()
  let seed = 1

  for (const sx of [-1, 1]) {
    const x = sx * L.xs
    // передняя нога: сужается к полу
    loft(
      o,
      (t) => {
        const k = lerp(0.68, 1, smoothstep(t, 0, 0.75))
        const s = lerp(L.leg * k, L.leg, m)
        return { p: V(x, 0, 0).add(L.frontFoot.clone().lerp(L.frontTop, t)), w: s, h: s * 1.06, r: r(0.0125) }
      },
      { side: RIGHT, seed: seed++, cap: 0.003 },
    )
    // задняя нога с наклоном
    loft(
      o,
      (t) => {
        const k = lerp(0.68, 1, smoothstep(t, 0, 0.6)) * lerp(1, 0.86, smoothstep(t, 0.7, 1))
        const s = lerp(L.leg * k, L.leg, m)
        const p = L.backFoot.clone().lerp(L.backTop, t)
        p.z -= Math.sin(t * Math.PI) * -0.01
        return { p: p.setX(x), w: s, h: s * 1.06, r: r(0.0125) }
      },
      { side: RIGHT, seed: seed++, cap: 0.003, steps: 20 },
    )
    // подлокотник: широкий спереди, плавно сходится к спинке
    const armS = (L.armBack - L.base.y) / (L.top.y - L.base.y)
    const zEnd = backLine(L, armS).z - 0.022
    loft(
      o,
      (t) => {
        const front = smoothstep(t, 0.15, 0.95)
        const tip = Math.sqrt(Math.max(0, 1 - Math.pow(clamp((t - 0.93) / 0.075, 0, 1), 2)))
        const w = lerp(L.armRear, L.armW, front) * lerp(0.45, 1, tip)
        const y = lerp(L.armBack, L.armFront, smoothstep(t, 0, 1)) + Math.sin(t * Math.PI) * 0.004
        return { p: V(x, y, lerp(zEnd, L.zF - 0.012, t)), w, h: L.armH * lerp(0.92, 1, front), r: r(0.0115) }
      },
      { side: RIGHT, seed: seed++, cap: lerp(0.008, 0.004, m), steps: 44 },
    )
    // боковая царга
    const y0 = L.railY - 0.03
    const zAt = (y: number, a: THREE.Vector3, b: THREE.Vector3) => lerp(a.z, b.z, (y - a.y) / (b.y - a.y))
    loft(
      o,
      (t) => ({
        p: V(x, lerp(y0, L.railY, t), lerp(zAt(y0, L.backFoot, L.backTop) + 0.008, zAt(L.railY, L.frontFoot, L.frontTop), t)),
        w: lerp(0.024, 0.016, m),
        h: lerp(0.052, 0.026, m),
        r: r(0.007),
      }),
      { side: RIGHT, seed: seed++, steps: 4 },
    )
    // стойка спинки
    loft(
      o,
      (t) => ({ p: backLine(L, t * 0.985, sx * L.xu), w: L.up, h: lerp(0.032, 0.02, m) * lerp(1, 0.86, t), r: r(0.0095) }),
      { side: RIGHT, seed: seed++, cap: 0.003, steps: 18 },
    )
  }

  const across = (y: number, z: number, half: number, w: number, h: number, rad: number, dir: THREE.Vector3) =>
    loft(o, (t) => ({ p: V(lerp(-half, half, t), y, z), w, h, r: rad }), { side: dir, seed: seed++, steps: 4 })

  // передняя и задняя царги
  const zFront = lerp(L.frontFoot.z, L.frontTop.z, L.railY / L.frontTop.y)
  across(L.railY, zFront, L.xs, lerp(0.026, 0.018, m), lerp(0.052, 0.026, m), r(0.008), V(0, 0, 1))
  across(L.base.y + 0.014, L.base.z, L.xs, lerp(0.026, 0.018, m), lerp(0.046, 0.026, m), r(0.008), V(0, 0, 1))
  // ламели под сиденьем
  for (let i = 0; i < 5; i++) {
    const k = (i + 0.7) / 5.2
    across(lerp(L.railY - 0.018, L.railY + 0.004, k), lerp(L.base.z, zFront, k), L.xs - 0.004, lerp(0.05, 0.03, m), 0.011, 0.004, V(0, 0, 1))
  }

  // верхняя планка, выгнутая назад
  const lean = L.top.clone().sub(L.base).normalize()
  const bow = (x: number) => 0.024 * (1 - Math.pow(x / L.xu, 2))
  const half = L.xu + L.up / 2 + lerp(0.012, 0, m)
  loft(
    o,
    (t) => {
      const x = lerp(-half, half, t)
      const e = 1 - Math.pow(Math.abs(2 * t - 1), 5)
      return {
        p: V(x, L.top.y, L.top.z - bow(x)),
        w: lerp(lerp(0.04, 0.058, e), 0.024, m),
        h: lerp(0.024, 0.014, m),
        r: r(0.0105),
      }
    },
    { side: lean, seed: seed++, cap: lerp(0.01, 0.004, m), steps: 36 },
  )
  // веретёна
  const count = 7
  for (let i = 0; i < count; i++) {
    const x = (((i + 1) / (count + 1)) * 2 - 1) * (L.xu - 0.004)
    loft(
      o,
      (t) => {
        const p = backLine(L, lerp(0.02, 0.98, t), x)
        p.z -= bow(x) * t
        const s = lerp(0.0115 + 0.004 * Math.sin(t * Math.PI), 0.0085, m)
        return { p, w: s, h: s, r: s / 2 }
      },
      { side: RIGHT, seed: seed++, cap: 0.002, steps: 12 },
    )
  }
  o.end()
}

/* ------------------------------------------------------------------ */
/* Подушки: верх, низ, боковая лента и два канта                        */
/* ------------------------------------------------------------------ */

type Cushion = {
  /** половины ширины и длины */
  a: number
  b: number
  thick: number
  corner: number
  crown: number
  /** прогиб в форму спинки */
  bend: number
  /** насколько толще ближний край */
  taper: number
  seed: number
}

const SIDE_N = 26
const CORNER_N = 9
const LOOP = 4 * (SIDE_N + CORNER_N)
const TOP_RINGS = 40
const BOTTOM_RINGS = 12
const BAND = 14
const PIPE = 8

function buildCushion(o: Writer, c: Cushion) {
  o.begin()
  // контур: точка, нормаль, длина дуги
  const pts: { x: number; z: number; nx: number; nz: number; s: number }[] = []
  let s = 0
  const quad = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ]
  for (let k = 0; k < 4; k++) {
    const [sx, sz] = quad[k]
    const cx = sx * (c.a - c.corner)
    const cz = sz * (c.b - c.corner)
    for (let i = 0; i < CORNER_N; i++) {
      const q = ((k + i / CORNER_N) * Math.PI) / 2
      pts.push({ x: cx + Math.cos(q) * c.corner, z: cz + Math.sin(q) * c.corner, nx: Math.cos(q), nz: Math.sin(q), s: 0 })
    }
    const [tx, tz] = quad[(k + 1) % 4]
    const q = ((k + 1) * Math.PI) / 2
    const ax = cx + Math.cos(q) * c.corner
    const az = cz + Math.sin(q) * c.corner
    const bx = tx * (c.a - c.corner) + Math.cos(q) * c.corner
    const bz = tz * (c.b - c.corner) + Math.sin(q) * c.corner
    for (let i = 0; i < SIDE_N; i++) {
      const t = i / SIDE_N
      const belly = 0.007 * Math.sin(t * Math.PI) // стороны чуть выгнуты наружу
      pts.push({
        x: lerp(ax, bx, t) + Math.cos(q) * belly,
        z: lerp(az, bz, t) + Math.sin(q) * belly,
        nx: Math.cos(q),
        nz: Math.sin(q),
        s: 0,
      })
    }
  }
  pts.forEach((p, i) => {
    if (i) s += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z)
    p.s = s
  })
  const total = s + Math.hypot(pts[0].x - pts[LOOP - 1].x, pts[0].z - pts[LOOP - 1].z)

  const soft = (x: number, z: number) =>
    0.0022 * (Math.sin(x * 13 + z * 5 + c.seed) + Math.sin(z * 15 - x * 7 + c.seed * 2.1)) + 0.001 * Math.sin(x * 31 + z * 23 + c.seed)
  const tone = (x: number, z: number) => 0.035 * Math.sin(x * 9 + z * 6 + c.seed * 3) + 0.025 * Math.sin(z * 17 - x * 11 + c.seed)
  const put = (x: number, y: number, z: number, u: number, v: number, shade: number) => {
    const k = 1 + (c.taper * z) / c.b
    const yy = y * k + c.bend * Math.pow(x / c.a, 2)
    return o.vert(x, yy, z, 0, 1, 0, u, v, shade)
  }

  const panel = (sign: 1 | -1, rings: number) => {
    const crown = sign > 0 ? c.crown : c.crown * 0.35
    const mid = put(0, sign * (c.thick / 2 + crown) + soft(0, 0), 0, 0, 0, 1 + tone(0, 0))
    let last = -1
    for (let j = 1; j <= rings; j++) {
      const r = Math.sin(((j / rings) * Math.PI) / 2)
      const start = o.n
      for (let i = 0; i < LOOP; i++) {
        const p = pts[i]
        const x = p.x * r
        const z = p.z * r
        const puff = Math.pow(1 - Math.pow(r, 3), 0.62)
        // мелкие складки, которые шов собирает у канта
        const pucker = 0.0011 * Math.sin(p.s * 118 + c.seed) * Math.sin(p.s * 47) * smoothstep(r, 0.8, 0.97) * (1 - smoothstep(r, 0.985, 1))
        const y = sign * (c.thick / 2 + crown * puff + pucker) + soft(x, z) * (1 - Math.pow(r, 6))
        const shade = lerp(0.62, 1, smoothstep(1 - r, 0, 0.05)) + tone(x, z)
        put(x, y, z, x, z * sign, shade)
      }
      for (let i = 0; i < LOOP; i++) {
        const a = start + i
        const b = start + ((i + 1) % LOOP)
        const tri = (p: number, q: number, t: number) => (sign > 0 ? o.tri(p, t, q) : o.tri(p, q, t))
        if (last < 0) tri(mid, a, b)
        else {
          tri(last + i, a, b)
          tri(last + i, b, last + ((i + 1) % LOOP))
        }
      }
      last = start
    }
  }
  panel(1, TOP_RINGS)
  panel(-1, BOTTOM_RINGS)

  const seams: [number, number][] = []
  // боковая лента
  const band0 = o.n
  for (let j = 0; j <= BAND; j++) {
    const t = j / BAND
    const v = lerp(-1, 1, t)
    const out = 0.013 * Math.pow(1 - v * v, 0.7)
    for (let i = 0; i <= LOOP; i++) {
      const p = pts[i % LOOP]
      const wave = 0.0012 * Math.sin(p.s * 21 + c.seed) * (1 - v * v)
      const shade = lerp(0.62, 1, smoothstep(1 - Math.abs(v), 0, 0.22)) + tone(p.x + v * 0.05, p.z)
      put(p.x + p.nx * (out + wave), (v * c.thick) / 2, p.z + p.nz * (out + wave), i === LOOP ? total : p.s, (v * c.thick) / 2, shade)
    }
    seams.push([band0 + j * (LOOP + 1), band0 + j * (LOOP + 1) + LOOP])
  }
  for (let j = 0; j < BAND; j++)
    for (let i = 0; i < LOOP; i++) {
      const a = band0 + j * (LOOP + 1) + i
      const b = a + LOOP + 1
      o.tri(a, b, a + 1)
      o.tri(a + 1, b, b + 1)
    }

  // канты закрывают стыки полотен
  const R = 0.0052
  for (const sign of [-1, 1]) {
    const p0 = o.n
    for (let i = 0; i <= LOOP; i++) {
      const p = pts[i % LOOP]
      for (let j = 0; j <= PIPE; j++) {
        const q = (j / PIPE) * Math.PI * 2
        const k = 0.0015 + Math.cos(q) * R
        put(p.x + p.nx * k, (sign * c.thick) / 2 + Math.sin(q) * R, p.z + p.nz * k, i === LOOP ? total : p.s, (q * R) / 1 + 0.03, 0.96)
      }
      seams.push([p0 + i * (PIPE + 1), p0 + i * (PIPE + 1) + PIPE])
    }
    for (let j = 0; j <= PIPE; j++) seams.push([p0 + j, p0 + LOOP * (PIPE + 1) + j])
    for (let i = 0; i < LOOP; i++)
      for (let j = 0; j < PIPE; j++) {
        const a = p0 + i * (PIPE + 1) + j
        const b = a + PIPE + 1
        o.tri(a, a + 1, b)
        o.tri(a + 1, b + 1, b)
      }
  }
  o.end()
  const g = o.geometry
  g.computeVertexNormals()
  const n = g.attributes.normal as THREE.BufferAttribute
  const A = V()
  const B = V()
  for (const [i, j] of seams) {
    A.fromBufferAttribute(n, i).add(B.fromBufferAttribute(n, j)).normalize()
    n.setXYZ(i, A.x, A.y, A.z)
    n.setXYZ(j, A.x, A.y, A.z)
  }
}

/* ------------------------------------------------------------------ */

export type Pose = { position: THREE.Vector3; rotation: THREE.Euler }

export function createChair() {
  const frame = new Writer(40_000)
  const seat = new Writer(16_000)
  const back = new Writer(16_000)
  const pose = {
    seat: { position: V(), rotation: new THREE.Euler() } as Pose,
    back: { position: V(), rotation: new THREE.Euler() } as Pose,
  }

  const update = (D: Dims) => {
    buildFrame(frame, D)
    const L = layout(D)
    const inner = L.xs - L.leg / 2 - 0.016

    const T = 0.125
    const tilt = 0.06
    const z0 = L.base.z + 0.022
    const z1 = L.zF - 0.022
    const b = (z1 - z0) / 2
    buildCushion(seat, { a: inner, b, thick: T, corner: 0.05, crown: 0.03, bend: 0, taper: 0.04, seed: 1.3 })
    pose.seat.position.set(0, L.railY + 0.026 + T / 2 - 0.004, (z0 + z1) / 2)
    pose.seat.rotation.set(-tilt, 0, 0)

    // спинка лежит на веретёнах, низ опирается на сиденье
    const Tb = 0.105
    const along = L.top.clone().sub(L.base)
    const lean = Math.atan2(-along.z, along.y)
    const dir = along.clone().normalize()
    const front = V(0, Math.sin(lean), Math.cos(lean))
    const seatTop = D.seat - 0.022
    const s0 = (seatTop - L.base.y) / dir.y
    const s1 = along.length() - 0.012
    const bb = (s1 - s0) / 2
    buildCushion(back, {
      a: Math.min(inner, L.xs - L.armRear / 2 - 0.03),
      b: bb, thick: Tb, corner: 0.055, crown: 0.034, bend: 0.018, taper: 0.1, seed: 4.2,
    })
    pose.back.position
      .copy(L.base)
      .addScaledVector(dir, (s0 + s1) / 2)
      .addScaledVector(front, Tb / 2 + 0.024)
    // локальная ось z смотрит вниз вдоль спинки, y - на сидящего
    pose.back.rotation.set(Math.PI / 2 - lean, 0, 0)
  }
  return { frame: frame.geometry, seat: seat.geometry, back: back.geometry, pose, update }
}
