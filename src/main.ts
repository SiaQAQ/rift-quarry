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
import { MinecartAdventure } from './gameplay/MinecartAdventure'
import { CodexWorkshopUI } from './ui/CodexWorkshopUI'

const canvas = document.querySelector<HTMLCanvasElement>('#world')!
const renderer = new T.WebGLRenderer({ canvas, alpha: true, stencil: true, antialias: true })
renderer.setClearAlpha(0)
const scene = new T.Scene()
const renderSize = new T.Vector2()
scene.background = null
const hud = new PerfBudgetHUD()
const desktopCamera = new T.PerspectiveCamera(56, 1, 0.025, 95)
let portals: StencilPortalRenderer | undefined,
  stroke: Stroke | undefined,
  sim: DesktopSimulator | undefined,
  minecart: MinecartAdventure | undefined,
  gameRef: QuarryPlay | undefined,
  codexUI: CodexWorkshopUI | undefined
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
  const day = gameRef ? gameRef.lightPhase === 'day' : stroke?.theme === 'sunlit_canyon'
  const inCathedral = !!minecart?.inCathedral
  const isGallery = gameRef?.deskViewMode === 'gallery'
  document.body.classList.toggle('cathedral', inCathedral)
  document.body.classList.toggle('opened', inCathedral || inView || (!floor && !sky && !!portals?.getDeskBeacon()))
  document.body.classList.toggle('night', !day)
  document.querySelector('#intro h2')!.textContent = floor
    ? '在脚下画一个圈 · 开启雾霭深井'
    : sky
      ? '向星空画一个圈 · 开启午夜星穹'
      : desk
        ? isGallery
          ? '在桌上画个圈 · 展开 3D 私人收藏室'
          : '在桌上画个圈 · 召唤星阵罗盘'
        : '随手画一个圈 · 开启晨曦矿洞'
  document.querySelector('#intro p')!.textContent = desk
    ? '按住鼠标左键拖圈（或按 G 切换 3D 私人收藏室），陈列金冠异色矿与古代遗物'
    : floor
      ? '按住鼠标左键拖圈，在定时明暗潮汐中采【极光海绿晶】与挑战第二章任务'
      : sky
        ? '按住鼠标左键拖圈，切相破盾并甩锤弹反晶球获取【午夜星蓝宝】'
        : '按住鼠标左键拖出一个大致的圈即可破壁开洞，轻甩飞锤开采【星云紫晶】'
  document.body.dataset.view = vision
  document.querySelector('#chinese')!.textContent = inCathedral
    ? '晶窟大圣殿'
    : grand
      ? '终极星门'
      : showFloor
        ? day
          ? '雾霭深井 · 开灯'
          : '雾霭深井 · 关灯'
        : showSky
          ? day
            ? '午夜星穹 · 开灯'
            : '午夜星穹 · 关灯'
          : showTable
            ? isGallery
              ? '3D 私人收藏室'
              : '星阵展台'
            : day
              ? '晨曦明窟 · 开灯'
              : '幽蓝矿道 · 关灯'
  document.querySelector('#english')!.textContent = inCathedral
    ? '矿车过山车  /  CATHEDRAL'
    : grand
      ? '星门就绪  /  STAR GATE'
      : showFloor
        ? '地面  /  MISTY SHAFT'
        : showSky
          ? '天穹  /  STARLIGHT'
          : showTable
            ? isGallery
              ? '桌面  /  PRIVATE GALLERY'
              : '桌面  /  EXHIBITION'
            : day
              ? '日光相  /  SUNLIT'
              : '荧光夜相  /  TWILIGHT'
}

if (new URLSearchParams(location.search).get('showcase') === '1') {
  showcase = new AssetShowcase(scene, canvas)
} else {
  portals = new StencilPortalRenderer(scene)
  const game = new QuarryPlay(scene, portals)
  gameRef = game
  minecart = new MinecartAdventure(scene, game)
  minecart.onSwapScene = (inCathedral) => {
    if (inCathedral) codexUI?.close()
    sim?.setCathedralMode(inCathedral)
    xr?.setCathedralMode(inCathedral)
    portals!.root.visible = !inCathedral && !!portals!.getActiveCavePortal()
    const hasDesk = !inCathedral && !!portals!.getDeskBeacon()
    portals!.beacon.root.visible = hasDesk && game.deskViewMode === 'command'
    portals!.privateGallery.root.visible = hasDesk && game.deskViewMode === 'gallery'
    refresh()
  }
  minecart.onFinished = () => refresh()
  game.onEnterCathedral = () => void minecart?.start()
  hud.attach(game, () => (minecart ? minecart.guideInfo() : null))
  game.onWorld = refresh
  stroke = new Stroke(scene, portals, refresh, game)
  sim = new DesktopSimulator(scene, desktopCamera, stroke, canvas, game, refresh, minecart)
  codexUI = new CodexWorkshopUI(game, sim, refresh)
  xr = new WebXRSessionManager(renderer, scene, sim, stroke, portals, hud, game, minecart)
  const unlock = () => void game.feedback.unlockFromGesture()
  window.addEventListener('pointerdown', unlock, { once: true, capture: true })
  window.addEventListener('keydown', unlock, { once: true })
  const resetBtn = document.querySelector<HTMLButtonElement>('#reset')!
  resetBtn.onclick = () => {
    resetBtn.blur()
    codexUI?.close()
    minecart?.abort()
    game.resetProgress()
    if (stroke) stroke.guide.visible = !portals?.getActiveCavePortal()
    refresh()
  }
  const seatedBtn = document.querySelector<HTMLButtonElement>('#seated-toggle')
  if (seatedBtn) {
    seatedBtn.onclick = () => {
      seatedBtn.blur()
      unlock()
      game.toggleSeatedMode()
      refresh()
    }
  }
  document.querySelector<HTMLButtonElement>('#enter')!.onclick = () => {
    unlock()
    codexUI?.close()
    void xr?.start()
  }
  const changeBtn = document.querySelector<HTMLButtonElement>('#change')!
  changeBtn.onclick = () => {
    changeBtn.blur()
    stroke?.toggle()
  }
  const launchBtn = document.querySelector<HTMLButtonElement>('#launch-cathedral')!
  launchBtn.onclick = () => {
    launchBtn.blur()
    unlock()
    codexUI?.close()
    minecart?.start()
  }
  const speedBtn = document.querySelector<HTMLButtonElement>('#speed-toggle')!
  speedBtn.onclick = () => {
    speedBtn.blur()
    unlock()
    minecart?.toggleSpeed()
  }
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
  const immersive = xr?.mode === 'mr_passthrough' || xr?.mode === 'vr_cathedral' ? xr : undefined
  pixels.value = renderer.xr.isPresenting
    ? renderer.xr.getCamera().cameras[0]?.viewport?.w ||
      renderer.getRenderTarget()?.height ||
      renderer.getDrawingBufferSize(renderSize).y
    : renderer.getDrawingBufferSize(renderSize).y
  if (immersive && frame) immersive.update(frame, dt, clock.value)
  else sim?.update(dt, clock.value)
  stroke?.update(dt)
  const inCathedral = !!minecart?.inCathedral
  if (!inCathedral) portals?.update(dt, clock.value)
  renderer.render(scene, immersive?.camera ?? showcase?.camera ?? desktopCamera)
  hud.record(renderer, !inCathedral && portals?.getActiveCavePortal() ? 1 : 0, inCathedral)
})
