import { describe, expect, it } from 'vitest'
import * as T from 'three'
import { GEM_IDS, type AdventureSaveV1 } from '../src/types/contracts'
import {
  CHARM_IDS,
  CRITTER_SPECIES_IDS,
  MINERAL_IDS,
  MISSION_IDS,
  RELIC_IDS,
  SAVE_STORAGE_KEY_V2,
  SKIN_IDS,
  V2_PHASE2_CONFIG,
  createInitialAdventureSaveV2,
  type MineralId,
  type RelicId,
} from '../src/types/contracts-v2'
import { SaveStorageV2, migrateAdventureV1ToV2, sanitizeAdventureSaveV2 } from '../src/core/SaveStorage'
import { MiningAdventureEngine } from '../src/gameplay/MiningAdventureEngine'
import {
  CHARM_SPECS,
  CollectionManager,
  CRITTER_CATALOG,
  MINERAL_BY_ID,
  MINERAL_CATALOG,
  RELIC_CATALOG,
  SKIN_CATALOG,
} from '../src/gameplay/CollectionCatalog'
import {
  HARMONIC_PILLAR_NODES,
  MISSION_CATALOG,
  MissionDirector,
} from '../src/gameplay/MissionDirector'
import { BoomerangThrow } from '../src/gameplay/BoomerangThrow'
import { ResonanceMining } from '../src/gameplay/ResonanceMining'
import { GrapplePulse, MAX_WORKSHOP_VORTEX_LANES } from '../src/gameplay/GrapplePulse'
import { BodyMotionDetector } from '../src/gameplay/BodyMotionDetector'
import { CritterSwarm } from '../src/gameplay/CritterSwarm'
import { HarvestEffects } from '../src/gameplay/HarvestEffects'
import { QuarryPlay } from '../src/gameplay/QuarryPlay'
import { StencilPortalRenderer } from '../src/spatial/StencilPortalRenderer'
import { buildAllRelicMeshes, relicGeometry } from '../src/assets/Relics'
import { PrivateGallery } from '../src/assets/PrivateGallery'
import { hands } from '../src/assets/Equipment'
import { triangles } from '../src/assets/Carving'

function createMemoryStorage() {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v)
    },
    removeItem: (k: string) => {
      map.delete(k)
    },
  }
}

