/**
 * 《裂隙寻晶 / Rift Quarry》V2 深度收集数据库、随机鉴定掉落引擎与 4 阶工坊管理器
 *
 * - 30 种矿物：普通 8 / 稀有 10 / 珍奇 8 / 传说秘宝 4（含 6 大主角宝石 + 随机克拉数 + 👑大小金冠 + ✦异色闪光 Shiny）
 * - 12 件古代遗物盲盒：支持 3D 掌心赏玩与地下晶窟世界观手记
 * - 8 种晶怪记录：含罕见随机奇遇「黄金财宝蝠 / 晶矿搬运蛛」
 * - 4 套收藏涂装：图鉴里程碑自动永久解锁
 * - 4 阶工坊：飞锤 1-4 阶、磁吸 1-4 阶、3 项探险护符 + 3D 私人收藏室展位自选
 */

import type { AdventureSaveV1, GemId, SurfaceKind } from '../types/contracts'
import {
  CHARM_IDS,
  CRITTER_SPECIES_IDS,
  MINERAL_IDS,
  MISSION_IDS,
  RELIC_IDS,
  SKIN_IDS,
  V2_PHASE2_CONFIG,
  createInitialAdventureSaveV2,
  type AdventureSaveV2,
  type CharmId,
  type CritterCollectionRecord,
  type CritterSpeciesId,
  type CritterSpeciesSpec,
  type DeskViewMode,
  type GalleryDisplayConfig,
  type LightPhase,
  type MineralCollectionRecord,
  type MineralDropRoll,
  type MineralId,
  type MineralRarity,
  type MineralSpec,
  type MissionId,
  type MissionProgressRecord,
  type RelicCollectionRecord,
  type RelicDropRoll,
  type RelicId,
  type RelicSpec,
  type SkinId,
  type SkinSpec,
  type WorkshopTier,
} from '../types/contracts-v2'

// ============================================================================
// 1. 30 种矿物图鉴数据库（普通 8 / 稀有 10 / 珍奇 8 / 传说秘宝 4）
// ============================================================================

