import { describe, expect, it, vi } from 'vitest'
import * as T from 'three'
import { V3_STAGE_A_CONFIG } from '../src/types/contracts-v2'
import { StencilPortalRenderer } from '../src/spatial/StencilPortalRenderer'
import { QuarryPlay } from '../src/gameplay/QuarryPlay'
import { hands } from '../src/assets/Equipment'
import { DiegeticLantern } from '../src/assets/DiegeticLantern'
import { RoomUnboxBench } from '../src/gameplay/RoomUnboxBench'
import { sonarAlpha, sonarRadius } from '../src/shaders/HandcraftedCelRockShader'

function aim(target: T.Vector3, origin = new T.Vector3(0, 1.48, 0.8)) {
  return new T.Ray(origin.clone(), target.clone().sub(origin).normalize())
}

function setupWallGame(biome: 'sunlit_canyon' | 'twilight_mine' = 'sunlit_canyon') {
  const scene = new T.Scene()
  const portals = new StencilPortalRenderer(scene)
  const game = new QuarryPlay(scene, portals)
  const left = hands('left')
  const right = hands('right')
  const cam = new T.PerspectiveCamera(60, 16 / 9, 0.05, 50)
  cam.position.set(0, 1.48, 0.8)
  cam.lookAt(0, 1.48, -1.5)
  cam.updateMatrixWorld(true)
  left.root.position.set(-0.28, 1.24, 0.35)
  right.root.position.set(0.28, 1.24, 0.35)

  portals.openPortal({
    id: 'stage-a-wall',
    biome,
    surfaceKind: 'wall',
    center: [0, 1.48, -0.85],
    normal: [0, 0, 1],
    radius: 0.92,
    openProgress: 1,
    isGrandStarGate: false,
  })
  game.opened('wall', cam.position)
  const r = aim(game.mine.center, cam.position)
  game.update(0.016, 0.1, left, right, r, r, false, false, false, 0, cam)
  return { scene, portals, game, left, right, cam }
}

