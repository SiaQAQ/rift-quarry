import { expect, it, describe } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import ts from 'typescript'
import * as T from 'three'
import { GEM_IDS, type PortalDescriptor } from '../src/types/contracts'
import { StencilPortalRenderer } from '../src/spatial/StencilPortalRenderer'
import { HandcraftedCelRockShader, brushNoise } from '../src/shaders/HandcraftedCelRockShader'
import { HeroCrystalShader } from '../src/shaders/HeroCrystalShader'
import { glove, hands, hammer, grapple } from '../src/assets/Equipment'
import { triangles } from '../src/assets/Carving'
import { Gems } from '../src/assets/Gems'
import { buildAllRelicMeshes } from '../src/assets/Relics'
import { PrivateGallery } from '../src/assets/PrivateGallery'
import { DiegeticLantern } from '../src/assets/DiegeticLantern'
import { RoomUnboxBench } from '../src/gameplay/RoomUnboxBench'

it('keeps explicit allocations out of the application frame loop and tracked updates', () => {
  const paths: Record<string, string[]> = {
    main: ['setAnimationLoop'],
    'core/WebXRSessionManager': ['update', 'aim', 'project', 'updateSpatialGuide'],
    'core/WorldHintAnchor': ['update'],
    'audio/PentatonicCrystalSynth': [
      'buzz',
      'setController',
      'tone',
      'play',
      'playStrike',
      'playGemCollect',
      'pulseSwing',
      'playChargeReady',
      'playCatch',
      'playParry',
      'playPhaseSwitch',
      'playTideWarning',
      'playDodgeInspire',
      'playArmorBounce',
      'playPeekFound',
      'playPulse',
      'playGrappleCast',
      'playFinaleChord',
      'playPortalOpen',
      'pulseDrawStroke',
      'playSonarPulse',
      'playSonarEcho',
      'playRockShellCrack',
      'playTugTension',
      'playTugRip',
      'playGeodeCrack',
      'playDustBrush',
      'playLanternClick',
      'playThiefEvent',
      'playCompanionChirp',
    ],
    'assets/Equipment': ['cradle'],
    'assets/DiegeticLantern': ['update', 'mountNearPortal', 'hide', 'setLightPhase', 'nudge', 'hitsRay', 'checkHandSlap'],
    'core/PerfBudgetHUD': ['record'],
    'spatial/Stroke': ['add', 'update', 'cancel', 'setGuideTint'],
    'spatial/FreehandCircleRecognizer': ['appendPoint', 'reset', 'classify'],
    'spatial/StencilPortalRenderer': [
      'update',
      'getActiveCavePortal',
      'wallInView',
      'restoreWall',
      'setActiveBiome',
      'setGrandReady',
      'setTideWarning',
      'setLightPhase',
    ],
    'sim/DesktopSimulator': ['update'],
    'sim/Room': ['reserveConsole'],
    'gameplay/BodyMotionDetector': [
      'update',
      'recalibrate',
      'reset',
      'triggerDodgeInspiration',
      'consumeDodgeCrit',
      'snapshot',
      'syncSnap',
    ],
    'gameplay/LightPhaseTide': ['update', 'configure', 'setPhase', 'togglePhase', 'reset', 'triggerFlipNow', 'snapshot', 'syncSnap'],
    'gameplay/RoomUnboxBench': [
      'update',
      'reset',
      'launch',
      'hitsRay',
      'strikeGeode',
      'applyDustBrush',
      'interactWithHand',
      'spawnDustPuff',
      'drawInk',
    ],
    'gameplay/CompanionGuide': ['update', 'reset', 'celebrate', 'hitsRay', 'findStrayGem', 'drawInk'],
    'gameplay/QuarryPlay': [
      'update',
      'connect',
      'updateBeaconCue',
      'applyLightPhase',
      'hitsStarGate',
      'launch',
      'returnWall',
      'loadCavern',
      'triggerSonar',
      'slapLantern',
      'setCathedralActive',
      'spawnThiefNow',
      'onHit',
      'onCatch',
      'onChargeReady',
      'onSonarPulse',
      'onSonarEcho',
      'onRockShellCrack',
      'onTugTensionTick',
      'onThiefEvent',
      'onGeodeBatCaught',
      'onGeodeCrack',
      'onDustStroke',
      'onTreasureBatBurst',
      'onCompanionChirp',
      'onCompanionStarBurst',
      'onPhaseEvent',
      'onCustomThrow',
      'onNodeStruck',
      'onThrowEvent',
      'onShieldBounce',
      'onOrbParried',
      'onOrbDodged',
      'onOrbHitPlayer',
      'onTideWarning',
      'onTideFlip',
      'onDodgeSuccess',
      'shoot',
      'creatureHit',
      'onCollect',
      'message',
    ],
    'gameplay/MinecartTrackController': ['update', 'sampleAt', 'getMaxAbsRollRadians'],
    'gameplay/MinecartAdventure': [
      'update',
      'updateBats',
      'updateRibbon',
      'throwAt',
      'tryStrikeCrystal',
      'tryPulseShot',
      'spawnShot',
      'shatterCrystal',
      'hitMoonstone',
      'syncTrackCrystals',
    ],
    'gameplay/CritterSwarm': [
      'update',
      'updateOrbs',
      'updateStageAExtras',
      'motion',
      'deploy',
      'draw',
      'fire',
      'impact',
      'applyDamage',
      'clear',
      'clearStageAExtras',
      'setCompanionVisual',
      'spawnGeodeTreasureBat',
      'spawnThief',
      'flashStunThief',
      'captureThief',
      'catchGeodeBat',
      'aim',
      'aimThief',
      'aimGeodeBat',
      'setLightPhase',
      'isShieldActive',
      'findParryableOrb',
      'parryOrb',
      'hitCritterDirect',
      'spawnOrb',
    ],
    'gameplay/ResonanceMining': [
      'update',
      'updateSonar',
      'triggerSonar',
      'findBestHiddenTarget',
      'findAimedTugDeposit',
      'markDepositPulled',
      'setDepositTugTension',
      'aimSecretWall',
      'strikeSecretWall',
      'impactSecretWall',
      'spawnRockChips',
      'focus',
      'aim',
      'place',
      'strike',
      'launchFreeFlight',
      'launchCustomFlight',
      'sampleSwing',
      'resetSwing',
      'impactPrimary',
      'impactSecondary',
      'impactTertiary',
      'spawnChips',
      'damage',
      'adjacent',
      'bind',
      'rebindVisuals',
      'setLightPhase',
      'discoverPeekSecret',
      'isNodeActiveInPhase',
      'syncUniforms',
      'refresh',
    ],
    'gameplay/GrapplePulse': [
      'update',
      'aim',
      'scatter',
      'release',
      'surfaceDrops',
      'insideCone',
      'hookTug',
      'updateTug',
      'releaseTug',
      'collectDirect',
    ],
    'gameplay/HarvestEffects': ['update', 'instance', 'inspect', 'star', 'collect', 'launch', 'drawInk'],
    'gameplay/ImpactBatch': ['begin', 'add', 'flush'],
    'gameplay/BoomerangThrow': ['update', 'pose', 'launch', 'reset'],
    'gameplay/MiningAdventureEngine': ['registerGemCollected'],
    'gameplay/MissionDirector': ['update', 'snapshot', 'syncSnap'],
    'assets/DeskBeacon': ['hitsBadge', 'highlight'],
    'assets/PrivateGallery': ['update', 'hitsBadge'],
  }
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts'))
    .map((f) => f.replaceAll('\\', '/').slice(0, -3))
  for (const file of Object.keys(paths)) expect(files).toContain(file)
  for (const file of files) {
    const names = paths[file] ?? []
    const path = 'src/' + file + '.ts'
    const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest)
    const checked: string[] = []
    function inspect(node: ts.Node, registeredCallback = false) {
      if ((ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && !registeredCallback)
        throw Error(path + ' creates a closure inside a tracked frame: ' + node.getText(source))
      if (ts.isNewExpression(node) || ts.isObjectLiteralExpression(node) || ts.isArrayLiteralExpression(node))
        throw Error(path + ' allocates in a frame: ' + node.getText(source))
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const method = node.expression.name.text
        if (
          ([
            'clone',
            'map',
            'flatMap',
            'filter',
            'slice',
            'splice',
            'concat',
            'bind',
            'fromEntries',
            'keys',
            'values',
            'entries',
            'toSpliced',
            'toReversed',
            'toSorted',
          ].includes(method) &&
            // The ore pool's bind method reuses existing vector and uniform arrays.
            !(method === 'bind' && node.expression.expression.getText(source) === 'this.mine')) ||
          (method === 'toArray' && node.arguments.length === 0)
        )
          throw Error(path + ' creates an implicit frame allocation: ' + node.getText(source))
      }
      if (ts.isSpreadElement(node) || ts.isSpreadAssignment(node))
        throw Error(path + ' spreads data in a tracked frame: ' + node.getText(source))
      const callback =
        ts.isPropertyDeclaration(node) ||
        (ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === 'setAnimationLoop')
      ts.forEachChild(node, (child) => inspect(child, callback))
    }
    function visit(node: ts.Node) {
      if (
        (ts.isMethodDeclaration(node) || ts.isFunctionDeclaration(node)) &&
        node.body &&
        node.name?.getText(source) === 'update'
      )
        expect(names, file + ' must cover its frame update').toContain('update')
      if (
        (ts.isPropertyDeclaration(node) || ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) &&
        node.name.getText(source) === 'update' &&
        node.initializer
      )
        inspect(node.initializer, true)
      const name =
        ts.isMethodDeclaration(node) || ts.isFunctionDeclaration(node) || ts.isPropertyDeclaration(node)
          ? (node.name?.getText(source) ?? '')
          : file === 'main' && ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
            ? node.expression.name.text
            : ''
      if (
        names.includes(name) &&
        (!ts.isPropertyDeclaration(node) || (node.initializer && ts.isArrowFunction(node.initializer)))
      ) {
        checked.push(name)
        inspect(node)
      } else ts.forEachChild(node, visit)
    }
    visit(source)
    expect(checked.sort(), path).toEqual(names.sort())
  }
})

