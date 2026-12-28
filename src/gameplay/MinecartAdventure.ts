import * as T from 'three'
import { GEM_IDS, type ComfortSpeed } from '../types/contracts'
import { buildCrystalCathedral, comfortOverlay, minecartCockpit } from '../assets/Cathedral'
import { critters } from '../assets/Critters'
import { HAMMER_TIP, type hands } from '../assets/Equipment'
import { MinecartTrackController } from './MinecartTrackController'
import { BoomerangThrow } from './BoomerangThrow'
import { Ink } from './ImpactBatch'
import type { QuarryPlay } from './QuarryPlay'
import type { RideGuideSource } from '../core/PerfBudgetHUD'

type Hand = ReturnType<typeof hands>
export type RidePhase = 'idle' | 'entering' | 'riding' | 'altar' | 'celebrating' | 'exiting'

const BAT_COUNT = 4
const SHOT_COUNT = 4

class EscortBat {
  alive = false
  hp = 2
  flash = 0
  phase = 0
  side = 1
  respawn = 0
  readonly world = new T.Vector3()
}

class RideShot {
  active = false
  age = 0
  duration = 0.16
  readonly from = new T.Vector3()
  readonly to = new T.Vector3()
  readonly current = new T.Vector3()
  readonly tail = new T.Vector3()
}

export class MinecartAdventure {
  readonly track = new MinecartTrackController()
  readonly world = buildCrystalCathedral(this.track.curve)
  readonly cockpit = minecartCockpit()
  readonly bats = critters('crystal_bat', BAT_COUNT)
  readonly overlay = comfortOverlay()
  readonly cartPosition = new T.Vector3()
  readonly cartQuaternion = new T.Quaternion()
  readonly flight = new BoomerangThrow()
  phase: RidePhase = 'idle'
  progress = 0
  vignette = 0
  moonstoneHp = 2
  rideGems = 0

  private timer = 0
  private swapped = false
  private pulseCooldown = 0
  private strikeCooldown = 0
  private swing = 0
  private lastHand = new T.Vector3()
  private localHand = new T.Vector3()
  private handSampled = false
  private prevTrigger = false
  private thrownWhileHeld = false
  private prevPull = false
  private escort = Array.from({ length: BAT_COUNT }, () => new EscortBat())
  private shots = Array.from({ length: SHOT_COUNT }, () => new RideShot())
  private pivot = new T.Object3D()
  private tmp = new T.Vector3()
  private dir = new T.Vector3()
  private right = new T.Vector3()
  private up = new T.Vector3()
  private forward = new T.Vector3()
  private muzzle = new T.Vector3()
  private hammerPos = new T.Vector3()
  private flightTarget = new T.Vector3()
  private beamTip = new T.Vector3()
  private guideOut: { active: boolean; headline: string; detail: string; control: string } = {
    active: false,
    headline: '',
    detail: '',
    control: '',
  }
  private cockpitMat: T.ShaderMaterial | null = null
  onSwapScene: ((inCathedral: boolean) => void) | null = null
  onFinished: (() => void) | null = null

  constructor(
    scene: T.Scene,
    private game: QuarryPlay,
  ) {
    this.world.root.visible = false
    this.cockpit.visible = false
    this.bats.visible = false
    this.overlay.visible = false
    const hull = this.cockpit.children[0]
    if (hull instanceof T.Mesh && hull.material instanceof T.ShaderMaterial && hull.material.uniforms?.uSkin)
      this.cockpitMat = hull.material
    scene.add(this.world.root, this.cockpit, this.bats, this.overlay)
    this.syncTrackCrystals()
  }

  get active() {
    return this.phase !== 'idle'
  }

  get inCathedral() {
    return (
      this.phase === 'riding' ||
      this.phase === 'altar' ||
      this.phase === 'celebrating' ||
      (this.phase === 'entering' && this.swapped) ||
      (this.phase === 'exiting' && !this.swapped)
    )
  }

