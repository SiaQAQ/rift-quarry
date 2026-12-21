import * as T from 'three'
import './style.css'
import { clock } from './shaders/HandcraftedCelRockShader'
import { pixels } from './shaders/Atmosphere'
import { StencilPortalRenderer } from './spatial/StencilPortalRenderer'
import { classify } from './spatial/FreehandCircleRecognizer'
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
  const vision = document.querySelector<HTMLButtonElement>('#views [aria-pressed=true]')?.value
  const p = portals?.getActiveCavePortal()
  const floor = vision === '3',
    sky = vision === '4',
    desk = vision === '2'
  const requested = floor ? 'floor' : sky ? 'ceiling' : desk ? 'desk' : 'wall'
  const inView = !!p && classify(p.normal[1], p.center[1], 1.45) === requested
  const grand = inView && p.isGrandStarGate
  const fallback = inView && p.surfaceKind !== requested
  const showTable = desk && !fallback,
    showFloor = floor && !fallback,
    showSky = sky && !fallback
  const day = stroke?.theme === 'sunlit_canyon'
  document.body.classList.toggle('opened', inView || (!floor && !sky && !!portals?.getDeskBeacon()))
  document.body.classList.toggle('night', !day)
  document.querySelector('#intro h2')!.textContent = floor
    ? '在脚下画一个圈'
    : sky
      ? '向星空画一个圈'
      : desk
        ? '在桌上画个小圈'
        : '在墙上画一个圈'
  document.querySelector('#intro p')!.textContent = desk
    ? '按住鼠标左键，在桌面画出信标的位置'
    : '按住鼠标左键，沿光点画出一道裂隙'
  document.body.dataset.view = vision
  document.querySelector('#chinese')!.textContent = grand
    ? '终极星门'
    : showFloor
      ? '雾霭深井'
      : showSky
        ? '午夜星穹'
        : showTable
          ? '星阵信标'
          : day
            ? '晨曦探索'
            : '幽蓝矿道'
  document.querySelector('#english')!.textContent = grand
    ? '星门就绪  /  STAR GATE'
    : showFloor
      ? '地面  /  MISTY SHAFT'
      : showSky
        ? '天穹  /  STARLIGHT'
        : showTable
          ? '桌面  /  BEACON'
          : day
            ? '手动探索  /  SUNLIT'
            : '矿道预览  /  TWILIGHT'
}

if (new URLSearchParams(location.search).get('showcase') === '1') {
  showcase = new AssetShowcase(scene, canvas)
} else {
  portals = new StencilPortalRenderer(scene)
  const game = new QuarryPlay(scene, portals)
  hud.attach(game)
  game.onWorld = refresh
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
