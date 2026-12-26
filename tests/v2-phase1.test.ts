import * as T from 'three'
import { describe, expect, it, vi } from 'vitest'
import { ResonanceMining, CHARGE_SECONDS, LIGHT_FLICK_SPEED } from '../src/gameplay/ResonanceMining'
import { GrapplePulse } from '../src/gameplay/GrapplePulse'
import { BodyMotionDetector } from '../src/gameplay/BodyMotionDetector'
import { LightPhaseTide } from '../src/gameplay/LightPhaseTide'
import { CritterSwarm } from '../src/gameplay/CritterSwarm'
import { QuarryPlay } from '../src/gameplay/QuarryPlay'
import { MinecartAdventure } from '../src/gameplay/MinecartAdventure'
import { StencilPortalRenderer } from '../src/spatial/StencilPortalRenderer'
import { nodePhases, nodeStates } from '../src/shaders/HeroCrystalShader'
import { hands } from '../src/assets/Equipment'
import { COMFORT_STORAGE_KEY_V2, V2_PHASE1_CONFIG } from '../src/types/contracts-v2'

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const frame = new T.Matrix4().makeTranslation(0, 1.4, -1.2)
const aim = (to: T.Vector3, from = v(0, 1.4, 0.2)) => new T.Ray(from.clone(), to.clone().sub(from).normalize())

describe('V2 Phase 1 · Right-hand 100% release-to-throw boomerang', () => {
  it('ignores empty free-hand swings without trigger and launches on light forward, diagonal, and downward flicks', () => {
    for (const dir of [v(0, 0, -0.011), v(0.007, -0.008, -0.006), v(0, -0.011, -0.002)]) {
      const mine = new ResonanceMining()
      mine.bind([{ gemId: 'prism_quartz', center: [0, 0, -0.6], height: 0.45 }], nodeStates(), frame, false, nodePhases())
      const ray = aim(mine.nodes[0]!.world)
      const head = ray.at(0.14, v())
      // Empty hand chop without holding right trigger MUST NOT trigger!
      expect(mine.sampleSwing(0.016, ray, head, false)).toBe(false)
      expect(mine.sampleSwing(0.016, ray, head.clone().add(v(0, -0.03, -0.02)), false)).toBe(false)
      expect(mine.flight.active).toBe(false)

      // Hold right trigger to grip, then light flick (~0.68 m/s >= 0.48 m/s threshold) launches physical boomerang!
      expect(mine.sampleSwing(0.016, ray, head, true)).toBe(false)
      expect(mine.gripping).toBe(true)
      expect(dir.length() / 0.016).toBeGreaterThanOrEqual(LIGHT_FLICK_SPEED)
      expect(mine.sampleSwing(0.016, ray, head.clone().add(dir), true)).toBe(true)
      expect(mine.flight.active).toBe(true)
    }
  })

  it('builds 0.4s golden armor-piercing charge, triggers 2-hit physical ricochet, and awards perfect catch chains', () => {
    const mine = new ResonanceMining()
    const onChargeReady = vi.fn()
    const onCatch = vi.fn()
    mine.onChargeReady = onChargeReady
    mine.onCatch = onCatch
    mine.bind(
      [
        { gemId: 'prism_quartz', center: [-0.14, 0, -0.6], height: 0.42 },
        { gemId: 'honey_citrine', center: [0.16, 0, -0.6], height: 0.42 },
      ],
      nodeStates(),
      frame,
      false,
      nodePhases(),
    )
    const ray = aim(mine.nodes[0]!.world)
    const head = ray.at(0.14, v())

    // Hold trigger ~0.4s -> charge reaches 1.0 even on T1!
    const steps = Math.ceil(CHARGE_SECONDS / 0.016) + 2
    for (let i = 0; i < steps; i++) mine.sampleSwing(0.016, ray, head, true)
    expect(mine.charge).toBe(1)
    expect(onChargeReady).toHaveBeenCalledTimes(1)

    // Light flick releases Charged Armor-Piercing Boomerang with 2-hit Ricochet!
    expect(mine.sampleSwing(0.016, ray, head.clone().add(v(0, 0, -0.012)), true)).toBe(true)
    expect(mine.flight.active).toBe(true)
    expect(mine.flight.charged).toBe(true)
    expect(mine.flight.hasRicochet).toBe(true)

    // Advance to primary impact: primary ore shatters, secondary not yet hit!
    mine.update(mine.flight.outbound + 0.005, head)
    expect(mine.nodes[0]!.fractured).toBe(true)
    expect(mine.nodes[1]!.hp).toBe(3)

    // Advance to ricochet bounce impact: secondary ore takes ricochet hit!
    mine.update(mine.flight.ricochetDuration + 0.005, head)
    expect(mine.nodes[1]!.hp).toBeLessThan(3)

    // Advance until boomerang returns into hand -> Perfect Catch window opens!
    mine.update(mine.flight.returnDuration + 0.05, head)
    expect(mine.flight.active).toBe(false)
    expect(onCatch).toHaveBeenCalledTimes(1)
    expect(mine.perfectCatchTimer).toBeGreaterThan(0.3)

    // Throwing immediately inside Perfect Catch window increments catchChain and speeds up flight!
    const ray2 = aim(mine.nodes[1]!.world)
    expect(mine.strike(ray2, head, 1, true, false)).toBe(true)
    expect(mine.flight.perfectCatch).toBe(true)
    expect(mine.catchChain).toBe(1)
  })
})