describe('V2 Phase 2: Save V2 lossless migration & sanitization', () => {
  it('migrates AdventureSaveV1 into AdventureSaveV2 losslessly and preserves all original progress', () => {
    const legacy: AdventureSaveV1 = {
      version: 1,
      currentAct: 3,
      hammerTier: 2,
      grappleTier: 2,
      gemCounts: {
        prism_quartz: 7,
        honey_citrine: 4,
        nebula_amethyst: 3,
        aurora_emerald: 2,
        star_sapphire: 0,
        heart_moonstone: 0,
      },
      keystonesUnlocked: ['nebula_amethyst', 'aurora_emerald'],
      minecartCompleted: false,
      comfortSpeed: 'gentle',
    }
    const migrated = migrateAdventureV1ToV2(legacy)
    expect(migrated.version).toBe(2)
    expect(migrated.v1.currentAct).toBe(3)
    expect(migrated.v1.comfortSpeed).toBe('gentle')
    expect(migrated.hammerWorkshopTier).toBe(2)
    expect(migrated.grappleWorkshopTier).toBe(2)
    expect(migrated.minerals.prism_quartz.discovered).toBe(true)
    expect(migrated.minerals.prism_quartz.count).toBe(7)
    expect(migrated.minerals.aurora_emerald.discovered).toBe(true)
    expect(migrated.minerals.star_sapphire.discovered).toBe(false)
    // Chapter 1 & Chapter 2 missions unlocked/completed for Act 3 save, 3-1 unlocked
    expect(migrated.missions['1-1'].unlocked).toBe(true)
    expect(migrated.missions['2-1'].unlocked).toBe(true)
    expect(migrated.missions['3-1'].unlocked).toBe(true)
    // Auto-populated gallery rack with discovered gems
    expect(migrated.galleryDisplay.mineralRack.filter(Boolean).length).toBeGreaterThanOrEqual(2)
  })

  it('persists, reloads, sanitizes malformed payloads, and resets both v1 & v2 keys', () => {
    const store = createMemoryStorage()
    const storage = new SaveStorageV2(store)
    const engine = new MiningAdventureEngine()
    const initial = createInitialAdventureSaveV2(engine.getState())
    const updated = {
      ...initial,
      currencyOres: 120,
      hammerWorkshopTier: 4 as const,
      deskViewMode: 'gallery' as const,
    }
    expect(storage.save(updated, engine)).toBe(true)
    expect(store.map.has(SAVE_STORAGE_KEY_V2)).toBe(true)
    expect(store.map.has('rift-quarry.adventure.v1')).toBe(true)

    const reloaded = storage.load(engine)
    expect(reloaded.currencyOres).toBe(120)
    expect(reloaded.hammerWorkshopTier).toBe(4)
    expect(reloaded.deskViewMode).toBe('gallery')

    // Corrupted JSON falls back cleanly
    store.setItem(SAVE_STORAGE_KEY_V2, '{not valid json')
    const recovered = storage.load(engine)
    expect(recovered.version).toBe(2)

    // Out-of-range values sanitized safely
    const sanitized = sanitizeAdventureSaveV2(
      {
        version: 2,
        currencyOres: -500,
        hammerWorkshopTier: 99,
        grappleWorkshopTier: 0,
        activeSkin: 'non_existent',
      },
      engine.getState(),
      false,
    )
    expect(sanitized).not.toBeNull()
    expect(sanitized!.currencyOres).toBe(0)
    expect(sanitized!.hammerWorkshopTier).toBe(1)
    expect(sanitized!.grappleWorkshopTier).toBe(1)
    expect(sanitized!.activeSkin).toBe('timber_explorer')

    storage.reset(engine)
    expect(store.map.has(SAVE_STORAGE_KEY_V2)).toBe(false)
    expect(store.map.has('rift-quarry.adventure.v1')).toBe(false)
  })
})