const d: PortalDescriptor = {
  id: 'a',
  center: [0.3, 1.2, -2],
  normal: [0, 0, 1],
  biome: 'sunlit_canyon',
  radius: 0.73,
  surfaceKind: 'wall',
  openProgress: 0,
  isGrandStarGate: false,
}
const scene = new T.Scene(),
  portals = new StencilPortalRenderer(scene)
describe('single-pass aperture', () => {
  it('writes ref=1 without depth or color, clips every interior draw and leaves the rim free', () => {
    const [mask, day, night, rim] = portals.root.children
    expect(mask!.renderOrder).toBe(1)
    expect((mask as T.Mesh).material).toMatchObject({
      colorWrite: false,
      depthWrite: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: T.AlwaysStencilFunc,
      stencilZPass: T.ReplaceStencilOp,
    })
    for (const gallery of [day!, night!]) {
      let motes = 0
      gallery.traverse((o) => {
        if (o instanceof T.Group) expect(o.renderOrder).toBe(portals.root.renderOrder)
        if (!(o instanceof T.Mesh || o instanceof T.Points)) return
        expect(o.renderOrder).toBe(2)
        expect(o.material).toMatchObject({
          stencilWrite: true,
          stencilFunc: T.EqualStencilFunc,
          stencilRef: 1,
          stencilZPass: T.KeepStencilOp,
        })
        if (o.material.name === 'SparkleMoteField') {
          motes++
          expect(o.geometry.getAttribute('position').count).toBe(240)
        }
      })
      expect(motes).toBe(1)
    }
    expect(rim!.renderOrder).toBe(3)
    expect((rim as T.Mesh).material).toMatchObject({
      stencilWrite: false,
      transparent: true,
      depthWrite: false,
    })
    for (const side of ['left', 'right'] as const)
      hands(side).root.traverse((o) => expect(o.renderOrder).toBe(3))
  })
  it('reuses one cave, switches biomes, keeps an independent desk marker and closes cleanly', () => {
    portals.openPortal(d)
    const meshes = portals.root.children.slice()
    portals.update(0.15, 1)
    expect(portals.getActiveCavePortal()!.openProgress).toBeGreaterThan(0)
    portals.openPortal({ ...d, surfaceKind: 'desk', id: 'beacon' })
    portals.openPortal({ ...d, id: 'new', center: [1, 1, 0] })
    portals.setActiveBiome('twilight_mine')
    portals.update(1, 2)
    expect(portals.root.children).toEqual(meshes)
    expect(
      portals.root.children.filter((o) => o.isObject3D && o.visible && o instanceof T.Group),
    ).toHaveLength(1)
    expect(portals.getActiveCavePortal()).toMatchObject({
      id: 'new',
      openProgress: 1,
      biome: 'twilight_mine',
    })
    expect(portals.getDeskBeacon()?.id).toBe('beacon')
    portals.closePortal('wall')
    portals.closePortal('desk')
    expect(portals.root.visible).toBe(false)
    expect(portals.getActiveCavePortal()).toBeNull()
    expect(portals.getDeskBeacon()).toBeNull()
  })
})
it('has no inverted hull, outlines, real-time shadow casters or black shading', () => {
  const gallery = new PrivateGallery()
  const lantern = new DiegeticLantern()
  const unbox = new RoomUnboxBench()
  const props = new T.Group().add(
    glove('left'),
    glove('right'),
    hammer(),
    grapple(),
    gallery.root,
    lantern.mesh,
    unbox.shellMesh,
    ...buildAllRelicMeshes(),
  )
  for (const root of [scene, props])
    root.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      expect(o.material.side).not.toBe(T.BackSide)
      expect(o.material.name).not.toMatch(/outline/i)
      expect(o.castShadow).toBe(false)
      const shades = o.geometry.getAttribute('shade')
      if (shades) {
        let lightness = 1
        for (let i = 0; i < shades.count; i++) {
          const r = shades.getX(i),
            g = shades.getY(i),
            b = shades.getZ(i)
          lightness = Math.min(lightness, (Math.min(r, g, b) + Math.max(r, g, b)) / 2)
        }
        expect(lightness).toBeGreaterThanOrEqual(0.16)
      }
    })
  expect(scene.background).toBeNull()
})
it('keeps wrapped gouache bands, vertex occlusion, iris and refracted core math', () => {
  const rock = HandcraftedCelRockShader().fragmentShader
  for (const s of ['0.42+n', '1.42', 'vVertexAO', '0.32,0.44', '0.72,0.84', '3.2', 'uFogColor'])
    expect(rock).toContain(s)
  expect(brushNoise().image).toMatchObject({ width: 256, height: 256 })
  expect(brushNoise().wrapS).toBe(T.RepeatWrapping)
  const gem = HeroCrystalShader().fragmentShader
  expect(gem).toContain('refract(-viewDir,N,0.72)')
  expect(gem).toContain('smoothstep(0.88,0.96,spec)')
})
it.each(GEM_IDS)('builds a distinct cut, five-stone cluster and three flares for %s', (id) => {
  const single = new Gems().single(id).build(),
    group = new Gems().cluster(id).build()
  expect(triangles(group)).toBeLessThanOrEqual(600)
  expect(triangles(group)).toBeGreaterThan(triangles(single))
  expect(group.geometry.getAttribute('kind').getX(0)).toBe(GEM_IDS.indexOf(id))
  const dots = group.children[0] as T.Points
  expect(dots.geometry.getAttribute('position').count).toBe(3)
  expect((dots.material as T.Material).blending).toBe(T.AdditiveBlending)
})
it('keeps matching vertex counts in all three glove poses and limits tool geometry', () => {
  for (const side of ['left', 'right'] as const) {
    const g = glove(side)
    expect(g.morphTargetInfluences).toHaveLength(2)
    for (const attr of g.geometry.morphAttributes.position!)
      expect(attr.count).toBe(g.geometry.getAttribute('position').count)
    expect(triangles(g)).toBeLessThanOrEqual(900)
  }
  expect(triangles(hammer())).toBeLessThanOrEqual(750)
  expect(triangles(grapple())).toBeLessThanOrEqual(850)
})
it('keeps the translucent ring in the 6–9 cm band even on a minimum-size portal', () => {
  for (const radius of [0.14, 0.25, 0.7, 1.35]) {
    portals.openPortal({ ...d, radius, openProgress: 1 })
    const rim = portals.root.children[3] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
    const width = rim.material.uniforms.uWidth!.value * portals.root.scale.x
    expect(width).toBeGreaterThanOrEqual(0.06)
    expect(width).toBeLessThanOrEqual(0.09)
  }
  portals.closePortal('wall')
})
it('uses a translucent lens, a moving single-draw ribbon and a translucent hammer head', () => {
  const [lens, ribbon] = grapple().children as T.Mesh<T.BufferGeometry, T.ShaderMaterial>[]
  const head = hammer().children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
  for (const part of [lens!, ribbon!, head]) {
    expect(part.material.transparent).toBe(true)
    expect(part.material.depthWrite).toBe(false)
  }
  expect(ribbon!.material.forceSinglePass).toBe(true)
  expect(ribbon!.material.vertexShader).toContain('1.9*uTime')
})
