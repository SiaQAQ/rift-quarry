import {
  GEM_IDS,
  type AdventureSaveV1,
  type IMiningAdventureEngine,
} from '../types/contracts'
import {
  CHARM_IDS,
  COMFORT_STORAGE_KEY_V2,
  CRITTER_SPECIES_IDS,
  MINERAL_IDS,
  MISSION_IDS,
  RELIC_IDS,
  SAVE_STORAGE_KEY_V2,
  SKIN_IDS,
  createInitialAdventureSaveV2,
  type AdventureSaveV2,
  type CharmId,
  type DeskViewMode,
  type GalleryDisplayConfig,
  type MineralCollectionRecord,
  type MineralId,
  type MissionId,
  type MissionProgressRecord,
  type RelicId,
  type SkinId,
  type WorkshopTier,
} from '../types/contracts-v2'

const KEY = 'rift-quarry.adventure.v1'
type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

// Even accessing the localStorage getter can throw in a private WebView.
export class SaveStorage {
  constructor(private readonly store?: KeyValue) {}
  load(engine: IMiningAdventureEngine): AdventureSaveV1 {
    let raw: string | null = null
    try {
      raw = (this.store ?? window.localStorage).getItem(KEY)
    } catch {
      /* session only */
    }
    return engine.hydrate(raw)
  }
  save(engine: IMiningAdventureEngine) {
    try {
      ;(this.store ?? window.localStorage).setItem(KEY, engine.serialize())
      return true
    } catch {
      return false
    }
  }
  reset(engine: IMiningAdventureEngine) {
    engine.resetProgress()
    try {
      ;(this.store ?? window.localStorage).removeItem(KEY)
      return true
    } catch {
      return this.save(engine)
    }
  }
}

function clampWorkshopTier(v: unknown, fallback: WorkshopTier): WorkshopTier {
  return v === 1 || v === 2 || v === 3 || v === 4 ? v : fallback
}

function clampStars(v: unknown): 0 | 1 | 2 | 3 {
  return v === 1 || v === 2 || v === 3 ? v : 0
}

function nonNegInt(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : fallback
}

function nonNegNum(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback
}

/**
 * 将旧版 rift-quarry.adventure.v1 无损迁移至 V2 存档结构：
 * - 完整保留原有 6 大宝石数量、主晶解锁与矿车通关状态；
 * - 按已收集宝石换算初始工坊矿石点数，并自动点亮已收集主角宝石图鉴与相应章节任务；
 * - 同步读取独立舒适/坐姿配置键。
 */
export function migrateAdventureV1ToV2(v1: AdventureSaveV1, seatedMode = false): AdventureSaveV2 {
  const base = createInitialAdventureSaveV2(v1)
  const missions: Record<MissionId, MissionProgressRecord> = { ...base.missions }
  const minerals: Record<MineralId, MineralCollectionRecord> = { ...base.minerals }
  const unlockedSkins: SkinId[] = ['timber_explorer']

  // Map V1 chapter progression to V2 mission unlocks cleanly without losing progress.
  const unlockedUpTo =
    v1.currentAct >= 4
      ? MISSION_IDS.length - 1
      : v1.currentAct === 3
        ? 8 // 1-1..2-4 cleared, 3-1 unlocked
        : v1.currentAct === 2
          ? 4 // 1-1..1-4 cleared, 2-1 unlocked
          : 0
  for (let i = 0; i < MISSION_IDS.length; i++) {
    const id = MISSION_IDS[i]!
    const clearedByV1 =
      (v1.currentAct >= 2 && i < 4) ||
      (v1.currentAct >= 3 && i < 8) ||
      (v1.currentAct >= 4 && i < 12)
    missions[id] = {
      unlocked: i <= unlockedUpTo || clearedByV1,
      completed: clearedByV1,
      stars: clearedByV1 ? 2 : 0,
      bonusCompleted: false,
      bestTimeSec: 0,
    }
  }

  let totalLegacyGems = 0
  const rack: [MineralId | null, MineralId | null, MineralId | null, MineralId | null] = [
    null,
    null,
    null,
    null,
  ]
  let rackCursor = 0
  for (const gemId of GEM_IDS) {
    const count = v1.gemCounts[gemId]
    totalLegacyGems += count
    if (count > 0) {
      minerals[gemId] = {
        discovered: true,
        count,
        minCarat: 2.4,
        maxCarat: 3.8,
        hasMiniCrown: false,
        hasGiantCrown: false,
        hasShiny: false,
        shinyCount: 0,
      }
      if (gemId !== 'heart_moonstone' && rackCursor < 4) {
        rack[rackCursor++] = gemId
      }
    }
  }

  const legendPedestal: MineralId | null =
    v1.minecartCompleted || v1.gemCounts.heart_moonstone > 0
      ? 'heart_moonstone'
      : v1.gemCounts.star_sapphire > 0
        ? 'star_sapphire'
        : v1.gemCounts.aurora_emerald > 0
          ? 'aurora_emerald'
          : v1.gemCounts.nebula_amethyst > 0
            ? 'nebula_amethyst'
            : null

  const currentMissionId: MissionId =
    v1.currentAct >= 4 ? '3-4' : v1.currentAct === 3 ? '3-1' : v1.currentAct === 2 ? '2-1' : '1-1'

  return {
    ...base,
    v1,
    currencyOres: Math.min(99999, totalLegacyGems * 2),
    hammerWorkshopTier: v1.hammerTier >= 2 ? 2 : 1,
    grappleWorkshopTier: v1.grappleTier >= 2 ? 2 : 1,
    unlockedSkins,
    currentMissionId,
    missions,
    minerals,
    galleryDisplay: {
      mineralRack: rack,
      relicPedestals: [null, null, null],
      legendPedestal,
    },
    seatedMode,
  }
}

