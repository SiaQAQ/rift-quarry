import * as T from 'three'
import './style.css'
import { clock } from './shaders/HandcraftedCelRockShader'
import { pixels } from './shaders/Atmosphere'
import { StencilPortalRenderer } from './spatial/StencilPortalRenderer'
import { Stroke } from './spatial/Stroke'
import { DesktopSimulator } from './sim/DesktopSimulator'
import { AssetShowcase } from './sim/AssetShowcase'
import { WebXRSessionManager } from './core/WebXRSessionManager'
import { PerfBudgetHUD } from './core/PerfBudgetHUD'
import { QuarryPlay } from './gameplay/QuarryPlay'

const canvas = document.querySelector<HTMLCanvasElement>('#world')!
const renderer = new T.WebGLRenderer({ canvas, alpha: true, stencil: true, antialias: true })
renderer.setClearAlpha(0)
const scene = new T.Scene()
const renderSize = new T.Vector2()
scene.background = null
const hud = new PerfBudgetHUD()
const desktopCamera = new T.PerspectiveCamera(56, 1, 0.025, 70)
let portals: StencilPortalRenderer | undefined, stroke: Stroke | undefined, sim: DesktopSimulator | undefined
let showcase: AssetShowcase | undefined, xr: WebXRSessionManager | undefined
function refresh() {
  const day = stroke?.theme === 'sunlit_canyon'
  document.body.classList.toggle('opened', !!(portals?.getActiveCavePortal() || portals?.getDeskBeacon()))
  document.body.classList.toggle('night', !day)
  document.querySelector('#chinese')!.textContent = day ? '晨曦探索' : '幽蓝矿道'
  document.querySelector('#english')!.textContent = day ? '手动探索  /  SUNLIT' : '矿道预览  /  TWILIGHT'
}

if (new URLSearchParams(location.search).get('showcase') === '1') {
  showcase = new AssetShowcase(scene, canvas)
} else {
  portals = new StencilPortalRenderer(scene)
  const game = new QuarryPlay(scene, portals)
  hud.attach(game)
  stroke = new Stroke(scene, portals, refresh, game)
  sim = new DesktopSimulator(scene, desktopCamera, stroke, canvas, game, refresh)
  xr = new WebXRSessionManager(renderer, scene, sim, stroke, portals, hud, game)
  const unlock = () => void game.feedback.unlockFromGesture()
  window.addEventListener('pointerdown', unlock, { once: true, capture: true })
  window.addEventListener('keydown', unlock, { once: true })
  document.querySelector<HTMLButtonElement>('#reset')!.onclick = () => {
    game.resetProgress()
    if (stroke) stroke.guide.visible = !portals?.getActiveCavePortal()
    refresh()
  }
  document.querySelector<HTMLButtonElement>('#enter')!.onclick = () => {
    unlock()
    void xr?.start()
  }
  document.querySelector<HTMLButtonElement>('#change')!.onclick = () => stroke?.toggle()
  refresh()
}
function resize() {
  if (renderer.xr.isPresenting) return
  renderer.setPixelRatio(Math.min(1.75, devicePixelRatio))
  renderer.setSize(innerWidth, innerHeight, false)
  desktopCamera.aspect = innerWidth / innerHeight
  desktopCamera.updateProjectionMatrix()
  showcase?.layout()
}
window.addEventListener('resize', resize)
resize()
let last = 0
renderer.setAnimationLoop((now, frame) => {
  const dt = T.MathUtils.clamp((now - last) * 0.001, 0, 0.08)
  last = now
  clock.value += dt
  const immersive = xr?.mode === 'mr_passthrough' ? xr : undefined
  pixels.value = renderer.xr.isPresenting
    ? renderer.xr.getCamera().cameras[0]?.viewport?.w ||
      renderer.getRenderTarget()?.height ||
      renderer.getDrawingBufferSize(renderSize).y
    : renderer.getDrawingBufferSize(renderSize).y
  if (immersive && frame) immersive.update(frame, dt, clock.value)
  else sim?.update(dt, clock.value)
  stroke?.update(dt)
  portals?.update(dt, clock.value)
  renderer.render(scene, immersive?.camera ?? showcase?.camera ?? desktopCamera)
  hud.record(renderer, portals?.getActiveCavePortal() ? 1 : 0)
})
