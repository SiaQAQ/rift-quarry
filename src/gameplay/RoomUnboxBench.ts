/**
 * 《裂隙寻晶 / Rift Quarry》MR 客厅原石开箱台（RoomUnboxBench）
 *
 * 管理玩家从岩壁/暗格拔河拽出、悬停在现实客厅正前方 0.65m 的两种高潮开箱体验：
 * 1. 「亲手砸开神秘晶洞（Geode）」：
 *    - 2 个手绘哑光低模石壳半球合批为 1 DrawCall（≤ 120 单眼三角面），隙间透出彩光；
 *    - 第 1 锤（45ms 顿帧）：上半壳炸飞，露出内部璀璨宝石/古物一角；
 *    - 第 2 锤（45ms 顿帧）：下半壳粉碎，绽放 70% 高稀有/金冠/闪光矿物、20% 3D 古代遗物、
 *      或 10% 彩蛋蹦出受惊盘旋 5 秒的迷你「黄金财宝蝠」（拦住爆宝石雨）！
 * 2. 「挥手拂尘清扫古物（Dust Brushing）」：
 *    - 复用 HarvestEffects.relicInspection 对应 3D 古代遗物（0 新增模型/DrawCall）+ uDust 着色器尘粉层；
 *    - 右手近距离来回轻挥 / 桌面鼠标来回划过 3–4 下，灰粉簌簌飘落（uDust: 1.0 → 0.0）拭出真容！
 *
 * 严格遵循 Art Bible（零黑描边、零 T.BackSide、零实时阴影、暗部 L >= 16%）与 Zero-GC 帧循环红线。
 */

import * as T from 'three'
import { GEM_IDS, type GemId } from '../types/contracts'
import {
  V3_STAGE_A_CONFIG,
  type MineralId,
  type RelicId,
  type UnboxKind,
  type UnboxPhase,
} from '../types/contracts-v2'
import { brushNoise, clock, output } from '../shaders/HandcraftedCelRockShader'
import { Ink, type ImpactBatch } from './ImpactBatch'

function buildGeodeShellGeometry(): T.BufferGeometry {
  const positions: number[] = []
  const pigments: number[] = []
  const shadows: number[] = []
  const halves: number[] = []
  const localY: number[] = []

  const litTop = new T.Color().setHex(0x8899a6, T.LinearSRGBColorSpace)
  const shadeTop = new T.Color().setHex(0x46556b, T.LinearSRGBColorSpace)
  const litBot = new T.Color().setHex(0x7c8d9a, T.LinearSRGBColorSpace)
  const shadeBot = new T.Color().setHex(0x3f4e64, T.LinearSRGBColorSpace)

  const pushTri = (a: T.Vector3, b: T.Vector3, c: T.Vector3, halfSign: number, gain: number) => {
    const lit = halfSign > 0 ? litTop : litBot
    const sh = halfSign > 0 ? shadeTop : shadeBot
    for (const v of [a, b, c]) {
      positions.push(v.x, v.y, v.z)
      pigments.push(lit.r * gain, lit.g * gain, lit.b * gain)
      shadows.push(sh.r * gain, sh.g * gain, sh.b * gain)
      halves.push(halfSign)
      localY.push(v.y)
    }
  }

  // Faceted hand-carved 6-sided stone dome for each hemisphere (top +1, bottom -1).
  // Total triangles: 2 halves * (6*2 side + 6 cap + 4 flat fracture) = 44 * 2 = 88 tris (<< 140 budget!).
  const sides = 6
  const radius = 0.135
  const buildHalf = (sign: 1 | -1) => {
    const eq: T.Vector3[] = []
    const mid: T.Vector3[] = []
    const pole = new T.Vector3(0, sign * radius * 0.96, 0)
    const center = new T.Vector3(0, sign * 0.008, 0)
    for (let i = 0; i < sides; i++) {
      const a = (i * Math.PI * 2) / sides + (sign > 0 ? 0.12 : -0.08)
      const jitter = 1 + 0.09 * Math.sin(i * 2.7 + sign)
      const jagged = 0.008 + 0.011 * Math.sin(i * 3.1)
      eq.push(new T.Vector3(Math.cos(a) * radius * jitter, sign * jagged, Math.sin(a) * radius * jitter))
      const rMid = radius * 0.72 * (1 + 0.07 * Math.cos(i * 2.3))
      mid.push(new T.Vector3(Math.cos(a + 0.22) * rMid, sign * radius * 0.64, Math.sin(a + 0.22) * rMid))
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides
      const g = 0.93 + 0.12 * Math.sin(i * 1.9 + sign)
      if (sign > 0) {
        pushTri(eq[i]!, eq[j]!, mid[j]!, sign, g)
        pushTri(eq[i]!, mid[j]!, mid[i]!, sign, g)
        pushTri(mid[i]!, mid[j]!, pole, sign, g * 1.04)
        // Inner fracture rim facing downward when top splits open (front-facing outward normal)
        pushTri(center, eq[j]!, eq[i]!, sign, 0.86)
      } else {
        pushTri(eq[j]!, eq[i]!, mid[i]!, sign, g)
        pushTri(eq[j]!, mid[i]!, mid[j]!, sign, g)
        pushTri(mid[j]!, mid[i]!, pole, sign, g * 0.96)
        pushTri(center, eq[i]!, eq[j]!, sign, 0.86)
      }
    }
  }
  buildHalf(1)
  buildHalf(-1)

  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setAttribute('pigment', new T.Float32BufferAttribute(pigments, 3))
  geo.setAttribute('shade', new T.Float32BufferAttribute(shadows, 3))
  geo.setAttribute('aShellHalf', new T.Float32BufferAttribute(halves, 1))
  geo.setAttribute('aLocalY', new T.Float32BufferAttribute(localY, 1))
  geo.computeVertexNormals()
  return geo
}

