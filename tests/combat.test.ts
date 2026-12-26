import * as T from 'three'
import { describe, it, expect, vi } from 'vitest'
import { GEM_IDS, type CritterState, type GemId } from '../src/types/contracts'
import { CritterSwarm, PULSE_GAP } from '../src/gameplay/CritterSwarm'
import { ImpactBatch, INK_CAPACITY, Ink } from '../src/gameplay/ImpactBatch'
import { GrapplePulse, FLOOR_LIMIT } from '../src/gameplay/GrapplePulse'
import { QuarryPlay } from '../src/gameplay/QuarryPlay'
import { StencilPortalRenderer } from '../src/spatial/StencilPortalRenderer'
import { ResonanceMining } from '../src/gameplay/ResonanceMining'
import { BoomerangThrow } from '../src/gameplay/BoomerangThrow'
import { HarvestEffects } from '../src/gameplay/HarvestEffects'
import { cavern } from '../src/assets/Cavern'
import { triangles } from '../src/assets/Carving'
import { hands, HAMMER_TIP } from '../src/assets/Equipment'
import { nodeStates } from '../src/shaders/HeroCrystalShader'
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const shaft = new T.Matrix4()
  .makeRotationX(-Math.PI / 2)
  .scale(v(0.68, 0.68, 0.68))
  .setPosition(0, 0.05, -0.4)