  get swingProgress() {
    return this.swing
  }

  start() {
    if (this.phase !== 'idle' || this.game.engine.getState().currentAct < 4) return false
    this.phase = 'entering'
    this.timer = 0
    this.swapped = false
    this.progress = 0
    this.vignette = 0
    this.moonstoneHp = 2
    this.rideGems = 0
    this.pulseCooldown = this.strikeCooldown = this.swing = 0
    this.handSampled = this.prevTrigger = this.thrownWhileHeld = this.prevPull = false
    this.flight.reset()
    this.track.startRun(this.game.engine.getState().comfortSpeed)
    this.resetWorldEntities()
    this.game.feedback.playPortalOpen('wall')
    return true
  }

  abort() {
    if (this.phase === 'idle') return
    this.phase = 'idle'
    this.swapped = false
    this.flight.reset()
    this.world.root.visible = false
    this.cockpit.visible = false
    this.bats.visible = false
    this.overlay.visible = false
    this.overlay.material.uniforms.uVeil!.value = 0
    this.overlay.material.uniforms.uVignette!.value = 0
    this.overlay.material.uniforms.uAurora!.value = 0
    this.onSwapScene?.(false)
  }

  toggleSpeed(): ComfortSpeed {
    const next: ComfortSpeed =
      this.game.engine.getState().comfortSpeed === 'standard' ? 'gentle' : 'standard'
    this.game.engine.setComfortSpeed(next)
    this.track.setSpeedMode(next)
    this.game.storage.save(this.game.engine)
    this.game.message(
      next === 'gentle' ? '矿车速度已切换：轻柔慢速（超低眩晕）' : '矿车速度已切换：标准观光',
      2.6,
    )
    return next
  }

  private resetWorldEntities() {
    for (let i = 0; i < this.world.sites.length; i++) {
      const s = this.world.sites[i]!
      s.hp = 1
      s.fractured = false
      s.flash = 0
    }
    this.world.moonstone.visible = true
    this.world.moonstone.scale.setScalar(2.15)
    for (let i = 0; i < this.escort.length; i++) {
      const b = this.escort[i]!
      b.alive = true
      b.hp = 2
      b.flash = 0
      b.phase = i * 1.57
      b.side = i % 2 === 0 ? -1 : 1
      b.respawn = 0
    }
    for (let i = 0; i < this.shots.length; i++) this.shots[i]!.active = false
    this.syncTrackCrystals()
  }