export function sanitizeAdventureSaveV2(
  raw: unknown,
  fallbackV1: AdventureSaveV1,
  seatedFallback = false,
): AdventureSaveV2 | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  if (obj.version !== 2) return null

  const base = createInitialAdventureSaveV2(fallbackV1)
  const missions = { ...base.missions }
  const rawMissions = obj.missions as Record<string, unknown> | undefined
  if (rawMissions && typeof rawMissions === 'object') {
    for (let i = 0; i < MISSION_IDS.length; i++) {
      const id = MISSION_IDS[i]!
      const rec = rawMissions[id] as Record<string, unknown> | undefined
      if (!rec || typeof rec !== 'object') continue
      missions[id] = {
        unlocked: i === 0 ? true : !!rec.unlocked,
        completed: !!rec.completed,
        stars: clampStars(rec.stars),
        bonusCompleted: !!rec.bonusCompleted,
        bestTimeSec: nonNegNum(rec.bestTimeSec, 0),
      }
    }
  }
  missions['1-1'] = { ...missions['1-1'], unlocked: true }

  const minerals = { ...base.minerals }
  const rawMinerals = obj.minerals as Record<string, unknown> | undefined
  if (rawMinerals && typeof rawMinerals === 'object') {
    for (const id of MINERAL_IDS) {
      const rec = rawMinerals[id] as Record<string, unknown> | undefined
      if (!rec || typeof rec !== 'object') continue
      const count = nonNegInt(rec.count, 0)
      const discovered = !!rec.discovered || count > 0
      minerals[id] = {
        discovered,
        count,
        minCarat: nonNegNum(rec.minCarat, 0),
        maxCarat: nonNegNum(rec.maxCarat, 0),
        hasMiniCrown: !!rec.hasMiniCrown,
        hasGiantCrown: !!rec.hasGiantCrown,
        hasShiny: !!rec.hasShiny,
        shinyCount: nonNegInt(rec.shinyCount, 0),
      }
    }
  }

  const relics = { ...base.relics }
  const rawRelics = obj.relics as Record<string, unknown> | undefined
  if (rawRelics && typeof rawRelics === 'object') {
    for (const id of RELIC_IDS) {
      const rec = rawRelics[id] as Record<string, unknown> | undefined
      if (!rec || typeof rec !== 'object') continue
      const count = nonNegInt(rec.count, 0)
      relics[id] = { discovered: !!rec.discovered || count > 0, count }
    }
  }

  const critters = { ...base.critters }
  const rawCritters = obj.critters as Record<string, unknown> | undefined
  if (rawCritters && typeof rawCritters === 'object') {
    for (const id of CRITTER_SPECIES_IDS) {
      const rec = rawCritters[id] as Record<string, unknown> | undefined
      if (!rec || typeof rec !== 'object') continue
      const defeated = nonNegInt(rec.defeated, 0)
      critters[id] = { discovered: !!rec.discovered || defeated > 0, defeated }
    }
  }

  const charms: Record<CharmId, number> = { ...base.charms }
  const rawCharms = obj.charms as Record<string, unknown> | undefined
  if (rawCharms && typeof rawCharms === 'object') {
    for (const cid of CHARM_IDS) {
      const lvl = rawCharms[cid]
      charms[cid] = lvl === 1 || lvl === 2 ? lvl : 0
    }
  }

  const skinSet = new Set<SkinId>(['timber_explorer'])
  if (Array.isArray(obj.unlockedSkins)) {
    for (const s of obj.unlockedSkins) {
      if (typeof s === 'string' && (SKIN_IDS as readonly string[]).includes(s)) skinSet.add(s as SkinId)
    }
  }
  const activeSkin: SkinId =
    typeof obj.activeSkin === 'string' && skinSet.has(obj.activeSkin as SkinId)
      ? (obj.activeSkin as SkinId)
      : 'timber_explorer'

  const rawGallery = obj.galleryDisplay as Record<string, unknown> | undefined
  const rack: [MineralId | null, MineralId | null, MineralId | null, MineralId | null] = [
    null,
    null,
    null,
    null,
  ]
  if (rawGallery && Array.isArray(rawGallery.mineralRack)) {
    for (let i = 0; i < 4; i++) {
      const m = rawGallery.mineralRack[i]
      if (typeof m === 'string' && (MINERAL_IDS as readonly string[]).includes(m)) rack[i] = m as MineralId
    }
  }
  const relicPedestals: [RelicId | null, RelicId | null, RelicId | null] = [null, null, null]
  if (rawGallery && Array.isArray(rawGallery.relicPedestals)) {
    for (let i = 0; i < 3; i++) {
      const r = rawGallery.relicPedestals[i]
      if (typeof r === 'string' && (RELIC_IDS as readonly string[]).includes(r)) relicPedestals[i] = r as RelicId
    }
  }
  const legendPedestal: MineralId | null =
    rawGallery &&
    typeof rawGallery.legendPedestal === 'string' &&
    (MINERAL_IDS as readonly string[]).includes(rawGallery.legendPedestal)
      ? (rawGallery.legendPedestal as MineralId)
      : null

  const galleryDisplay: GalleryDisplayConfig = {
    mineralRack: rack,
    relicPedestals,
    legendPedestal,
  }

  const currentMissionId: MissionId =
    typeof obj.currentMissionId === 'string' && (MISSION_IDS as readonly string[]).includes(obj.currentMissionId)
      ? (obj.currentMissionId as MissionId)
      : '1-1'
  const deskViewMode: DeskViewMode = obj.deskViewMode === 'gallery' ? 'gallery' : 'command'

  return {
    version: 2,
    v1: fallbackV1,
    currencyOres: nonNegInt(obj.currencyOres, 0),
    hammerWorkshopTier: clampWorkshopTier(obj.hammerWorkshopTier, fallbackV1.hammerTier >= 2 ? 2 : 1),
    grappleWorkshopTier: clampWorkshopTier(obj.grappleWorkshopTier, fallbackV1.grappleTier >= 2 ? 2 : 1),
    charms,
    activeSkin,
    unlockedSkins: Array.from(skinSet),
    currentMissionId,
    missions,
    minerals,
    relics,
    critters,
    galleryDisplay,
    deskViewMode,
    seatedMode: typeof obj.seatedMode === 'boolean' ? obj.seatedMode : seatedFallback,
  }
}

