import { chromium } from 'playwright-core'
import { existsSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { checkStereo } from './check-stereo.mjs'

const dir = 'artifacts/v2-p1/'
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
const guide = async (text) => {
  try {
    await page.waitForFunction((text) => document.querySelector('#guide').textContent.includes(text), text, {
      timeout: 12000,
    })
  } catch (err) {
    const actual = await page.locator('#guide').textContent()
    const detail = await page.locator('#guide-detail').textContent()
    console.error('guide() expected:', text, '| actual #guide:', actual, '| #guide-detail:', detail)
    throw err
  }
}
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
// Draw an imperfect ~250-degree hand-drawn oval to verify forgiving circle recognition.
const drawRough = async (radius, x = 0.5, y = 0.5) => {
  for (let i = 0; i < 36; i++) {
    const a = (4.35 * i) / 35
    const rx = radius * 1.15 * (1 + 0.07 * Math.sin(2 * a))
    const ry = radius * 0.88 * (1 + 0.06 * Math.cos(3 * a))
    await page.mouse.move(width * x + height * rx * Math.cos(a), height * (y + ry * Math.sin(a)))
    if (!i) await page.mouse.down()
  }
  await page.mouse.up()
}
const waitFrames = (n = 2) =>
  page.evaluate(
    (count) =>
      new Promise((resolve) => {
        const tick = (left) => (left <= 0 ? resolve() : requestAnimationFrame(() => tick(left - 1)))
        tick(count)
      }),
    n,
  )
async function aimGuide(text, points) {
  for (const [x, y] of points) {
    await page.mouse.move((width * x) / 1920, (height * y) / 1080)
    await waitFrames(3)
    const content = await page.locator('#guide').textContent()
    if (content && content.includes(text)) return [x, y]
  }
  console.log('aimGuide missed', text, 'last guide:', await page.locator('#guide').textContent())
  await guide(text)
  return points[0]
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
  for (let n = 0; n < 40; n++) {
    if ((await status.getAttribute('data-drops')) === '0') return
    const drops = await targets('gem')
    if (!drops.length) break
    await page.mouse.move(drops[0].x, drops[0].y)
    await wait(320)
  }
  await page.waitForSelector('#journey[data-drops="0"]', { timeout: 12000 })
}
async function breakAimed(expectedDrops = 5, expectedGemId) {
  for (let i = 0; i < 16; i++) {
    const total = Number(await status.getAttribute('data-drops'))
    if (total >= expectedDrops) {
      if (expectedGemId === undefined || (await targets('gem', expectedGemId)).length >= expectedDrops) return
    }
    await key(i % 2 ? 'f' : 'Space')
    await Promise.all([wait(650), waitFrames(10)])
  }
}
const drops = async (n) =>
  page.waitForFunction(
    (min) => Number(document.querySelector('#journey')?.getAttribute('data-drops')) >= min,
    n,
    { timeout: 20000 },
  )
const pressView = async (n) => {
  await key(String(n))
  await wait(1500)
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
        await page.screenshot({ path: dir + mode + w + '.png' })
    }
  }
  await page.setViewportSize({ width, height })
  console.log('Layout test on simulator and M4 tray from 320 to 1920 px', JSON.stringify(failures))
  assert.deepEqual(failures, [])
  assert.deepEqual(errors, [])
}

async function checkShowcase() {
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
  await wait(500)
  assert.equal(await page.locator('.specimen b').textContent(), '△ 1372')
  await shot('showcase_m4_beacon')
  await page.locator('#encounter').click()
  await wait(1320)
  await shot('showcase_m4_assets')
  const cards = await page.locator('.specimen').allTextContents()
  assert.equal(cards.length, 6)
  for (const [i, name] of [
    '探险木铜矿车',
    '共振晶锤',
    '星光索',
    '掌心托握',
    '水晶蝙蝠',
    '星晶小蛛',
  ].entries()) {
    assert.ok(cards[i].includes(name))
    const count = Number(cards[i].split('△')[1])
    assert.ok(count > 0 && count <= [4500, 750, 850, 1050, 420, 420][i])
  }
  console.log(
    'PASS  showcase forms, rotation, zoom, 6-gem exhibition desk, M4 minecart tray and clean console',
    cards,
  )
  assert.deepEqual(errors, [])
}