const eye = v(0, 1.51, 0)
const aim = (p: T.Vector3, o = eye) => new T.Ray(o.clone(), p.clone().sub(o).normalize())
const floor = cavern('misty_shaft')
function well() {
  const mine = new ResonanceMining()
  mine.bind(floor.sites, nodeStates(), shaft, true)
  const ore = mine.nodes[0]!,
    ray = aim(ore.world, v(0.18, 1.19, -0.25))
  return { mine, ore, ray, head: ray.at(0.127, v()) }
}
describe('Mineral progression and boomerang flight', () => {
  it('reserves the second and third keys for the shaft and creatures', () => {
    for (const id of ['sunlit_canyon', 'twilight_mine'] as const) {
      const ids = cavern(id).sites.map((s) => s.gemId)
      expect(ids).toContain('nebula_amethyst')
      expect(ids).not.toContain('aurora_emerald')
      expect(ids).not.toContain('star_sapphire')
    }
    expect(floor.sites.some((n) => n.gemId === 'aurora_emerald')).toBe(true)
  })
  it('fires on a quick forward/down trigger swing only, striking the targeted ore once on arrival', () => {
    const { mine, ray, head, ore } = well()
    const hit = vi.fn()
    mine.onHit = hit
    expect(mine.aim(ray)).toBe(0)
    expect(mine.sampleSwing(0.014, ray, head, true)).toBe(false)
    expect(mine.sampleSwing(0.014, ray, head.addScaledVector(ray.direction, -0.036), true)).toBe(false)
    expect(mine.sampleSwing(0.014, ray, head.addScaledVector(ray.direction, 0.032), true)).toBe(true)
    const flight = mine.flight
    expect(flight.active).toBe(true)
    mine.update(flight.outbound * 0.5, head)
    expect(ore.hp).toBe(4)
    expect(flight.current.distanceTo(head.clone().lerp(ore.world, 0.5))).toBeGreaterThan(0.1)
    mine.update(flight.outbound * 0.5, head)
    expect(flight.current.distanceTo(ore.world)).toBeLessThan(1e-6)
    expect(ore.fractured).toBe(true)
    expect(mine.grapple.activeCount).toBe(5)
    expect(mine.strike(ray, head)).toBe(false)
    head.x += 0.21
    mine.update(0.51, head)
    expect(flight.active).toBe(false)
    expect(flight.current.distanceTo(head)).toBeLessThan(1e-6)
    expect(hit).toHaveBeenCalledTimes(1)
  })
  it('launches light downward flicks and rejects slow lowering and tracking jumps', () => {
    const mine = new ResonanceMining()
    mine.bind(
      [{ gemId: 'nebula_amethyst', center: [0, 0, -0.52], height: 0.4 }],
      nodeStates(),
      new T.Matrix4().makeTranslation(0, eye.y, -1.12),
    )
    const ray = aim(mine.nodes[0]!.world),
      head = ray.at(0.14, v())
    expect(mine.sampleSwing(0.014, ray, head, true)).toBe(false)
    // Gentle resting drop (~0.18 m/s) is ignored; lateral tracking jump (> 0.16 m) is ignored.
    expect(mine.sampleSwing(0.014, ray, head.add(v(0, -0.0025)), true)).toBe(false)
    expect(mine.sampleSwing(0.014, ray, head.add(v(0.29)), true)).toBe(false)
    // Hold 0.4s for golden armor-pierce, then downward flick shatters the keystone cleanly!
    for (let i = 0; i < 30; i++) mine.sampleSwing(0.015, ray, head, true)
    expect(mine.sampleSwing(0.014, ray, head.add(v(0, -0.018)), true)).toBe(true)
    expect(mine.flight.active).toBe(true)
    mine.update(mine.flight.outbound + 0.01, head)
    expect(mine.nodes[0]!.fractured).toBe(true)
    expect(mine.grapple.activeCount).toBe(5)
  })
  it('allows a generous wobble grace window and clears lock after losing target while preserving hand charge', () => {
    const { mine, ray, head } = well()
    mine.tier = 2
    for (let i = 0; i < 36; i++) mine.sampleSwing(0.014, ray, head, true)
    const miss = new T.Ray(ray.origin, v(0, 1, 0))
    mine.sampleSwing(0.09, miss, head, true)
    expect(mine.charge).toBe(1)
    for (let i = 0; i < 5; i++) mine.sampleSwing(0.08, miss, head, true)
    // Losing ore lock still lets the player throw an open-air boomerang without hitting the lost ore!
    expect(mine.sampleSwing(0.014, miss, head.add(v(0, -0.031)), true)).toBe(true)
    expect(mine.flight.active).toBe(true)
    mine.update(0.8, head)
    expect(mine.nodes[0]!.hp).toBe(4)
  })
  it('uses the transformed tip throughout a throw with a moving, scaled and rotating hand', () => {
    const hand = hands('right'),
      flight = new BoomerangThrow(),
      tip = v()
    hand.root.scale.setScalar(0.87)
    hand.root.position.set(0.13, 1.22, -0.6)
    hand.root.updateMatrixWorld()
    const anchor = v().fromArray(HAMMER_TIP).applyMatrix4(hand.root.matrixWorld)
    flight.launch(anchor, v(-0.4, -1.2, -1))
    for (let i = 0; i < 100; i++) {
      hand.root.rotation.set(0.01 * i, 0.02 * i, 0)
      hand.root.position.x -= 0.002
      hand.root.updateMatrixWorld()
      anchor.fromArray(HAMMER_TIP).applyMatrix4(hand.root.matrixWorld)
      flight.update(0.014, anchor)
      flight.pose(hand.tool, hand.root)
      hand.tool.updateMatrixWorld()
      tip.fromArray(HAMMER_TIP).applyMatrix4(hand.tool.matrixWorld)
      expect(tip.distanceTo(flight.active ? flight.current : anchor)).toBeLessThan(1e-6)
    }
    expect(hand.tool.position.length()).toBe(0)
    expect(hand.tool.quaternion.w).toBe(1)
  })
  it('retrieves suspended treasure from below the floor rapidly (<= 0.22s) and surfaces unclaimed drops', () => {
    const { mine, ray, head } = well(),
      g = mine.grapple
    expect(mine.strike(ray, head, 0, true)).toBe(true)
    mine.update(0.62, head)
    const collected: GemId[] = []
    g.onCollect = (id) => collected.push(id)
    for (let i = 0; i < 120; i++) g.update(0.016, null, head, false, 1)
    const gem = g.loot[4]!
    expect(gem.position.y).toBeLessThan(0)
    const cast = aim(gem.position, head)
    g.update(0.01, cast, head, true, 1)
    expect(g.pulling).toBeGreaterThanOrEqual(1)
    expect(gem.lane).toBeGreaterThanOrEqual(0)
    const y = gem.position.y
    g.update(0.07, cast, head, false, 1)
    expect(gem.position.y).toBeGreaterThan(y)
    g.update(0.24, cast, head, false, 1)
    expect(collected).toContain('aurora_emerald')
    mine.bind([], nodeStates(), new T.Matrix4())
    expect(g.loot.filter((x) => x.active).every((x) => x.position.y >= FLOOR_LIMIT)).toBe(true)
  })
  it('ricochets a tier two boomerang to one adjacent ore, with no behind-wall or distant third hit', () => {
    const mine = new ResonanceMining(),
      state = nodeStates()
    const sites = [-0.09, 0.21, 0.33, -0.91].map((x) => ({
      gemId: GEM_IDS[0]!,
      center: [x, 0, -0.8] as const,
      height: 0.32,
    }))
    const frame = new T.Matrix4().makeTranslation(0, 1.36, -1.21)
    mine.bind(sites, state, frame)
    const ray = aim(mine.nodes[0]!.world)
    for (const tier of [1, 2] as const) {
      mine.refresh()
      mine.tier = tier
      expect(mine.strike(ray, eye)).toBe(true)
      expect(mine.waves[0]!.wide).toBe(tier === 2)
      // Step through primary hit + ricochet hop + full return to hand.
      for (let step = 0; step < 50; step++) mine.update(0.02, eye)
      expect(mine.nodes.slice(0, 4).map((n) => n.hp)).toEqual(tier === 1 ? [2, 3, 3, 3] : [1, 1, 3, 3])
    }
    expect(mine.strike(ray, eye)).toBe(true)
    for (let step = 0; step < 50; step++) mine.update(0.02, eye)
    expect(mine.grapple.activeCount).toBe(10)
  })
  it('builds a full charge while trigger is held, and consumes it on one ricochet throw', () => {
    const mine = new ResonanceMining()
    mine.tier = 2
    mine.bind(
      [0, 0.31].map((x) => ({
        gemId: 'nebula_amethyst' as const,
        center: [x, 0, -0.52] as const,
        height: 0.4,
      })),
      nodeStates(),
      new T.Matrix4().makeTranslation(0, 1.4, -1.11),
    )
    const ray = aim(mine.nodes[0]!.world),
      head = ray.at(0.14, v())
    for (let i = 0; i < 36; i++) mine.sampleSwing(0.014, ray, head, true)
    expect(mine.charge).toBe(1)
    expect(mine.sampleSwing(0.014, ray, head.addScaledVector(ray.direction, 0.013), true)).toBe(true)
    expect(mine.charge).toBe(0)
    expect(mine.waves[0]!.charged).toBe(true)
    for (let i = 0; i < 40; i++) mine.update(0.02, head)
    expect(mine.nodes[0]!.hp).toBe(0)
    expect(mine.nodes[1]!.hp).toBe(0)
    expect(mine.grapple.activeCount).toBe(10)
    mine.refresh()
    mine.sampleSwing(0.014, ray, head, true)
    mine.sampleSwing(0.014, ray, head, false)
    expect(mine.charge).toBe(0)
  })
  it('fires discrete impact chords across primary and ricochet strikes cleanly', () => {
    const scene = new T.Scene(),
      portals = new StencilPortalRenderer(scene),
      game = new QuarryPlay(scene, portals)
    const left = hands('left'),
      right = hands('right')
    const hit = vi.spyOn(game.feedback, 'playStrike')
    const start = vi.spyOn(game.feedback, 'pulseSwing')
    portals.openPortal({
      id: 'mine',
      biome: 'sunlit_canyon',
      surfaceKind: 'wall',
      center: [0, 1.51, -1.34],
      normal: [0, 0, 1],
      radius: 0.8,
      openProgress: 1,
      isGrandStarGate: false,
    })
    game.opened('wall', eye)
    const ray = aim(game.mine.nodes[0]!.world)
    const frame = () => game.update(0.016, 1, left, right, null, ray, false, false, false)
    frame()
    expect(game.manual(ray, false)).toBe(true)
    for (let i = 0; i < 48; i++) frame()
    expect(game.mine.nodes[0]!.hp).toBe(2)
    expect(hit).toHaveBeenLastCalledWith(0, false, 'right')
    game.engine.registerGemCollected('nebula_amethyst')
    game.engine.registerGemCollected('aurora_emerald')
    frame()
    expect(game.manual(ray, false)).toBe(true)
    for (let i = 0; i < 64; i++) frame()
    expect(game.mine.nodes[0]!.fractured).toBe(true)
    expect(start).toHaveBeenCalledTimes(2)
    // Primary shatter + ricochet bounce onto neighboring node fires crisp per-hit chords!
    expect(hit).toHaveBeenCalledTimes(3)
    game.resetRoom()
    frame()
    expect(hit).toHaveBeenCalledTimes(3)
  })
  it('never destroys a secondary reward if only five pool slots are free', () => {
    const mine = new ResonanceMining()
    mine.tier = 2
    mine.bind(
      [0, 0.28].map((x) => ({ gemId: GEM_IDS[0]!, center: [x, 0, -0.54] as const, height: 0.4 })),
      nodeStates(),
      new T.Matrix4().makeTranslation(0, 1.4, -1.11),
    )
    const ray = aim(mine.nodes[0]!.world)
    mine.grapple.scatter('honey_citrine', eye, eye, v(0, 0, 1), 0.6, 59)
    for (let i = 0; i < 2; i++) {
      expect(mine.strike(ray, eye, 0)).toBe(true)
      for (let step = 0; step < 50; step++) mine.update(0.02, eye)
    }
    expect(mine.nodes[0]!.fractured).toBe(true)
    expect(mine.nodes[1]!.fractured).toBe(false)
    expect(mine.grapple.activeCount).toBe(64)
  })
})