export const MINERAL_CATALOG: readonly MineralSpec[] = [
  // ---------- 普通（8 种） ----------
  {
    id: 'prism_quartz',
    name: '虹光棱晶',
    enName: 'PRISM QUARTZ',
    rarity: 'common',
    baseGemId: 'prism_quartz',
    colorHex: 0x8cc8ef,
    accentHex: 0xdff5ff,
    unlockMission: '1-1',
    condition: 'any',
    surfaces: ['wall', 'floor', 'ceiling'],
    minCarat: 1.2,
    maxCarat: 6.4,
    miniCrownMax: 1.75,
    giantCrownMin: 5.75,
    valueOres: 2,
    clue: '第一章墙面 · 晨曦明窟随处可见的透亮六方棱晶',
    note: '光线斜入岩缝时，会在棱面间折出轻柔的彩虹微光，是新手探险家最先结识的伙伴。',
  },
  {
    id: 'honey_citrine',
    name: '晨曦蜜黄晶',
    enName: 'HONEY CITRINE',
    rarity: 'common',
    baseGemId: 'honey_citrine',
    colorHex: 0xf0bc5e,
    accentHex: 0xfff0b5,
    unlockMission: '1-1',
    condition: 'any',
    surfaces: ['wall', 'floor', 'ceiling'],
    minCarat: 1.4,
    maxCarat: 7.2,
    miniCrownMax: 2.0,
    giantCrownMin: 6.45,
    valueOres: 2,
    clue: '第一章墙面 · 阳光斜照处常见暖金晶簇',
    note: '内部像凝固了一小勺暖融融的山谷晨蜜，敲击时自带温润的木琴余韵。',
  },
  {
    id: 'mist_calcite',
    name: '雾羽方解石',
    enName: 'MIST CALCITE',
    rarity: 'common',
    baseGemId: 'prism_quartz',
    colorHex: 0xbcd8df,
    accentHex: 0xeef8fa,
    unlockMission: '1-1',
    condition: 'day',
    surfaces: ['wall', 'floor'],
    minCarat: 1.5,
    maxCarat: 6.8,
    miniCrownMax: 2.05,
    giantCrownMin: 6.1,
    valueOres: 2,
    clue: '第一章墙面 · ☀ 开灯日光相下伴生于棱晶脉旁',
    note: '切面拥有奇特的双折射错位感，透过它看远方岩拱会出现柔和的重影。',
  },
  {
    id: 'sun_amber_ore',
    name: '暖阳松脂晶',
    enName: 'SUN AMBER ORE',
    rarity: 'common',
    baseGemId: 'honey_citrine',
    colorHex: 0xe69f4c,
    accentHex: 0xffe4a8,
    unlockMission: '1-1',
    condition: 'day',
    surfaces: ['wall', 'floor'],
    minCarat: 1.1,
    maxCarat: 5.8,
    miniCrownMax: 1.6,
    giantCrownMin: 5.2,
    valueOres: 2,
    clue: '第一章墙面 · ☀ 开灯日光相暖光岩脊易产出',
    note: '古老地下松根渗出的脂液经万年晶化而成，迎光可见丝丝暖金云絮。',
  },
  {
    id: 'moss_agate',
    name: '苔影水草玛瑙',
    enName: 'MOSS AGATE',
    rarity: 'common',
    baseGemId: 'aurora_emerald',
    colorHex: 0x76b89e,
    accentHex: 0xc5ebd8,
    unlockMission: '1-2',
    condition: 'any',
    surfaces: ['wall', 'floor'],
    minCarat: 1.6,
    maxCarat: 7.5,
    miniCrownMax: 2.2,
    giantCrownMin: 6.7,
    valueOres: 2,
    clue: '1-2 及后续裂隙 · 潮湿岩台与深井苔藓层伴生',
    note: '半透明晶体内舒展着蕨叶般的青绿苔影，仿佛封印了微缩森林。',
  },
  {
    id: 'slate_pyrite',
    name: '岩板星铁晶',
    enName: 'SLATE PYRITE',
    rarity: 'common',
    baseGemId: 'honey_citrine',
    colorHex: 0xcab276,
    accentHex: 0xf4e4b2,
    unlockMission: '1-2',
    condition: 'any',
    surfaces: ['wall', 'floor'],
    minCarat: 2.0,
    maxCarat: 9.0,
    miniCrownMax: 2.7,
    giantCrownMin: 8.1,
    valueOres: 2,
    clue: '1-2 及深井岩壁 · 常规矿脉击碎后伴生掉落',
    note: '天然长成规整立方体与五角十二面体，常被老矿工当作打磨工具的基准石。',
  },
  {
    id: 'dew_feldspar',
    name: '朝露冰长石',
    enName: 'DEW FELDSPAR',
    rarity: 'common',
    baseGemId: 'prism_quartz',
    colorHex: 0xa4ced9,
    accentHex: 0xe6f8fc,
    unlockMission: '2-1',
    condition: 'deep',
    surfaces: ['floor'],
    minCarat: 1.5,
    maxCarat: 6.5,
    miniCrownMax: 2.0,
    giantCrownMin: 5.85,
    valueOres: 3,
    clue: '第二章雾霭深井 · 高抛垂钓常规岩脉产出',
    note: '井底水汽凝结在晶表，旋转时会闪过一抹清凉的青瓷月白光晕。',
  },
  {
    id: 'rose_halite',
    name: '珊瑚盐晶',
    enName: 'ROSE HALITE',
    rarity: 'common',
    baseGemId: 'honey_citrine',
    colorHex: 0xec9f96,
    accentHex: 0xffdcd6,
    unlockMission: '2-1',
    condition: 'any',
    surfaces: ['floor', 'ceiling'],
    minCarat: 1.3,
    maxCarat: 6.0,
    miniCrownMax: 1.8,
    giantCrownMin: 5.4,
    valueOres: 3,
    clue: '第二章雾霭深井 · 井壁螺旋木梯附近易寻',
    note: '古海洋干涸后留下的温和珊瑚粉结晶，敲碎时发出清脆如糖霜的声响。',
  },

  // ---------- 稀有（10 种） ----------
  {
    id: 'frost_fluorite',
    name: '幽蓝萤石',
    enName: 'FROST FLUORITE',
    rarity: 'rare',
    baseGemId: 'prism_quartz',
    colorHex: 0x62d5d8,
    accentHex: 0xbdfaf9,
    unlockMission: '1-2',
    condition: 'night',
    surfaces: ['wall', 'floor', 'ceiling'],
    minCarat: 2.1,
    maxCarat: 8.6,
    miniCrownMax: 2.75,
    giantCrownMin: 7.75,
    valueOres: 4,
    clue: '1-2 起 · 🌙 关灯荧光夜相下开采矿脉出现',
    note: '日光下沉静素雅，一旦关灯便会吐露澄澈的冰青荧光，如呼吸般轻盈起伏。',
  },
  {
    id: 'twilight_malachite',
    name: '暮色孔雀晶',
    enName: 'TWILIGHT MALACHITE',
    rarity: 'rare',
    baseGemId: 'aurora_emerald',
    colorHex: 0x4ca996,
    accentHex: 0x9de6cf,
    unlockMission: '1-2',
    condition: 'peek',
    surfaces: ['wall', 'floor'],
    minCarat: 2.4,
    maxCarat: 9.2,
    miniCrownMax: 3.1,
    giantCrownMin: 8.35,
    valueOres: 5,
    clue: '1-2 起 · 探头窥视裂隙盲区「死角秘宝」高概率产出',
    note: '层叠着丝绒般的青绿环纹，只有凑近门框死角细心探望的探险家才找得到。',
  },
  {
    id: 'cobalt_spinel',
    name: '星钴尖晶石',
    enName: 'COBALT SPINEL',
    rarity: 'rare',
    baseGemId: 'star_sapphire',
    colorHex: 0x5c84de,
    accentHex: 0xb7d0ff,
    unlockMission: '1-3',
    condition: 'night',
    surfaces: ['wall', 'ceiling'],
    minCarat: 1.8,
    maxCarat: 7.4,
    miniCrownMax: 2.4,
    giantCrownMin: 6.65,
    valueOres: 4,
    clue: '1-3 起 · 🌙 关灯荧光夜相击破荧光矿或双相核心',
    note: '八面体切面天生锐利清亮，折射出深邃又不发黑的矢车菊夜蓝。',
  },
  {
    id: 'lantern_topaz',
    name: '矿灯托帕石',
    enName: 'LANTERN TOPAZ',
    rarity: 'rare',
    baseGemId: 'honey_citrine',
    colorHex: 0xf4ae52,
    accentHex: 0xffe4a0,
    unlockMission: '1-3',
    condition: 'day',
    surfaces: ['wall', 'floor'],
    minCarat: 2.2,
    maxCarat: 8.8,
    miniCrownMax: 2.9,
    giantCrownMin: 7.9,
    valueOres: 4,
    clue: '1-3 起 · ☀ 开灯日光相融化双相霜壳后常见伴生',
    note: '在幽暗矿道里如同悬着一盏袖珍黄铜矿灯，散发令人安心的暖琥珀光。',
  },
  {
    id: 'echo_kunzite',
    name: '回声紫锂辉',
    enName: 'ECHO KUNZITE',
    rarity: 'rare',
    baseGemId: 'nebula_amethyst',
    colorHex: 0xd18ed9,
    accentHex: 0xf9d6ff,
    unlockMission: '1-4',
    condition: 'night',
    surfaces: ['wall', 'ceiling'],
    minCarat: 2.0,
    maxCarat: 8.2,
    miniCrownMax: 2.65,
    giantCrownMin: 7.4,
    valueOres: 5,
    clue: '1-4 音律晶柱起 · 🌙 关灯敲击共振矿脉或音律柱出现',
    note: '受到五声音阶震动时会发出丁香粉紫色的柔和余晖，被称作会唱歌的晶体。',
  },
  {
    id: 'glacier_aquamarine',
    name: '冰川海蓝宝',
    enName: 'GLACIER AQUAMARINE',
    rarity: 'rare',
    baseGemId: 'prism_quartz',
    colorHex: 0x70cad8,
    accentHex: 0xd0f9ff,
    unlockMission: '2-1',
    condition: 'deep',
    surfaces: ['floor'],
    minCarat: 2.5,
    maxCarat: 9.6,
    miniCrownMax: 3.2,
    giantCrownMin: 8.7,
    valueOres: 5,
    clue: '第二章雾霭深井 · 垂钓深层岩台矿脉产出',
    note: '透澈得宛如深井冬泉凝成的冰柱，握在掌心能听见细微的清泉回响。',
  },
  {
    id: 'dawn_rhodochrosite',
    name: '朝霞菱锰矿',
    enName: 'DAWN RHODOCHROSITE',
    rarity: 'rare',
    baseGemId: 'honey_citrine',
    colorHex: 0xe67c8a,
    accentHex: 0xffcdd4,
    unlockMission: '2-2',
    condition: 'peek',
    surfaces: ['floor', 'wall'],
    minCarat: 2.0,
    maxCarat: 7.9,
    miniCrownMax: 2.6,
    giantCrownMin: 7.1,
    valueOres: 5,
    clue: '2-2 起 · 探头发现井壁与墙缘死角秘宝易得',
    note: '温柔的玫瑰朝霞纹理与奶油白带交织，如手绘水粉层层晕染。',
  },
  {
    id: 'velvet_tanzanite',
    name: '天鹅绒坦桑晶',
    enName: 'VELVET TANZANITE',
    rarity: 'rare',
    baseGemId: 'nebula_amethyst',
    colorHex: 0x7b72d6,
    accentHex: 0xcbc7ff,
    unlockMission: '2-3',
    condition: 'night',
    surfaces: ['floor', 'ceiling'],
    minCarat: 1.9,
    maxCarat: 7.8,
    miniCrownMax: 2.5,
    giantCrownMin: 7.0,
    valueOres: 5,
    clue: '2-3 起 · 🌙 关灯夜相在深井或天穹开采获得',
    note: '随观察角度在靛蓝与薰衣草紫间丝滑游移，三色性极为迷人。',
  },
  {
    id: 'tidal_labradorite',
    name: '潮汐拉长石',
    enName: 'TIDAL LABRADORITE',
    rarity: 'rare',
    baseGemId: 'aurora_emerald',
    colorHex: 0x5ba3b8,
    accentHex: 0xaef4e8,
    unlockMission: '2-3',
    condition: 'tide',
    surfaces: ['floor', 'ceiling'],
    minCarat: 2.8,
    maxCarat: 10.4,
    miniCrownMax: 3.6,
    giantCrownMin: 9.4,
    valueOres: 6,
    clue: '2-3 起 · ⚡ 明暗潮汐翻相窗口内开采矿脉出现',
    note: '只在明暗潮汐交汇的瞬间展露青金蝶翼晕彩，平时低调如雾青板岩。',
  },
  {
    id: 'cinder_garnet',
    name: '暖烬石榴晶',
    enName: 'CINDER GARNET',
    rarity: 'rare',
    baseGemId: 'honey_citrine',
    colorHex: 0xd46a5a,
    accentHex: 0xffbda8,
    unlockMission: '3-1',
    condition: 'any',
    surfaces: ['ceiling', 'floor'],
    minCarat: 1.7,
    maxCarat: 7.1,
    miniCrownMax: 2.25,
    giantCrownMin: 6.4,
    valueOres: 5,
    clue: '第三章午夜星穹 · 击落穹顶晶怪或开采穹顶矿脉获得',
    note: '像星夜篝火余烬般温润通红，绝不刺眼，却透着勃勃暖意。',
  },

  // ---------- 珍奇（8 种，含三枚主线密钥主晶） ----------
  {
    id: 'nebula_amethyst',
    name: '星云紫晶',
    enName: 'NEBULA AMETHYST',
    rarity: 'exotic',
    baseGemId: 'nebula_amethyst',
    colorHex: 0xa274d9,
    accentHex: 0xebd4ff,
    unlockMission: '1-1',
    condition: 'any',
    surfaces: ['wall', 'ceiling'],
    minCarat: 3.0,
    maxCarat: 12.0,
    miniCrownMax: 3.95,
    giantCrownMin: 10.8,
    valueOres: 8,
    clue: '第一章墙面 · 晨曦/幽蓝洞窟深层【主线密钥 #1】',
    note: '晶核深处盘旋着微缩星云漩涡，在双目立体视差下仿佛能望见另一座宇宙。',
  },
  {
    id: 'aurora_emerald',
    name: '极光海绿晶',
    enName: 'AURORA EMERALD',
    rarity: 'exotic',
    baseGemId: 'aurora_emerald',
    colorHex: 0x45cca3,
    accentHex: 0xbaffea,
    unlockMission: '2-1',
    condition: 'deep',
    surfaces: ['floor'],
    minCarat: 3.2,
    maxCarat: 12.6,
    miniCrownMax: 4.15,
    giantCrownMin: 11.4,
    valueOres: 9,
    clue: '第二章雾霭深井 · 深层垂钓【主线密钥 #2】',
    note: '内部浮游着青绿丝带般的极光波纹，能够共鸣并强化探险家的星光工坊工具。',
  },
  {
    id: 'star_sapphire',
    name: '午夜星蓝宝',
    enName: 'STAR SAPPHIRE',
    rarity: 'exotic',
    baseGemId: 'star_sapphire',
    colorHex: 0x4f78d8,
    accentHex: 0xbad6ff,
    unlockMission: '3-1',
    condition: 'any',
    surfaces: ['ceiling'],
    minCarat: 3.4,
    maxCarat: 13.0,
    miniCrownMax: 4.3,
    giantCrownMin: 11.8,
    valueOres: 10,
    clue: '第三章午夜星穹 · 击落穹顶晶怪掉落【主线密钥 #3】',
    note: '双层繁星折射在午夜靛蓝中缓缓游动，是唤醒终极星门不可或缺的钥匙。',
  },
  {
    id: 'eclipse_opal',
    name: '双相日蚀欧泊',
    enName: 'ECLIPSE OPAL',
    rarity: 'exotic',
    baseGemId: 'prism_quartz',
    colorHex: 0x82b2d8,
    accentHex: 0xffe4b8,
    unlockMission: '1-3',
    condition: 'night',
    surfaces: ['wall', 'floor', 'ceiling'],
    minCarat: 2.6,
    maxCarat: 10.8,
    miniCrownMax: 3.45,
    giantCrownMin: 9.7,
    valueOres: 9,
    clue: '1-3 起 · 融化双相霜壳后于 🌙 关灯夜相一锤破核低概率出现',
    note: '一半封存暖阳金辉、一半藏匿星夜青雾，记录着洞窟明暗交替的瞬间。',
  },
  {
    id: 'solstice_alexandrite',
    name: '至日变色亚历山大石',
    enName: 'SOLSTICE ALEXANDRITE',
    rarity: 'exotic',
    baseGemId: 'aurora_emerald',
    colorHex: 0x62baac,
    accentHex: 0xdca0e8,
    unlockMission: '2-3',
    condition: 'tide',
    surfaces: ['floor', 'ceiling'],
    minCarat: 2.8,
    maxCarat: 11.2,
    miniCrownMax: 3.65,
    giantCrownMin: 10.1,
    valueOres: 10,
    clue: '2-3 深井明暗潮汐起 · ⚡ 潮汐翻相瞬间开采【潮汐闪现矿】概率出现',
    note: '☀开灯时如翠绿林叶，🌙关灯时化作淡紫浆果，是潮汐奇晶中的珍品。',
  },
  {
    id: 'abyss_tourmaline',
    name: '深井西瓜碧玺',
    enName: 'ABYSS TOURMALINE',
    rarity: 'exotic',
    baseGemId: 'aurora_emerald',
    colorHex: 0x66c4a4,
    accentHex: 0xffb8b8,
    unlockMission: '2-2',
    condition: 'peek',
    surfaces: ['floor', 'wall'],
    minCarat: 2.9,
    maxCarat: 11.6,
    miniCrownMax: 3.75,
    giantCrownMin: 10.4,
    valueOres: 9,
    clue: '2-2 起 · 探头发现深井盲区「死角秘宝」稀有掉落',
    note: '外缘青翠、晶心暖粉，如被岩壁悄然珍藏的夏日切面画。',
  },
  {
    id: 'comet_peridot',
    name: '彗尾橄榄晶',
    enName: 'COMET PERIDOT',
    rarity: 'exotic',
    baseGemId: 'honey_citrine',
    colorHex: 0xaad46a,
    accentHex: 0xf4ffbd,
    unlockMission: '3-2',
    condition: 'tide',
    surfaces: ['ceiling', 'floor'],
    minCarat: 2.5,
    maxCarat: 10.2,
    miniCrownMax: 3.3,
    giantCrownMin: 9.2,
    valueOres: 10,
    clue: '第三章天穹 · 击落稀有晶怪或在 ⚡ 潮汐窗口击破穹顶矿脉出现',
    note: '宛如流星划过天穹落入岩层的青金星屑，在暗处泛出清甜的嫩叶辉光。',
  },
  {
    id: 'phantom_celestite',
    name: '幻穹天青石',
    enName: 'PHANTOM CELESTITE',
    rarity: 'exotic',
    baseGemId: 'star_sapphire',
    colorHex: 0x7cb6e6,
    accentHex: 0xdff2ff,
    unlockMission: '3-1',
    condition: 'night',
    surfaces: ['ceiling'],
    minCarat: 3.1,
    maxCarat: 12.2,
    miniCrownMax: 4.0,
    giantCrownMin: 11.0,
    valueOres: 10,
    clue: '第三章午夜星穹 · 🌙 关灯夜相开采天穹荧光矿簇出现',
    note: '晶柱如冰蓝羽毛般向穹顶舒展，常伴随空灵的风铃微光音。',
  },

  // ---------- 传说秘宝（4 种） ----------
  {
    id: 'heart_moonstone',
    name: '地心月光主晶',
    enName: 'HEART MOONSTONE',
    rarity: 'legendary',
    baseGemId: 'heart_moonstone',
    colorHex: 0xd4e2f0,
    accentHex: 0xfff8eb,
    unlockMission: '3-4',
    condition: 'any',
    surfaces: ['wall', 'floor', 'ceiling'],
    minCarat: 6.0,
    maxCarat: 24.0,
    miniCrownMax: 7.8,
    giantCrownMin: 21.6,
    valueOres: 20,
    clue: '终章矿车大圣殿终点祭坛唤醒，或于 3-4 星门试炼后极低概率共鸣出现',
    note: '整座裂隙晶窟的心脏，珠光虹彩如柔月潮汐缓缓流淌，是探险家最高荣耀。',
  },
  {
    id: 'crown_benitoite',
    name: '王冠蓝锥矿',
    enName: 'CROWN BENITOITE',
    rarity: 'legendary',
    baseGemId: 'star_sapphire',
    colorHex: 0x5c8ef0,
    accentHex: 0xdbf0ff,
    unlockMission: '2-3',
    condition: 'tide',
    surfaces: ['floor', 'ceiling'],
    minCarat: 4.2,
    maxCarat: 16.8,
    miniCrownMax: 5.5,
    giantCrownMin: 15.1,
    valueOres: 16,
    clue: '2-3 起 · ⚡ 明暗潮汐翻相瞬间于深井/星穹低概率刷新',
    note: '罕见的三角形宝石晶体，在荧光夜相下会绽放出梦幻的冰蓝晕轮。',
  },
  {
    id: 'astral_painite',
    name: '星髓硅硼钙铝石',
    enName: 'ASTRAL PAINITE',
    rarity: 'legendary',
    baseGemId: 'nebula_amethyst',
    colorHex: 0xc26c8c,
    accentHex: 0xffd2b8,
    unlockMission: '3-3',
    condition: 'peek',
    surfaces: ['wall', 'floor', 'ceiling'],
    minCarat: 4.0,
    maxCarat: 15.6,
    miniCrownMax: 5.2,
    giantCrownMin: 14.1,
    valueOres: 18,
    clue: '3-3 起 · 击落【黄金财宝蝠】或于死角秘宝/潮汐中极低概率现身',
    note: '世间屈指可数的地心稀晶，红茶紫与暖琥珀在棱镜深处交融生辉。',
  },
  {
    id: 'genesis_prism_heart',
    name: '创世万象棱心',
    enName: 'GENESIS PRISM HEART',
    rarity: 'legendary',
    baseGemId: 'heart_moonstone',
    colorHex: 0x9de6e4,
    accentHex: 0xfff0c8,
    unlockMission: '3-4',
    condition: 'tide',
    surfaces: ['wall', 'floor', 'ceiling'],
    minCarat: 5.5,
    maxCarat: 22.0,
    miniCrownMax: 7.2,
    giantCrownMin: 19.8,
    valueOres: 22,
    clue: '3-4 星门守卫试炼及以后 · ⚡ 潮汐闪现矿与三星宝箱极低概率降临',
    note: '汇聚日光晨曦、深井极光与午夜星穹三界灵韵的终极传说奇晶。',
  },
] as const