function createGeodeShellMaterial(): T.ShaderMaterial {
  return new T.ShaderMaterial({
    name: 'GeodeStoneShell',
    uniforms: {
      brushNoise: { value: brushNoise() },
      uTime: clock,
      uLightDir: { value: new T.Vector3(-0.48, 0.82, 0.36).normalize() },
      uTopSplit: { value: new T.Vector4(0, 0, 0, 1) },
      uBotSplit: { value: new T.Vector4(0, 0, 0, 1) },
      uCrackColor: { value: new T.Color(0xc58cf6) },
      uCrackGlow: { value: 0.65 },
      uHitFlash: { value: 0 },
    },
    vertexShader: `
      attribute vec3 pigment, shade;
      attribute float aShellHalf, aLocalY;
      uniform vec4 uTopSplit, uBotSplit;
      varying vec3 vWorld, vNormal, vLit, vShade;
      varying float vLocalY, vHalf;
      varying vec2 vPaint;
      void main(){
        vec4 sp = aShellHalf > 0. ? uTopSplit : uBotSplit;
        vec3 p = position * sp.w + sp.xyz;
        vPaint = vec2(dot(position, vec3(7., 2.2, 4.4)), dot(position, vec3(-1.4, 7., 4.6)));
        vWorld = (modelMatrix * vec4(p, 1.)).xyz;
        vNormal = normalize(vec3(vec4(normalMatrix * normal, 0.) * viewMatrix));
        vLit = pigment;
        vShade = shade;
        vLocalY = aLocalY;
        vHalf = aShellHalf;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
      }
    `,
    fragmentShader: `
      uniform sampler2D brushNoise;
      uniform vec3 uLightDir, uCrackColor;
      uniform float uTime, uCrackGlow, uHitFlash;
      varying vec3 vWorld, vNormal, vLit, vShade;
      varying float vLocalY, vHalf;
      varying vec2 vPaint;
      void main(){
        float brush = texture2D(brushNoise, vPaint * 1.4).r;
        float n = (brush - 0.5) * 0.06;
        float ndl = dot(vNormal, uLightDir);
        float wrapped = clamp((ndl + 0.42 + n) / 1.42, 0.0, 1.0);
        float band1 = smoothstep(0.32, 0.44, wrapped);
        float band2 = smoothstep(0.72, 0.84, wrapped);
        vec3 midCol = mix(vShade, vLit, 0.58);
        vec3 col = mix(vShade, midCol, band1);
        col = mix(col, vLit, band2);
        vec3 viewDir = normalize(cameraPosition - vWorld);
        float rim = pow(1.0 - clamp(dot(vNormal, viewDir), 0., 1.), 3.2) * smoothstep(0.1, 0.7, wrapped);
        col += vec3(1.0, 0.94, 0.80) * rim * 0.24 + n * 1.2;
        // Luminous mysterious fissure along the geode equator & crack seams!
        float seam = 1.0 - smoothstep(0.008, 0.044, abs(vLocalY));
        float pulse = 0.72 + 0.28 * sin(uTime * 5.2 + vPaint.x * 2.5);
        col = mix(col, uCrackColor * 1.12, clamp(seam * uCrackGlow * pulse + rim * uCrackGlow * 0.28, 0., 0.94));
        col = mix(col, vec3(1.0, 0.98, 0.88), clamp(uHitFlash * 0.9, 0., 0.94));
        float L = 0.5 * (max(max(col.r, col.g), col.b) + min(min(col.r, col.g), col.b));
        col += max(0.16 - L, 0.0);
        gl_FragColor = vec4(clamp(col, 0.05, 1.0), 1.0);
        ${output}
      }
    `,
  })
}