function encounter() {
  const swarm = new CritterSwarm(),
    g = new GrapplePulse(),
    muzzle = v(-0.21, 1.36, -0.45)
  const open = () => swarm.deploy(eye, v(0, 2.77, -0.49), v(0, -1, 0), 0.63)
  open()
  for (let i = 0; i < 200; i++) swarm.update(0.013, eye, null, false, 2, muzzle, g)
  const cast = (c = swarm.stock[0]!) => aim(c.world, muzzle)
  return { swarm, g, muzzle, cast, open }
}
describe('Smart pulse combat', () => {
  it('uses the contract shape in two instanced draws, including the moving six-legged spider and wings', () => {
    const { swarm } = encounter()
    expect(swarm.count).toBe(4)
    expect(swarm.root.children).toHaveLength(2)
    for (const mesh of [swarm.bats, swarm.spiders]) {
      expect(mesh).toBeInstanceOf(T.InstancedMesh)
      expect(mesh.count).toBe(2)
      expect(triangles(mesh) / mesh.count).toBeLessThanOrEqual(420)
      expect(mesh.material.forceSinglePass).toBe(true)
      expect(mesh.material.stencilWrite).toBe(false)
      expect(mesh.renderOrder).toBe(3)
      expect(mesh.geometry.attributes.aPart).toBeDefined()
    }
    const states: readonly CritterState[] = swarm.stock
    expect(states.map((c) => c.kind)).toEqual([
      'crystal_bat',
      'crystal_bat',
      'crystal_spider',
      'crystal_spider',
    ])
    for (const c of states) {
      expect(c.alive).toBe(true)
      expect(c.position[1]).toBeLessThan(2.77)
      expect(v().fromArray(c.position).distanceTo(eye)).toBeGreaterThan(0.7)
    }
  })
  it.each([v(0, -1, 0), v(0.47, -0.83, 0.21).normalize()])(
    'keeps low and tilted encounters on the room side and out of the viewer’s face (%j)',
    (normal) => {
      const { swarm, g, muzzle } = encounter()
      const anchor = v(0, 1.79, -0.08)
      swarm.deploy(eye, anchor, normal, 0.315)
      const p = v()
      for (let i = 0; i < 340; i++) {
        if (i === 210) for (const c of swarm.stock) c.flash = 1
        swarm.update(1 / 72, eye, null, false, 2, muzzle, g)
        for (const c of swarm.stock) {
          if (c.age < 1.6) continue
          expect(c.world.distanceTo(eye)).toBeGreaterThanOrEqual(0.70999)
          expect(p.subVectors(c.world, anchor).dot(normal)).toBeGreaterThanOrEqual(c.bat ? 0.1299 : 0.04)
          expect(c.position).toEqual(c.world.toArray())
        }
      }
    },
  )
  it('respects 16° including the boundary and ignores dead, unspawned or off-axis creatures', () => {
    const { swarm } = encounter()
    for (let i = 1; i < 4; i++) swarm.stock[i]!.alive = false
    const c = swarm.stock[0]!,
      ray = new T.Ray(v(), v(0, 0, -1))
    for (const angle of [0, 12, 15.9, 16, 16.01, 90, 179]) {
      const a = (angle * Math.PI) / 180
      c.world.set(Math.sin(a), 0, -Math.cos(a))
      expect(swarm.aim(ray)).toBe(angle <= 16 ? c : null)
    }
    swarm.clear()
    expect(swarm.aim(ray)).toBeNull()
  })
  it('chooses a more precisely targeted gem over a nearby live creature, and reverses when aiming back', () => {
    const { swarm, muzzle, g, cast } = encounter()
    const c = swarm.stock[0]!,
      shot = vi.fn()
    swarm.onShoot = shot
    g.scatter('prism_quartz', eye, eye, v(0, 0, 1), 0.6, 1)
    const gem = g.loot[0]!
    gem.age = 2
    gem.position.copy(c.world).add(v(0.09, 0, 0))
    swarm.update(0.001, eye, aim(gem.position, muzzle), true, 1, muzzle, g)
    expect(swarm.focus).toBeNull()
    expect(shot).not.toHaveBeenCalled()
    swarm.update(0.001, eye, cast(), true, 1, muzzle, g)
    expect(swarm.focus).toBe(c)
    expect(shot).toHaveBeenCalledWith(1)
  })
  it.each([0, 2])(
    'fires homing shots, flashes and scatters sapphires and ordinary drops for creature %s',
    (index) => {
      const { swarm, g, muzzle, cast } = encounter()
      const c = swarm.stock[index]!,
        hp = c.hp
      const hit = vi.fn()
      swarm.onHit = hit
      for (let i = 0; i < hp; i++) {
        swarm.update(0.013, eye, cast(c), true, 2, muzzle, g)
        expect(c.hp).toBe(hp - i)
        expect(swarm.shots.some((s) => s.target === c && !s.hit)).toBe(true)
        for (let j = 0; j < 16; j++) swarm.update(0.014, eye, null, false, 2, muzzle, g)
        expect(c.hp).toBe(hp - i - 1)
        expect(c.flash).toBeGreaterThan(0)
      }
      expect(hit).toHaveBeenCalledTimes(hp)
      expect(c.alive).toBe(false)
      expect(swarm.count).toBe(3)
      expect(swarm.aim(cast(c))).not.toBe(c)
      expect(g.activeCount).toBe(5)
      expect(g.loot.filter((x) => x.active && x.gemId === 'star_sapphire')).toHaveLength(2)
      expect(g.loot.filter((x) => x.active && x.gemId !== 'star_sapphire')).toHaveLength(3)
      for (let i = 0; i < 100; i++) g.update(0.016, null, muzzle, false, 2)
      for (const gem of g.loot.filter((x) => x.active)) {
        expect(gem.position.y).toBeGreaterThan(0.16)
        expect(gem.position.distanceTo(c.world)).toBeLessThan(0.56)
      }
    },
  )
  it('shortens the tier two pulse gap and reuses the same instance and shot storage on every redraw', () => {
    expect(PULSE_GAP[2]).toBeLessThan(PULSE_GAP[1])
    const { swarm, g, muzzle, cast, open } = encounter()
    const bats = swarm.bats.instanceMatrix.array,
      first = swarm.shots[0],
      stock = swarm.stock[0]
    for (const tier of [1, 2] as const) {
      const fired = vi.fn()
      swarm.onShoot = fired
      for (let i = 0; i < 24; i++) swarm.update(0.011, eye, cast(), true, tier, muzzle, g)
      expect(fired).toHaveBeenCalledTimes(tier)
      open()
      for (let i = 0; i < 220; i++) swarm.update(0.01, eye, null, false, tier, muzzle, g)
    }
    expect(swarm.bats.instanceMatrix.array).toBe(bats)
    expect(swarm.shots[0]).toBe(first)
    expect(swarm.stock[0]).toBe(stock)
    expect(swarm.shots.every((s) => !s.target)).toBe(true)
  })
  it('never loses a main key when the loot pool is exhausted', () => {
    const { swarm, g, muzzle, cast } = encounter(),
      c = swarm.stock[0]!
    g.scatter('prism_quartz', eye, eye, v(0, 0, 1), 0.6, 63)
    for (let i = 0; i < 90; i++) swarm.update(0.01, eye, cast(), true, 2, muzzle, g)
    expect(c.hp).toBe(1)
    expect(c.alive).toBe(true)
  })
  it('keeps projected reticles, trail, echoes and bolts together and inside the preallocated batch', () => {
    const fx = new HarvestEffects(),
      mine = new ResonanceMining(),
      { swarm, g, muzzle, cast } = encounter()
    swarm.update(0.06, eye, cast(), true, 2, muzzle, g)
    fx.launch()
    fx.aimEnabled = fx.showPointer = true
    fx.collect(eye)
    fx.update(0.016, 1, mine, swarm)
    expect(fx.wave.visible).toBe(true)
    const channels = fx.wave.geometry.attributes.aPaint!
    const flags = new Set(
      Array.from({ length: fx.wave.geometry.drawRange.count / 6 }, (_, i) => channels.getX(i * 4)),
    )
    for (const kind of [Ink.aim, Ink.arc, Ink.absorb, Ink.critter, Ink.bolt, Ink.comet])
      expect(flags.has(kind)).toBe(true)
    expect(fx.wave.material.stencilWrite).toBe(false)
    const batch = new ImpactBatch()
    batch.begin()
    for (let i = 0; i < 200; i++) batch.add(Ink.hit, v(), 1, 1)
    batch.flush()
    expect(batch.mesh.geometry.drawRange.count).toBe(INK_CAPACITY * 6)
    expect(batch.mesh.material.forceSinglePass).toBe(true)
  })
})