describe('V2 Phase 1 · Left-hand hyper-speed magnetic vortex', () => {
  it.each([
    [1, V2_PHASE1_CONFIG.VORTEX_PULL_LIMIT_T1, V2_PHASE1_CONFIG.VORTEX_FLIGHT_T1],
    [2, V2_PHASE1_CONFIG.VORTEX_PULL_LIMIT_T2, V2_PHASE1_CONFIG.VORTEX_FLIGHT_T2],
  ] as const)('pulls %s gems at tier %s within 0.15-0.22s with near-hand secondary acceleration', (tier, limit, flightDur) => {
    expect(flightDur).toBeGreaterThanOrEqual(0.15)
    expect(flightDur).toBeLessThanOrEqual(0.22)
    const g = new GrapplePulse()
    const collected: number[] = []
    g.onCollect = (_id, chain) => collected.push(chain)
    const origin = v(0, 1.3, 1.8)
    const ray = new T.Ray(origin, v(0, 0, -1))
    g.scatter('prism_quartz', v(0, 1.3, -0.5), v(0, 1.3, 0), v(0, 0, 1), 0.45, 10)
    for (let i = 0; i < 60; i++) g.update(1 / 60, ray, origin, false, tier)

    // Holding left trigger grabs up to limit (4 at T1, 8 at T2) immediately!
    g.update(0.01, ray, origin, true, tier)
    expect(g.pulling).toBe(limit)

    // Check near-hand secondary acceleration on lane 0 gem (first half vs second half travel distance).
    const first = g.links[0]!
    const startDist = first.from.distanceTo(origin)
    g.update(flightDur * 0.5 - 0.01, ray, origin, true, tier)
    const midDist = first.position.distanceTo(origin)
    const firstHalfTravel = startDist - midDist
    // At t=0.5, progress p < 0.42 so more than half the remaining distance rockets in during the second half!
    expect(firstHalfTravel).toBeLessThan(startDist * 0.5)

    // All 10 scattered gems finish streaming in rapidly!
    for (let i = 0; i < 60 && g.activeCount > 0; i++) g.update(1 / 60, ray, origin, true, tier)
    expect(g.activeCount).toBe(0)
    expect(collected).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  })
})