export const MINERAL_BY_ID: Readonly<Record<MineralId, MineralSpec>> = Object.fromEntries(
  MINERAL_CATALOG.map((m) => [m.id, m]),
) as Record<MineralId, MineralSpec>

// ============================================================================
// 2. 12 件独立 3D 低模古代遗物数据库
// ============================================================================

export const RELIC_CATALOG: readonly RelicSpec[] = [
  {
    id: 'amber_fossil',
    name: '远古琥珀虫珀',
    enName: 'ANCIENT AMBER FOSSIL',
    chapter: 1,
    colorHex: 0xe6a64c,
    clue: '第一章墙面 · 击碎死角秘宝或深层岩脉随机爆出',
    lore: '一块通透的远古松脂琥珀，内部封印着一只展翅欲飞的微光晶翼甲虫，证明百万年前此处曾是温暖森林。',
  },
  {
    id: 'dwarf_astrolabe',
    name: '矮人铜星盘',
    enName: 'DWARVEN ASTROLABE',
    chapter: 1,
    colorHex: 0xd9a85a,
    clue: '第一章墙面 · 1-2 起岩脉盲盒或三星宝箱随机爆出',
    lore: '双环同心黄铜仪盘，刻着地下潮汐的刻度；地底工匠曾依靠它预判明暗潮汐的翻相时刻。',
  },
  {
    id: 'crystal_trilobite',
    name: '结晶三叶虫',
    enName: 'CRYSTAL TRILOBITE',
    chapter: 1,
    colorHex: 0x7cb9b0,
    clue: '第一章墙面 · 1-3 双相矿脉或深井岩床随机爆出',
    lore: '远古浅海三叶虫的甲壳被青绿方解石丝丝置换，节节分明的背甲在光线下温润如玉。',
  },
  {
    id: 'miner_brass_lamp',
    name: '矿工黄铜灯',
    enName: 'EXPLORER BRASS LAMP',
    chapter: 1,
    colorHex: 0xe5b769,
    clue: '第一章关灯夜相或 1-4 音律试炼通关宝箱随机爆出',
    lore: '初代裂隙勘探队留下的手提风灯，灯芯早已化作一粒暖色晶砂，却依然能映亮整段幽蓝矿道。',
  },
  {
    id: 'star_crystal_bell',
    name: '星纹晶铃',
    enName: 'STAR-ETCHED BELL',
    chapter: 2,
    colorHex: 0x8ccbe0,
    clue: '第二章雾霭深井 · 垂钓深层矿脉或三星宝箱爆出',
    lore: '轻摇便会响起纯净的五声音阶 C5 泛音，古代守井人用它呼唤沉睡在井底的极光矿脉。',
  },
  {
    id: 'twin_crystal_core',
    name: '双生晶核',
    enName: 'TWIN RESONANCE CORE',
    chapter: 2,
    colorHex: 0x9b8ee0,
    clue: '第二章雾霭深井 · 2-3 明暗潮汐或双相矿破核爆出',
    lore: '一枚暖金日光核与一枚幽蓝荧光核彼此缠绕悬停，正是明暗双相地质奇观的微观缩影。',
  },
  {
    id: 'earth_core_gear',
    name: '地心齿轮',
    enName: 'EARTH-CORE GEAR',
    chapter: 2,
    colorHex: 0xc99658,
    clue: '第二章雾霭深井 · 击落晶矿搬运蛛或深层暗格爆出',
    lore: '咬合严密的古铜八齿机关轮，据推测曾驱动通往地心大圣殿的旧式木铜矿车升降梯。',
  },
  {
    id: 'moon_stele_shard',
    name: '月光石碑片',
    enName: 'MOONLIGHT STELE SHARD',
    chapter: 2,
    colorHex: 0x98b4d8,
    clue: '第二章 2-4 晶蛛母巢试炼或深井暗格随机爆出',
    lore: '青灰板岩残碑上蚀刻着三枚主晶排列星图，末尾写着：「聚三星之辉，启地心月门」。',
  },
  {
    id: 'sun_prism_dial',
    name: '晨曦日晷棱镜',
    enName: 'DAWN PRISM SUNDIAL',
    chapter: 3,
    colorHex: 0xf0c975,
    clue: '第三章午夜星穹 · ☀ 开灯破除暗影盾或三星宝箱爆出',
    lore: '将一束斜阳分为七道暖光丝带的古铜棱镜台，曾矗立在天窗圣殿入口指引归途。',
  },
  {
    id: 'geode_compass',
    name: '晶洞方位罗盘',
    enName: 'GEODE WAYFINDER',
    chapter: 3,
    colorHex: 0x6ec2b8,
    clue: '第三章午夜星穹 · 击落稀有晶怪或死角秘宝爆出',
    lore: '嵌在半颗晶簇母岩内的浮针罗盘，指针永不指北，而是坚定指向最近的一处未发现裂隙。',
  },
  {
    id: 'obsidian_flute',
    name: '音律晶笛',
    enName: 'HARMONIC FLUTE',
    chapter: 3,
    colorHex: 0x7a76ad,
    clue: '第三章午夜星穹 · 3-2 / 3-3 弹反晶球或财宝蝠掉落',
    lore: '以紫青黑曜晶打磨而成的五孔短笛，吹响时能让漂浮的星尘汇成一道柔光星桥。',
  },
  {
    id: 'aurora_chalice',
    name: '极光圣杯残件',
    enName: 'AURORA CHALICE',
    chapter: 3,
    colorHex: 0x7cd8c8,
    clue: '第三章 3-4 星门守卫试炼或三星宝箱稀有掉落',
    lore: '大圣殿祭坛旁的礼器残杯，杯底常年盛着一汪不会蒸发、宛如星河倒影的极光液晶。',
  },
] as const