export class RoomUnboxBench {
  readonly shellMesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>
  phase: UnboxPhase = 'idle'
  kind: UnboxKind = 'geode'
  readonly position = new T.Vector3()
  readonly startPos = new T.Vector3()
  readonly targetPos = new T.Vector3()

  // Prepared surprise payload (reusing Phase 2 30 minerals + 12 3D relics + 10% Golden Treasure Bat!)
  outcomeKind: 'mineral' | 'relic' | 'treasure_bat' = 'mineral'
  rewardGemId: GemId = 'nebula_amethyst'
  rewardMineralId: MineralId | null = null
  rewardRelicId: RelicId | null = null
  rewardShiny = false
  rewardCrown = false
  rewardLabel = ''
  rewardColorHex = 0xc58cf6

  // Animation & interaction timers (100% Zero-GC)
  dustLevel = 0
  spinAngle = 0
  hitStopTimer = 0
  private arriveAge = 0
  private revealAge = 0
  private crackFlash = 0
  private topFlight = 0
  private botFlight = 0
  private strikeCooldown = 0
  private brushSoundAccum = 0
  private prevRightHand = new T.Vector3()
  private hasPrevRight = false
  private prevBrushRayPt = new T.Vector3()
  private hasPrevBrushRay = false
  private temp = new T.Vector3()
  private dustPuffs = Array.from({ length: 6 }, () => ({ p: new T.Vector3(), age: 1 }))
  private dustCursor = 0

  onGeodeCrack: ((stage: 1 | 2, at: T.Vector3) => void) | null = null
  onDustStroke: ((dustRemaining: number, at: T.Vector3) => void) | null = null
  onRewardUnlocked: ((at: T.Vector3) => void) | null = null
  onTreasureBatBurst: ((at: T.Vector3) => void) | null = null

  constructor() {
    this.shellMesh = new T.Mesh(buildGeodeShellGeometry(), createGeodeShellMaterial())
    this.shellMesh.name = 'Geode Stone Shell'
    this.shellMesh.castShadow = false
    this.shellMesh.receiveShadow = false
    this.shellMesh.renderOrder = 3
    this.shellMesh.frustumCulled = false
    this.shellMesh.visible = false
  }

  get active(): boolean {
    return this.phase !== 'idle'
  }

  get showsInnerGem(): boolean {
    if (this.kind !== 'geode') return false
    if (this.outcomeKind !== 'mineral') return false
    return this.phase === 'geode_cracked' || this.phase === 'revealed'
  }

  get showsInnerRelic(): boolean {
    if (this.kind === 'dusty_relic') {
      return this.phase === 'arriving' || this.phase === 'dusty_brushing' || this.phase === 'revealed'
    }
    return this.outcomeKind === 'relic' && (this.phase === 'geode_cracked' || this.phase === 'revealed')
  }