describe('V2 Phase 1 · Dual-phase ores, critter shields, orb parry, and timed light/dark tide', () => {
  it('enforces day_only, night_only, dual_shell (melt in day -> shatter in night), and tide_flash ore rules', () => {
    const mine = new ResonanceMining()
    const events: string[] = []
    mine.onPhaseEvent = (kind) => events.push(kind)
    mine.bind(
      [
        { gemId: 'prism_quartz', center: [-0.45, 0, -0.7], height: 0.4, phaseTrait: 'day_only' },
        { gemId: 'honey_citrine', center: [-0.15, 0, -0.7], height: 0.4, phaseTrait: 'night_only' },
        { gemId: 'honey_citrine', center: [0.15, 0, -0.7], height: 0.4, phaseTrait: 'dual_shell' },
        { gemId: 'aurora_emerald', center: [0.45, 0, -0.7], height: 0.4, phaseTrait: 'tide_flash' },
      ],
      nodeStates(),
      frame,
      false,
      nodePhases(),
    )
    const head = v(0, 1.4, 0.2)
    const throwAt = (idx: number) => {
      const r = aim(mine.nodes[idx]!.world, head)
      expect(mine.strike(r, head, idx, true, false)).toBe(true)
      mine.update(0.8, head)
      mine.update(0.6, head)
    }

    // In Day ☀: day_only takes damage; night_only bounces; tide_flash dormant bounces!
    mine.setLightPhase('day', false)
    throwAt(0)
    expect(mine.nodes[0]!.hp).toBe(2)
    throwAt(1)
    expect(mine.nodes[1]!.hp).toBe(3)
    expect(events).toContain('need_night')
    throwAt(3)
    expect(mine.nodes[3]!.hp).toBe(4)
    expect(events).toContain('need_tide')

    // Dual-shell: in Day ☀ first throw melts the frost shell; second normal throw in Day warns to turn off lights!
    expect(mine.nodes[2]!.shellIntact).toBe(true)
    throwAt(2)
    expect(mine.nodes[2]!.shellIntact).toBe(false)
    expect(events).toContain('shell_melted')
    throwAt(2)
    expect(mine.nodes[2]!.fractured).toBe(false)
    expect(events).toContain('need_night_core')

    // Switch to Night 🌙 + Tide Flash active: night_only breaks, melted dual_shell core shatters in 1 throw, tide_flash vulnerable!
    mine.setLightPhase('night', true)
    throwAt(1)
    expect(mine.nodes[1]!.hp).toBe(2)
    throwAt(2)
    expect(mine.nodes[2]!.fractured).toBe(true)
    throwAt(3)
    expect(mine.nodes[3]!.hp).toBeLessThan(4)
  })

  it('runs timed 3s pre-tide warning ticks and flips light phase with 10s tide flash window', () => {
    const tide = new LightPhaseTide()
    const warnings: number[] = []
    const flips: string[] = []
    tide.onWarningTick = (s) => warnings.push(s)
    tide.onFlip = (p) => flips.push(p)
    tide.configure(true, 'day', 5)

    for (let i = 0; i < 60; i++) tide.update(0.1) // 6.0s elapsed
    expect(warnings).toEqual([3, 2, 1])
    expect(flips).toEqual(['night'])
    expect(tide.currentPhase).toBe('night')
    expect(tide.isFlashActive).toBe(true)
  })

  it('enforces critter shadow_shield / flare_shell phase mechanics and allows hammer parry to KO shielded critters', () => {
    const swarm = new CritterSwarm()
    const g = new GrapplePulse()
    const eye = v(0, 1.5, 0)
    const muzzle = v(-0.2, 1.35, -0.3)
    const bounces: string[] = []
    const parried = vi.fn()
    swarm.onShieldBounce = (_c, shield) => bounces.push(shield)
    swarm.onOrbParried = parried

    swarm.deploy(eye, v(0, 2.7, -0.5), v(0, -1, 0), 0.7)
    for (let i = 0; i < 120; i++) swarm.update(0.016, eye, null, false, 2, muzzle, g)

    const shadowBat = swarm.stock[1]!
    const flareSpider = swarm.stock[3]!
    expect(shadowBat.shield).toBe('shadow_shield')
    expect(flareSpider.shield).toBe('flare_shell')

    // In Night 🌙: shadowBat is shielded, flareSpider is vulnerable.
    swarm.setLightPhase('night')
    expect(swarm.isShieldActive(shadowBat)).toBe(true)
    expect(swarm.isShieldActive(flareSpider)).toBe(false)
    expect(swarm.hitCritterDirect(shadowBat, g, 1, false)).toBe(false)
    expect(bounces).toContain('shadow_shield')

    // Switch to Day ☀: shadowBat shield dispelled; flareSpider flare_shell activates!
    swarm.setLightPhase('day')
    expect(swarm.isShieldActive(shadowBat)).toBe(false)
    expect(swarm.isShieldActive(flareSpider)).toBe(true)
    expect(swarm.hitCritterDirect(flareSpider, g, 1, false)).toBe(false)
    expect(bounces).toContain('flare_shell')

    // Spawn slow orb from flareSpider and PARRY it with boomerang hammer!
    const orb = swarm.spawnOrb(flareSpider, eye)!
    expect(orb.active).toBe(true)
    swarm.update(0.25, eye, null, false, 2, muzzle, g)
    const parryRay = aim(orb.position, v(0.2, 1.35, -0.2))
    const found = swarm.findParryableOrb(parryRay)
    expect(found).toBe(orb)
    expect(swarm.parryOrb(orb)).toBe(true)
    expect(parried).toHaveBeenCalledTimes(1)

    // Parried orb races back into flareSpider, shatters its shield, and KOs it!
    for (let i = 0; i < 60 && orb.active; i++) swarm.update(0.02, eye, null, false, 2, muzzle, g)
    expect(flareSpider.alive).toBe(false)
    expect(flareSpider.shieldBroken).toBe(true)
  })
})

