import * as T from 'three'
import {
  GEM_IDS,
  KEYSTONE_GEM_IDS,
  type GemId,
  type ToolTier,
  type CritterState,
  type SurfaceKind,
  type MineableNodeState,
} from '../types/contracts'
import { HAMMER_TIP, type hands } from '../assets/Equipment'
import type { Theme } from '../shaders/HandcraftedCelRockShader'
import type { StencilPortalRenderer } from '../spatial/StencilPortalRenderer'
import { PentatonicCrystalSynth } from '../audio/PentatonicCrystalSynth'
import { SaveStorage } from '../core/SaveStorage'
import { MiningAdventureEngine } from './MiningAdventureEngine'
import { MIN_WALL_DISTANCE, ResonanceMining } from './ResonanceMining'
import { CritterSwarm } from './CritterSwarm'
import { HarvestEffects } from './HarvestEffects'

export const gemNames: Record<GemId, string> = {
  prism_quartz: '虹光棱晶',
  honey_citrine: '晨曦蜜黄晶',
  nebula_amethyst: '星云紫晶',
  aurora_emerald: '极光海绿晶',
  star_sapphire: '午夜星蓝宝',
  heart_moonstone: '地心月光主晶',
}
type Hand = ReturnType<typeof hands>

export type NextTarget = 'wall' | 'desk' | 'floor' | 'ceiling' | 'gate' | 'done'

export interface GuidanceSnapshot {
  readonly headline: string
  readonly detail: string
  readonly control: string
  readonly next: NextTarget
}

