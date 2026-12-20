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
  const { Stroke } = await load('spatial/Stroke')
  const { Scene, Mesh, PlaneGeometry } = await import('three')
  const scene = new Scene()
  const portals = new StencilPortalRenderer(scene)
  const left = hands('left'),
    right = hands('right')
  const fx = new HarvestEffects()
  const stroke = new Stroke(scene, portals, () => {})
  const hud = new Mesh(new PlaneGeometry(0.39, 0.124))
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
    'triangles; both shockwaves',
    triangles(fx.wave),
    'triangles',
  )
  for (const biome of ['sunlit_canyon', 'twilight_mine']) {
    check(biome + ' including ore and atmosphere', triangles(cavern(biome)), 18000)
    portals.openPortal({ ...descriptor, surfaceKind: 'wall', biome, normal: [0, 0, 1], radius: 1 })
    const cave = portals.gallery
    let interior = 0
    cave.traverseVisible((o) => {
      if (o.isMesh || o.isPoints) interior++
    })
    check(biome + ' interior including eight nodes and flares', interior, 5, 'draw calls')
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
} finally {
  await server.close()
}

function trianglesOfMesh(o) {
  return (
    ((o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3) *
    (o.isInstancedMesh ? o.count : 1)
  )
}
