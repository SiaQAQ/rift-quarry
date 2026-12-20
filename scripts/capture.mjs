import { chromium } from 'playwright-core'
import { existsSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { checkStereo } from './check-stereo.mjs'

const dir = 'artifacts/m2/'
mkdirSync(dir, { recursive: true })
const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].find((path) => path && existsSync(path))
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--enable-webgl', '--enable-unsafe-swiftshader'],
})
const width = Number(process.env.WIDTH) || 1920,
  height = Math.round((width * 9) / 16)
const page = await browser.newPage({ viewport: { width, height }, ignoreHTTPSErrors: true })
const base = process.env.QUARRY_URL ?? 'https://localhost:5173/'
// Sample the browser's real master output in the disposable test page.
// The analyser is a passive tap, not an audio source.
await page.addInitScript(() => {
  const connect = AudioNode.prototype.connect
  AudioNode.prototype.connect = function (destination, ...args) {
    if (destination === this.context.destination && !window.audioProbe) {
      const meter = this.context.createAnalyser()
      const block = new Float32Array(meter.fftSize)
      connect.call(this, meter)
      const ctx = this.context
      window.audioProbe = { peak: 0, rate: ctx.sampleRate, running: false }
      setInterval(() => {
        meter.getFloatTimeDomainData(block)
        const probe = window.audioProbe
        probe.running = ctx.state === 'running'
        for (const sample of block) probe.peak = Math.max(probe.peak, Math.abs(sample))
      }, 20)
    }
    return connect.call(this, destination, ...args)
  }
})
const errors = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.error(e.message)
})
page.on('console', (m) => {
  if (m.type() === 'error') {
    errors.push(m.text())
    console.error(m.text())
  }
})

const wait = (ms) => page.waitForTimeout(ms)
const status = page.locator('#journey')
const key = (code) => page.keyboard.press(code)
const guide = async (text) =>
  page.waitForFunction((text) => document.querySelector('#guide').textContent.includes(text), text, {
    timeout: 3500,
  })