export const RELIC_BY_ID: Readonly<Record<RelicId, RelicSpec>> = Object.fromEntries(
  RELIC_CATALOG.map((r) => [r.id, r]),
) as Record<RelicId, RelicSpec>

// ============================================================================
// 3. 8 种晶怪志数据库（含罕见随机奇遇：黄金财宝蝠 / 晶矿搬运蛛）
// ============================================================================

export const CRITTER_CATALOG: readonly CritterSpeciesSpec[] = [
  {
    id: 'crystal_bat',
    name: '紫晶蝠',
    enName: 'CRYSTAL BAT',
    visualKind: 'crystal_bat',
    variantIndex: 0,
    shieldKind: 'none',
    baseHp: 2,
    isRareEncounter: false,
    colorHex: 0xc9a3ea,
    clue: '第三章午夜星穹 · 最常见的基础空中晶怪',
    lore: '半透明的淡紫薄翼在星穹中轻盈振翅，击散后会化作一捧清脆的午夜星蓝宝。',
  },
  {
    id: 'shadow_bat',
    name: '暗影晶蝠',
    enName: 'SHADOW BAT',
    visualKind: 'crystal_bat',
    variantIndex: 1,
    shieldKind: 'shadow_shield',
    baseHp: 2,
    isRareEncounter: false,
    colorHex: 0x6f5ec4,
    clue: '第三章午夜星穹 · 🌙 夜相披挂暗影盾，按 B/X ☀ 开灯即可破盾',
    lore: '偏爱幽暗荧光的护盾晶蝠，在开灯光照下暗影膜会瞬间消融。',
  },
  {
    id: 'crystal_spider',
    name: '星晶小蛛',
    enName: 'STAR SPIDER',
    visualKind: 'crystal_spider',
    variantIndex: 0,
    shieldKind: 'none',
    baseHp: 3,
    isRareEncounter: false,
    colorHex: 0x62c5d3,
    clue: '第二章深井试炼 / 第三章天穹 · 沿裂隙边缘巡游的圆润晶蛛',
    lore: '六足踏着节奏轻快的节拍在门沿游走，圆滚滚的水晶背壳毫无威慑却格外贪玩。',
  },
  {
    id: 'flare_spider',
    name: '耀斑晶蛛',
    enName: 'FLARE SPIDER',
    visualKind: 'crystal_spider',
    variantIndex: 1,
    shieldKind: 'flare_shell',
    baseHp: 3,
    isRareEncounter: false,
    colorHex: 0xf0a65a,
    clue: '2-4 母巢试炼 / 第三章天穹 · ☀ 开灯披挂耀斑壳，🌙 关灯显露弱点',
    lore: '受强光照射时会凝结一层暖金色耀斑硬壳，关灯后便露出松软晶核。',
  },
  {
    id: 'prism_beetle',
    name: '棱镜甲虫',
    enName: 'PRISM BEETLE',
    visualKind: 'crystal_spider',
    variantIndex: 2,
    shieldKind: 'flare_shell',
    baseHp: 4,
    isRareEncounter: false,
    colorHex: 0x7cb8e8,
    clue: '3-2 双盾混合波次 / 3-4 星门试炼 · 蓄力破甲或关灯弹反克制',
    lore: '背甲由多面体棱镜拼接而成，能折射普通脉冲，唯有切相或金光破甲重锤可一举瓦解。',
  },
  {
    id: 'echo_moth',
    name: '回声荧光蛾',
    enName: 'ECHO MOTH',
    visualKind: 'crystal_bat',
    variantIndex: 2,
    shieldKind: 'shadow_shield',
    baseHp: 2,
    isRareEncounter: false,
    colorHex: 0x7ce6d4,
    clue: '3-2 起天穹波次 · 翼间携带回声荧光粉尘，吐出可弹反的慢速晶球',
    lore: '双翼轻拍时会洒下淡青音符尘埃，将它吐出的慢速晶球迎面甩锤弹回是极佳反制手段。',
  },
  {
    id: 'golden_treasure_bat',
    name: '黄金财宝蝠',
    enName: 'GOLDEN TREASURE BAT',
    visualKind: 'crystal_bat',
    variantIndex: 3,
    shieldKind: 'none',
    baseHp: 2,
    isRareEncounter: true,
    colorHex: 0xffd76a,
    clue: '★ 罕见奇遇 · 3-3 必现，其余高阶波次低概率突袭，停留短暂击落爆稀有矿与遗物！',
    lore: '通体鎏金、翼尖落满星芒的传说财宝蝠！停留时间极短，一旦击落便会洒满珍稀矿物与古代遗物。',
  },
  {
    id: 'ore_carrier_spider',
    name: '晶矿搬运蛛',
    enName: 'ORE CARRIER SPIDER',
    visualKind: 'crystal_spider',
    variantIndex: 3,
    shieldKind: 'none',
    baseHp: 3,
    isRareEncounter: true,
    colorHex: 0x7fe0a2,
    clue: '★ 罕见奇遇 · 深井 2-4 或天穹波次低概率登场，背负珍奇晶簇与古物！',
    lore: '勤劳的小家伙背着满满一簇珍奇矿石穿行于裂隙边缘，击散后惊喜掉率翻倍！',
  },
] as const

