/**
 * 《裂隙寻晶 / Rift Quarry》V2 桌面与空间交互浮层控制器：
 * - 📋 12 关任务战役（3 大章 × 4 关 + 星级评定 + 关卡结算卡片）
 * - 📖 《探险家藏品志》图鉴本（30 矿物 + 12 古代遗物 + 8 晶怪 + 4 套收藏涂装）
 * - ⚒ 4 阶工具工坊 + 3D 私人收藏室布展器（探险指挥台 ↔ 3D 私人收藏室一键切换）
 *
 * 完全脱离 Three.js 帧循环（仅在点击/开关面板/状态变更时渲染），零 GC 影响。
 */

import type { QuarryPlay } from '../gameplay/QuarryPlay'
import type { DesktopSimulator } from '../sim/DesktopSimulator'
import {
  CHARM_SPECS,
  CRITTER_CATALOG,
  GRAPPLE_WORKSHOP_TIERS,
  HAMMER_WORKSHOP_TIERS,
  MINERAL_CATALOG,
  RELIC_CATALOG,
  SKIN_CATALOG,
  RELIC_BY_ID,
  SKIN_BY_ID,
} from '../gameplay/CollectionCatalog'
import { MISSION_CATALOG } from '../gameplay/MissionDirector'
import {
  V2_PHASE2_CONFIG,
  type CharmId,
  type MineralId,
  type MineralRarity,
  type MissionId,
  type MissionSettlement,
  type RelicId,
  type SkinId,
} from '../types/contracts-v2'

export type ModalTab = 'missions' | 'codex' | 'workshop'
type CodexSubTab = 'minerals' | 'relics' | 'critters'
type RarityFilter = 'all' | MineralRarity

const RARITY_LABEL: Record<MineralRarity, string> = {
  common: '普通',
  rare: '稀有',
  exotic: '珍奇',
  legendary: '传说',
}

function hexCss(hex: number): string {
  return '#' + hex.toString(16).padStart(6, '0')
}

function escHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export class CodexWorkshopUI {
  private modal: HTMLElement | null
  private body: HTMLElement | null
  private settlementEl: HTMLElement | null
  private activeTab: ModalTab = 'missions'
  private codexSub: CodexSubTab = 'minerals'
  private rarityFilter: RarityFilter = 'all'
  private isOpen = false
  private settleTimer: number | null = null

  constructor(
    private readonly game: QuarryPlay,
    private readonly sim: DesktopSimulator,
    private readonly refreshMain: () => void,
  ) {
    this.modal = document.querySelector<HTMLElement>('#v2-modal')
    this.body = document.querySelector<HTMLElement>('#v2-modal-body')
    this.settlementEl = document.querySelector<HTMLElement>('#mission-settlement')

    document.querySelector<HTMLButtonElement>('#v2-close')?.addEventListener('click', () => this.close())
    this.modal?.addEventListener('click', (e) => {
      if (e.target === this.modal) this.close()
    })

    for (const btn of document.querySelectorAll<HTMLButtonElement>('#v2-modal-tabs button')) {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab as ModalTab | undefined
        if (tab) {
          this.activeTab = tab
          this.render()
        }
      })
    }

    // Compact action pills inside #journey
    document.querySelector<HTMLButtonElement>('#open-missions')?.addEventListener('click', (e) => {
      ;(e.currentTarget as HTMLButtonElement).blur()
      this.open('missions')
    })
    document.querySelector<HTMLButtonElement>('#open-codex')?.addEventListener('click', (e) => {
      ;(e.currentTarget as HTMLButtonElement).blur()
      this.open('codex')
    })
    document.querySelector<HTMLButtonElement>('#open-workshop')?.addEventListener('click', (e) => {
      ;(e.currentTarget as HTMLButtonElement).blur()
      this.open('workshop')
    })
    document.querySelector<HTMLButtonElement>('#gallery-toggle')?.addEventListener('click', (e) => {
      ;(e.currentTarget as HTMLButtonElement).blur()
      this.togglePrivateGalleryView()
    })

    this.sim.onHotkey = (action) => {
      if (action === 'close') {
        this.close()
      } else if (action === 'gallery') {
        this.togglePrivateGalleryView()
      } else {
        if (this.isOpen && this.activeTab === action) this.close()
        else this.open(action)
      }
    }

    this.game.onStateChange = () => {
      if (this.isOpen) this.render()
    }
    this.game.onMissionSettled = (settlement) => {
      this.showSettlement(settlement)
      if (this.isOpen) this.render()
    }
  }

  get openState(): boolean {
    return this.isOpen
  }

  togglePrivateGalleryView() {
    const camPos = this.game.portals.getDeskBeacon()
      ? undefined
      : (this.sim as unknown as { camera?: { position: import('three').Vector3 } }).camera?.position
    const mode = this.game.toggleDeskViewMode(camPos, true)
    if (mode === 'gallery') {
      this.sim.selectView(2)
    }
    this.refreshMain()
    if (this.isOpen) this.render()
  }

  open(tab: ModalTab = this.activeTab) {
    if (!this.modal) return
    void this.game.feedback.unlockFromGesture()
    this.activeTab = tab
    this.isOpen = true
    this.sim.modalOpen = true
    this.modal.hidden = false
    this.render()
  }

  close() {
    if (!this.modal) return
    this.isOpen = false
    this.sim.modalOpen = false
    this.modal.hidden = true
  }

  showSettlement(s: MissionSettlement) {
    if (!this.settlementEl) return
    const stars = '★'.repeat(s.stars) + '☆'.repeat(3 - s.stars)
    const relicHtml = s.bonusRelic
      ? `<div class="settle-bonus">🏺 三星遗物宝箱：<strong>${escHtml(RELIC_BY_ID[s.bonusRelic.relicId].name)}</strong>${s.bonusRelic.isNewDiscovery ? ' <em>NEW</em>' : ''}</div>`
      : ''
    const skinHtml = s.newlyUnlockedSkins.length
      ? `<div class="settle-bonus">🎨 解锁收藏涂装：<strong>${s.newlyUnlockedSkins.map((id) => escHtml(SKIN_BY_ID[id].name)).join('、')}</strong></div>`
      : ''
    this.settlementEl.hidden = false
    if (this.settleTimer !== null) window.clearTimeout(this.settleTimer)
    this.settleTimer = window.setTimeout(() => {
      if (this.settlementEl) this.settlementEl.hidden = true
      this.settleTimer = null
    }, 10000)
    this.settlementEl.innerHTML = `
      <div class="settle-card">
        <div class="settle-head">
          <span>关卡 ${escHtml(s.missionId)} 通关结算</span>
          <strong class="settle-stars">${stars}</strong>
        </div>
        <h3>${escHtml(s.title)}</h3>
        <div class="settle-meta">
          <span>用时 ${s.elapsedSec.toFixed(1)}s</span>
          <span>工坊矿点 +${s.rewardOres}</span>
          <span>${s.bonusCompleted ? '✦ 三星挑战达成' : '可重玩冲刺三星'}</span>
        </div>
        ${relicHtml}
        ${skinHtml}
        <div class="settle-actions">
          ${s.nextMissionId ? `<button class="v2-primary" id="settle-next" data-mid="${escHtml(s.nextMissionId)}">前往下一关 ${escHtml(s.nextMissionId)} →</button>` : '<button class="v2-primary" id="settle-codex">查看藏品志</button>'}
          <button class="v2-secondary" id="settle-close">继续探索</button>
        </div>
      </div>
    `
    const clearToast = () => {
      if (this.settleTimer !== null) {
        window.clearTimeout(this.settleTimer)
        this.settleTimer = null
      }
      if (this.settlementEl) this.settlementEl.hidden = true
    }
    this.settlementEl.querySelector('#settle-close')?.addEventListener('click', () => {
      clearToast()
      this.game.missions.clearSettlement()
    })
    this.settlementEl.querySelector('#settle-codex')?.addEventListener('click', () => {
      clearToast()
      this.open('codex')
    })
    this.settlementEl.querySelector<HTMLButtonElement>('#settle-next')?.addEventListener('click', (e) => {
      const mid = (e.currentTarget as HTMLButtonElement).dataset.mid as MissionId
      clearToast()
      this.launchMission(mid)
    })
  }

  private launchMission(id: MissionId) {
    if (!this.game.selectMission(id)) return
    const spec = this.game.missions.currentSpec
    const viewMap = { wall: 1, floor: 3, ceiling: 4 } as const
    this.close()
    this.sim.selectView(viewMap[spec.surface])
    this.refreshMain()
  }

  render() {
    if (!this.body) return
    const sum = this.game.collection.getSummary()
    for (const btn of document.querySelectorAll<HTMLButtonElement>('#v2-modal-tabs button')) {
      btn.classList.toggle('selected', btn.dataset.tab === this.activeTab)
    }
    const headerStats = document.querySelector('#v2-header-stats')
    if (headerStats) {
      headerStats.textContent =
        '矿点 ' +
        sum.currencyOres +
        ' · 星 ' +
        sum.totalStars +
        '/' +
        sum.maxStars +
        ' · 矿物 ' +
        sum.mineralsDiscovered +
        '/30 · 遗物 ' +
        sum.relicsDiscovered +
        '/12'
    }

    if (this.activeTab === 'missions') this.renderMissions()
    else if (this.activeTab === 'codex') this.renderCodex()
    else this.renderWorkshopAndGallery()
  }

  private renderMissions() {
    if (!this.body) return
    const save = this.game.collection.getState()
    const currentSnap = this.game.missions.snapshot()
    const chapters = [1, 2, 3] as const
    const chapterTitles = [
      '第一章 · 晨曦与微光（墙面裂隙 · 1-1 至 1-4）',
      '第二章 · 深井回响（地面雾霭深井 · 2-1 至 2-4）',
      '第三章 · 午夜星穹（天花板星穹 · 3-1 至 3-4）',
    ] as const

    let html = `
      <div class="v2-banner">
        <div>
          <strong>当前任务：${escHtml(currentSnap.missionId)} · ${escHtml(currentSnap.title)}</strong>
          <p>${escHtml(currentSnap.primaryText)}（进度 ${currentSnap.primaryProgress}/${currentSnap.primaryTarget}）</p>
          <small>${currentSnap.bonusDone ? '★ ' : '☆ '}${escHtml(currentSnap.bonusText)}</small>
        </div>
        <button class="v2-secondary" id="replay-current-mission">重开本关</button>
      </div>
    `
    for (let c = 0; c < chapters.length; c++) {
      const ch = chapters[c]!
      const list = MISSION_CATALOG.filter((m) => m.chapter === ch)
      html += `<section class="v2-section"><h3>${chapterTitles[c]}</h3><div class="mission-grid">`
      for (const m of list) {
        const prog = save.missions[m.id]!
        const isCurrent = save.currentMissionId === m.id
        const stars = '★'.repeat(prog.stars) + '☆'.repeat(3 - prog.stars)
        const tags: string[] = []
        if (m.tideEnabled) tags.push('⚡明暗潮汐')
        if (m.harmonicPuzzle) tags.push('♪音律解谜')
        if (m.bossTrial !== 'none') tags.push('★章末试炼')
        if (m.rareEncounterGuaranteed) tags.push('✦奇遇')
        html += `
          <article class="v2-card mission-card ${prog.unlocked ? '' : 'locked'} ${isCurrent ? 'active' : ''}">
            <div class="card-top">
              <span class="mission-code">${m.id}</span>
              <span class="mission-stars">${stars}</span>
            </div>
            <h4>${escHtml(m.title)}</h4>
            <p class="card-desc">${escHtml(m.primaryGoalText)}</p>
            <p class="card-bonus">${prog.bonusCompleted ? '✓ ' : ''}${escHtml(m.bonusChallengeText)}</p>
            ${tags.length ? `<div class="tag-row">${tags.map((t) => `<span class="v2-tag">${t}</span>`).join('')}</div>` : ''}
            <div class="card-foot">
              <span class="reward-chip">+${m.rewardOres} 矿点</span>
              <button class="${isCurrent ? 'v2-secondary' : 'v2-primary'} select-mission-btn" data-mid="${m.id}" ${prog.unlocked ? '' : 'disabled'}>
                ${!prog.unlocked ? '未解锁' : isCurrent ? '进行中 · 前往' : prog.completed ? '重玩刷星' : '开始任务'}
              </button>
            </div>
          </article>
        `
      }
      html += `</div></section>`
    }

    this.body.innerHTML = html
    this.body.querySelector('#replay-current-mission')?.addEventListener('click', () => {
      this.launchMission(save.currentMissionId)
    })
    for (const btn of this.body.querySelectorAll<HTMLButtonElement>('.select-mission-btn')) {
      btn.addEventListener('click', () => {
        const mid = btn.dataset.mid as MissionId
        this.launchMission(mid)
      })
    }
  }

  private renderCodex() {
    if (!this.body) return
    const save = this.game.collection.getState()
    const sum = this.game.collection.getSummary()

    let html = `
      <div class="subtab-bar">
        <button class="${this.codexSub === 'minerals' ? 'selected' : ''}" data-sub="minerals">矿物志 (${sum.mineralsDiscovered}/30)</button>
        <button class="${this.codexSub === 'relics' ? 'selected' : ''}" data-sub="relics">古代遗物 (${sum.relicsDiscovered}/12)</button>
        <button class="${this.codexSub === 'critters' ? 'selected' : ''}" data-sub="critters">晶怪与涂装 (${sum.crittersDiscovered}/8 · ${sum.skinsUnlocked}/4)</button>
      </div>
    `

    if (this.codexSub === 'minerals') {
      const filters: readonly [RarityFilter, string][] = [
        ['all', '全部 30'],
        ['common', '普通 8'],
        ['rare', '稀有 10'],
        ['exotic', '珍奇 8'],
        ['legendary', '传说 4'],
      ]
      html += `
        <div class="filter-bar">
          ${filters.map(([k, label]) => `<button class="${this.rarityFilter === k ? 'selected' : ''}" data-rarity="${k}">${label}</button>`).join('')}
          <span class="codex-tally">👑 金冠 ${sum.crownCount} · ✦ 异色闪光 ${sum.shinyCount}</span>
        </div>
        <div class="codex-grid">
      `
      const items = MINERAL_CATALOG.filter(
        (m) => this.rarityFilter === 'all' || m.rarity === this.rarityFilter,
      )
      for (const m of items) {
        const rec = save.minerals[m.id]!
        const c1 = hexCss(m.colorHex)
        const c2 = hexCss(m.accentHex)
        html += `
          <article class="v2-card mineral-card rarity-${m.rarity} ${rec.discovered ? '' : 'undiscovered'}">
            <div class="card-top">
              <span class="rarity-pill rarity-${m.rarity}">${RARITY_LABEL[m.rarity]}</span>
              <span class="stamp-row">
                ${rec.hasGiantCrown ? '<span title="巨型金冠">👑大</span>' : ''}
                ${rec.hasMiniCrown ? '<span title="迷你金冠">👑小</span>' : ''}
                ${rec.hasShiny ? '<span class="shiny-badge" title="异色闪光">✦闪光</span>' : ''}
              </span>
            </div>
            <div class="mineral-head">
              <div class="gem-emblem ${rec.discovered ? '' : 'silhouette'}" style="--c1:${c1};--c2:${c2}"></div>
              <div>
                <h4>${rec.discovered ? escHtml(m.name) : '？？？'}</h4>
                <small>${rec.discovered ? m.enName : '未发现样本'}</small>
              </div>
            </div>
            ${
              rec.discovered
                ? `<div class="carat-line">收集 ×${rec.count} · 克拉 ${rec.minCarat.toFixed(2)}–${rec.maxCarat.toFixed(2)} ct</div>
                   <p class="card-desc">${escHtml(m.note)}</p>`
                : `<p class="card-clue">线索：${escHtml(m.clue)}</p>`
            }
          </article>
        `
      }
      html += `</div>`
    } else if (this.codexSub === 'relics') {
      html += `<div class="codex-grid">`
      for (const r of RELIC_CATALOG) {
        const rec = save.relics[r.id]!
        const c1 = hexCss(r.colorHex)
        html += `
          <article class="v2-card relic-card ${rec.discovered ? '' : 'undiscovered'}">
            <div class="card-top">
              <span class="v2-tag">第 ${r.chapter} 章古物</span>
              <span class="reward-chip">${rec.discovered ? '已收藏 ×' + rec.count : '未出土'}</span>
            </div>
            <div class="mineral-head">
              <div class="relic-emblem ${rec.discovered ? '' : 'silhouette'}" style="--c1:${c1}">🏺</div>
              <div>
                <h4>${rec.discovered ? escHtml(r.name) : '未知古代遗物'}</h4>
                <small>${rec.discovered ? r.enName : 'ANCIENT RELIC'}</small>
              </div>
            </div>
            ${
              rec.discovered
                ? `<p class="card-desc">${escHtml(r.lore)}</p>
                   <div class="card-foot">
                     <button class="v2-primary inspect-relic-btn" data-rid="${r.id}">✋ 掌心 360° 赏玩</button>
                   </div>`
                : `<p class="card-clue">线索：${escHtml(r.clue)}</p>`
            }
          </article>
        `
      }
      html += `</div>`
    } else {
      html += `<section class="v2-section"><h3>晶怪志（8 种 · 含罕见随机奇遇）</h3><div class="codex-grid">`
      for (const c of CRITTER_CATALOG) {
        const rec = save.critters[c.id]!
        html += `
          <article class="v2-card critter-card ${rec.discovered ? '' : 'undiscovered'} ${c.isRareEncounter ? 'rare-critter' : ''}">
            <div class="card-top">
              <span class="v2-tag">${c.isRareEncounter ? '★ 罕见奇遇' : c.visualKind === 'crystal_bat' ? '空中晶蝠' : '岩壁晶蛛'}</span>
              <span class="reward-chip">${rec.discovered ? '击落 ×' + rec.defeated : '未遭遇'}</span>
            </div>
            <h4>${rec.discovered ? escHtml(c.name) : '？？？'}</h4>
            <small>${rec.discovered ? c.enName : 'UNKNOWN CRITTER'}</small>
            ${
              rec.discovered
                ? `<p class="card-desc">${escHtml(c.lore)}</p>`
                : `<p class="card-clue">线索：${escHtml(c.clue)}</p>`
            }
          </article>
        `
      }
      html += `</div></section><section class="v2-section"><h3>收藏涂装（工具与矿车实时换装 · 4 套）</h3><div class="skin-grid">`
      for (const sk of SKIN_CATALOG) {
        const unlocked = save.unlockedSkins.includes(sk.id)
        const equipped = save.activeSkin === sk.id
        html += `
          <article class="v2-card skin-card ${unlocked ? '' : 'locked'} ${equipped ? 'active' : ''}">
            <div class="skin-swatch" style="background:linear-gradient(125deg,${hexCss(sk.swatchHex)},${hexCss(sk.accentHex)})"></div>
            <h4>${escHtml(sk.name)}</h4>
            <small>${sk.enName}</small>
            <p class="card-desc">${escHtml(sk.requirementText)}</p>
            <div class="card-foot">
              <button class="${equipped ? 'v2-secondary' : 'v2-primary'} equip-skin-btn" data-sid="${sk.id}" ${unlocked && !equipped ? '' : 'disabled'}>
                ${equipped ? '已装备' : unlocked ? '立即装备' : '未解锁'}
              </button>
            </div>
          </article>
        `
      }
      html += `</div></section>`
    }

    this.body.innerHTML = html
    for (const btn of this.body.querySelectorAll<HTMLButtonElement>('.subtab-bar button')) {
      btn.addEventListener('click', () => {
        this.codexSub = btn.dataset.sub as CodexSubTab
        this.renderCodex()
      })
    }
    for (const btn of this.body.querySelectorAll<HTMLButtonElement>('.filter-bar button')) {
      btn.addEventListener('click', () => {
        this.rarityFilter = btn.dataset.rarity as RarityFilter
        this.renderCodex()
      })
    }
    for (const btn of this.body.querySelectorAll<HTMLButtonElement>('.inspect-relic-btn')) {
      btn.addEventListener('click', () => {
        const rid = btn.dataset.rid as RelicId
        if (this.game.selectRelicForInspection(rid)) {
          this.close()
        }
      })
    }
    for (const btn of this.body.querySelectorAll<HTMLButtonElement>('.equip-skin-btn')) {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.sid as SkinId
        if (this.game.equipSkin(sid)) this.renderCodex()
      })
    }
  }

  private renderWorkshopAndGallery() {
    if (!this.body) return
    const save = this.game.collection.getState()
    const nextHammerTier = save.hammerWorkshopTier < 4 ? ((save.hammerWorkshopTier + 1) as 2 | 3 | 4) : null
    const nextGrappleTier = save.grappleWorkshopTier < 4 ? ((save.grappleWorkshopTier + 1) as 2 | 3 | 4) : null
    const nextHammerCost = nextHammerTier ? V2_PHASE2_CONFIG.HAMMER_UPGRADE_COSTS[nextHammerTier] : 0
    const nextGrappleCost = nextGrappleTier ? V2_PHASE2_CONFIG.GRAPPLE_UPGRADE_COSTS[nextGrappleTier] : 0

    const discoveredMinerals = MINERAL_CATALOG.filter((m) => save.minerals[m.id]!.discovered)
    const discoveredRelics = RELIC_CATALOG.filter((r) => save.relics[r.id]!.discovered)

    const mineralOptions = (selected: MineralId | null) =>
      `<option value="">（空展位）</option>` +
      discoveredMinerals
        .map((m) => {
          const rec = save.minerals[m.id]!
          const marks =
            (rec.hasShiny ? '✦' : '') + (rec.hasGiantCrown ? '👑大' : rec.hasMiniCrown ? '👑小' : '')
          return `<option value="${m.id}" ${selected === m.id ? 'selected' : ''}>${escHtml(m.name)} ${marks}</option>`
        })
        .join('')

    const relicOptions = (selected: RelicId | null) =>
      `<option value="">（空展位）</option>` +
      discoveredRelics
        .map(
          (r) => `<option value="${r.id}" ${selected === r.id ? 'selected' : ''}>${escHtml(r.name)}</option>`,
        )
        .join('')

    const html = `
      <div class="v2-banner">
        <div>
          <strong>⚒ 探险工坊 · 可用矿石点数：${save.currencyOres}</strong>
          <p>采矿、发现新图鉴、金冠/闪光及完成关卡均可获得矿石点数，强化 4 阶飞锤、4 阶磁吸与 3 项探险护符。</p>
        </div>
        <button class="v2-primary" id="workshop-toggle-gallery">
          ${save.deskViewMode === 'gallery' ? '切回探险指挥台' : '🏛 展开 3D 私人收藏室'}
        </button>
      </div>

      <section class="v2-section">
        <h3>4 阶工具工坊（飞锤线 / 磁吸线）</h3>
        <div class="workshop-two-col">
          <article class="v2-card">
            <div class="card-top">
              <h4>回旋晶锤线</h4>
              <span class="v2-tag">当前 ${save.hammerWorkshopTier}/4 阶</span>
            </div>
            <ul class="tier-list">
              ${HAMMER_WORKSHOP_TIERS.map(
                (t) =>
                  `<li class="${save.hammerWorkshopTier >= t.tier ? 'owned' : ''}"><strong>${t.name}</strong><span>${t.desc}</span></li>`,
              ).join('')}
            </ul>
            <div class="card-foot">
              <button class="v2-primary" id="upgrade-hammer-btn" ${nextHammerTier && save.currencyOres >= nextHammerCost ? '' : 'disabled'}>
                ${nextHammerTier ? `升级至 ${nextHammerTier} 阶（消耗 ${nextHammerCost} 矿点）` : '已达 Ⅳ 阶满级'}
              </button>
            </div>
          </article>

          <article class="v2-card">
            <div class="card-top">
              <h4>星光磁吸涡流线</h4>
              <span class="v2-tag">当前 ${save.grappleWorkshopTier}/4 阶</span>
            </div>
            <ul class="tier-list">
              ${GRAPPLE_WORKSHOP_TIERS.map(
                (t) =>
                  `<li class="${save.grappleWorkshopTier >= t.tier ? 'owned' : ''}"><strong>${t.name}</strong><span>${t.desc}</span></li>`,
              ).join('')}
            </ul>
            <div class="card-foot">
              <button class="v2-primary" id="upgrade-grapple-btn" ${nextGrappleTier && save.currencyOres >= nextGrappleCost ? '' : 'disabled'}>
                ${nextGrappleTier ? `升级至 ${nextGrappleTier} 阶（消耗 ${nextGrappleCost} 矿点）` : '已达 Ⅳ 阶满级'}
              </button>
            </div>
          </article>
        </div>
      </section>

      <section class="v2-section">
        <h3>探险护符（3 项）</h3>
        <div class="charm-grid">
          ${CHARM_SPECS.map((c) => {
            const lvl = save.charms[c.id] ?? 0
            const nextLvl = lvl < 2 ? ((lvl + 1) as 1 | 2) : null
            const cost = nextLvl ? V2_PHASE2_CONFIG.CHARM_UPGRADE_COSTS[nextLvl] : 0
            return `
              <article class="v2-card">
                <div class="card-top">
                  <h4>${escHtml(c.name)}</h4>
                  <span class="v2-tag">Lv.${lvl}/2</span>
                </div>
                <p class="card-desc">当前：${escHtml(c.effectByLevel[lvl]!)}</p>
                ${nextLvl ? `<p class="card-bonus">下级：${escHtml(c.effectByLevel[nextLvl]!)}</p>` : '<p class="card-bonus">✦ 已满级</p>'}
                <div class="card-foot">
                  <button class="v2-primary upgrade-charm-btn" data-cid="${c.id}" ${nextLvl && save.currencyOres >= cost ? '' : 'disabled'}>
                    ${nextLvl ? `强化 (${cost} 矿点)` : '满级'}
                  </button>
                </div>
              </article>
            `
          }).join('')}
        </div>
      </section>

      <section class="v2-section">
        <h3>🏛 3D 私人收藏室布展（矿物陈列架 4 位 · 古代遗物台 3 位 · 传说主座 1 位）</h3>
        <div class="gallery-config-grid">
          <div class="v2-card">
            <h4>矿物陈列架（4 展位）</h4>
            ${[0, 1, 2, 3]
              .map(
                (i) => `
              <label class="slot-row">
                <span>展位 #${i + 1}</span>
                <select class="gallery-mineral-select" data-slot="${i}">
                  ${mineralOptions(save.galleryDisplay.mineralRack[i] ?? null)}
                </select>
              </label>`,
              )
              .join('')}
          </div>
          <div class="v2-card">
            <h4>古代遗物台（3 展位） & 传说主座</h4>
            ${[0, 1, 2]
              .map(
                (i) => `
              <label class="slot-row">
                <span>古物台 #${i + 1}</span>
                <select class="gallery-relic-select" data-slot="${i}">
                  ${relicOptions(save.galleryDisplay.relicPedestals[i] ?? null)}
                </select>
              </label>`,
              )
              .join('')}
            <label class="slot-row legend-row">
              <span>★ 传说主座</span>
              <select id="gallery-legend-select">
                ${mineralOptions(save.galleryDisplay.legendPedestal)}
              </select>
            </label>
          </div>
        </div>
      </section>
    `

    this.body.innerHTML = html
    this.body.querySelector('#workshop-toggle-gallery')?.addEventListener('click', () => {
      this.close()
      this.togglePrivateGalleryView()
    })
    this.body.querySelector('#upgrade-hammer-btn')?.addEventListener('click', () => {
      if (this.game.upgradeHammer().ok) this.render()
    })
    this.body.querySelector('#upgrade-grapple-btn')?.addEventListener('click', () => {
      if (this.game.upgradeGrapple().ok) this.render()
    })
    for (const btn of this.body.querySelectorAll<HTMLButtonElement>('.upgrade-charm-btn')) {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.cid as CharmId
        if (this.game.upgradeCharm(cid).ok) this.render()
      })
    }
    for (const sel of this.body.querySelectorAll<HTMLSelectElement>('.gallery-mineral-select')) {
      sel.addEventListener('change', () => {
        const slot = Number(sel.dataset.slot) as 0 | 1 | 2 | 3
        this.game.setGalleryMineralSlot(slot, (sel.value || null) as MineralId | null)
      })
    }
    for (const sel of this.body.querySelectorAll<HTMLSelectElement>('.gallery-relic-select')) {
      sel.addEventListener('change', () => {
        const slot = Number(sel.dataset.slot) as 0 | 1 | 2
        this.game.setGalleryRelicSlot(slot, (sel.value || null) as RelicId | null)
      })
    }
    this.body.querySelector<HTMLSelectElement>('#gallery-legend-select')?.addEventListener('change', (e) => {
      const val = (e.currentTarget as HTMLSelectElement).value
      this.game.setGalleryLegendSlot((val || null) as MineralId | null)
    })
  }
}