const save = () => page.evaluate(() => JSON.parse(localStorage.getItem('rift-quarry.adventure.v1')))
const go = async (q) => page.goto(base + '?' + q + '=1', { waitUntil: 'networkidle' })
const aim = async (x, y) => {
  await page.mouse.move((width * x) / 1920, (height * y) / 1080)
  await wait(520)
}
async function shot(name) {
  const perf = page.locator('#perf')
  assert.deepEqual(errors, [])
  assert.equal(await perf.getAttribute('data-ok'), 'true')
  const hud = await perf.innerText()
  const hint = await page.locator('#guide').textContent()
  await page.screenshot({ path: dir + name + '.png' })
  console.log(name, hud.replaceAll('\n', ' '), hint)
}
const draw = async (radius, x = 0.5, y = 0.5) => {
  for (let i = 0; i < 48; i++) {
    const a = (2 * Math.PI * i) / 48,
      r = radius * (1 + 0.033 * Math.sin(3 * a) + 0.019 * Math.cos(8 * a))
    await page.mouse.move(width * x + height * r * Math.cos(a), height * (y + r * Math.sin(a)))
    if (!i) await page.mouse.down()
  }
  await page.mouse.up()
}
async function fourHits() {
  for (let i = 0; i < 4; i++) {
    await key(i % 2 ? 'f' : 'Space')
    await wait(448)
  }
  await page.waitForSelector('#journey[data-drops="5"]', { timeout: 2400 })
  await wait(850)
}
async function waitForEmpty() {
  await page.waitForSelector('#journey[data-drops="0"]', { timeout: 5500 })
}
try {
  await go('sim')
  await page.waitForSelector('#perf[data-active="0"]')
  await draw(0.36)
  await page.waitForSelector('#perf[data-active="1"]')
  await aim(747, 650)
  await guide('虹光棱晶')
  await page.mouse.click((width * 747) / 1920, (height * 650) / 1080)
  await guide('◆◆◇')
  await wait(680)
  await key('Space')
  await guide('◆◇◇')
  await wait(44)
  await shot('sim_resonance_strike')
  await wait(600)
  await aim(814, 529)
  await guide('星云紫晶')
  await fourHits()
  await aim(998, 480)
  await page.keyboard.down('e')
  await wait(170)
  await page.waitForSelector('#journey[data-pull="1"]', { timeout: 1800 })
  await shot('sim_grapple_collect')
  await page.mouse.move(width * 0.445, height * 0.46)
  await waitForEmpty()
  await page.keyboard.up('e')
  const chapter = await save()
  assert.equal(chapter.currentAct, 2)
  assert.equal(chapter.gemCounts.nebula_amethyst, 5)
  console.log(
    'PASS  real pointer drawing, click/Space/F strikes, five T1 pickups, first key',
    JSON.stringify(chapter),
  )
  await aim(960, 540)
  await key('d')
  await page.waitForSelector('#journey[data-desk="true"]')
  await wait(720)
  // Click the actual geometry of the badge to switch to the railway preview.
  await page.mouse.click(width * 0.5, (height * 835) / 1080)
  await page.waitForSelector('body.night', { state: 'attached', timeout: 1500 })
  await aim(960, 540)
  await wait(2100)
  await shot('sim_desk_beacon')
  await key('d')
  await page.waitForSelector('#journey[data-desk="false"]')
  await page.keyboard.down('v')
  await page.waitForSelector('#journey[data-inspection="true"]')
  await wait(890)
  await shot('sim_inspect_gem')
  await page.mouse.move(width * 0.6, height * 0.52, { steps: 5 })
  await page.keyboard.up('v')
  await page.waitForSelector('#journey[data-inspection="false"]')
  console.log('PASS  desk toggle, click on mode badge, recent gem palm inspection and release')
  await aim(747, 650)
  await guide('极光海绿晶')
  await fourHits()
  await aim(800, 605)
  await page.mouse.down({ button: 'right' })
  await page.waitForSelector('#journey[data-pull="3"]', { timeout: 2500 })
  await wait(32)
  await shot('sim_tier2_chain')
  await waitForEmpty()
  await page.mouse.up({ button: 'right' })
  const tier2 = await save()
  assert.equal(tier2.currentAct, 3)
  assert.equal(tier2.grappleTier, 2)
  assert.equal(tier2.hammerTier, 2)
  assert.equal(tier2.gemCounts.aurora_emerald, 5)
  console.log('PASS  T2 earned by mining, real right-button triple pull', JSON.stringify(tier2))
  await aim(1112, 454)
  await fourHits()
  await aim(1095, 468)
  await page.keyboard.down('e')
  await waitForEmpty()
  await page.keyboard.up('e')
  const ready = await save()
  assert.equal(ready.currentAct, 4)
  assert.equal(ready.minecartCompleted, false)
  assert.deepEqual(ready.keystonesUnlocked, ['nebula_amethyst', 'aurora_emerald', 'star_sapphire'])
  console.log(
    'PASS  third key through actual gameplay, star gate ready, minecart pending',
    JSON.stringify(ready),
  )
  const sound = await page.evaluate(() => window.audioProbe)
  assert.ok(
    sound?.running && sound.peak > 0.001 && sound.peak < 1,
    'Expected non-silent, unclipped Web Audio',
  )
  console.log('PASS  Web Audio master signal sampled in Chrome', JSON.stringify(sound))
  await key('b')
  await page.waitForSelector('body:not(.night)', { state: 'attached' })
  // Project a real horizontal circle onto the wooden console at the right.
  // It must coexist with the wall, and the world-space badge must be usable.
  await key('r')
  await wait(1100)
  const focal = height / (2 * Math.tan((28 * Math.PI) / 180))
  for (let i = 0; i < 48; i++) {
    const angle = (2 * Math.PI * i) / 48,
      depth = 2.4 - (0.18 + 0.178 * Math.sin(angle))
    await page.mouse.move(
      width / 2 + (focal * (1.71 + 0.178 * Math.cos(angle))) / depth,
      height / 2 + (focal * (1.45 - 0.739)) / depth,
    )
    if (!i) await page.mouse.down()
  }
  await page.mouse.up()
  await page.waitForSelector('#journey[data-desk="true"]', { timeout: 2400 })
  assert.equal(await page.locator('#perf').getAttribute('data-active'), '1')
  await wait(950)
  await shot('sim_drawn_desk')
  await page.mouse.click((width * 1680) / 1920, (height * 846) / 1080)
  await page.waitForSelector('body.night', { state: 'attached', timeout: 1600 })
  await key('d')
  await page.waitForSelector('#journey[data-desk="false"]')
  await key('b')
  console.log('PASS  horizontal circle on 0.739 m console, independent cave, badge and dismissal')
  await page.keyboard.down('d')
  await wait(420)
  await page.keyboard.up('d')
  assert.equal(await status.getAttribute('data-desk'), 'false')
  await key('r')
  await wait(660)
  await draw(0.02)
  await wait(700)
  assert.equal(await page.locator('#perf').getAttribute('data-active'), '1')
  await draw(0.21, 0.42, 0.46)
  await wait(760)
  assert.equal(await page.locator('#perf').getAttribute('data-active'), '1')
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await page.locator('#count').textContent(), '宝石 15')
  await page.locator('#reset').click()
  await page.waitForFunction(() => document.querySelector('#count').textContent === '宝石 00')
  assert.equal(await save(), null)
  console.log(
    'PASS  hold D to lean, B, R, rejected stroke, replacement, reload and reset in isolated browser profile',
  )
  await go('showcase')
  await page.locator('#form').click()
  await wait(1300)
  await shot('showcase_m2_gems')
  await page.locator('#form').click()
  assert.equal(await page.locator('.specimen b').last().textContent(), '△ 280')
  await page.locator('#tools').click()
  await wait(1400)
  await shot('showcase_m2_tools')
  await page.mouse.move(width * 0.5, height * 0.31)
  await page.mouse.down()
  await page.mouse.move(width * 0.59, height * 0.34, { steps: 6 })
  await page.mouse.up()
  await page.mouse.click(width * 0.5, height * 0.31)
  await page.waitForSelector('body.solo', { state: 'attached' })
  await key('Escape')
  await page.waitForSelector('body:not(.solo)', { state: 'attached' })
  await page.locator('#beacon').click()
  await wait(1800)
  assert.equal(await page.locator('.specimen b').textContent(), '△ 1174')
  await shot('showcase_m2_beacon')
  assert.deepEqual(errors, [])
  console.log('PASS  showcase forms, rotation, zoom, desk preview and browser console')
  await page.close()
  if (!process.env.DESKTOP_ONLY) await checkStereo(browser, base)
} finally {
  await browser.close()
}
