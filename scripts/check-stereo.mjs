import assert from 'node:assert/strict'
import { PERF_BUDGETS as budget } from '../src/types/contracts.ts'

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
    links = [],
    hammerGlow = 0,
    lensGlow = 0,
    ore = null,
    grand = 0,
    hammer = null,
    panel = null,
    creatures = [],
    ink = [],
    pose = 'wall',
    tipMatrix = null,
    matTier = 0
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
            if (link) {
              links = [0, 1, 2, 3].map((i) =>
                Array.from(gl.getUniform(program, gl.getUniformLocation(program, 'uLinks[' + i + ']'))),
              )
              tip = links[0]
            }
            if (sites && stencil === gl.EQUAL)
              ore = Array.from({ length: 8 }, (_, i) =>
                Array.from(gl.getUniform(program, gl.getUniformLocation(program, 'uNodeState[' + i + ']'))),
              )
            const dust = gl.getUniformLocation(program, 'uPixels')
            if (stencil === gl.EQUAL && dust) starsHeight = gl.getUniform(program, dust)
            if (chart) sockets = Array.from(gl.getUniform(program, chart))
            if (rim) ice = gl.getUniform(program, rim)
            const matrixForDraw = () => {
              const loc = gl.getUniformLocation(program, 'modelViewMatrix')
              if (!loc) {
                const world = gl.getUniformLocation(program, 'modelMatrix')
                return world ? Array.from(gl.getUniform(program, world)) : null
              }
              const modelView = gl.getUniform(program, loc),
                cam = views[eye].transform.matrix
              // Recover a world matrix without relying on the application scene.
              return Array.from({ length: 16 }, (_, i) => {
                let sum = 0
                for (let j = 0; j < 4; j++) sum += cam[(i % 4) + 4 * j] * modelView[j + 4 * Math.floor(i / 4)]
                return sum
              })
            }
            const creature = instanced && gl.getAttribLocation(program, 'aMood') >= 0
            const batch = gl.getAttribLocation(program, 'aPaint') >= 0
            const hud = !!gl.getUniformLocation(program, 'map') && count === 6 && !stencil
            if (hud && eye === 0) panel = matrixForDraw()
            const crystal = gl.getUniformLocation(program, 'uCrystal')
            if (crystal && gl.getUniform(program, crystal) < 0 && eye === 0)
              lensGlow = gl.getUniform(program, gl.getUniformLocation(program, 'uStrike'))
            if (crystal && gl.getUniform(program, crystal) > 0 && eye === 0) {
              hammerGlow = gl.getUniform(program, gl.getUniformLocation(program, 'uStrike'))
              tipMatrix = matrixForDraw()
              matTier = gl.getUniform(program, crystal)
              if (tipMatrix)
                hammer = [0, 1, 2].map(
                  (i) => tipMatrix[i + 4] * 0.212 - tipMatrix[i + 8] * 0.123 + tipMatrix[i + 12],
                )
            }
            if (rim) grand = gl.getUniform(program, gl.getUniformLocation(program, 'uGrand'))
            if (batch) {
              if (stencil) throw Error('Room effects unexpectedly stencilled')
              if (!eye) {
                const slot = gl.getAttribLocation(program, 'aPaint')
                const original = gl.getParameter(gl.ARRAY_BUFFER_BINDING)
                const data = new Float32Array((count / 6) * 16)
                gl.bindBuffer(
                  gl.ARRAY_BUFFER,
                  gl.getVertexAttrib(slot, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING),
                )
                gl.getBufferSubData(gl.ARRAY_BUFFER, 0, data)
                gl.bindBuffer(gl.ARRAY_BUFFER, original)
                for (let i = 0; i < data.length; i += 16) ink.push(data[i])
              }
            }
            const loot = instanced && gl.getAttribLocation(program, 'aLoot') >= 0
            // Read positions from the actual instance buffer, independent of
            // the game logic. The headset adapter has no access to app state.
            if (loot || creature) {
              if (stencil) throw Error('Room loot or creatures unexpectedly stencilled')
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
                for (let j = 12; j < data.length; j += 16)
                  (creature ? creatures : instances).push([data[j], data[j + 1], data[j + 2]])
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
                    : creature
                      ? 'critter'
                      : batch
                        ? 'ink'
                        : hud
                          ? 'hud'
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
      if (!i) signal('squeezestart', right)
      step()
    }
    signal('squeezeend', right)
    for (let i = 0; i < 39; i++) step()
  }
  function read() {
    trace = [[], []]
    instances = []
    creatures = []
    ink = []
    panel = hammer = tipMatrix = null
    matTier = 0
    sockets = null
    tip = null
    links = []
    hammerGlow = lensGlow = 0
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
        right: at(eye, 550, 320),
        outside: at(eye, 4, 320),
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
    const project = (pos) => {
      const [x, y, z] = pos
      return {
        pos,
        eyes: views.map((view, e) => {
          const m = view.transform.matrix
          const component = (i) => m[i] * (x - m[12]) + m[i + 1] * (y - m[13]) + m[i + 2] * (z - m[14])
          const px = Math.floor(((1 + (component(0) * focal) / -component(8)) * size) / 2)
          const py = Math.floor(((1 + (component(4) * focal) / -component(8)) * size) / 2)
          const inside = px >= 0 && px < size && py >= 0 && py < size
          const rgba = inside ? [0, 1, 2, 3].map((c) => at(e, px, py, c)) : []
          const wallX = ((px - size / 2) * 1.85) / ((size / 2) * focal) + view.transform.matrix[12]
          const wallY = ((py - size / 2) * 1.85) / ((size / 2) * focal)
          const domeScale = (2.47 - 1.52) / (y - 1.52)
          const domeR = Math.hypot(m[12] + (x - m[12]) * domeScale, z * domeScale + 0.46)
          return { px, py, rgba, wallRadius: Math.hypot(wallX, wallY), domeR }
        }),
      }
    }
    const jewels = instances.map(project)
    return {
      pose,
      creatures: creatures.map(project),
      ink,
      panel,
      grand,
      hammer,
      matTier,
      links,
      tipMatrix,
      hammerGlow,
      lensGlow,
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
    pointAt(right, -0.683, 1.547, -3.591)
    step(2)
    let impact
    // 1 normal boomerang throw (1 dmg: 4->3) + 2 Perfect Catch chain throws (2+2 dmg: 3->1->0 -> 5 drops!)
    for (let i = 0; i < 3; i++) {
      signal('selectstart', right)
      step(2)
      right.gripSpace.position.z -= 0.009
      step(20)
      if (i === 0) impact = read()
      signal('selectend', right)
      step(22)
    }
    right.gripSpace.position.z = -0.62
    step(53)
    const drops = read()
    if (drops.jewels.length !== 5)
      throw Error('Expected five drops after three boomerang throws: ' + drops.jewels.length)
    left.gripSpace.position.x = -0.585
    left.gripSpace.position.y = 1.46
    left.gripSpace.position.z = -0.74
    const picked = drops.jewels.reduce((a, b) => (a.pos[0] < b.pos[0] ? a : b))
    pointAt(left, ...picked.pos)
    signal('selectstart', left)
    step(10)
    const flying = read()
    signal('selectend', left)
    step(28)
    const collected = read()
    signal('squeezestart', left)
    step(6)
    const inspect = read()
    signal('squeezeend', left)
    left.gripSpace.position.x = -0.32
    left.gripSpace.position.y = 1.2
    left.gripSpace.position.z = -0.62
    // Draw a waist-height open-air desk circle (no room plane needed), then click the physical badge.
    for (let i = 0; i <= 36; i++) {
      const a = (i / 36) * Math.PI * 2
      pointAt(right, 0.22 * Math.cos(a), 0.96, -1.05 + 0.22 * Math.sin(a))
      if (!i) signal('squeezestart', right)
      step()
    }
    signal('squeezeend', right)
    step(3)
    const deskView = read()
    pointAt(right, 0, 1.006, -0.768)
    signal('selectstart', right)
    step()
    signal('selectend', right)
    const switched = read()
    // After flipping to Night 🌙 via the physical badge, throw at freshly unlocked Slot 3 (night_only)
    // while keeping chips, uncollected gems and desk on screen when starting a new stroke.
    pointAt(right, 0.69, 1.87, -4.15)
    step(2)
    signal('selectstart', right)
    step(3)
    right.gripSpace.position.z -= 0.009
    step(24)
    signal('selectend', right)
    pointAt(right, 0.34, 1.86, -1.85)
    signal('squeezestart', right)
    step()
    pointAt(right, 0.39, 1.89, -1.85)
    const overlap = read()
    signal('squeezeend', right)
    return { impact, drops, flying, collected, inspect, deskView, switched, overlap }
  }
  function view(pitch = 0, yaw = 0) {
    const s = Math.sin(yaw),
      c = Math.cos(yaw),
      u = Math.sin(pitch),
      v = Math.cos(pitch)
    views.forEach((entry, i) => {
      const x = i ? 0.032 : -0.032
      entry.transform.matrix = [c, 0, -s, 0, s * u, v, c * u, 0, s * v, -u, c * v, 0, x * c, 1.52, -s * x, 1]
    })
  }
  function tag() {
    const initial = read().panel
    view(0, -0.415)
    step(9)
    const direct = read().panel
    view(0, -0.98)
    step(4)
    const drifting = read().panel
    step(165)
    const settled = read().panel
    view(0, -1.35)
    step(8)
    const glance = read().panel
    view()
    step(164)
    return { initial, direct, drifting, settled, glance }
  }
  function move(hand, x, y, z) {
    Object.assign(hand.gripSpace.position, { x, y, z })
  }
  function horizontal(ceiling) {
    const y = ceiling ? 2.47 : 0.04,
      z = ceiling ? -0.46 : -0.47
    pose = ceiling ? 'dome' : 'shaft'
    view(Math.atan2(y - 1.52, -z))
    move(left, -0.83, 1.3, -0.29)
    move(right, 0.33, 1.29, -0.47)
    step(6)
    for (let i = 0; i <= 36; i++) {
      const a = (i / 36) * 2 * Math.PI
      pointAt(right, 0.64 * Math.cos(a), y, z + 0.64 * Math.sin(a))
      if (i === 0) signal('squeezestart', right)
      step()
    }
    signal('squeezeend', right)
    move(right, 1.1, 1.2, -0.44)
    pointAt(right, 2, 1.4, -1.6)
    step(ceiling ? 31 : 41)
    return read()
  }
  function fish() {
    const shaft = horizontal(false)
    move(right, 0.16, 1.18, -0.34)
    pointAt(right, -0.676, -0.801, -0.623)
    step(2)
    const locked = read()
    signal('selectstart', right)
    step(2)
    right.gripSpace.position.y -= 0.036
    step(11)
    const throwing = read()
    signal('selectend', right)
    step(26)
    const returning = read()
    step(98)
    const drops = read()
    const catchable = drops.jewels.filter((g) => g.pos[1] < 0.08)
    if (catchable.length !== 5)
      throw Error(
        'Incorrect shaft loot ' +
          JSON.stringify({
            jewels: drops.jewels.map((x) => x.pos),
            locked: locked.ore,
            stats: shaft.stats,
            ink: throwing.ink,
          }),
      )
    const target = catchable.at(-1)
    move(left, -0.28, 1.13, -0.31)
    pointAt(left, ...target.pos)
    signal('selectstart', left)
    step(8)
    const rising = read()
    signal('selectend', left)
    step(14)
    const upgraded = read()
    return { shaft, locked, throwing, returning, drops, rising, upgraded }
  }
  async function combat() {
    const dome = horizontal(true)
    step(134)
    const room = read()
    const victim = room.creatures.find(
      (x) => x.pos[1] < 2.38 && x.eyes.every((p) => p.rgba.length && p.domeR > 0.72),
    )
    if (!victim) throw Error('Missing bats ' + JSON.stringify(room.creatures))
    move(left, -0.18, 1.57, -0.27)
    pointAt(left, ...victim.pos)
    signal('selectstart', left)
    step(6)
    const shooting = read()
    step(14)
    const again = read()
    step(12)
    signal('selectend', left)
    const burst = read()
    step(69)
    const rewards = read()
    const fresh = rewards.jewels.filter((g) => g.pos[1] > 1.6 && g.pos[2] > -1.35)
    if (fresh.length !== 5)
      throw Error(
        'Incorrect rewards ' +
          JSON.stringify({
            shooting: shooting.ink,
            again: again.ink,
            targets: room.creatures,
            loot: rewards.jewels.map((g) => g.pos),
          }),
      )
    pointAt(left, ...fresh[0].pos)
    signal('selectstart', left)
    step(8)
    const tether = read()
    signal('selectend', left)
    step(81)
    // Let the same queued storage/beacon task run between frames as on a
    // real event loop, before sampling the three GPU socket uniforms.
    await Promise.resolve()
    pose = 'gate'
    view()
    move(left, -0.32, 1.2, -0.62)
    move(right, 0.32, 1.2, -0.62)
    step(52)
    const gate = read()
    return { dome, room, shooting, again, burst, rewards, tether, gate }
  }
  function fan() {
    // A held trigger and a single forward stroke, using the restored wall.
    const target = [-0.832, 1.068, -2.335]
    move(right, 0.32, 1.2, -0.62)
    pointAt(right, ...target)
    step(15)
    signal('selectstart', right)
    step(39)
    const charged = read()
    right.gripSpace.position.z -= 0.009
    step(25)
    signal('selectend', right)
    const fanHit = read()
    step(67)
    const split = read()
    move(left, -0.26, 1.23, -0.27)
    // Point at the most tightly grouped visible set of drops, using only
    // positions read back from the two-eye instance stream.
    const p = left.gripSpace.position
    const candidates = split.jewels.filter((g) => g.pos[2] < -0.8)
    const rays = candidates.map(({ pos: [x, y, z] }) => {
      const v = [x - p.x, y - p.y, z - p.z],
        m = Math.hypot(...v)
      return v.map((t) => t / m)
    })
    let index = -1,
      best = 0
    rays.forEach(([x, y, z], i) => {
      const count = rays.filter(([u, v, w]) => x * u + y * v + z * w > Math.cos((18 * Math.PI) / 180)).length
      if (count > best) {
        best = count
        index = i
      }
    })
    if (best < 3) throw Error('No three gems in the pull cone')
    pointAt(left, ...candidates[index].pos)
    signal('selectstart', left)
    step(6)
    const bundle = read()
    signal('selectend', left)
    step(26)
    const intake = read()
    return { charged, fanHit, split, bundle, intake }
  }
  window.stereoTest = {
    tag,
    fish,
    combat,
    fan,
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
  const layers =
    process.env.STEREO_LAYER === 'webgl'
      ? [false]
      : process.env.STEREO_LAYER === 'projection'
        ? [true]
        : [false, true]
  for (const projection of layers) await checkLayer(browser, base, projection)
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
  await page.goto(base, { waitUntil: 'networkidle', timeout: 60000 })
  if (process.env.STEREO_VERTICAL_ONLY) {
    await page.evaluate(() => {
      localStorage.setItem(
        'rift-quarry.adventure.v1',
        JSON.stringify({
          version: 1,
          currentAct: 2,
          hammerTier: 1,
          grappleTier: 1,
          gemCounts: {
            prism_quartz: 0,
            honey_citrine: 0,
            nebula_amethyst: 4,
            aurora_emerald: 0,
            star_sapphire: 0,
            heart_moonstone: 0,
          },
          keystonesUnlocked: ['nebula_amethyst'],
          minecartCompleted: false,
          comfortSpeed: 'standard',
        }),
      )
    })
    await page.reload({ waitUntil: 'networkidle', timeout: 60000 })
  }
  await page.locator('#enter').click()
  await page.waitForFunction(() => window.stereoTest.ready(), null, { timeout: 5000 })
  const gap = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
  if (process.env.STEREO_VERTICAL_ONLY) {
    await page.evaluate(() => {
      const test = window.stereoTest
      test.step()
      test.step()
      test.draw(0, 0.64)
      test.toggle()
    })
  } else {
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
        if (name !== 'replaced') assert.equal(row.outside, 0)
        assert.equal(row.right, name === 'replaced' ? 0 : 255)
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
    assert.equal(action.impact.jewels.length, 6)
    assert.ok(action.impact.ore[2][0] > 0 && action.impact.ore[2][1] > 0)
    assert.equal(action.drops.ore[2][2], 0)
    assert.equal(action.drops.ore.filter((s) => s[2] === 1).length, 7)
    const pulledT1 = 5 - action.collected.jewels.length
    assert.ok(pulledT1 >= 1 && pulledT1 <= 4, 'Expected T1 vortex to collect 1..4 gems: ' + pulledT1)
    assert.equal(action.overlap.jewels.length, action.collected.jewels.length + 6)
    assert.deepEqual(action.overlap.sockets, [1, 0, 0])
    assert.equal(action.inspect.ice, 0)
    assert.ok(action.inspect.stats.every((eye) => eye.some((x) => x.role === 'gem')))
    assert.deepEqual(action.deskView.sockets, [1, 0, 0])
    assert.equal(action.switched.ice, 1)
    assert.equal(action.flying.tip[3], 1)
    const gapPos = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
    const moving = action.flying.jewels.find((g) => gapPos(g.pos, action.flying.tip.slice(0, 3)) < 0.0001)
    assert.ok(moving, 'Expected vortex tip to match a flying amethyst instance')
    console.log('Flying amethyst GPU sample', JSON.stringify(moving), 'T1 pulled', pulledT1)
    for (const eye of moving.eyes) {
      assert.equal(eye.rgba[3], 255)
      assert.ok(eye.rgba[2] > eye.rgba[1])
    }
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('rift-quarry.adventure.v1')))
    assert.equal(saved.gemCounts.nebula_amethyst, pulledT1)
    assert.equal(saved.currentAct, 2)
    console.log(
      'PASS  right grip draw, right trigger boomerang throw, drop, hyper-vortex unclipped pickup, palm, desk, badge, X and saved chapter',
    )
    if (!process.env.STEREO_SKIP_TAG) {
      const tag = await page.evaluate(() => window.stereoTest.tag())
      const entries = Object.entries(tag).map(([name, value]) => [name, value?.slice(12, 15)])
      console.log('XR world HUD coordinates', JSON.stringify(Object.fromEntries(entries)))
      assert.ok(tag.initial && tag.direct && tag.drifting && tag.settled && tag.glance)
      assert.ok(gap(tag.initial, tag.direct) < 0.00001)
      assert.ok(gap(tag.initial, tag.drifting) > 0.005 && gap(tag.initial, tag.drifting) < 0.36)
      assert.ok(gap(tag.initial, tag.settled) > 0.6 && gap(tag.settled, tag.glance) < 0.00001)
      console.log('PASS  world-stable HUD, direct reading, smooth turn outside dead zone, stop and second glance')
    }
  }
  const vertical = await page.evaluate(() => window.stereoTest.fish())
  const battle = await page.evaluate(() => window.stereoTest.combat())
  const upgrade = await page.evaluate(() => window.stereoTest.fan())
  for (const [name, sample] of Object.entries({ ...vertical, ...battle, ...upgrade })) {
    const calls = sample.stats.flat().length,
      triangles = sample.stats.flat().reduce((s, d) => s + d.triangles, 0)
    console.log(
      'XR vertical',
      name,
      JSON.stringify({
        calls,
        triangles,
        creatures: sample.creatures.length,
        drops: sample.jewels.length,
        ink: sample.ink,
        tier: sample.matTier,
        ice: sample.ice,
        grand: sample.grand,
        rimShift: ['shaft', 'dome'].includes(name) ? sample.rimShift : undefined,
        disparity: sample.shift,
        rows: ['shaft', 'dome'].includes(name) ? sample.rows : undefined,
      }),
    )
    assert.equal(sample.error, 0)
    assert.ok(calls <= budget.MR_MAX_DRAW_CALLS && triangles <= budget.MR_MAX_TRIANGLES)
  }
  for (const sample of [vertical.shaft, battle.dome]) {
    assert.ok(sample.stencil >= 8)
    assert.equal(sample.starsHeight, 640)
    for (const eye of sample.stats) {
      const draws = eye.map((d) => d.role)
      assert.equal(draws.filter((role) => role === 'mask').length, 1)
      assert.equal(draws.filter((role) => role === 'cave').length, 5)
      assert.ok(draws.indexOf('mask') < draws.indexOf('cave'))
      assert.ok(draws.indexOf('rim') > draws.lastIndexOf('cave'))
    }
    for (const row of sample.rows) {
      if (row.first > 40 && row.last < 600) assert.equal(row.outside, 0)
      assert.equal(row.center, 255)
      assert.equal(row.left, 255)
    }
    const distance = sample === vertical.shaft ? Math.hypot(1.52 - 0.04, 0.47) : Math.hypot(2.47 - 1.52, 0.46)
    const expected = (320 * 0.064) / Math.tan((35 * Math.PI) / 180) / distance
    const rimVisible = sample.rows.every((row) => row.first > 0 && row.last < 639)
    if (rimVisible) {
      assert.ok(Math.abs(sample.rimShift - expected) < 3.5)
      assert.ok(sample.shift > 0 && sample.shift < sample.rimShift - 3)
    } else {
      assert.ok(sample.shift > 0)
    }
  }
  assert.equal(vertical.shaft.ice, 0)
  assert.equal(vertical.locked.ore[0][3], 3)
  assert.ok(vertical.locked.ink.includes(0) && vertical.locked.ink.includes(9))
  assert.ok(vertical.throwing.ink.includes(6) && vertical.throwing.ink.includes(10))
  assert.ok(vertical.throwing.hammer[1] < vertical.locked.hammer[1] - 0.28)
  assert.ok(vertical.returning.ink.includes(5))
  assert.equal(vertical.drops.ore[0][2], 0)
  assert.equal(vertical.drops.jewels.filter((g) => g.pos[1] < 0.08).length, 5)
  assert.equal(vertical.rising.tip[3], 1)
  assert.equal(vertical.upgraded.matTier, 2)
  assert.ok(vertical.upgraded.ink.includes(7))
  assert.equal(battle.dome.ice, 1)
  assert.equal(battle.room.creatures.length, 4)
  const bat = battle.room.creatures.find((x) => x.pos[1] < 2.38 && x.eyes.every((p) => p.domeR > 0.72))
  assert.ok(bat)
  for (const eye of bat.eyes) {
    assert.ok(eye.rgba[3] > 245)
    assert.ok(eye.rgba[2] > eye.rgba[1] || eye.rgba[0] > 170)
  }
  for (const eye of battle.room.stats) assert.equal(eye.filter((x) => x.role === 'critter').length, 2)
  assert.ok(
    battle.shooting.ink.includes(2) && battle.shooting.ink.includes(8) && battle.shooting.ink.includes(11),
  )
  assert.ok(battle.again.ink.includes(12) && battle.again.ink.includes(8))
  assert.equal(battle.burst.creatures.length, 3)
  assert.equal(battle.rewards.jewels.length, battle.room.jewels.length + 5)
  assert.ok(battle.rewards.jewels.every((g) => g.pos[1] < 2.47))
  assert.equal(battle.gate.grand, 1)
  if (!process.env.STEREO_VERTICAL_ONLY) assert.deepEqual(battle.gate.sockets, [1, 1, 1])
  // The head's local -Z axis must coincide with the controller target ray,
  // even though the simulated grip quaternion stays at identity.
  const transform = upgrade.charged.tipMatrix
  const forward = transform.slice(8, 11).map((x) => -x),
    aim = [-0.832 - 0.32, 1.068 - 1.2, -2.335 + 0.62]
  const dot = forward.reduce((sum, v, i) => sum + v * aim[i], 0) / Math.hypot(...forward) / Math.hypot(...aim)
  assert.ok(dot > 0.99999)
  assert.ok(upgrade.charged.hammerGlow > 0.5)
  assert.ok(upgrade.fanHit.ink.includes(4))
  assert.equal(upgrade.fanHit.ink.filter((x) => x === 5).length, 2)
  assert.equal(upgrade.split.ore.filter((s) => s[2] === 0).length, 2)
  assert.equal(upgrade.split.jewels.length, battle.gate.jewels.length + 10)
  const activeLinks = upgrade.bundle.links.filter((link) => link[3] === 1)
  assert.ok(activeLinks.length >= 3 && activeLinks.length <= 4, 'Expected 3..4 active vortex strands')
  for (const link of activeLinks)
    assert.ok(upgrade.bundle.jewels.some((g) => gap(g.pos, link.slice(0, 3)) < 0.00001))
  const pulledT2 = upgrade.split.jewels.length - upgrade.intake.jewels.length
  assert.ok(pulledT2 >= 3 && pulledT2 <= 8, 'Expected T2 vortex to collect 3..8 gems: ' + pulledT2)
  assert.ok(upgrade.intake.ink.includes(7) && upgrade.intake.lensGlow > 0)
  console.log(
    'PASS  GPU hammer forward dot',
    dot,
    '0.4s charged ricochet, two breaks, ' + activeLinks.length + ' vortex strands, ' + pulledT2 + ' gems absorbed and crystal pulse',
  )
  const final = await page.evaluate(() => JSON.parse(localStorage.getItem('rift-quarry.adventure.v1')))
  assert.equal(final.currentAct, 4)
  assert.equal(final.minecartCompleted, false)
  assert.deepEqual(final.keystonesUnlocked, ['nebula_amethyst', 'aurora_emerald', 'star_sapphire'])
  console.log('Bat outside aperture in both eyes', JSON.stringify(bat))
  console.log(
    'PASS  floor and ceiling stencil, stereo disparity, return throw, fishing, weapon upgrade, pulse bursts, unobstructed creatures and three-key gate',
  )
  console.log('XR save', JSON.stringify(final))
  await page.evaluate(() => window.stereoTest.exit())
  await page.waitForSelector('#perf[data-active="0"]')
  assert.deepEqual(errors, [])
  await page.close()
  console.log('PASS  simulated WebXR, real WebGL2 stereo, clipping and depth disparity, replacement, exit')
}