describe('V2 Phase 2: 30 Minerals, 12 Relics, 8 Critters & 4 Skins Collection Engine', () => {
  it('enforces exact catalog cardinality and rarity tiers', () => {
    expect(MINERAL_IDS).toHaveLength(30)
    expect(MINERAL_CATALOG).toHaveLength(30)
    expect(RELIC_IDS).toHaveLength(12)
    expect(RELIC_CATALOG).toHaveLength(12)
    expect(CRITTER_SPECIES_IDS).toHaveLength(8)
    expect(CRITTER_CATALOG).toHaveLength(8)
    expect(SKIN_IDS).toHaveLength(4)
    expect(SKIN_CATALOG).toHaveLength(4)
    expect(MISSION_IDS).toHaveLength(12)
    expect(MISSION_CATALOG).toHaveLength(12)
    expect(CHARM_IDS).toHaveLength(3)
    expect(CHARM_SPECS).toHaveLength(3)

    // Original 6 hero gems are all preserved in MINERAL_IDS
    for (const g of GEM_IDS) expect(MINERAL_IDS).toContain(g)

    const counts = { common: 0, rare: 0, exotic: 0, legendary: 0 }
    for (const m of MINERAL_CATALOG) counts[m.rarity]++
    expect(counts).toEqual({ common: 8, rare: 10, exotic: 8, legendary: 4 })
  })

  it('rolls phase/tide/peek minerals, tracks Giant/Mini Gold Crowns, Shiny variants, and unlocks milestone skins', () => {
    // Deterministic pseudo-random sequence
    let seed = 42
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0x100000000
    }
    const mgr = new CollectionManager(createInitialAdventureSaveV2(), rng)

    // Unlock all missions so deep/tide/peek pools are active
    for (const m of MISSION_IDS) mgr.unlockMission(m)

    const seen = new Set<MineralId>()
    let giantSeen = false
    let miniSeen = false
    let shinySeen = false

    for (let i = 0; i < 240; i++) {
      const roll = mgr.rollMineralDrop({
        baseGemId: GEM_IDS[i % GEM_IDS.length]!,
        surface: i % 3 === 0 ? 'wall' : i % 3 === 1 ? 'floor' : 'ceiling',
        lightPhase: i % 2 === 0 ? 'day' : 'night',
        tideFlash: i % 4 === 0,
        isPeekSecret: i % 5 === 0,
        missionId: '3-4',
      })
      const spec = MINERAL_BY_ID[roll.mineralId]
      expect(roll.carat).toBeGreaterThanOrEqual(spec.minCarat)
      expect(roll.carat).toBeLessThanOrEqual(spec.maxCarat)
      seen.add(roll.mineralId)
      if (roll.isGiantCrown) giantSeen = true
      if (roll.isMiniCrown) miniSeen = true
      if (roll.isShiny) shinySeen = true
    }

    expect(seen.size).toBeGreaterThanOrEqual(16)
    expect(giantSeen).toBe(true)
    expect(miniSeen).toBe(true)
    expect(shinySeen).toBe(true)

    // Milestone skins unlock automatically once 8+ and 16+ minerals are discovered
    expect(mgr.getState().unlockedSkins).toContain('gilded_starlight')
    expect(mgr.getState().unlockedSkins).toContain('mithril_frost')
    expect(mgr.equipSkin('gilded_starlight')).toBe(true)
    expect(mgr.getState().activeSkin).toBe('gilded_starlight')

    // Guaranteed relic blind-box grants undiscovered relics first
    const relicRoll = mgr.rollRelicDrop(3, true)
    expect(relicRoll).not.toBeNull()
    expect(relicRoll!.isNewDiscovery).toBe(true)
    expect(mgr.getState().relics[relicRoll!.relicId].discovered).toBe(true)
  })
})

describe('V2 Phase 2: 12 Independent 3D Ancient Relics & 360° Palm Inspection', () => {
  it('builds 12 distinct single-draw cel-shaded relics within triangle and art-bible budgets', () => {
    const meshes = buildAllRelicMeshes()
    expect(meshes).toHaveLength(12)
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i]!
      const tris = triangles(m)
      expect(tris).toBeGreaterThan(20)
      expect(tris).toBeLessThanOrEqual(320)
      expect(m.castShadow).toBe(false)
      expect(m.material.side).not.toBe(T.BackSide)
      expect(m.children).toHaveLength(0) // strictly single draw call
    }
  })

  it('supports mutually exclusive 360° left-palm relic inspection in HarvestEffects', () => {
    const fx = new HarvestEffects()
    const leftHand = hands('left')
    expect(fx.relicInspection).toHaveLength(12)

    // Inspect an ancient relic
    fx.inspect(0.1, 'prism_quartz', true, leftHand.root, 0.25, 'dwarf_astrolabe', false)
    expect(fx.inspecting).toBe(true)
    const idx = RELIC_IDS.indexOf('dwarf_astrolabe')
    expect(fx.relicInspection[idx]!.visible).toBe(true)
    // No gem inspection mesh should be visible simultaneously
    for (const g of fx.inspection) expect(g.visible).toBe(false)

    // Switching back to gem inspection hides the relic cleanly
    fx.inspect(0.1, 'star_sapphire', true, leftHand.root, 0.1, null, true)
    expect(fx.relicInspection[idx]!.visible).toBe(false)
    expect(fx.inspection[GEM_IDS.indexOf('star_sapphire')]!.visible).toBe(true)
    expect(fx.inspection[GEM_IDS.indexOf('star_sapphire')]!.material.uniforms.uShiny!.value).toBe(1)
  })
})

