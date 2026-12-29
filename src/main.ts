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
    ? '深井画圈'
    : sky
      ? '星穹画圈'
      : desk
        ? isGallery
          ? '收藏室画圈'
          : '桌面画圈'
        : '画圈开洞'
  document.querySelector('#intro p')!.textContent = ''
  document.body.dataset.view = vision
  document.querySelector('#chinese')!.textContent = inCathedral
    ? '大圣殿'
    : grand
      ? '终极星门'
      : showFloor
        ? '雾霭深井'
        : showSky
          ? '午夜星穹'
          : showTable
            ? isGallery
              ? '私人收藏室'
              : '星阵展台'
            : day
              ? '晨曦明窟'
              : '幽蓝矿道'
  document.querySelector('#english')!.textContent = inCathedral
    ? 'CATHEDRAL'
    : grand
      ? 'STAR GATE'
      : showFloor
        ? 'MISTY SHAFT'
        : showSky
          ? 'STARLIGHT'
          : showTable
            ? isGallery
              ? 'GALLERY'
              : 'BEACON'
            : day
              ? 'SUNLIT'
              : 'TWILIGHT'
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
    game.setCathedralActive(inCathedral)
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
  game.onLanternToggle = () => stroke?.toggle()
  sim = new DesktopSimulator(scene, desktopCamera, stroke, canvas, game, refresh, minecart)
  codexUI = new CodexWorkshopUI(game, sim, refresh)
  xr = new WebXRSessionManager(renderer, scene, sim, stroke, portals, hud, game, minecart)
  const unlock = () => void game.feedback.unlockFromGesture()
  window.addEventListener('pointerdown', unlock, { once: true, capture: true })
  window.addEventListener('keydown', unlock, { once: true })
  const menuToggle = document.querySelector<HTMLButtonElement>('#menu-toggle')
  const drawer = document.querySelector<HTMLElement>('#journey-drawer')
  if (menuToggle && drawer) {
    menuToggle.onclick = () => {
      menuToggle.blur()
      const open = drawer.hidden
      drawer.hidden = !open
      menuToggle.setAttribute('aria-expanded', String(open))
    }
  }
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
  if (new URLSearchParams(location.search).get('e2e') === '1') {
    const projectPoint = (p: T.Vector3) => {
      const v = p.clone().project(desktopCamera)
      return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (0.5 - v.y * 0.5) * innerHeight }
    }
    ;(window as unknown as Record<string, unknown>).__riftProbe = {
      projectSecretWall: () => projectPoint(game.mine.secretWorld),
      projectSecretAlcove: () => projectPoint(game.mine.secretAlcoveWorld),
      projectLantern: () => projectPoint(game.lantern.bulbWorld),
      projectUnbox: () => projectPoint(game.unbox.position),
      projectThief: () => projectPoint(game.swarm.thief.position),
      projectCompanion: () => projectPoint(game.companion.position),
      projectNode: (idx: number) => projectPoint(game.mine.nodes[idx]!.world),
      spawnThiefNow: () => game.spawnThiefNow(),
      launchDustyRelic: () => game.launchUnboxFromTug('dusty_relic', game.mine.secretAlcoveWorld),
      state: () => ({
        companion: game.companion.state,
        sonar: game.mine.sonarActive,
        secretBroken: game.mine.secretBroken,
        secretTug: game.mine.secretTugState,
        tugHooked: game.mine.grapple.tugHooked,
        tugTension: game.mine.grapple.tugTension,
        unboxPhase: game.unbox.phase,
        unboxKind: game.unbox.kind,
        dustLevel: game.unbox.dustLevel,
        lanternPhase: game.lantern.phase,
        thiefState: game.swarm.thief.state,
        inventory: game.inventory,
        relics: game.collection.getSummary().relicsDiscovered,
      }),
    }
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
