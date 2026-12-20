import {
  createInitialAdventureSave,
  GEM_IDS,
  KEYSTONE_GEM_IDS,
  type ActId,
  type AdventureSaveV1,
  type ComfortSpeed,
  type GemId,
  type IMiningAdventureEngine,
  type SurfaceKind,
} from '../types/contracts'

type MutableSave = { -readonly [K in keyof AdventureSaveV1]: AdventureSaveV1[K] } & {
  gemCounts: Record<GemId, number>
}
type Award = ReturnType<IMiningAdventureEngine['registerGemCollected']>
const acts: readonly ActId[] = [1, 2, 3, 4]
const prefixes = acts.map((_, i) => KEYSTONE_GEM_IDS.slice(0, i))
const pending: Award = { starGateReady: false }
const ready: Award = { starGateReady: true }
const unlocks: readonly Award[] = [
  { newlyUnlockedAct: 2, starGateReady: false },
  // The contract allows a single notification. Both tiers change atomically.
  { newlyUnlockedAct: 3, upgradedTool: 'grapple', starGateReady: false },
  { newlyUnlockedAct: 4, starGateReady: true },
]
const fields = Object.keys(createInitialAdventureSave())
function exact(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((k) => Object.hasOwn(value, k))
  )
}
function valid(value: unknown): value is AdventureSaveV1 {
  if (
    !exact(value, fields) ||
    value.version !== 1 ||
    typeof value.minecartCompleted !== 'boolean' ||
    (value.comfortSpeed !== 'standard' && value.comfortSpeed !== 'gentle')
  )
    return false
  const counts = value.gemCounts,
    keys = value.keystonesUnlocked
  if (!exact(counts, GEM_IDS) || !Array.isArray(keys) || keys.length > KEYSTONE_GEM_IDS.length) return false
  for (const id of GEM_IDS) {
    const n = counts[id]
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return false
  }
  for (let i = 0; i < keys.length; i++) {
    const expected = KEYSTONE_GEM_IDS[i]!
    if (keys[i] !== expected || counts[expected] === 0) return false
  }
  const tier = keys.length >= 2 ? 2 : 1
  if (keys.length === 0 && counts.nebula_amethyst !== 0) return false
  return (
    value.currentAct === acts[keys.length] &&
    value.hammerTier === tier &&
    value.grappleTier === tier &&
    (!value.minecartCompleted || (value.currentAct === 4 && counts.heart_moonstone !== 0))
  )
}

export class MiningAdventureEngine implements IMiningAdventureEngine {
  private state: MutableSave = createInitialAdventureSave()
  getState(): AdventureSaveV1 {
    return this.state
  }
  canOpenSurface(surface: SurfaceKind) {
    switch (surface) {
      case 'wall':
        return true
      case 'desk':
      case 'floor':
        return this.state.currentAct >= 2
      case 'ceiling':
        return this.state.currentAct >= 3
      default:
        return false
    }
  }
  registerGemCollected(gemId: GemId, amount = 1): Award {
    const s = this.state,
      step = s.keystonesUnlocked.length
    const result = step === 3 ? ready : pending
    if (!GEM_IDS.includes(gemId) || !Number.isSafeInteger(amount) || amount <= 0) return result
    s.gemCounts[gemId] = Math.min(Number.MAX_SAFE_INTEGER, s.gemCounts[gemId] + amount)
    // An early specimen remains in the collection but cannot bypass a chapter.
    if (gemId !== KEYSTONE_GEM_IDS[step]) return result
    s.keystonesUnlocked = prefixes[step + 1]!
    s.currentAct = acts[step + 1]!
    if (step === 1) s.grappleTier = s.hammerTier = 2
    return unlocks[step]!
  }
  completeMinecartRun() {
    if (this.state.currentAct === 4 && !this.state.minecartCompleted) {
      this.registerGemCollected('heart_moonstone')
      this.state.minecartCompleted = true
    }
    return this.getState()
  }
  setComfortSpeed(speed: ComfortSpeed) {
    if (speed === 'gentle' || speed === 'standard') this.state.comfortSpeed = speed
  }
  serialize() {
    return JSON.stringify(this.state)
  }
  hydrate(raw: string | null) {
    if (raw) {
      try {
        const data: unknown = JSON.parse(raw)
        if (valid(data)) {
          this.state = data
          return this.getState()
        }
      } catch {
        /* Corrupt or incomplete data falls through to a fresh save. */
      }
    }
    return this.resetProgress()
  }
  resetProgress() {
    this.state = createInitialAdventureSave()
    return this.getState()
  }
}