export const CRITTER_BY_ID: Readonly<Record<CritterSpeciesId, CritterSpeciesSpec>> = Object.fromEntries(
  CRITTER_CATALOG.map((c) => [c.id, c]),
) as Record<CritterSpeciesId, CritterSpeciesSpec>

// ============================================================================
// 4. 4 套里程碑收藏涂装
// ============================================================================

export const SKIN_CATALOG: readonly SkinSpec[] = [
  {
    id: 'timber_explorer',
    name: '原木探险',
    enName: 'TIMBER EXPLORER',
    shaderIndex: 0,
    swatchHex: 0xbe8250,
    accentHex: 0xf1c77a,
    requirementText: '初始默认解锁 · 温润橡木与哑光黄铜经典探险套装',
  },
  {
    id: 'gilded_starlight',
    name: '鎏金星轨',
    enName: 'GILDED STARLIGHT',
    shaderIndex: 1,
    swatchHex: 0xe6b95c,
    accentHex: 0x265963,
    requirementText: '解锁条件：发现 ≥ 8 种矿物，或收集 ≥ 2 件古代遗物',
  },
  {
    id: 'mithril_frost',
    name: '秘银霜月',
    enName: 'MITHRIL FROST',
    shaderIndex: 2,
    swatchHex: 0x9fc2d9,
    accentHex: 0xdff5ff,
    requirementText: '解锁条件：发现 ≥ 16 种矿物，或收集 ≥ 5 件遗物，或累计 ≥ 15 颗任务星',
  },
  {
    id: 'aurora_prism',
    name: '极光水晶',
    enName: 'AURORA PRISM',
    shaderIndex: 3,
    swatchHex: 0x5dd4ba,
    accentHex: 0xd2a8f5,
    requirementText: '解锁条件：发现 ≥ 24 种矿物，或收集 ≥ 9 件遗物，或通关全部 12 关任务',
  },
] as const

export const SKIN_BY_ID: Readonly<Record<SkinId, SkinSpec>> = Object.fromEntries(
  SKIN_CATALOG.map((s) => [s.id, s]),
) as Record<SkinId, SkinSpec>

// ============================================================================
// 5. 4 阶工坊与 3 项探险护符描述
// ============================================================================

export interface WorkshopTierCopy {
  readonly tier: WorkshopTier
  readonly name: string
  readonly desc: string
  readonly cost: number
}