/**
 * V2 持久化存储器（rift-quarry.adventure.v2）：
 * - 优先读取 V2 存档；
 * - 若不存在 V2 存档而存在旧版 rift-quarry.adventure.v1，自动无损迁移并落盘；
 * - 同步保持 V1 存档键一致，确保所有遗留工具、测试与陈列流程平滑兼容。
 */
export class SaveStorageV2 {
  constructor(private readonly store?: KeyValue) {}

  private storage(): KeyValue | null {
    try {
      return this.store ?? (typeof window !== 'undefined' ? window.localStorage : null)
    } catch {
      return null
    }
  }

  load(v1Engine: IMiningAdventureEngine): AdventureSaveV2 {
    const st = this.storage()
    let rawV2: string | null = null
    let rawV1: string | null = null
    let seated = false
    try {
      rawV2 = st?.getItem(SAVE_STORAGE_KEY_V2) ?? null
      rawV1 = st?.getItem(KEY) ?? null
      const comfortRaw = st?.getItem(COMFORT_STORAGE_KEY_V2)
      if (comfortRaw) {
        const parsed = JSON.parse(comfortRaw) as { seatedMode?: unknown }
        if (typeof parsed?.seatedMode === 'boolean') seated = parsed.seatedMode
      }
    } catch {
      /* session-only */
    }

    const v1State = v1Engine.hydrate(rawV1)

    if (rawV2) {
      try {
        const parsed: unknown = JSON.parse(rawV2)
        // If V1 key was missing but V2 has embedded v1, hydrate v1Engine from embedded v1 too!
        if (!rawV1 && parsed && typeof parsed === 'object' && 'v1' in parsed) {
          const embedded = (parsed as { v1?: unknown }).v1
          if (embedded) v1Engine.hydrate(JSON.stringify(embedded))
        }
        const clean = sanitizeAdventureSaveV2(parsed, v1Engine.getState(), seated)
        if (clean) return clean
      } catch {
        /* Corrupt V2 falls back to V1 migration or fresh V2 */
      }
    }

    if (rawV1) {
      const migrated = migrateAdventureV1ToV2(v1State, seated)
      this.save(migrated, v1Engine)
      return migrated
    }

    return createInitialAdventureSaveV2(v1State)
  }

  save(state: AdventureSaveV2, v1Engine?: IMiningAdventureEngine): boolean {
    const st = this.storage()
    if (!st) return false
    try {
      const synced: AdventureSaveV2 = v1Engine ? { ...state, v1: v1Engine.getState() } : state
      st.setItem(SAVE_STORAGE_KEY_V2, JSON.stringify(synced))
      if (v1Engine) st.setItem(KEY, v1Engine.serialize())
      return true
    } catch {
      return false
    }
  }

  reset(v1Engine: IMiningAdventureEngine): boolean {
    v1Engine.resetProgress()
    const st = this.storage()
    if (!st) return false
    try {
      st.removeItem(SAVE_STORAGE_KEY_V2)
      st.removeItem(KEY)
      return true
    } catch {
      return false
    }
  }
}