  reset() {
    this.phase = 'idle'
    this.shellMesh.visible = false
    this.dustLevel = 0
    this.hitStopTimer = 0
    this.arriveAge = 0
    this.revealAge = 0
    this.crackFlash = 0
    this.topFlight = 0
    this.botFlight = 0
    this.strikeCooldown = 0
    this.hasPrevRight = false
    this.hasPrevBrushRay = false
    for (let i = 0; i < this.dustPuffs.length; i++) this.dustPuffs[i]!.age = 1
  }

  /**
   * Launch a yanked Geode or Dusty Ancient Relic along a smooth parabolic arc right into
   * the player's living room at 0.65m in front of their eyes!
   */
  launch(
    kind: UnboxKind,
    fromWorld: T.Vector3,
    eye: T.Vector3,
    forwardDir: T.Vector3,
    outcomeKind: 'mineral' | 'relic' | 'treasure_bat',
    gemId: GemId,
    mineralId: MineralId | null,
    relicId: RelicId | null,
    label: string,
    colorHex: number,
    isShiny = false,
    isCrown = false,
  ) {
    this.reset()
    this.kind = kind
    this.phase = 'arriving'
    this.outcomeKind = kind === 'dusty_relic' ? 'relic' : outcomeKind
    this.rewardGemId = gemId
    this.rewardMineralId = mineralId
    this.rewardRelicId = relicId
    this.rewardLabel = label
    this.rewardColorHex = colorHex
    this.rewardShiny = isShiny
    this.rewardCrown = isCrown
    this.dustLevel = kind === 'dusty_relic' ? 1.0 : 0
    this.startPos.copy(fromWorld)
    this.position.copy(fromWorld)

    this.temp.copy(forwardDir)
    this.temp.y = T.MathUtils.clamp(this.temp.y, -0.35, 0.25)
    if (this.temp.lengthSq() < 0.01) this.temp.set(0, 0, -1)
    this.temp.normalize()
    this.targetPos.copy(eye).addScaledVector(this.temp, V3_STAGE_A_CONFIG.UNBOX_HOVER_DISTANCE)
    this.targetPos.y = Math.max(0.88, eye.y - 0.14)

    const u = this.shellMesh.material.uniforms
    ;(u.uTopSplit!.value as T.Vector4).set(0, 0, 0, 1)
    ;(u.uBotSplit!.value as T.Vector4).set(0, 0, 0, 1)
    ;(u.uCrackColor!.value as T.Color).setHex(colorHex, T.LinearSRGBColorSpace)
    u.uCrackGlow!.value = 0.72
    u.uHitFlash!.value = 0
    this.shellMesh.visible = kind === 'geode'
    this.shellMesh.position.copy(this.position)
  }

  /** Ray test against the hovering Geode / Dusty Relic in the living room. */
  hitsRay(ray: T.Ray): boolean {
    if (!this.active) return false
    this.temp.subVectors(this.position, ray.origin)
    const along = this.temp.dot(ray.direction)
    if (along < 0.05 || along > 2.6) return false
    const distSq = this.temp.addScaledVector(ray.direction, -along).lengthSq()
    return distSq <= 0.24 * 0.24
  }

  /** Strike the hovering Geode (Hit 1: crack top half off -> reveal interior; Hit 2: shatter & bloom!). */
  strikeGeode(): boolean {
    if (this.strikeCooldown > 0) return false
    if (this.phase === 'revealed') {
      // Clicking/tapping a revealed treasure quickly pockets it so gameplay flows effortlessly.
      this.reset()
      return true
    }
    if (this.kind !== 'geode') return false
    if (this.phase === 'arriving') {
      // Allow crisp impatient hits near arrival!
      if (this.arriveAge < 0.25) return false
      this.position.copy(this.targetPos)
      this.phase = 'geode_intact'
    }
    if (this.phase === 'geode_intact') {
      this.phase = 'geode_cracked'
      this.crackFlash = 1
      this.hitStopTimer = V3_STAGE_A_CONFIG.HIT_STOP_SHELL_SECONDS
      this.topFlight = 0.001
      this.strikeCooldown = 0.26
      this.spawnDustPuff()
      this.onGeodeCrack?.(1, this.position)
      return true
    }
    if (this.phase === 'geode_cracked') {
      this.crackFlash = 1
      this.hitStopTimer = V3_STAGE_A_CONFIG.HIT_STOP_SHELL_SECONDS
      this.botFlight = 0.001
      this.strikeCooldown = 0.26
      this.spawnDustPuff()
      this.onGeodeCrack?.(2, this.position)
      if (this.outcomeKind === 'treasure_bat') {
        const burstAt = this.temp.copy(this.position)
        this.reset()
        this.onTreasureBatBurst?.(burstAt)
      } else {
        this.phase = 'revealed'
        this.revealAge = 0
        this.onRewardUnlocked?.(this.position)
      }
      return true
    }
    return false
  }