async function checkStageA() {
  const stageDir = 'artifacts/v3-a/'
  mkdirSync(stageDir, { recursive: true })
  const stageShot = async (name) => {
    const perf = page.locator('#perf')
    assert.deepEqual(errors, [])
    assert.equal(await perf.getAttribute('data-ok'), 'true')
    const hud = await perf.innerText()
    const hint = await page.locator('#guide').textContent()
    await page.screenshot({ path: stageDir + name + '.png' })
    console.log('STAGE-A', name, hud.replaceAll('\n', ' '), '|', hint)
  }

  // 1. Minimalist UI (drawer collapsed by default) + CompanionGuide tracing opening dashed circle!
  await page.goto(base + '?sim=1&e2e=1', { waitUntil: 'networkidle' })
  await page.waitForSelector('#perf[data-active="0"]')
  await page.waitForSelector('#journey[data-companion="demo_circle"]', { timeout: 8000 })
  assert.equal(await page.locator('#journey-drawer').isVisible(), false, 'Drawer should be collapsed by default')
  await wait(1100)
  await stageShot('v3a_companion_circle')

  // Verify on-demand drawer expand/collapse works cleanly
  await page.locator('#menu-toggle').click()
  assert.equal(await page.locator('#journey-drawer').isVisible(), true)
  await page.locator('#menu-toggle').click()
  assert.equal(await page.locator('#journey-drawer').isVisible(), false)

  // 2. Open wall rift & press Q -> Pure-shader Sonar wave reveals buried sites + Cracked Secret Wall!
  await drawRough(0.32)
  await page.waitForSelector('#perf[data-active="1"]', { timeout: 15000 })
  await page.waitForSelector('#journey[data-companion="guide_buried"]', { timeout: 15000 })
  await waitFrames(4)
  await key('q')
  await page.waitForSelector('#journey[data-sonar="true"]', { state: 'attached', timeout: 15000 })
  await waitFrames(5)
  await stageShot('v3a_sonar_reveal')
  await waitFrames(6)

  // 3. Aim at Breakable Cracked Secret Wall -> smash open with charged throw -> Tug-of-War hook!
  const wallPt = await page.evaluate(() => window.__riftProbe.projectSecretWall())
  await page.mouse.move(wallPt.x, wallPt.y)
  await waitFrames(3)
  await key('t')
  await page.waitForSelector('#journey[data-secret="broken"]', { state: 'attached', timeout: 18000 })
  await waitFrames(4)

  // Aim at exposed Secret Alcove -> hold E to hook Tug-of-War starlight tether!
  const alcovePt = await page.evaluate(() => window.__riftProbe.projectSecretAlcove())
  await page.mouse.move(alcovePt.x, alcovePt.y)
  await waitFrames(2)
  await page.keyboard.down('e')
  await page.waitForSelector('#journey[data-tug="true"]', { state: 'attached', timeout: 30000 })
  await waitFrames(1)
  await stageShot('v3a_secret_wall_and_tug')

  // Keep holding E (>= 0.85s sim-time comfort/desktop auto-rip) -> Geode flies right into the living room!
  await page.waitForFunction(
    () => {
      const u = document.querySelector('#journey')?.getAttribute('data-unbox')
      return u === 'arriving' || u === 'geode_intact'
    },
    null,
    { timeout: 30000 },
  )
  await page.keyboard.up('e')
  await page.waitForSelector('#journey[data-unbox="geode_intact"]', { state: 'attached', timeout: 30000 })
  await waitFrames(2)

  // 4a. Click Geode Hit 1 -> cracks upper shell revealing glowing inner treasure (capture mid-crack!)
  const geodePt = await page.evaluate(() => window.__riftProbe.projectUnbox())
  await page.mouse.click(geodePt.x, geodePt.y)
  await page.waitForSelector('#journey[data-unbox="geode_cracked"]', { state: 'attached', timeout: 30000 })
  await waitFrames(2)
  await stageShot('v3a_geode_crack')

  // Click Geode Hit 2 -> shatters lower shell awarding mineral/relic/Golden Treasure Bat!
  await waitFrames(5)
  await page.mouse.click(geodePt.x, geodePt.y)
  await waitFrames(4)
  await page.mouse.click(geodePt.x, geodePt.y) // dismiss revealed state cleanly if still showing
  await waitFrames(2)

  // 4b. Dusty Ancient Relic brushing -> sweep mouse across uDust coating until clean!
  await page.evaluate(() => window.__riftProbe.launchDustyRelic())
  await page.waitForSelector('#journey[data-unbox="dusty_brushing"]', { state: 'attached', timeout: 30000 })
  const relicPt = await page.evaluate(() => window.__riftProbe.projectUnbox())
  // Brush halfway first to capture mid-dust-brushing screenshot!
  await page.mouse.move(relicPt.x - 55, relicPt.y)
  await waitFrames(1)
  await page.mouse.move(relicPt.x + 55, relicPt.y, { steps: 5 })
  await waitFrames(2)
  await stageShot('v3a_dusty_relic_brush')
  // Finish brushing clean -> relic unlocked!
  for (let s = 0; s < 6; s++) {
    const u = await status.getAttribute('data-unbox')
    if (u === 'revealed') break
    await page.mouse.move(relicPt.x - 75, relicPt.y, { steps: 3 })
    await waitFrames(1)
    await page.mouse.move(relicPt.x + 75, relicPt.y, { steps: 3 })
    await waitFrames(1)
  }
  await page.waitForSelector('#journey[data-unbox="revealed"]', { state: 'attached', timeout: 30000 })
  const afterBrush = await page.evaluate(() => window.__riftProbe.state())
  assert.ok(afterBrush.relics >= 1, 'Brushing Dusty Relic should unlock a 3D relic')
  await page.mouse.click(relicPt.x, relicPt.y)
  await waitFrames(3)

  // 5. Physical 3D Lantern click -> Night 🌙 -> drop gem & Thief creeps out -> click Lantern ON ☀ -> Thief STUNNED!
  const lanternPt1 = await page.evaluate(() => window.__riftProbe.projectLantern())
  await page.mouse.click(lanternPt1.x, lanternPt1.y)
  await page.waitForSelector('body.night', { state: 'attached', timeout: 20000 })
  await waitFrames(3)
  // Break front node to drop non-keystone gems onto the floor
  const node0 = await page.evaluate(() => window.__riftProbe.projectNode(0))
  await page.mouse.move(node0.x, node0.y)
  await waitFrames(2)
  await key('t')
  await drops(3)
  await waitFrames(3)
  const spawned = await page.evaluate(() => window.__riftProbe.spawnThiefNow())
  assert.equal(spawned, true, 'Night Thief Critter should spawn when non-keystone loose gems sit on floor')
  await waitFrames(3)
  // Click the Physical 3D Lantern ON ☀ -> flashes and stuns the Thief for 3 seconds!
  const lanternPt2 = await page.evaluate(() => window.__riftProbe.projectLantern())
  await page.mouse.click(lanternPt2.x, lanternPt2.y)
  await page.waitForSelector('body:not(.night)', { state: 'attached', timeout: 20000 })
  await page.waitForSelector('#journey[data-thief="stunned"]', { state: 'attached', timeout: 25000 })
  await waitFrames(2)
  await stageShot('v3a_lantern_and_thief_stun')
  // Verify grabbing stunned thief rescues & bursts bonus stash!
  const thiefPt = await page.evaluate(() => window.__riftProbe.projectThief())
  await page.mouse.click(thiefPt.x, thiefPt.y)
  await page.waitForSelector('#journey[data-thief="hidden"]', { state: 'attached', timeout: 25000 })

  console.log('PASS  V3 Stage A real-Chrome E2E: Companion circle, Sonar reveal, Secret Wall + Tug, Geode 2-hit crack, Dusty Relic brush, 3D Lantern + Thief flash-stun!')
  assert.deepEqual(errors, [])
}

