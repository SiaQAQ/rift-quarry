import { describe, it, expect, vi } from 'vitest'
import { MiningAdventureEngine } from '../src/gameplay/MiningAdventureEngine'
import { SaveStorage } from '../src/core/SaveStorage'
import { GEM_IDS, KEYSTONE_GEM_IDS, createInitialAdventureSave, type GemId } from '../src/types/contracts'

describe('Four acts and the save contract', () => {
  it('counts all specimens and cannot skip a key, repeat an upgrade or finish early', () => {
    const game = new MiningAdventureEngine()
    for (const id of GEM_IDS) game.registerGemCollected(id, 2)
    for (const id of GEM_IDS) expect(game.getState().gemCounts[id]).toBe(2)
    game.resetProgress()
    expect(game.canOpenSurface('wall')).toBe(true)
    for (const surface of ['desk', 'floor', 'ceiling'] as const)
      expect(game.canOpenSurface(surface)).toBe(false)
    expect(game.completeMinecartRun().minecartCompleted).toBe(false)
    expect(game.registerGemCollected('star_sapphire')).toEqual({ starGateReady: false })
    expect(game.registerGemCollected('aurora_emerald')).toEqual({ starGateReady: false })
    expect(game.getState().currentAct).toBe(1)
    expect(game.registerGemCollected('nebula_amethyst', 5)).toEqual({
      newlyUnlockedAct: 2,
      starGateReady: false,
    })
    expect(game.registerGemCollected('nebula_amethyst')).toEqual({ starGateReady: false })
    expect(game.getState().keystonesUnlocked).toEqual(['nebula_amethyst'])
    expect(game.getState().gemCounts.nebula_amethyst).toBe(6)
    expect(game.canOpenSurface('desk')).toBe(true)
    expect(game.canOpenSurface('floor')).toBe(true)
    expect(game.canOpenSurface('ceiling')).toBe(false)
    expect(game.registerGemCollected('aurora_emerald')).toEqual({
      newlyUnlockedAct: 3,
      upgradedTool: 'grapple',
      starGateReady: false,
    })
    expect(game.registerGemCollected('aurora_emerald')).toEqual({ starGateReady: false })
    expect(game.getState()).toMatchObject({ hammerTier: 2, grappleTier: 2, currentAct: 3 })
    expect(game.canOpenSurface('ceiling')).toBe(true)
    expect(game.registerGemCollected('star_sapphire')).toEqual({ newlyUnlockedAct: 4, starGateReady: true })
    expect(game.registerGemCollected('star_sapphire')).toEqual({ starGateReady: true })
    expect(game.getState().keystonesUnlocked).toEqual(KEYSTONE_GEM_IDS)
    expect(game.completeMinecartRun().minecartCompleted).toBe(true)
    expect(game.completeMinecartRun().gemCounts.heart_moonstone).toBe(1)
    game.setComfortSpeed('gentle')
    const copy = new MiningAdventureEngine()
    expect(copy.hydrate(game.serialize())).toEqual(game.getState())
    expect(game.resetProgress()).toEqual(createInitialAdventureSave())
    expect(copy.getState().comfortSpeed).toBe('gentle')
  })
  it('rejects invalid additions and never produces an unsafe counter', () => {
    const game = new MiningAdventureEngine()
    for (const n of [0, -1, Infinity, NaN, 0.1, 1e99]) game.registerGemCollected('prism_quartz', n)
    game.registerGemCollected('garbage' as GemId)
    expect(game.getState()).toEqual(createInitialAdventureSave())
    game.registerGemCollected('prism_quartz', Number.MAX_SAFE_INTEGER)
    game.registerGemCollected('prism_quartz')
    expect(game.getState().gemCounts.prism_quartz).toBe(Number.MAX_SAFE_INTEGER)
  })
  it('validates every field including key order, tier and chapter consistency', () => {
    const game = new MiningAdventureEngine()
    const base = createInitialAdventureSave()
    const counts = base.gemCounts
    for (const patch of [
      { version: 2 },
      { currentAct: 4 },
      { currentAct: '1' },
      { extraField: true },
      { comfortSpeed: 'fast' },
      { gemCounts: [] },
      { gemCounts: null },
      { gemCounts: { ...counts, fake: 0 } },
      { gemCounts: { ...counts, prism_quartz: undefined } },
      { gemCounts: { ...counts, nebula_amethyst: 1 } },
      ...[-1, 1.3, 1e44, null, '7'].map((n) => ({ gemCounts: { ...counts, prism_quartz: n } })),
      { grappleTier: 2 },
      { hammerTier: 0 },
      { keystonesUnlocked: 'wave' },
      { minecartCompleted: true },
      { minecartCompleted: 1 },
      { currentAct: 2, keystonesUnlocked: ['nebula_amethyst'] },
      { currentAct: 2, gemCounts: { ...counts, star_sapphire: 1 }, keystonesUnlocked: ['star_sapphire'] },
      {
        currentAct: 3,
        hammerTier: 2,
        grappleTier: 2,
        gemCounts: { ...counts, nebula_amethyst: 1 },
        keystonesUnlocked: ['nebula_amethyst', 'nebula_amethyst'],
      },
    ]) {
      game.registerGemCollected('prism_quartz')
      expect(game.hydrate(JSON.stringify({ ...base, ...patch }))).toEqual(base)
    }
    for (const raw of [null, '', 'null', 'false', '[]', '{', '{"foo":"hello"}'])
      expect(game.hydrate(raw)).toEqual(base)
  })
  it('loads all four chapters from storage, resets only the game key', () => {
    const game = new MiningAdventureEngine(),
      copy = new MiningAdventureEngine()
    const db = new Map([['unrelated', 'untouched']])
    const storage = new SaveStorage({
      getItem: (k) => db.get(k) ?? null,
      setItem: (k, v) => db.set(k, v),
      removeItem: (k) => db.delete(k),
    })
    for (const id of ['prism_quartz', ...KEYSTONE_GEM_IDS] as GemId[]) {
      game.registerGemCollected(id)
      expect(storage.save(game)).toBe(true)
      expect(storage.load(copy)).toEqual(game.getState())
    }
    expect(storage.reset(game)).toBe(true)
    expect(db.size).toBe(1)
    expect(storage.load(copy)).toEqual(createInitialAdventureSave())
  })
  it('only accepts known surfaces and both valid comfort settings', () => {
    const game = new MiningAdventureEngine()
    expect(game.canOpenSurface('unknown' as never)).toBe(false)
    game.setComfortSpeed('gentle')
    game.setComfortSpeed('fast' as never)
    expect(game.getState().comfortSpeed).toBe('gentle')
    game.setComfortSpeed('standard')
    expect(game.getState().comfortSpeed).toBe('standard')
  })
  it('uses the browser store by default, even if the storage property itself becomes unavailable', () => {
    const game = new MiningAdventureEngine(),
      storage = new SaveStorage()
    const db = new Map<string, string>()
    const browser = {
      localStorage: {
        getItem: (k: string) => db.get(k) ?? null,
        setItem: (k: string, v: string) => db.set(k, v),
        removeItem: (k: string) => db.delete(k),
      },
    }
    vi.stubGlobal('window', browser)
    try {
      game.registerGemCollected('nebula_amethyst')
      expect(storage.save(game)).toBe(true)
      game.resetProgress()
      expect(storage.load(game).currentAct).toBe(2)
      expect(storage.reset(game)).toBe(true)
      expect(db.size).toBe(0)
      Object.defineProperty(browser, 'localStorage', {
        get() {
          throw Error('disabled')
        },
      })
      expect(storage.load(game)).toEqual(createInitialAdventureSave())
      expect(storage.save(game)).toBe(false)
      expect(storage.reset(game)).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it('keeps in-memory play available on quota errors and blocked storage', () => {
    const game = new MiningAdventureEngine()
    const fail = vi.fn(() => {
      throw Error('private')
    })
    const storage = new SaveStorage({ getItem: fail, setItem: fail, removeItem: fail })
    expect(storage.load(game)).toEqual(createInitialAdventureSave())
    game.registerGemCollected('honey_citrine')
    expect(storage.save(game)).toBe(false)
    expect(game.getState().gemCounts.honey_citrine).toBe(1)
    expect(storage.reset(game)).toBe(false)
    expect(game.getState()).toEqual(createInitialAdventureSave())
  })
})