  /** Apply a brush sweep on a Dusty Ancient Relic (reduces uDust: 1.0 -> 0.0 and triggers warm dust motes!). */
  applyDustBrush(amount: number): boolean {
    if (this.kind !== 'dusty_relic') return false
    if (this.phase === 'arriving' && this.arriveAge >= 0.25) {
      this.position.copy(this.targetPos)
      this.phase = 'dusty_brushing'
    }
    if (this.phase !== 'dusty_brushing') return false
    const prev = this.dustLevel
    this.dustLevel = Math.max(0, this.dustLevel - amount)
    const delta = prev - this.dustLevel
    if (delta <= 0.001) return false
    this.brushSoundAccum += delta
    if (this.brushSoundAccum >= 0.16 || this.dustLevel <= 0.02) {
      this.brushSoundAccum = 0
      this.spawnDustPuff()
      this.onDustStroke?.(this.dustLevel, this.position)
    }
    if (this.dustLevel <= 0.02) {
      this.dustLevel = 0
      this.phase = 'revealed'
      this.revealAge = 0
      this.onRewardUnlocked?.(this.position)
    }
    return true
  }

  /** VR real-hand physical proximity hit for Geode & proximity wave brushing for Dusty Relic! */
  interactWithHand(dt: number, rightHandPos: T.Vector3 | null, pointerRay: T.Ray | null, isDesktop: boolean) {
    if (!this.active || dt <= 0) {
      this.hasPrevRight = false
      this.hasPrevBrushRay = false
      return
    }
    if (rightHandPos && !isDesktop) {
      const dist = rightHandPos.distanceTo(this.position)
      if (this.hasPrevRight) {
        const move = this.temp.subVectors(rightHandPos, this.prevRightHand).length()
        const speed = move / Math.max(0.004, dt)
        if (this.kind === 'geode' && (this.phase === 'geode_intact' || this.phase === 'geode_cracked')) {
          if (dist < 0.24 && speed > 0.42) {
            this.strikeGeode()
          }
        } else if (this.kind === 'dusty_relic' && this.phase === 'dusty_brushing') {
          if (dist < 0.34 && speed > 0.22) {
            this.applyDustBrush(move * 1.45)
          }
        }
      }
      this.prevRightHand.copy(rightHandPos)
      this.hasPrevRight = true
    } else {
      this.hasPrevRight = false
    }

    // Desktop mouse hover-swipe dust brushing across the hovering Dusty Relic!
    if (isDesktop && pointerRay && this.kind === 'dusty_relic' && this.phase === 'dusty_brushing') {
      if (this.hitsRay(pointerRay)) {
        const dist = pointerRay.origin.distanceTo(this.position)
        pointerRay.at(dist, this.temp)
        if (this.hasPrevBrushRay) {
          const swipe = this.temp.distanceTo(this.prevBrushRayPt)
          if (swipe > 0.008 && swipe < 0.45) {
            this.applyDustBrush(swipe * 2.15)
          }
        }
        this.prevBrushRayPt.copy(this.temp)
        this.hasPrevBrushRay = true
      } else {
        this.hasPrevBrushRay = false
      }
    } else {
      this.hasPrevBrushRay = false
    }
  }

  private spawnDustPuff() {
    const slot = this.dustPuffs[this.dustCursor++ % this.dustPuffs.length]!
    slot.p.copy(this.position)
    slot.age = 0
  }