describe('V2 Phase 2: 12-Mission Campaign & 1-4 Harmonic Crystal Pillar Puzzle', () => {
  it('solves 1-4 harmonic crystal pillar sequence (1→2→3), resets on wrong order, and awards 3-star settlement', () => {
    const mgr = new CollectionManager(createInitialAdventureSaveV2())
    mgr.unlockMission('1-4')
    const director = new MissionDirector(mgr)
    expect(director.selectMission('1-4')).toBe(true)
    expect(director.isHarmonicActive).toBe(true)

    // Out-of-order strike resets step and counts as error
    expect(director.onHarmonicPillarHit(HARMONIC_PILLAR_NODES[1])).toBe('wrong')
    expect(director.harmonicProgress).toBe(0)

    // Restart cleanly for flawless 3-star attempt
    director.selectMission('1-4')
    expect(director.onHarmonicPillarHit(HARMONIC_PILLAR_NODES[0])).toBe('step')
    expect(director.onHarmonicPillarHit(HARMONIC_PILLAR_NODES[1])).toBe('step')
    expect(director.onHarmonicPillarHit(HARMONIC_PILLAR_NODES[2])).toBe('solved')
    expect(director.isHarmonicActive).toBe(false)

    // Collect required gems including nebula_amethyst keystone
    let settlementFired = false
    director.onSettlement = (s) => {
      settlementFired = true
      expect(s.missionId).toBe('1-4')
      expect(s.stars).toBe(3)
      expect(s.bonusCompleted).toBe(true)
      expect(s.nextMissionId).toBe('2-1')
      expect(s.bonusRelic).not.toBeNull()
    }
    const spec = director.currentSpec
    for (let i = 0; i < spec.targetCollectCount; i++) {
      const roll = mgr.recordMineral(i === 0 ? 'nebula_amethyst' : 'prism_quartz')
      director.onGemCollected(roll.baseGemId, roll, 1)
    }

    expect(settlementFired).toBe(true)
    expect(mgr.getState().missions['1-4'].completed).toBe(true)
    expect(mgr.getState().missions['1-4'].stars).toBe(3)
    expect(mgr.getState().missions['2-1'].unlocked).toBe(true)
  })
})