export const HAMMER_WORKSHOP_TIERS: readonly WorkshopTierCopy[] = [
  { tier: 1, name: 'Ⅰ阶 · 轻甩回旋锤', desc: '全脱手弧线制导 + 0.40s 蓄力金光破甲', cost: 0 },
  { tier: 2, name: 'Ⅱ阶 · 二连弹跳锤', desc: '命中后自动弹跳击中第 2 簇矿脉，伤害提升', cost: V2_PHASE2_CONFIG.HAMMER_UPGRADE_COSTS[2] },
  { tier: 3, name: 'Ⅲ阶 · 破甲弹反重锤', desc: '蓄力缩短至 0.28s + 弹反晶球双倍爆宝', cost: V2_PHASE2_CONFIG.HAMMER_UPGRADE_COSTS[3] },
  { tier: 4, name: 'Ⅳ阶 · 星穹雷神三连锤', desc: '三连物理弹跳「一锤三连脆」+ 0.24s 极速破甲', cost: V2_PHASE2_CONFIG.HAMMER_UPGRADE_COSTS[4] },
] as const

export const GRAPPLE_WORKSHOP_TIERS: readonly WorkshopTierCopy[] = [
  { tier: 1, name: 'Ⅰ阶 · 4 颗快吸涡流', desc: '同步极速吸入 4 颗宝石（0.21s）', cost: 0 },
  { tier: 2, name: 'Ⅱ阶 · 6 颗加速涡流', desc: '同步极速吸入 6 颗宝石（0.19s）', cost: V2_PHASE2_CONFIG.GRAPPLE_UPGRADE_COSTS[2] },
  { tier: 3, name: 'Ⅲ阶 · 8 颗涡流漏斗', desc: '同步吸入 8 颗宝石（0.17s）+ 更宽磁吸角', cost: V2_PHASE2_CONFIG.GRAPPLE_UPGRADE_COSTS[3] },
  { tier: 4, name: 'Ⅳ阶 · 12 颗全屏清场', desc: '同步吸入 12 颗宝石（0.15s）超大星光涡流清场', cost: V2_PHASE2_CONFIG.GRAPPLE_UPGRADE_COSTS[4] },
] as const

export interface CharmSpec {
  readonly id: CharmId
  readonly name: string
  readonly maxLevel: 2
  readonly effectByLevel: readonly [string, string, string]
}

export const CHARM_SPECS: readonly CharmSpec[] = [
  {
    id: 'dodge_chrono',
    name: '流光闪避护符',
    maxLevel: 2,
    effectByLevel: ['闪避灵感充能 0.8s', '闪避灵感延长至 1.35s', '闪避灵感延长至 1.90s'],
  },
  {
    id: 'phase_radar',
    name: '双相秘矿雷达',
    maxLevel: 2,
    effectByLevel: ['基础探头与明暗矿提示', '更易察觉死角秘宝并强化矿脉共振光环', '全洞隐藏矿脉与音律序纹自动高光指引'],
  },
  {
    id: 'fortune_charm',
    name: '秘宝幸运护符',
    maxLevel: 2,
    effectByLevel: ['闪光 6% · 古物 14% · 财宝蝠 16%', '闪光 12% · 古物 22% · 财宝蝠 28%', '闪光 20% · 古物 32% · 财宝蝠 42%'],
  },
] as const

export interface DropContext {
  readonly baseGemId: GemId
  readonly surface: SurfaceKind
  readonly lightPhase: LightPhase
  readonly tideFlash: boolean
  readonly isPeekSecret: boolean
  readonly missionId: MissionId
  readonly guaranteeExactBaseGem?: boolean
}

export interface CollectionSummary {
  readonly mineralsDiscovered: number
  readonly mineralsTotal: number
  readonly crownCount: number
  readonly shinyCount: number
  readonly relicsDiscovered: number
  readonly relicsTotal: number
  readonly crittersDiscovered: number
  readonly crittersTotal: number
  readonly skinsUnlocked: number
  readonly skinsTotal: number
  readonly totalStars: number
  readonly maxStars: number
  readonly completedMissions: number
  readonly currencyOres: number
}

const RARITY_WEIGHT: Record<MineralRarity, number> = {
  common: 58,
  rare: 28,
  exotic: 11,
  legendary: 3,
}

function missionOrderIndex(id: MissionId): number {
  return MISSION_IDS.indexOf(id)
}

/**
 * 收集、随机掉落、4 阶工坊、涂装解锁与 3D 私人收藏室状态管理器。
 */
export class CollectionManager {
  private state: AdventureSaveV2
  private rng: () => number

  constructor(initial?: AdventureSaveV2, rng: () => number = Math.random) {
    this.state = initial ?? createInitialAdventureSaveV2()
    this.rng = rng
  }

  getState(): AdventureSaveV2 {
    return this.state
  }

  loadState(next: AdventureSaveV2) {
    this.state = next
    this.evaluateSkinUnlocks()
  }

  reset(v1: AdventureSaveV1) {
    this.state = createInitialAdventureSaveV2(v1)
  }

  setSeatedMode(seatedMode: boolean) {
    this.state = { ...this.state, seatedMode }
  }

  syncV1(v1: AdventureSaveV1) {
    // Keep workshop tier at least as high as V1 legacy tier (T2 auto-award in Act 2->3).
    const hammerWorkshopTier = Math.max(this.state.hammerWorkshopTier, v1.hammerTier) as WorkshopTier
    const grappleWorkshopTier = Math.max(this.state.grappleWorkshopTier, v1.grappleTier) as WorkshopTier
    this.state = { ...this.state, v1, hammerWorkshopTier, grappleWorkshopTier }
  }

  private highestUnlockedMissionIndex(): number {
    let best = missionOrderIndex(this.state.currentMissionId)
    for (let i = 0; i < MISSION_IDS.length; i++) {
      if (this.state.missions[MISSION_IDS[i]!]!.unlocked) best = Math.max(best, i)
    }
    return best
  }

  /**
   * 掉落鉴定：根据当前裂隙平面、明暗相态、潮汐窗口、死角秘宝与已解锁任务池，
   * 抽取 30 种矿物之一并随机滚出克拉数、👑 大小金冠与 ✦ 异色闪光。
   */
  rollMineralDrop(ctx: DropContext): MineralDropRoll {
    const unlockedIdx = Math.max(this.highestUnlockedMissionIndex(), missionOrderIndex(ctx.missionId))
    const fortune = this.state.charms.fortune_charm ?? 0
    let chosen: MineralSpec = MINERAL_BY_ID[ctx.baseGemId]

    if (!ctx.guaranteeExactBaseGem) {
      const candidates: MineralSpec[] = []
      const weights: number[] = []
      let totalWeight = 0

      for (let i = 0; i < MINERAL_CATALOG.length; i++) {
        const m = MINERAL_CATALOG[i]!
        if (missionOrderIndex(m.unlockMission) > unlockedIdx) continue
        if (!m.surfaces.includes(ctx.surface)) continue
        // Check drop condition gate
        if (m.condition === 'day' && ctx.lightPhase !== 'day') continue
        if (m.condition === 'night' && ctx.lightPhase !== 'night') continue
        if (m.condition === 'tide' && !ctx.tideFlash) continue
        if (m.condition === 'peek' && !ctx.isPeekSecret) continue
        if (m.condition === 'deep' && ctx.surface !== 'floor') continue
        // Heart Moonstone rarely resonates outside finale unless unlocked via 3-4 or minecartCompleted
        if (m.id === 'heart_moonstone' && !this.state.v1.minecartCompleted && unlockedIdx < 11) continue

        let w = RARITY_WEIGHT[m.rarity]
        // Favor matching baseGemId and special active conditions!
        if (m.baseGemId === ctx.baseGemId) w *= 2.4
        if (m.condition === 'tide' && ctx.tideFlash) w *= 4.2
        if (m.condition === 'peek' && ctx.isPeekSecret) w *= 4.5
        if (m.condition === 'night' && ctx.lightPhase === 'night') w *= 1.8
        if (m.condition === 'day' && ctx.lightPhase === 'day') w *= 1.5
        if (m.rarity === 'exotic' || m.rarity === 'legendary') {
          w *= 1 + fortune * 0.45 + (ctx.tideFlash ? 0.65 : 0) + (ctx.isPeekSecret ? 0.5 : 0)
        }
        candidates.push(m)
        weights.push(w)
        totalWeight += w
      }

      if (candidates.length > 0 && totalWeight > 0) {
        let pick = this.rng() * totalWeight
        for (let i = 0; i < candidates.length; i++) {
          pick -= weights[i]!
          if (pick <= 0) {
            chosen = candidates[i]!
            break
          }
        }
      }
    }

    // Roll carat weight with slight extreme-end spread boosted by Fortune Charm!
    const rawU = this.rng()
    const crownBoost = fortune * 0.045 + (ctx.tideFlash ? 0.04 : 0) + (ctx.isPeekSecret ? 0.03 : 0)
    let u = rawU
    if (rawU < 0.09 + crownBoost * 0.5) {
      u = this.rng() * 0.08 // Mini Gold Crown zone
    } else if (rawU > 0.91 - crownBoost * 0.5) {
      u = 0.92 + this.rng() * 0.08 // Giant Gold Crown zone
    }
    const carat = Math.round((chosen.minCarat + (chosen.maxCarat - chosen.minCarat) * u) * 100) / 100
    const isMiniCrown = carat <= chosen.miniCrownMax
    const isGiantCrown = carat >= chosen.giantCrownMin

    const shinyRate =
      V2_PHASE2_CONFIG.FORTUNE_SHINY_CHANCE[fortune]! +
      (ctx.tideFlash ? 0.05 : 0) +
      (ctx.isPeekSecret ? 0.04 : 0)
    const isShiny = this.rng() < shinyRate

    return this.recordMineral(chosen.id, carat, isMiniCrown, isGiantCrown, isShiny)
  }

