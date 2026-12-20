import * as T from 'three'
import { GEM_IDS, KEYSTONE_GEM_IDS } from '../types/contracts'
import { DeskBeacon } from '../assets/DeskBeacon'
import { MiningAdventureEngine } from '../gameplay/MiningAdventureEngine'
import { Gems } from '../assets/Gems'
import { triangles } from '../assets/Carving'
import { glove, grapple, hammer } from '../assets/Equipment'
import { sampleRock } from '../assets/Cavern'

const names = ['虹光棱晶', '晨曦蜜黄晶', '星云紫晶', '极光海绿晶', '午夜星蓝宝', '地心月光主晶']
const props = ['左手 · 帆布手套', '右手 · 帆布手套', '手工水晶锤', '木铜光索器', '晨曦切面岩', '幽蓝切面岩']
const descriptions = [
  'CANVAS  /  L',
  'CANVAS  /  R',
  'CRYSTAL HAMMER  I',
  'LIGHT TETHER  I',
  'SUNLIT CANYON',
  'TWILIGHT MINE',
]
function mount(obj: T.Object3D, size: number, angle = 0, tilt = 0, spin = 0, offset = 0) {
  const center = new T.Group()
  center.add(obj)
  center.rotation.set(tilt, spin, angle)
  center.updateMatrixWorld(true)
  const bounds = new T.Box3().setFromObject(center, true)
  const span = bounds.getSize(new T.Vector3())
  const scale = size / Math.max(span.y, span.x)
  center.scale.setScalar(scale)
  bounds.getCenter(center.position).multiplyScalar(-scale)
  center.position.y += offset
  const root = new T.Group()
  root.add(center)
  return root
}

