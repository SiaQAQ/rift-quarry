import { it, expect, vi } from 'vitest'
import * as T from 'three'
import { WorldHintAnchor } from '../src/core/WorldHintAnchor'
import { cavern } from '../src/assets/Cavern'
import { triangles } from '../src/assets/Carving'
import { StencilPortalRenderer } from '../src/spatial/StencilPortalRenderer'
import { Stroke } from '../src/spatial/Stroke'
import { MiningAdventureEngine } from '../src/gameplay/MiningAdventureEngine'
import type { QuarryPlay } from '../src/gameplay/QuarryPlay'
import { KEYSTONE_GEM_IDS, type PortalDescriptor } from '../src/types/contracts'
import { hands, HAMMER_TIP, cradle, PALM_CENTER } from '../src/assets/Equipment'

const forward = new T.Vector3(0, 0, 1),
  yAxis = new T.Vector3(0, 1, 0)
const yaw = (deg: number) => new T.Quaternion().setFromAxisAngle(yAxis, (deg * Math.PI) / 180)
it('keeps gaze and translation inside the 35 degree / 1.2m dead zone completely motionless', () => {
  const panel = new T.Group(),
    tag = new WorldHintAnchor(panel),
    eye = new T.Vector3(0, 1.56, 0)
  tag.update(eye, yaw(0), 0.016)
  expect(panel.position.x).toBeGreaterThan(0)
  expect(panel.position.distanceTo(eye)).toBeCloseTo(1.37, 2)
  const p = panel.position.clone(),
    q = panel.quaternion.clone()
  for (const a of [-35, -24, -4, 0, 27, 35]) {
    tag.update(eye.clone().setX(1.2), yaw(a), 0.024)
    expect(panel.position).toEqual(p)
    expect(panel.quaternion.equals(q)).toBe(true)
  }
  tag.update(eye.clone().setX(1.21), yaw(0), 0.024)
  expect(panel.position.distanceTo(p)).toBeGreaterThan(0.001)
  expect(panel.position.distanceTo(p)).toBeLessThan(0.16)
})
it('drifts along an arc for large turns, then settles and resets for another session', () => {
  const panel = new T.Group(),
    tag = new WorldHintAnchor(panel),
    eye = new T.Vector3(0, 1.56, 0)
  tag.update(eye, yaw(0), 0.016)
  const p = panel.position.clone()
  for (let i = 0; i < 220; i++) {
    tag.update(eye, yaw(180), 0.016)
    expect(panel.position.distanceTo(eye)).toBeGreaterThan(1.32)
    if (i === 0) expect(panel.position.distanceTo(p)).toBeLessThan(0.23)
  }
  const stop = panel.position.clone()
  expect(stop.z).toBeGreaterThan(1.1)
  tag.update(eye, yaw(156), 0.04)
  expect(panel.position).toEqual(stop)
  tag.reset()
  tag.update(eye, yaw(0), 0.016)
  expect(panel.position).toEqual(p)
})

const d: PortalDescriptor = {
  id: 'wall',
  surfaceKind: 'wall',
  biome: 'sunlit_canyon',
  center: [0, 1.2, -2],
  normal: [0, 0, 1],
  radius: 0.8,
  openProgress: 1,
  isGrandStarGate: false,
}
const scene = new T.Scene(),
  portals = new StencilPortalRenderer(scene),
  engine = new MiningAdventureEngine()
const allow = vi.fn(),
  opened = vi.fn()