describe('V3 Stage A · Tactile Treasure Hunt Vertical Slice', () => {
  it('1. CompanionGuide demonstrates opening circle, guides buried sites/unbox/lantern, backflips on pet, and fetches stray gems with 0 extra DCs', () => {
    const scene = new T.Scene()
    const portals = new StencilPortalRenderer(scene)
    const game = new QuarryPlay(scene, portals)
    const left = hands('left')
    const right = hands('right')
    const cam = new T.PerspectiveCamera()
    cam.position.set(0, 1.5, 0.8)
    cam.updateMatrixWorld(true)
    left.root.position.set(-0.28, 1.25, 0.4)
    right.root.position.set(0.28, 1.25, 0.4)

    // Before portal opens: Companion draws glowing dashed circle in front of player (demo_circle)
    for (let i = 0; i < 8; i++) {
      game.update(0.03, i * 0.03, left, right, null, null, false, false, false, 0, cam)
    }
    expect(game.companion.state).toBe('demo_circle')
    expect(game.swarm.bats.count).toBe(1) // Packed live instance inside shared bats InstancedMesh -> 0 extra DrawCalls!
    expect(game.swarm.root.children.length).toBe(2)
    expect(game.guidance(true).headline).toBe('○ 画圈开洞')

    // Petting the companion with right hand triggers happy 360° backflip + chirp!
    const chirpSpy = vi.spyOn(game.feedback, 'playCompanionChirp')
    right.root.position.copy(game.companion.position)
    game.update(0.02, 0.5, left, right, null, aim(game.companion.position, cam.position), false, false, false, 0, cam)
    expect(game.companion.state).toBe('happy_pet')
    expect(chirpSpy).toHaveBeenCalledWith('happy')

    // Advance past celebration & open wall portal -> guides toward buried deposit / cracked secret wall
    right.root.position.set(0.32, 1.25, 0.4)
    for (let i = 0; i < 80; i++) {
      game.update(0.02, 0.6 + i * 0.02, left, right, null, null, false, false, false, 0, cam)
    }
    portals.openPortal({
      id: 'w',
      biome: 'sunlit_canyon',
      surfaceKind: 'wall',
      center: [0, 1.5, -0.85],
      normal: [0, 0, 1],
      radius: 0.9,
      openProgress: 1,
      isGrandStarGate: false,
    })
    game.opened('wall', cam.position)
    game.update(0.02, 2.5, left, right, null, null, false, false, false, 0, cam)
    expect(game.companion.state).toBe('guide_buried')

    // Spawn an old stray loose gem -> Companion flies to fetch it and delivers directly to left hand!
    const beforeTotal = game.inventory
    game.mine.grapple.scatter('prism_quartz', new T.Vector3(0, 1.2, -0.3), game.mine.center, game.mine.normal, 0.6, 1)
    const stray = game.mine.grapple.loot.find((g) => g.active)!
    stray.age = 6.0
    stray.flight = 0.5
    stray.position.set(0.15, 1.2, 0.1)
    stray.home.copy(stray.position)
    for (let i = 0; i < 160; i++) {
      game.update(0.03, 2.6 + i * 0.03, left, right, null, null, false, false, false, 0, cam)
    }
    expect(game.inventory).toBeGreaterThan(beforeTotal)
  })

  it('2. Pure-shader Sonar wave reveals buried sites & secret wall for 3.5s, Hit-Stop triggers, and Secret Wall shatters open', () => {
    const { game, left, right, cam } = setupWallGame('sunlit_canyon')
    const sonarSpy = vi.spyOn(game.feedback, 'playSonarPulse')
    const echoSpy = vi.spyOn(game.feedback, 'playSonarEcho')

    // Verify short-tap left trigger (< 0.22s) triggers Sonar wave cleanly!
    const emptyRay = aim(new T.Vector3(0, 1.8, -0.9), cam.position)
    game.update(0.04, 0.2, left, right, emptyRay, emptyRay, true, false, false, 0, cam)
    game.update(0.04, 0.24, left, right, emptyRay, emptyRay, true, false, false, 0, cam)
    game.update(0.04, 0.28, left, right, emptyRay, emptyRay, false, false, false, 0, cam)

    expect(sonarSpy).toHaveBeenCalledTimes(1)
    expect(game.mine.sonarActive).toBe(true)
    expect(sonarAlpha.value).toBeGreaterThan(0.5)

    // Step frames so the pure-shader spherical wave sweeps across cave walls & buried nodes
    for (let i = 0; i < 70; i++) {
      game.update(0.02, 0.32 + i * 0.02, left, right, emptyRay, emptyRay, false, false, false, 0, cam)
    }
    expect(sonarRadius.value).toBeGreaterThan(1.8)
    expect(echoSpy).toHaveBeenCalled()
    expect(game.mine.secretSonarTimer).toBeGreaterThan(1.5)
    expect(game.mine.nodes.some((n) => n.buriedDeposit !== 'none' && n.sonarTimer > 1.5)).toBe(true)

    // Smash the Breakable Cracked Secret Wall -> Hit-Stop + collapses into loosened hidden alcove!
    expect(game.mine.secretActive).toBe(true)
    expect(game.mine.secretBroken).toBe(false)
    const wallRay = aim(game.mine.secretWorld, cam.position)
    expect(game.mine.aimSecretWall(wallRay)).toBe(true)
    expect(game.manual(wallRay, false, true, true)).toBe(true)
    let sawHitStop = false
    for (let i = 0; i < 55; i++) {
      game.update(0.016, 2.0 + i * 0.016, left, right, wallRay, wallRay, false, false, false, 0, cam)
      if (game.mine.hitStopTimer > 0) sawHitStop = true
    }
    expect(sawHitStop).toBe(true)
    expect(game.mine.secretBroken).toBe(true)
    expect(game.mine.secretTugState).toBe('loosened')
  })

  it('3. Left-hand Tug-of-War hooks loosened buried deposits & rips free on VR wrist pull-back >= 0.16m or Comfort/Desktop hold', () => {
    const { game, left, right, cam } = setupWallGame('sunlit_canyon')
    // Crack buried Geode node (slot 5 is day_only + buriedDeposit='geode')
    const buriedIdx = game.mine.nodes.findIndex((n) => n.buriedDeposit === 'geode' && game.mine.isNodeActiveInPhase(n))
    expect(buriedIdx).toBeGreaterThanOrEqual(0)
    const node = game.mine.nodes[buriedIdx]!
    const ray = aim(node.world, cam.position)
    expect(game.manual(ray, false, true, true)).toBe(true)
    for (let i = 0; i < 65; i++) {
      game.update(0.016, 0.2 + i * 0.016, left, right, ray, ray, false, false, false, 0, cam)
    }
    expect(node.tugState).toBe('loosened')
    expect(node.buriedCrust).toBeCloseTo(0.42, 2)

    // Hook with left trigger and physically pull left VR hand backward by >= 0.18m!
    left.root.position.set(-0.22, 1.32, 0.35)
    game.update(0.02, 1.5, left, right, ray, ray, true, false, false, 0, cam, 0, null, false)
    expect(game.mine.grapple.tugHooked).toBe(true)
    expect(game.mine.grapple.tugKind).toBe('node')

    // Pull wrist backward along +Z toward player body (>= 0.16m)
    left.root.position.set(-0.22, 1.32, 0.56)
    game.update(0.02, 1.52, left, right, ray, ray, true, false, false, 0, cam, 0, null, false)
    expect(game.mine.grapple.tugHooked).toBe(false)
    expect(node.tugState).toBe('pulled')
    expect(game.unbox.active).toBe(true)
    expect(game.unbox.kind).toBe('geode')
    // Left tool folds mutually exclusively while unboxing in living room -> keeps MR <= 50 DrawCalls!
    game.update(0.02, 1.54, left, right, ray, ray, false, false, false, 0, cam, 0, null, false)
    expect(left.tool.visible).toBe(false)
  })

  it('4. RoomUnboxBench supports 2-hit Geode cracking (mineral, relic, and 10% Golden Treasure Bat gem rain) + Dusty Relic uDust brushing', () => {
    const { game, left, right, cam } = setupWallGame('sunlit_canyon')
    const from = new T.Vector3(0, 1.4, -1.2)

    // Case A: Geode -> Mineral (roll 0.25 < 0.70)
    const totalBefore = game.inventory
    game.launchUnboxFromTug('geode', from, 0.25)
    expect(game.unbox.active).toBe(true)
    expect(game.unbox.outcomeKind).toBe('mineral')
    for (let i = 0; i < 40; i++) game.update(0.02, 0.2 + i * 0.02, left, right, null, null, false, false, false, 0, cam)
    expect(game.unbox.phase).toBe('geode_intact')
    expect(game.companion.state).toBe('guide_unbox')

    // Hit 1 cracks top shell & triggers Hit-Stop
    const geodeRay = aim(game.unbox.position, cam.position)
    expect(game.manual(geodeRay, false)).toBe(true)
    expect(game.unbox.phase).toBe('geode_cracked')
    expect(game.unbox.hitStopTimer).toBeCloseTo(V3_STAGE_A_CONFIG.HIT_STOP_SHELL_SECONDS, 3)

    // Wait past strike cooldown & Hit 2 shatters lower shell awarding mineral!
    for (let i = 0; i < 20; i++) game.update(0.02, 1.2 + i * 0.02, left, right, null, null, false, false, false, 0, cam)
    expect(game.manual(geodeRay, false)).toBe(true)
    expect(game.unbox.phase).toBe('revealed')
    expect(game.inventory).toBe(totalBefore + 1)

    // Case B: Geode -> 10% Easter Egg Golden Treasure Bat (roll 0.95 >= 0.90) -> catch for gem rain!
    game.unbox.reset()
    game.launchUnboxFromTug('geode', from, 0.95)
    for (let i = 0; i < 40; i++) game.update(0.02, 2.0 + i * 0.02, left, right, null, null, false, false, false, 0, cam)
    expect(game.unbox.strikeGeode()).toBe(true)
    for (let i = 0; i < 20; i++) game.update(0.02, 2.9 + i * 0.02, left, right, null, null, false, false, false, 0, cam)
    expect(game.unbox.strikeGeode()).toBe(true)
    expect(game.swarm.geodeBat.active).toBe(true)
    const dropsBeforeBat = game.available
    const batRay = aim(game.swarm.geodeBat.position, cam.position)
    expect(game.manual(batRay, false)).toBe(true)
    expect(game.swarm.geodeBat.active).toBe(false)
    expect(game.available).toBeGreaterThan(dropsBeforeBat)

    // Case C: Dusty Ancient Relic -> brushing sweeps uDust from 1.0 to 0.0 and unlocks 3D relic!
    const relicsBefore = game.collection.getSummary().relicsDiscovered
    game.launchUnboxFromTug('dusty_relic', from)
    for (let i = 0; i < 40; i++) game.update(0.02, 4.0 + i * 0.02, left, right, null, null, false, false, false, 0, cam)
    expect(game.unbox.phase).toBe('dusty_brushing')
    expect(game.unbox.dustLevel).toBe(1)
    const brushSpy = vi.spyOn(game.feedback, 'playDustBrush')
    for (let s = 0; s < 4; s++) game.unbox.applyDustBrush(0.28)
    expect(game.unbox.dustLevel).toBe(0)
    expect(game.unbox.phase).toBe('revealed')
    expect(brushSpy).toHaveBeenCalled()
    expect(game.collection.getSummary().relicsDiscovered).toBeGreaterThan(relicsBefore)
  })

  it('5. DiegeticLantern toggles Day/Night via slap/ray & flashes/stuns Night Thief Critter for 3s rescue + bonus loot', () => {
    const { game, left, right, cam } = setupWallGame('twilight_mine')
    expect(game.lightPhase).toBe('night')
    expect(game.lantern.mesh.visible).toBe(true)
    expect(game.lantern.phase).toBe('night')

    // Drop a loose non-keystone gem on the floor in Night phase -> spawn Light-Shy Thief Critter!
    game.mine.grapple.scatter('prism_quartz', new T.Vector3(0, 1.0, -0.4), game.mine.center, game.mine.normal, 0.5, 2)
    expect(game.spawnThiefNow()).toBe(true)
    expect(game.swarm.thief.state).toBe('sneaking')

    // Companion notices active Thief and flies to bump the Physical 3D Lantern!
    game.update(0.02, 0.3, left, right, null, null, false, false, false, 0, cam)
    expect(game.companion.state).toBe('guide_lantern')
    expect(game.swarm.spiders.count).toBe(1) // Packed live instance inside shared spiders InstancedMesh -> 0 extra DCs!
    expect(game.swarm.root.children.length).toBe(2)

    // Player clicks/slaps the Physical 3D Lantern -> switches ON ☀ and instantly stuns the Thief for 3.0s!
    const lanternRay = aim(game.lantern.bulbWorld, cam.position)
    expect(game.lantern.hitsRay(lanternRay)).toBe(true)
    const clickSpy = vi.spyOn(game.feedback, 'playLanternClick')
    expect(game.manual(lanternRay, false)).toBe(true)
    expect(game.lightPhase).toBe('day')
    expect(clickSpy).toHaveBeenCalledWith('day')
    expect(game.swarm.thief.state).toBe('stunned')
    expect(game.swarm.thief.stunTimer).toBeCloseTo(V3_STAGE_A_CONFIG.THIEF_STUN_SECONDS, 2)

    // Left-hand Tug-of-War hooks the stunned Thief and yanks to rescue gem + burst bonus stash!
    const dropsBeforeCapture = game.available
    const thiefRay = aim(game.swarm.thief.position, cam.position)
    left.root.position.set(-0.22, 1.3, 0.35)
    game.update(0.02, 0.5, left, right, thiefRay, thiefRay, true, false, false, 0, cam, 0, null, false)
    expect(game.mine.grapple.tugHooked).toBe(true)
    expect(game.mine.grapple.tugKind).toBe('thief')
    left.root.position.set(-0.22, 1.3, 0.58) // Pull back >= 0.16m
    game.update(0.02, 0.52, left, right, thiefRay, thiefRay, true, false, false, 0, cam, 0, null, false)
    expect(game.swarm.thief.state).toBe('hidden')
    expect(game.available).toBeGreaterThan(dropsBeforeCapture)

    // Sanity check standalone DiegeticLantern & RoomUnboxBench geometry invariants
    const standaloneLantern = new DiegeticLantern()
    const standaloneBench = new RoomUnboxBench()
    expect(standaloneLantern.mesh.castShadow).toBe(false)
    expect(standaloneBench.shellMesh.castShadow).toBe(false)
  })
})
