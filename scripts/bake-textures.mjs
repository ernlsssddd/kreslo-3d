// Генерирует бесшовные PBR-текстуры (дерево, букле, велюр, металл, бетон) без внешних картинок.
// Запуск: npm run textures. Результат лежит в public/textures.
// Каждая текстура считается в своём потоке, поэтому полный прогон занимает несколько секунд.
import { Worker, isMainThread, workerData } from 'node:worker_threads'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import sharp from 'sharp'

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'textures')

/* ---------- математика ---------- */

const mulberry = (a) => () => {
  a |= 0
  a = (a + 0x6d2b79f5) | 0
  let t = Math.imul(a ^ (a >>> 15), 1 | a)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const lerp = (a, b, t) => a + (b - a) * t
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const mod = (a, n) => ((a % n) + n) % n

/** Периодический градиентный шум: повторяется каждые px по x и py по y. */
function makeNoise(seed) {
  const rnd = mulberry(seed)
  const perm = Array.from({ length: 512 }, (_, i) => i)
  for (let i = 511; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[perm[i], perm[j]] = [perm[j], perm[i]]
  }
  const gx = new Float32Array(512)
  const gy = new Float32Array(512)
  for (let i = 0; i < 512; i++) {
    const a = rnd() * Math.PI * 2
    gx[i] = Math.cos(a)
    gy[i] = Math.sin(a)
  }
  const h = (x, y) => perm[(perm[x & 511] + y) & 511]
  return (x, y, px, py) => {
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const fx = x - x0
    const fy = y - y0
    const X0 = mod(x0, px)
    const X1 = mod(x0 + 1, px)
    const Y0 = mod(y0, py)
    const Y1 = mod(y0 + 1, py)
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    const d = (ix, iy, dx, dy) => {
      const k = h(ix, iy)
      return gx[k] * dx + gy[k] * dy
    }
    return (
      1.5 *
      lerp(
        lerp(d(X0, Y0, fx, fy), d(X1, Y0, fx - 1, fy), u),
        lerp(d(X0, Y1, fx, fy - 1), d(X1, Y1, fx - 1, fy - 1), u),
        v,
      )
    )
  }
}

/** Фрактальный шум, u и v в диапазоне 0..1. */
const fbm = (n, u, v, fx, fy, oct = 4, gain = 0.5) => {
  let s = 0
  let a = 1
  let t = 0
  for (let i = 0; i < oct; i++) {
    const k = 1 << i
    s += a * n(u * fx * k, v * fy * k, fx * k, fy * k)
    t += a
    a *= gain
  }
  return s / t
}

/* ---------- вывод ---------- */

const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]

function normalFromHeight(H, w, h, strength) {
  const out = Buffer.alloc(w * h * 3)
  for (let y = 0; y < h; y++) {
    const yu = mod(y - 1, h) * w
    const yd = mod(y + 1, h) * w
    for (let x = 0; x < w; x++) {
      const dx = (H[y * w + mod(x + 1, w)] - H[y * w + mod(x - 1, w)]) * strength
      const dy = (H[yd + x] - H[yu + x]) * strength
      const l = 1 / Math.hypot(dx, dy, 1)
      const i = (y * w + x) * 3
      out[i] = (-dx * l * 0.5 + 0.5) * 255
      out[i + 1] = (dy * l * 0.5 + 0.5) * 255 // ось V у three.js направлена вверх
      out[i + 2] = (l * 0.5 + 0.5) * 255
    }
  }
  return out
}

const save = (buf, w, h, channels, name, quality = 88) =>
  sharp(buf, { raw: { width: w, height: h, channels } })
    .webp({ quality, smartSubsample: true, effort: 4 })
    .toFile(path.join(OUT, name + '.webp'))

const gray = (F, f = (x) => x) => {
  const b = Buffer.alloc(F.length * 3)
  for (let i = 0; i < F.length; i++) b[i * 3] = b[i * 3 + 1] = b[i * 3 + 2] = clamp(f(F[i])) * 255
  return b
}

/* ---------- материалы ---------- */