  update(dt: number, elapsed: number) {
    if (!this.active) {
      this.shellMesh.visible = false
      return
    }
    this.strikeCooldown = Math.max(0, this.strikeCooldown - dt)
    this.crackFlash = Math.max(0, this.crackFlash - dt * 3.8)

    let simDt = dt
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt)
      if (dt <= 0.05) simDt = 0
    }

    this.spinAngle += simDt * (this.phase === 'revealed' ? 1.55 : 0.62)

    if (this.phase === 'arriving') {
      this.arriveAge += simDt
      const p = T.MathUtils.clamp(this.arriveAge / 0.52, 0, 1)
      const ease = 1 - (1 - p) * (1 - p)
      this.position.lerpVectors(this.startPos, this.targetPos, ease)
      this.position.y += Math.sin(Math.PI * p) * 0.22
      if (p >= 1) {
        this.position.copy(this.targetPos)
        this.phase = this.kind === 'dusty_relic' ? 'dusty_brushing' : 'geode_intact'
      }
    } else {
      this.position.copy(this.targetPos)
      this.position.y += Math.sin(elapsed * 2.1) * 0.016
    }

    if (this.phase === 'revealed') {
      this.revealAge += simDt
      if (this.revealAge >= 2.7) {
        this.reset()
        return
      }
    }

    if (this.topFlight > 0 && this.topFlight < 1) {
      this.topFlight = Math.min(1, this.topFlight + simDt * 2.4)
    }
    if (this.botFlight > 0 && this.botFlight < 1) {
      this.botFlight = Math.min(1, this.botFlight + simDt * 2.6)
    }

    // Update single-draw 2-hemisphere Geode shell shader uniforms!
    const showShell = this.kind === 'geode' && this.botFlight < 0.96
    this.shellMesh.visible = showShell
    if (showShell) {
      this.shellMesh.position.copy(this.position)
      this.shellMesh.rotation.set(0.14 * Math.sin(elapsed * 1.1), this.spinAngle, 0.08 * Math.cos(elapsed * 0.9))
      const u = this.shellMesh.material.uniforms
      const tf = this.topFlight
      const bf = this.botFlight
      ;(u.uTopSplit!.value as T.Vector4).set(tf * 0.28, tf * 0.36 - tf * tf * 0.24, tf * 0.14, Math.max(0, 1 - tf))
      ;(u.uBotSplit!.value as T.Vector4).set(-bf * 0.24, -bf * 0.34, bf * 0.12, Math.max(0, 1 - bf))
      u.uCrackGlow!.value = this.phase === 'geode_cracked' ? 1.25 : 0.72
      u.uHitFlash!.value = this.crackFlash
    }

    for (let i = 0; i < this.dustPuffs.length; i++) {
      const puff = this.dustPuffs[i]!
      if (puff.age < 1) puff.age = Math.min(1, puff.age + simDt * 1.9)
    }
  }

  /** Render floating crack rings & warm archaeology dust motes into the shared ImpactBatch (0 extra DrawCalls!). */
  drawInk(fx: ImpactBatch, time: number) {
    if (!this.active) return
    if (this.phase === 'geode_intact' || this.phase === 'geode_cracked') {
      const r = this.phase === 'geode_cracked' ? 0.19 : 0.165
      fx.add(Ink.aim, this.position, r, 0.86, time * 2.2, 0.012)
      if (this.crackFlash > 0.05) {
        fx.add(Ink.flash, this.position, 0.14, this.crackFlash, 1 - this.crackFlash, 0.14)
      }
    } else if (this.phase === 'dusty_brushing') {
      const sweep = Math.sin(time * 4.5) * 0.09
      this.temp.copy(this.position)
      this.temp.x += sweep
      fx.add(Ink.absorb, this.temp, 0.12, 0.65 * this.dustLevel + 0.22, time * 2, 0.008)
    } else if (this.phase === 'revealed') {
      const fade = 1 - T.MathUtils.smoothstep(this.revealAge, 1.8, 2.7)
      fx.add(Ink.shield, this.position, 0.21, 0.88 * fade, 1, 0.012)
    }
    for (let i = 0; i < this.dustPuffs.length; i++) {
      const puff = this.dustPuffs[i]!
      if (puff.age >= 1) continue
      const fade = 1 - puff.age
      fx.add(Ink.wave, puff.p, 0.09 + 0.16 * puff.age, 0.72 * fade, puff.age * 3, 0.01)
    }
  }

  get rewardGemIndex(): number {
    return GEM_IDS.indexOf(this.rewardGemId)
  }
}