  private syncTrackCrystals() {
    const attr = this.world.trackCrystals.geometry.attributes.aLoot!
    const sites = this.world.sites
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i]!
      const scale = s.fractured ? 0.0001 : s.scale
      this.pivot.position.copy(s.world)
      this.pivot.rotation.set(0, s.id * 1.1, s.id % 2 === 0 ? 0.28 : -0.28)
      this.pivot.scale.setScalar(scale)
      this.pivot.updateMatrix()
      this.world.trackCrystals.setMatrixAt(i, this.pivot.matrix)
      attr.setXYZ(i, GEM_IDS.indexOf(s.gemId), s.flash, s.fractured ? 0 : 1)
    }
    this.world.trackCrystals.instanceMatrix.needsUpdate = true
    attr.needsUpdate = true
  }

  guideInfo(): RideGuideSource {
    this.guideOut.active = this.active
    if (this.phase === 'entering') {
      this.guideOut.headline = '正在穿过终极星门 · 登上木铜探险矿车…'
      this.guideOut.detail = '全程严格零侧翻 + 弯道柔光暗角保护，随时可切换轻柔慢速'
      this.guideOut.control = '即将启程'
    } else if (this.phase === 'riding') {
      const pct = Math.round(this.progress * 100)
      this.guideOut.headline =
        pct < 30
          ? '晶窟矿车启程！按住右扳机轻甩掷出回旋锤碎巨晶，左手磁吸宝石雨 (' + pct + '%)'
          : pct < 70
            ? '穿越天窗大峡谷！右甩回旋锤 / 左脉冲点射伴飞水晶蝙蝠 (' + pct + '%)'
            : '地心圣殿祭坛就在前方！继续掷锤狂吸满天宝石雨 (' + pct + '%)'
      this.guideOut.detail = '本趟已收集 ' + this.rideGems + ' 颗珍稀晶粒 · 右甩锤碎巨晶 / 左打晶蝠并磁吸'
      this.guideOut.control = '右扳机轻甩/松开掷锤 · 左扳机/E 射击并磁吸 · X/C 切换慢速'
    } else if (this.phase === 'altar') {
      this.guideOut.headline = '终局时刻！轻甩右手回旋晶锤，击响悬空的【地心月光主晶】！'
      this.guideOut.detail = '还差 ' + this.moonstoneHp + ' 击即可唤醒地心极光、迎来圆满通关！'
      this.guideOut.control = '右扳机轻甩/松开掷锤 · 桌面点击或按 F/空格 掷向月光主晶'
    } else if (this.phase === 'celebrating' || this.phase === 'exiting') {
      this.guideOut.headline = '★ 地心月光主晶已唤醒！极光正带你返回温暖的现实房间…'
      this.guideOut.detail = '你的现实桌面将落成「6 大主角宝石永久典藏展台」'
      this.guideOut.control = '尽情欣赏终局星光'
    }
    return this.guideOut
  }

  private spawnShot(from: T.Vector3, to: T.Vector3) {
    for (let i = 0; i < this.shots.length; i++) {
      const s = this.shots[i]!
      if (s.active) continue
      s.active = true
      s.age = 0
      s.duration = T.MathUtils.clamp(0.09 + from.distanceTo(to) * 0.012, 0.11, 0.2)
      s.from.copy(from)
      s.to.copy(to)
      s.current.copy(from)
      s.tail.copy(from)
      return
    }
  }

  private shatterCrystal(index: number) {
    const s = this.world.sites[index]!
    if (s.fractured) return false
    s.fractured = true
    s.hp = 0
    s.flash = 1
    this.syncTrackCrystals()
    this.game.feedback.playStrike(index % 5, true, 'right')
    this.game.effects.collect(s.world, true)
    // Shower 3 gems directly into the player's magnetic field ahead of the cart!
    this.tmp.copy(this.cartPosition).addScaledVector(this.forward, 2.2)
    this.tmp.y += 1.25
    this.dir.subVectors(this.tmp, s.world).normalize()
    this.game.mine.grapple.scatter(s.gemId, s.world, this.tmp, this.dir, 0.75, 3, false)
    this.rideGems += 3
    return true
  }

  manualStrike(ray: T.Ray) {
    if (this.phase === 'altar') return this.hitMoonstone()
    if (this.phase !== 'riding') return false
    return this.throwAt(ray)
  }

  private hitMoonstone() {
    if (this.strikeCooldown > 0 || this.phase !== 'altar') return false
    this.strikeCooldown = 0.24
    this.swing = 1
    this.flight.launch(this.hammerPos, this.world.altarCenter, null, 1.35, true, false, false)
    this.moonstoneHp--
    this.game.feedback.playStrike(4 - this.moonstoneHp, this.moonstoneHp <= 0, 'right')
    this.game.effects.launch()
    this.game.effects.collect(this.world.altarCenter, true)
    if (this.moonstoneHp <= 0) {
      this.phase = 'celebrating'
      this.timer = 0
      this.world.moonstone.visible = false
      this.game.feedback.playFinaleChord()
      this.game.mine.grapple.scatter(
        'heart_moonstone',
        this.world.altarCenter,
        this.tmp.copy(this.cartPosition).addScaledVector(this.forward, 1.5),
        this.dir.copy(this.forward).negate(),
        0.9,
        6,
        false,
      )
    }
    return true
  }

  private throwAt(ray: T.Ray) {
    if (this.strikeCooldown > 0 || this.flight.active) return false
    if (this.tryStrikeCrystal(ray)) return true
    // Also allow throwing the boomerang directly at escort crystal bats!
    let bestBat: EscortBat | null = null
    let bestScore = 0.72
    for (let i = 0; i < this.escort.length; i++) {
      const b = this.escort[i]!
      if (!b.alive) continue
      this.tmp.subVectors(b.world, ray.origin).normalize()
      const align = this.tmp.dot(ray.direction)
      if (align > bestScore) {
        bestScore = align
        bestBat = b
      }
    }
    if (bestBat) {
      this.strikeCooldown = 0.22
      this.swing = 1
      this.flight.launch(this.hammerPos, bestBat.world, null, 1.45, false, false, false)
      this.game.effects.launch()
      bestBat.hp = 0
      bestBat.alive = false
      bestBat.respawn = 5.5
      this.game.feedback.playStrike(4, true, 'right')
      this.game.effects.collect(bestBat.world, true)
      this.tmp.copy(this.cartPosition).addScaledVector(this.forward, 2.0)
      this.tmp.y += 1.2
      this.dir.subVectors(this.tmp, bestBat.world).normalize()
      this.game.mine.grapple.scatter('star_sapphire', bestBat.world, this.tmp, this.dir, 0.65, 2, false)
      this.rideGems += 2
      return true
    }
    // Open-air throw in the cathedral: always physically spin out and return!
    this.strikeCooldown = 0.22
    this.swing = 1
    ray.at(3.4, this.flightTarget)
    this.flight.launch(this.hammerPos, this.flightTarget, null, 1.3, false, false, false)
    this.game.effects.launch()
    this.game.feedback.pulseSwing()
    return true
  }

  private tryStrikeCrystal(ray: T.Ray) {
    if (this.strikeCooldown > 0) return false
    let best = -1
    let bestScore = -Infinity
    for (let i = 0; i < this.world.sites.length; i++) {
      const s = this.world.sites[i]!
      if (s.fractured) continue
      const dist = s.world.distanceTo(this.cartPosition)
      if (dist > 17 || dist < 0.8) continue
      this.tmp.subVectors(s.world, ray.origin).normalize()
      const align = this.tmp.dot(ray.direction)
      if (align < 0.72) continue
      const score = align - dist * 0.014
      if (score > bestScore) {
        bestScore = score
        best = i
      }
    }
    if (best < 0) return false
    this.strikeCooldown = 0.22
    this.swing = 1
    this.flight.launch(this.hammerPos, this.world.sites[best]!.world, null, 1.45, false, false, false)
    this.game.effects.launch()
    return this.shatterCrystal(best)
  }

  private tryPulseShot(ray: T.Ray) {
    if (this.pulseCooldown > 0) return false
    // Prefer escort crystal bats first, then trackside crystals!
    let bestBat: EscortBat | null = null
    let bestScore = 0.82
    for (let i = 0; i < this.escort.length; i++) {
      const b = this.escort[i]!
      if (!b.alive) continue
      this.tmp.subVectors(b.world, ray.origin).normalize()
      const align = this.tmp.dot(ray.direction)
      if (align > bestScore) {
        bestScore = align
        bestBat = b
      }
    }
    if (bestBat) {
      this.pulseCooldown = 0.22
      this.spawnShot(this.muzzle, bestBat.world)
      this.game.feedback.playPulse(2)
      bestBat.hp--
      bestBat.flash = 1
      if (bestBat.hp <= 0) {
        bestBat.alive = false
        bestBat.respawn = 5.5
        this.game.feedback.playStrike(4, true, 'left')
        this.game.effects.collect(bestBat.world, true)
        this.tmp.copy(this.cartPosition).addScaledVector(this.forward, 2.0)
        this.tmp.y += 1.2
        this.dir.subVectors(this.tmp, bestBat.world).normalize()
        this.game.mine.grapple.scatter('star_sapphire', bestBat.world, this.tmp, this.dir, 0.65, 2, false)
        this.rideGems += 2
      } else {
        this.game.feedback.playStrike(2, false, 'left')
      }
      return true
    }
    // Also let left pulse blast nearby trackside crystals effortlessly!
    let bestCrystal = -1
    bestScore = 0.86
    for (let i = 0; i < this.world.sites.length; i++) {
      const s = this.world.sites[i]!
      if (s.fractured) continue
      const dist = s.world.distanceTo(this.cartPosition)
      if (dist > 18 || dist < 1.0) continue
      this.tmp.subVectors(s.world, ray.origin).normalize()
      const align = this.tmp.dot(ray.direction)
      if (align > bestScore) {
        bestScore = align
        bestCrystal = i
      }
    }
    if (bestCrystal >= 0) {
      this.pulseCooldown = 0.24
      this.spawnShot(this.muzzle, this.world.sites[bestCrystal]!.world)
      this.game.feedback.playPulse(2)
      return this.shatterCrystal(bestCrystal)
    }
    return false
  }

  private updateBats(dt: number, t: number) {
    this.bats.count = 0
    if (this.phase !== 'riding' && this.phase !== 'altar') {
      this.bats.visible = false
      return
    }
    const mood = this.bats.geometry.attributes.aMood!
    for (let i = 0; i < this.escort.length; i++) {
      const b = this.escort[i]!
      b.flash = Math.max(0, b.flash - dt * 4)
      if (!b.alive) {
        b.respawn -= dt
        if (b.respawn <= 0 && this.phase === 'riding' && this.progress < 0.85) {
          b.alive = true
          b.hp = 2
        }
        continue
      }
      const ahead = 5.2 + 2.4 * Math.sin(t * 0.7 + b.phase) + (i % 2) * 1.9
      const sway = b.side * (1.85 + 0.9 * Math.sin(t * 1.3 + b.phase))
      const lift = 2.05 + 0.55 * Math.cos(t * 1.6 + b.phase)
      b.world
        .copy(this.cartPosition)
        .addScaledVector(this.forward, ahead)
        .addScaledVector(this.right, sway)
        .addScaledVector(this.up, lift)
      this.pivot.position.copy(b.world)
      this.pivot.lookAt(this.cartPosition.x, this.cartPosition.y + 1.35, this.cartPosition.z)
      this.pivot.scale.setScalar(0.36 * (1 - 0.16 * b.flash))
      this.pivot.updateMatrix()
      mood.setXYZ(this.bats.count, b.flash, 0.35, b.phase)
      this.bats.setMatrixAt(this.bats.count++, this.pivot.matrix)
    }
    this.bats.visible = this.bats.count > 0
    if (this.bats.visible) {
      this.bats.instanceMatrix.needsUpdate = true
      mood.needsUpdate = true
    }
  }

  private updateRibbon(left: Hand, ray: T.Ray | null, held: boolean) {
    const ribbon = left.tool.children[1] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
    const links = ribbon.material.uniforms.uLinks!.value as T.Vector4[]
    const g = this.game.mine.grapple
    if (held && !this.prevPull && ray) this.game.feedback.playGrappleCast()
    this.prevPull = held
    const pulling = g.pulling > 0
    const active = !!ray && (held || pulling)
    if (g.links[0]) this.beamTip.copy(g.links[0]!.position)
    else if (ray && active) ray.at(5.5, this.beamTip)
    else this.beamTip.copy(this.muzzle)
    for (let i = 0; i < 4; i++) {
      const item = g.links[i],
        tip = links[i]!
      if (item) tip.set(item.position.x, item.position.y, item.position.z, 1)
      else if (active && ray)
        tip.set(this.beamTip.x, this.beamTip.y, this.beamTip.z, i === 0 ? 0.94 : 0.62)
      else tip.w = i === 0 ? -1 : 0
    }
    if (ribbon.material.uniforms.uVortex) {
      ribbon.material.uniforms.uVortex.value = active ? (pulling ? 1 : 0.72) : 0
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
    trigger: boolean,
    xr: boolean,
  ) {
    if (this.phase === 'idle') return
    this.timer += dt
    this.pulseCooldown = Math.max(0, this.pulseCooldown - dt)
    this.strikeCooldown = Math.max(0, this.strikeCooldown - dt)
    this.swing = Math.max(0, this.swing - dt * 2.4)

    let veil = 0
    let aurora = 0
    if (this.phase === 'entering') {
      if (this.timer < 0.6) {
        veil = this.timer / 0.6
      } else if (!this.swapped) {
        this.swapped = true
        this.world.root.visible = true
        this.cockpit.visible = true
        this.game.mine.grapple.reset()
        const sample = this.track.update(0)
        this.cartPosition.fromArray(sample.position)
        this.cartQuaternion.fromArray(sample.quaternion)
        this.cockpit.position.copy(this.cartPosition)
        this.cockpit.quaternion.copy(this.cartQuaternion)
        this.onSwapScene?.(true)
        veil = 1
      } else if (this.timer < 1.2) {
        veil = 1 - (this.timer - 0.6) / 0.6
      } else {
        this.phase = 'riding'
        this.timer = 0
        veil = 0
      }
    } else if (this.phase === 'riding') {
      const sample = this.track.update(dt)
      this.progress = sample.progress
      this.vignette = sample.vignetteStrength
      this.cartPosition.fromArray(sample.position)
      this.cartQuaternion.fromArray(sample.quaternion)
      if (sample.finished) {
        this.phase = 'altar'
        this.timer = 0
        this.vignette = 0
        this.game.feedback.playPortalOpen('ceiling')
      }
    } else if (this.phase === 'altar') {
      this.vignette = T.MathUtils.damp(this.vignette, 0, 6, dt)
      this.world.moonstone.rotation.y += dt * 0.9
      this.world.moonstone.position.y = this.world.altarCenter.y + 0.16 * Math.sin(t * 2.1)
    } else if (this.phase === 'celebrating') {
      aurora = Math.sin(Math.min(1, this.timer / 2.2) * Math.PI)
      if (this.timer >= 2.2) {
        this.phase = 'exiting'
        this.timer = 0
        this.swapped = false
      }
    } else if (this.phase === 'exiting') {
      if (this.timer < 0.65) {
        veil = this.timer / 0.65
      } else if (!this.swapped) {
        this.swapped = true
        this.world.root.visible = false
        this.cockpit.visible = false
        this.bats.visible = false
        this.game.mine.grapple.reset()
        this.game.completeFinale(0)
        this.onSwapScene?.(false)
        this.onFinished?.()
        veil = 1
      } else if (this.timer < 1.3) {
        veil = 1 - (this.timer - 0.65) / 0.65
      } else {
        this.phase = 'idle'
        this.overlay.visible = false
        return
      }
    }

    this.overlay.visible = veil > 0.002 || this.vignette > 0.002 || aurora > 0.002
    this.overlay.material.uniforms.uVeil!.value = veil
    this.overlay.material.uniforms.uVignette!.value = this.vignette
    this.overlay.material.uniforms.uAurora!.value = aurora

    if (!this.inCathedral) return

    this.cockpit.position.copy(this.cartPosition)
    this.cockpit.quaternion.copy(this.cartQuaternion)
    if (this.cockpitMat) this.cockpitMat.uniforms.uSkin!.value = this.game.activeSkinIndex
    this.forward.set(0, 0, -1).applyQuaternion(this.cartQuaternion).normalize()
    this.right.set(1, 0, 0).applyQuaternion(this.cartQuaternion).normalize()
    this.up.set(0, 1, 0).applyQuaternion(this.cartQuaternion).normalize()
    this.world.sky.position.copy(this.cartPosition)

    left.root.updateWorldMatrix(true, true)
    right.root.updateWorldMatrix(true, true)
    this.muzzle.set(0, 0.146, 0).applyMatrix4(left.tool.matrixWorld)
    this.hammerPos.fromArray(HAMMER_TIP).applyMatrix4(right.root.matrixWorld)

    // VR right-hand hold-trigger flick or trigger release physically throws the boomerang hammer!
    // Measure cart-relative local hand motion so the minecart's 6-8 m/s travel velocity never skews flick detection.
    if (xr && r) {
      this.localHand
        .fromArray(HAMMER_TIP)
        .multiply(right.root.scale)
        .applyQuaternion(right.root.quaternion)
        .add(right.root.position)
      const moved = this.handSampled ? this.tmp.subVectors(this.localHand, this.lastHand).length() : 0
      this.lastHand.copy(this.localHand)
      this.handSampled = true
      const speed = dt > 0.0001 ? moved / dt : 0
      const justPressed = trigger && !this.prevTrigger
      const released = !trigger && this.prevTrigger
      this.prevTrigger = trigger
      if (justPressed) this.thrownWhileHeld = false
      const flicked = trigger && !this.thrownWhileHeld && speed >= 0.48 && speed < 15.0 && moved <= 0.24
      const releaseThrow = released && !this.thrownWhileHeld
      if (flicked || releaseThrow) {
        let threw = false
        if (this.phase === 'altar') threw = this.hitMoonstone()
        else if (this.phase === 'riding') threw = this.throwAt(r)
        if (threw && flicked) this.thrownWhileHeld = true
      }
    }

    this.flight.update(dt, this.hammerPos)
    if (this.flight.justCaught) this.game.feedback.playCatch(0)
    this.flight.pose(right.tool, right.root)

    // Left trigger shoots homing pulses at escort bats / crystals AND vacuums showering gems!
    if (pull && l && this.phase === 'riding') this.tryPulseShot(l)
    this.updateBats(dt, t)

    // Auto-collect gems flying close to the cart while left magnetic grapple pulls all others!
    const g = this.game.mine.grapple
    g.update(dt, l, this.muzzle, pull || this.phase === 'celebrating', 2, r)
    this.updateRibbon(left, l, pull)

    // Render pulse shots, flying boomerang glow, and altar target marker into shared ImpactBatch (0 extra draws!).
    const fx = this.game.effects
    fx.muzzle.copy(this.muzzle)
    fx.tip.copy(this.flight.active ? this.flight.current : this.hammerPos)
    fx.aimEnabled = false
    fx.showPointer = false
    fx.beamStrength = pull && l ? 0.9 : 0
    fx.beamPulling = g.pulling > 0
    fx.beamEnd.copy(this.beamTip)
    fx.showBeacon = this.phase === 'altar'
    if (fx.showBeacon) fx.guideBeacon.copy(this.world.moonstone.position)
    fx.update(dt, t, this.game.mine)

    // Append active minecart pulse bolts and boomerang flight trail onto ImpactBatch.
    let drewShot = false
    if (this.flight.active) {
      fx.ink.add(Ink.arc, this.flight.current, 0.14, 1.15, t, 0.025, 1.32)
      fx.ink.add(Ink.trail, this.hammerPos, 0.024, 0.72, t, 0, 1, this.flight.current)
      drewShot = true
    }
    for (let i = 0; i < this.shots.length; i++) {
      const s = this.shots[i]!
      if (!s.active) continue
      s.age += dt
      const u = Math.min(1, s.age / s.duration)
      s.tail.lerpVectors(s.from, s.to, Math.max(0, u - 0.35))
      s.current.lerpVectors(s.from, s.to, u)
      fx.ink.add(Ink.comet, s.tail, 0.032, 0.95, t, 0.004, 1, s.current)
      fx.ink.add(Ink.bolt, s.current, 0.085, 1, t, 0.02)
      drewShot = true
      if (u >= 1) s.active = false
    }
    if (drewShot) fx.ink.flush()
  }
}