  /** 直接记录指定矿物获得（供主线通关、保底与单测使用） */
  recordMineral(
    mineralId: MineralId,
    carat?: number,
    isMiniCrown = false,
    isGiantCrown = false,
    isShiny = false,
  ): MineralDropRoll {
    const spec = MINERAL_BY_ID[mineralId]
    const prev = this.state.minerals[mineralId]!
    const finalCarat =
      carat !== undefined
        ? carat
        : Math.round(((spec.minCarat + spec.maxCarat) * 0.5) * 100) / 100
    const mini = isMiniCrown || finalCarat <= spec.miniCrownMax
    const giant = isGiantCrown || finalCarat >= spec.giantCrownMin
    const isNewDiscovery = !prev.discovered
    const isNewCrown = (mini && !prev.hasMiniCrown) || (giant && !prev.hasGiantCrown)

    const nextRec: MineralCollectionRecord = {
      discovered: true,
      count: prev.count + 1,
      minCarat: prev.discovered ? Math.min(prev.minCarat, finalCarat) : finalCarat,
      maxCarat: prev.discovered ? Math.max(prev.maxCarat, finalCarat) : finalCarat,
      hasMiniCrown: prev.hasMiniCrown || mini,
      hasGiantCrown: prev.hasGiantCrown || giant,
      hasShiny: prev.hasShiny || isShiny,
      shinyCount: prev.shinyCount + (isShiny ? 1 : 0),
    }

    const oreCurrencyEarned =
      spec.valueOres + (isShiny ? 4 : 0) + (mini || giant ? 2 : 0) + (isNewDiscovery ? 3 : 0)

    const nextMinerals = { ...this.state.minerals, [mineralId]: nextRec }

    // Auto-populate empty Private Gallery mineral slots on first discoveries so the gallery feels alive immediately!
    const rack = [...this.state.galleryDisplay.mineralRack] as [
      MineralId | null,
      MineralId | null,
      MineralId | null,
      MineralId | null,
    ]
    let legend = this.state.galleryDisplay.legendPedestal
    if ((spec.rarity === 'legendary' || spec.rarity === 'exotic') && !legend) {
      legend = mineralId
    } else if (!rack.includes(mineralId)) {
      const emptySlot = rack.indexOf(null)
      if (emptySlot >= 0) rack[emptySlot] = mineralId
    }

    this.state = {
      ...this.state,
      currencyOres: Math.min(99999, this.state.currencyOres + oreCurrencyEarned),
      minerals: nextMinerals,
      galleryDisplay: {
        ...this.state.galleryDisplay,
        mineralRack: rack,
        legendPedestal: legend,
      },
    }
    this.evaluateSkinUnlocks()

    return {
      mineralId,
      baseGemId: spec.baseGemId,
      carat: finalCarat,
      isMiniCrown: mini,
      isGiantCrown: giant,
      isShiny,
      isNewDiscovery,
      isNewCrown,
      oreCurrencyEarned,
    }
  }

  /**
   * 古代遗物盲盒掉落：砸碎深层岩脉、死角秘宝、黄金财宝蝠/搬运蛛或三星宝箱时触发。
   */
  rollRelicDrop(chapter: 1 | 2 | 3, guaranteed = false): RelicDropRoll | null {
    const fortune = this.state.charms.fortune_charm ?? 0
    const chance = V2_PHASE2_CONFIG.FORTUNE_RELIC_CHANCE[fortune]!
    if (!guaranteed && this.rng() >= chance) return null

    // Prefer undiscovered relics from current or earlier chapters to maximize exciting discovery!
    const eligible = RELIC_CATALOG.filter((r) => r.chapter <= chapter)
    const undiscovered = eligible.filter((r) => !this.state.relics[r.id]!.discovered)
    const pool = undiscovered.length > 0 ? undiscovered : eligible
    const picked = pool[Math.floor(this.rng() * pool.length) % pool.length]!
    return this.grantRelic(picked.id)
  }

  grantRelic(relicId: RelicId): RelicDropRoll {
    const prev = this.state.relics[relicId]!
    const isNewDiscovery = !prev.discovered
    const nextRec: RelicCollectionRecord = {
      discovered: true,
      count: prev.count + 1,
    }
    const pedestals = [...this.state.galleryDisplay.relicPedestals] as [
      RelicId | null,
      RelicId | null,
      RelicId | null,
    ]
    if (!pedestals.includes(relicId)) {
      const empty = pedestals.indexOf(null)
      if (empty >= 0) pedestals[empty] = relicId
    }
    this.state = {
      ...this.state,
      relics: { ...this.state.relics, [relicId]: nextRec },
      galleryDisplay: { ...this.state.galleryDisplay, relicPedestals: pedestals },
    }
    this.evaluateSkinUnlocks()
    return { relicId, isNewDiscovery }
  }

  /** 记录晶怪遭遇与击败 */
  recordCritterEncounter(speciesId: CritterSpeciesId, defeated: boolean): boolean {
    const prev = this.state.critters[speciesId]!
    const firstSeen = !prev.discovered
    const nextRec: CritterCollectionRecord = {
      discovered: true,
      defeated: prev.defeated + (defeated ? 1 : 0),
    }
    this.state = {
      ...this.state,
      critters: { ...this.state.critters, [speciesId]: nextRec },
    }
    if (defeated) this.evaluateSkinUnlocks()
    return firstSeen
  }

  /** 增加工坊矿石奖励 */
  addCurrency(amount: number) {
    if (amount <= 0) return
    this.state = { ...this.state, currencyOres: Math.min(99999, this.state.currencyOres + Math.round(amount)) }
  }

  /** 更新任务进度与星级记录 */
  updateMissionProgress(
    missionId: MissionId,
    stars: 1 | 2 | 3,
    bonusCompleted: boolean,
    elapsedSec: number,
    nextMissionId: MissionId | null,
  ): readonly SkinId[] {
    const prev = this.state.missions[missionId]!
    const bestStars = Math.max(prev.stars, stars) as 0 | 1 | 2 | 3
    const bestTimeSec =
      prev.bestTimeSec > 0 ? Math.min(prev.bestTimeSec, elapsedSec) : Math.round(elapsedSec * 10) / 10
    const nextRecord: MissionProgressRecord = {
      unlocked: true,
      completed: true,
      stars: bestStars,
      bonusCompleted: prev.bonusCompleted || bonusCompleted,
      bestTimeSec,
    }
    const nextMissions = { ...this.state.missions, [missionId]: nextRecord }
    if (nextMissionId) {
      const nPrev = nextMissions[nextMissionId]!
      nextMissions[nextMissionId] = { ...nPrev, unlocked: true }
    }
    this.state = {
      ...this.state,
      missions: nextMissions,
    }
    return this.evaluateSkinUnlocks()
  }

