import { chromium } from 'playwright-core'
import { existsSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { checkStereo } from './check-stereo.mjs'

const dir = 'artifacts/m3/'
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
    timeout: 5500,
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

// In the disposable browser only, sample one requested frame of the real
// instanced draw to point the mouse at a moving target. No game state is set.
await page.addInitScript(() => {
  const gl2 = WebGL2RenderingContext.prototype
  let collector = null
  window.pickActors = () =>
    new Promise((resolve) => {
      requestAnimationFrame(() => {
        collector = []
        requestAnimationFrame(() => {
          const data = collector
          collector = null
          resolve(data)
        })
      })
    })
  for (const name of ['drawArraysInstanced', 'drawElementsInstanced']) {
    const draw = gl2[name]
    gl2[name] = function (...args) {
      if (collector) {
        const gl = this,
          program = gl.getParameter(gl.CURRENT_PROGRAM)
        const loot = gl.getAttribLocation(program, 'aLoot') >= 0
        if (loot || gl.getAttribLocation(program, 'aMood') >= 0) {
          const n = args.at(-1),
            old = gl.getParameter(gl.ARRAY_BUFFER_BINDING)
          const attribute = (name, size) => {
            const index = gl.getAttribLocation(program, name),
              data = new Float32Array(n * size)
            gl.bindBuffer(gl.ARRAY_BUFFER, gl.getVertexAttrib(index, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING))
            gl.getBufferSubData(gl.ARRAY_BUFFER, 0, data)
            return data
          }
          const matrices = attribute('instanceMatrix', 16),
            state = attribute(loot ? 'aLoot' : 'aMood', 3)
          gl.bindBuffer(gl.ARRAY_BUFFER, old)
          const uniform = (name) => {
            const loc = gl.getUniformLocation(program, name)
            return loc ? gl.getUniform(program, loc) : null
          }
          const model = uniform('modelViewMatrix') ?? uniform('viewMatrix'),
            projection = uniform('projectionMatrix')
          for (let i = 0; i < n; i++) {
            const [x, y, z] = matrices.slice(16 * i + 12, 16 * i + 15)
            const axis = (j) => model[j] * x + model[4 + j] * y + model[8 + j] * z + model[12 + j]
            const nx = (axis(0) * projection[0]) / -axis(2),
              ny = (axis(1) * projection[5]) / -axis(2)
            collector.push({
              type: loot ? 'gem' : state[3 * i + 2] < 4 ? 'bat' : 'spider',
              id: state[3 * i],
              x: (nx + 1) * innerWidth * 0.5,
              y: (1 - ny) * innerHeight * 0.5,
            })
          }
        }
      }
      return draw.apply(this, args)
    }
  }
})
const targets = async (type, id) =>
  page.evaluate(
    async ({ type, id }) =>
      (await window.pickActors()).filter((x) => x.type === type && (id === undefined || id === x.id)),
    { type, id },
  )
async function pointTo(type, id, side = 0) {
  const pool = await targets(type, id)
  const p = pool.sort((a, b) => a.x - b.x)[
    side < 0 ? 0 : side > 0 ? pool.length - 1 : Math.floor(pool.length / 2)
  ]
  assert.ok(p, 'Cannot locate ' + type + ' ' + id + ' in rendered instances')
  await page.mouse.move(p.x, p.y)
  return p
}
async function cleanUpLoot() {
  for (let n = 0; n < 28; n++) {
    if ((await status.getAttribute('data-drops')) === '0') return
    const drops = await targets('gem')
    if (!drops.length) break
    await page.mouse.move(drops[0].x, drops[0].y)
    await wait(340)
  }
  await page.waitForSelector('#journey[data-drops="0"]', { timeout: 3600 })
}
const drops = async (n) => page.waitForSelector('#journey[data-drops="' + n + '"]', { timeout: 4800 })
const pressView = async (n) => {
  await key(String(n))
  await wait(940)
  assert.equal(await page.locator('#views [aria-pressed=true]').getAttribute('value'), String(n))
}

async function checkLayout() {
  const failures = []
  for (const mode of ['sim', 'showcase']) {
    await go(mode)
    if (mode === 'showcase') await page.locator('#encounter').click()
    for (const [w, h] of [
      [1920, 1080],
      [1366, 768],
      [1280, 720],
      [1131, 710],
      [1024, 700],
      [920, 580],
      [860, 540],
      [768, 1024],
      [430, 932],
      [390, 844],
      [360, 740],
      [320, 640],
    ]) {
      await page.setViewportSize({ width: w, height: h })
      await wait(240)
      const problems = await page.evaluate(() => {
        const selectors = [
          '.brand',
          '#perf',
          '#views',
          '#tabs',
          '#journey',
          '#biome',
          '#sim-controls',
          '#link',
          '#review',
          '#intro h2',
          '.specimen h2',
          '.specimen small',
        ]
        const boxes = []
        for (const selector of selectors) {
          const elements = document.querySelectorAll(selector)
          for (const [index, el] of elements.entries()) {
            const rect = el.getBoundingClientRect()
            if (!rect.width || !rect.height) continue
            boxes.push({ name: selector + (elements.length > 1 ? index : ''), rect })
          }
        }
        const problems = []
        for (let i = 0; i < boxes.length; i++) {
          const { rect: a, name } = boxes[i]
          if (a.left < -0.5 || a.right > innerWidth + 0.5 || a.top < -0.5 || a.bottom > innerHeight + 0.5)
            problems.push(name + ' bounds')
          for (let j = i + 1; j < boxes.length; j++) {
            const { rect: b, name: other } = boxes[j]
            if (
              Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5
            )
              problems.push(name + ' x ' + other)
          }
        }
        return problems
      })
      if (problems.length) failures.push([mode, w, h, problems])
      if (process.env.LAYOUT_ONLY && (w === 390 || w === 1280 || w === 320))
        await page.screenshot({ path: mode + w + '.png' })
    }
  }
  await page.setViewportSize({ width, height })
  console.log('Layout test on simulator and M3 tray from 320 to 1920 px', JSON.stringify(failures))
  assert.deepEqual(failures, [])
  assert.deepEqual(errors, [])
}

try {
  if (process.env.LAYOUT_ONLY) await checkLayout()
  else {
    await go('sim')
    await page.waitForSelector('#perf[data-active="0"]')
    await draw(0.349)
    await page.waitForSelector('#perf[data-active="1"]')
    await wait(750)
    await aim(747, 650)
    await guide('虹光棱晶')
    await page.mouse.click((width * 747) / 1920, (height * 650) / 1080)
    await guide('◆◆◇')
    await wait(750)
    await key('Space')
    await wait(344)
    await shot('sim_rift_and_aim')
    await guide('◆◇◇')
    await wait(580)
    await aim(814, 529)
    await guide('密钥 1')
    for (let i = 0; i < 4; i++) {
      await key(i % 2 ? 'f' : 'Space')
      await wait(492)
    }
    await drops(5)
    await wait(780)
    await pointTo('gem', 2, 1)
    await page.keyboard.down('e')
    await page.waitForSelector('#journey[data-pull="1"]', { timeout: 2600 })
    await wait(120)
    await shot('sim_grapple_light')
    await cleanUpLoot()
    await page.keyboard.up('e')
    const chapter = await save()
    assert.equal(chapter.currentAct, 2)
    assert.equal(chapter.gemCounts.nebula_amethyst, 5)
    console.log(
      'PASS  real pointer drawing, click/Space/F, six chips, five T1 pickups, first key',
      JSON.stringify(chapter),
    )
    await aim(960, 540)
    await page.keyboard.down('v')
    await page.waitForSelector('#journey[data-inspection="true"]')
    await wait(860)
    await shot('sim_cradle_inspect')
    await page.mouse.move(width * 0.59, height * 0.5, { steps: 7 })
    await page.keyboard.up('v')
    await page.waitForSelector('#journey[data-inspection="false"]')
    await pressView(2)
    await draw(0.147)
    await page.waitForSelector('#journey[data-desk="true"]', { timeout: 3500 })
    await wait(700)
    await shot('sim_desk_drawn')
    await key('d')
    await page.waitForSelector('#journey[data-desk="false"]')
    await pressView(1)
    await aim(960, 540)
    await key('d')
    await page.waitForSelector('#journey[data-desk="true"]')
    await wait(660)
    await page.mouse.click(width * 0.5, (height * 835) / 1080)
    await page.waitForSelector('body.night', { state: 'attached', timeout: 2200 })
    await key('b')
    await page.waitForSelector('body:not(.night)', { state: 'attached' })
    console.log('PASS  cradle and release, drawn desk, D, trigger badge and B')
    await pressView(3)
    await draw(0.36)
    await wait(960)
    await aim(802, 532)
    await guide('密钥 2')
    await key('t')
    await wait(155)
    await shot('sim_floor_shaft')
    await drops(5)
    await wait(1420)
    await pointTo('gem', 3, 1)
    await page.mouse.down({ button: 'right' })
    await page.waitForSelector('#journey[data-pull="1"]', { timeout: 2100 })
    await wait(66)
    await shot('sim_floor_fishing')
    await page.waitForSelector('#journey[data-pull="3"]', { timeout: 3300 })
    await cleanUpLoot()
    await page.mouse.up({ button: 'right' })
    const tier2 = await save()
    assert.equal(tier2.currentAct, 3)
    assert.equal(tier2.grappleTier, 2)
    assert.equal(tier2.hammerTier, 2)
    assert.equal(tier2.gemCounts.aurora_emerald, 5)
    console.log(
      'PASS  misty shaft, boomerang and deep fishing, real T1 to T2 triple pull',
      JSON.stringify(tier2),
    )
    await pressView(4)
    await draw(0.342)
    await wait(2650)
    assert.equal((await targets('bat')).length, 2)
    assert.equal((await targets('spider')).length, 2)
    const bat = await pointTo('bat', undefined, 1)
    console.log('Tracking rendered bat', JSON.stringify(bat))
    await wait(110)
    await page.keyboard.down('e')
    await wait(44)
    await page.keyboard.up('e')
    await shot('sim_pulse_fire')
    await wait(322)
    await pointTo('bat', undefined, 1)
    await page.keyboard.down('e')
    await wait(45)
    await page.keyboard.up('e')
    await wait(164)
    await shot('sim_ceiling_critters')
    await drops(5)
    assert.equal((await targets('bat')).length, 1)
    await wait(820)
    await pointTo('gem', 4)
    await page.keyboard.down('e')
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem('rift-quarry.adventure.v1'))?.currentAct === 4,
      null,
      { timeout: 4200 },
    )
    await cleanUpLoot()
    await page.keyboard.up('e')
    const ready = await save()
    assert.deepEqual(ready.keystonesUnlocked, ['nebula_amethyst', 'aurora_emerald', 'star_sapphire'])
    assert.equal(ready.minecartCompleted, false)
    console.log(
      'PASS  starlight dome, live creature lock, two hits, sapphire and common drops, fourth chapter',
      JSON.stringify(ready),
    )
    await pressView(1)
    await page.keyboard.down('s')
    await wait(887)
    await page.keyboard.up('s')
    await aim(960, 530)
    await wait(1340)
    await shot('sim_stargate_ready')
    const sound = await page.evaluate(() => window.audioProbe)
    assert.ok(
      sound?.running && sound.peak > 0.001 && sound.peak < 1,
      'Expected non-silent, unclipped Web Audio',
    )
    console.log('PASS  Web Audio master signal sampled in Chrome', JSON.stringify(sound))
    await key('d')
    await page.waitForSelector('#journey[data-desk="false"]')
    await key('b')
    await key('r')
    await wait(790)
    await aim(745, 660)
    await page.keyboard.down('f')
    await wait(740)
    await page.keyboard.up('f')
    await wait(316)
    await shot('sim_tier2_fan')
    await drops(10)
    console.log('PASS  charged tier 2 fan breaks two neighbouring nodes in one swing')
    await page.keyboard.down('d')
    await wait(360)
    await page.keyboard.up('d')
    assert.equal(await status.getAttribute('data-desk'), 'false')
    await key('r')
    await wait(720)
    await draw(0.02)
    await wait(680)
    assert.equal(await page.locator('#perf').getAttribute('data-active'), '1')
    await draw(0.21, 0.42, 0.46)
    await wait(760)
    assert.equal(await page.locator('#perf').getAttribute('data-active'), '1')
    await page.reload({ waitUntil: 'networkidle' })
    assert.equal((await save()).currentAct, 4)
    await page.locator('#reset').click()
    await page.waitForFunction(() => document.querySelector('#count').textContent === '宝石 00')
    assert.equal(await save(), null)
    console.log(
      'PASS  lean, reset view, rejected circle, replacement, reload and reset in disposable profile',
    )
    await go('showcase')
    await page.locator('#form').click()
    await wait(720)
    await page.locator('#form').click()
    assert.equal(await page.locator('.specimen b').last().textContent(), '△ 280')
    await page.locator('#tools').click()
    await page.mouse.move(width * 0.5, height * 0.31)
    await page.mouse.down()
    await page.mouse.move(width * 0.59, height * 0.34, { steps: 6 })
    await page.mouse.up()
    await page.mouse.click(width * 0.5, height * 0.31)
    await page.waitForSelector('body.solo', { state: 'attached' })
    await key('Escape')
    await page.waitForSelector('body:not(.solo)', { state: 'attached' })
    await page.locator('#beacon').click()
    assert.equal(await page.locator('.specimen b').textContent(), '△ 1174')
    await page.locator('#encounter').click()
    await wait(1320)
    await shot('showcase_m3_assets')
    const cards = await page.locator('.specimen').allTextContents()
    assert.equal(cards.length, 6)
    for (const [i, name] of [
      '前指水晶锤',
      '共振晶锤',
      '星光索',
      '掌心托握',
      '水晶蝙蝠',
      '星晶小蛛',
    ].entries()) {
      assert.ok(cards[i].includes(name))
      const count = Number(cards[i].split('△')[1])
      assert.ok(count > 0 && count <= [750, 750, 850, 1050, 420, 420][i])
    }
    console.log(
      'PASS  showcase forms, rotation, zoom, desk preview, M3 tray and clean browser console',
      cards,
    )
    assert.deepEqual(errors, [])
    await checkLayout()
    await page.close()
    if (!process.env.DESKTOP_ONLY) await checkStereo(browser, base)
  }
} finally {
  await browser.close()
}