/** Волокно идёт вдоль U. Тайл примерно 90 x 22 см. */
async function wood(name, o) {
  const w = 2048
  const h = 512
  const n = makeNoise(o.seed)
  const n2 = makeNoise(o.seed + 91)
  const C = Buffer.alloc(w * h * 3)
  const H = new Float32Array(w * h)
  const R = new Float32Array(w * h)
  const [cl, cm, cd, cp] = [o.light, o.mid, o.dark, o.pore].map(hex)
  for (let y = 0; y < h; y++) {
    const v = y / h
    for (let x = 0; x < w; x++) {
      const u = x / w
      const warp = fbm(n, u, v, 2, 2, 3) * o.warp + fbm(n2, u, v, 5, 7, 2) * 0.1
      const ring = v * o.rings + warp * o.rings
      const saw = ring - Math.floor(ring)
      // годовое кольцо: медленно темнеет к поздней древесине, затем резкий переход
      const late = smooth(0.25, 0.86, saw) * (1 - smooth(0.9, 1.0, saw))
      const ringTone = 0.5 + 0.5 * n(Math.floor(ring) * 7.31 + 0.37, 0.5, 512, 512)
      const fibre = fbm(n2, u, v, 10, 190, 3, 0.6)
      const streak = fbm(n, u, v, 3, 26, 3)
      const tone = clamp(0.36 + late * o.contrast * (0.6 + 0.6 * ringTone) + fibre * 0.2 + streak * o.streak)
      let c = tone < 0.5 ? mix3(cl, cm, tone * 2) : mix3(cm, cd, (tone - 0.5) * 2)
      // поры: короткие тёмные штрихи вдоль волокна, гуще в ранней древесине
      const p = n(u * 64, v * 230, 64, 230) * 0.75 + n2(u * 128, v * 256, 128, 256) * 0.45
      const pore = smooth(0.36, 0.7, p + (1 - late) * o.poreBias) * o.pores
      c = mix3(c, cp, pore * 0.6)
      // сердцевинные лучи (заметны у дуба)
      const ray = smooth(0.5, 0.78, n(u * 26 + v * 3, v * 70, 26, 70)) * o.rays
      c = mix3(c, cl, ray * 0.4)
      const i = y * w + x
      C[i * 3] = clamp(c[0], 0, 255)
      C[i * 3 + 1] = clamp(c[1], 0, 255)
      C[i * 3 + 2] = clamp(c[2], 0, 255)
      H[i] = fibre * 0.18 - pore * 0.8 - late * 0.08
      R[i] = o.rough + pore * 0.22 - ray * 0.08 + fibre * 0.07 - late * 0.05
    }
  }
  await Promise.all([
    save(C, w, h, 3, name + '-color', 90),
    save(normalFromHeight(H, w, h, 0.75), w, h, 3, name + '-normal', 86),
    save(gray(R), w, h, 3, name + '-rough', 80),
  ])
}