// The two input adapters only supply poses and button states. All scoring,
// world-space impacts, pulling, sound and chapter transitions happen here.
export class QuarryPlay {
  readonly engine = new MiningAdventureEngine()
  readonly feedback = new PentatonicCrystalSynth()
  readonly mine = new ResonanceMining()
  readonly effects = new HarvestEffects()
  readonly swarm = new CritterSwarm()
  readonly storage = new SaveStorage()
  private hammer = new T.Vector3()
  private muzzle = new T.Vector3()
  private target = new T.Vector3()
  private beamTip = new T.Vector3()
  private normal = new T.Vector3()
  private eye = new T.Vector3()
  private direction = new T.Vector3()
  private pulse = 0
  private pendingHit = -1
  private breaking = false
  private lens = 0
  private charge = 0
  private beamReach = 0
  private beamPower = 0
  private prevReel = false
  private hint = ''
  private expiry = 0
  private saving = false
  private writeFailed = false
  private theme: Theme = 'sunlit_canyon'
  private ready = false
  private invasion = false
  private awaitingWall = false
  private last: GemId | null = null
  private total = 0
  private swing = 0
  private badge = false
  private starGateAimed = false
  private closeToRim = false
  onWorld: (() => void) | null = null
  onEnterCathedral: (() => void) | null = null
  private onCollect = (id: GemId, chain: number, at: T.Vector3) => {
    const award = this.engine.registerGemCollected(id)
    this.last = id
    this.total++
    this.feedback.playGemCollect(chain, id, 'left')
    this.effects.collect(at)
    this.lens = 1
    if (award.newlyUnlockedAct === 2)
      this.message('获得主晶 #1 星云紫晶！腰部/桌面画圈唤罗盘 · 脚下画圈开深井', 7)
    if (award.newlyUnlockedAct === 3)
      this.message('工具升至二阶（蓄力连碎 + 三叉磁吸）！抬头画圈开启午夜星穹', 7)
    if (award.newlyUnlockedAct === 4) {
      this.portals.setGrandReady(true)
      this.awaitingWall = true
      this.message('三枚主晶齐聚！终极星门已开启 · 对准星门扣右扳机跃入矿车大圣殿', 8)
    }
    if (!this.saving) {
      this.saving = true
      queueMicrotask(this.persist)
    }
  }
  private persist = () => {
    this.saving = false
    this.writeFailed = !this.storage.save(this.engine)
    this.syncBeacon()
  }
  private onHit = (node: MineableNodeState, step: number) => {
    // Resolve a two-node fan as one tactile event. A lighter secondary
    // impact must never cancel the primary break on a single actuator.
    if (this.pendingHit < 0 || (node.fractured && !this.breaking)) this.pendingHit = step
    this.breaking ||= node.fractured
  }
  private shoot = (tier: ToolTier) => {
    this.feedback.playPulse(tier)
    this.lens = 1
  }
  private creatureHit = (c: CritterState, step: number, at: T.Vector3) => {
    this.feedback.playStrike(step, !c.alive, 'left')
    if (!c.alive) this.effects.collect(at, true)
  }
  constructor(
    scene: T.Scene,
    readonly portals: StencilPortalRenderer,
  ) {
    scene.add(this.effects.root, this.swarm.root)
    const s = this.storage.load(this.engine)
    for (const id of GEM_IDS) this.total += s.gemCounts[id]
    this.portals.setGrandReady(s.currentAct === 4)
    this.swarm.onShoot = this.shoot
    this.swarm.onHit = this.creatureHit
    this.mine.grapple.onCollect = this.onCollect
    this.mine.onHit = this.onHit
    this.syncBeacon()
  }
  syncBeacon = () => this.portals.beacon.sync(this.engine.getState(), this.theme)
  get inventory() {
    return this.total
  }
  get recent() {
    return this.last
  }
  get swingProgress() {
    return this.swing
  }
  get inspecting() {
    return this.effects.inspecting
  }
  get canInspect() {
    return this.last !== null
  }
  get beaconVisible() {
    return !!this.portals.getDeskBeacon()
  }
  get saved() {
    return !this.writeFailed
  }
  get pullCount() {
    return this.mine.grapple.pulling
  }
  get available() {
    return this.mine.grapple.activeCount
  }
  get starGateReady() {
    return this.engine.getState().currentAct === 4
  }
  get aimingStarGate() {
    return this.starGateAimed
  }
  message(text: string, seconds = 3.5) {
    this.hint = text
    this.expiry = seconds
  }
  completeFinale(extraGems = 0) {
    this.engine.completeMinecartRun()
    this.total += 1 + extraGems
    this.last = 'heart_moonstone'
    this.feedback.playFinaleChord()
    this.persist()
    this.message('通关成功！地心月光主晶已点亮，桌面展台永久珍藏 6 大宝石', 8)
    this.onWorld?.()
  }
  nextSpatialTarget(): NextTarget {
    const s = this.engine.getState()
    const portal = this.portals.getActiveCavePortal()
    if (s.minecartCompleted) return 'done'
    if (s.currentAct === 1) return 'wall'
    if (s.currentAct === 2) {
      if (!this.beaconVisible && portal?.surfaceKind !== 'floor') return 'desk'
      return 'floor'
    }
    if (s.currentAct === 3) return 'ceiling'
    return 'gate'
  }
  hitsStarGate(ray: T.Ray) {
    const portal = this.portals.getActiveCavePortal()
    if (!portal || !portal.isGrandStarGate || portal.openProgress < 0.7) return false
    if (this.mine.right >= 0 && !this.mine.nodes[this.mine.right]?.fractured) return false
    const facing = ray.direction.dot(this.mine.normal)
    if (facing >= -0.05) return false
    const t = this.target.subVectors(this.mine.center, ray.origin).dot(this.mine.normal) / facing
    if (t < 0 || t > 5.5) return false
    const r = portal.radius * 0.72
    return ray.at(t, this.target).distanceToSquared(this.mine.center) <= r * r
  }
  get location() {
    const d = this.portals.getActiveCavePortal()
    if (d?.isGrandStarGate) return '终极星门'
    if (d?.surfaceKind === 'floor') return '雾霭深井'
    if (d?.surfaceKind === 'ceiling') return '午夜星穹'
    return this.theme === 'twilight_mine' ? '幽蓝矿道' : '晨曦明窟'
  }
  guidance(xr: boolean, view?: string): GuidanceSnapshot {
    const s = this.engine.getState(),
      portal = this.portals.getActiveCavePortal(),
      next = this.nextSpatialTarget()
    if (this.inspecting && this.last)
      return {
        headline: gemNames[this.last] + (xr ? ' · 转动手腕细赏内部流光' : ' · 移动鼠标旋转，松开 V 收回'),
        detail: '每颗主角宝石都藏着独立的立体折射宇宙',
        control: xr ? '松开左侧握键收回宝石' : '松开 V 收回宝石',
        next,
      }
    if (this.badge)
      return {
        headline: s.minecartCompleted
          ? '轻点桌面徽记 · 切换明暗洞窟（也可点击下方进入矿车重温）'
          : this.theme === 'sunlit_canyon'
            ? '切换至幽蓝矿道 · 体验暖火矿道氛围'
            : '切换至晨曦明窟 · 体验明亮斜光洞窟',
        detail: '桌面星阵罗盘可随时查看主晶进度与切换洞窟风貌',
        control: xr ? '轻扣右扳机确认切换' : '鼠标左键点击确认',
        next,
      }
    if (this.starGateAimed && portal?.isGrandStarGate)
      return {
        headline: '终极星门已锁定 · 立即跃入晶窟矿车大圣殿！',
        detail: '乘坐木铜矿车穿越穹顶圣殿，射击晶蝠、狂吸宝石雨并敲响【地心月光主晶】',
        control: xr ? '扣动右扳机跃入星门' : '点击星门或按 Enter 出发',
        next: 'gate',
      }
    if (this.charge >= 1)
      return {
        headline: xr ? '二阶蓄力已满 · 轻挥或松开右扳机连碎两簇！' : '二阶蓄力已满 · 松开按键连碎两簇！',
        detail: '二阶共振扇形波可一次轰碎相邻两簇矿脉',
        control: xr ? '轻挥右手或松开右扳机释放' : '松开 F / 空格释放扇形波',
        next,
      }
    const liveOre = this.mine.nodes[this.mine.right]
    const liveLock = !!this.swarm.focus || (!!liveOre && !liveOre.fractured)
    if (this.expiry > 0 && (this.expiry > 3.2 || !liveLock))
      return {
        headline: this.hint,
        detail: this.chapterSummary(s.currentAct, s.minecartCompleted),
        control: this.defaultControl(xr, s.hammerTier),
        next,
      }
    if (!xr) {
      if (view === '2' && !this.beaconVisible)
        return {
          headline: this.engine.canOpenSurface('desk')
            ? '在桌面拖出一个圈 · 召唤全息星阵罗盘'
            : '先在【1 墙面】收集星云紫晶 · 也可按 D 提前预览罗盘',
          detail: '桌面画圈 → 召唤星阵罗盘，显示 3 枚主晶方位与洞窟切换徽记',
          control: '鼠标左键拖圈（不必画得很圆）',
          next,
        }
      if (view === '3' && portal?.surfaceKind !== 'floor' && (portal?.center[1] ?? 1) > 0.48)
        return {
          headline: this.engine.canOpenSurface('floor')
            ? '在脚下画一个圈 · 开启雾霭深井开采【极光海绿晶】'
            : '当前尚未解锁深井 · 先在【1 墙面】采集【星云紫晶】',
          detail: '地面画圈 → 开启垂直深井，投掷回旋锤击碎崖壁【极光海绿晶】可升级二阶工具',
          control: '按住左键画圈 · T 投锤 · 右键/E 吸宝',
          next,
        }
      if (view === '4' && portal?.surfaceKind !== 'ceiling' && (portal?.center[1] ?? 1) < 1.65)
        return {
          headline: this.engine.canOpenSurface('ceiling')
            ? '在天花板画一个圈 · 开启午夜星穹迎接晶怪入侵'
            : '当前尚未解锁星穹 · 先在【3 深井】采集【极光海绿晶】',
          detail: '天花板画圈 → 晶蝠与星晶小蛛飞入房间，左手脉冲击落【午夜星蓝宝】激活终极星门',
          control: '按住左键画圈 · E/右键发射晶体脉冲',
          next,
        }
    }
    if (!portal) {
      if (s.currentAct === 2)
        return {
          headline: !this.beaconVisible
            ? xr
              ? '第二幕：在腰前画小圈召唤星阵罗盘，或低头画圈开启深井！'
              : '第二幕：按 2 桌面画圈召唤星阵罗盘，或按 3 地面画圈开启深井！'
            : xr
              ? '第二幕：低头看脚下绿光环 · 按住右握键画圈开启雾霭深井！'
              : '第二幕：按 3 低头在地面画圈，开启雾霭深井开采【极光海绿晶】！',
          detail: '桌面画圈 = 星阵罗盘导航；地面画圈 = 垂直深井，采【极光海绿晶】升级二阶工具',
          control: xr ? '对准提示光环按住右握键画圈' : '点击顶部【2 桌面】或【3 深井】并拖圈',
          next,
        }
      if (s.currentAct === 3)
        return {
          headline: xr
            ? '第三幕：抬头看头顶蓝星环 · 按住右握键画圈开启午夜星穹！'
            : '第三幕：按 4 抬头在天花板画圈，开启午夜星穹击落晶怪！',
          detail: '天花板画圈 = 午夜星穹裂隙，击落水晶蝙蝠与小蛛获【午夜星蓝宝】激活终极星门',
          control: xr ? '抬头对准蓝光环按住右握键画圈' : '点击顶部【4 星穹】并在天花板拖圈',
          next: 'ceiling',
        }
      if (s.currentAct === 4)
        return {
          headline: s.minecartCompleted
            ? '已通关！随手在墙/桌/地/天画圈重温，或打开星门再坐矿车'
            : '第四幕：在身前画一圈重新展开终极星门，准备跃入矿车大圣殿！',
          detail: this.chapterSummary(s.currentAct, s.minecartCompleted),
          control: xr ? '按住右握键在身前画圈展开星门' : '左键画圈或点击底部【★ 跃入星门】',
          next,
        }
      return {
        headline: xr ? '第一步：按住右握键，在身前空中随手画一圈' : '第一步：鼠标左键拖出一个圈，打开你的第一道裂隙',
        detail: '在任意空中画一个大致的圈即可撕开大裂隙（无需对齐墙壁或家具），露出晨曦冰晶明窟',
        control: xr ? '右手侧握键(Grip)按住画圈，松手成门' : '按住鼠标左键拖圈，松手即开洞',
        next: 'wall',
      }
    }
    if (xr && this.closeToRim)
      return {
        headline: '稍微退后半步或收回右手 · 共振波就能轻松敲碎矿脉',
        detail: '水晶锤具备远距共振与回旋投掷，完全不必贴近挥砸',
        control: '轻松向前或向下挥锤即可命中',
        next,
      }
    if (this.mine.grapple.available < 5)
      return {
        headline: '场上宝石已满 · 先用左手磁吸光索收回宝石！',
        detail: '收回漂浮宝石后才能继续击碎下一簇矿脉',
        control: xr ? '按住左扳机伸出磁吸光索，扫过宝石即刻吸入' : '按住 E 或鼠标右键伸出磁吸光索',
        next,
      }
    if (this.pullCount)
      return {
        headline: '星光磁吸中 · 已牵引 ' + this.pullCount + ' 颗宝石飞入掌心',
        detail: this.chapterSummary(s.currentAct, s.minecartCompleted),
        control: xr ? '继续按住左扳机连吸 · 左侧握可细赏宝石' : '按住 E / 右键连吸 · 按住 V 赏玩',
        next,
      }
    const creature = this.swarm.focus
    if (creature)
      return {
        headline:
          (creature.bat ? '锁定水晶蝙蝠 ' : '锁定星晶小蛛 ') +
          '◆'.repeat(creature.hp) +
          (xr ? ' · 按住左扳机脉冲连射！' : ' · 按住 E 或右键连射！'),
        detail: '击散晶怪会爆出稀有【午夜星蓝宝】（主线密钥 #3），集齐即可开启终极星门',
        control: xr ? '按住左扳机自动脉冲射击' : '按住 E 或鼠标右键连射',
        next: 'ceiling',
      }
    if (this.mine.flight.active)
      return {
        headline: '回旋晶锤飞出！击碎矿簇后将自动旋回右手',
        detail: '回旋投锤可直接一击粉碎远处的坚硬主矿脉',
        control: xr ? '准备按住左扳机磁吸爆出的宝石' : '准备按住 E / 右键磁吸爆出的宝石',
        next,
      }
    if (this.charge >= 1)
      return {
        headline: xr ? '二阶蓄力已满 · 轻挥或松开右扳机连碎两簇！' : '二阶蓄力已满 · 松开按键连碎两簇！',
        detail: '二阶共振扇形波可一次轰碎相邻两簇矿脉',
        control: xr ? '轻挥右手或松开右扳机释放' : '松开 F / 空格释放扇形波',
        next,
      }
    if (portal.surfaceKind === 'ceiling' && this.swarm.count)
      return {
        headline: '星穹晶怪入侵房间！剩余 ' + this.swarm.count + ' 只 · 用左手光索击落它们',
        detail: '击碎水晶蝙蝠或星晶小蛛将掉落主晶 #3【午夜星蓝宝】，集齐立即开启终极星门',
        control: xr ? '左手对准空中的晶怪按住左扳机发射脉冲' : '瞄准晶怪按住 E 或鼠标右键射击',
        next: 'ceiling',
      }
    const ore = this.mine.nodes[this.mine.right]
    if (ore && !ore.fractured)
      return {
        headline:
          gemNames[ore.gemId] +
          (ore.isKeystone ? ' · ★主线密钥 #' + (KEYSTONE_GEM_IDS.indexOf(ore.gemId) + 1) : '') +
          '   ' +
          '◆'.repeat(ore.hp) +
          '◇'.repeat(ore.maxHp - ore.hp),
        detail: ore.isKeystone
          ? '击碎并吸回这枚主线密钥即可解锁下一幕全新裂隙与玩法！'
          : '轻挥晶锤或快甩掷锤击碎矿簇，再用左手磁吸光索收入囊中',
        control: xr
          ? '轻挥右手 / 轻点右扳机敲矿 · 快甩或挥后松扳机投锤'
          : '点击 / F / 空格敲矿 · T 回旋投锤',
        next,
      }
    if (this.available)
      return {
        headline: xr ? '宝石已爆出！按住左扳机伸出磁吸光索吸回掌心' : '宝石已爆出！按住 E 或鼠标右键伸出光索吸回',
        detail: '按住左扳机即可射出星光磁吸束，大范围将漂浮宝石连串吸回',
        control: xr ? '左手对准宝石方向按住左扳机（左握可捧起细赏）' : '按住 E / 右键磁吸 · V 捧起赏玩',
        next,
      }
    if (portal.isGrandStarGate)
      return {
        headline: s.minecartCompleted
          ? '终极星门常驻开启 · 随时可再次乘矿车重游圣殿'
          : '第四幕：三枚主晶已集齐！对准终极星门出发吧',
        detail: '跃入星门将进入全 VR 晶窟矿车大圣殿，沿途射击晶蝠并敲响【地心月光主晶】迎来结局',
        control: xr ? '对准星门中心扣动右扳机跃入' : '点击星门中心、按 Enter 或点右下【跃入星门】',
        next: 'gate',
      }
    if (portal.surfaceKind === 'floor')
      return {
        headline: xr ? '第二幕深井：向下轻甩回旋锤敲碎发光的【极光海绿晶】' : '第二幕深井：瞄准发光的【极光海绿晶】按 T 投锤',
        detail: '收集【极光海绿晶】（密钥 #2）后工具立即升至二阶，并解锁天花板星穹裂隙！',
        control: xr ? '对准深井矿簇轻挥/快甩右手 · 左扳机垂钓吸宝' : '瞄准矿簇按 T 掷锤或 F 敲矿 · E/右键吸宝',
        next: 'floor',
      }
    if (this.mine.empty)
      return {
        headline: '本洞矿脉已采空 · 原地重新画一圈即可刷新全新矿脉',
        detail: this.chapterSummary(s.currentAct, s.minecartCompleted),
        control: xr ? '按住右握键再画一圈' : '左键重新画圈或切换顶部区域按钮',
        next,
      }
    if (s.currentAct === 1)
      return {
        headline: xr
          ? '第一幕目标：挥动右手晶锤，击碎闪烁光环的【星云紫晶】'
          : '第一幕目标：敲碎洞中闪烁光环的【星云紫晶】（密钥 #1）',
        detail: '收集【星云紫晶】后将解锁：桌面星阵罗盘（查看进度/换景）与地面雾霭深井',
        control: xr ? '自由轻挥右手或点按右扳机敲矿 · 左扳机磁吸宝石' : '点击 / F / 空格敲矿 · E / 右键磁吸',
        next: 'wall',
      }
    if (s.currentAct === 2)
      return {
        headline: !this.beaconVisible
          ? xr
            ? '第二幕：在腰前画小圈唤出星阵罗盘，或低头在地板光环画圈开深井！'
            : '第二幕：按 2 在桌面画圈召唤星阵罗盘，或按 3 在地面画圈开启深井！'
          : xr
            ? '第二幕：低头看脚下绿光环 · 按住右握键画圈开启雾霭深井！'
            : '第二幕：按 3 低头在地面画圈，开启雾霭深井寻找【极光海绿晶】！',
        detail: '桌面画圈 = 星阵罗盘导航；地面画圈 = 垂直深井，采【极光海绿晶】升级二阶工具',
        control: xr ? '对准绿光环按住右握键画圈' : '点击顶部【3 深井】并在地板画圈',
        next,
      }
    if (s.currentAct === 3)
      return {
        headline: xr
          ? '第三幕：抬头看头顶蓝星环 · 按住右握键画圈开启午夜星穹！'
          : '第三幕：按 4 抬头在天花板画圈，开启午夜星穹击落晶怪！',
        detail: '天花板画圈 = 午夜星穹裂隙，水晶蝙蝠会飞进房间，击落获【午夜星蓝宝】激活终极星门',
        control: xr ? '抬头对准蓝光环按住右握键画圈' : '点击顶部【4 星穹】并在天花板画圈',
        next: 'ceiling',
      }
    return {
      headline: s.minecartCompleted
        ? '冒险圆满通关！在桌面展台赏玩 6 大宝石，或随时再坐矿车'
        : '第四幕：三枚主晶已集齐！面向墙面终极星门准备跃入矿车',
      detail: '所有四个空间平面均已解锁：墙面矿洞 · 桌面展台 · 地面深井 · 天穹星窟 · 矿车大圣殿',
      control: xr ? '面向星门扣右扳机跃入矿车' : '按 1 面向星门并点击【跃入星门】',
      next,
    }
  }
  private chapterSummary(act: number, completed: boolean) {
    if (completed) return '已集齐全部 6 大主角宝石 · 可自由在墙/桌/地/天画圈重温，或随时重乘矿车'
    if (act === 1) return '进度 1/4：墙面明窟采【星云紫晶】→ 解锁桌面罗盘与地面深井'
    if (act === 2) return '进度 2/4：地面深井采【极光海绿晶】→ 工具升二阶并解锁天花板星穹'
    if (act === 3) return '进度 3/4：天花板星穹打晶怪得【午夜星蓝宝】→ 开启终极星门'
    return '进度 4/4：终极星门已就绪 → 跃入全 VR 矿车大圣殿摘取【地心月光主晶】'
  }
  private defaultControl(xr: boolean, tier: ToolTier) {
    if (!xr) return '左键画圈 · F/空格敲矿 · T掷锤 · E/右键磁吸 · V赏玩'
    return tier === 2
      ? '右握画圈 · 轻挥/右扳机蓄力敲矿 · 左扳机伸出三叉磁吸光索'
      : '右握画圈 · 轻挥/右扳机敲矿快甩投锤 · 左扳机伸出磁吸光索'
  }
  guide(xr: boolean, view?: string) {
    return this.guidance(xr, view).headline
  }
  allow(surface: SurfaceKind) {
    if (this.engine.canOpenSurface(surface)) return true
    this.message(
      surface === 'ceiling'
        ? '天花板星穹尚未解锁 · 先在地面深井采集【极光海绿晶】！'
        : '地面深井与桌面罗盘尚未解锁 · 先在墙洞采集【星云紫晶】！',
      4.5,
    )
    return false
  }
  private loadCavern() {
    const root = this.portals.root
    root.updateWorldMatrix(true, false)
    const gallery = this.portals.gallery
    this.mine.bind(gallery.sites, gallery.state, root.matrixWorld, gallery.name === 'misty_shaft')
    this.swarm.clear()
    this.invasion = gallery.name === 'starlight_dome'
    this.ready = false
  }
  opened(surface: SurfaceKind, eye: T.Vector3) {
    this.expiry = 0
    this.eye.copy(eye)
    if (surface === 'wall') this.awaitingWall = false
    if (surface === 'desk') {
      this.normal.fromArray(this.portals.getDeskBeacon()!.normal).normalize()
      this.portals.beacon.align(eye, this.normal)
      this.syncBeacon()
      this.message(
        this.engine.getState().minecartCompleted
          ? '通关成功！6 大主角宝石永久典藏展台已落成，随时可重温矿车'
          : '星阵罗盘已召唤！三道光柱指引主晶方位，点击徽记可换景',
        6,
      )
    } else {
      this.loadCavern()
    }
    this.feedback.playPortalOpen(surface)
  }
  returnWall() {
    if (!this.portals.restoreWall()) return false
    this.awaitingWall = false
    this.loadCavern()
    this.feedback.playPortalOpen('wall')
    this.onWorld?.()
    return true
  }
  toggleDesk(eye: T.Vector3, low = false) {
    if (this.beaconVisible) {
      this.portals.closePortal('desk')
      this.expiry = 0
      return
    }
    this.portals.openPortal({
      id: 'sim-desk',
      biome: this.theme,
      surfaceKind: 'desk',
      normal: [0, 1, 0],
      center: [eye.x, eye.y - (low ? 0.615 : 0.309), eye.z - (low ? 1.02 : 1.21)],
      radius: 0.36,
      openProgress: 1,
      isGrandStarGate: false,
    })
    this.opened('desk', eye)
  }
  change(theme: Theme) {
    this.theme = theme
    if (this.portals.getActiveCavePortal()?.surfaceKind === 'wall') this.loadCavern()
    queueMicrotask(this.syncBeacon)
    this.message(theme === 'sunlit_canyon' ? '已切换至：晨曦冰晶明窟（明亮斜光）' : '已切换至：幽蓝暖火矿道（冷暖矿灯）', 2.8)
  }
  resetRoom() {
    this.mine.clear()
    this.swarm.clear()
    this.effects.clear()
    this.invasion = this.awaitingWall = this.closeToRim = this.ready = this.starGateAimed = this.prevReel = false
    this.charge = this.lens = this.pulse = this.expiry = this.swing = this.beamReach = this.beamPower = 0
    this.pendingHit = -1
    this.breaking = false
  }
  resetProgress() {
    this.writeFailed = !this.storage.reset(this.engine)
    this.resetRoom()
    this.portals.closePortal('desk')
    this.portals.setGrandReady(false)
    const previous = this.portals.getActiveCavePortal()
    if (previous?.surfaceKind === 'wall') this.loadCavern()
    else if (previous) this.portals.closePortal(previous.surfaceKind)
    this.total = 0
    this.last = null
    this.syncBeacon()
    this.message(this.writeFailed ? '已重置本局 · 浏览器未允许写入' : '已重置存档，重新开始寻晶之旅！')
  }
  private launch() {
    this.swing = 1
    this.feedback.pulseSwing()
    this.effects.launch()
  }
  manual(ray: T.Ray, assist: boolean, thrown = false, charged = false) {
    if (!this.ready) return false
    const index = this.mine.aim(ray, assist)
    if (index < 0) {
      if (assist) this.message('把准星移到洞内的矿簇上再敲击', 1.5)
      return false
    }
    const ok = this.mine.strike(ray, this.hammer, index, thrown, charged)
    if (ok) this.launch()
    else if (this.mine.grapple.available < 5) this.message('场上宝石已满，先用左手光索吸回宝石', 1.8)
    else if (this.target.subVectors(ray.origin, this.mine.center).dot(this.mine.normal) > 4.2)
      this.message('离洞口稍远，靠近一点或用回旋投锤', 1.6)
    return ok
  }
  private connect(left: Hand, ray: T.Ray | null, held: boolean, dt: number) {
    const ribbon = left.tool.children[1] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
    const links = ribbon.material.uniforms.uLinks!.value as T.Vector4[]
    const pulling = this.mine.grapple.pulling > 0
    const activeBeam = !!ray && (held || pulling)
    if (held && !this.prevReel && ray) this.feedback.playGrappleCast()
    this.prevReel = held
    // Rapid shoot-out extension when squeezing left trigger!
    const targetReach = activeBeam ? 3.55 : 0
    this.beamReach = activeBeam
      ? T.MathUtils.damp(this.beamReach, targetReach, 22, dt)
      : T.MathUtils.damp(this.beamReach, 0, 18, dt)
    this.beamPower = T.MathUtils.damp(this.beamPower, activeBeam ? 1 : 0, activeBeam ? 24 : 16, dt)

    // Determine primary beam tip: first pulled gem, or aimed gem, or extended trigger beam.
    const firstGem = this.mine.grapple.links[0] ?? this.mine.grapple.links[1] ?? this.mine.grapple.links[2]
    const aimedGem = held ? this.mine.grapple.target : null
    if (firstGem) {
      this.beamTip.copy(firstGem.position)
    } else if (aimedGem && ray) {
      this.beamTip.copy(aimedGem.position)
    } else if (ray && this.beamReach > 0.08) {
      ray.at(Math.max(0.45, this.beamReach), this.beamTip)
    } else {
      this.beamTip.copy(this.muzzle)
    }

    for (let i = 0; i < 3; i++) {
      const g = this.mine.grapple.links[i],
        tip = links[i]!
      if (g) {
        tip.set(g.position.x, g.position.y, g.position.z, 1)
      } else if (activeBeam && ray) {
        // Lane 0 is the bright core beam; lanes 1 & 2 spiral around it as magnetic field filaments!
        tip.set(this.beamTip.x, this.beamTip.y, this.beamTip.z, i === 0 ? 0.92 * this.beamPower : 0.56 * this.beamPower)
      } else {
        tip.w = i === 0 ? -1 : 0
      }
    }
    this.effects.beamStrength = activeBeam ? this.beamPower : 0
    this.effects.beamPulling = pulling
    this.effects.beamEnd.copy(this.beamTip)
    if (held) this.lens = Math.max(this.lens, 0.72)
  }
  private updateBeaconCue(portal: ReturnType<StencilPortalRenderer['getActiveCavePortal']>) {
    const s = this.engine.getState()
    this.effects.showBeacon = false
    if (!portal || !this.ready) return
    if (portal.isGrandStarGate && !s.minecartCompleted) {
      this.effects.showBeacon = true
      this.effects.guideBeacon.copy(this.mine.center)
      return
    }
    // Highlight the chapter's uncollected keystone ore inside the open rift so players spot it right away!
    const wanted = s.currentAct === 1 ? 'nebula_amethyst' : s.currentAct === 2 ? 'aurora_emerald' : null
    if (!wanted) return
    for (let i = 0; i < this.mine.count; i++) {
      const n = this.mine.nodes[i]!
      if (!n.fractured && n.gemId === wanted && i !== this.mine.right) {
        this.effects.showBeacon = true
        this.effects.guideBeacon.copy(n.world)
        return
      }
    }
  }
  update(
    dt: number,
    t: number,
    left: Hand,
    right: Hand,
    l: T.Ray | null,
    r: T.Ray | null,
    pull: boolean,
    inspect: boolean,
    trigger: boolean,
    drag?: number,
    viewer?: T.Camera,
    desktopCharge = 0,
    freeSwing = false,
  ) {
    if (viewer) {
      this.eye.setFromMatrixPosition(viewer.matrixWorld)
      if (
        this.awaitingWall &&
        this.expiry < 6.5 &&
        this.portals.wallInView(this.eye, viewer.getWorldDirection(this.direction))
      )
        this.returnWall()
    }
    this.expiry -= dt
    this.lens = Math.max(0, this.lens - dt * 4.77)
    const state = this.engine.getState()
    this.mine.tier = state.hammerTier
    this.swing = Math.max(0, this.swing - dt * 2.15)
    this.pulse = Math.max(0, this.pulse - dt * 4.2)
    const portal = this.portals.getActiveCavePortal()
    if (portal) {
      this.portals.root.updateWorldMatrix(true, false)
      this.mine.place(this.portals.root.matrixWorld)
      this.ready = portal.openProgress > 0.78
      if (this.ready && this.invasion) {
        this.invasion = false
        this.swarm.deploy(this.eye, this.mine.center, this.mine.normal, portal.radius)
      }
    } else this.ready = false
    left.root.updateWorldMatrix(true, true)
    right.root.updateWorldMatrix(true, true)
    this.hammer.fromArray(HAMMER_TIP).applyMatrix4(right.root.matrixWorld)
    this.muzzle.set(0, 0.146, 0).applyMatrix4(left.tool.matrixWorld)
    this.badge = !!r && this.portals.beacon.hitsBadge(r)
    this.portals.beacon.highlight(this.badge)
    this.mine.focus(this.ready && !this.badge ? r : null, this.ready ? l : null)
    this.starGateAimed = !!r && !this.badge && this.hitsStarGate(r)
    this.updateBeaconCue(portal)
    this.closeToRim =
      !!r &&
      trigger &&
      this.ready &&
      !this.badge &&
      this.target.subVectors(r.origin, this.mine.center).dot(this.mine.normal) < MIN_WALL_DISTANCE
    if (this.ready && r && !this.badge) {
      if (this.mine.sampleSwing(dt, r, this.hammer, trigger, freeSwing)) this.launch()
    } else this.mine.resetSwing()
    this.mine.update(dt, this.hammer)
    if (this.pendingHit >= 0) {
      this.feedback.playStrike(this.pendingHit, this.breaking, 'right')
      this.pulse = 1
      this.pendingHit = -1
      this.breaking = false
    }
    this.mine.flight.pose(right.tool, right.root)
    const fx = this.effects
    fx.muzzle.copy(this.muzzle)
    fx.tip.copy(this.mine.flight.active ? this.mine.flight.current : this.hammer)
    fx.aimEnabled = !!r && !this.badge && !inspect
    fx.showPointer = fx.aimEnabled && trigger
    if (r && fx.showPointer) r.at(1.48, fx.pointer)
    const hammer = right.tool.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
    const lens = left.tool.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
    this.charge = Math.max(this.mine.charge, desktopCharge)
    fx.charge = this.charge
    const glow = this.charge * (0.7 + 0.17 * Math.sin(13 * t))
    hammer.material.uniforms.uStrike!.value = Math.max(this.pulse, this.swing, glow)
    hammer.material.uniforms.uCrystal!.value = state.hammerTier
    lens.material.uniforms.uCrystal!.value = -state.grappleTier
    right.tool.material.uniforms.uFitting!.value = state.hammerTier - 1
    left.tool.material.uniforms.uFitting!.value = 1 - state.grappleTier
    const show = inspect && !!this.last && !!l && !this.pullCount
    const morph = left.mitt.morphTargetInfluences!
    morph[0] = T.MathUtils.damp(morph[0]!, show ? 1 : 0, 18, dt)
    this.effects.inspect(dt, this.last, show, left.root, drag)
    left.tool.visible = !this.inspecting
    if (!l) this.mine.grapple.release()
    const active = pull && !this.inspecting
    const aim = this.inspecting ? null : l
    this.swarm.update(dt, this.eye, aim, active, state.grappleTier, this.muzzle, this.mine.grapple)
    const reel = active && !this.swarm.focus && this.swarm.busy <= 0
    this.mine.grapple.update(dt, aim, this.muzzle, reel, state.grappleTier, r)
    this.connect(left, l, reel, dt)
    lens.material.uniforms.uStrike!.value = this.lens
    this.effects.update(dt, t, this.mine, this.swarm)
  }
}
