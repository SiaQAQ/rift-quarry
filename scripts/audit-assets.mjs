import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import { createServer } from 'vite'
import assert from 'node:assert/strict'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
const load = (path) => server.ssrLoadModule('/src/' + path + '.ts')
const check = (name, n, max, unit = 'triangles') => {
  assert.ok(Number.isFinite(n) && n <= max, name + ' exceeds ' + max + ' ' + unit + ' (' + n + ')')
  console.log('PASS  ' + name + '  ' + n + ' / ' + max + ' ' + unit)
}
try {
  const hash = createHash('sha256').update(readFileSync('src/types/contracts.ts')).digest('hex').toUpperCase()
  assert.equal(hash, 'D08298EB1D728C47CFC3097B7E3F27DB1F4EF3DAC51D2527E008237493590F3A')
  console.log('PASS  contracts.ts  SHA-256 ' + hash)
  const { PERF_BUDGETS: budget, GEM_IDS } = await load('types/contracts')
  let bytes = 0
  // Only runtime assets count. M0 concept art and acceptance screenshots never ship.
  // Reject unknown containers, including 3D models without a triangle audit.
  for (const root of ['public', 'src', 'dist']) {
    if (!existsSync(root)) continue
    let size = 0
    for (const entry of readdirSync(root, { recursive: true })) {
      const path = join(root, entry),
        stat = statSync(path)
      if (!stat.isFile()) continue
      const ext = extname(entry).toLowerCase()
      if (root === 'src' && ['.ts', '.css'].includes(ext)) continue
      if (root === 'dist' && ['.html', '.js', '.css'].includes(ext)) continue
      assert.equal(ext, '.png', 'Unsupported runtime asset format: ' + path)
      const png = readFileSync(path)
      assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', path)
      assert.equal(png.subarray(12, 16).toString(), 'IHDR', path)
      check(path, Math.max(png.readUInt32BE(16), png.readUInt32BE(20)), budget.MAX_TEXTURE_DIMENSION, 'px')
      size += stat.size
    }
    if (root === 'dist') check('packaged assets', size, budget.MAX_TOTAL_ASSET_BYTES, 'bytes')
    else bytes += size
  }
  check('static source assets (PNG only)', bytes, budget.MAX_TOTAL_ASSET_BYTES, 'bytes')
  const { brushNoise } = await load('shaders/HandcraftedCelRockShader')
  const map = brushNoise().image
  check('tileable brush', Math.max(map.width, map.height), budget.MAX_TEXTURE_DIMENSION, 'px')
  const { triangles } = await load('assets/Carving')
  const { glove, hammer, grapple, hands } = await load('assets/Equipment')
  const { Gems } = await load('assets/Gems')
  const { cavern } = await load('assets/Cavern')
  for (const side of ['left', 'right']) check(side + ' glove', triangles(glove(side)), 900)
  check('hammer', triangles(hammer()), 750)
  check('grapple with ribbon', triangles(grapple()), 850)
  for (const id of GEM_IDS) check(id + ' cluster', triangles(new Gems().cluster(id).build()), 600)
  const { StencilPortalRenderer } = await load('spatial/StencilPortalRenderer')
  const { HarvestEffects } = await load('gameplay/HarvestEffects')
  const { CritterSwarm, BAT_COUNT, SPIDER_COUNT } = await load('gameplay/CritterSwarm')
  const { INK_CAPACITY } = await load('gameplay/ImpactBatch')
  const { Stroke } = await load('spatial/Stroke')
  const { Scene, Mesh, PlaneGeometry } = await import('three')
  const scene = new Scene()
  const portals = new StencilPortalRenderer(scene)
  const left = hands('left'),
    right = hands('right')
  const fx = new HarvestEffects(),
    swarm = new CritterSwarm()
  swarm.root.visible = true
  scene.add(swarm.root)
  check('crystal_bat', triangles(swarm.bats) / BAT_COUNT, 420)
  check('crystal_spider', triangles(swarm.spiders) / SPIDER_COUNT, 420)
  check('full creature wave', swarm.root.children.length, 2, 'instanced draws')
  check('hammer T2', triangles(hammer(2)), 750)
  check('grapple T2', triangles(grapple(false, 2)), 850)
  assert.equal(triangles(fx.wave), INK_CAPACITY * 2)
  assert.equal(swarm.bats.count, BAT_COUNT)
  assert.equal(swarm.spiders.count, SPIDER_COUNT)
  const stroke = new Stroke(scene, portals, () => {})
  const hud = new Mesh(new PlaneGeometry(0.59, 0.188))
  scene.add(left.root, right.root, fx.root, hud)
  stroke.guide.visible = false
  stroke.cursor.visible = true
  // Use the real stroke object, both tools, the entire instance capacity,
  // both waves, every beacon socket and all collectible glints simultaneously.
  stroke.begin(stroke.cursor.position)
  stroke.update(0)
  fx.pool.visible = fx.sparkle.visible = fx.wave.visible = true
  const descriptor = {
    id: 'audit',
    normal: [0, 1, 0],
    center: [0, 1, 0],
    surfaceKind: 'desk',
    biome: 'sunlit_canyon',
    radius: 0.34,
    openProgress: 1,
    isGrandStarGate: false,
  }
  portals.openPortal(descriptor)
  check('A-06 desk beacon including all three keys', triangles(portals.beacon.root), 1600)
  console.log(
    'INFO  full room pool',
    fx.pool.count,
    'instances,',
    triangles(fx.pool),
    'triangles; reticles, arcs, impact stars, fans, absorption and pulses (full shared batch)',
    triangles(fx.wave),
    'triangles',
  )
  for (const biome of ['sunlit_canyon', 'twilight_mine', 'misty_shaft', 'starlight_dome']) {
    const shaft = biome === 'misty_shaft',
      dome = biome === 'starlight_dome'
    check(
      biome + ' including ore and atmosphere',
      triangles(cavern(biome)),
      shaft ? 16000 : dome ? 14500 : 18000,
    )
    portals.openPortal({
      ...descriptor,
      surfaceKind: shaft ? 'floor' : dome ? 'ceiling' : 'wall',
      isGrandStarGate: !shaft && !dome,
      biome,
      normal: shaft ? [0, 1, 0] : dome ? [0, -1, 0] : [0, 0, 1],
      radius: 1,
    })
    const cave = portals.gallery
    assert.equal(cave.name, biome)
    assert.equal(portals.root.children.filter((o) => o.isGroup && o.visible).length, 1)
    let interior = 0
    cave.traverseVisible((o) => {
      if (o.isMesh || o.isPoints) {
        const m = o.material
        assert.equal(m.stencilWrite, true)
        assert.equal(o.renderOrder, 2)
        interior += m.transparent && m.side === 2 && !m.forceSinglePass ? 2 : 1
      }
    })
    check(biome + ' interior including nodes and flares', interior, 5, 'draw calls')
    let maxCalls = 0,
      maxTriangles = 0
    // Holding up a gem folds the launcher. Count both exclusive branches.
    for (const inspect of [false, true]) {
      left.tool.visible = !inspect
      fx.inspection[GEM_IDS.indexOf('star_sapphire')].visible = inspect
      let calls = 0,
        tris = 0
      scene.traverseVisible((o) => {
        if (!o.isMesh && !o.isPoints) return
        const m = o.material
        assert.ok(!Array.isArray(m), 'Unexpected multi-material object')
        assert.equal(o.castShadow, false, 'Realtime shadow caster: ' + o.name)
        assert.notEqual(m.side, 1, 'Inverted hull: ' + m.name)
        const passes = m.transparent && m.side === 2 && !m.forceSinglePass ? 2 : 1
        calls += passes
        if (o.isMesh) tris += passes * trianglesOfMesh(o)
      })
      console.log(
        'INFO ',
        biome,
        inspect ? 'inspection' : 'harvesting',
        calls * 2,
        'draws,',
        tris * 2,
        'triangles',
      )
      maxCalls = Math.max(maxCalls, calls * 2)
      maxTriangles = Math.max(maxTriangles, tris * 2)
    }
    check(biome + ' stereo upper bound', maxCalls, budget.MR_MAX_DRAW_CALLS, 'draw calls')
    check(biome + ' stereo upper bound', maxTriangles, budget.MR_MAX_TRIANGLES)
  }

  // M4 VR Cathedral & A-08 Minecart budget audit.
  const { createCathedralCurve } = await load('gameplay/MinecartTrackController')
  const { buildCrystalCathedral, buildRailTrack, comfortOverlay, minecartCockpit } = await load('assets/Cathedral')
  const curve = createCathedralCurve()
  const cart = minecartCockpit()
  const rails = buildRailTrack(curve)
  check('A-08 explorer minecart + curved rail track', triangles(cart) + triangles(rails), 4500)
  const cathedral = buildCrystalCathedral(curve)
  const vrScene = new Scene()
  const veil = comfortOverlay()
  veil.visible = true
  const vrLeft = hands('left'),
    vrRight = hands('right')
  const vrFx = new HarvestEffects()
  vrFx.pool.visible = vrFx.sparkle.visible = vrFx.wave.visible = true
  const vrSwarm = new CritterSwarm()
  vrSwarm.root.visible = true
  vrSwarm.spiders.visible = false
  vrScene.add(cathedral.root, cart, vrLeft.root, vrRight.root, vrFx.root, vrSwarm.root, veil, hud)
  let vrCalls = 0,
    vrTris = 0
  vrScene.traverseVisible((o) => {
    if (!o.isMesh && !o.isPoints) return
    const m = o.material
    assert.ok(!Array.isArray(m), 'Unexpected multi-material object in VR Cathedral')
    assert.equal(o.castShadow, false, 'Realtime shadow caster in VR: ' + o.name)
    assert.notEqual(m.side, 1, 'Inverted hull in VR: ' + m.name)
    const passes = m.transparent && m.side === 2 && !m.forceSinglePass ? 2 : 1
    vrCalls += passes
    if (o.isMesh) vrTris += passes * trianglesOfMesh(o)
  })
  console.log('INFO  crystal_cathedral VR ride', vrCalls * 2, 'draws,', vrTris * 2, 'triangles')
  check('crystal_cathedral VR stereo upper bound', vrCalls * 2, budget.VR_MAX_DRAW_CALLS, 'draw calls')
  check('crystal_cathedral VR stereo upper bound', vrTris * 2, budget.VR_MAX_TRIANGLES)

  // V2 Phase 1 invariants: separate v2 contract, 4-strand hyper-vortex ribbon, dual-phase & tide uniforms, critter shield attribute.
  const { V2_PHASE1_CONFIG } = await load('types/contracts-v2')
  assert.equal(V2_PHASE1_CONFIG.VORTEX_PULL_LIMIT_T1, 4)
  assert.equal(V2_PHASE1_CONFIG.VORTEX_PULL_LIMIT_T2, 8)
  assert.ok(V2_PHASE1_CONFIG.VORTEX_FLIGHT_T1 >= 0.15 && V2_PHASE1_CONFIG.VORTEX_FLIGHT_T1 <= 0.22)
  assert.ok(V2_PHASE1_CONFIG.VORTEX_FLIGHT_T2 >= 0.15 && V2_PHASE1_CONFIG.VORTEX_FLIGHT_T2 <= 0.22)
  assert.equal(V2_PHASE1_CONFIG.CHARGE_ARMOR_PIERCE_SECONDS, 0.4)
  assert.equal(V2_PHASE1_CONFIG.TIDE_WARNING_SECONDS, 3.0)
  assert.equal(V2_PHASE1_CONFIG.DODGE_INSPIRE_SECONDS, 0.8)
  let vortexRibbon = null
  left.tool.traverse((o) => {
    if (o.isMesh && o.material?.uniforms?.uVortex) vortexRibbon = o
  })
  assert.ok(vortexRibbon, 'Hyper-vortex ribbon mesh with uVortex uniform missing')
  assert.equal(vortexRibbon.material.uniforms.uLinks.value.length, 4, 'Hyper-vortex ribbon must bind 4 link strands')
  assert.ok(swarm.bats.geometry.getAttribute('aShield'), 'Critter bats must carry aShield instanced attribute')
  assert.ok(swarm.spiders.geometry.getAttribute('aShield'), 'Critter spiders must carry aShield instanced attribute')
  let tideRim = null
  portals.root.traverse((o) => {
    if (o.isMesh && o.material?.uniforms?.uTideWarn) tideRim = o
  })
  assert.ok(tideRim, 'Portal rim must expose uTideWarn breathing uniform')
  console.log('PASS  V2 Phase 1 invariants (v2 contracts, 4-strand vortex, dual-phase uniforms, critter aShield, tide rim)')
} finally {
  await server.close()
}

function trianglesOfMesh(o) {
  return (
    ((o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3) *
    (o.isInstancedMesh ? o.count : 1)
  )
}
