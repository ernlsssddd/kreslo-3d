// Полная проверка интерфейса в Playwright. Нужен запущенный dev-сервер (npm run dev).
// Прокликивает все варианты, сверяет цену и срок, скачивает экспорт, снимает скриншоты в screenshots/.
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'

const URL = process.env.URL ?? 'http://localhost:5180/'
mkdirSync('screenshots', { recursive: true })
const problems = []
const warnings = new Set()
const expect = (ok, what) => {
  if (!ok) problems.push(what)
}

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] })

async function open(options) {
  const context = await browser.newContext({ acceptDownloads: true, ...options })
  const page = await context.newPage()
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`консоль: ${m.text().slice(0, 300)}`)
    if (m.type() === 'warning') warnings.add(m.text().replace(/\s+/g, ' ').slice(0, 130))
  })
  page.on('pageerror', (e) => problems.push(`исключение: ${e.message}`))
  page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`))
  await page.goto(URL)
  await page.waitForSelector('.veil[data-ready=true]', { state: 'attached', timeout: 30_000 })
  await page.waitForTimeout(1000)
  return page
}
const read = async (page) => ({
  price: Number(await page.getByTestId('price').getAttribute('data-value')),
  shown: Number((await page.getByTestId('price').innerText()).replace(/\D/g, '')),
  days: Number(await page.getByTestId('lead').getAttribute('data-days')),
})
/** Настоящий клик мышью, затем проверка, что вариант действительно выбран. */
async function pick(page, id, wait = 650) {
  await page.getByTestId(id).click()
  expect(await page.getByTestId(id).locator('input').isChecked(), `${id}: не выбрался`)
  await page.waitForTimeout(wait)
}
const shot = (page, name) => page.screenshot({ path: `screenshots/${name}.png` })

// ожидаемые цены посчитаны отдельно от приложения
const WORK = 148000, FRAME = { oak: [92000, 3], walnut: [146000, 5], metal: [74000, 2] }
const FABRIC = { boucle: [16500, 4], velour: [11900, 2] }, SIZE = { S: [0.92, 3.2, 0], M: [1, 3.8, 0], L: [1.14, 4.6, 3] }
const r = (n) => Math.round(n / 100) * 100
const expected = (f, c, s) => ({
  price: r(WORK * SIZE[s][0]) + r(FRAME[f][0] * SIZE[s][0]) + r(FABRIC[c][0] * SIZE[s][1]),
  days: 15 + FRAME[f][1] + FABRIC[c][1] + SIZE[s][2],
})

async function desktop() {
  const page = await open({ viewport: { width: 1440, height: 900 } })
  let combos = 0
  for (const f of ['oak', 'walnut', 'metal'])
    for (const c of ['boucle', 'velour'])
      for (const s of ['S', 'M', 'L']) {
        await pick(page, `frame-${f}`, 0)
        await pick(page, `fabric-${c}`, 0)
        await pick(page, `size-${s}`, 750)
        const want = expected(f, c, s)
        let got = await read(page)
        // число докручивается анимацией: на загруженном компьютере даём ей до 3 секунд
        for (let i = 0; i < 30 && got.shown !== want.price; i++) {
          await page.waitForTimeout(100)
          got = await read(page)
        }
        expect(got.price === want.price && got.shown === want.price, `${f}/${c}/${s}: цена ${got.price}/${got.shown}, ждали ${want.price}`)
        expect(got.days === want.days, `${f}/${c}/${s}: срок ${got.days}, ждали ${want.days}`)
        combos++
      }
  console.log(`Цена и срок сверены для ${combos} сочетаний`)

  // вращение: кадр меняется сам и замирает после выключения
  const canvas = page.locator('canvas')
  const frame = async () => (await canvas.screenshot()).toString('base64')
  await page.mouse.move(1300, 60)
  const a = await frame()
  await page.waitForTimeout(700)
  expect(a !== (await frame()), 'авто-вращение не работает')
  await page.getByRole('button', { name: 'Вращение' }).click()
  await page.waitForTimeout(3500)
  let b = await frame()
  let still = false
  for (let i = 0; i < 12 && !still; i++) {
    await page.waitForTimeout(500)
    const next = await frame()
    still = next === b
    b = next
  }
  expect(still, 'после выключения вращения сцена не остановилась')
  await page.mouse.move(500, 300)
  await page.mouse.down()
  await page.mouse.move(640, 320, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(600)
  expect(b !== (await frame()), 'камера не реагирует на мышь')
  await page.context().close()
}

async function gallery() {
  const page = await open({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const looks = [
    ['studio', 'walnut', 'boucle', ['milk', 'oat', 'moss', 'graphite']],
    ['evening', 'oak', 'velour', ['bottle', 'ochre', 'wine', 'night']],
    ['loft', 'metal', 'boucle', ['oat', 'graphite']],
    ['loft', 'metal', 'velour', ['ochre']],
    ['studio', 'metal', 'velour', ['night']],
    ['studio', 'oak', 'velour', ['bottle']],
    ['evening', 'walnut', 'boucle', ['milk']],
  ]
  for (const [light, frame, fabric, colors] of looks) {
    await pick(page, `light-${light}`, 0)
    await pick(page, `frame-${frame}`, 0)
    await pick(page, `fabric-${fabric}`, 0)
    for (const c of colors) {
      await pick(page, `color-${c}`, 1100)
      await shot(page, `${light}-${frame}-${fabric}-${c}`)
    }
  }
  await pick(page, 'light-studio', 0)
  await page.getByRole('button', { name: 'Размеры' }).click()
  for (const s of ['S', 'L']) {
    await pick(page, `size-${s}`, 900)
    await shot(page, `size-${s}`)
  }
  await page.context().close()
}

async function exporting() {
  const page = await open({ viewport: { width: 1440, height: 900 } })
  await pick(page, 'light-loft', 1500)
  const files = []
  page.on('download', (d) => files.push(d))
  await page.getByTestId('export').click()
  await page.waitForSelector('[data-testid=export][data-state=done]', { timeout: 20_000 })
  await page.waitForTimeout(500)
  expect(files.length === 2, `экспорт: файлов ${files.length}, ждали 2`)
  for (const d of files) {
    const ext = d.suggestedFilename().split('.').pop()
    await d.saveAs(`screenshots/export.${ext}`)
    const head = readFileSync(`screenshots/export.${ext}`).subarray(0, 5).toString('latin1')
    expect(ext === 'pdf' ? head.startsWith('%PDF') : head.includes('PNG'), `экспорт: битый ${ext}`)
    console.log('Скачан', d.suggestedFilename())
  }
  await page.context().close()
}

async function mobile() {
  for (const [name, width, height] of [['phone', 390, 844], ['phone-small', 360, 640], ['tablet', 820, 1180], ['phone-landscape', 844, 390]]) {
    const page = await open({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await shot(page, name)
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    expect(wide <= 0, `${name}: горизонтальная прокрутка ${wide}px`)
    for (const id of ['frame-metal', 'fabric-velour', 'color-wine', 'size-L', 'light-evening']) {
      await page.getByTestId(id).tap()
      expect(await page.getByTestId(id).locator('input').isChecked(), `${name}: ${id} не выбрался`)
    }
    await page.waitForTimeout(1300)
    await shot(page, `${name}-evening`)
    await page.context().close()
  }
}

// части независимы, поэтому идут параллельно
await Promise.all([desktop(), gallery(), exporting(), mobile()].map((p) => p.catch((e) => problems.push(e.message.slice(0, 400)))))
await browser.close()
console.log('Предупреждения:', warnings.size ? [...warnings].join('\n  ') : 'нет')
console.log(problems.length ? `ОШИБКИ (${problems.length}):\n- ${problems.join('\n- ')}` : 'Ошибок нет')
process.exit(problems.length ? 1 : 0)