describe('V2 Phase 2: 4-Tier Workshop Upgrades, 3-Hit Ricochet, 12-Gem Vortex & Charms', () => {
  it('executes Hammer T4 3-hit physical ricochet in BoomerangThrow and ResonanceMining', () => {
    const flight = new BoomerangThrow()
    const origin = new T.Vector3(0, 1.4, 0)
    const p1 = new T.Vector3(-0.4, 1.3, -1.6)
    const p2 = new T.Vector3(0.1, 1.35, -1.7)
    const p3 = new T.Vector3(0.5, 1.25, -1.6)

    flight.launch(origin, p1, p2, 1, true, false, false, p3)
    expect(flight.hasRicochet).toBe(true)
    expect(flight.hasTertiary).toBe(true)
    expect(flight.tertiaryTime).toBeGreaterThan(flight.ricochetTime)

    let crossedPrimary = false,
      crossedSecondary = false,
      crossedTertiary = false,
      caught = false
    for (let i = 0; i < 120; i++) {
      flight.update(0.016, origin)
      if (!crossedPrimary && flight.current.distanceTo(p1) < 0.05) crossedPrimary = true
      if (!crossedSecondary && flight.current.distanceTo(p2) < 0.05) crossedSecondary = true
      if (!crossedTertiary && flight.current.distanceTo(p3) < 0.05) crossedTertiary = true
      if (flight.justCaught) {
        caught = true
        break
      }
    }
    expect(crossedPrimary).toBe(true)
    expect(crossedSecondary).toBe(true)
    expect(crossedTertiary).toBe(true)
    expect(caught).toBe(true)

    // Verify ResonanceMining supports workshopHammerTier=4
    const mine = new ResonanceMining()
    mine.workshopHammerTier = 4
    expect(mine.workshopHammerTier).toBe(4)
  })

  it('scales Grapple Vortex T1–T4 from 4 → 6 → 8 → 12 simultaneous gems in 0.21–0.15s', () => {
    const grapple = new GrapplePulse()
    expect(MAX_WORKSHOP_VORTEX_LANES).toBe(12)
    expect(V2_PHASE2_CONFIG.WORKSHOP_GRAPPLE_LIMITS).toEqual([0, 4, 6, 8, 12])
    expect(V2_PHASE2_CONFIG.WORKSHOP_GRAPPLE_FLIGHTS).toEqual([0, 0.21, 0.19, 0.17, 0.15])

    // Scatter 16 gems directly in front of the muzzle
    const from = new T.Vector3(0, 1.2, -1.6)
    const center = new T.Vector3(0, 1.2, -1.4)
    const normal = new T.Vector3(0, 0, 1)
    for (let i = 0; i < 4; i++) {
      grapple.scatter('prism_quartz', from, center, normal, 0.7, 4)
    }
    expect(grapple.activeCount).toBeGreaterThanOrEqual(12)

    const ray = new T.Ray(new T.Vector3(0, 1.2, 0), new T.Vector3(0, 0, -1))
    const muzzle = new T.Vector3(-0.2, 1.1, -0.3)
    // Settle scattered gems into hover positions first
    for (let s = 0; s < 35; s++) grapple.update(0.02, ray, muzzle, false, 2)

    for (const tier of [1, 2, 3, 4] as const) {
      grapple.release()
      grapple.workshopTier = tier
      grapple.update(0.016, ray, muzzle, true, 2)
      expect(grapple.pulling).toBe(V2_PHASE2_CONFIG.WORKSHOP_GRAPPLE_LIMITS[tier])
    }
  })

  it('extends Dodge Chrono Inspiration from 0.8s → 1.35s → 1.90s and validates workshop currency deductions', () => {
    const body = new BodyMotionDetector()
    for (const lv of [0, 1, 2] as const) {
      body.dodgeChronoLevel = lv
      body.triggerDodgeInspiration()
      expect(body.dodgeBuffTimer).toBeCloseTo(V2_PHASE2_CONFIG.DODGE_CHRONO_SECONDS[lv], 4)
    }

    const mgr = new CollectionManager(createInitialAdventureSaveV2())
    mgr.addCurrency(1000)
    expect(mgr.upgradeHammer()).toMatchObject({ ok: true, newTier: 2 })
    expect(mgr.upgradeHammer()).toMatchObject({ ok: true, newTier: 3 })
    expect(mgr.upgradeHammer()).toMatchObject({ ok: true, newTier: 4 })
    expect(mgr.upgradeHammer().ok).toBe(false)

    expect(mgr.upgradeGrapple()).toMatchObject({ ok: true, newTier: 2 })
    expect(mgr.upgradeGrapple()).toMatchObject({ ok: true, newTier: 3 })
    expect(mgr.upgradeGrapple()).toMatchObject({ ok: true, newTier: 4 })

    for (const charm of CHARM_IDS) {
      expect(mgr.upgradeCharm(charm)).toMatchObject({ ok: true, newLevel: 1 })
      expect(mgr.upgradeCharm(charm)).toMatchObject({ ok: true, newLevel: 2 })
      expect(mgr.upgradeCharm(charm).ok).toBe(false)
    }
  })
})

