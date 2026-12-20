import assert from 'node:assert/strict'

// This adapter only exists in a disposable Playwright page. Supply tracking,
// a wall and two XR views, but let the real app and Three render to WebGL2.
function installTracking(projection) {
  const size = 640,
    focal = 1 / Math.tan((35 * Math.PI) / 180)
  const near = 0.025,
    far = 60
  const projectionMatrix = [
    focal,
    0,
    0,
    0,
    0,
    focal,
    0,
    0,
    0,
    0,
    -(far + near) / (far - near),
    -1,
    0,
    0,
    (-2 * near * far) / (far - near),
    0,
  ]
  const views = [-0.032, 0.032].map((x, i) => ({
    eye: i ? 'right' : 'left',
    projectionMatrix,
    transform: { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 1.52, 0, 1] },
  }))
  const wall = {
    planeSpace: {},
    polygon: [
      { x: -3, z: -2 },
      { x: 3, z: -2 },
      { x: 3, z: 2 },
      { x: -3, z: 2 },
    ],
  }
  const wallInverse = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 1.85, 1.52, 1]
  function controller(handedness, x) {
    const position = { x, y: 1.2, z: -0.62 },
      orientation = { x: 0, y: 0, z: 0, w: 1 }
    return {
      handedness,
      gripSpace: { position, orientation },
      targetRaySpace: { position, orientation },
      gamepad: { buttons: Array.from({ length: 5 }, () => ({ pressed: false })) },
    }
  }
  const left = controller('left', -0.32),
    right = controller('right', 0.32)
  let gl,
    next,
    time,
    trace = null,
    readTarget = null,
    instances = [],
    ice = 0,
    sockets = null,
    starsHeight = 0,
    tip = null,
    ore = null
  const session = Object.assign(new EventTarget(), {
    environmentBlendMode: 'alpha-blend',
    inputSources: [left, right],
    requestReferenceSpace: async (type) => {
      if (type !== 'local-floor') throw Error(type)
      return {}
    },
    updateRenderState() {},
    requestAnimationFrame(callback) {
      next = callback
      return 1
    },
    cancelAnimationFrame() {
      next = null
    },
    async end() {
      session.dispatchEvent(new Event('end'))
    },
  })
  const frame = {
    session,
    detectedPlanes: new Set([wall]),
    getViewerPose: () => ({ views }),
    getPose(space) {
      return { transform: space === wall.planeSpace ? { inverse: { matrix: wallInverse } } : space }
    },
  }
  const signal = (type, source) =>
    session.dispatchEvent(Object.assign(new Event(type), { inputSource: source, frame }))
  Object.defineProperty(navigator, 'xr', {
    value: {
      async requestSession(mode, options) {
        if (mode !== 'immersive-ar' || !options.requiredFeatures.includes('local-floor'))
          throw Error('XR request')
        return session
      },
    },
  })
  window.XRWebGLBinding = undefined
  WebGL2RenderingContext.prototype.makeXRCompatible = async () => {}
  window.XRWebGLLayer = class {
    framebufferWidth = 2 * size
    framebufferHeight = size
    framebuffer = null
    constructor(_session, ctx, options) {
      gl = ctx
      if (!options.alpha || !options.stencil || !options.antialias) throw Error('Missing layer flags')
      for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
        const draw = gl[name].bind(gl)
        gl[name] = (...args) => {
          if (trace) {
            const eye = gl.getParameter(gl.VIEWPORT)[0] === 0 ? 0 : 1
            const stencil = gl.isEnabled(gl.STENCIL_TEST) ? gl.getParameter(gl.STENCIL_FUNC) : 0
            const instanced = name.endsWith('Instanced')
            const count = args[name.startsWith('drawArrays') ? 2 : 1] * (instanced ? args.at(-1) : 1)
            const masks =
              stencil === gl.ALWAYS &&
              gl.getParameter(gl.STENCIL_PASS_DEPTH_PASS) === gl.REPLACE &&
              !gl.getParameter(gl.DEPTH_WRITEMASK) &&
              !gl.getParameter(gl.COLOR_WRITEMASK).some(Boolean)
            const program = gl.getParameter(gl.CURRENT_PROGRAM)
            const rim = gl.getUniformLocation(program, 'uIce')
            const chart = gl.getUniformLocation(program, 'uSlots')
            const link = gl.getUniformLocation(program, 'uLinks[0]')
            const sites = gl.getUniformLocation(program, 'uNodeState[0]')
            if (link) tip = Array.from(gl.getUniform(program, link))
            if (sites && stencil === gl.EQUAL)
              ore = Array.from({ length: 8 }, (_, i) =>
                Array.from(gl.getUniform(program, gl.getUniformLocation(program, 'uNodeState[' + i + ']'))),
              )
            const dust = gl.getUniformLocation(program, 'uPixels')
            if (stencil === gl.EQUAL && dust) starsHeight = gl.getUniform(program, dust)
            if (chart) sockets = Array.from(gl.getUniform(program, chart))
            if (rim) ice = gl.getUniform(program, rim)
            const loot = instanced && gl.getAttribLocation(program, 'aLoot') >= 0
            // Read positions from the actual instance buffer, independent of
            // the game logic. The headset adapter has no access to app state.
            if (loot) {
              if (stencil) throw Error('Room loot unexpectedly stencilled')
              if (!eye) {
                const matrix = gl.getAttribLocation(program, 'instanceMatrix')
                const original = gl.getParameter(gl.ARRAY_BUFFER_BINDING)
                const data = new Float32Array(args.at(-1) * 16)
                gl.bindBuffer(
                  gl.ARRAY_BUFFER,
                  gl.getVertexAttrib(matrix, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING),
                )
                gl.getBufferSubData(gl.ARRAY_BUFFER, 0, data)
                gl.bindBuffer(gl.ARRAY_BUFFER, original)
                for (let j = 12; j < data.length; j += 16) instances.push([data[j], data[j + 1], data[j + 2]])
              }
            }
            const role = masks
              ? 'mask'
              : stencil === gl.EQUAL
                ? 'cave'
                : rim
                  ? 'rim'
                  : loot
                    ? 'loot'
                    : chart
                      ? 'beacon'
                      : gl.getUniformLocation(program, 'uNodeState[0]')
                        ? 'gem'
                        : 'other'
            trace[eye].push({ role, triangles: args[0] === gl.TRIANGLES ? count / 3 : 0 })
          }
          return draw(...args)
        }
      }
    }
    getViewport(v) {
      return { x: v.eye === 'left' ? 0 : size, y: 0, width: size, height: size }
    }
  }
  if (projection)
    window.XRWebGLBinding = class extends window.XRWebGLLayer {
      constructor(session, ctx) {
        super(session, ctx, ctx.getContextAttributes())
      }
      createProjectionLayer(options) {
        if (options.depthFormat !== gl.DEPTH24_STENCIL8) throw Error('Missing projection stencil')
        const texture = gl.createTexture()
        gl.bindTexture(gl.TEXTURE_2D, texture)
        // Deliberately pad the swapchain so the active per-eye viewport,
        // rather than the canvas or texture height, must drive mote size.
        gl.texStorage2D(gl.TEXTURE_2D, 1, options.colorFormat, 2 * size, size + 64)
        gl.bindTexture(gl.TEXTURE_2D, null)
        readTarget = gl.createFramebuffer()
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, readTarget)
        gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
        return { textureWidth: 2 * size, textureHeight: size + 64, ignoreDepthValues: true, texture }
      }
      getViewSubImage(layer, view) {
        return { viewport: this.getViewport(view), colorTexture: layer.texture, depthStencilTexture: null }
      }
    }
  function step(frames = 1) {
    for (let i = 0; i < frames; i++) {
      time = (time ?? performance.now()) + 1000 / 72
      next(time, frame)
    }
  }
  function pointAt(hand, X, Y, Z) {
    const p = hand.targetRaySpace.position
    const x = X - p.x,
      y = Y - p.y,
      z = Z - p.z
    const w = Math.hypot(x, y, z) - z,
      d = Math.hypot(y, x, w)
    hand.targetRaySpace.orientation = { x: y / d, y: -x / d, z: 0, w: w / d }
  }
  function toggle() {
    left.gamepad.buttons[4].pressed = true
    step(3)
    left.gamepad.buttons[4].pressed = false
    step()
  }
  function draw(cx, r, span = 2 * Math.PI) {
    for (let i = 0; i <= 36; i++) {
      const a = (i / 36) * span
      const x = cx + r * Math.cos(a) - 0.32,
        y = 0.32 + r * Math.sin(a),
        z = -1.85 + 0.62
      const w = Math.hypot(x, y, z) - z,
        length = Math.hypot(y, x, w)
      right.targetRaySpace.orientation = { x: y / length, y: -x / length, z: 0, w: w / length }
      if (!i) signal('selectstart', right)
      step()
    }
    signal('selectend', right)
    for (let i = 0; i < 39; i++) step()
  }
  function read() {
    trace = [[], []]
    instances = []
    sockets = null
    tip = null
    ore = null
    step()
    const stats = trace
    trace = null
    const pixels = new Uint8Array(size * 2 * size * 4)
    const saved = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING)
    if (readTarget) gl.bindFramebuffer(gl.READ_FRAMEBUFFER, readTarget)
    gl.readPixels(0, 0, size * 2, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    if (readTarget) gl.bindFramebuffer(gl.READ_FRAMEBUFFER, saved)
    const at = (eye, x, y, c = 3) => pixels[4 * (eye * size + x + y * size * 2) + c]
    const rows = [0, 1].map((eye) => {
      const xs = []
      for (let x = 0; x < size; x++) if (at(eye, x, size / 2) > 190) xs.push(x)
      return {
        first: xs[0],
        last: xs.at(-1),
        center: at(eye, 320, 320),
        left: at(eye, 190, 320),
        outside: at(eye, 32, 320),
      }
    })
    // Horizontal pixel disparity minimizing absolute RGB error at the back
    // of the gallery. A flat image would have the same shift as its rim.
    let min = Infinity,
      shift = 0
    for (let dx = 0; dx <= 23; dx++) {
      let error = 0
      for (let y = 274; y < 366; y += 2)
        for (let x = 265; x < 375; x += 2)
          for (let c = 0; c < 3; c++) error += Math.abs(at(0, x, y, c) - at(1, x - dx, y, c))
      if (error < min) {
        min = error
        shift = dx
      }
    }
    const rimShift = (rows[0].first + rows[0].last - rows[1].first - rows[1].last) / 2
    const jewels = instances.map((pos) => {
      const [x, y, z] = pos
      return {
        pos,
        eyes: views.map((view, e) => {
          const px = Math.floor(((1 + ((x - view.transform.matrix[12]) * focal) / -z) * size) / 2)
          const py = Math.floor(((1 + ((y - 1.52) * focal) / -z) * size) / 2)
          const inside = px >= 0 && px < size && py >= 0 && py < size
          const rgba = inside ? [0, 1, 2, 3].map((c) => at(e, px, py, c)) : []
          const wallX = ((px - size / 2) * 1.85) / ((size / 2) * focal) + view.transform.matrix[12]
          const wallY = ((py - size / 2) * 1.85) / ((size / 2) * focal)
          return { px, py, rgba, wallRadius: Math.hypot(wallX, wallY) }
        }),
      }
    })
    return {
      rows,
      shift,
      rimShift,
      stats,
      jewels,
      ice,
      sockets,
      starsHeight,
      tip,
      ore,
      stencil: gl.getParameter(gl.STENCIL_BITS),
      error: gl.getError(),
    }
  }
  function harvest() {
    toggle()
    step(2)
    pointAt(right, -0.445, 1.538, -2.987)
    signal('squeezestart', right)
    step(3)
    let impact
    for (let i = 0; i < 4; i++) {
      right.gripSpace.position.y += i % 2 === 0 ? 0.016 : -0.016
      step(22)
      if (i === 0) impact = read()
      step(10)
    }
    signal('squeezeend', right)
    step(53)
    const drops = read()
    if (drops.jewels.length !== 5)
      throw Error('Expected five drops after four grip swings: ' + drops.jewels.length)
    left.gripSpace.position.x = -0.585
    left.gripSpace.position.y = 1.46
    left.gripSpace.position.z = -0.74
    const picked = drops.jewels.reduce((a, b) => (a.pos[0] < b.pos[0] ? a : b))
    pointAt(left, ...picked.pos)
    signal('selectstart', left)
    step(20)
    const flying = read()
    signal('selectend', left)
    step(20)
    const collected = read()
    signal('squeezestart', left)
    step(6)
    const inspect = read()
    signal('squeezeend', left)
    left.gripSpace.position.x = -0.32
    left.gripSpace.position.y = 1.2
    left.gripSpace.position.z = -0.62
    // Draw on a horizontal detected plane, then click the physical badge.
    const desk = {
      planeSpace: { inverse: { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -0.89, 1.05, 1] } },
      polygon: wall.polygon,
    }
    frame.detectedPlanes.add(desk)
    for (let i = 0; i <= 36; i++) {
      const a = (i / 36) * Math.PI * 2
      pointAt(right, 0.22 * Math.cos(a), 0.89, -1.05 + 0.22 * Math.sin(a))
      if (!i) signal('selectstart', right)
      step()
    }
    signal('selectend', right)
    step(3)
    const deskView = read()
    pointAt(right, 0, 0.922, -0.844)
    signal('selectstart', right)
    step()
    signal('selectend', right)
    const switched = read()
    // Keep the just-launched wave, chips, uncollected gems and desk on
    // screen while the user starts a second stroke before the tool retracts.
    pointAt(right, -0.445, 1.538, -2.987)
    signal('squeezestart', right)
    step(3)
    right.gripSpace.position.y += 0.016
    step(22)
    signal('squeezeend', right)
    pointAt(right, 0.34, 1.86, -1.85)
    signal('selectstart', right)
    step()
    pointAt(right, 0.39, 1.89, -1.85)
    const overlap = read()
    signal('selectend', right)
    return { impact, drops, flying, collected, inspect, deskView, switched, overlap }
  }
  window.stereoTest = {
    ready: () => !!next,
    step,
    draw,
    read,
    toggle,
    harvest,
    exit: () => session.end(),
  }
}

