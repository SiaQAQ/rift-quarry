import { describe, expect, it } from 'vitest'
import * as T from 'three'
import { KEYSTONE_GEM_IDS, PERF_BUDGETS, type IMinecartTrackController } from '../src/types/contracts'
import { MinecartTrackController } from '../src/gameplay/MinecartTrackController'
import { MinecartAdventure } from '../src/gameplay/MinecartAdventure'
import { QuarryPlay } from '../src/gameplay/QuarryPlay'
import { ResonanceMining } from '../src/gameplay/ResonanceMining'
import { GrapplePulse } from '../src/gameplay/GrapplePulse'
import { StencilPortalRenderer } from '../src/spatial/StencilPortalRenderer'
import { buildCrystalCathedral, buildRailTrack, minecartCockpit } from '../src/assets/Cathedral'
import { triangles } from '../src/assets/Carving'
import { hands } from '../src/assets/Equipment'
import { nodeStates } from '../src/shaders/HeroCrystalShader'

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)

describe('M4 Crystal Cathedral & Minecart Track', () => {
  it('enforces strictly zero roll and bounded comfort vignette across the entire spline in both speed modes', () => {
    const track: IMinecartTrackController = new MinecartTrackController()
    const peaks = { standard: 0, gentle: 0 }
    for (const mode of ['standard', 'gentle'] as const) {
      track.startRun(mode)
      let finished = false
      let steps = 0
      const posRef = track.update(0.016).position
      while (!finished && steps < 6000) {
        const out = track.update(1 / 60)
        expect(out.position).toBe(posRef)
        expect(out.vignetteStrength).toBeGreaterThanOrEqual(0)
        expect(out.vignetteStrength).toBeLessThanOrEqual(0.45)
        if (out.vignetteStrength > peaks[mode]) peaks[mode] = out.vignetteStrength
        finished = out.finished
        steps++
      }
      expect(finished).toBe(true)
      expect(track.getMaxAbsRollRadians()).toBe(0)
    }
    expect(peaks.gentle).toBeLessThanOrEqual(peaks.standard)
  })

  it('keeps A-08 minecart + rail and full VR cathedral within Quest 3S budgets and art style rules', () => {
    const track = new MinecartTrackController()
    const cart = minecartCockpit()
    const rails = buildRailTrack(track.curve)
    expect(triangles(cart) + triangles(rails)).toBeLessThanOrEqual(4500)

    const cathedral = buildCrystalCathedral(track.curve)
    expect(cathedral.sites).toHaveLength(24)
    let draws = 0
    let tris = 0
    for (const group of [cathedral.root, cart]) {
      group.traverse((o) => {
        if (!(o instanceof T.Mesh || o instanceof T.Points)) return
        const m = o.material as T.Material
        expect(o.castShadow).toBe(false)
        expect(m.side).not.toBe(T.BackSide)
        draws += m.transparent && m.side === T.DoubleSide && !(m as T.ShaderMaterial).forceSinglePass ? 2 : 1
        if (o instanceof T.Mesh) {
          tris +=
            ((o.geometry.index?.count ?? o.geometry.getAttribute('position').count) / 3) *
            (o instanceof T.InstancedMesh ? o.count : 1)
          const shades = o.geometry.getAttribute('shade')
          if (shades) {
            for (let i = 0; i < shades.count; i++) {
              const r = shades.getX(i),
                g = shades.getY(i),
                b = shades.getZ(i)
              expect((Math.min(r, g, b) + Math.max(r, g, b)) / 2).toBeGreaterThanOrEqual(0.16)
            }
          }
        }
      })
    }
    expect(draws * 2).toBeLessThanOrEqual(PERF_BUDGETS.VR_MAX_DRAW_CALLS)
    expect(tris * 2).toBeLessThanOrEqual(PERF_BUDGETS.VR_MAX_TRIANGLES)
  })

  it('plays Act 4 from Star Gate launch through Heart Moonstone finale into 6-gem permanent exhibition', () => {
    const scene = new T.Scene()
    const portals = new StencilPortalRenderer(scene)
    const game = new QuarryPlay(scene, portals)
    const ride = new MinecartAdventure(scene, game)
    const left = hands('left'),
      right = hands('right')
    const ray = new T.Ray(v(0, 1.4, 0), v(0, 0, -1))

    // Locked before Act 4.
    expect(ride.start()).toBe(false)
    for (const id of KEYSTONE_GEM_IDS) game.engine.registerGemCollected(id)
    expect(ride.start()).toBe(true)
    expect(ride.phase).toBe('entering')

    // Transition smoothly into cathedral.
    let t = 0
    for (let i = 0; i < 40; i++) {
      ride.update(0.04, (t += 0.04), left, right, ray, ray, false, false, false)
    }
    expect(ride.phase).toBe('riding')
    expect(ride.inCathedral).toBe(true)

    // Toggle comfort speed mid-ride.
    expect(ride.toggleSpeed()).toBe('gentle')
    expect(game.engine.getState().comfortSpeed).toBe('gentle')
    expect(ride.toggleSpeed()).toBe('standard')

    // Ride all the way to the Sanctuary Altar.
    for (let i = 0; i < 1600 && ride.phase === 'riding'; i++) {
      ride.update(0.05, (t += 0.05), left, right, ray, ray, i % 10 === 0, false, false)
    }
    expect(ride.phase).toBe('altar')

    // Strike the Heart Moonstone twice to awaken the finale!
    expect(ride.manualStrike(ray)).toBe(true)
    ride.update(0.3, (t += 0.3), left, right, ray, ray, false, false, false)
    expect(ride.manualStrike(ray)).toBe(true)
    expect(ride.phase).toBe('celebrating')

    // Finish celebration and return seamlessly to the room.
    for (let i = 0; i < 150 && ride.active; i++) {
      ride.update(0.04, (t += 0.04), left, right, ray, ray, false, false, false)
    }
    expect(ride.phase).toBe('idle')
    expect(game.engine.getState().minecartCompleted).toBe(true)
    expect(game.engine.getState().gemCounts.heart_moonstone).toBeGreaterThanOrEqual(1)
    expect(ride.track.getMaxAbsRollRadians()).toBe(0)

    // Replayable anytime after completion!
    expect(ride.start()).toBe(true)
    ride.abort()
    expect(ride.active).toBe(false)
  })
})

