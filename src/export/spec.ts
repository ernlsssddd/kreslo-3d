import regularUrl from '@expo-google-fonts/jost/400Regular/Jost_400Regular.ttf?url'
import mediumUrl from '@expo-google-fonts/jost/500Medium/Jost_500Medium.ttf?url'
import { colorOf, daysRu, FABRICS, FRAMES, LIGHTS, money, PRODUCT, quote, SIZES, sku, type Config, type LightId } from '../config'
import { captureView } from './capture'

function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

async function base64(url: string) {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer())
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** Вписывает кадр в пропорции листа, обрезая лишнее по краям. */
function crop(src: HTMLCanvasElement, ratio: number) {
  const w = Math.min(src.width, src.height * ratio)
  const h = w / ratio
  const c = document.createElement('canvas')
  c.width = Math.min(1800, Math.round(w))
  c.height = Math.round(c.width / ratio)
  c.getContext('2d')!.drawImage(src, (src.width - w) / 2, (src.height - h) / 2, w, h, 0, 0, c.width, c.height)
  return c
}

export async function exportSpec(c: Config, light: LightId) {
  const shot = await captureView()
  const code = sku(c)
  const png = await new Promise<Blob>((ok, no) => shot.toBlob((b) => (b ? ok(b) : no(new Error('PNG не собрался'))), 'image/png'))
  download(png, `${code}.png`)

  const [{ jsPDF }, regular, medium] = await Promise.all([import('jspdf'), base64(regularUrl), base64(mediumUrl)])
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  pdf.addFileToVFS('r.ttf', regular)
  pdf.addFont('r.ttf', 'Jost', 'normal')
  pdf.addFileToVFS('m.ttf', medium)
  pdf.addFont('m.ttf', 'Jost', 'bold')
  pdf.setProperties({ title: `Кресло «${PRODUCT.name}», ${code}` })

  const L = 18
  const R = 192
  const ink = (dark = true) => pdf.setTextColor(dark ? 24 : 104, dark ? 28 : 110, dark ? 30 : 113)
  const text = (s: string, x: number, y: number, size: number, bold = false, right = false, dark = true) => {
    pdf.setFont('Jost', bold ? 'bold' : 'normal').setFontSize(size)
    ink(dark)
    pdf.text(s, x, y, { align: right ? 'right' : 'left' })
  }
  const line = (y: number) => {
    pdf.setDrawColor(214, 218, 219).setLineWidth(0.2)
    pdf.line(L, y, R, y)
  }

  const size = SIZES[c.size]
  const fabric = FABRICS[c.fabric]
  const q = quote(c)
  const now = new Date()

  text(`Кресло «${PRODUCT.name}»`, L, 27, 25, true)
  text('Спецификация на изготовление', L, 34.5, 11, false, false, false)
  text(code, R, 27, 11, true, true)
  text(new Intl.DateTimeFormat('ru-RU').format(now), R, 34.5, 11, false, true, false)

  const ratio = 174 / 131 // при таком кадре ножки не обрезаются
  pdf.addImage(crop(shot, ratio).toDataURL('image/jpeg', 0.93), 'JPEG', L, 42, 174, 131)

  let y = 184
  const row = (k: string, v: string) => {
    text(k, L, y, 11, false, false, false)
    text(v, 72, y, 11)
    line(y + 3)
    y += 8.4
  }
  row('Каркас', `${FRAMES[c.frame].name}, ${FRAMES[c.frame].note}`)
  row('Обивка', `${fabric.name}, цвет «${colorOf(c).name}», ${String(size.meters).replace('.', ',')} м`)
  row('Размер', `${c.size}: ширина ${size.w}, глубина ${size.d}, высота ${size.h}, сиденье ${size.seat} см`)
  row('Свет на снимке', LIGHTS[light].name)
  row('Срок', `${daysRu(q.days)}, готово к ${new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(q.ready)}`)

  y += 6
  for (const r of q.rows) {
    text(r.label, L, y, 11, false, false, false)
    text(`${money(r.value)} тенге`, R, y, 11, false, true)
    y += 7
  }
  line(y - 2.6)
  y += 6
  text('Итого', L, y, 16, true)
  text(`${money(q.total)} тенге`, R, y, 16, true, true)
  text('Расчёт предварительный. Точную цену и срок подтверждает мастерская.', L, 283, 9, false, false, false)

  // вторая загрузка с паузой: некоторые браузеры отбрасывают две подряд
  await new Promise((ok) => setTimeout(ok, 350))
  download(pdf.output('blob'), `${code}.pdf`)
}
