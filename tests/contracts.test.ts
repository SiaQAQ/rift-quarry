import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { createInitialAdventureSave, GEM_IDS, KEYSTONE_GEM_IDS, PERF_BUDGETS } from '../src/types/contracts'
import { withinBudget } from '../src/core/PerfBudgetHUD'

it('matches the byte-for-byte M0 freeze', () => {
  expect(
    createHash('sha256').update(readFileSync('src/types/contracts.ts')).digest('hex').toUpperCase(),
  ).toBe('D08298EB1D728C47CFC3097B7E3F27DB1F4EF3DAC51D2527E008237493590F3A')
})
it('starts at act one with distinct collections, zero inventory and basic tools', () => {
  const save = createInitialAdventureSave(),
    next = createInitialAdventureSave()
  expect(save).toEqual({
    version: 1,
    currentAct: 1,
    hammerTier: 1,
    grappleTier: 1,
    gemCounts: Object.fromEntries(GEM_IDS.map((id) => [id, 0])),
    keystonesUnlocked: [],
    minecartCompleted: false,
    comfortSpeed: 'standard',
  })
  expect(save.gemCounts).not.toBe(next.gemCounts)
  expect(save.keystonesUnlocked).not.toBe(next.keystonesUnlocked)
  expect(KEYSTONE_GEM_IDS.every((id) => id in save.gemCounts)).toBe(true)
})
it('applies inclusive budget limits independently', () => {
  expect(withinBudget(PERF_BUDGETS.MR_MAX_DRAW_CALLS, PERF_BUDGETS.MR_MAX_TRIANGLES, 1)).toBe(true)
  expect(withinBudget(51, 1, 1)).toBe(false)
  expect(withinBudget(1, 55001, 1)).toBe(false)
  expect(withinBudget(1, 1, 2)).toBe(false)
})
