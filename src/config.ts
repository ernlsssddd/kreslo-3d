/** Все варианты, цены и сроки кресла. Чтобы поменять прайс, достаточно править этот файл. */

export type FrameId = 'oak' | 'walnut' | 'metal'
export type FabricId = 'boucle' | 'velour'
export type SizeId = 'S' | 'M' | 'L'
export type LightId = 'studio' | 'evening' | 'loft'

export const PRODUCT = { name: 'Полдень', code: 'ПЛД' }

export const FRAMES: Record<FrameId, { name: string; note: string; code: string; price: number; days: number }> = {
  oak: { name: 'Дуб', note: 'массив, масло', code: 'ДУБ', price: 92_000, days: 3 },
  walnut: { name: 'Орех', note: 'массив, масло', code: 'ОРХ', price: 146_000, days: 5 },
  metal: { name: 'Чёрный металл', note: 'сталь, порошковая окраска', code: 'МТЛ', price: 74_000, days: 2 },
}

export type Color = { id: string; name: string; hex: string }

export const FABRICS: Record<FabricId, { name: string; code: string; perMeter: number; days: number; colors: Color[] }> = {
  boucle: {
    name: 'Букле',
    code: 'БКЛ',
    perMeter: 16_500,
    days: 4,
    colors: [
      { id: 'milk', name: 'Молоко', hex: '#e4dccd' },
      { id: 'oat', name: 'Овёс', hex: '#bfa988' },
      { id: 'moss', name: 'Мох', hex: '#656b52' },
      { id: 'graphite', name: 'Графит', hex: '#434549' },
    ],
  },
  velour: {
    name: 'Велюр',
    code: 'ВЛР',
    perMeter: 11_900,
    days: 2,
    colors: [
      { id: 'bottle', name: 'Бутылочный', hex: '#1d5141' },
      { id: 'ochre', name: 'Охра', hex: '#b97a26' },
      { id: 'wine', name: 'Вино', hex: '#561a2b' },
      { id: 'night', name: 'Ночной синий', hex: '#25365f' },
    ],
  },
}

/** Размеры в сантиметрах: ширина, глубина, высота, высота сиденья. */
export const SIZES: Record<
  SizeId,
  { w: number; d: number; h: number; seat: number; k: number; meters: number; days: number; note: string }
> = {
  S: { w: 68, d: 78, h: 74, seat: 40, k: 0.92, meters: 3.2, days: 0, note: 'компактное' },
  M: { w: 76, d: 84, h: 79, seat: 42, k: 1, meters: 3.8, days: 0, note: 'стандарт' },
  L: { w: 90, d: 91, h: 85, seat: 43, k: 1.14, meters: 4.6, days: 3, note: 'просторное' },
}

export const LIGHTS: Record<LightId, { name: string }> = {
  studio: { name: 'Студия' },
  evening: { name: 'Тёплый вечер' },
  loft: { name: 'Лофт' },
}

const BASE_WORK = 148_000
const BASE_DAYS = 15

export type Config = { frame: FrameId; fabric: FabricId; color: number; size: SizeId }

export function quote(c: Config) {
  const size = SIZES[c.size]
  const round = (n: number) => Math.round(n / 100) * 100
  const work = round(BASE_WORK * size.k)
  const frame = round(FRAMES[c.frame].price * size.k)
  const fabric = round(FABRICS[c.fabric].perMeter * size.meters)
  const days = BASE_DAYS + FRAMES[c.frame].days + FABRICS[c.fabric].days + size.days
  return {
    rows: [
      { label: 'Работа и наполнитель', value: work },
      { label: `Каркас: ${FRAMES[c.frame].name.toLowerCase()}`, value: frame },
      { label: `Обивка: ${FABRICS[c.fabric].name.toLowerCase()}, ${String(size.meters).replace('.', ',')} м`, value: fabric },
    ],
    total: work + frame + fabric,
    days,
    ready: addWorkdays(new Date(), days),
  }
}

/** Рабочие дни без праздников: только суббота и воскресенье. */
export function addWorkdays(from: Date, days: number) {
  const d = new Date(from)
  while (days > 0) {
    d.setDate(d.getDate() + 1)
    if (d.getDay() !== 0 && d.getDay() !== 6) days--
  }
  return d
}

export const colorOf = (c: Config) => FABRICS[c.fabric].colors[c.color]
export const sku = (c: Config) =>
  [PRODUCT.code, c.size, FRAMES[c.frame].code, `${FABRICS[c.fabric].code}${c.color + 1}`].join('-')

export const money = (n: number) => new Intl.NumberFormat('ru-RU').format(n)
export const dateRu = (d: Date) => new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(d)
export const plural = (n: number, [one, few, many]: [string, string, string]) => {
  const a = n % 100
  const b = n % 10
  if (a > 10 && a < 20) return many
  if (b === 1) return one
  return b >= 2 && b <= 4 ? few : many
}
export const daysRu = (n: number) => `${n} ${plural(n, ['рабочий день', 'рабочих дня', 'рабочих дней'])}`