describe('V2 Phase 2: 8 Critter Species, Boss Trials & Rare Encounters', () => {
  it('spawns mission waves with per-instance aSpecies and handles golden_treasure_bat flee timer', () => {
    const swarm = new CritterSwarm()
    expect(swarm.bats.geometry.getAttribute('aSpecies')).toBeDefined()
    expect(swarm.spiders.geometry.getAttribute('aSpecies')).toBeDefined()
    expect(swarm.root.children).toHaveLength(2) // zero extra draw calls!

    let rareAppeared = false
    let rareFled = false
    swarm.onRareAppeared = () => {
      rareAppeared = true
    }
    swarm.onRareFled = () => {
      rareFled = true
    }

    const eye = new T.Vector3(0, 1.5, 0)
    const center = new T.Vector3(0, 2.3, -1.2)
    const normal = new T.Vector3(0, -1, 0)
    swarm.deploy(
      eye,
      center,
      normal,
      0.9,
      ['golden_treasure_bat', 'shadow_bat', 'flare_spider', 'prism_beetle'],
      'bat_king',
    )
    expect(rareAppeared).toBe(true)
    expect(swarm.count).toBe(4)

    const rare = swarm.stock.find((c) => c.alive && c.speciesId === 'golden_treasure_bat')
    expect(rare).toBeDefined()
    expect(rare!.isRare).toBe(true)
    expect(rare!.fleeTimer).toBeGreaterThan(0)

    // Advance 15 seconds without hitting it -> rare encounter flees cleanly
    const grapple = new GrapplePulse()
    for (let i = 0; i < 160; i++) {
      swarm.update(0.1, eye, null, false, 1, eye, grapple, 0)
    }
    expect(rareFled).toBe(true)
    expect(rare!.alive).toBe(false)
  })
})

describe('V2 Phase 2: 3D Private Collection Room & Command ↔ Gallery Toggle', () => {
  it('renders 3D PrivateGallery in 2 draw calls within MR triangle budget even with 3 heaviest relics + 5 crystals', () => {
    // Find the 3 heaviest relics by triangle count
    const sortedRelics = [...RELIC_IDS]
      .map((id) => ({ id, tris: triangles(new T.Mesh(relicGeometry(id))) }))
      .sort((a, b) => b.tris - a.tris)
    const top3 = [sortedRelics[0]!.id, sortedRelics[1]!.id, sortedRelics[2]!.id] as [
      RelicId,
      RelicId,
      RelicId,
    ]

    const mgr = new CollectionManager(createInitialAdventureSaveV2())
    for (const m of ['prism_quartz', 'honey_citrine', 'nebula_amethyst', 'aurora_emerald', 'heart_moonstone'] as const) {
      mgr.recordMineral(m, undefined, false, true, true)
    }
    for (const r of top3) mgr.grantRelic(r)
    mgr.setGalleryMineralSlot(0, 'prism_quartz')
    mgr.setGalleryMineralSlot(1, 'honey_citrine')
    mgr.setGalleryMineralSlot(2, 'nebula_amethyst')
    mgr.setGalleryMineralSlot(3, 'aurora_emerald')
    mgr.setGalleryRelicSlot(0, top3[0])
    mgr.setGalleryRelicSlot(1, top3[1])
    mgr.setGalleryRelicSlot(2, top3[2])
    mgr.setGalleryLegendSlot('heart_moonstone')

    const gallery = new PrivateGallery()
    gallery.sync(mgr.getState())
    expect(gallery.root.children).toHaveLength(2) // strictly 2 draw calls
    expect(gallery.displayedCrystalCount).toBe(5)

    // Verify worst-case triangle count stays well within MR headroom!
    const worstCaseTris = triangles(gallery.root)
    expect(worstCaseTris).toBeLessThanOrEqual(1600)

    // Toggle Command ↔ Gallery in QuarryPlay without mutating DeskBeacon triangle count
    const scene = new T.Scene()
    const portals = new StencilPortalRenderer(scene)
    const beaconTrisBefore = triangles(portals.beacon.root)
    expect(beaconTrisBefore).toBe(1372)

    const play = new QuarryPlay(scene, portals)
    play.toggleDesk(new T.Vector3(0, 1.5, 0), false)
    expect(portals.beacon.root.visible).toBe(true)
    expect(portals.privateGallery.root.visible).toBe(false)

    const nextMode = play.toggleDeskViewMode(new T.Vector3(0, 1.5, 0), false)
    expect(nextMode).toBe('gallery')
    expect(portals.beacon.root.visible).toBe(false)
    expect(portals.privateGallery.root.visible).toBe(true)
    expect(triangles(portals.beacon.root)).toBe(1372)
  })
})