/** Букле: тысячи петель пряжи, уложенных друг на друга. Тайл 14 x 14 см. */
async function boucle() {
  const S = 1024
  const rnd = mulberry(77)
  const n = makeNoise(5)
  const H = new Float32Array(S * S)
  const T = new Float32Array(S * S).fill(0.5)
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) H[y * S + x] = 0.1 + 0.1 * fbm(n, x / S, y / S, 40, 40, 2)

  const stamp = (cx, cy, r, z, tone) => {
    const R = Math.ceil(r)
    const ix = Math.round(cx)
    const iy = Math.round(cy)
    for (let dy = -R; dy <= R; dy++)
      for (let dx = -R; dx <= R; dx++) {
        const d2 = (dx * dx + dy * dy) / (r * r)
        if (d2 >= 1) continue
        const k = mod(iy + dy, S) * S + mod(ix + dx, S)
        const hh = z + Math.sqrt(1 - d2) * r * 0.017
        if (hh > H[k]) {
          H[k] = hh
          T[k] = tone
        }
      }
  }
  const loops = 3300
  for (let i = 0; i < loops; i++) {
    const layer = i / loops
    const cx = rnd() * S
    const cy = rnd() * S
    const R = 11 + rnd() * 17
    const yarn = 5.2 + rnd() * 3.4
    const a0 = rnd() * 6.283
    const sweep = 3.4 + rnd() * 3.6
    const ecc = 0.62 + rnd() * 0.38
    const rot = rnd() * 3.1416
    const tone = 0.32 + rnd() * 0.5
    const steps = Math.ceil((sweep * R) / 2)
    for (let s = 0; s <= steps; s++) {
      const t = s / steps
      const a = a0 + sweep * t
      const rr = R * (1 - 0.3 * t)
      const lx = Math.cos(a) * rr
      const ly = Math.sin(a) * rr * ecc
      const x = cx + lx * Math.cos(rot) - ly * Math.sin(rot)
      const y = cy + lx * Math.sin(rot) + ly * Math.cos(rot)
      const twist = 1 + 0.13 * Math.sin(s * 1.15) // скрутка нити
      stamp(x, y, yarn * twist, 0.12 + layer * 0.42 + Math.sin(t * Math.PI) * 0.24, tone)
    }
  }
  let max = 0
  for (const x of H) max = Math.max(max, x)
  const C = new Float32Array(S * S)
  for (let i = 0; i < H.length; i++) {
    H[i] /= max
    C[i] = lerp(0.76, 1.0, smooth(0.25, 0.9, H[i])) * (0.94 + 0.1 * T[i])
  }
  await Promise.all([
    save(gray(C), S, S, 3, 'boucle-color', 86),
    save(normalFromHeight(H, S, S, 7.5), S, S, 3, 'boucle-normal', 88),
    save(gray(H), S, S, 3, 'boucle-height', 90),
  ])
}

/** Велюр: короткий ворс с мягкими заломами. Тайл 32 x 32 см. */
async function velour() {
  const S = 1024
  const n = makeNoise(12)
  const n2 = makeNoise(44)
  const rnd = mulberry(9)
  const C = new Float32Array(S * S)
  const H = new Float32Array(S * S)
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = x / S
      const v = y / S
      const wx = fbm(n2, u, v, 3, 3, 3)
      const nap = fbm(n, u, v, 4, 5, 4, 0.55) + wx * 0.35
      const pile = fbm(n2, u, v, 230, 120, 2) * 0.6 + (rnd() - 0.5) * 0.5
      const i = y * S + x
      C[i] = 0.86 + nap * 0.2 + pile * 0.1
      H[i] = nap * 1.4 + pile * 0.16
    }
  await Promise.all([
    save(gray(C), S, S, 3, 'velour-color', 84),
    save(normalFromHeight(H, S, S, 1.7), S, S, 3, 'velour-normal', 84),
  ])
}

/** Порошковая окраска по стали: мелкая шагрень. Тайл 12 x 12 см. */
async function metal() {
  const S = 512
  const n = makeNoise(31)
  const n2 = makeNoise(32)
  const H = new Float32Array(S * S)
  const R = new Float32Array(S * S)
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = x / S
      const v = y / S
      const peel = fbm(n, u, v, 70, 70, 2)
      const i = y * S + x
      H[i] = peel
      R[i] = 0.44 + peel * 0.06 + fbm(n2, u, v, 4, 4, 4) * 0.12
    }
  await Promise.all([
    save(normalFromHeight(H, S, S, 0.5), S, S, 3, 'metal-normal', 86),
    save(gray(R), S, S, 3, 'metal-rough', 82),
  ])
}

