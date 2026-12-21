import { afterEach, expect, it, vi } from 'vitest'
import * as T from 'three'
import { WebXRSessionManager } from '../src/core/WebXRSessionManager'
import type { DesktopSimulator } from '../src/sim/DesktopSimulator'
import type { PerfBudgetHUD } from '../src/core/PerfBudgetHUD'
import { Stroke } from '../src/spatial/Stroke'
import type { IPortalRenderer, PortalDescriptor } from '../src/types/contracts'

// Exercise the real session listeners and aim projection with synthetic XR poses.
// This does not emulate passthrough, compositor timing or a physical headset.
function fixture() {
  vi.useFakeTimers()
  const scene = new T.Scene(),
    panel = new T.Group()
  const notice = { textContent: '' },
    button = { textContent: '', disabled: false }
  vi.stubGlobal('document', {
    body: { classList: { remove: vi.fn() } },
    querySelector: (id: string) => (id === '#notice' ? notice : button),
  })
  let current: PortalDescriptor | null = null
  const portals: IPortalRenderer = {
    getActiveCavePortal: () => current,
    getDeskBeacon: () => null,
    closePortal: () => {
      current = null
    },
    openPortal: (d) => {
      current = d
    },
    setActiveBiome: vi.fn(),
    update: vi.fn(),
  }
  const source = { handedness: 'right', targetRaySpace: {} }
  const events = new Map<string, (e: unknown) => void>()
  const session = {
    inputSources: [source],
    addEventListener: (k: string, f: (e: unknown) => void) => events.set(k, f),
  }
  const requestSession = vi.fn().mockResolvedValue(session)
  vi.stubGlobal('navigator', { xr: { requestSession } })
  const xr = {
    setReferenceSpaceType: vi.fn(),
    getReferenceSpace: () => ({}),
    setSession: vi.fn(),
    addEventListener: vi.fn(),
  }
  const renderer = { xr, setClearAlpha: vi.fn() }
  const sim = { show: vi.fn() },
    hud = { xrPanel: panel }
  const stroke = new Stroke(scene, portals, vi.fn())
  const manager = new WebXRSessionManager(
    renderer as unknown as T.WebGLRenderer,
    scene,
    sim as unknown as DesktopSimulator,
    stroke,
    portals,
    hud as unknown as PerfBudgetHUD,
  )
  manager.camera.position.set(0, 1.58, 0)
  return { requestSession, source, session, events, portals, manager, renderer, notice, sim, panel }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('recovers gracefully from denied immersive access', async () => {
  const f = fixture()
  f.requestSession.mockRejectedValue(new Error('permission denied'))
  await f.manager.start()
  expect(f.manager.mode).toBe('desktop_sim')
  expect(f.sim.show).toHaveBeenLastCalledWith(true)
  expect(f.notice.textContent).toContain('桌面模拟器')
})

it.each(['absent', 'bounded', 'outside', 'denied'])(
  'opens on right grip when plane data is %s',
  async (mode) => {
    const f = fixture()
    await f.manager.start()
    expect(f.requestSession).toHaveBeenCalledWith('immersive-ar', {
      requiredFeatures: ['local-floor'],
      optionalFeatures: ['plane-detection'],
    })
    expect(f.renderer.xr.setReferenceSpaceType).toHaveBeenCalledWith('local-floor')
    expect(f.renderer.setClearAlpha).toHaveBeenCalledWith(0)
    expect(f.panel.visible).toBe(true)
    f.events.get('squeezestart')!({ inputSource: { handedness: 'left' } })
    expect(f.portals.setActiveBiome).not.toHaveBeenCalled()
    const left = {
      handedness: 'left',
      targetRaySpace: {},
      gamepad: { buttons: [{}, {}, {}, {}, { pressed: true }] },
    }
    const pressed = {
      session: { inputSources: [left] },
      getPose: () => ({ transform: { position: new T.Vector3(), orientation: new T.Quaternion() } }),
    } as unknown as XRFrame
    f.manager.update(pressed, 0.015, 0)
    f.manager.update(pressed, 0.015, 0.015)
    expect(f.portals.setActiveBiome).toHaveBeenCalledTimes(1)
    expect(f.portals.setActiveBiome).toHaveBeenCalledWith('twilight_mine')
    const pose = { position: new T.Vector3(0, 1.32, -0.1), orientation: new T.Quaternion() }
    const planeSpace = {},
      w = mode === 'outside' ? 0.06 : 2.5
    const matrix = new T.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 1.5, -2.3)
    const polygon = [
      { x: -w, z: -w },
      { x: w, z: -w },
      { x: w, z: w },
      { x: -w, z: w },
    ]
    const frame = {
      session: f.session,
      getPose: (space: object) =>
        space === planeSpace
          ? { transform: { matrix: matrix.elements, inverse: { matrix: matrix.clone().invert().elements } } }
          : { transform: pose },
      get detectedPlanes() {
        if (mode === 'denied') throw Error('not granted')
        return mode === 'absent' ? undefined : new Set([{ planeSpace, polygon }])
      },
    }
    const event = { frame, inputSource: f.source }
    for (let i = 0; i <= 72; i++) {
      const a = (2 * Math.PI * i) / 72
      pose.orientation.setFromUnitVectors(
        new T.Vector3(0, 0, -1),
        new T.Vector3(0.29 * Math.cos(a), 0.29 * Math.sin(a), -1).normalize(),
      )
      if (i === 0) {
        f.events.get('selectstart')!(event)
        f.events.get('selectend')!(event)
        expect(f.portals.getActiveCavePortal()).toBeNull()
        f.events.get('squeezestart')!(event)
      }
      f.manager.update(frame as unknown as XRFrame, 0.015, 0.015 * i)
    }
    f.events.get('squeezeend')!(event)
    const portal = f.portals.getActiveCavePortal()
    expect(portal?.surfaceKind).toBe('wall')
    if (mode === 'bounded') expect(portal!.center[2]).toBeCloseTo(-2.3)
    else expect(portal!.center[2]).toBeGreaterThan(-2)
  },
)
it('fits a physical off-axis loop at the actual brush even with a parallel detected wall farther away', async () => {
  const f = fixture()
  await f.manager.start()
  const z = new T.Vector3(0, 0, 1),
    n = new T.Vector3(0.328, 0.476, 0.785).normalize()
  const q = new T.Quaternion().setFromUnitVectors(z, n)
  const center = new T.Vector3(0.06, 1.31, -0.76)
  const pose = { position: new T.Vector3(), orientation: new T.Quaternion() }
  const space = {}
  const frame = {
    session: f.session,
    detectedPlanes: new Set([
      {
        planeSpace: space,
        polygon: [
          { x: -3, z: -3 },
          { x: 3, z: -3 },
          { x: 3, z: 3 },
          { x: -3, z: 3 },
        ],
      },
    ]),
    getPose: (part: object) =>
      part === space
        ? {
            transform: {
              inverse: {
                matrix: new T.Matrix4()
                  .makeRotationX(Math.PI * 0.5)
                  .setPosition(0, 1.4, -1.8)
                  .invert().elements,
              },
            },
          }
        : { transform: pose },
  }
  const event = { frame, inputSource: f.source }
  for (let i = 0; i <= 72; i++) {
    const a = (2 * Math.PI * i) / 72
    pose.position
      .set(0.248 * Math.cos(a), 0.248 * Math.sin(a), 0)
      .applyQuaternion(q)
      .add(center)
    pose.position.z += 0.065
    if (i === 0) f.events.get('squeezestart')!(event)
    f.manager.update(frame as unknown as XRFrame, 0.015, 0.015 * i)
  }
  f.events.get('squeezeend')!(event)
  const d = f.portals.getActiveCavePortal()!
  expect(d.surfaceKind).toBe('wall')
  expect(new T.Vector3(...d.center).distanceTo(center)).toBeLessThan(1e-6)
  expect(new T.Vector3(...d.normal).dot(n)).toBeCloseTo(1, 6)
  expect(d.radius).toBeCloseTo(0.248)
  expect(f.panel.parent).not.toBe(f.manager.camera)
})

it.each([
  ['wall', 0, 0],
  ['desk', -0.616, 0.28],
  ['floor', -1.22, 0.31],
  ['ceiling', 1.18, 0.36],
] as const)('opens a %s from a wrist-only circle without a room scan', async (kind, pitch, radius) => {
  const f = fixture()
  await f.manager.start()
  const pose = { position: new T.Vector3(0, 1.41, -0.09), orientation: new T.Quaternion() }
  const frame = { session: f.session, getPose: () => ({ transform: pose }) }
  const event = { frame, inputSource: f.source }
  for (let i = 0; i <= 72; i++) {
    const a = (i / 72) * 2 * Math.PI,
      r = radius || 0.34
    const direction = new T.Vector3(r * Math.cos(a), r * Math.sin(a), -1)
      .normalize()
      .applyAxisAngle(new T.Vector3(1, 0, 0), pitch)
    pose.orientation.setFromUnitVectors(new T.Vector3(0, 0, -1), direction)
    if (i === 0) f.events.get('squeezestart')!(event)
    f.manager.update(frame as unknown as XRFrame, 0.015, 0.015 * i)
  }
  f.events.get('squeezeend')!(event)
  expect(f.portals.getActiveCavePortal()?.surfaceKind).toBe(kind)
})