const stroke = new Stroke(scene, portals, vi.fn(), {
  allow,
  opened,
  engine,
  change: vi.fn(),
} as unknown as QuarryPlay)
function circle(normal: T.Vector3, center: T.Vector3, eye: T.Vector3) {
  const q = new T.Quaternion().setFromUnitVectors(forward, normal)
  for (let i = 0; i <= 92; i++) {
    const a = (2 * Math.PI * i) / 92
    const point = new T.Vector3(0.58 * Math.cos(a), 0.58 * Math.sin(a), 0).applyQuaternion(q).add(center)
    if (i === 0) stroke.begin(point)
    else stroke.add(point)
  }
  stroke.finish(eye)
}
it('retains the fitted axis and center for sloped and floating openings, including locked planes', () => {
  engine.resetProgress()
  const eye = new T.Vector3(0, 1.51, 0)
  for (const [x, y, z, h] of [
    [0.36, 0.71, 0.67, 2.1],
    [0.33, 0.4, 0.7, 1.23],
    [-0.41, 0.7, 0.5, 0.18],
    [0.43, -0.82, 0.33, 2.1],
    [0, 1, 0, 0.1],
    [0, -1, 0, 2.3],
  ] as const) {
    const n = new T.Vector3(x, y, z).normalize(),
      c = new T.Vector3(-0.1, h, -1.62)
    circle(n, c, eye)
    expect(portals.getActiveCavePortal()!.biome).toBe('sunlit_canyon')
    expect(portals.root.position.distanceTo(c)).toBeLessThan(1e-6)
    expect(forward.clone().applyQuaternion(portals.root.quaternion).dot(n)).toBeCloseTo(1, 6)
    expect(portals.getActiveCavePortal()!.radius).toBeGreaterThanOrEqual(0.98)
  }
  expect(allow).toHaveBeenCalledWith('floor')
  expect(allow).toHaveBeenCalledWith('ceiling')
})
it('retains the physical wall when a locked floor temporarily borrows its gallery', () => {
  engine.resetProgress()
  portals.openPortal(d)
  circle(new T.Vector3(0, 1, 0), new T.Vector3(0, 0.01, -0.33), new T.Vector3(0, 1.52, 0))
  expect(portals.getActiveCavePortal()!.center[1]).toBeCloseTo(0.01, 5)
  expect(portals.getActiveCavePortal()!.biome).toBe('sunlit_canyon')
  expect(portals.restoreWall()).toBe(true)
  expect(portals.getActiveCavePortal()!.center).toEqual(d.center)
  expect(portals.getActiveCavePortal()!.normal).toEqual(d.normal)
})
it('allows separate desk and one correct gallery at a time, retaining the last wall for the grand gate', () => {
  engine.resetProgress()
  const eye = new T.Vector3(0, 1.55, 0)
  portals.openPortal(d)
  engine.registerGemCollected(KEYSTONE_GEM_IDS[0]!)
  circle(yAxis, new T.Vector3(0, 0.8, -1.25), eye)
  expect(portals.getDeskBeacon()?.surfaceKind).toBe('desk')
  circle(yAxis, new T.Vector3(0, 0.1, -0.38), eye)
  expect(portals.gallery.name).toBe('misty_shaft')
  engine.registerGemCollected(KEYSTONE_GEM_IDS[1]!)
  circle(yAxis.clone().negate(), new T.Vector3(0, 2.57, -0.3), eye)
  stroke.toggle()
  expect(portals.gallery.name).toBe('starlight_dome')
  expect(portals.getActiveCavePortal()?.biome).toBe('starlight_dome')
  expect(portals.root.children.filter((x) => x.visible && x instanceof T.Group)).toHaveLength(1)
  portals.setGrandReady(true)
  expect(portals.getActiveCavePortal()?.isGrandStarGate).toBe(false)
  expect(portals.restoreWall()).toBe(true)
  portals.update(1, 1)
  expect(portals.getActiveCavePortal()).toMatchObject({
    id: d.id,
    biome: 'twilight_mine',
    isGrandStarGate: true,
  })
  expect(portals.root.scale.x).toBeGreaterThan(d.radius)
  expect(portals.getDeskBeacon()).toBeTruthy()
  portals.setGrandReady(false)
  expect(portals.getActiveCavePortal()?.isGrandStarGate).toBe(false)
})
it.each(['misty_shaft', 'starlight_dome'] as const)(
  'builds a layered %s behind a shared stencil within five draws',
  (theme) => {
    const sky = theme === 'starlight_dome'
    const cave = cavern(theme)
    expect(triangles(cave)).toBeLessThanOrEqual(sky ? 14500 : 16000)
    expect(cave.sites.some((n) => n.gemId === 'aurora_emerald')).toBe(!sky)
    expect(cave.sites.some((n) => n.gemId === 'honey_citrine')).toBe(!sky)
    expect(cave.sites.some((n) => n.gemId === 'star_sapphire')).toBe(false)
    expect(cave.sites.some((n) => n.center[2] < -2)).toBe(true)
    portals.openPortal({ ...d, surfaceKind: sky ? 'ceiling' : 'floor', biome: theme })
    let draws = 0
    portals.gallery.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.Points) {
        draws++
        expect(o.material.stencilFunc).toBe(T.EqualStencilFunc)
        expect(o.renderOrder).toBe(2)
      }
    })
    expect(draws).toBe(5)
  },
)
it('places the pointed end on local -Z and aligns the hit-test sample with that facet', () => {
  const hammer = hands('right').tool
  const head = hammer.children[0] as T.Mesh
  const p = head.geometry.getAttribute('position')
  let min = Infinity,
    near = Infinity,
    width = 0
  for (let i = 0; i < p.count; i++) {
    const a = new T.Vector3().fromBufferAttribute(p, i)
    min = Math.min(min, a.z)
    near = Math.min(near, a.distanceTo(new T.Vector3(...HAMMER_TIP)))
    width = Math.max(width, Math.abs(a.x))
  }
  expect(min).toBeCloseTo(HAMMER_TIP[2], 2)
  expect(near).toBeLessThan(0.004)
  expect(width).toBeLessThan(0.055)
})
it('keeps the unified palm anchor in all wrist orientations and scales', () => {
  const l = hands('left'),
    stone = new T.Group()
  l.mitt.morphTargetInfluences![0] = 1
  for (let i = 0; i < 24; i++) {
    l.root.rotation.set(-1.35, i * 0.8, i * 0.285)
    l.root.scale.setScalar(0.87)
    l.root.position.set(0.13, 1.42, -0.33)
    l.root.updateMatrixWorld()
    cradle(stone, l.root, i * 0.3)
    const local = l.root.worldToLocal(stone.position.clone())
    expect(local.distanceTo(new T.Vector3(...PALM_CENTER))).toBeLessThan(0.003)
    expect(local.z - stone.scale.z / (0.87 * 2)).toBeGreaterThan(0.05)
    expect(
      yAxis.clone().applyQuaternion(stone.quaternion).dot(forward.clone().applyQuaternion(l.root.quaternion)),
    ).toBeCloseTo(1, 5)
  }
})
