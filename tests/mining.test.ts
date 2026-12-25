import { it, describe, expect, vi } from 'vitest'
import * as T from 'three'
import { cavern } from '../src/assets/Cavern'
import { nodeStates } from '../src/shaders/HeroCrystalShader'
import { ResonanceMining } from '../src/gameplay/ResonanceMining'
import { HarvestEffects } from '../src/gameplay/HarvestEffects'
import { GrapplePulse, FLOOR_LIMIT, insideCone } from '../src/gameplay/GrapplePulse'
import { GEM_IDS, type GemId } from '../src/types/contracts'

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const frame = new T.Matrix4().makeTranslation(0, 1.3, 0)
const forward = v(0, 0, -1)
function fixture(id: GemId = 'prism_quartz', distance = 1.2, z = -0.7) {
  const mine = new ResonanceMining(),
    state = nodeStates()
  mine.bind([{ gemId: id, center: [0, 0, z], height: 0.45 }], state, frame)
  const ray = new T.Ray(v(0, 1.3, distance), forward)
  return { mine, state, ray, head: v(0.08, 1.3, distance - 0.1) }
}
describe('Safe resonance and merged node state', () => {
  it.each(['sunlit_canyon', 'twilight_mine'] as const)(
    'uses one ore draw and eight interactive sites for %s',
    (theme) => {
      const cave = cavern(theme)
      expect(cave.sites).toHaveLength(8)
      expect(cave.sites.some((n) => n.gemId === 'heart_moonstone')).toBe(false)
      expect(cave.sites.some((n) => n.gemId === 'nebula_amethyst')).toBe(true)
      type Draw = T.Mesh<T.BufferGeometry, T.ShaderMaterial> | T.Points<T.BufferGeometry, T.ShaderMaterial>
      const draws: Draw[] = []
      cave.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.Points) draws.push(o as Draw)
      })
      expect(draws).toHaveLength(5)
      expect(draws.filter((d) => d.material.name === 'HeroCrystalShader')).toHaveLength(1)
      const light = draws.find(
        (d) => d.material.name === (theme === 'sunlit_canyon' ? 'VolumetricSunbeam' : 'Lantern halos'),
      )!
      expect(light.geometry.index!.count / 3).toBe(theme === 'sunlit_canyon' ? 110 : 8)
      const m = new ResonanceMining()
      m.bind(cave.sites, cave.state, frame)
      for (const n of m.nodes)
        expect(
          m.aim(
            new T.Ray(
              v(0, 1.3, 2),
              n.world
                .clone()
                .sub(v(0, 1.3, 2))
                .normalize(),
            ),
          ),
        ).toBe(+n.id.slice(4))
      for (const item of draws.filter(
        (d) => d.material.name === 'HeroCrystalShader' || d.material.name === 'Crystal flares',
      )) {
        const attrs = item.geometry.attributes
        expect(new Set(attrs.aNodeIndex!.array).size).toBe(8)
        expect(attrs.aNodeCenter!.count).toBe(attrs.position!.count)
        expect(item.material.uniforms.uNodeState!.value).toBe(cave.state)
      }
    },
  )
  it.each([0.3, 0.65, 1.2, 2.5])('delays damage until a wave reaches ore from %s m', (distance) => {
    const { mine, ray, head, state } = fixture('prism_quartz', distance)
    expect(mine.strike(ray, head)).toBe(true)
    mine.update(0.06)
    expect(mine.nodes[0]!.hp).toBe(3)
    expect(mine.strike(ray, head)).toBe(false)
    mine.update(0.21)
    expect(mine.nodes[0]!.hp).toBe(2)
    expect(state[0]!.x).toBeGreaterThan(0)
    expect(mine.chips.filter((c) => c.life > 0)).toHaveLength(6)
  })
  it.each([7.3, -1])('rejects out-of-band remote throws from %s m', (distance) => {
    const { mine, ray, head } = fixture('honey_citrine', distance)
    expect(mine.strike(ray, head)).toBe(false)
  })
  it('throws cleanly from close range and ignores misses outside the aperture', () => {
    const { mine, ray } = fixture('prism_quartz', 0.25, -0.08)
    expect(mine.strike(ray, v(0, 1.3, 0.25))).toBe(true)
    mine.update(0.6)
    expect(mine.nodes[0]!.hp).toBe(2)
    expect(mine.aim(new T.Ray(v(2, 1.3, 1), forward))).toBe(-1)
  })
  it('uses trigger, light flick velocity, tracking discontinuity protection, cooldown and re-arming', () => {
    const { mine, ray, head } = fixture()
    expect(mine.sampleSwing(0.016, ray, head, false)).toBe(false)
    expect(mine.sampleSwing(0.016, ray, head, true)).toBe(false)
    expect(mine.sampleSwing(0.016, ray, head.add(v(0, 0, -0.002)), true)).toBe(false)
    expect(mine.sampleSwing(0.016, ray, head.add(v(0, 0, -0.012)), true)).toBe(true)
    // Wait for full physical boomerang flight + return to hand.
    mine.update(0.72)
    expect(mine.sampleSwing(0.016, ray, head.add(v(0, 0, -0.015)), true)).toBe(false)
    expect(mine.sampleSwing(0.016, ray, head, true)).toBe(false)
    expect(mine.sampleSwing(0.016, ray, head.add(v(0, 0.25, 0)), true)).toBe(false)
    expect(mine.sampleSwing(0.016, ray, head.add(v(0, 0, -0.017)), true)).toBe(true)
  })
  it.each(['prism_quartz', 'nebula_amethyst'] as const)(
    'fractures %s via boomerang throws, ejects five treasures and refreshes on redraw',
    (id) => {
      const { mine, ray, head, state } = fixture(id)
      const hp = id === 'nebula_amethyst' ? 4 : 3
      const hits = vi.fn()
      mine.onHit = hits
      expect(mine.nodes[0]!.maxHp).toBe(hp)
      let hitsDone = 0
      while (!mine.nodes[0]!.fractured && hitsDone < hp) {
        // Let perfect-catch window expire so we test exact 1-dmg steps cleanly.
        mine.update(0.6, head)
        expect(mine.strike(ray, head)).toBe(true)
        for (let j = 0; j < 45; j++) mine.update(1 / 60, head)
        hitsDone++
        expect(mine.nodes[0]!.hp).toBe(hp - hitsDone)
      }
      expect(hits.mock.calls.map((c) => c[1])).toEqual(Array.from({ length: hp }, (_, i) => i))
      expect(mine.empty).toBe(true)
      expect(state[0]!.z).toBe(0)
      expect(mine.aim(ray)).toBe(-1)
      expect(mine.grapple.loot.filter((g) => g.active && g.gemId === id)).toHaveLength(5)
      mine.refresh()
      expect(mine.nodes[0]!.hp).toBe(hp)
      expect(state[0]!.w).toBe(hp === 4 ? 2 : 0)
      expect(state[0]!.z).toBe(1)
      expect(mine.grapple.activeCount).toBe(5)
    },
  )
  it('keeps unobstructed pool, wave and displayed gems outside the stencil', () => {
    const fx = new HarvestEffects()
    expect(fx.pool).toBeInstanceOf(T.InstancedMesh)
    fx.root.traverse((o) => {
      expect(o.renderOrder).toBe(3)
      if (o instanceof T.Mesh || o instanceof T.Points) {
        expect(o.material.stencilWrite).toBe(false)
        expect(o.castShadow).toBe(false)
      }
    })
    expect(fx.inspection).toHaveLength(GEM_IDS.length)
  })
  it('reuses all buffers across 24 complete dual-phase galleries and 960+ collected treasures', () => {
    const mine = new ResonanceMining(),
      g = mine.grapple,
      fx = new HarvestEffects()
    const stores = [
      fx.pool.instanceMatrix.array,
      fx.pool.geometry.attributes.aLoot!.array,
      fx.sparkle.geometry.attributes.position!.array,
    ]
    const stock = g.loot.slice(),
      pieces = mine.chips.slice(),
      waves = mine.waves.slice()
    const caves = [cavern('sunlit_canyon'), cavern('twilight_mine')]
    const origin = v(0, 1.3, 1.7)
    const ray = new T.Ray(origin, v())
    let collected = 0,
      time = 0
    g.onCollect = (_, __, p) => {
      collected++
      fx.collect(p)
    }
    for (let cycle = 0; cycle < 24; cycle++) {
      const cave = caves[cycle % 2]!
      mine.bind(cave.sites, cave.state, frame, false, cave.phase)
      const tier = cycle % 2 ? 2 : 1
      mine.tier = tier
      for (const n of mine.nodes) {
        if (n.fractured) continue
        ray.direction.subVectors(n.world, origin).normalize()
        for (let attempt = 0; attempt < 6 && !n.fractured; attempt++) {
          // Match light phase cleanly for day_only, night_only, and dual_shell!
          const wantNight = n.phaseTrait === 'night_only' || (n.phaseTrait === 'dual_shell' && !n.shellIntact)
          mine.setLightPhase(wantNight ? 'night' : 'day', true)
          if (!mine.strike(ray, origin, +n.id.slice(4), true, true)) throw Error('Missed ' + n.id)
          for (let f = 0; f < 30; f++) {
            mine.update(1 / 36, origin)
            g.update(1 / 36, ray, origin, false, tier)
            fx.update(1 / 36, (time += 1 / 36), mine)
          }
        }
      }
      expect(mine.empty).toBe(true)
      expect(g.activeCount).toBe(40)
      for (let f = 0; g.activeCount && f < 600; f++) {
        for (const item of g.loot)
          if (item.active && item.lane < 0) {
            ray.direction.subVectors(item.position, origin).normalize()
            break
          }
        mine.update(1 / 48, origin)
        g.update(1 / 48, ray, origin, true, tier)
        fx.update(1 / 48, (time += 1 / 48), mine)
        if (
          fx.pool.count > fx.pool.instanceMatrix.count ||
          fx.sparkle.geometry.drawRange.count > fx.sparkle.geometry.attributes.position!.count
        )
          throw Error('Pool overflow')
      }
      expect(g.activeCount).toBe(0)
      expect(g.pulling).toBe(0)
      expect(collected).toBe((cycle + 1) * 40)
    }
    expect(fx.pool.instanceMatrix.array).toBe(stores[0])
    expect(fx.pool.geometry.attributes.aLoot!.array).toBe(stores[1])
    expect(fx.sparkle.geometry.attributes.position!.array).toBe(stores[2])
    expect(g.loot.every((x, i) => x === stock[i])).toBe(true)
    expect(mine.chips.every((x, i) => x === pieces[i])).toBe(true)
    expect(mine.waves.every((x, i) => x === waves[i])).toBe(true)
  })
  it('does not silently lose a key when the pool is full', () => {
    const { mine, ray, head } = fixture('nebula_amethyst')
    const g = mine.grapple
    g.scatter('prism_quartz', v(0, 1, 0), v(0, 1, 0), v(0, 0, 1), 0.7, 62)
    for (let i = 0; i < 3; i++) {
      mine.update(0.6, head) // let perfect-catch window expire so each hit deals 1 dmg
      expect(mine.strike(ray, head)).toBe(true)
      mine.update(0.8, head)
    }
    expect(mine.strike(ray, head)).toBe(false)
    expect(mine.nodes[0]!.hp).toBe(1)
    expect(g.activeCount).toBe(62)
  })
})
it('keeps the active cut in the palm and rotates it with the XR wrist until released', () => {
  const fx = new HarvestEffects()
  const palm = new T.Object3D()
  palm.rotation.set(-1.35, 0.2, 0.3)
  palm.updateMatrixWorld()
  fx.inspect(0.2, 'nebula_amethyst', true, palm)
  const stone = fx.inspection[GEM_IDS.indexOf('nebula_amethyst')]!
  expect(fx.inspection.filter((g) => g.visible)).toEqual([stone])
  const turn = new T.Quaternion().setFromAxisAngle(v(0, 0, 1), 0.68)
  const expected = stone.quaternion.clone().premultiply(turn)
  const previous = stone.position.clone()
  palm.quaternion.premultiply(turn)
  palm.position.x += 0.45
  palm.updateMatrixWorld()
  fx.inspect(0, 'nebula_amethyst', true, palm)
  expect(stone.quaternion.angleTo(expected)).toBeLessThan(1e-6)
  expect(stone.position.distanceTo(previous)).toBeGreaterThan(0.3)
  fx.inspect(0.04, 'nebula_amethyst', false, palm)
  expect(stone.visible).toBe(true)
  fx.inspect(0.45, 'nebula_amethyst', false, palm)
  expect(stone.visible).toBe(false)
  expect(fx.inspecting).toBe(false)
})
describe('Grapple assist', () => {
  const ray = new T.Ray(v(0, 1, 1.7), forward)
  it('includes 24 degrees, excludes the opposite hemisphere and 24.01 degrees', () => {
    for (const angle of [0, 12, 23.99, 24, 24.01, 90, 170, 180]) {
      const a = (angle * Math.PI) / 180
      expect(insideCone(ray, v(Math.sin(a), 1, 1.7 - Math.cos(a)))).toBe(angle <= 24)
    }
  })
  it.each([1, 2] as const)('enforces simultaneous tier %s vortex limit (4 / 8) and collects exactly once', (tier) => {
    const g = new GrapplePulse(),
      onCollect = vi.fn()
    g.onCollect = onCollect
    g.scatter('nebula_amethyst', v(0, 1, -1), v(0, 1, 0), v(0, 0, 1), 0.43, 10)
    for (let i = 0; i < 60; i++) g.update(1 / 60, ray, ray.origin, false, tier)
    g.update(0.01, ray, ray.origin, true, tier)
    expect(g.pulling).toBe(tier === 1 ? 4 : 8)
    for (let i = 0; i < 120; i++) {
      g.update(1 / 60, ray, ray.origin, true, tier)
      expect(g.pulling).toBeLessThanOrEqual(tier === 1 ? 4 : 8)
    }
    expect(g.activeCount).toBe(0)
    expect(onCollect.mock.calls.map((c) => c[1])).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(onCollect.mock.calls.every((c) => c[0] === 'nebula_amethyst')).toBe(true)
  })
  it('bounds occupancy, supports controller loss and keeps every drop above the floor', () => {
    const g = new GrapplePulse()
    expect(g.scatter('star_sapphire', v(0, -2, -1), v(0, -1, 0), v(0, 1, 0), 1, 120)).toBe(g.loot.length)
    for (let i = 0; i < 360; i++) {
      g.update(0.016, null, ray.origin, false, 1)
      if (g.loot.some((item) => item.position.y < FLOOR_LIMIT)) throw Error('floor penetration')
    }
    const target = g.loot[0]!.position.clone()
    const aim = new T.Ray(ray.origin, target.sub(ray.origin).normalize())
    g.update(0.016, aim, ray.origin, true, 2)
    expect(g.pulling).toBeGreaterThan(0)
    g.release()
    expect(g.pulling).toBe(0)
    expect(g.activeCount).toBe(g.loot.length)
  })
})