try {
  if (process.env.LAYOUT_ONLY) await checkLayout()
  else if (process.env.SHOWCASE_ONLY) await checkShowcase()
  else if (process.env.STAGE_A_ONLY) await checkStageA()
  else if (process.env.STEREO_ONLY) {
    await page.close()
    await checkStereo(browser, base)
  } else {
    await checkStageA()
    await go('sim')
    await page.waitForSelector('#perf[data-active="0"]')
    // Verify imperfect open-loop hand-drawn circle opens a large wall rift cleanly.
    await drawRough(0.32)
    await page.waitForSelector('#perf[data-active="1"]')
    await wait(750)
    const [qx, qy] = await aimGuide('虹光棱晶', [
      [673, 696],
      [710, 675],
      [747, 650],
      [640, 710],
    ])
    // 100% Boomerang throw on click (outbound + return ~0.48s)
    await page.mouse.click((width * qx) / 1920, (height * qy) / 1080)
    await guide('◆◆◇')
    await Promise.all([wait(680), waitFrames(10)])
    // Second boomerang throw on Space (shot mid-flight to inspect physical boomerang arc!)
    await key('Space')
    await Promise.all([wait(160), waitFrames(2)])
    await shot('sim_rift_and_aim')
    await Promise.all([wait(520), waitFrames(8)])
    await guide('◆◇◇')
    await Promise.all([wait(600), waitFrames(8)])
    await aimGuide('星云紫晶', [
      [767, 532],
      [790, 529],
      [814, 529],
      [740, 540],
    ])
    await breakAimed(5, 2)
    await drops(5)
    await Promise.all([wait(800), waitFrames(5)])
    await pointTo('gem', 2, 1)
    await page.keyboard.down('e')
    await page.waitForFunction(
      () => Number(document.querySelector('#journey')?.getAttribute('data-pull')) >= 1,
      null,
      { timeout: 12000 },
    )
    const pullPeak = Number(await status.getAttribute('data-pull'))
    await shot('sim_grapple_light')
    await cleanUpLoot()
    await page.keyboard.up('e')
    const chapter = await save()
    assert.equal(chapter.currentAct, 2)
    assert.equal(chapter.gemCounts.nebula_amethyst, 5)
    console.log(
      'PASS  V2 Phase 1 boomerang click/Space/F, hyper-vortex multi-pull (peak ' + pullPeak + '), first key',
      JSON.stringify(chapter),
    )
    await aim(960, 540)
    await page.keyboard.down('v')
    await page.waitForSelector('#journey[data-inspection="true"]', { timeout: 6000 })
    await wait(860)
    await shot('sim_cradle_inspect')
    await page.mouse.move(width * 0.59, height * 0.5, { steps: 7 })
    await page.keyboard.up('v')
    await page.waitForSelector('#journey[data-inspection="false"]', { timeout: 6000 })
    // Verify persistent Comfort/Seated Mode switch inside collapsible drawer & seated Duck/Hop keys (C / Shift)
    await page.locator('#menu-toggle').click()
    const seatedBtn = page.locator('#seated-toggle')
    assert.equal(await seatedBtn.getAttribute('aria-pressed'), 'false')
    await seatedBtn.click()
    await wait(160)
    assert.equal(await seatedBtn.getAttribute('aria-pressed'), 'true')
    const comfortSaved = await page.evaluate(() => JSON.parse(localStorage.getItem('rift-quarry.comfort.v2')))
    assert.equal(comfortSaved?.seatedMode, true)
    await page.keyboard.down('c')
    await wait(240)
    await page.keyboard.up('c')
    await page.keyboard.down('Shift')
    await wait(240)
    await page.keyboard.up('Shift')
    await shot('sim_seated_mode')
    await seatedBtn.click()
    await wait(160)
    assert.equal(await seatedBtn.getAttribute('aria-pressed'), 'false')
    await page.locator('#menu-toggle').click()
    console.log('PASS  Comfort/Seated Mode toggle, persistence, and seated Duck/Hop')
    await pressView(2)
    await draw(0.147)
    await page.waitForSelector('#journey[data-desk="true"]', { timeout: 8000 })
    await wait(700)
    await shot('sim_desk_drawn')
    await key('d')
    await page.waitForSelector('#journey[data-desk="false"]', { timeout: 6000 })
    await pressView(1)
    await aim(960, 540)
    await key('d')
    await page.waitForSelector('#journey[data-desk="true"]', { timeout: 6000 })
    await wait(660)
    await page.mouse.click(width * 0.5, (height * 835) / 1080)
    await page.waitForSelector('body.night', { state: 'attached', timeout: 6000 })
    assert.ok((await page.locator('#light-label').textContent()).includes('关灯'))
    await shot('sim_night_phase')
    await key('b')
    await page.waitForSelector('body:not(.night)', { state: 'attached', timeout: 6000 })
    assert.ok((await page.locator('#light-label').textContent()).includes('开灯'))
    console.log('PASS  cradle and release, drawn desk, D, Lights On/Off badge and B')
    await pressView(3)
    await draw(0.36)
    await wait(1100)
    await aimGuide('极光海绿晶', [
      [760, 532],
      [700, 520],
      [640, 520],
      [802, 532],
      [700, 440],
      [640, 450],
      [720, 600],
      [860, 520],
    ])
    await key('t')
    await Promise.all([wait(240), waitFrames(3)])
    await shot('sim_floor_shaft')
    await drops(5)
    await Promise.all([wait(900), waitFrames(6)])
    await pointTo('gem', 3, 1)
    await page.mouse.down({ button: 'right' })
    await page.waitForFunction(
      () => Number(document.querySelector('#journey')?.getAttribute('data-pull')) >= 1,
      null,
      { timeout: 12000 },
    )
    await shot('sim_floor_fishing')
    await cleanUpLoot()
    await page.mouse.up({ button: 'right' })
    const tier2 = await save()
    assert.equal(tier2.currentAct, 3)
    assert.equal(tier2.grappleTier, 2)
    assert.equal(tier2.hammerTier, 2)
    assert.equal(tier2.gemCounts.aurora_emerald, 5)
    console.log(
      'PASS  misty shaft, boomerang and hyper-vortex deep fishing, T1 -> T2 upgrade (8-gem vortex)',
      JSON.stringify(tier2),
    )
    await pressView(4)
    await draw(0.342)
    for (let t = 0; t < 40; t++) {
      if ((await targets('bat')).length >= 2 && (await targets('spider')).length >= 2) break
      await wait(450)
    }
    // Turn lights ON ☀ in Starlight Dome so Bat 1's Shadow Shield dispels!
    await key('b')
    await wait(260)
    const bat = await pointTo('bat', undefined, 1)
    console.log('Tracking rendered bat (Day phase dispels shadow_shield)', JSON.stringify(bat))
    await page.keyboard.down('e')
    await wait(350)
    await shot('sim_pulse_fire')
    for (let s = 0; s < 16; s++) {
      if ((await targets('bat')).length < 3) break
      await pointTo('bat', undefined, 1)
      await wait(420)
    }
    await page.keyboard.up('e')
    await shot('sim_ceiling_critters')
    if (Number(await status.getAttribute('data-drops')) > 0) {
      await wait(600)
      const sapphires = await targets('gem', 4)
      if (sapphires.length) await pointTo('gem', 4)
      await page.keyboard.down('e')
      await cleanUpLoot()
      await page.keyboard.up('e')
    }
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem('rift-quarry.adventure.v1'))?.currentAct === 4,
      null,
      { timeout: 12000 },
    )
    const ready = await save()
    assert.deepEqual(ready.keystonesUnlocked, ['nebula_amethyst', 'aurora_emerald', 'star_sapphire'])
    assert.equal(ready.minecartCompleted, false)
    console.log(
      'PASS  starlight dome, Day light dispels shadow_shield, live creature lock, sapphire drops, fourth chapter',
      JSON.stringify(ready),
    )
    await pressView(1)
    await page.keyboard.down('s')
    await wait(950)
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
    await page.waitForSelector('#journey[data-desk="false"]', { timeout: 6000 })
    // Ensure we are in Night phase (twilight_mine) for honey_citrine ricochet test
    const isNightNow = await page.evaluate(() => document.body.classList.contains('night'))
    if (!isNightNow) {
      await key('b')
      await wait(240)
    }
    await key('r')
    await wait(900)
    await aimGuide('晨曦蜜黄晶', [
      [607, 732],
      [580, 745],
      [630, 715],
      [673, 696],
      [710, 675],
      [745, 660],
    ])
    await page.keyboard.down('f')
    await page.waitForFunction(
      () => document.querySelector('#guide')?.textContent?.includes('蓄力满'),
      null,
      { timeout: 15000 },
    )
    await page.keyboard.up('f')
    await Promise.all([wait(320), waitFrames(4)])
    await shot('sim_tier2_fan')
    await drops(10)
    console.log('PASS  0.4s charged armor-piercing boomerang ricochets & breaks two neighbouring nodes in one throw')
    await key('b')
    await wait(300)
    // Launch Act 4 VR Minecart Cathedral rollercoaster directly from Grand Star Gate!
    await page.locator('#launch-cathedral').click()
    await page.waitForSelector('body.cathedral', { state: 'attached', timeout: 12000 })
    await wait(4500)
    await shot('sim_cathedral_ride')
    // Verify comfort speed toggle during ride
    await page.locator('#speed-toggle').click()
    await wait(400)
    assert.ok((await page.locator('#speed-toggle').textContent()).includes('轻柔'))
    await page.locator('#speed-toggle').click()
    await wait(400)
    assert.ok((await page.locator('#speed-toggle').textContent()).includes('标准'))
    // Smash trackside crystals and hold E to magnet-collect & shoot escort bats mid-ride
    await page.keyboard.down('e')
    for (let s = 0; s < 5; s++) {
      await key('Space')
      await wait(900)
    }
    await page.keyboard.up('e')
    await shot('sim_cathedral_action')
    // Wait for the Heart Moonstone Altar finale at the end of the 280m cathedral track
    await page.waitForFunction(
      () => document.querySelector('#guide')?.textContent?.includes('地心月光主晶'),
      null,
      { timeout: 240000 },
    )
    await wait(600)
    await shot('sim_cathedral_altar')
    // Strike the Heart Moonstone Altar twice to unleash the Aurora Finale
    for (let k = 0; k < 8; k++) {
      const txt = await page.locator('#guide').textContent()
      if (txt && txt.includes('已唤醒')) break
      await key('Space')
      await wait(700)
    }
    await wait(700)
    await shot('sim_cathedral_finale')
    // Wait for smooth Starlight Veil return to MR room + permanent 6-Gem Exhibition Stand
    await page.waitForSelector('body:not(.cathedral)', { state: 'attached', timeout: 30000 })
    await page.waitForSelector('#journey[data-desk="true"]', { timeout: 10000 })
    await wait(900)
    await shot('sim_exhibition_6gems')
    const completed = await save()
    assert.equal(completed.minecartCompleted, true)
    assert.ok(completed.gemCounts.heart_moonstone >= 1)
    console.log('PASS  Act 4 VR Minecart Cathedral, Heart Moonstone finale, 6-gem permanent stand', JSON.stringify(completed))
    await key('d')
    await page.waitForSelector('#journey[data-desk="false"]')
    await page.keyboard.down('d')
    await wait(1200)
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
    assert.equal((await save()).minecartCompleted, true)
    await page.locator('#menu-toggle').click()
    await page.locator('#reset').click()
    await page.waitForFunction(() => document.querySelector('#count').textContent === '00')
    assert.equal(await save(), null)
    console.log(
      'PASS  lean, reset view, rejected circle, replacement, reload and reset in disposable profile',
    )
    await checkShowcase()
    await checkLayout()
    await page.close()
    if (!process.env.DESKTOP_ONLY) await checkStereo(browser, base)
  }
} finally {
  await browser.close()
}