/** Шлифованный бетон для пола. Тайл 2.4 x 2.4 м. */
async function concrete() {
  const S = 1024
  const n = makeNoise(61)
  const n2 = makeNoise(62)
  const C = new Float32Array(S * S)
  const R = new Float32Array(S * S)
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = x / S
      const v = y / S
      const cloud = fbm(n, u, v, 3, 3, 6, 0.58)
      const fine = fbm(n2, u, v, 60, 60, 3, 0.6)
      const vein = Math.abs(fbm(n2, u, v, 3, 3, 5, 0.55))
      const pit = smooth(0.52, 0.72, n(u * 120, v * 120, 120, 120))
      const i = y * S + x
      C[i] = 0.78 + cloud * 0.3 + fine * 0.1 - smooth(0.035, 0, vein) * 0.04 - pit * 0.025
      R[i] = 0.5 - cloud * 0.35 + fine * 0.1 + pit * 0.2
    }
  await Promise.all([
    save(gray(C), S, S, 3, 'concrete-color', 84),
    save(gray(R), S, S, 3, 'concrete-rough', 80),
  ])
}

/** Дощатый пол для вечернего света. Тайл 2.4 x 2.4 м, доски вдоль U. */
async function planks() {
  const S = 2048
  const rows = 14
  const n = makeNoise(71)
  const n2 = makeNoise(72)
  const rnd = mulberry(3)
  const board = Array.from({ length: rows }, () => ({ cut: rnd(), tones: [rnd(), rnd()], off: Math.floor(rnd() * 97) }))
  const C = Buffer.alloc(S * S * 3)
  const R = new Float32Array(S * S)
  const [cl, cd, gap] = ['#8d6a4b', '#4e3625', '#140d08'].map(hex)
  for (let y = 0; y < S; y++) {
    const row = Math.floor((y / S) * rows)
    const fy = (y / S) * rows - row
    const b = board[row]
    for (let x = 0; x < S; x++) {
      const u = x / S
      const v = y / S
      const du = mod(u - b.cut, 1)
      const half = du < 0.5 ? 0 : 1
      const dEnd = Math.min(du, Math.abs(du - 0.5), 1 - du) * S
      const dSide = (Math.min(fy, 1 - fy) / rows) * S
      const seam = Math.max(1 - smooth(0.6, 2.4, dEnd), 1 - smooth(0.6, 2.6, dSide))
      const ring = v * 60 + b.off + (fbm(n, u, v, 3, 12, 3) + half * 0.3) * 5
      const late = smooth(0.2, 0.9, ring - Math.floor(ring))
      const fibre = fbm(n2, u, v, 24, 420, 2)
      const t = clamp(0.25 + b.tones[half] * 0.4 + late * 0.22 + fibre * 0.32)
      const c = mix3(mix3(cl, cd, t), gap, seam * 0.9)
      const i = y * S + x
      C[i * 3] = c[0]
      C[i * 3 + 1] = c[1]
      C[i * 3 + 2] = c[2]
      R[i] = 0.4 + late * 0.06 + fibre * 0.16 + seam * 0.4
    }
  }
  await Promise.all([save(C, S, S, 3, 'planks-color', 84), save(gray(R), S, S, 3, 'planks-rough', 76)])
}

const JOBS = {
  oak: () =>
    wood('oak', {
      seed: 21, light: '#dcbb8c', mid: '#c79f6c', dark: '#a37a4b', pore: '#7a5630',
      rings: 12, warp: 0.13, contrast: 0.36, streak: 0.22, pores: 0.85, poreBias: 0.1, rays: 0.7, rough: 0.52,
    }),
  walnut: () =>
    wood('walnut', {
      seed: 58, light: '#93694a', mid: '#6f4a32', dark: '#4a2f22', pore: '#2c1a12',
      rings: 11, warp: 0.15, contrast: 0.36, streak: 0.42, pores: 0.6, poreBias: 0.02, rays: 0.12, rough: 0.46,
    }),
  boucle, velour, metal, concrete, planks,
}

if (isMainThread) {
  mkdirSync(OUT, { recursive: true })
  const only = process.argv.slice(2)
  const names = only.length ? only : Object.keys(JOBS)
  console.time('Готово')
  await Promise.all(
    names.map(
      (job) =>
        new Promise((ok, fail) =>
          new Worker(fileURLToPath(import.meta.url), { workerData: { job } })
            .on('error', fail)
            .on('exit', (code) => (code ? fail(new Error(job)) : ok())),
        ),
    ),
  )
  console.timeEnd('Готово')
} else {
  await JOBS[workerData.job]()
}