export class AssetShowcase {
  readonly camera = new T.PerspectiveCamera(12, 1, 0.1, 80)
  private tray: number = 0
  private solo = -1
  private selected = -1
  private press = new T.Vector2()
  private drag = new T.Vector2()
  private trays = [
    GEM_IDS.map((id, i) =>
      mount(
        i >= 4 ? new Gems().single(id).sparkles(0, 0, 0, 1).build() : new Gems().cluster(id).build(),
        0.98,
        0,
        0.03,
        0.18,
      ),
    ),
    GEM_IDS.map((id) => mount(new Gems().single(id).sparkles(0, 0, 0, 1).build(), 0.98, 0, 0.02, 0.15)),
    [] as T.Group[],
    GEM_IDS.map((id) => mount(new Gems().cluster(id).build(), 0.98, 0, 0.03, 0.18)),
  ]
  private labels = document.querySelector<HTMLElement>('#gallery')!
  constructor(scene: T.Scene, canvas: HTMLCanvasElement) {
    const l = glove('left'),
      r = glove('right')
    l.morphTargetInfluences![0] = r.morphTargetInfluences![0] = 1
    this.trays[2] = [
      mount(l, 1.08, 1.42, 0.09, 0.19),
      mount(r, 1.08, -1.42, 0.09, -0.19),
      mount(hammer(), 1.14, -0.51, 0, -0.17),
      mount(grapple(true), 0.83, -0.78, -0.29, -0.06, -0.12),
      mount(sampleRock('sunlit_canyon'), 1.08, 0, 0.15),
      mount(sampleRock('twilight_mine'), 1.08, 0, 0.15, -0.6),
    ]
    const beacon = new DeskBeacon(),
      sample = new MiningAdventureEngine()
    for (const id of KEYSTONE_GEM_IDS) sample.registerGemCollected(id)
    beacon.sync(sample.getState(), 'sunlit_canyon')
    this.trays.push([mount(beacon.root, 1.87, 0, 0.39, 0, 0.056)])
    for (const tray of this.trays) scene.add(...tray)
    document.body.classList.add('showcase')
    const link = document.querySelector<HTMLAnchorElement>('#link')!
    link.href = '?sim=1'
    link.innerHTML = '返回晶窟 <em>↗</em>'
    const button = (id: string) => document.querySelector<HTMLButtonElement>('#' + id)!
    button('tools').onclick = () => this.switchTray(2)
    button('beacon').onclick = () => this.switchTray(4)
    button('gems').onclick = () => this.switchTray(0)
    button('back').onclick = () => this.switchTray(this.tray)
    button('form').onclick = () => {
      this.tray = this.tray === 1 ? 3 : 1
      this.layout()
    }
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') this.switchTray(this.tray)
    })
    canvas.onpointerdown = (e) => {
      this.selected = -1
      for (let i = 0; i < this.trays[this.tray]!.length; i++) {
        const rect = this.labels.children[i]?.getBoundingClientRect()
        if (
          rect &&
          e.clientX > rect.left &&
          e.clientX < rect.right &&
          e.clientY > rect.top &&
          e.clientY < rect.bottom
        ) {
          this.selected = i
          break
        }
      }
      this.press.set(e.clientX, e.clientY)
      this.drag.copy(this.press)
      canvas.setPointerCapture(e.pointerId)
    }
    canvas.onpointermove = (e) => {
      if (this.selected < 0) return
      const root = this.trays[this.tray]![this.selected]!
      root.rotation.y += (e.clientX - this.drag.x) * 0.012
      root.rotation.x += (e.clientY - this.drag.y) * 0.012
      this.drag.set(e.clientX, e.clientY)
    }
    canvas.onpointerup = () => {
      if (this.selected >= 0 && this.drag.distanceToSquared(this.press) < 20) {
        this.solo = this.solo === -1 ? this.selected : -1
        this.layout()
      }
      this.selected = -1
    }
    canvas.onpointercancel = () => {
      this.selected = -1
    }
  }
  private switchTray(id: number) {
    this.tray = id
    this.solo = -1
    this.layout()
  }
  layout() {
    const prop = this.tray === 2,
      atlas = this.tray === 4
    document.body.classList.toggle('props', prop || atlas)
    document.body.classList.toggle('atlas', atlas)
    document.querySelector('#beacon')!.classList.toggle('selected', atlas)
    document.body.classList.toggle('solo', this.solo !== -1)
    document.querySelector('#tools')!.classList.toggle('selected', prop)
    document.querySelector('#gems')!.classList.toggle('selected', !prop && !atlas)
    document.querySelector('#form')!.textContent = this.tray === 1 ? '查看晶簇' : '查看单颗'
    this.camera.aspect = innerWidth / innerHeight
    this.camera.position.z = innerHeight / 2 / Math.tan((this.camera.fov * Math.PI) / 360)
    this.camera.near = this.camera.position.z * 0.5
    this.camera.far = this.camera.position.z * 1.5
    this.camera.updateProjectionMatrix()
    this.labels.replaceChildren()
    const cols = atlas || this.solo >= 0 ? 1 : innerWidth / innerHeight < 0.96 ? 2 : 3
    const rows = atlas || this.solo >= 0 ? 1 : 6 / cols
    const w = Math.min((innerWidth * 0.93) / cols, (innerHeight * 0.53 * 2) / rows)
    const h = (innerHeight * 0.76 - (innerWidth < 781 ? 57 : 0)) / rows
    for (const tray of this.trays) for (const obj of tray) obj.visible = false
    this.trays[this.tray]!.forEach((obj, i) => {
      const label = document.createElement('section')
      this.labels.append(label)
      if (this.solo >= 0 && i !== this.solo) return
      obj.visible = true
      const slot = this.solo >= 0 ? 0 : i
      const x = w * ((slot % cols) - (cols - 1) / 2),
        y = h * (Math.floor(slot / cols) - (rows - 1) / 2)
      const scale = atlas
        ? Math.min(innerWidth * 0.48, h * (this.solo >= 0 ? 0.87 : 0.73))
        : Math.min(w * 0.79, h * 0.64)
      obj.position.set(x, -y + h * 0.082, 0)
      obj.scale.setScalar(scale)
      label.className = 'specimen'
      label.style.cssText =
        'width:' +
        w +
        'px;height:' +
        h * 0.95 +
        'px;left:' +
        (innerWidth * 0.5 + x - w / 2) +
        'px;top:' +
        (innerHeight * 0.5 + y - h * 0.5) +
        'px'
      const en = atlas
        ? 'A-06  /  TOPOGRAPHIC BEACON'
        : prop
          ? descriptions[i]
          : GEM_IDS[i]!.replace('_', ' ').toUpperCase()
      label.innerHTML =
        '<h2>' +
        (atlas ? '全息地形星阵信标' : prop ? props[i] : names[i]) +
        '</h2><small>' +
        en +
        '<b>△ ' +
        triangles(obj) +
        '</b></small>'
    })
  }
}