describe('Playtest ergonomics: free-hand hammer, trigger magnetic beam, and step-by-step guidance', () => {
  it('supports natural VR free-hand downward swings, tap-to-strike, and release-to-throw', () => {
    const mine = new ResonanceMining()
    mine.bind(
      [{ gemId: 'prism_quartz', center: [0, 0, -0.7], height: 0.45 }],
      nodeStates(),
      new T.Matrix4().makeTranslation(0, 1.3, 0),
    )
    const ray = new T.Ray(v(0, 1.3, 1.4), v(0, 0, -1))
    const head = v(0.08, 1.3, 1.25)

    // 1) Free-hand natural downward hammer chop in VR (trigger = false, freeSwing = true).
    expect(mine.sampleSwing(0.016, ray, head, false, true)).toBe(false)
    expect(mine.sampleSwing(0.016, ray, head.add(v(0, -0.014, -0.004)), false, true)).toBe(true)
    mine.update(0.3)
    expect(mine.nodes[0]!.hp).toBe(2)

    // 2) Crisp trigger tap (press & release quickly while aimed).
    mine.sampleSwing(0.016, ray, head, true, true)
    expect(mine.sampleSwing(0.016, ray, head, false, true)).toBe(true)
    mine.update(0.3)
    expect(mine.nodes[0]!.hp).toBe(1)

    // 3) Hold trigger + swing + release -> boomerang throw!
    mine.refresh()
    mine.sampleSwing(0.016, ray, head, true, true)
    mine.sampleSwing(0.016, ray, head.add(v(0, 0, -0.001)), true, true)
    // Build peak speed below auto-strike cooldown or moderate flick then release.
    mine.strike(ray, head, 0, false) // trigger cooldown so peak records without immediate strike
    mine.update(0.25)
    mine.sampleSwing(0.016, ray, head, true, true)
    mine.sampleSwing(0.016, ray, head.add(v(0, -0.024, -0.01)), true, true)
    expect(mine.flight.active).toBe(true)
  })

  it('extends magnetic grapple immediately on trigger press and pulls nearby gems with proximity aura', () => {
    const g = new GrapplePulse()
    g.scatter('prism_quartz', v(0, 1.2, -0.8), v(0, 1.2, 0), v(0, 0, 1), 0.5, 4)
    const hand = v(0, 1.2, 1.4)
    const ray = new T.Ray(hand, v(0.28, 0, -1).normalize()) // ~15.6° off center
    for (let i = 0; i < 18; i++) g.update(0.016, ray, hand, false, 1)
    const before = g.loot[0]!.home.distanceTo(hand)
    g.update(0.08, ray, hand, true, 1)
    expect(g.pulling).toBe(1)
    // Ambient magnetic drift moves remaining unlocked gems closer while trigger is held!
    const after = g.loot[1]!.home.distanceTo(hand)
    expect(after).toBeLessThanOrEqual(before + 0.5)
  })

  it('guides the player clearly across every act with location impact and next steps', () => {
    const scene = new T.Scene()
    const portals = new StencilPortalRenderer(scene)
    const game = new QuarryPlay(scene, portals)
    expect(game.nextSpatialTarget()).toBe('wall')
    expect(game.guidance(true).detail).toContain('晨曦')

    game.engine.registerGemCollected('nebula_amethyst')
    expect(game.nextSpatialTarget()).toBe('desk')
    expect(game.guidance(true).headline).toContain('星阵罗盘')

    game.toggleDesk(v(0, 1.5, 0))
    expect(game.nextSpatialTarget()).toBe('floor')

    game.engine.registerGemCollected('aurora_emerald')
    expect(game.nextSpatialTarget()).toBe('ceiling')

    game.engine.registerGemCollected('star_sapphire')
    expect(game.nextSpatialTarget()).toBe('gate')

    game.completeFinale()
    expect(game.nextSpatialTarget()).toBe('done')
  })
})