export async function checkStereo(browser, base) {
  for (const projection of [false, true]) await checkLayer(browser, base, projection)
}

async function checkLayer(browser, base, projection) {
  const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 640 } })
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
  console.log('Stereo test:', projection ? 'XRProjectionLayer' : 'XRWebGLLayer')
  await page.addInitScript(installTracking, projection)
  await page.goto(base, { waitUntil: 'networkidle' })
  await page.locator('#enter').click()
  await page.waitForFunction(() => window.stereoTest.ready(), null, { timeout: 5000 })
  const samples = await page.evaluate(() => {
    const test = window.stereoTest
    test.step()
    test.step()
    test.draw(0, 0.64)
    const day = test.read()
    test.toggle()
    const night = test.read()
    test.draw(-0.52, 0.23, 0.88)
    const rejected = test.read()
    test.draw(-0.52, 0.23)
    return { day, night, rejected, replaced: test.read() }
  })
  const { PERF_BUDGETS: budget } = await page.evaluate(() =>
    import('/src/types/contracts.ts').then(({ PERF_BUDGETS }) => ({ PERF_BUDGETS })),
  )
  for (const [name, sample] of Object.entries(samples)) {
    const { stats, rows, rimShift, shift } = sample
    const calls = stats.flat().length,
      triangles = stats.flat().reduce((sum, d) => sum + d.triangles, 0)
    console.log('Simulated XR', name, JSON.stringify({ calls, triangles, rows, rimShift, shift }))
    assert.equal(sample.error, 0)
    assert.equal(sample.ice, name === 'day' ? 0 : 1)
    assert.equal(sample.starsHeight, 640)
    assert.ok(sample.stencil >= 8)
    assert.ok(calls <= budget.MR_MAX_DRAW_CALLS && triangles <= budget.MR_MAX_TRIANGLES)
    for (const eye of stats) {
      const draws = eye.map((d) => d.role)
      assert.equal(draws.filter((s) => s === 'mask').length, 1)
      assert.ok(draws.indexOf('mask') < draws.indexOf('cave'))
      assert.ok(draws.indexOf('rim') > draws.lastIndexOf('cave'))
    }
    for (const row of rows) {
      assert.equal(row.outside, 0)
      assert.equal(row.center, name === 'replaced' ? 0 : 255)
      assert.equal(row.left, 255)
    }
    if (name !== 'replaced') {
      assert.ok(Math.abs(rimShift - 15.81) < 2)
      assert.ok(shift > 0 && shift < rimShift - 2)
    }
  }
  await page.waitForSelector('#perf[data-active="1"][data-ok="true"]')
  assert.equal(
    Number(await page.locator('#perf b').nth(1).textContent()),
    samples.replaced.stats.flat().length,
  )
  const action = await page.evaluate(() => {
    const test = window.stereoTest
    test.draw(0, 0.64)
    return test.harvest()
  })
  for (const [name, sample] of Object.entries(action)) {
    const calls = sample.stats.flat().length
    const triangles = sample.stats.flat().reduce((s, d) => s + d.triangles, 0)
    console.log(
      'XR action',
      name,
      calls,
      triangles,
      'instances',
      sample.jewels.length,
      'sockets',
      sample.sockets,
      'ice',
      sample.ice,
    )
    assert.equal(sample.error, 0)
    assert.ok(calls <= budget.MR_MAX_DRAW_CALLS && triangles <= budget.MR_MAX_TRIANGLES)
    for (const eye of sample.stats) {
      assert.equal(eye.filter((x) => x.role === 'mask').length, 1)
      assert.equal(eye.filter((x) => x.role === 'loot').length, 1)
    }
  }
  assert.equal(action.impact.jewels.length, 3)
  assert.ok(action.impact.ore[2][0] > 0 && action.impact.ore[2][1] > 0)
  assert.equal(action.drops.ore[2][2], 0)
  assert.equal(action.drops.ore.filter((s) => s[2] === 1).length, 7)
  assert.equal(action.overlap.jewels.length, 7)
  assert.deepEqual(action.overlap.sockets, [1, 0, 0])
  assert.equal(action.collected.jewels.length, 4)
  assert.equal(action.inspect.ice, 0)
  assert.ok(action.inspect.stats.every((eye) => eye.some((x) => x.role === 'gem')))
  assert.deepEqual(action.deskView.sockets, [1, 0, 0])
  assert.equal(action.switched.ice, 1)
  const moving = action.flying.jewels.reduce((a, b) => (a.pos[2] > b.pos[2] ? a : b))
  assert.deepEqual(action.flying.tip, [...moving.pos, 1])
  console.log('Flying amethyst GPU sample', JSON.stringify(moving))
  for (const eye of moving.eyes) {
    assert.ok(eye.wallRadius > 0.72)
    assert.equal(eye.rgba[3], 255)
    assert.ok(eye.rgba[2] > eye.rgba[1])
  }
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('rift-quarry.adventure.v1')))
  assert.equal(saved.gemCounts.nebula_amethyst, 1)
  assert.equal(saved.currentAct, 2)
  console.log('PASS  grip motion, drop, two-eye unclipped pickup, palm, desk, badge, X and saved chapter')
  await page.evaluate(() => window.stereoTest.exit())
  await page.waitForSelector('#perf[data-active="0"]')
  assert.deepEqual(errors, [])
  await page.close()
  console.log('PASS  simulated WebXR, real WebGL2 stereo, clipping and depth disparity, replacement, exit')
}