  setCurrentMission(missionId: MissionId): boolean {
    if (!this.state.missions[missionId]?.unlocked) return false
    this.state = { ...this.state, currentMissionId: missionId }
    return true
  }

  unlockMission(missionId: MissionId) {
    const prev = this.state.missions[missionId]!
    if (prev.unlocked) return
    this.state = {
      ...this.state,
      missions: { ...this.state.missions, [missionId]: { ...prev, unlocked: true } },
    }
  }

  /** 4 阶飞锤升级 */
  upgradeHammer(): { ok: boolean; newTier: WorkshopTier; cost: number } {
    const curr = this.state.hammerWorkshopTier
    if (curr >= 4) return { ok: false, newTier: curr, cost: 0 }
    const next = (curr + 1) as WorkshopTier
    const cost = V2_PHASE2_CONFIG.HAMMER_UPGRADE_COSTS[next]
    if (this.state.currencyOres < cost) return { ok: false, newTier: curr, cost }
    this.state = {
      ...this.state,
      currencyOres: this.state.currencyOres - cost,
      hammerWorkshopTier: next,
    }
    return { ok: true, newTier: next, cost }
  }

  /** 4 阶磁吸升级 */
  upgradeGrapple(): { ok: boolean; newTier: WorkshopTier; cost: number } {
    const curr = this.state.grappleWorkshopTier
    if (curr >= 4) return { ok: false, newTier: curr, cost: 0 }
    const next = (curr + 1) as WorkshopTier
    const cost = V2_PHASE2_CONFIG.GRAPPLE_UPGRADE_COSTS[next]
    if (this.state.currencyOres < cost) return { ok: false, newTier: curr, cost }
    this.state = {
      ...this.state,
      currencyOres: this.state.currencyOres - cost,
      grappleWorkshopTier: next,
    }
    return { ok: true, newTier: next, cost }
  }

  /** 3 项探险护符升级（0 → 1 → 2） */
  upgradeCharm(id: CharmId): { ok: boolean; newLevel: number; cost: number } {
    const curr = this.state.charms[id] ?? 0
    if (curr >= 2) return { ok: false, newLevel: curr, cost: 0 }
    const next = curr + 1
    const cost = V2_PHASE2_CONFIG.CHARM_UPGRADE_COSTS[next as 1 | 2]
    if (this.state.currencyOres < cost) return { ok: false, newLevel: curr, cost }
    this.state = {
      ...this.state,
      currencyOres: this.state.currencyOres - cost,
      charms: { ...this.state.charms, [id]: next },
    }
    return { ok: true, newLevel: next, cost }
  }

  /** 装备已解锁的收藏涂装 */
  equipSkin(skinId: SkinId): boolean {
    if (!this.state.unlockedSkins.includes(skinId)) return false
    this.state = { ...this.state, activeSkin: skinId }
    return true
  }

  /** 检查图鉴与任务里程碑，自动解锁收藏涂装 */
  evaluateSkinUnlocks(): readonly SkinId[] {
    const summary = this.getSummary()
    const current = new Set<SkinId>(this.state.unlockedSkins)
    const newly: SkinId[] = []
    const unlock = (id: SkinId) => {
      if (!current.has(id)) {
        current.add(id)
        newly.push(id)
      }
    }
    if (summary.mineralsDiscovered >= 8 || summary.relicsDiscovered >= 2) {
      unlock('gilded_starlight')
    }
    if (summary.mineralsDiscovered >= 16 || summary.relicsDiscovered >= 5 || summary.totalStars >= 15) {
      unlock('mithril_frost')
    }
    if (summary.mineralsDiscovered >= 24 || summary.relicsDiscovered >= 9 || summary.completedMissions >= 12) {
      unlock('aurora_prism')
    }
    if (newly.length > 0) {
      this.state = { ...this.state, unlockedSkins: Array.from(current) }
    }
    return newly
  }

  /** 自定义 3D 私人收藏室的矿物架 / 古代遗物台 / 传说主座展位 */
  setGalleryMineralSlot(slotIndex: 0 | 1 | 2 | 3, mineralId: MineralId | null): boolean {
    if (mineralId !== null && !this.state.minerals[mineralId]?.discovered) return false
    const rack = [...this.state.galleryDisplay.mineralRack] as [
      MineralId | null,
      MineralId | null,
      MineralId | null,
      MineralId | null,
    ]
    rack[slotIndex] = mineralId
    this.state = {
      ...this.state,
      galleryDisplay: { ...this.state.galleryDisplay, mineralRack: rack },
    }
    return true
  }

  setGalleryRelicSlot(slotIndex: 0 | 1 | 2, relicId: RelicId | null): boolean {
    if (relicId !== null && !this.state.relics[relicId]?.discovered) return false
    const pedestals = [...this.state.galleryDisplay.relicPedestals] as [
      RelicId | null,
      RelicId | null,
      RelicId | null,
    ]
    pedestals[slotIndex] = relicId
    this.state = {
      ...this.state,
      galleryDisplay: { ...this.state.galleryDisplay, relicPedestals: pedestals },
    }
    return true
  }

  setGalleryLegendSlot(mineralId: MineralId | null): boolean {
    if (mineralId !== null && !this.state.minerals[mineralId]?.discovered) return false
    this.state = {
      ...this.state,
      galleryDisplay: { ...this.state.galleryDisplay, legendPedestal: mineralId },
    }
    return true
  }

  setDeskViewMode(mode: DeskViewMode) {
    this.state = { ...this.state, deskViewMode: mode }
  }

  toggleDeskViewMode(): DeskViewMode {
    const next: DeskViewMode = this.state.deskViewMode === 'command' ? 'gallery' : 'command'
    this.setDeskViewMode(next)
    return next
  }

  getGalleryDisplay(): GalleryDisplayConfig {
    return this.state.galleryDisplay
  }

  getSummary(): CollectionSummary {
    let mineralsDiscovered = 0
    let crownCount = 0
    let shinyCount = 0
    for (const id of MINERAL_IDS) {
      const r = this.state.minerals[id]!
      if (r.discovered) mineralsDiscovered++
      if (r.hasMiniCrown) crownCount++
      if (r.hasGiantCrown) crownCount++
      if (r.hasShiny) shinyCount++
    }
    let relicsDiscovered = 0
    for (const id of RELIC_IDS) {
      if (this.state.relics[id]!.discovered) relicsDiscovered++
    }
    let crittersDiscovered = 0
    for (const id of CRITTER_SPECIES_IDS) {
      if (this.state.critters[id]!.discovered) crittersDiscovered++
    }
    let totalStars = 0
    let completedMissions = 0
    for (const id of MISSION_IDS) {
      const m = this.state.missions[id]!
      totalStars += m.stars
      if (m.completed) completedMissions++
    }
    return {
      mineralsDiscovered,
      mineralsTotal: MINERAL_IDS.length,
      crownCount,
      shinyCount,
      relicsDiscovered,
      relicsTotal: RELIC_IDS.length,
      crittersDiscovered,
      crittersTotal: CRITTER_SPECIES_IDS.length,
      skinsUnlocked: this.state.unlockedSkins.length,
      skinsTotal: SKIN_IDS.length,
      totalStars,
      maxStars: MISSION_IDS.length * 3,
      completedMissions,
      currencyOres: this.state.currencyOres,
    }
  }
}

export { CHARM_IDS }