describe('V2 Phase 1 · Universal open-air & minecart boomerang throw, BodyMotionDetector, peek, and Seated Mode', () => {
  it('launches physical boomerang anywhere (empty room, fast 11 m/s flick, 0.33s mid-hold release, and minecart)', () => {
    const scene = new T.Scene()
    const portals = new StencilPortalRenderer(scene)
    const game = new QuarryPlay(scene, portals)
    const left = hands('left'),
      right = hands('right')
    const cam = new T.PerspectiveCamera()
    cam.position.set(0, 1.5, 0.8)
    cam.updateMatrixWorld()
    const openRay = new T.Ray(v(0.25, 1.3, 0.3), v(0, 0, -1))

    // 1) Even with NO portal open in the room, holding right trigger + crisp 11 m/s wrist flick throws the hammer!
    right.root.position.set(0.25, 1.3, 0.3)
    game.update(0.016, 0.05, left, right, openRay, openRay, false, false, true, 0, cam)
    right.root.position.set(0.25, 1.3, 0.3 - 0.175) // 0.175m / 0.016s = 10.9 m/s crisp real-life wrist flick!
    game.update(0.016, 0.066, left, right, openRay, openRay, false, false, true, 0, cam)
    expect(game.mine.flight.active).toBe(true)
    for (let i = 0; i < 45; i++) game.update(0.02, 0.1 + i * 0.02, left, right, openRay, openRay, false, false, false, 0, cam)
    expect(game.mine.flight.active).toBe(false)

    // 2) Holding right trigger for 0.33s (previously dead zone between 0.28s and 0.40s!) and releasing STILL throws cleanly!
    right.root.position.set(0.25, 1.3, 0.3)
    for (let i = 0; i < 20; i++) game.update(0.0165, 1.1 + i * 0.0165, left, right, openRay, openRay, false, false, true, 0, cam)
    game.update(0.0165, 1.5, left, right, openRay, openRay, false, false, false, 0, cam)
    expect(game.mine.flight.active).toBe(true)
    for (let i = 0; i < 45; i++) game.update(0.02, 1.6 + i * 0.02, left, right, openRay, openRay, false, false, false, 0, cam)
    expect(game.mine.flight.active).toBe(false)

    // 3) Inside Act 4 Minecart Cathedral, releasing right trigger physically detaches & boomerangs the hammer!
    game.engine.registerGemCollected('nebula_amethyst')
    game.engine.registerGemCollected('aurora_emerald')
    game.engine.registerGemCollected('star_sapphire')
    const ride = new MinecartAdventure(scene, game)
    expect(ride.start()).toBe(true)
    for (let i = 0; i < 35; i++) ride.update(0.04, 3 + i * 0.04, left, right, openRay, openRay, false, false, true)
    expect(ride.phase).toBe('riding')
    ride.update(0.016, 5.0, left, right, openRay, openRay, false, true, true)
    ride.update(0.016, 5.02, left, right, openRay, openRay, false, false, true)
    expect(ride.flight.active).toBe(true)
    for (let i = 0; i < 45; i++) ride.update(0.02, 5.04 + i * 0.02, left, right, openRay, openRay, false, false, true)
    expect(ride.flight.active).toBe(false)
    ride.abort()
  })

  it('detects physical duck, side lean, hop (>= 14cm), peek nook, and triggers 0.8s dodge inspiration buff', () => {
    const db = new Map<string, string>()
    const store = {
      getItem: (k: string) => db.get(k) ?? null,
      setItem: (k: string, val: string) => {
        db.set(k, val)
      },
      removeItem: (k: string) => {
        db.delete(k)
      },
    }
    const detector = new BodyMotionDetector(store)
    const fwd = v(0, 0, -1)
    const portalCenter = v(0, 1.4, -1.5)
    const portalNormal = v(0, 0, 1)

    // Calibrate baseline at y = 1.60m
    detector.update(0.016, v(0, 1.6, 0), fwd, null, portalCenter, portalNormal, 1.0)
    expect(detector.snapshot().calibrated).toBe(true)

    // Physical Duck: drop 26cm
    detector.update(0.016, v(0, 1.34, 0), fwd, null, portalCenter, portalNormal, 1.0)
    expect(detector.isDucking).toBe(true)

    // Return upright, then Physical Hop: rise 16cm (>= 14cm threshold)
    detector.update(0.016, v(0, 1.6, 0), fwd, null, portalCenter, portalNormal, 1.0)
    detector.update(0.016, v(0, 1.76, 0), fwd, null, portalCenter, portalNormal, 1.0)
    expect(detector.isHopping).toBe(true)

    // Physical Side Lean: shift right +22cm
    detector.update(0.016, v(0.22, 1.6, 0), fwd, null, portalCenter, portalNormal, 1.0)
    expect(detector.leanDirection).toBe(1)

    // Physical Peek near portal rim off-center
    for (let i = 0; i < 16; i++)
      detector.update(0.02, v(0.35, 1.55, -0.5), fwd, null, portalCenter, portalNormal, 1.0)
    expect(detector.isPeeking).toBe(true)

    // Comfort/Seated Mode persists to localStorage and virtual inputs trigger duck & hop cleanly!
    expect(detector.toggleSeatedMode()).toBe(true)
    expect(db.get(COMFORT_STORAGE_KEY_V2)).toContain('"seatedMode":true')
    const reloaded = new BodyMotionDetector(store)
    expect(reloaded.seatedMode).toBe(true)
    reloaded.update(0.016, v(0, 1.2, 0), fwd, { duck: true, hop: false, lean: 0, peek: false }, null, null, 0)
    expect(reloaded.isDucking).toBe(true)
    reloaded.update(0.016, v(0, 1.2, 0), fwd, { duck: false, hop: true, lean: -1, peek: false }, null, null, 0)
    expect(reloaded.isHopping).toBe(true)
    expect(reloaded.leanDirection).toBe(-1)

    // Dodge Inspiration lasts 0.8s and is consumed cleanly on next throw!
    reloaded.triggerDodgeInspiration()
    expect(reloaded.dodgeBuffTimer).toBeCloseTo(V2_PHASE1_CONFIG.DODGE_INSPIRE_SECONDS, 5)
    expect(reloaded.consumeDodgeCrit()).toBe(true)
    expect(reloaded.hasDodgeCrit).toBe(false)
  })

  it('integrates peek secret discovery and dual-shell phase preservation inside QuarryPlay without mist/shockwave hazards', () => {
    const scene = new T.Scene()
    const portals = new StencilPortalRenderer(scene)
    const game = new QuarryPlay(scene, portals)
    const left = hands('left'),
      right = hands('right')
    const cam = new T.PerspectiveCamera()
    cam.position.set(0, 1.5, 0.8)
    cam.updateMatrixWorld()

    portals.openPortal({
      id: 'wall-p1',
      biome: 'sunlit_canyon',
      surfaceKind: 'wall',
      center: [0, 1.45, -0.8],
      normal: [0, 0, 1],
      radius: 1.0,
      openProgress: 1,
      isGrandStarGate: false,
    })
    game.opened('wall', cam.position)
    const r = aim(game.mine.nodes[4]!.world, cam.position) // Slot 4 is dual_shell!
    game.update(0.016, 0.1, left, right, r, r, false, false, false, 0, cam)

    // Melt dual_shell in Day ☀, then toggle to Night 🌙 -> melted state MUST be preserved!
    expect(game.mine.nodes[4]!.phaseTrait).toBe('dual_shell')
    expect(game.mine.nodes[4]!.shellIntact).toBe(true)
    expect(game.manual(r, false, true, false)).toBe(true)
    for (let i = 0; i < 40; i++) game.update(0.02, 0.2 + i * 0.02, left, right, r, r, false, false, false, 0, cam)
    expect(game.mine.nodes[4]!.shellIntact).toBe(false)

    game.change('twilight_mine')
    expect(game.lightPhase).toBe('night')
    expect(game.mine.nodes[4]!.shellIntact).toBe(false)

    // Trigger peek -> discovers blind-spot secret ore!
    for (let i = 0; i < 20; i++) {
      game.update(0.02, 4 + i * 0.02, left, right, r, r, false, false, false, 0, cam, 0, {
        duck: false,
        hop: false,
        lean: 0,
        peek: true,
      })
    }
    expect(game.mine.nodes.some((n) => n.isPeekSecret && n.peekDiscovered)).toBe(true)
    // Verify no mist_sweep / shockwave_ring warning ever interrupts gameplay
    expect(game.guide(true)).not.toContain('晶雾')
    expect(game.guide(true)).not.toContain('冲击波')
  })
})
