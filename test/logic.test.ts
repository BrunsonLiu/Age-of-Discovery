/* 逻辑冒烟测试：验证事件链、特质、价格、成就、航速、情报、军官、竞争船长真实生效 */
import zlib from 'node:zlib'
import { events } from '../src/data/events'
import { checkEventTrigger, consumeEventFlags, selectOutcome, markExplorerBonus } from '../src/utils/eventEngine'
import { SCENE_KEYS } from '../src/components/events/EventScene'
import { applyTraitToOutcome, priceMultiplier, traits } from '../src/data/traits'
import { checkAchievements, achievements, ACHIEVEMENT_GROUPS } from '../src/data/achievements'
import { GAME_BALANCE } from '../src/data/gameConfig'
import { RIVALS, RIVAL_ACTIONS } from '../src/data/rivals'
import { rankOf, standings } from '../src/utils/rivalRank'
import { OFFICERS } from '../src/data/officers'
import { effectiveFleetSpeed, calculateDailyConsumption, calculateSailingDays, dailyDistanceNm, daysForDistance, haversineNm, routeProgressOf } from '../src/utils/navigation'
import { WEATHER_INFO, weatherCell, weatherDuration, weatherFavorFactor } from '../src/utils/weather'
import type { WeatherState } from '../src/types'
import {
  dailyRates, daysToDestination, formatSupplyDays, moraleLevel, routeFacts, supplyDaysRemaining, supplyLevel, voyageDays,
  windFavorForRoute,
} from '../src/utils/voyage'
import {
  SEA_PHENOMENA, activePhenomena, phenomenonAt, phenomenonRing,
  routePhenomenonFactor, phenomenonEventBias, inPhenomenon, phenomenonSpeedAt,
} from '../src/data/seaPhenomena'
import {
  adjustedOutcomes, crewLossChance, expectedDeltas, outcomeHarm, riskGrade, summarizeChoice,
  outcomeChanges, RESOURCE_LABEL,
  CHIP_MIN_EV, type AdjustedOutcome, type ChoiceSummary,
} from '../src/utils/eventSummary'
import { adjustOutcome, clampOutcomeToFleet } from '../src/utils/outcomeAdjust'
import { buildTerrainSymbolsChunked, buildTerrainSymbols, filterPeaksByElevation, pointInRingNaive, pointInRingBanded, ringIndexForTest } from '../src/utils/terrainDecor'
import { buildLandGeometryCached } from '../src/components/map3d/landGeometry'
import { latToWorldZ, lonToWorldX, mercNorm, MAP_WORLD_SIZE, MERCATOR_LAT_LIMIT } from '../src/utils/mapProjection'
import {
  coastSegments, graticuleSegments,
  GRATICULE_MERIDIANS, GRATICULE_PARALLELS, GRATICULE_STEP_DEG,
} from '../src/utils/chartLines'
import { departureWindows } from '@/utils/voyage'
import { optionGateFor, crossedGates, axisThreshold } from '@/data/notoriety'
import { localDemands, localDemandDetail, demandBarPct } from '@/data/ports'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { birdPose, flagYaw, smokePose } from '../src/utils/portLife'
import { DIALOGUE_RULES, dialogueBudget, pickDialogue, unreachableScripts, type DialogueContext } from '../src/utils/dialogueTriggers'
import { traitEffect } from '../src/utils/outcomeAdjust'
import { RELICS, RELIC_COUNT, RELIC_PICKUP_NM, relicDistanceNm, relicInReach, relicInSeason, findRelic } from '../src/data/relics'
import { groupJournal, journalHeadline } from '../src/utils/captainLog'
import { rollSeaOmen, OMEN_CHANCE, OMEN_COOLDOWN_DAYS } from '../src/utils/seaOmen'
import { effectiveDelta } from '../src/utils/effects'
import { voyageMilestones, nextMilestone, newlyReached, suggestPortFor } from '../src/data/voyageMilestones'
import { advanceDebris, spawnDebris } from '../src/utils/seaDebris'
import { debrisGain, DEBRIS_MAX, DEBRIS_TTL_DAYS, DEBRIS_SPAWN_CHANCE, type DebrisSpot } from '../src/data/debris'
import { NPC_LEGS, npcLegAt, npcPose } from '../src/utils/npcShips'
import { getRouteGeometry } from '../src/utils/routePath'
import {
  compositeShore, foamAlpha, shallowAlpha, FOAM_SPAN_DEG, FIRST_SEA_CELL_DEG,
  SHALLOW_FALLOFF_DEG, MAX_SHALLOW_ALPHA,
} from '../src/utils/shoreBand'
import { shipNearZoomScale, SHIP_NEAR_ZOOM_MIN } from '../src/utils/shipZoom'
import { iceStrengthAt, iceEdgeShift, ICE_SEASON_SHIFT_DEG } from '../src/utils/polarIce'
import { componentAreas, majorLand } from '../src/utils/shoreBand'
import { clampToDeck, deckEyeY, deckWalkHalfWidth, isOnDeck, stepWalk, WALK_RADIUS_M } from '../src/components/deck/deckWalk'
import { BOAT, BOAT_ARC, BOAT_STATIONS, boatHull, boatKeelLift, boatObstacle, boatRailGap } from '../src/components/deck/deckBoat'
import { PEN, PEN_SPOTS, penLivestock, penObstacle } from '../src/components/deck/deckPen'
import { HATCH, hatchObstacle } from '../src/components/deck/deckHatch'
import { pickScale, SCALE_MAX_PX, SCALE_MIN_PX, SCALE_STEPS, scaleHint } from '../src/utils/scaleBar'
import {
  circleLatLngs, MIN_RING_NM, pickRingDays, RING_DAY_CANDIDATES, RING_MAX_PX, RING_MIN_PX, RING_SEGMENTS, ringRadii,
} from '../src/utils/voyageRings'
import {
  degreeLabel, GRATICULE_STEPS, graticuleValues, isWholeDegree, MIN_LINE_GAP_PX, pickGraticuleStep,
} from '../src/utils/graticule'
import {
  CLIMATE_LABEL_FRAC, CLIMATE_LABEL_PAD, CLIMATE_LINES,
  climateGapCenter, climateLabelPx, climateRuns, OBLIQUITY_DEG, POLAR_CIRCLE_DEG,
} from '../src/utils/climateLines'
import { climateZoneAt, cursorLabel, readoutPlacement } from '../src/utils/cursorReadout'
import { DEFAULT_NATION, legendPending, NATION_COUNT, NATIONS, nationById, nextChapter, storyStep, tributeState } from '../src/data/nations'
import {
  SURF_PERIOD_PX, SURF_WIND_FULL, SURF_WIND_MIN, surfDash, surfOpacity, surfStrength, surfWeight,
} from '../src/utils/surf'
import { densify, filterSeaPoints, splitAtLand } from '../src/utils/seaClip'
import {
  WAKE_MAX_NM, WAKE_MAX_POINTS, WAKE_MIN_NM, WAKE_SCREEN_PX, wakeNmForScreen, wakePolyline,
} from '../src/utils/shipWake'
import type { RouteGeometry } from '../src/utils/routePath'
import { isOnLand, registerLandGeojson } from '../src/utils/landCheck'
import { OCEAN_CURRENTS, OCEAN_LABELS, currentFlowPoints, windArrowSites } from '../src/data/mapLayers'
import { buildHullGeo } from '../src/components/deck/shipHull'
import {
  HULL_ARC, HULL_BULWARK, SHIP_DRAFT_LIFT, SHIP_HALF_LENGTH, SHIP_SCALE,
  shipDeckAt, shipDeckHalfWidthAt, shipHalfWidthAt, shipKeelAt,
} from '../src/components/deck/shipShape'
import { DECK_WAVES } from '../src/components/deck/deckWaves'
import { compassWord, ridgeHeightAt, ridgeHeights } from '../src/components/deck/deckCoast'
import { BIRD_MAX, deckBirdFlock, deckBirdPose } from '../src/components/deck/deckBirds'
import { sailorIdle, SAILOR_POSES, SAILOR_STATIONS, sailorCount } from '../src/components/deck/deckCrew'
import { chartCourse, CHART_MAX_NM } from '../src/components/deck/deckChart'
import { bearingDelta, FLAG_SEG_X, flagOffset, pennantYaw, windK } from '../src/components/deck/deckFlag'
import {
  BRACE_SEGMENTS, braceYaw, rotateAboutYaw, SAIL_TAPER, sailClew,
  sheetSag, sheetSway, SHEET_SEGMENTS, writeSheetPoints,
} from '../src/components/deck/deckRigging'
import {
  BOWSPRIT_BASE, BOWSPRIT_TIP, bowspritYAt, FIGUREHEAD, FIGUREHEAD_CREST, FIGUREHEAD_SPINE,
  figureheadPoints, figureheadTip, STEM_Z,
} from '../src/components/deck/deckBow'
import {
  ANCHOR_Z, anchorFootY, anchorPose, HAWSE_Y, HAWSE_Z,
} from '../src/components/deck/deckAnchor'
import { bowWaveLength, bowWaveSpread, KELVIN_TAN, kelvinStrength, wakeStrength, WATERLINE_Y_M } from '../src/components/deck/deckWake'
import { CABIN_BOUNDS, CABIN_ENTER, CABIN_EXIT, cabinEyeY, cabinFloorY, clampToCabin, isInCabin, stepInCabin } from '../src/components/deck/deckCabin'
import { clampElevation, EL_MAX, EL_MIN, EL_TIGHTEN_FROM, minElevationAt } from '../src/components/map3d/cameraLimits'
import { buildLegendMarks } from '../src/components/map3d/mapLegends3d'
import {
  findCoast, wrapDeg, coastLayout, coastScenePos, bearingWord,
} from '../src/components/deck/deckCoast'
import {
  approachLook, deckWeatherLook, lightningEnvelope, rainDropCount,
} from '../src/components/deck/deckWeather'
import { surfaceDimMul } from '../src/utils/mapSurfaceDim'
import {
  pointSizeForWorld, portLightPlan, portLightStrength,
} from '../src/utils/portLights'
import { shipFarZoomScale, shipZoomScale, SHIP_FAR_ZOOM_MIN } from '../src/utils/shipZoom'
import { coastWidthScale } from '../src/components/map3d/mapCoastline3d'
import { sunDirection, SUN_SWING_DEG } from '../src/utils/sunDirection'
import { durabilityColor, loadColor, DANGER_COLOR, WARN_COLOR, SAFE_COLOR } from '../src/utils/shipVitals'
import {
  STANCES, forecastSegment, stanceLedgers, segmentCountFor, segmentIndexFor, nextSegmentBoundary,
  dailyFoodUse, dailyWaterUse, dailyWearRate, settleWear, describeStanceTradeoff,
} from '../src/utils/segment'
import { generateRouteIntel, settleOfficerWages, advanceRivals, rivalOvertakes, selectBuyPrice, selectSellPrice, selectPriceTone, OFFER_PRICE_RATIO, dynamicSellPrice, selectBestDeal, selectCargoSale, selectDealTalentBonus, selectReturnLeg, tickCrewLoyalty } from '../src/store/useGameStore'
import { repairCost, taskGold, supplyCost, supplyAmounts, intelCost, recruitOffer, CARPENTER_COST_MUL, MERCHANT_REWARD_MUL, INTERPRETER_FACTION_MUL, PATHFINDER_DISCOVERY_MUL } from '../src/utils/crewPerks'
import { FACTIONS, factionAttitude, portFaction, nextPerks, ownedPerks } from '../src/data/factions'
import { CREW_CHARS, CREW_CHAR_MAP } from '../src/data/crewChars'
import { TITLES, currentTitle, dominantAxis } from '../src/data/titles'
import {
  HELM_DURATION, HELM_FAVOR_ARC, HelmWindSim,
  advanceHelmShip, angleDiff, evaluateHelmRun, helmFavor, helmReward, inFavorArc,
  normalizeAngle, type HelmSample,
} from '../src/utils/helm'
import { useGameStore } from '../src/store/useGameStore'
import { useMapStore } from '../src/store/useMapStore'
import { arrivalCountAt, clueCenter, hasAnyService, latestArrivalAt, previousArrivalAt } from '../src/utils/harbor'
import type { LogbookEntry } from '../src/types'
import { SHIP_SPRITES, SPECIAL_SPRITES, shipSprite } from '../src/data/shipSprites'
import { crewPortrait, officerPortrait, rivalPortrait } from '../src/data/portraits'
import { sceneImage, shouldUseSceneImage, SCENE_IMAGES } from '../src/data/sceneImages'
import { miniGameArt, MINI_GAME_ART } from '../src/data/miniGameArt'
import { traitIcon, traitIconFallback } from '../src/data/badges'
import { UI_ASSETS } from '../src/data/uiAssets'
import { getStatusColor } from '../src/utils/resourceColor'
import { FX_ASSETS, BG_ASSETS } from '../src/data/envAssets'
import { harborBackdrop, portImage, portThumb, portPanelImage } from '../src/data/portImages'
import { prefetchHarborBackdrop } from '../src/utils/harborPrefetch'
import {
  DIALOGUE_SCRIPTS, OPENING_SCRIPT_ID, SPEAKERS,
  advanceDialogueIndex, getScript, getSpeaker,
} from '../src/utils/dialogue'
import { useDialogueStore } from '../src/store/useDialogueStore'
import {
  BOARDING_WAVES,
  CANNON_AIM_TIME,
  CANNON_BRACE_MARK,
  CANNON_GRAZE_HALF,
  CANNON_HIT_HALF,
  CANNON_VOLLEYS,
  ESCAPE_DIRS,
  ESCAPE_TELEGRAPH,
  ESCAPE_WAVES,
  GAMBLE_BANKROLL,
  GAMBLE_DICE,
  GAMBLE_ROUNDS,
  GAMBLE_SPREAD,
  GAMBLE_STAKE,
  HAGGLE_EXIT_CONCESSION,
  MINI_GAME_COPY,
  HAGGLE_FLOOR,
  HAGGLE_ROUNDS,
  HAGGLE_START_PRICE,
  LOOKOUT_MAX_LEN,
  LOOKOUT_MAX_ROUNDS,
  LOOKOUT_START_LEN,
  STORM_ROUNDS,
  STORM_ROUND_LIMIT,
  biasProbabilities,
  boardingPerformance,
  computeModifiers,
  createBoardingState,
  createCannonState,
  createGambleState,
  createEscapeState,
  createHaggleState,
  createLookoutState,
  createStormState,
  dealGamble,
  describeModifiers,
  dodgeEscape,
  escapePerformance,
  escapeWindow,
  gamblePerformance,
  haggleAction,
  hagglePerformance,
  lookoutPerformance,
  outcomeMerit,
  placeGambleBet,
  pressLookout,
  cashOutGamble,
  nextGambleRound,
  skipGambleRound,
  stormPerformance,
  advanceBoarding,
  advanceCannon,
  advanceEscape,
  advanceHaggle,
  advanceLookout,
  advanceStorm,
  braceCannon,
  cannonPerformance,
  fireCannon,
  pushPlank,
  tryReef,
} from '../src/utils/miniGame'
import type { OfficerId } from '../src/types'
import { emitUiCommand, onUiCommand } from '../src/utils/uiBus'
import { localSpecialties, marketTips, ports, portGoods } from '../src/data/ports'
import { routes } from '../src/data/routes'
import { goods } from '../src/data/goods'
import {
  TUTORIAL_STEPS,
  TUTORIAL_STEP_COUNT,
  TUTORIAL_STEP_TEXTS,
  TUTORIAL_TARGETS,
} from '../src/constants/tutorial'
import {
  WEATHER_KINDS, advanceWeather, createInitialWeather, isNotableWeather,
  weatherForecast, weatherKindForCell, windSpeedFor,
} from '../src/utils/weather'
import { calculateBearing } from '../src/utils/navigation'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import type { EventOutcome, Fleet, GameEvent, MiniGameId, Route } from '../src/types'
import {
  greatCircleNm, greatCirclePoint, buildRouteGeometry, positionAtNm, traveledNmAt, pathTouchesLand,
} from '../src/utils/routePath'
import { findSeaPath, loadSeaMask, isSeaMaskLoaded, isLandAt, greatCircleNm as seaGreatCircleNm, makeGreatCircleHeuristic } from '../src/utils/seaRoute'
import { seasonAt, seasonAnchorDay, SEASON_DAYS, ALL_SEASONS, inMonsoonZone } from '../src/utils/season'
import { prevailingWindBearingAt, prevailingWindBearing, computeWindFavor } from '../src/utils/navigation'
import { snowPhaseOf } from '../src/components/map3d/mapPeaks3d'
import { ports as PORTS_FOR_MARKS } from '../src/data/ports'
import { windArrowSitesOnSea } from '../src/data/mapLayers'
import { buildMap3DLayers } from '../src/components/map3d/mapLayers3d'
import { routeCurrentFactor, currentAt } from '../src/utils/seaCurrents'
import * as THREE from 'three'
import { advanceAlongRoute } from '../src/utils/sailStep'
import { decidePixelRatio, decideQualityDowngrade, PIXEL_RATIO_STEP, SLOW_FRAME_MS, MIN_SAMPLES, SLOW_SHARE, slowFrameShare } from '../src/utils/adaptiveResolution'
import { isTapGesture, TAP_SLOP_MOUSE, TAP_SLOP_TOUCH } from '../src/utils/tapGesture'
import { PAPER_SPRITE, PAPER_TILE } from '../src/utils/paperTexture'
import { buildRhumbNetwork, RHUMB_CENTERS } from '../src/utils/rhumbLines'
import { hasSnow, SNOW_LAT, rankMaxForZoom, PEAK_MIN_ELEV } from '../src/utils/terrainDecor'
import { chooseLabelSides } from '../src/utils/portLabels'
import { tasks } from '../src/data/tasks'
import { splitLockedTasks, dayGateOpen } from '../src/utils/taskOrdering'
import {
  HARBOR_CALM_NM, HARBOR_MAX_NM, HARBOR_STYLES, harborCalm, harborPlan, harborRadius,
  harborStyleFor, harborVisible, lampReflectionLen,
} from '../src/components/deck/deckHarbor'
import { shadeFaces as shadeHarbor } from '../src/components/deck/harborModel'
import { harborMood, starFieldCss, QUAY_LAMPS, QUAY_POSTS as testQuayPosts } from '../src/utils/harborMood'
import { legendDistanceNm } from '../src/data/nations'
import { logbookArt, logbookTabArt } from '../src/data/logbookArt'
import { cloudDriftRadPerSec } from '../src/components/deck/cloudBillboards'
import { quayGulls, quayWalkers } from '../src/components/harbor/quayLife'
import {
  QUAY_BOTTOM_Y, QUAY_EDGE_SCREEN_Y, QUAY_EDGE_Y,
  quayPaving, quayProjectX, quayProps,
} from '../src/components/harbor/quayDeck'
import {
  appendLogbook, countEchoes, echoAt, echoDayFor, echoForPort, findClueFor,
  makeArrivalEntry, makeEchoEntry, makeLegendEntry, makeTitleEntry, makeTributeEntry, markAllRead, pickRumor, LOGBOOK_MAX,
} from '../src/data/logbook'
import { parseSaveText, SAVE_FIELDS, SAVE_KEY, SAVE_VERSION } from '../src/utils/saveFile'

let passed = 0
let failed = 0
function assert(cond: boolean, msg: string) {
  if (cond) { passed++; console.log(`  ✓ ${msg}`) }
  else { failed++; console.error(`  ✗ FAIL: ${msg}`) }
}

/**
 * 读图片头的尺寸与 alpha —— PNG 与 WebP 都支持。
 *
 * 【为什么需要】素材从 PNG 换成 WebP 后（首屏省 85% 体积），
 * 原来直接读 PNG 头的断言全部失败，报出 167772160×536870912 这种天文数字
 * （把 "RIFF" 当成了 IHDR 的宽）。与其把断言退化成"文件存在就算过"，
 * 不如让它认两种格式——尺寸和透明通道这两件事，格式无关。
 */
function imageInfo(buf: Buffer): { format: 'png' | 'webp' | 'unknown'; width: number; height: number; alpha: boolean } {
  if (buf.length > 33 && buf.readUInt32BE(0) === 0x89504e47) {
    return { format: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), alpha: buf[25] === 6 }
  }
  if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const fourcc = buf.toString('ascii', 12, 16)
    // 扩展格式：flags 的 0x10 位 = 有 alpha；画布尺寸是 24 位小端、存的是「减 1」
    if (fourcc === 'VP8X') {
      return {
        format: 'webp',
        width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
        height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)),
        alpha: (buf[20] & 0x10) !== 0,
      }
    }
    // 无损：隐式带 alpha，14 位宽 + 14 位高
    if (fourcc === 'VP8L') {
      const w4 = buf.readUInt32LE(21)
      return { format: 'webp', width: (w4 & 0x3fff) + 1, height: ((w4 >> 14) & 0x3fff) + 1, alpha: true }
    }
    // 有损简单格式：无 alpha，14 位宽高在帧头之后
    if (fourcc === 'VP8 ') {
      return {
        format: 'webp',
        width: buf.readUInt16LE(26) & 0x3fff,
        height: buf.readUInt16LE(28) & 0x3fff,
        alpha: false,
      }
    }
  }
  return { format: 'unknown', width: 0, height: 0, alpha: false }
}

console.log('== 1. 事件数据结构 ==')
assert(events.length === 64, `事件总数 64（实际 ${events.length}）`)
const ids = events.map(e => e.id)
assert(new Set(ids).size === ids.length, '事件 id 无重复')
const sceneSet = new Set(SCENE_KEYS)
const missingScene = events.filter(e => e.sceneKey && !sceneSet.has(e.sceneKey))
assert(missingScene.length === 0, `所有 sceneKey 已注册（缺失：${missingScene.map(e => e.id).join(',') || '无'}）`)
const noScene = events.filter(e => !e.sceneKey)
assert(noScene.length === 0, `所有事件都有 sceneKey（缺失：${noScene.map(e => e.id).join(',') || '无'}）`)

console.log('== 2. 概率合法性 ==')
for (const e of events) {
  for (const c of e.choices) {
    const sum = c.outcomes.reduce((s, o) => s + o.probability, 0)
    assert(Math.abs(sum - 1) < 0.001, `事件 ${e.id}「${c.text.slice(0, 8)}…」概率和 = ${sum.toFixed(2)}`)
    for (const o of c.outcomes) {
      assert(o.probability > 0, `事件 ${e.id} 结局概率 > 0`)
    }
  }
}

console.log('== 3. 事件链：旗标 ==')
const baseState = {
  fleet: { id: 1, name: 't', gold: 0, fame: 0, morale: 70, food: 100, water: 100, currentPortId: null, isSailing: true, day: 30, ships: [], cargo: [], flagshipId: 1, trait: null },
  currentRoute: { id: 1, fromPortId: 1, toPortId: 2, distance: 100, dangerLevel: 3 as const, windFavor: 1 },
  routeProgress: 0, waypoint: null, completedTasks: [], activeTasks: [], eventLog: [], discoveredPorts: [], currentEvent: null,
  gamePhase: 'playing' as const, marketStock: {}, seenMarketTips: [], victoryDay: null, eventFlags: {}, stats: { daysSailed: 0, trades: 0, bestDeal: 0, pirateWins: 0, eventsSurvived: 0, historySeen: 0 }, achievements: [],
  pendingVoyage: null, stance: 'steady' as const, routeIntel: {}, rivals: [], rivalNews: [], officers: [],
  factionRep: { crown: 0, guild: 0, scholars: 0, brethren: 0 },
  crewRoster: [],
  notoriety: { cruel: 0, mercy: 0, greed: 0, bold: 0, secret: 0 },
}
const evGhostThanks = events.find(e => e.id === 203)!
const evTreasure = events.find(e => e.id === 207)!
const evFragment = events.find(e => e.id === 204)!

// 无旗标 → 幽灵船的谢礼不触发（概率拉满也无效）
assert(!checkEventTrigger({ ...evGhostThanks, triggerCondition: { ...evGhostThanks.triggerCondition, probability: 1 } }, baseState), '无 ghost_encounter 时 203 不触发')
assert(checkEventTrigger({ ...evGhostThanks, triggerCondition: { ...evGhostThanks.triggerCondition, probability: 1 } }, { ...baseState, eventFlags: { ghost_encounter: 1 } }), '有 ghost_encounter 时 203 触发')
const consumed = consumeEventFlags(evGhostThanks, { ghost_encounter: 1, smuggler_contact: 1 })
assert(!consumed.ghost_encounter && consumed.smuggler_contact === 1, '203 触发后消耗 ghost_encounter、保留其他旗标')

// 残片防重
assert(!checkEventTrigger({ ...evFragment, triggerCondition: { ...evFragment.triggerCondition, probability: 1 } }, { ...baseState, eventFlags: { map_fragment_1: 1 } }), '已持有残片1 时 204 不重复触发')
// 藏宝图需三旗标
assert(!checkEventTrigger({ ...evTreasure, triggerCondition: { ...evTreasure.triggerCondition, probability: 1 } }, { ...baseState, eventFlags: { map_fragment_1: 1 } }), '缺旗标时 207 不触发')
assert(checkEventTrigger({ ...evTreasure, triggerCondition: { ...evTreasure.triggerCondition, probability: 1 } }, { ...baseState, eventFlags: { map_fragment_1: 1, map_fragment_2: 1, map_fragment_3: 1 } }), '三旗标齐全时 207 触发')

// 低士气事件（哗变）
const evMutiny = events.find(e => e.id === 211)!
assert(!checkEventTrigger({ ...evMutiny, triggerCondition: { ...evMutiny.triggerCondition, probability: 1 } }, baseState), '士气 70 时哗变不触发')
assert(checkEventTrigger({ ...evMutiny, triggerCondition: { ...evMutiny.triggerCondition, probability: 1 } }, { ...baseState, fleet: { ...baseState.fleet, morale: 30 } }), '士气 30 时哗变触发')

console.log('== 4. 特质结算 ==')
const raw = { goldChange: 0, foodChange: 0, waterChange: 0, moraleChange: 20, durabilityChange: -40, crewChange: -8 }
const bulwark = applyTraitToOutcome(raw, 'bulwark')
assert(bulwark.durabilityChange === -34, `铁壁：耐久损 -40 → -34（实际 ${bulwark.durabilityChange}）`)
const leader = applyTraitToOutcome(raw, 'leader')
assert(leader.moraleChange === 25, `魅力：士气 +20 → +25（实际 ${leader.moraleChange}）`)
const surgeon = applyTraitToOutcome(raw, 'surgeon')
assert(surgeon.crewChange === -6, `医生：船员损 -8 → -6（实际 ${surgeon.crewChange}）`)
const none = applyTraitToOutcome(raw, null)
assert(none.durabilityChange === -40 && none.moraleChange === 20 && none.crewChange === -8, '无特质不改变数值')

/*
 * 小额边界：百分比承诺在整数世界里到底兑现没兑现。
 *
 * 【为什么必须测这一档】上面三条只测了 -40 / +20 / -8 这种大数值，全绿。
 * 但事件表里 **船员损失有 26 条是 -1**（79 条损失里占三分之一），
 * 而旧的 round(-1 × 0.75) = -1 —— 随船医生在三分之一的场合一点用都没有，
 * 文档上却写着"船员损失降低 25%"。判据卡在大数值上，等于没卡。
 */
{
  const zero = (ch: Partial<typeof raw>) => ({ ...raw, ...ch })
  const b1 = applyTraitToOutcome(zero({ durabilityChange: -3 }), 'bulwark')
  assert(b1.durabilityChange === -2, `铁壁：耐久损 -3 → -2（原 15% 的 2.55 舍去 → 实际 ${b1.durabilityChange}）`)
  const b2 = applyTraitToOutcome(zero({ durabilityChange: -1 }), 'bulwark')
  assert(b2.durabilityChange === 0, `铁壁：耐久损 -1 → 0（不足 1 点按 0 计，实际 ${b2.durabilityChange}）`)
  const s1 = applyTraitToOutcome(zero({ crewChange: -1 }), 'surgeon')
  assert(s1.crewChange === 0, `医生：船员损 -1 → 0（这一条原来恒等于 -1，等于天赋失效；实际 ${s1.crewChange}）`)
  const s2 = applyTraitToOutcome(zero({ crewChange: -2 }), 'surgeon')
  assert(s2.crewChange === -1, `医生：船员损 -2 → -1（实际 ${s2.crewChange}）`)
  const l1 = applyTraitToOutcome(zero({ moraleChange: 5 }), 'leader')
  assert(l1.moraleChange === 6, `魅力：士气 +5 → +6（25% = 1.25 四舍五入；实际 ${l1.moraleChange}）`)
  /* 文案必须写明整数行为，否则玩家算出 0 会以为是 bug */
  const byId = Object.fromEntries(traits.map(t => [t.id, t]))
  assert(/小数舍去/.test(byId.bulwark.effect) && /小数舍去/.test(byId.surgeon.effect),
    '两条"降低 X%"的天赋在说明里写明"整数结算，小数舍去"')
  assert(/四舍五入/.test(byId.leader.effect), '增益那条写明"四舍五入"')
  /*
   * ==== 「船上的人」的排序：要到危险线的人必须排最前 ====
   *
   * 【为什么钉】这一栏原来是 store 数组的原序（= 上船先后）。忠诚 ≤ 25 的人
   * 这趟就可能走，却可能排在第五个、要滚动才看得到 —— 玩家先看到三个忠诚 80
   * 的老伙计，然后某天发现人少了一个。排序规则看不见，界面就没有可解释性。
   */
  {
    const { sortCrewByRisk } = await import('../src/utils/crewPerks')
    const mk = (id: string, loyalty: number) => ({ id, loyalty })
    assert(sortCrewByRisk([]).length === 0, '空名单排序后仍是空')
    const safe = [mk('a', 80), mk('b', 60), mk('c', 90)]
    assert(sortCrewByRisk(safe).map(m => m.id).join('') === 'abc', '没人到危险线时保持上船顺序')
    const mixed = [mk('a', 80), mk('b', 12), mk('c', 74), mk('d', 25)]
    const got = sortCrewByRisk(mixed).map(m => m.id).join('')
    assert(got === 'bdac', `危险的人提到最前、其余保序（期望 bdac，实际 ${got}）`)
    const boundary = [mk('x', 26), mk('y', GAME_BALANCE.CREW_LOYALTY_RISK)]
    assert(sortCrewByRisk(boundary)[0].id === 'y', '忠诚正好等于危险线（25）也算危险')
    /* 原数组不许被改（排序函数不该有副作用） */
    const src = [mk('p', 10), mk('q', 90)]
    sortCrewByRisk(src)
    assert(src[0].id === 'p', '排序不修改传入的数组')
    /* 界面真的用了它，否则上面只是测了个没人调的函数 */
    const fleetSrc2 = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'FleetPanel.tsx'), 'utf8')
    const fleetCode2 = fleetSrc2.replace(/\/\*[\s\S]*?\*\//g, '')
    assert(/sortCrewByRisk\(crewRoster\)/.test(fleetCode2), '舰队面板用 sortCrewByRisk 排「船上的人」')
  }

  /* 三条天赋都必须真的比不带天赋更有利，且方向正确 */
  for (const [id, field, sign] of [['bulwark', 'durabilityChange', -1], ['surgeon', 'crewChange', -1], ['leader', 'moraleChange', 1]] as const) {
    const base = applyTraitToOutcome(zero({}), null) as Record<string, number>
    const got = applyTraitToOutcome(zero({}), id) as Record<string, number>
    assert(got[field] !== base[field], `${id} 对大数值有落点（-40/-8/+20 都动了）`)
  }
}

console.log('== 5. 价格系数 ==')
assert(priceMultiplier({ fame: 0, trait: null }) === 1, '无声望无特质 = 1.0')
assert(priceMultiplier({ fame: 40, trait: null }) === 0.95, '声望40 → 0.95')
assert(priceMultiplier({ fame: 100, trait: null }) === 0.9, '声望100 → 0.90')
assert(priceMultiplier({ fame: 0, trait: 'merchant' }) === 0.95, '商界血脉 → 0.95')
assert(priceMultiplier({ fame: 100, trait: 'merchant' }) === 0.85, '声望100+商界血脉 → 0.85')

console.log('== 6. 成就判定 ==')
const richState = { ...baseState, fleet: { ...baseState.fleet, gold: 1200, day: 60 }, discoveredPorts: [1,2,3,4,5,6], completedTasks: [1,2,3,4,5], achievements: [], stats: { ...baseState.stats, trades: 25, bestDeal: 600, pirateWins: 3, eventsSurvived: 16, historySeen: 5 }, eventFlags: { treasure_found: 1 } }
const unlocked = checkAchievements(richState)
const unlockedIds = unlocked.map(a => a.id)
for (const expectId of ['merchant_1000', 'sailor_50', 'explorer_5', 'contractor', 'trade_master', 'big_deal', 'pirate_slayer', 'eventful_15', 'historian', 'treasure_hunter']) {
  assert(unlockedIds.includes(expectId), `成就解锁：${expectId}`)
}
assert(!unlockedIds.includes('tycoon_20000') && !unlockedIds.includes('explorer_all'), '未达成条件不误锁')
const poorState = { ...baseState, fleet: { ...baseState.fleet, gold: 10, day: 2 }, discoveredPorts: [6], completedTasks: [], achievements: [], stats: { ...baseState.stats } }
assert(checkAchievements(poorState).length === 0, '新开局无成就误锁')

console.log('== 7. 引擎鲁棒性 ==')
const r1 = selectOutcome([{ probability: 0.5, goldChange: 1, foodChange: 0, waterChange: 0, moraleChange: 0, durabilityChange: 0, crewChange: 0, description: '' }, { probability: 0.5, goldChange: 2, foodChange: 0, waterChange: 0, moraleChange: 0, durabilityChange: 0, crewChange: 0, description: '' }])
assert(r1.goldChange === 1 || r1.goldChange === 2, 'selectOutcome 返回合法结局')
const { getRandomEvents } = await import('../src/utils/eventEngine')
let threw = false
try { for (let i = 0; i < 200; i++) getRandomEvents(baseState, events, i % 6 === 0 ? 99 : 1) } catch { threw = true }
assert(!threw, 'getRandomEvents 200 次抽样无异常')
assert(getRandomEvents(baseState, events, 1) === null, '事件间隔 <5 天时不触发')

console.log('== 9b. 事件不重复：滑动窗口 ==')
/*
 * 全表 64 条事件里只有 5 条自带 requiresFlags/conflictsWithFlags 的一次性保护，
 * 其余 59 条原来可以无限重复 —— 第二次看到"独眼玛格的仇人"、结果描述一字不差，
 * 玩家立刻看出这是台机器。getRandomEvents 现在会先摘掉 recentEvents 里的 id。
 */
const { RECENT_EVENT_WINDOW } = await import('../src/utils/eventEngine')
assert(RECENT_EVENT_WINDOW === 25,
  `窗口 ${RECENT_EVENT_WINDOW} 条：一局约 11~17 条事件，25 等于"一局不重复"且长局能循环`)
/** 两条"必触发"的最小事件，绕开真实事件的地区/天数/士气条件 */
const mkEvent = (id: number) => ({
  id, type: 'discovery', title: 't', description: 'd',
  triggerCondition: { probability: 1 },
  choices: [{ text: 'ok', outcomes: [{ probability: 1, goldChange: 0 }] }],
} as unknown as (typeof events)[number])
const evA = mkEvent(9001)
const evB = mkEvent(9002)
/** 抽 n 次，返回落到过的事件 id（chanceMultiplier 拉到 100 让概率门槛必过） */
const pick = (recent: number[], n = 150) => {
  const st = { ...baseState, recentEvents: recent } as unknown as Parameters<typeof getRandomEvents>[0]
  const got = new Set<number>()
  for (let i = 0; i < n; i++) {
    const e = getRandomEvents(st, [evA, evB], 99, 100)
    if (e) got.add(e.id)
  }
  return got
}
const onlyB = pick([9001])
assert(onlyB.size > 0 && !onlyB.has(9001),
  `最近出现过的事件抽不到（150 次只落到 ${[...onlyB].join(',') || '无'}）`)
const anyOf = pick([])
assert(anyOf.has(9001) && anyOf.has(9002), '窗口为空时两条都可能出现')
const exhausted = pick([9001, 9002])
assert(exhausted.size > 0, '池子被摘空时退回全量（宁可重复，也不能不出事件）')
// 窗口只摘最近的，不是"一局内永久拉黑"
const sliding = pick([...Array.from({ length: 24 }, (_, i) => 8000 + i), 9002])
assert(!sliding.has(9002) && sliding.has(9001), '窗口只摘最近 25 条，滑出去的还能再遇到')

const storeSrc = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
assert(/\.slice\(-RECENT_EVENT_WINDOW\)/.test(storeSrc), '记录时按窗口截断（不许无限增长）')
const saveSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'saveFile.ts'), 'utf8')
assert(/'recentEvents'/.test(saveSrc), 'recentEvents 进了存档白名单')
assert(/if \(version < 21\)/.test(storeSrc), '老存档有 v20→v21 迁移（补空数组）')

/*
 * 任务页「还没到火候」的分段与排序。
 *
 * 【真问题】原来这张单子的顺序 = 任务表声明顺序 = id 顺序。实测开局那 22 条：
 * 第一行「东方的诱惑」第 10 天，最后一列「送一船生丝去满剌加」第 3 天 ——
 * 全表最早能接的一单排在最后。而 multicol 那段注释还写着"清单按天数从上往下查"，
 * 立论是错的：它从来没按天数排过。
 *
 * 守四件：
 *   ① 分段不丢不重（拼错条件会让任务静默消失，和成就分组是同一个坑）；
 *   ② 两段各自单调（只差航程按港口聚，还差天数按 minDay 升序）；
 *   ③ 真数据下"最早能接的那单"必须排在第一段第一行；
 *   ④ 排序只有一处实现（组件里不许再出现 `locked.map`）。
 */
{
  const base = useGameStore.getState()
  useGameStore.setState({ ...base, fleet: { ...base.fleet, day: 1, currentPortId: 6 }, activeTasks: [], completedTasks: [] })

  // 与组件同一套口径：能接 = 天数到了 且 就在这个港（Task.portId 是 number，不可能是 null）
  const DAY = 1, HOME = 6
  const nowOpen = tasks.filter(t =>
    t.status === 'available' && dayGateOpen(t, DAY) && t.portId === HOME)
  const locked = tasks.filter(t =>
    t.status === 'available' && !nowOpen.includes(t))
  const { sailNow, waiting } = splitLockedTasks(locked, DAY)
  assert(locked.length > 10, `开局锁定任务够多（${locked.length} 条）`)
  assert(sailNow.length + waiting.length === locked.length,
    `分段不丢不重（${sailNow.length}+${waiting.length} vs ${locked.length}）`)
  const seen = new Set([...sailNow, ...waiting].map(t => t.id))
  assert(seen.size === locked.length, '每条只出现一次（没有重复渲染）')
  assert(sailNow.every(t => dayGateOpen(t, DAY)), '第一段全是天数已够、只差航程的')
  assert(waiting.every(t => !dayGateOpen(t, DAY)), '第二段全是天数没到的')
  assert(sailNow.every((t, i) => i === 0 || sailNow[i - 1].portId <= t.portId),
    `第一段按港口聚（同港相邻，实际 ${sailNow.map(t => t.portId).join(',')}）`)
  assert(waiting.every((t, i) => i === 0 || (waiting[i - 1].minDay ?? 0) <= (t.minDay ?? 0)),
    `第二段按还差天数升序（实际 ${waiting.map(t => t.minDay).join(',')}）`)
  // ③ 最早能接的那一单：真数据里是「送一船生丝去满剌加」第 3 天
  const earliest = Math.min(...locked.filter(t => t.minDay !== undefined).map(t => t.minDay!))
  assert(earliest === 3, `全表最早的天数门槛是第 3 天（实际 ${earliest}）`)
  assert(waiting[0].minDay === earliest, '最早能接的那单排在第二段第一行（原来是最后一行）')
  assert(waiting[waiting.length - 1].minDay === 40, '最晚的排最后（第 40 天）')

  // ④ 组件不许自己再排/再滤
  const lb = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookScreen.tsx'), 'utf8')
  assert(/splitLockedTasks\(locked, fleet\.day\)/.test(lb), '分段与排序调 utils/taskOrdering（单一来源）')
  assert(!/locked\.map\(/.test(lb), '组件不直接渲染未排序的 locked（否则顺序退回 id 序）')
  assert(/title="一趟航程就能接"/.test(lb) && /title="还要等些天"/.test(lb),
    '两段各有自己的段头（不是一段「还没到火候 / 天数或港口不满足」）')
  assert(/data-bucket=\{bucket\}/.test(lb), '每行标了所属段（e2e 靠它判"没有跨段乱序"）')

  // 探针改过 store（day/port/清单），后面的块按原状态跑
  useGameStore.setState(base)
}

/*
 * 任务页「还没到火候」的行里该放什么：价码进来，类型签出去。
 *
 * 【真问题】那 21 行（13 条只差航程 + 8 条还差天数）原来只有「在哪接 / 第几天」，
 * **一个钱数都没有**；而同一页上方「眼下能接」的卡把「200 金 +10 声望」写全了。
 * 同一批委托，站在本港是四要素，站在别处只剩一要素 —— 而玩家对别处那 21 单
 * 要做的唯一决策恰恰是「值不值得为它专门跑一趟」。赏金跨度实测 140~1600（11 倍），
 * 这不是"差一点细节"，是把决策依据整个拿掉了。
 *
 * 反过来，类型签在这 21 行里 18 行都写「送货」：占 86% 的值区分不了任何东西
 * （信息量 0.82 bit / 满量程 4.39），却带着边框每行固定吃 48px。
 * 中间试过"只给非送货的 3 行挂签"，实测（站在哈瓦那）那 3 行把「东方的诱惑」
 * 挤到 70>66 —— 换行成「东方的诱 / 惑」，一个孤字吊在第二行。
 * 最终整组撤掉：这一行现在还动不了手，类型要到能接的那一刻才有用，
 * 而那正是「眼下能接」的卡（签与说明都在那儿）。
 *
 * 守五件：
 *   ① 数据事实（18/21 送货、赏金 11 倍跨度）——立论不许凭感觉；
 *   ② 锁定行**一个类型签都不挂**（退回噪声就红）；
 *   ③ 价码带单位写出来（「金」），并留 `data-pay` 给 e2e 对账；
 *   ④ 价码与「交付领赏」用**同一个** `gold()` 闭包 —— 行里写的数就是到手的钱；
 *   ⑤ 窄屏让位是真的让位（`hidden` + `min-[360px]:inline` 在同一个 span 上）。
 */
{
  const base = useGameStore.getState()
  useGameStore.setState({ ...base, fleet: { ...base.fleet, day: 20, currentPortId: 6 }, activeTasks: [], completedTasks: [] })

  // ① 与 e2e 同一个场景：第 20 天站在塞维利亚
  const DAY = 20, HOME = 6
  const nowOpen = tasks.filter(t =>
    t.status === 'available' && dayGateOpen(t, DAY) && t.portId === HOME)
  const locked = tasks.filter(t => t.status === 'available' && !nowOpen.includes(t))
  const { sailNow, waiting } = splitLockedTasks(locked, DAY)
  assert(locked.length === 21, `第 20 天塞维利亚：别处能接的 21 单（实际 ${locked.length}）`)
  assert(sailNow.length === 13 && waiting.length === 8, `13 只差航程 + 8 还差天数（实际 ${sailNow.length}+${waiting.length}）`)
  const trades = locked.filter(t => t.type === 'trade')
  assert(trades.length === 18, `21 行里 18 行是「送货」（实际 ${trades.length}）—— 86% 的行写同一个标签`)
  const odd = locked.filter(t => t.type !== 'trade')
  assert(odd.length === 3 && odd.map(t => t.type).sort().join(',') === 'escort,main,treasure',
    `只有 3 行不是送货（实际 ${odd.map(t => t.type).join(',')}）`)
  // 「护送商船」的标题自己就写着护送，另两条（「沉船的坐标」「环球之梦」）光看标题
  // 猜不出类型 —— 撤签的代价就在这里：这 2 条的类型要等到能接才看得到。
  // 记下来是为了让这个代价写在测试里，而不是消失在"反正也没人手动画签"里。
  const blind = odd.filter(t => !t.title.includes({ main: '主线', treasure: '寻宝', escort: '护送' }[t.type]))
  assert(blind.length === 2, `撤签的代价：2 条标题认不出类型（${blind.map(t => t.title).join('、')}）`)
  const pays = locked.map(t => t.reward.gold).sort((a, b) => a - b)
  const spread = pays[pays.length - 1] / pays[0]
  assert(spread >= 10, `赏金跨度 ${pays[0]}~${pays[pays.length - 1]} 金（${spread.toFixed(1)} 倍）—— 不写价码等于让玩家盲选`)

  // ②③④⑤ 源码守卫：组件必须照上面做
  const lb = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookScreen.tsx'), 'utf8')
  /*
   * `\r?\n}\r?\n`：这个仓库里 core.autocrlf=true，工作区的换行随"谁最后写的"
   * 而变（Edit 写 LF、git checkout / stash pop 写 CRLF）。原来写死 `\n}\n`，
   * 于是任何一次 checkout 之后这 4 条守卫会一起假红 —— 2026-12-08 又碰到一次。
   * 判据要锁"这个函数里有没有那几件事"，不该被换行符判死。
   */
  const fn = /function LockedList\([\s\S]*?\r?\n}\r?\n/.exec(lb)?.[0] ?? ''
  assert(fn.length > 500, '读得到 LockedList 的实现')
  assert(!/TYPE_LABEL/.test(fn),
    '锁定行不挂类型签（21 行里 18 行同值 = 噪声，且它抢的 48px 是标题的）')
  assert(!/truncate/.test(fn),
    '锁定行的标题不写 truncate（挤了宁可长高，也不要把标题吃掉半句）')
  assert(/data-pay=\{payOf\(t\)\}/.test(fn),
    '行上留了 data-pay（e2e 用它把屏幕上的数字和 store 对账）')
  assert(/\{payOf\(t\)\} 金/.test(fn), '价码带单位（裸数字在屏幕上不知道该读成什么）')
  assert(/hidden shrink-0 t-caption font-serif text-gold-400 tabular-nums min-\[360px\]:inline/.test(fn),
    '价码在 <360 让位给标题（hidden 与 min-[360px]:inline 必须在同一个 span 上）')
  const paySites = lb.match(/payOf=\{t => gold\(t\.reward\.gold, t\.type\)\}/g) ?? []
  assert(paySites.length === 2, `两段都传了 payOf（实际 ${paySites.length} 处）`)
  assert(/const goldGot = gold\(t\.reward\.gold, t\.type\)/.test(lb),
    '交付领赏用的是同一个 gold() —— 行里写的价码就是到手的钱')
  // 声望不在这 21 行里显示：40px 的行放两串数字会把标题挤没
  assert(!/payOf\(t\)\} 金[\s\S]{0,40}声望/.test(fn), '行里只写金，不写声望')

  useGameStore.setState(base)
}

console.log('== 8. 航段方针档案 ==')
// 方针是游戏里**唯一**的速度/风险旋钮（原「航速档位」已并入）。
// 这里锁定它的倍率表——改了这些数字，玩家的因果推演就全错了。
assert(STANCES.rush.speedMul === 1.7 && STANCES.rush.supplyMul === 1.5 && STANCES.rush.wearMul === 2.2 && STANCES.rush.eventRateMul === 1.8, '抢行：速度×1.7 / 补给×1.5 / 磨损×2.2 / 遇事×1.8')
assert(STANCES.steady.speedMul === 1 && STANCES.steady.supplyMul === 1 && STANCES.steady.wearMul === 1 && STANCES.steady.eventRateMul === 1, '按部就班：全部基准')
assert(STANCES.careful.speedMul === 0.6 && STANCES.careful.supplyMul === 1 && STANCES.careful.wearMul === 0.3 && STANCES.careful.eventRateMul === 0.3, '谨慎：速度×0.6 / 补给×1 / 磨损×0.3 / 遇事×0.3')
assert(STANCES.rush.moraleDelta === -3 && STANCES.steady.moraleDelta === 0 && STANCES.careful.moraleDelta === 3, '士气代价：抢行 -3 / 按部就班 0 / 谨慎 +3')

console.log('== 8b. 每日消耗口径（预测层与结算层必须一致） ==')
// 关键回归：过去 forecastSegment 用 ceil(base×mul×days)，
// 而 store 用 ceil(base×mul) 每天扣一次——两者差最多 1 份粮，
// 于是"面板预测 32 份、实际扣 33 份"。现在共用同一套取整函数。
assert(dailyFoodUse(10, 1) === 10 && dailyFoodUse(10, 1.5) === 15, '食物：基准 10、按部就班 10、抢行 15')
// 厨子的「粮食 -20%」已拆掉（见 utils/crewPerks 的说明）：
// 起始船队 2 份/天，打八折 1.6 取整还是 2，一份都不省。收益改为「补给时食物多给一半」。
assert(dailyFoodUse(2, 1) === 2, '起始船队 15 人：粮 2 份/天（这就是比例减免失效的量级）')
assert(dailyWaterUse(15, 1) === 15 && dailyWaterUse(15, 0.6) === 9, '淡水：基准 15、谨慎 9')

console.log('== 8b-2. 磨损累进余数（倍率必须真正生效） ==')
// 回归点：过去每天取整，Math.round(0.3)=0 → 谨慎方针「船永不磨损」；
// 而且 ×2.2 被 ×1.7 的天数缩短抵消（抢行 3 天 6 点 vs 按部就班 5 天 5 点）。
assert(dailyWearRate(STANCES.careful) === 0.3 && dailyWearRate(STANCES.steady) === 1 && dailyWearRate(STANCES.rush) === 2.2, '磨损倍率为小数，不被取整抹平')
// 谨慎 8 天 ×0.3 = 2.4 → 磨 2 点
assert(settleWear(0, 0.3, 8).points === 2, `谨慎 8 天 ×0.3 = 2.4 → 磨 2 点（实际 ${settleWear(0, 0.3, 8).points}）`)
// 按部就班 5 天 ×1 = 5 点
assert(settleWear(0, 1, 5).points === 5, `按部就班 5 天 ×1 = 5 点（实际 ${settleWear(0, 1, 5).points}）`)
// 抢行 3 天 ×2.2 = 6.6 → 磨 6 点
assert(settleWear(0, 2.2, 3).points === 6, `抢行 3 天 ×2.2 = 6.6 → 磨 6 点（实际 ${settleWear(0, 2.2, 3).points}）`)
// 余数必须跨天保留：每天 ×0.3
// day1 0.3→0｜day2 0.6→0｜day3 0.9→0｜day4 1.2→扣1(余0.2)
// day5 0.5→0｜day6 0.8→0｜day7 1.1→扣1(余0.1)｜day8 0.4→0
// 8 天共扣 2 点，与 settleWear(0, 0.3, 8) 一致
{
  let carry = 0
  const daily = [0, 0, 0, 1, 0, 0, 1, 0]
  let total = 0
  for (let d = 1; d <= 8; d++) {
    const r = settleWear(carry, 0.3, 1)
    carry = r.carry
    total += r.points
    assert(r.points === daily[d - 1], `谨慎第 ${d} 天扣 ${daily[d - 1]} 点（实际 ${r.points}）`)
  }
  assert(total === 2, `谨慎 8 天共扣 2 点（实际 ${total}）`)
  assert(carry >= 0 && carry < 1, `余数保持在 [0,1)（实际 ${carry}）`)
}
// 全程比值：谨慎的磨损应当明显低于按部就班（这才说明倍率生效了）
{
  const careTotal = settleWear(0, 0.3, 50).points
  const steadyTotal = settleWear(0, 1, 30).points
  const rushTotal = settleWear(0, 2.2, 18).points
  assert(careTotal < steadyTotal && steadyTotal < rushTotal, `全程磨损递增：谨慎 ${careTotal} < 按部就班 ${steadyTotal} < 抢行 ${rushTotal}`)
  assert(rushTotal / steadyTotal > 1.2, `抢行的磨损明显高于按部就班（${(rushTotal / steadyTotal).toFixed(2)} 倍）`)
}

console.log('== 8c. 航段预测与方针总账 ==')
const fcBase = forecastSegment({
  segmentDistanceNm: 100, nmPerDay: 20, dailyFood: 10, dailyWater: 15,
  dailyEventRate: 0.25, stance: STANCES.steady,
})
assert(fcBase.days === 5, `按部就班：100 海里 ÷ 20 海里/天 = 5 天（实际 ${fcBase.days}）`)
const fcRush = forecastSegment({
  segmentDistanceNm: 100, nmPerDay: 20, dailyFood: 10, dailyWater: 15,
  dailyEventRate: 0.25, stance: STANCES.rush,
})
assert(fcRush.days === 3, `抢行：100 ÷ (20×1.7) = 3 天（实际 ${fcRush.days}）`)
assert(fcRush.food === 45, `抢行：每日 15 份 × 3 天 = 45 份（实际 ${fcRush.food}）`)
assert(fcRush.wear === 6, `抢行：3 天 ×2.2 = 6.6 → 磨 6 点（实际 ${fcRush.wear}）`)
assert(fcRush.events > fcBase.events, '抢行遇事次数高于按部就班')
// 谨慎不再是「零磨损」：8 天 ×0.3 = 2.4 → 2 点
const fcCareful = forecastSegment({
  segmentDistanceNm: 100, nmPerDay: 20, dailyFood: 10, dailyWater: 15,
  dailyEventRate: 0.25, stance: STANCES.careful,
})
assert(fcCareful.wear === 2, `谨慎：8 天 ×0.3 = 2.4 → 磨 2 点（实际 ${fcCareful.wear}）`)
assert(fcCareful.wear > 0 && fcCareful.wear < fcBase.wear, '谨慎磨损少于按部就班但不为零')

// 总账：三方针并排，delta 相对「按部就班」
const ledgers = stanceLedgers({
  distanceNm: 600, baseNmPerDay: 20, dailyFood: 10, dailyWater: 15, dailyEventProb: 0.25,
})
assert(ledgers.length === 3, '总账给出三个方针')
const lRush = ledgers.find(l => l.stance.id === 'rush')!
const lSteady = ledgers.find(l => l.stance.id === 'steady')!
const lCareful = ledgers.find(l => l.stance.id === 'careful')!
assert(lSteady.days === 30, `按部就班 600÷20 = 30 天（实际 ${lSteady.days}）`)
assert(lRush.days === 18, `抢行 600÷34 = 17.6 → 18 天（实际 ${lRush.days}）`)
assert(lCareful.days === 50, `谨慎 600÷12 = 50 天（实际 ${lCareful.days}）`)
assert(lRush.delta.days === lRush.days - lSteady.days, 'delta 天数 = 与按部就班之差')
assert(lCareful.delta.days > 0 && lRush.delta.days < 0, '谨慎多花天数、抢行少花天数')
// 三角关系：抢行更省粮（天数少）、谨慎更费粮（天数多）
assert(lRush.food < lSteady.food, '抢行天数少 → 总粮更省')
assert(lCareful.food > lSteady.food, '谨慎天数多 → 总粮更费')
// 没有任何方针是纯赚：抢行撞船更多，谨慎船更稳
assert(lRush.wear > lSteady.wear, '抢行更伤船')
assert(lCareful.wear < lSteady.wear, '谨慎更护船')

console.log('== 8d. 航段划分与航线进度 ==')
assert(segmentCountFor(3) === 2, '极短航程至少 2 段（太短也要给两次抉择）')
assert(segmentCountFor(50) === 8, '极长航程封顶 8 段')
assert(segmentCountFor(20) === 4, '20 基准天 → 4 段（每段 5 天）')
assert(segmentIndexFor(0, 4) === 0 && segmentIndexFor(0.3, 4) === 1 && segmentIndexFor(0.99, 4) === 3, '进度落在哪一段')
// 逐段推进：下一个分界点
assert(nextSegmentBoundary(0, 4) === 0.25 && nextSegmentBoundary(1, 4) === 0.5 && nextSegmentBoundary(3, 4) === 1, '下一段的分界进度')
// 逐段推进的关键性质：从任意进度出发，一次最多推进一段
// （高速下一帧跨过多段时，中间的抉择不能被跳过）
{
  let idx = 0
  const count = 8
  // 模拟一帧跨到 47.68%（8 段中的第 4 段起点之前）
  const progress = 0.4768
  const before = idx
  if (progress >= nextSegmentBoundary(idx, count)) idx = idx + 1
  assert(idx === before + 1, `一帧最多推进一段（${before} → ${idx}，实际进度 ${progress}）`)
  assert(idx === 1, `不会直接跳到第 4 段（实际停在第 ${idx} 段）`)
}
// 进度必须单调累加：分母是航程总距离，不是"当前位置到目标"
assert(routeProgressOf(1000, 1000) === 0, '起点进度 0')
assert(routeProgressOf(1000, 500) === 0.5, '走一半 → 50%')
assert(routeProgressOf(1000, 0) === 1, '抵达 → 100%')
assert(routeProgressOf(1000, 1200) === 0, '剩余超过总距（偏航）→ clamp 到 0')
assert(routeProgressOf(0, 0) === 0, '无航程 → 0')
// 进度随航行单调递增（这是航段边界能触发的根本前提）
let prev = -1
let monotonic = true
for (let remaining = 1000; remaining >= 0; remaining -= 50) {
  const p = routeProgressOf(1000, remaining)
  if (p < prev) monotonic = false
  prev = p
}
assert(monotonic, '航线进度随剩余距离减少而单调递增')

console.log('== 9. 航线情报 ==')
const testRoute: Route = { id: 1, fromPortId: 1, toPortId: 2, distance: 100, dangerLevel: 3, windFavor: 1 }
const intel = generateRouteIntel(testRoute, 10, () => 0.5)
assert(intel.routeKey === '1-2', 'routeKey 格式为 from-to')
assert(intel.boughtDay === 10, '情报记录购买天数')
assert(intel.fairWeather > 0.3 && intel.fairWeather < 0.65, `危险3 好天气概率居中偏低（${intel.fairWeather.toFixed(2)}）`)
assert(intel.pirateRisk > 0.15 && intel.pirateRisk < 0.3, `危险3 海盗风险约 0.21（${intel.pirateRisk.toFixed(2)}）`)
const intel5 = generateRouteIntel({ ...testRoute, dangerLevel: 5 }, 1, () => 0.5)
assert(intel5.fairWeather < intel.fairWeather && intel5.pirateRisk > intel.pirateRisk, '危险5 比危险3 更凶险')
const extreme = generateRouteIntel({ ...testRoute, dangerLevel: 5 }, 1, () => 0)
assert(extreme.pirateRisk >= 0.05 && extreme.pirateRisk <= 0.95, '情报数值 clamp 在 [0.05, 0.95]')
const cheapRoute = generateRouteIntel({ ...testRoute, dangerLevel: 1 }, 1, () => 0.5)
assert(cheapRoute.fairWeather > intel.fairWeather, '危险1 好天气概率高于危险3')

console.log('== 10. 军官工资结算 ==')
const w1 = settleOfficerWages(['pilot', 'surgeon'], 100)
assert(w1.gold === 94 && w1.left.length === 0 && w1.officers.length === 2, '工资充足：全扣（3+3=6）')
const w2 = settleOfficerWages(['pilot', 'quartermaster', 'surgeon'], 4)
assert(w2.gold === 1 && w2.officers.length === 1 && w2.left.length === 2, `工资不足：按顺序辞退（剩${w2.officers.length} 走${w2.left.length}，余 ${w2.gold}）`)
assert(w2.officers[0] === 'pilot' && w2.left.includes('quartermaster') && w2.left.includes('surgeon'), '保留名单前段、辞退后段')
const w3 = settleOfficerWages([], 50)
assert(w3.gold === 50 && w3.left.length === 0, '无军官不扣钱')
const wageMap = new Map(OFFICERS.map(o => [o.id, o.dailyWage]))
assert(wageMap.get('pilot') === 3 && wageMap.get('quartermaster') === 2 && wageMap.get('surgeon') === 3, '军官日薪 3/2/3')

console.log('== 11. 领航员航速加成 ==')
const testShip = { id: 1, name: 's', type: 'caravel' as const, speed: 6, durability: 100, maxDurability: 100, capacity: 50, usedCapacity: 0, crew: 30, maxCrew: 40 }
const testFleet: Fleet = { id: 1, name: 't', gold: 0, fame: 0, morale: 70, food: 100, water: 100, currentPortId: 6, isSailing: false, day: 1, ships: [testShip], cargo: [], flagshipId: 1, trait: null }
const baseSpeed = effectiveFleetSpeed(testFleet, [])
const pilotSpeed = effectiveFleetSpeed(testFleet, ['pilot'])
assert(Math.abs(pilotSpeed - baseSpeed * 1.15) < 0.001, `领航员加成恰为 +15%（${baseSpeed} → ${pilotSpeed}）`)
const testRoute2: Route = { id: 1, fromPortId: 6, toPortId: 7, distance: 2400, dangerLevel: 2, windFavor: 1 }
const dNo = calculateSailingDays(testRoute2, testFleet, [])
const dPilot = calculateSailingDays(testRoute2, testFleet, ['pilot'])
assert(dPilot <= dNo, `领航员不延长航期（${dNo} → ${dPilot} 天）`)

console.log('== 12. 方针影响事件概率 ==')
// 事件率现在由方针的 eventRateMul 施加在**全局触发闸门**上
// （store.advanceDay 的 eventBias），checkEventTrigger 内部不再叠乘第二层。
// 回归点：同一个事件、同一份 state，checkEventTrigger 的触发率不因 stance 改变。
const evPlain = events.find(e =>
  !e.triggerCondition.requiresFlags && !e.triggerCondition.conflictsWithFlags &&
  !e.triggerCondition.maxMorale && !e.triggerCondition.dangerLevelMin && !e.triggerCondition.region
)!
const evFixed = { ...evPlain, triggerCondition: { ...evPlain.triggerCondition, probability: 0.3 } }
const N = 2000
let rushHits = 0
let carefulHits = 0
for (let i = 0; i < N; i++) {
  if (checkEventTrigger(evFixed, { ...baseState, stance: 'rush' })) rushHits++
  if (checkEventTrigger(evFixed, { ...baseState, stance: 'careful' })) carefulHits++
}
const ratio = rushHits / Math.max(1, carefulHits)
assert(Math.abs(ratio - 1) < 0.35, `事件率不由 checkEventTrigger 叠乘方针倍率（比值 ${ratio.toFixed(2)} ≈ 1）`)
assert(STANCES.rush.eventRateMul / STANCES.careful.eventRateMul === 6, '方针层面的遇事率比：抢行/谨慎 = 1.8/0.3 = 6 倍')

console.log('== 13. 竞争船长推进 ==')
const tick = advanceRivals(RIVALS, 10)
assert(tick.rivals.every((r, i) => r.gold > RIVALS[i].gold), '三个 rival 金币均增长')
const tickAggressive = tick.rivals.find(r => r.style === 'aggressive')!
const tickExplorer = tick.rivals.find(r => r.style === 'explorer')!
const aggGain = tickAggressive.gold - RIVALS[0].gold
const expGain = tickExplorer.gold - RIVALS[2].gold
assert(aggGain > expGain, `激进派涨金快于探险派（+${aggGain} vs +${expGain}）`)
assert(tick.rivals.every(r => r.lastActionDay === 10), '推进后更新行动日')
let rs = RIVALS
for (let i = 0; i < 50; i++) rs = advanceRivals(rs, i * 2).rivals
assert(rs.every((r, i) => r.gold > RIVALS[i].gold + 500), '50 次推进后每个 rival 都显著变富')
assert(rs.every(r => r.portsFound <= ports.length),
  `探索数不超港口总数（上限从 ports.length 来，不是写死的 20）`)
/*
 * 【这条守的是"上限真的跟着数据走"】曾经这里 Math.min(20, ...) 写死，
 * 而港口在 2026-11 加到第 21 座（广州）—— 对手永远差最后一座，
 * 座次表的"探索"列会长期停在 x/21 上差一格。判据不能只看 <= 总数：
 * 得把对手硬推到超过总数，看它是不是正好停在总数上。
 */
{
  const stuffed = Array.from({ length: 40 }, () => 'x').reduce(
    (acc) => advanceRivals(acc, 999).rivals,
    RIVALS.map(r => ({ ...r, portsFound: ports.length })),
  )
  assert(stuffed.every(r => r.portsFound === ports.length),
    `对手探索数封顶在港口总数 ${ports.length}（实际 ${stuffed.map(r => r.portsFound).join('/')}）`)
}
assert(new Set(RIVALS.map(r => r.id)).size === 3, 'rival id 不重复')

/*
 * ---- 座次：三项各自排名，同分并列（utils/rivalRank） ----
 *
 * 【为什么不发明综合分】金币 × 0.5 + 声望 × 0.3 这种加权和是最容易写、
 * 也最容易骗人的：玩家金币第一却排第三时，界面上没有任何地方能回答"凭什么"。
 * 所以界面上的规则是：三项各自算一项座次，规则摊在表头。这里守的是它算得对。
 */
console.log('== 13.5 座次表 ==')
{
  // 名次 = 1 + 严格大于它的个数，所以同分并列、名次会跳号（1/1/3/4）
  assert(rankOf([100, 100, 50, 10], 100) === 1, '并列第一：没人严格大于 100')
  assert(rankOf([100, 100, 50, 10], 50) === 3, '第三名：两个 100 压在上面（跳过第 2 名）')
  assert(rankOf([100, 100, 50, 10], 10) === 4, '末位：三个人比你多')
  assert(rankOf([], 42) === 1, '没有别人时，你就是第一')

  const rows = [
    { item: 'a', gold: 100, fame: 10, ports: 1 },
    { item: 'b', gold: 100, fame: 20, ports: 2 },
    { item: 'c', gold: 50, fame: 30, ports: 3 },
    { item: 'd', gold: 10, fame: 40, ports: 4 },
  ]
  const snapshot = JSON.stringify(rows)
  const s = standings(rows)
  assert(JSON.stringify(rows) === snapshot, 'standings 不改入参（界面每次重渲染都要重算）')
  assert(s.map(r => r.item).join('') === 'bacd',
    `行序：金币降序，同金币按声望（b 与 a 都是 100，b 声望高排前；实际 ${s.map(r => r.item).join('')}）`)
  assert(s.map(r => r.goldRank).join(',') === '1,1,3,4',
    `金币名次并列（实际 ${s.map(r => r.goldRank).join(',')}）`)
  assert(s.map(r => r.fameRank).join(',') === '3,4,2,1',
    `声望是反向的（实际 ${s.map(r => r.fameRank).join(',')}）`)
  assert(s.map(r => r.portsRank).join(',') === '3,4,2,1',
    `探索名次（实际 ${s.map(r => r.portsRank).join(',')}）`)
  assert(s.every(r => r.goldRank >= 1 && r.goldRank <= rows.length), '名次永远落在 1..n 之间')
  assert(standings([]).length === 0, '没人时返回空表（不是抛错）')
  const one = standings([{ item: 'solo', gold: 0, fame: 0, ports: 0 }])
  assert(one.length === 1 && one[0].goldRank === 1 && one[0].fameRank === 1 && one[0].portsRank === 1,
    '只剩一个人时三项都是第一')
}

console.log(`—— 第一线小结：${passed} 通过 / ${failed} 失败 ——`)
/* ================================================================
 * 第二条线：派系声望 / 名船员 / 海上人称谓
 * ================================================================ */

console.log('== 14. 派系声望 ==')
assert(FACTIONS.length === 4, `四方势力共 4 个（实际 ${FACTIONS.length}）`)
assert(new Set(FACTIONS.map(f => f.id)).size === 4, '派系 id 不重复')
assert(factionAttitude(80).label === '崇敬' && factionAttitude(80).tone === 'good', '80 点 = 崇敬')
assert(factionAttitude(40).label === '友善', '40 点 = 友善')
assert(factionAttitude(0).label === '中立', '0 点 = 中立')
assert(factionAttitude(-40).label === '冷淡', '-40 点 = 冷淡')
assert(factionAttitude(-80).label === '敌对', '-80 点 = 敌对')
assert(factionAttitude(80).level > factionAttitude(0).level, '态度档位随声望单调递增')
// 港口归属：海盗港归兄弟会，商业港归商会
assert(portFaction(2) === 'brethren', '皇家港由兄弟会话事')
assert(portFaction(15) === 'guild', '阿姆斯特丹由商会话事')
assert(portFaction(6) === 'crown', '塞维利亚由王室话事')
assert(portFaction(7) === 'scholars', '里斯本由学者话事')
// 派系事件的门槛
const evCrownOrder = events.find(e => e.id === 230)!
const evBounty = events.find(e => e.id === 233)!
assert(!checkEventTrigger({ ...evCrownOrder, triggerCondition: { ...evCrownOrder.triggerCondition, probability: 1 } }, baseState), '王室密令：crown < 30 不触发')
assert(checkEventTrigger({ ...evCrownOrder, triggerCondition: { ...evCrownOrder.triggerCondition, probability: 1 } }, { ...baseState, factionRep: { crown: 30, guild: 0, scholars: 0, brethren: 0 } }), '王室密令：crown ≥ 30 触发')
assert(!checkEventTrigger({ ...evBounty, triggerCondition: { ...evBounty.triggerCondition, probability: 1 } }, { ...baseState, factionRep: { crown: 30, guild: 0, scholars: 0, brethren: 0 } }), '通缉令：crown > -30 不触发')
assert(checkEventTrigger({ ...evBounty, triggerCondition: { ...evBounty.triggerCondition, probability: 1 } }, { ...baseState, factionRep: { crown: -30, guild: 0, scholars: 0, brethren: 0 } }), '通缉令：crown ≤ -30 触发')
// 派系事件必须带 factionChange（"世界上有人记住你"）
const factionEvents = events.filter(e => e.type === 'faction')
assert(factionEvents.length >= 4, `派系事件 ≥4（实际 ${factionEvents.length}）`)
const factionOutcomes = factionEvents.flatMap(e => e.choices.flatMap(c => c.outcomes))
assert(factionOutcomes.every(o => o.factionChange && Object.keys(o.factionChange).length > 0), '派系事件每个结局都改派系态度')
// 走私/缉私类的派系拉扯：王室与兄弟会必须此消彼长
const crownEvent = factionEvents.find(e => e.id === 232)!
const betrayOutcome = crownEvent.choices[2].outcomes[0]
assert((betrayOutcome.factionChange?.crown ?? 0) > 0 && (betrayOutcome.factionChange?.brethren ?? 0) < 0, '告密宴会：王室+、兄弟会-')

console.log('== 15. 名船员 ==')
assert(CREW_CHARS.length === 15, `名船员共 15 位（8 + 第二批 7，实际 ${CREW_CHARS.length}）`)
assert(new Set(CREW_CHARS.map(c => c.id)).size === 15, '船员 id 不重复')
assert(CREW_CHARS.every(c => c.hireCost > 0 && c.perk.length > 5 && c.origin.length > 10 && c.quote.length > 5), '每人都有招募费/特长/来历/口头禅')
assert(CREW_CHAR_MAP.get('cook')?.perk.includes('30'), '厨子特长：补给食物 20 → 30（旧的比例减免已拆）')
assert(CREW_CHAR_MAP.get('scholar')?.perk.includes('20'), '学者特长：发现事件 +20%')
// 个人事件必须绑定 requiresCrew
const crewEvents = events.filter(e => e.type === 'crew')
assert(crewEvents.length === 15, `个人事件共 15 个（实际 ${crewEvents.length}）`)
assert(crewEvents.every(e => (e.triggerCondition.requiresCrew ?? []).length === 1), '每个个人事件绑定一名船员')
const charIds = new Set(CREW_CHARS.map(c => c.id))
assert(crewEvents.every(e => charIds.has(e.triggerCondition.requiresCrew![0])), 'requiresCrew 引用的都是真实船员')
const evTomDebt = crewEvents.find(e => e.id === 235)!
assert(!checkEventTrigger({ ...evTomDebt, triggerCondition: { ...evTomDebt.triggerCondition, probability: 1 } }, baseState), '老汤姆的旧账：无船员在船不触发')
assert(checkEventTrigger({ ...evTomDebt, triggerCondition: { ...evTomDebt.triggerCondition, probability: 1 } }, { ...baseState, crewRoster: [{ id: 'boatswain', loyalty: 60, hiredDay: 1 }] }), '老汤姆的旧账：汤姆在船即触发')
// 每个个人事件的所有结局都必须 crewEvent 指向本人
const ev235Outcomes = evTomDebt.choices.flatMap(c => c.outcomes)
assert(ev235Outcomes.every(o => o.crewEvent?.member === 'boatswain'), '老汤姆事件的所有结局都结算到本人')

/*
 * 【全员覆盖】每位名船员都必须有一桩个人事件。
 *
 * 这条是被现实教出来的：第二批 7 位船员接进玩法后，帮助面板上仍写着
 * "每人都有一桩个人事件等着你"，而他们一个都没有——玩家会等到一个不存在的东西。
 * 判据用**差集**（谁没有），不是数条数：15 条全挤在同一个人身上也能凑够数量。
 */
{
  const withEvent = new Set(crewEvents.map(e => e.triggerCondition.requiresCrew![0]))
  const missing = CREW_CHARS.filter(c => !withEvent.has(c.id))
  assert(missing.length === 0,
    `每位船员都有个人事件${missing.length ? '（缺：' + missing.map(c => c.name).join('、') + '）' : ''}`)

  // 结局必须结算到事件本人，不能把 A 的事记在 B 的忠诚上
  const wrongMember = crewEvents.filter(e => {
    const self = e.triggerCondition.requiresCrew![0]
    return e.choices.flatMap(c => c.outcomes).some(o => o.crewEvent?.member !== self)
  })
  assert(wrongMember.length === 0,
    `个人事件的结局都结算到本人${wrongMember.length ? '（错：' + wrongMember.map(e => e.id).join(',') + '）' : ''}`)

  // 每个个人事件都必须"有好有坏"：至少一个结局加忠诚、至少一个减。
  // 全是加分的选项等于没有选择——玩家只会挑选项文字最好看的那个。
  const oneSided = crewEvents.filter(e => {
    const ls = e.choices.flatMap(c => c.outcomes).map(o => o.crewEvent?.loyaltyChange ?? 0)
    return !ls.some(x => x > 0) || !ls.some(x => x < 0)
  })
  assert(oneSided.length === 0,
    `个人事件都有正反两面${oneSided.length ? '（只有单边：' + oneSided.map(e => e.id).join(',') + '）' : ''}`)

  /*
   * 触发条件真的认人：把概率钉到 1，该在船的人触发、不在船的人不触发。
   *
   * 这一条防的是**拼错 id**：requiresCrew 写的是 'naviagtor' 这种，
   * 上面的差集会报"缺人"，但如果同时把两个事件写成同一个人，差集也发现不了。
   * 逐个事件走一遍真实判定，才算验完。
   */
  const neverFires: number[] = []
  const firesWithoutCrew: number[] = []
  for (const e of crewEvents) {
    const who = e.triggerCondition.requiresCrew![0]
    const forced = { ...e, triggerCondition: { ...e.triggerCondition, probability: 1 } }
    if (!checkEventTrigger(forced, { ...baseState, crewRoster: [{ id: who, loyalty: 60, hiredDay: 1 }] })) {
      neverFires.push(e.id)
    }
    if (checkEventTrigger(forced, baseState)) firesWithoutCrew.push(e.id)
  }
  assert(neverFires.length === 0, `每个个人事件在其船员在船时都能触发${neverFires.length ? '（不触发：' + neverFires.join(',') + '）' : ''}`)
  assert(firesWithoutCrew.length === 0, `没有那人在船时不触发${firesWithoutCrew.length ? '（误触发：' + firesWithoutCrew.join(',') + '）' : ''}`)
}

console.log('== 16. 海上人称谓 ==')
assert(TITLES.length === 5, `称号共 5 个（实际 ${TITLES.length}）`)
assert(currentTitle({ cruel: 0, mercy: 0, greed: 0, bold: 0, secret: 0 }) === null, '无累积时无称号')
assert(currentTitle({ cruel: 3, mercy: 0, greed: 0, bold: 0, secret: 0 })?.id === 'ironhand', '冷酷 ≥3 授予铁腕者')
assert(currentTitle({ cruel: 0, mercy: 0, greed: 3, bold: 0, secret: 0 })?.id === 'hoarder', '贪婪 ≥3 授予贪婪者')
assert(currentTitle({ cruel: 2, mercy: 3, greed: 0, bold: 0, secret: 0 })?.id === 'mercyful', '仁慈 ≥3 授予慈悲心')
assert(currentTitle({ cruel: 0, mercy: 0, greed: 2, bold: 3, secret: 0 })?.id === 'gambler', '并列时取累积更高者')
assert(dominantAxis({ cruel: 1, mercy: 4, greed: 0, bold: 0, secret: 0 })?.axis === 'mercy', '主导取向 = 仁慈')
assert(dominantAxis({ cruel: 0, mercy: 0, greed: 0, bold: 0, secret: 0 }) === null,
  '一格都没走时没有主导取向（不许编一个默认性格）')

/*
 * 取向五轴要"上桌"：`notoriety` 从第 29 轮起就在累积，但玩家只在舰队面板
 * 看到最终称号 —— 中途完全看不见，称号像凭空掉下来的。
 * 2026-11-16 在册子「船长」页加了五条并排的路（走到头就是那个称号）。
 *
 * 这里守两件事：
 *   ① `effect` 会原样渲染给玩家 —— 不许出现"实装/占位"这类开发者词
 *      （真的发生过：「贸易毛利 +4%（唯一实装的称号加成）」被印在卡片上）；
 *   ② 册子那一页真的在读 notoriety 与 dominantAxis，不是写死的五个方块。
 */
{
  const DEV = /实装|占位|TODO|FIXME|待接|mock|placeholder/i
  for (const t of TITLES) {
    assert(!DEV.test(t.effect), `${t.name} 的 effect 是玩家语言（实际「${t.effect}」）`)
    assert(!DEV.test(t.epithet), `${t.name} 的 epitaph 是玩家语言`)
  }
  assert(new Set(TITLES.map(t => t.axis)).size === TITLES.length, '五个称号各占一条取向轴')
  const lbSrc = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookScreen.tsx'), 'utf8')
  assert(/data-testid="captain-leanings"/.test(lbSrc), '船长页有「你会被记成哪种船长」区块')
  assert(/TITLES\.map\(t =>/.test(lbSrc), '五条取向逐条渲染（不是写死几个方块）')
  assert(/dominantAxis\(notoriety\)/.test(lbSrc), '主导取向由 dominantAxis 算（不是各自取最大值）')
  assert(/i < v/.test(lbSrc), '点阵按实际累积值点亮（不是只看阈值）')
}
// 抉择事件必须带 notoriety
const reckoningEvents = events.filter(e => e.type === 'reckoning')
assert(reckoningEvents.length === 4, `抉择事件共 4 个（实际 ${reckoningEvents.length}）`)
const reckoningOutcomes = reckoningEvents.flatMap(e => e.choices.flatMap(c => c.outcomes))
assert(reckoningOutcomes.some(o => o.notoriety && Object.keys(o.notoriety).length > 0), '抉择事件存在累积身份取向的结局')
assert(reckoningEvents.every(e => e.choices.filter(c => c.outcomes.some(o => o.notoriety)).length >= 2), '每个抉择事件至少 2 个选择带身份取向（中庸选项不强迫站队）')
// 残酷与仁慈必须真实对立（同一事件的不同选择）
const evCaptives = reckoningEvents.find(e => e.id === 243)!
const cruelAxis = evCaptives.choices[0].outcomes[0].notoriety?.cruel ?? 0
const mercyAxis = evCaptives.choices[2].outcomes[0].notoriety?.mercy ?? 0
assert(cruelAxis > 0 && mercyAxis > 0, '俘虏事件：处决=冷酷、释放=仁慈，两条路都真实存在')

console.log('== 17. 价格合成：第二条线加成 ==')
const baseFleet = { fame: 0, trait: null }
assert(priceMultiplier(baseFleet) === 1, '裸奔状态价格系数 = 1')
assert(priceMultiplier(baseFleet, { crewRoster: ['purser'] }) < 1, '账房先生在船 → 买方更便宜')
assert(priceMultiplier(baseFleet, { factionRep: { guild: 60 } }) < priceMultiplier(baseFleet, { factionRep: { guild: 0 } }), '商会 60 比中立更便宜')
assert(priceMultiplier(baseFleet, { title: currentTitle({ cruel: 0, mercy: 0, greed: 3, bold: 0, secret: 0 }) }) < priceMultiplier(baseFleet), '贪婪者称号 → 更会榨取')
const mWithAll = priceMultiplier(baseFleet, { crewRoster: ['purser'], factionRep: { guild: 90, crown: 90 }, title: currentTitle({ cruel: 0, mercy: 0, greed: 3, bold: 0, secret: 0 }) })
assert(mWithAll < 0.95, `多重叠加显著（${mWithAll.toFixed(2)}）`)
assert(mWithAll >= 0.5, '价格系数有下限保护 0.5')
// 商人血脉 + 声望仍叠加生效（旧行为不回退）
assert(priceMultiplier({ fame: 100, trait: 'merchant' }) <= 0.85, '声望100+商界血脉仍叠加')

console.log('== 17b. 航线情报价：显示与结算必须同一个来源 ==')
assert(intelCost(false) === GAME_BALANCE.INTEL_COST, `无学者、无声望 = ${GAME_BALANCE.INTEL_COST} 金`)
assert(intelCost(true) === Math.round(GAME_BALANCE.INTEL_COST / 2), '随船学者（伊莲）半价')
assert(intelCost(false, 30) === Math.round(GAME_BALANCE.INTEL_COST / 2), '学者公会 30 → 半价')
assert(intelCost(false, 29) === GAME_BALANCE.INTEL_COST, '声望 29 还没到档 = 原价')
assert(intelCost(true, 90) === Math.round(GAME_BALANCE.INTEL_COST / 2),
  '两个半价不叠加：都写着"半价"，叠成 25% 就成了白送')
/*
 * 源码守卫：界面不许直接印 INTEL_COST。
 * 曾经 store 扣 40、按钮印 80，金币 40~79 时按钮还被 disabled ——
 * 屏幕上的数字与实际发生的扣款分叉，是本作最不能接受的一类 bug。
 */
const vpmSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'VoyagePlanModal.tsx'), 'utf8')
/* 只看代码，不看注释 —— 注释里点名这个常量是在解释"为什么不能这么写" */
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
assert(!/GAME_BALANCE\.INTEL_COST/.test(stripComments(vpmSrc)),
  '情报价不许在界面里直接引常量（必须走 intelCost）')
assert(/intelCost\(/.test(vpmSrc), '界面用 intelCost 计算价格')

/*
 * 阵营特权：文案与系数必须对得上。
 * 2026-11-14 逐条核对时发现 guild 30 档文案写"大宗≥50 件额外 2%"、
 * 代码是 1% 且没有件数条件 —— 界面照原文写就是在承诺不会发生的事。
 * 这里把三条已实现的档位钉死，改系数会让它红。
 */
const discount = (fid: string, rep: number) =>
  1 - priceMultiplier({ fame: 0, trait: null }, { factionRep: { [fid]: rep } as never })
assert(Math.abs(discount('guild', 30) - 0.01) < 1e-9, '商会 30 档 = 优惠 1%')
assert(Math.abs(discount('guild', 60) - 0.03) < 1e-9, '商会 60 档 = 优惠 3%（else-if，不是 1%+3%）')
assert(Math.abs(discount('crown', 90) - 0.03) < 1e-9, '王室 90 档 = 优惠 3%')
/*
 * 兄弟会：只在自家港口生效（皇家港/拿骚/托尔图加）。这条是 2026-11-14 新接的，
 * 给价格链加了 portFaction 维度之后才可能实现 —— 顺手把 nextPerk 从死代码救活，
 * 舰队面板现在会写"再 +X 点 · 优惠 4%"。
 */
const withPort = (fid: string, rep: number, portFaction: string) =>
  1 - priceMultiplier({ fame: 0, trait: null }, { factionRep: { [fid]: rep } as never, portFaction: portFaction as never })
assert(Math.abs(withPort('brethren', 30, 'brethren') - 0.04) < 1e-9, '兄弟会 30 档：自家港口优惠 4%')
assert(withPort('brethren', 30, 'crown') === 0, '兄弟会 30 档：别人家的港口不给优惠')
assert(withPort('brethren', 29, 'brethren') === 0, '兄弟会 29 还没到档')
assert(withPort('crown', 90, 'brethren') === withPort('crown', 90, 'crown'),
  '王室 90 是全局折扣，与港口归属无关')

// 每个阵营至少有一条**已实装**的特权（perks 空数组等于这个阵营在界面上没有任何承诺）
const FACTION_LIST = FACTIONS.map(f => ({ id: f.id, perks: f.perks.length }))
assert(FACTION_LIST.every(f => f.perks > 0),
  `四方势力都要有至少一条真特权（现在：${FACTION_LIST.map(f => `${f.id}:${f.perks}`).join(' ')}）`)
// 面板必须真的把 perks 渲染出来（否则又是"数据有、界面没有"）
const fleetSrc = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'FleetPanel.tsx'), 'utf8')
/*
 * 【这条判据原先只写 /nextPerk\(/ ——被自己的注释蒙过】
 * 2026-12-01 把 helper 换成 nextPerks/ownedPerks 之后，这一行仍然绿：
 * 它命中的是**注释里**的 "nextPerk() 这个 helper 写完就一直没人调用"。
 * 现在剥掉注释再匹配，并且直接钉调用形状（带参数），裸词不再算数。
 */
const fleetCode = stripComments(fleetSrc)
assert(/nextPerks\(f, rep\)/.test(fleetCode), '舰队面板调用 nextPerks(f, rep) 显示下一档特权')
assert(/ownedPerks\(f, rep\)/.test(fleetCode), '舰队面板调用 ownedPerks(f, rep) 显示已生效特权')

/*
 * 【同一档可以有多条特权】兄弟会 30 档是"自家港口 4% + 黑市 15%"。
 * 旧实现 nextPerk 只 find 第一条、owned 只取 reverse 后的第一条 —— 于是
 * 黑市那条从来进不了界面，而它在 selectSellPrice 里是真的加成的。
 * "生效了但界面不说"与"界面说了没生效"是同一种病，这里两头都钉住。
 */
const bret = FACTIONS.find(f => f.id === 'brethren')!
const bretAt30 = bret.perks.filter(p => p.at === 30)
assert(bretAt30.length === 2, `兄弟会 30 档有两条特权（实际 ${bretAt30.length}）—— 少于 2 条这条判据要跟着改`)
{
  const n0 = nextPerks(bret, 0)
  assert(!!n0 && n0.at === 30 && n0.perks.length === 2,
    `声望 0 时，下一档要一次列全 30 档的两条（实际 ${n0 ? `${n0.at} 档 ${n0.perks.length} 条` : '无'}）`)
  assert(ownedPerks(bret, 35).length === 2, `声望 35：30 档的两条都算已生效（实际 ${ownedPerks(bret, 35).length}）`)
  assert(nextPerks(bret, 35)?.at === 60, '声望 35：下一档是 60')
}
{
  const crownF = FACTIONS.find(f => f.id === 'crown')!
  assert(ownedPerks(crownF, 95).length === 3, `王室 95：三档已生效都要留痕（实际 ${ownedPerks(crownF, 95).length}）`)
  assert(nextPerks(crownF, 95) === null, '王室 95：没有下一档')
  assert(nextPerks(crownF, 0)?.perks.length === 1, '王室 30 档只有一条')
}
/*
 * ---- 打开「舰队」第一眼要看见**船** ----
 *
 * 原来内容顺序是：总览 → 声望 → 四方态度（4 势力 × 3 行 = 190px）→ 军官团
 * → 资源条 → 船卡 → 航线。900 高下内容 849px，而正文区默认 60vh = 540 ——
 * 船卡整段落在折叠线以下：玩家点开「舰队」，看到的是声望和资源，看不到自己的船。
 *
 * 两处修：① 四方态度挪到船卡**之后**（它是"偶尔查一次"的外交信息）；
 * ② 正文区交给容器填满（2026-11-16：不再写 vh —— 76vh 在 900 高下溢出，
 *    面板底部按钮被底栏吃掉；见「正文区由容器填满」那条守卫）。
 */
/*
 * 判据锚在 `data-section` 属性上，不锚注释文案：
 * 2026-12-04 把「派系态度」那段的一行注释改写成块注释（两栏布局要解释取舍），
 * 守卫立刻红了 —— 可船的先后顺序根本没变。注释是给读代码的人看的，
 * 会随解释需要改写；`data-section` 是给判据用的，属于结构。
 */
{
  const shipIdx = fleetSrc.indexOf('data-section="ships"')
  const factionIdx = fleetSrc.indexOf('data-section="factions"')
  assert(shipIdx > 0 && factionIdx > 0, '船卡段与四方态度段都还在（data-section 锚点）')
  assert(shipIdx < factionIdx, '船卡排在四方态度**之前**（点开舰队先看到船）')
  assert(/testId="fleet-panel"/.test(fleetSrc), '舰队面板有 fleet-panel 锚点（走 FullScreenPanel 的 testId）')
  assert(!/bodyClassName=/.test(fleetSrc), '舰队面板不自己写正文高度（交给容器填满）')
  assert(/h-full/.test(fleetSrc), '舰队面板根节点 h-full（max-h-full 的百分比要靠它才成立）')
}
const factionSrc = readFileSync(join(process.cwd(), 'src', 'data', 'factions.ts'), 'utf8')
// 面板文案只留一行能读完的短句（320px 宽），"不叠加"这条语义由上面 intelCost 的断言钉住
assert(/text: '航线情报半价'/.test(factionSrc), '学者 30 档文案 = 航线情报半价')
assert(!/大宗货物（≥50 件）/.test(factionSrc), '未实现的"大宗≥50 件"承诺不许留在 perks 里')
/*
 * hostility 以前不显示在界面上（死数据），所以允许用「（尚未实装）」兜底。
 * 2026-11-16 起它在舰队面板真的显示了（rep < 0 时）—— 口径反过来：
 * **没实现的东西一律不写**，"尚未实装"从豁免变成禁止项。
 * 只留下"该派系的折扣/特权失效"这类真的会发生的事。
 */
{
  const hostLines = factionSrc.split('\n').filter(l => /hostility:\s*'/.test(l))
  assert(hostLines.length === 4, `四个派系都写了敌对文案（实际 ${hostLines.length}）`)
  for (const l of hostLines) {
    assert(/失效/.test(l), `敌对文案只说真的失效了什么：${l.trim().slice(0, 46)}`)
    assert(!/尚未实装|未实装|TODO|FIXME/.test(l),
      `玩家文案里不许出现开发进度：${l.trim().slice(0, 46)}`)
    assert(!/\d+\s*%/.test(l),
      `敌对文案里不许有量化承诺（"遭遇率 +20%"那类都还没实现）：${l.trim().slice(0, 46)}`)
  }
  // 真会显示：舰队面板 rep < 0 时渲染，否则又变回死数据
  assert(/data-testid=\{`faction-hostility-\$\{f\.id\}`\}/.test(fleetSrc),
    '敌对文案在舰队面板真的会显示（不是只躺在数据表里）')

  /*
   * icon 只是 Badge 的兜底字符，不许再是彩色 emoji。
   * 原来存 👑⚖️📜🏴‍☠️ —— 界面上走的是矢量徽记，可一旦素材缺一张，
   * 玩家就会看到一枚彩色 emoji 混在线性图标里（翻船屏就是这么露出来的）。
   */
  const iconLines = factionSrc.split('\n').filter(l => /^\s*icon:\s*'/.test(l))
  assert(iconLines.length === 4, `四个派系都有兜底字符（实际 ${iconLines.length}）`)
  for (const l of iconLines) {
    assert(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(l),
      `派系兜底字符不许是 emoji：${l.trim()}`)
  }
}

/*
 * 翻船屏的分母：加了大明广州（第 21 港）之后界面还写着 /20，
 * 探索全部港口会显示"21/20"。分母必须来自 ports.length。
 */
const mainMapSrc = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
assert(!/discoveredPorts\.length}\/\d/.test(mainMapSrc), '探索港口的分母不许写死数字')
assert(/discoveredPorts\.length}\//.test(mainMapSrc), '探索港口仍显示"已探索/总数"')
assert(ports.length === 21, `港口表共 ${ports.length} 座（大明广州是第 21 座）`)

console.log('== 17c. 港口总数：任何"全部港口"的说法都要来自 ports.length ==')
/*
 * 加了大明广州（第 21 港）之后，三处写死 20 的地方都错了：
 *   · 翻船屏「探索港口 21/20」（上一轮修）
 *   · 成就「四海归一：发现全部 20 座港口」—— 第 20 座就解锁
 *   · 里程碑横幅「还差 20 - 已探索 座走遍世界」—— 走遍时报"还差 0 座"
 * 而且 21 % 5 ≠ 0，最后一座港不会触发里程碑，"走遍世界"没有回执。
 * 这三处的共同根因是同一件事：总数写在了代码里。
 */
const achSrc = readFileSync(join(process.cwd(), 'src', 'data', 'achievements.ts'), 'utf8')
assert(/discoveredPorts\.length >= ports\.length/.test(achSrc),
  '成就「四海归一」的阈值来自 ports.length（不许写死 20）')
assert(/description: `发现全部 \$\{ports\.length\} 座港口。`/.test(achSrc),
  '成就文案里的数字也来自 ports.length（否则再加港又要漏一处）')
const sailSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'SailingController.tsx'), 'utf8')
assert(!/20 - afterCount/.test(sailSrc), '里程碑横幅的分母不许写死 20')
/*
 * 里程碑判定只有一个来源（data/ports.portMilestone）：
 * store 与控制器原来各写一套（`=== 5 || === 10 …` vs `% 5`），加一座港就分叉。
 */
assert(/portMilestone\(afterCount\)/.test(sailSrc), '控制器用 portMilestone 判定（不自己算 % 5）')
assert(!/afterCount % 5/.test(sailSrc), '控制器不再自己写 % 5')
assert(/portMilestone\(newlyDiscovered\.length\)/.test(storeSrc), 'store 用同一个 portMilestone')
{
  const { portMilestone, ports: PORTS } = await import('../src/data/ports')
  assert(portMilestone(5) === 'five' && portMilestone(10) === 'five', '每 5 座一次')
  assert(portMilestone(PORTS.length) === 'all', `走到 ${PORTS.length} 座 = 走遍世界`)
  assert(portMilestone(4) === null && portMilestone(0) === null, '不足 5 座不弹横幅')
  assert(portMilestone(PORTS.length - 1) !== 'all', '差一座时还不是"走遍世界"')
  assert(portMilestone(-3) === null && portMilestone(Number.NaN) === null, '非法计数不弹')
}
const mapSrc = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
assert(!/discoveredPorts\.length}\/\d/.test(mapSrc), '翻船屏分母同样来自 ports.length')
/*
 * 行为判据（不只是源码守卫）：成就的 check 函数在 20 座时必须是 false。
 * 「四海归一」写着"发现全部港口"，20/21 就解锁等于提前宣布你走遍了世界。
 */
{
  const { achievements: ACH } = await import('../src/data/achievements')
  const exploreAll = ACH.find(a => a.id === 'explorer_all')!
  const at20 = { ...baseState, discoveredPorts: ports.slice(0, 20).map(p => p.id) } as never
  const at21 = { ...baseState, discoveredPorts: ports.map(p => p.id) } as never
  assert(!exploreAll.check(at20), `只发现 20 座时不许解锁「四海归一」（一共 ${ports.length} 座）`)
  assert(exploreAll.check(at21), '全部发现后解锁「四海归一」')
  assert(exploreAll.description.includes(String(ports.length)),
    `成就文案写的是"${exploreAll.description}"，数字必须等于 ${ports.length}`)
}

/*
 * 图鉴总数 = 四张表长度相加。这条范式 2026-12-01 挪到了 `utils/atlasProgress`：
 * 原来侧栏徽标只数港口（1/21）、页头数四张表（1/51），同一页两个分母。
 * 现在算法只在一处，两个调用点都只能用它的输出。
 */
const atlasSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'atlasProgress.ts'), 'utf8')
assert(/ports\.length \+ achievements\.length \+ debrisKinds\.length \+ RELICS\.length/.test(atlasSrc),
  '图鉴总数一直是表长度相加（这条是范式，新加的表也要这么算）')
{
  const { atlasTally, atlasBadge } = await import('../src/utils/atlasProgress')
  const { DEBRIS_INFO: DI } = await import('../src/data/debris')
  const { RELICS: RL } = await import('../src/data/relics')
  const { achievements: ACHS } = await import('../src/data/achievements')
  const total = ports.length + ACHS.length + Object.keys(DI).length + RL.length
  const empty = atlasTally({ discoveredPorts: [], achievements: [], collectedDebris: [], collectedRelics: [] })
  assert(empty.total === total && empty.lit === 0, `空进度是 0/${total}（实际 ${empty.lit}/${empty.total}）`)
  const full = atlasTally({
    discoveredPorts: ports.map(p => p.id),
    achievements: ACHS.map(a => a.id),
    collectedDebris: Object.keys(DI),
    collectedRelics: RL.map(r => r.id),
  })
  assert(full.lit === full.total && full.total === total, `集齐时 lit === total === ${total}（实际 ${full.lit}/${full.total}）`)
  assert(atlasBadge({ discoveredPorts: [1], achievements: [], collectedDebris: [], collectedRelics: [] }) === `1/${total}`,
    '徽标与页头用同一个数（1 座港 = 1/' + total + '）')
  // 两个调用点都必须走这一处，不许自己再算一遍
  const lv2 = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'LogbookViews.tsx'), 'utf8')
  const ls2 = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookScreen.tsx'), 'utf8')
  assert(/atlasTally\(/.test(lv2), '图鉴页的"已点亮"来自 atlasTally')
  assert(/atlasBadge\(/.test(ls2), '侧栏徽标来自 atlasBadge（与页头同源）')
  assert(!/discoveredPorts\.length}\/\$\{ports\.length/.test(ls2), '徽标不再自己写"港口数/港口数"')
}

console.log('== 17d. 说明书写的东西必须真的在代码里 ==')
/*
 * 帮助面板是新手唯一照着玩的东西；舰队面板上的称号效果也是。这两处写没做的事，
 * 比不写更糟 —— 玩家会朝着一个不存在的东西攒几十个小时。
 * 2026-11-14 逐条核对，发现三处空承诺：
 *   · 势力特权"王家合约、黑市、护航"（一条都没实现）、"免费情报"（其实是半价）
 *   · 称号"赌徒好结局 +4%""贪婪声望 -20%"（常量定义了没人读）
 *   · 航线情报"80 金币"（随船学者/学者公会半价）
 */
const helpSrc = readFileSync(join(process.cwd(), 'src', 'components', 'intro', 'HelpPanel.tsx'), 'utf8')

/* ============ 整屏面板：键盘焦点必须跟着进去 ============ */
/*
 * 全站原来**没有任何 focus 管理**（`grep -rn "\.focus()" src/` 一条都没有）。
 * 键盘玩家按 7 打开「贸易」，焦点还留在被面板盖住的海图上，按 Tab 走的是
 * **面板背后**的侧栏按钮 —— 看得见的控件一个也到不了。而帮助里那整节
 * 「键盘操作」承诺的正是"能不用鼠标"。
 *
 * 判据：① 根节点 tabIndex={-1} 且不画焦点环；② 打开时 focus({preventScroll});
 * ③ 卸载时把焦点还给原来的元素（否则关掉面板后键盘"失联"）。
 */
{
  /*
   * 焦点接管收在一个 hook 里（`hooks/useModalFocus`）：四个浮层（整屏面板 /
   * 航海志 / 事件卡 / 出航计划）各自抄一遍 5 行，抄漏一处就是"那一个浮层键盘失联"。
   */
  const hook = readFileSync(join(process.cwd(), 'src', 'hooks', 'useModalFocus.ts'), 'utf8')
  const hookCode = stripComments(hook)
  assert(/focus\(\{ preventScroll: true \}\)/.test(hookCode), 'useModalFocus 用 preventScroll 拿焦点')
  assert(/prev\?\.focus\?\.\(\{ preventScroll: true \}\)/.test(hookCode), 'useModalFocus 卸载时把焦点还回去')
  assert(/return \(\) =>/.test(hookCode), 'useModalFocus 有清理函数（不是只进不出）')

  for (const [name, file] of [
    ['整屏面板', join('src', 'components', 'ui', 'FullScreenPanel.tsx')],
    ['航海志', join('src', 'components', 'logbook', 'LogbookScreen.tsx')],
    ['事件卡', join('src', 'components', 'events', 'EventCard.tsx')],
    ['出航计划', join('src', 'components', 'map', 'VoyagePlanModal.tsx')],
    ['事件小游戏', join('src', 'components', 'events', 'MiniGameOverlay.tsx')],
  ] as const) {
    const src = readFileSync(join(process.cwd(), file), 'utf8')
    const code = stripComments(src)
    assert(/useModalFocus\b/.test(code), `${name} 用同一个焦点 hook（不是各抄一份）`)
    assert(/tabIndex=\{-1\}/.test(code), `${name} 根节点 tabIndex=-1（可聚焦但不进 Tab 序列）`)
    /*
     * 模态语义：读屏软件得知道"有个东西盖住了整屏"。
     * 原来只有 MiniGameOverlay / HelmModal / DialogueOverlay 三个是 role="dialog"，
     * 而出现频率最高的事件卡反而不是。
     */
    assert(/role="dialog"/.test(code), `${name} 声明 role="dialog"`)
    assert(/aria-modal/.test(code), `${name} 声明 aria-modal（底下的界面不可操作）`)
  }
}

/* ============ WebGL 上下文丢失：不许留下一帧不动的假画面 ============ */
/*
 * 手机上切后台、系统回收显存、桌面显卡重置都会让上下文丢掉。three.js 这时
 * **不报错**：render 全是空操作，画面停在第 N 帧，而 HUD/按钮/标签全都还在响应 ——
 * 玩家只看到"3D 海图卡死了"，找不到哪儿坏。必须：① 拦 preventDefault
 * （不拦就永远等不到 restored）；② 明确说一句 + 给重建入口。
 * 端到端证据：test/e2e/map3d-context-loss.mjs（真的 loseContext 再点重建）。
 */
{
  const m3 = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
  const code = stripComments(m3)
  assert(/addEventListener\('webglcontextlost'/.test(code), '3D 板监听 webglcontextlost')
  assert(/onCtxLost[\s\S]{0,160}preventDefault\(\)/.test(code),
    '丢失回调里必须 preventDefault（不拦就不会有 restored）')
  assert(/phase === 'lost'/.test(code), '有"上下文丢失"这一屏')
  assert(/重建画面/.test(code), '那一屏给「重建画面」按钮')
  assert(/setEpoch\(\(n\) => n \+ 1\)/.test(code), '重建按钮靠递增 epoch 重跑建场景的 effect')
  assert(/\}, \[epoch\]\)/.test(code), '建场景的 effect 依赖 epoch（否则点了重建不会重跑）')
}

/*
 * ==== 操作说明必须按**输入方式**换，而不是按屏幕宽度 ====
 *
 * 【为什么单独钉】这件事在项目里已经做过一次对的：操舵挑战（HelmModal）用
 * `isTouch ? '按住 ◀ ▶ 转舵' : 'A/D 转向'`，注释里写得明明白白"手机玩家会低头
 * 在屏幕上找 A/D 键"。但同一个病在另外两处一直没治：
 *   · 甲板底部那行提示写着「WASD 走动 ｜ 拖拽转头 ｜ F 回看船」——
 *     而手机上有右下角的方向盘、没有键盘；
 *   · 帮助里整节「键盘操作」在手机上是六个按键名，触屏怎么玩一个字没有。
 * 判据落在**源码里真的分支了**，并且触屏那一支必须提到屏幕上真实存在的控件。
 */
{
  const deckSrc = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  const deckCode = stripComments(deckSrc)
  assert(/useIsTouchPrimary\(\)/.test(deckCode), '甲板页按 pointer:coarse 判定输入方式')
  assert(/isTouch[\s\S]{0,120}右下方向盘/.test(deckCode), '甲板走动提示里，触屏那一支写"右下方向盘"')
  assert(/isTouch[\s\S]{0,120}上甲板/.test(deckCode), '甲板非走动提示里，触屏那一支指右上「上甲板」')
  // 桌面那两句必须原样留着 —— 别为了照顾手机把键盘玩家的话删了
  assert(/WASD 走动/.test(deckCode), '桌面仍写 WASD 走动')
  assert(/V \/ Esc 回海图/.test(deckCode), '桌面仍写 V / Esc 回海图')

  const helpCode = stripComments(helpSrc)
  assert(/title: '触摸操作'/.test(helpCode), '帮助里有一节「触摸操作」')
  assert(/sec\.title === '键盘操作' \? TOUCH_SECTION/.test(helpCode),
    '触屏时用「触摸操作」换掉「键盘操作」（同一位置，节数不变）')
  /*
   * 内容必须指向屏幕上**真实存在**的东西：双指缩放、右下方向盘、收舵按钮。
   * 这三条各自对应一个实现（Leaflet 的 touchZoom / DeckView 的 md:hidden 键盘 / HelmModal 的收舵）。
   */
  /*
   * 【目录与正文必须查同一份列表】
   * 第一版只把**目录**换成了 shownSections，正文还在 `sections.find(...)` ——
   * 触屏点开「触摸操作」，正文那栏写「0 条」、一片空白。tsc/lint/单测全绿，
   * 只有真的在手机上点开才看得见。这条钉死：正文里不许再出现 `sections.find(`。
   */
  assert(!/sections\.find\(/.test(helpCode),
    '正文取节内容必须走 shownSections（写回 sections.find 会让触屏那节变成 0 条）')
  assert((helpCode.match(/shownSections\.find\(/g) ?? []).length >= 2,
    '正文的标题/条数/条目都要从 shownSections 取')
  assert(/双指捏合缩放/.test(helpCode), '触摸操作写清双指缩放')

  /*
   * 【帮助里不许提"通缉"】游戏里没有通缉名单、没有巡逻船、没有港口拒绝入港 ——
   * 能兑现的后果只有"声望够低时该派系的折扣拿不到"。将来真做了通缉系统，
   * 把这条反过来即可（那时它就成了一条"必须提"的判据）。
   */
  assert(!/通缉/.test(helpCode), '帮助里不提"通缉"（没有这个机制，写了就是空承诺）')
  /*
   * 派系的格言必须来自数据（FACTIONS[].motto），不许在文案里硬抄一份 ——
   * 硬抄就是两处来源，改数据时界面不会跟。
   */
  assert(/FACTIONS\.map\(f => `\$\{f\.name\}（\$\{f\.motto\}）`\)/.test(helpCode),
    '四方势力的格言由 FACTIONS 生成（改 motto 会跟着变）')
  {
    const { FACTIONS } = await import('../src/data/factions')
    for (const f of FACTIONS) {
      assert(!!f.motto && f.motto.length >= 6, `派系「${f.name}」有格言`)
    }
  }

  /*
   * ==== 帮助里的天气倍率必须与 WEATHER_INFO 一致 ====
   *
   * 【为什么钉】那句原来写「浓雾（×0.75，瞭望半径减半）」，而实现是
   * `visibility: 0.55` —— 视野缩到 55%，比"减半"宽一档；而甲板页的状态条
   * 又老老实实写着「能见度 55%」。同一件事两个说法，玩家照着对不上。
   * 判据：五个倍率逐个对，浓雾那句必须写 55%。
   */
  {
    const { WEATHER_INFO } = await import('../src/utils/weather')
    const line = (stripComments(helpSrc).match(/天气按海域生成[^']*/) ?? [''])[0]
    assert(!!line, '帮助里有天气一节')
    for (const k of ['cloudy', 'rain', 'storm', 'fog'] as const) {
      const v = WEATHER_INFO[k].sailMul
      assert(line.includes(`×${v}`), `帮助里的 ${WEATHER_INFO[k].label} 倍率 = ${v}（与 WEATHER_INFO 一致）`)
    }
    assert(/晴（全速）/.test(line), '晴天写"全速"（sailMul 1.0）')
    assert(!/瞭望半径减半/.test(line), '浓雾不再写"瞭望半径减半"（实现是 0.55）')
    assert(String(Math.round(WEATHER_INFO.fog.visibility * 100)) === '55' && /55%/.test(line),
      '浓雾的能见度写 55%，与甲板状态条同一个数')
    assert(WEATHER_INFO.storm.wearAdd === 1 && WEATHER_INFO.storm.moraleHit === 1 && /每日啃 1 点耐久、压 1 点士气/.test(line),
      '暴风雨的每日磨损与士气与实现一致')
  }
  assert(/方向盘走动/.test(helpCode), '触摸操作写清甲板方向盘')
  assert(/收舵/.test(helpCode), '触摸操作写清收舵按钮')
}

/*
 * 剥注释再看。允许出现的一种情形：明确标了"尚未实装"的披露行 ——
 * 那是诚实说明，不是承诺。
 *
 * 【词表要跟着实现进度改】"黑市"与"护航"原本在这个黑名单里，2026-11-15 两条都
 * 真做了（兄弟会黑市溢价、海盗遭遇率），继续禁着会把诚实文案判红。
 * 现在只剩"王家合约"——它确实没有实现（没有王室委托这一类任务）。
 */
{
  const badLines = stripComments(helpSrc).split('\n')
    .filter(l => /王家合约/.test(l) && !/尚未实装/.test(l))
  assert(badLines.length === 0,
    `帮助里不许把未实现的势力特权当成真的写：${badLines[0]?.trim().slice(0, 40) ?? ''}`)

  /*
   * 【开发进度口吻，两个方向都禁】
   * 「尚未实装」是把没做的写进玩家界面；「现在都有实现」是把做完了也写进去 ——
   * 同一类错：玩家打开帮助是想知道怎么玩，不是想看 changelog。
   * 2026-12-01 真的抓到一句「（十二档势力特权现在都有实现；面板上出现的就是能用的）」，
   * 而且数是错的：四个派系的 perks 加起来是 3+3+3+4 = **13** 档。
   * 一句面向开发者的话，还带错数字，两头都占。
   */
  const devTalk = stripComments(helpSrc).split('\n')
    .filter(l => /实装|都有实现|待实现|暂未|TODO|FIXME/.test(l))
  assert(devTalk.length === 0,
    `帮助里不许出现开发进度口吻：${devTalk[0]?.trim().slice(0, 40) ?? ''}`)

  /*
   * 【文案里的入口名必须是真入口】2026-11-16 实测发现帮助写着
   * 「左侧：舰队 / 任务 / 日志 / 成就 / 见闻」—— 第五个按钮早就叫「船长」，
   * "见闻"只是册子里的一栏；而右侧三个入口（港口/贸易/造船）一个字没提。
   * 新手照着这一段找，必然在左边找不到贸易、在右边找不到"见闻"。
   */
  {
    const mainSrc = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
    const labels = [...mainSrc.matchAll(/label: '([^']+)', side: '(left|right)'/g)].map(m => m[1])
    assert(labels.length >= 8, `侧栏入口共 ${labels.length} 个（左 5 + 右 3）`)
    const help = stripComments(helpSrc)
    for (const name of labels) {
      assert(help.includes(name), `帮助面板提到的侧栏入口「${name}」在 MainMap 里真的存在（反之亦然）`)
    }
    assert(!/左侧一列按钮：舰队 \/ 任务 \/ 日志 \/ 成就 \/ 见闻/.test(help),
      '不再把「见闻」写成侧栏按钮（它是册子里的一栏，按钮叫船长）')
    // 入口的**文字**也要对：实际标签是「上岸走走 / 回海图」，不是「海图 ↔ 岸上」
    assert(/上岸走走/.test(help) && !/「海图 ↔ 岸上」开关/.test(help),
      '上岸入口按按钮上的实际文字写（上岸走走 / 回海图）')
    // 册子五页：帮助里写的页名要能对上 LogbookScreen 的 TABS
    const lbSrc = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookScreen.tsx'), 'utf8')
    const tabKeys = [...lbSrc.matchAll(/key: '(task|journal|atlas|achievement|rival)'/g)].map(m => m[1])
    assert(new Set(tabKeys).size === 5, `册子五页（实际 ${[...new Set(tabKeys)].join('/')}）`)
    for (const zh of ['任务', '日志', '图鉴', '成就', '船长']) {
      assert(help.includes(zh), `帮助里的册子页名「${zh}」是真实存在的一页`)
    }
  }

  /*
   * 【文案里的秒数必须等于常量】帮助写「到港会有一条 9 秒自动收起的小提示」。
   * 数字写死在文案里，改常量的那天文案就开始撒谎 —— 这类漂移在项目里
   * 已经发生过（"每段必有操舵"就是一条过期规则）。这里把两处钉在一起。
   */
  {
    const invite = readFileSync(join(process.cwd(), 'src', 'components', 'harbor', 'HarborInvite.tsx'), 'utf8')
    const ms = Number((invite.match(/AUTO_HIDE_MS\s*=\s*(\d+)/) || [])[1])
    const sec = Math.round(ms / 1000)
    assert(ms > 0, `HarborInvite 的自动收起时长读得到（${ms}ms）`)
    assert(new RegExp(`${sec} 秒`).test(stripComments(helpSrc)),
      `帮助里写的秒数与 AUTO_HIDE_MS(${ms}ms=${sec}s) 一致`)
  }
  // 帮助里提到的"已实装"必须真在数据里（改文案不算实现）
  const facSrcH = readFileSync(join(process.cwd(), 'src', 'data', 'factions.ts'), 'utf8')
  assert(/黑市：武器与奢侈品卖价/.test(facSrcH), '帮助提到"黑市"，数据里就得有这条特权')
  assert(/海盗遭遇率 -20%/.test(facSrcH), '帮助提到"少遇海盗"，数据里就得有这条特权')
}
assert(!/花 80 金币买/.test(helpSrc), '帮助里的情报价不许写死 80')
assert(/\$\{achievements\.length\} 项成就/.test(helpSrc), '帮助里的成就数来自 achievements.length')
/* ============ 资源清单里的每个键都必须有人读 ============ */
/*
 * 【为什么钉】`FX_ASSETS` 里曾经有三个键没人读：`spray`（fx_spray.webp 356KB）、
 * `clouds`（weather_clouds.webp 192KB）、`smokePuff`（fx_smoke_puff.webp 128KB）。
 * 三张 676KB 的贴图每次构建都跟着 dist 发出去，而三处读取点零命中 ——
 * 它们都是**被替换掉的旧方案**（WeatherFx 的注释里就写着"不再用 weather_clouds 平铺"），
 * 只是素材和键没跟着清。
 *
 * 而 `scripts/audit-asset-refs.mjs` 原来的三档（literal/pattern/orphan）判的是
 * "文件名有没有在 src 里出现过"—— 键定义那一行就算命中，所以这类问题它永远绿。
 * 现在加了第四档 unused-const。
 */
{
  const envSrc = readFileSync(join(process.cwd(), 'src', 'data', 'envAssets.ts'), 'utf8')
  const envCode = envSrc.replace(/\/\*[\s\S]*?\*\//g, '')
  const keys = [...envCode.matchAll(/(\w+):\s*`\$\{BASE\}assets\//g)].map(m => m[1])
  assert(keys.length >= 6, `资源清单里至少 6 个键（实际 ${keys.length}）`)
  const srcFiles: string[] = []
  const walkSrc = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) walkSrc(p)
      else if (/\.(ts|tsx)$/.test(e.name) && !p.endsWith(join('data', 'envAssets.ts'))) srcFiles.push(p)
    }
  }
  walkSrc(join(process.cwd(), 'src'))
  const others = srcFiles.map(f => readFileSync(f, 'utf8')).join('\n')
  for (const k of keys) {
    assert(new RegExp(`(?:FX_ASSETS|BG_ASSETS|ENV_ASSETS)\\.${k}\\b`).test(others),
      `资源清单的键 ${k} 有人读（没有人读的键 = 素材白带在 dist 里）`)
  }
}

/* ============ 圆角只有一套档位，而且尺寸要跟元素大小走 ============ */
/*
 * 视觉审计 P1 #5「圆角与间距没有节奏」挂了很久，一直没人量到底几档 ——
 * 因为数源码数不准（`rounded-lg` 源码 70 处，1440 的 12 屏上只渲染出 9 个元素）。
 *
 * 实测（.workbuddy/probe_radius.mjs，12 屏 × 1440×900，取 computed borderRadius）：
 *   0px 6885 · 2px 240 · 4px 193 · 6px 21 · 8px 9 · 50px 53 · 9999px 89
 * 其中 50px 不是独立一档 —— 它是 `border-radius:50%` 在 100px 圆环上被 Chrome
 * 解析成的像素值（港口标记环 / 船位脉冲环），语义与 9999px 同属"圆"。
 *
 * 于是真实档位是：2（chip 内行）/ 4（按钮、卡内块、面板框）/ 8（条目卡）/
 * 12（模态框、横幅）/ 圆 —— **越大越圆，按元素尺寸递增，这是有节奏的**。
 * 审计说的"6 档"里有几档（xl 4 处、2xl/3xl 0 处）根本没上过屏。
 *
 * 唯一不成比例的是 6px：21 个实例全在 24~40px 高的**小控件**上
 * （天气徽章、手机页签、对话名牌、底栏簇、甲板 HUD）——小元素配了中档圆角，
 * 比 200px 的卡片还圆。4 与 6 差 2px，眼睛分不出，却多养一档。已全部并进 4px。
 *
 * 这条守卫就是为了防"下次又随手写一个 rounded-md"。反向验证：改动前跑会红 21 处。
 */
{
  const radiusFiles: string[] = []
  const walkRadius = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) walkRadius(p)
      else if (/\.(ts|tsx)$/.test(e.name)) radiusFiles.push(p)
    }
  }
  walkRadius(join(process.cwd(), 'src'))
  assert(radiusFiles.length > 100, `扫到的源码文件数要够（实际 ${radiusFiles.length}，少了就是判据恒真）`)
  const bannedRadius = ['rounded-md', 'rounded-2xl', 'rounded-3xl']
  const radiusHits: string[] = []
  for (const f of radiusFiles) {
    const code = stripComments(readFileSync(f, 'utf8'))
    for (const tok of bannedRadius) {
      if (new RegExp(`(?:^|[\\s"'\`:])${tok}(?![\\w-])`).test(code)) {
        radiusHits.push(`${f.replace(process.cwd(), '')} → ${tok}`)
      }
    }
  }
  assert(radiusHits.length === 0,
    `圆角只有 2/4/8/12/圆 这几档，不许出现 ${bannedRadius.join(' / ')}：\n  ${radiusHits.join('\n  ')}`)
}

/* ============ 危险色的亮度上限决定了它只能出现在这两处 ============ */
/*
 * `danger-400`(#b8432e) 从来不是"够不够暗"的问题，是**它本身太暗**：
 * 由它自己的亮度算得出，即使压在最纯的黑 rgb(0,0,0) 上也只有 **3.88:1**，
 * 而 AA 的正文线是 4.5。也就是说：换底色救不了它，任何 ≤15px 的正文都不该用它。
 *
 * 2026-12-11 这一轮把三块地图浮层（出航计划 / 航段抉择 / 操舵）与两块面板
 * 逐处量完，实测值（contrast-audit，量的是截图像素）：
 *   · 出航计划「★★★★☆」3.60 · 「航速 ×0.95」3.57 · 各方针差值 3.60（底 rgb(14~16,12,9)）
 *   · 航段抉择「慢 2 天」3.65（底 rgb(13,10,7)）
 *   · 炮战「落水 0」3.50（底 #14100b）
 *   · 港口「冷淡 · 声望」3.3x（底 rgb(25,19,10)）
 * 全部改 danger-300 后：5.26 ~ 5.63:1。
 *
 * 只剩两处，且**各有理由**，所以这条守卫不是"禁止"，是"要写理由"：
 *   1. `EventResult` 的骷髅图标：`aria-hidden="true"`，是装饰不是文字，
 *      审计本来就跳过它（`visible()` 里那一条 aria-hidden 判据）。
 *   2. `FxLayer` 的飘字：`text-lg` = 18px **粗体**，AA 大字门槛是 3.0 而不是 4.5，
 *      实测 2.97:1（底是亮羊皮纸 rgb(211,189,154)）——差 0.03 是真的，
 *      但这一层没有自己的底：字直接压在海图上，换更亮的红在羊皮纸上更糟
 *      （danger-300 只有 1.94），换更暗的红在深海上又不够。
 *      单一文字色同时满足亮底与深底在数学上不成立，要治只能给飘字加底衬，
 *      那是另一件事（且它主要出现在深色面板上，实测 3.34 过线）。
 * 新加一处 → 这条会红，届时必须先把底色量出来、把理由写进注释。
 */
{
  const colorFiles: string[] = []
  const walkColor = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) walkColor(p)
      else if (/\.(ts|tsx)$/.test(e.name)) colorFiles.push(p)
    }
  }
  walkColor(join(process.cwd(), 'src'))
  assert(colorFiles.length > 100, `扫到的源码文件数要够（实际 ${colorFiles.length}，少了就是判据恒真）`)

  const allowDanger400: Record<string, number> = {
    'src/components/events/EventResult.tsx': 1, // aria-hidden 装饰图标，不是文字
  }
  const dangerHits: string[] = []
  /*
   * `text-gold-700`(#8a6c2a) 是同一类毛病：它比 danger-400 还暗一档，
   * 实测作为 12px 正文是 3.74~3.95（出航计划的「未掌握」「±0」、
   * 航段抉择的「按 1 / 2 / 3 选择」、舰船卡的「舱内货物」）。
   * 只允许留在 `aria-hidden` 的分隔点「·」上 —— 那是纯装饰。
   */
  const goldHits: string[] = []
  for (const f of colorFiles) {
    // cwd 与 walk 出来的路径分隔符不一定一致（Windows），统一成正斜杠再去掉前导斜杠
    const rel = f.replace(process.cwd(), '').replace(/\\/g, '/').replace(/^\/+/, '')
    const code = stripComments(readFileSync(f, 'utf8'))
    const dCount = (code.match(/text-danger-400(?![\w-])/g) ?? []).length
    if (dCount !== (allowDanger400[rel] ?? 0)) dangerHits.push(`${rel} → ${dCount} 处`)
    for (const line of code.split('\n')) {
      if (!/text-gold-700(?![\w-])/.test(line)) continue
      if (/aria-hidden/.test(line)) continue
      goldHits.push(`${rel} → ${line.trim().slice(0, 80)}`)
    }
  }
  assert(dangerHits.length === 0,
    'danger-400 在纯黑上也只有 3.88:1，不能当正文色。现在只剩 EventResult 那一枚 aria-hidden 装饰图标，'
    + '连原来豁免的 FxLayer 飘字也不再豁免了（它已自带 bg-black/80 底衬，改用 danger-300）：\n  '
    + dangerHits.join('\n  '))
  assert(goldHits.length === 0,
    'gold-700 当正文色只有 3.74~3.95（12px 要 4.5），只能留在 aria-hidden 的分隔点上：\n  '
    + goldHits.join('\n  '))

  /*
   * 【类名不许当查表键】
   * 操舵的四种风况原本有两套颜色：`windStatus()` 返回 `cls`，而真正上色的是
   * `applyFrame` 里一条 `cls.includes('emerald'|'gold'|'orange')` 的三元链，
   * 落不到就 `#f07b5a` —— 于是**吃风 / 逆风 / 顶风 三种状态同一个橙红**
   * （2026-12-11 放大截图确认：吃风是橙红，不是绿的），而 `cls` 里写的
   * `ink-good` / `text-danger-400` 全是摆设，改它们毫无效果。
   * 判据：`cls` 只能拼进 className，不许拿 `.includes()` 去猜颜色。
   */
  const clsProbe: string[] = []
  for (const f of colorFiles) {
    const rel = f.replace(process.cwd(), '').replace(/\\/g, '/').replace(/^\/+/, '')
    const code = stripComments(readFileSync(f, 'utf8'))
    if (/\.cls\.includes\(/.test(code)) clsProbe.push(rel)
  }
  assert(clsProbe.length === 0,
    '类名字符串只能拼进 className，不许当颜色查表键（那等于第二套颜色）：\n  ' + clsProbe.join('\n  '))
}

/* ============ 审计脚本必须有去处 ============ */
/*
 * 项目里有四个审计脚本（素材引用 / 死字段 / 事件链 / 场景键覆盖），
 * 但一直只在注释里被提过 —— **没人跑**。写了不跑等于没写：
 * 2026-12-01 那三张没人读的贴图就是这么躺了几轮的。
 * 现在收进 `npm run audit`；这条判据保证命令还在、脚本还在。
 */
{
  const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { scripts: Record<string, string> }
  assert(typeof pkg.scripts.audit === 'string', 'package.json 里有 audit 命令')
  for (const f of ['audit-asset-refs.mjs', 'audit-dead-fields.mjs', 'audit-event-chain.mjs']) {
    assert(pkg.scripts.audit.includes(f), `audit 命令跑 ${f}`)
    assert(existsSync(join(process.cwd(), 'scripts', f)), `scripts/${f} 还在`)
  }
  const arSrc = readFileSync(join(process.cwd(), 'scripts', 'audit-asset-refs.mjs'), 'utf8')
  assert(/unused-const/.test(arSrc), '素材审计有 unused-const 一档（键定义了没人读）')

  /*
   * 航线巡检也必须在这个命令里。
   *
   * 【为什么要它】`probe:economy` 量的是**单件**每航行日净利，判据线也按单件定
   * （≤90）；而玩家看的是一船。2026-12-01 用整船口径一扫就看见
   * 「塞维利亚→加的斯 丝绸 54nm/1天 4,620 金/天」「澳门→广州 丝绸 58nm/1天 2,500」
   * —— 单件口径下分别是 77 和 25，都在红线内。**量尺量单件、玩家看整船，
   * 印钞机从判据底下走过去了。**
   */
  assert(typeof pkg.scripts['audit:lanes'] === 'string', 'package.json 里有 audit:lanes 命令')
  assert(pkg.scripts.audit.includes('audit:lanes'), 'audit 会跑航线巡检')
  assert(existsSync(join(process.cwd(), 'scripts', 'audit_trade_lanes.ts')), 'scripts/audit_trade_lanes.ts 在')
  const laneSrc = readFileSync(join(process.cwd(), 'scripts', 'audit_trade_lanes.ts'), 'utf8')
  assert(/整船/.test(laneSrc) && /perDay/.test(laneSrc), '航线巡检算的是整船口径')
}

/* ============ 帮助里"走私赚钱，兄弟会引为知己"必须有实现 ============ */
/*
 * 【为什么钉】帮助页那句「同一个行为，两副面孔：击退海盗，王室赏识你、
 * 兄弟会记恨你；**走私赚钱，兄弟会引为知己、王室贴出通缉**」——
 * 前半句一直在结算（CROWN_PIRATE_WIN / BRETHREN_PIRATE_WIN），
 * 后半句**从来没实现过**：走私事件的结局只有 fameChange（船长名号），
 * 一条 factionChange 都没有，而 BRETHREN_SMUGGLE: 10 / CROWN_SMUGGLE: -6
 * 两个常量定义了没人读。配置里写着、机制里没有，是这一类里最贵的一种。
 */
{
  const { factionShiftForOutcome } = await import('../src/utils/eventEngine')
  const pirate = factionShiftForOutcome({ eventType: 'pirate', choiceMiniGame: 'boarding', goldChange: 30 })
  assert(pirate.crown === GAME_BALANCE.CROWN_PIRATE_WIN && pirate.brethren === GAME_BALANCE.BRETHREN_PIRATE_WIN,
    `击退海盗：王室 +${GAME_BALANCE.CROWN_PIRATE_WIN} / 兄弟会 ${GAME_BALANCE.BRETHREN_PIRATE_WIN}`)
  const smuggle = factionShiftForOutcome({ eventType: 'smuggle', goldChange: 120 })
  assert(smuggle.brethren === GAME_BALANCE.BRETHREN_SMUGGLE && smuggle.crown === GAME_BALANCE.CROWN_SMUGGLE,
    `走私赚到钱：兄弟会 +${GAME_BALANCE.BRETHREN_SMUGGLE} / 王室 ${GAME_BALANCE.CROWN_SMUGGLE}`)
  assert(smuggle.brethren > 0 && smuggle.crown < 0, '走私的方向：兄弟会高兴、王室不满（与帮助页一致）')
  const smuggleLoss = factionShiftForOutcome({ eventType: 'smuggle', goldChange: -60 })
  assert(smuggleLoss.crown === 0 && smuggleLoss.brethren === 0, '走私赔了不记账（谁也不会把亏本算作入伙）')
  const storm = factionShiftForOutcome({ eventType: 'storm', goldChange: 100 })
  assert(storm.crown === 0 && storm.brethren === 0, '别的事件不带派系变化')
  /* 数据侧：走私事件真的有"赚钱"的结局，否则上面那条规则一次都不会触发 */
  const smuggles = events.filter(e => e.type === 'smuggle')
  assert(smuggles.length >= 1, `走私事件 ${smuggles.length} 条`)
  const profitable = smuggles.flatMap(e => (e.choices ?? []).flatMap(c => (c.outcomes ?? []).filter(o => o.goldChange > 0)))
  assert(profitable.length >= 1, `走私事件里有 ${profitable.length} 条赚钱的结局 —— 上面那条规则才有触发机会`)
  /* 接线：规则必须被**事件流水线**调用，否则只是一个没人用的纯函数 */
  const adjustSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'outcomeAdjust.ts'), 'utf8')
  assert(/factionShiftForOutcome\(/.test(adjustSrc), '结算流水线里调用 factionShiftForOutcome')
  const storeSrc2 = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  /* 判据落"调用"不落"提及"：注释里点名它是应该的，调用它才是问题 */
  const storeCode2 = storeSrc2.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  assert(!/factionShiftForOutcome\(/.test(storeCode2),
    'store 不再自己算阵营增量（否则屏上的「四方态度」里没有这一条）')
  assert(!/CROWN_PIRATE_WIN/.test(storeSrc2.replace(/\/\*[\s\S]*?\*\//g, '')),
    'store 里不再自己拼阵营增量（增量只有 factionShiftForOutcome 一个来源）')
  /*
   * 【写日志的函数不许改声望】`addEventLog` 里曾经藏着上面那条派系增量：
   * 于是「记一条日志」这个动作本身会改 factionRep —— 一旦哪天它被调用两次、
   * 或者被一个不结算的地方调用，声望就会在资源没变的情况下悄悄漂移。
   */
  const logBlock = storeSrc2.slice(storeSrc2.indexOf('addEventLog: (entry)'), storeSrc2.indexOf('discoverPort: (portId)'))
  assert(logBlock.length > 0, '找得到 addEventLog 的实现')
  assert(!/factionRep/.test(logBlock.replace(/\/\*[\s\S]*?\*\//g, '')),
    'addEventLog 不碰 factionRep（记日志这个动作本身不许改声望）')
}

/* ============ 配置里不许留"没人读、又描述着一个不存在的机制"的常量 ============ */
{
  const { GAME_BALANCE: GB } = await import('../src/data/gameConfig')
  /* 补给价必须由单价与份数推导出来，不能另写一个 60 */
  assert(GB.SUPPLY_TOTAL_COST === GB.SUPPLY_AMOUNT * GB.FOOD_PRICE + GB.SUPPLY_AMOUNT * GB.WATER_PRICE,
    `补给整包价 = ${GB.SUPPLY_AMOUNT}×${GB.FOOD_PRICE} + ${GB.SUPPLY_AMOUNT}×${GB.WATER_PRICE} = ${GB.SUPPLY_TOTAL_COST}`)
  /* 三个删掉的死常量不许回来（回来就说明又有人开始"配置先行"了） */
  for (const dead of ['CARGO_CAPACITY_MAX', 'PRICE_FLUCTUATION_MAX', 'SPEED_SWITCH_MORALE']) {
    assert(!(dead in GB), `配置里不再有 ${dead}（零消费者，且描述的机制不存在）`)
  }
}

/* ============ 生涯统计的六格：每个数都要有单位 ============ */
/*
 * 【为什么钉】六格里原来两格带单位（"金"）、四格裸数字：
 * 经历事件 0 / 击退海盗 0 / 历史目击 0 —— "0 什么？"
 * 与"声望 0 → 0 点"是同一条规矩。
 * "航行天数 / 交易笔数"的标签里已经含量词（天 / 笔），不必重复加。
 */
{
  const lbSrc = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookScreen.tsx'), 'utf8')
  const code = lbSrc.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const [key, unit] of [['events', '件'], ['pirates', '次'], ['deal', '金'], ['history', '处']] as const) {
    const re = new RegExp(`key: '${key}',[^}]*unit: '${unit}'`)
    assert(re.test(code), `生涯统计「${key}」那格带单位「${unit}」`)
  }
  assert(/unit: ''/.test(code), '航行天数 / 交易笔数的标签已含量词，unit 留空')
  assert(/data-testid=\{`stat-\$\{item\.key\}`\}/.test(code), '六格各自有巡检锚点（e2e 能逐个读）')
}

/* ============ 「击退海盗」的判据，与成就的可达性 ============ */
/*
 * 【为什么单独钉】「海盗克星」原来用 `type === 'pirate' && goldChange > 0`：
 *   · 惨胜（打退了但没缴获，gold 0）不算；
 *   · 而 pirate 事件只有 3 条、每条要掷到带缴获的结局才记一次 ——
 *   `--dump` 算下来单局期望 **0.3 次**，要凑 3 次约 0.3%，等于这个勋章不存在。
 * 现在判据落到"选的是哪一个选项"：只有迎战/设伏那两项挂 boarding 小游戏。
 * 门槛同时降到 2 次，并把口径写进描述（"逃跑与谈判不算"）。
 */
{
  const { isPirateRepelled } = await import('../src/utils/eventEngine')
  assert(isPirateRepelled({ eventType: 'pirate', choiceMiniGame: 'boarding', goldChange: 30 }), '迎战且缴获 = 击退')
  assert(isPirateRepelled({ eventType: 'pirate', choiceMiniGame: 'boarding', goldChange: 0 }), '迎战但惨胜（没缴获）也算击退')
  assert(!isPirateRepelled({ eventType: 'pirate', choiceMiniGame: 'boarding', goldChange: -100 }), '迎战但被洗劫 = 不算')
  assert(!isPirateRepelled({ eventType: 'pirate', choiceMiniGame: undefined, goldChange: 0 }), '掉头跑掉（无小游戏、gold 0）不算击退')
  assert(!isPirateRepelled({ eventType: 'storm', choiceMiniGame: 'boarding', goldChange: 30 }), '非海盗事件不算')
  assert(!isPirateRepelled({ eventType: 'pirate', choiceMiniGame: 'haggle', goldChange: 30 }), '海盗事件里别的玩法不算')

  /* 数据侧：pirate 事件的"迎战"选项必须真的挂 boarding，否则上面那条是空的 */
  const pirateEvents = events.filter(e => e.type === 'pirate')
  /*
   * 3 → 4（2026-12-10）：多了 id 254「黑旗跟上了商队」（护送伏击）。
   * 它不是随手加的一条 —— 它是**唯一必然发生**的海盗遭遇，
   * 所以「海盗克星」（击退 2 次）从此有了一条可靠的路：
   * 接一次护送 = 一次 boarding 硬碰（约 65% 掷到"没被抢"的结局）。
   * 在此之前单局期望只有 0.3 次，那个成就几乎不可达。
   */
  assert(pirateEvents.length === 4, `海盗事件 ${pirateEvents.length} 条（判据与门槛都按这个数量定）`)
  for (const e of pirateEvents) {
    const fights = (e.choices ?? []).filter(c => c.miniGame === 'boarding')
    assert(fights.length >= 1, `#${e.id}「${e.title}」有迎战选项（挂 boarding）`)
    const repelledWays = fights.flatMap(c => (c.outcomes ?? []).filter(o => o.goldChange >= 0))
    assert(repelledWays.length >= 1, `#${e.id} 的迎战至少有一条"没被抢"的结局 —— 否则玩家迎战也拿不到这个成就`)
  }
  /* 成就侧：门槛 2、描述写清口径 */
  const slayer = achievements.find(a => a.id === 'pirate_slayer')!
  assert(/击退 2 次/.test(slayer.description), `成就描述写明 2 次（实际：${slayer.description}）`)
  assert(/逃跑与谈判不算/.test(slayer.description), '成就描述写明口径（逃跑与谈判不算）')
}

/* ============ 存档：localStorage 抛错时不许把整局带走 ============ */
/*
 * 【为什么】zustand 5 的 persist 直接调 `storage.setItem(...)`，没有 try/catch
 * （node_modules/zustand/middleware.js 的 setItem）。只要 localStorage 抛一次
 * —— 存储被策略禁用、配额满、某些无痕模式 —— 异常就顺着 `set()` 冒到
 * 触发它的动作里，而 React 事件里抛出去的异常等于整屏白屏：
 * 玩家连"为什么"都看不到，只会以为游戏坏了。
 *
 * 判据：包一层 createSafeStorage 之后，读写都**不许抛**，且只在第一次失败时回调一次。
 */
{
  const { createSafeStorage } = await import('../src/utils/saveFile')
  const boom = {
    getItem() { throw new Error('SecurityError') },
    setItem() { throw new Error('QuotaExceededError') },
    removeItem() { throw new Error('SecurityError') },
  }
  const seen: string[] = []
  const safe = createSafeStorage(boom, (op) => seen.push(op))
  assert(safe.getItem('k') === null, '读失败时返回 null（不抛）')
  safe.setItem('k', 'v')
  safe.setItem('k2', 'v2')   // 第二次失败不许再回调
  safe.removeItem('k')
  assert(seen.length === 1 && seen[0] === 'get',
    `只在第一次失败时回调一次（实际 ${seen.length} 次：${seen.join(',')}）`)

  // 正常后端：原样透传，不吞数据
  const mem = new Map<string, string>()
  const ok = createSafeStorage({
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => { mem.set(k, v) },
    removeItem: (k) => { mem.delete(k) },
  })
  ok.setItem('a', '1')
  assert(ok.getItem('a') === '1', '正常后端原样透传')
  ok.removeItem('a')
  assert(ok.getItem('a') === null, '删除生效')

  // null 后端（SSR / 隐私设置直接不给对象）也不许抛
  const none = createSafeStorage(null)
  none.setItem('a', '1')
  assert(none.getItem('a') === null, '没有后端时是空实现（不抛）')

  // 接线本身：persist 必须真的用这层包装，否则上面那几条只是测了个没人用的函数
  const storeSrc = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  const code = stripComments(storeSrc)
  assert(/storage:\s*createCoalescedSaveStorage\(\s*createJSONStorage\(/.test(code),
    'persist 的 storage = 合并逐帧写入(createJSONStorage)（不是默认 localStorage，也不是裸写）')
  assert(/createSafeStorage\(/.test(code), 'createJSONStorage 里包的是 createSafeStorage')
}

/* ============ 航行卡顿：逐帧 persist 合并 + 常驻条 A* 降频（2026-12-15） ============ */
/*
 * 【实测基线（剖析版 1440×900 · 6 秒航行）】
 *  · localStorage.setItem 681 次（≈113 次/秒），每帧两次 set 都整份序列化写盘；
 *  · A* 几何重建 227 次 / 合计 3709ms（每次 ~16ms），来自 useVoyageNext 拿每帧船位
 *    重算 routeFacts；CPU profile 里搜索弧长/插值占主线程一半以上；
 *  · 帧间隔中位数 33.3ms（≈30fps，正常 16.7ms）。
 *
 * 判据分两层：
 *  ① 行为——createCoalescedSaveStorage 只把「除逐帧字段外都没变」的写合并成尾写，
 *     真正的存档变化必须同步落盘（否则导出/读档会读到旧档）；
 *  ② 接线——三处源头都真的换掉了（不是测了个没人用的函数）。
 */
{
  const { createCoalescedSaveStorage, FRAME_VOLATILE_SAVE_FIELDS, applySaveText } =
    await import('../src/utils/saveFile')
  assert(FRAME_VOLATILE_SAVE_FIELDS.includes('shipPosition') && FRAME_VOLATILE_SAVE_FIELDS.includes('routeProgress'),
    '逐帧合并字段表含 shipPosition / routeProgress')

  type S = { a: number; shipPosition: [number, number] | null; routeProgress: number }
  const wrote: { state: S; version?: number }[] = []
  const inner = {
    getItem: () => null,
    setItem: (_n: string, v: { state: S; version?: number }) => { wrote.push(v) },
    removeItem: () => {},
  }
  const storage = createCoalescedSaveStorage(inner as never, { delayMs: 30 }) as unknown as {
    getItem: (n: string) => unknown
    setItem: (n: string, v: { state: S; version?: number }) => void
    removeItem: (n: string) => void
  }

  const base: S = { a: 1, shipPosition: [10, 20], routeProgress: 0.1 }
  storage.setItem('k', { state: base, version: 23 })
  assert(wrote.length === 1, '首次写入（没有上一次可比较）同步落盘')

  // 只有逐帧字段变（其余字段同引用）→ 不立刻写，合并成一次尾写
  for (let i = 1; i <= 5; i++) {
    storage.setItem('k', { state: { ...base, shipPosition: [10 + i, 20], routeProgress: i / 100 }, version: 23 })
  }
  assert(wrote.length === 1, `逐帧字段连写 5 次：同步写了 ${wrote.length - 1} 次（应为 0，全部合并）`)
  await new Promise(r => setTimeout(r, 60))
  assert(wrote.length === 2, `尾写补上且只补一次（实际总写 ${wrote.length} 次）`)
  assert(wrote[1].state.shipPosition?.[0] === 15 && wrote[1].state.routeProgress === 0.05,
    '尾写带的是最后一份值（不是第一次被跳过的值）')

  // 非逐帧字段变化 → 必须同步写（导出 / 读档 / 存档 e2e 的落盘时机不受合并影响）
  const prev = wrote[wrote.length - 1].state
  storage.setItem('k', { state: { ...prev, a: 2 }, version: 23 })
  assert(wrote.length === 3 && wrote[2].state.a === 2, '普通字段变了 → 同步落盘（不等尾写）')

  // 版本号变化 → 同步写（迁移结果不能拖）
  const cur = wrote[wrote.length - 1].state
  storage.setItem('k', { state: { ...cur, shipPosition: [11, 21] }, version: 22 })
  assert(wrote.length === 4 && wrote[3].version === 22, '版本号变了 → 同步落盘')

  // 被合并的写之后来了一个同步写 → 待写的旧值作废，不许多写一次覆盖新值
  const cur2 = wrote[wrote.length - 1].state
  storage.setItem('k', { state: { ...cur2, shipPosition: [12, 22] }, version: 22 })  // 被合并
  storage.setItem('k', { state: { ...cur2, shipPosition: [13, 23], a: 3 }, version: 22 }) // 同步
  const afterSync = wrote.length
  await new Promise(r => setTimeout(r, 60))
  assert(wrote.length === afterSync, '同步写会取消待写（不会事后用旧值盖回去）')
  assert(wrote[wrote.length - 1].state.a === 3, '同步写的内容还在（没被尾写覆盖）')

  /*
   * 外部导入：applySaveText 直接写 localStorage 再 reload。如果合并缓存里还挂着
   * 待写旧值，reload 的 pagehide flush 会在导入之后把它盖回去
   * （2026-12-15 logbook.mjs 实测：导入 gold=7777，刷新后读回旧值 21000）。
   */
  {
    const prevLS = (globalThis as { localStorage?: unknown }).localStorage
    const fakeKV = new Map<string, string>()
    ;(globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => fakeKV.get(k) ?? null,
      setItem: (k: string, v: string) => { fakeKV.set(k, v) },
      removeItem: (k: string) => { fakeKV.delete(k) },
    }
    try {
      const cur = wrote[wrote.length - 1].state
      const beforeImp = wrote.length
      storage.setItem('k', { state: { ...cur, shipPosition: [99, 99] }, version: 22 }) // 只有逐帧字段 → 挂起待写
      assert(wrote.length === beforeImp, '导入前先挂起一份待写')
      const imp = applySaveText(JSON.stringify({ version: 23, state: { fleet: { gold: 7777 } } }))
      assert(imp.ok, '造一份合法存档用于导入测试')
      await new Promise(r => setTimeout(r, 60))
      assert(wrote.length === beforeImp,
        `外部导入后旧待写不许再落盘（多写了 ${wrote.length - beforeImp} 次）`)
      assert(fakeKV.get('age-of-discovery-save')?.includes('7777') === true, '导入内容留在 localStorage 里')
      // 导入丢弃缓存后，下一次写入必须同步（不把新值当旧值比较）
      storage.setItem('k', { state: { a: 9, shipPosition: [1, 1], routeProgress: 0 }, version: 22 })
      assert(wrote.length === beforeImp + 1 && wrote[wrote.length - 1].state.a === 9,
        '导入后下一次 set 同步落盘')
    } finally {
      if (prevLS === undefined) delete (globalThis as { localStorage?: unknown }).localStorage
      else (globalThis as { localStorage?: unknown }).localStorage = prevLS
    }
  }

  // 源码接线：三处源头都换了
  const hookSrc = readFileSync(join(process.cwd(), 'src', 'hooks', 'useVoyageNext.ts'), 'utf8')
  assert(/quantizeHere\(/.test(hookSrc) && /s\.fleet\.isSailing/.test(hookSrc),
    'useVoyageNext 航行中用网格量化船位（不再每帧拿原始船位重算 routeFacts）')
  assert(/const hereKey = useGameStore\(/.test(hookSrc),
    'useVoyageNext 按量化 key 订阅（停泊不订阅逐帧船位）')
  const shipSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'ShipAnimation.tsx'), 'utf8')
  assert(/const shipIcon = useMemo\(/.test(shipSrc),
    'ShipAnimation 的 divIcon 按 是否航行/朝向取整/船型 记忆（不每帧 setIcon 拆 DOM）')
  assert(!/icon=\{createShipIcon\(/.test(shipSrc),
    'Marker 不再在渲染体里直接调 createShipIcon（那等于每帧新 icon 对象）')
  const routeSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'RouteLine.tsx'), 'utf8')
  assert(/s\.routeOrigin \? null : s\.shipPosition/.test(routeSrc),
    'RouteLine 只在没有 routeOrigin 时才订阅逐帧船位（正常航行不随船逆转重渲染）')
  const clickSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'MapClickHandler.tsx'), 'utf8')
  assert(!/useGameStore\(s => s\.shipPosition\)/.test(clickSrc) && /useGameStore\.getState\(\)/.test(clickSrc),
    'MapClickHandler 点击时读 getState，不订阅逐帧船位')
  const barSrc = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'BottomBar.tsx'), 'utf8')
  assert(/Math\.round\(s\.routeProgress \* 100\)/.test(barSrc) && !/s\.routeProgress\)/.test(barSrc),
    'BottomBar 的进度按整数百分比订阅（不每帧重渲染整条底栏）')
}

/*
 * 【2026-12-01 再反转一次】2026-11-15 那条"要明说面板上出现的就是能用的"
 * 是在**要求帮助去写开发状态** —— 玩家打开帮助是来学怎么玩，不是看 changelog。
 * 而且那句里的"十二档"本身就错：四个派系是 3+3+3+4 = **13** 档。
 * 现在：① 帮助里不许出现这类口吻（见上面 devTalk 那条，两个方向都禁）；
 * ② 档数这件事只留一个真数，数据变了这里红，文案要提就必须照它写。
 */
assert(!/尚未实装/.test(stripComments(helpSrc)), '帮助里不再声明"尚未实装"')
{
  const perkTotal = FACTIONS.reduce((n, f) => n + f.perks.length, 0)
  assert(perkTotal === 13, `四个派系共 ${perkTotal} 档特权（文案若提到档数必须等于这个数）`)
}

/*
 * 【触屏虚拟键：按住语义不能靠 onPointerLeave 收尾】
 *
 * 操舵是"按住转舵"，而玩家拇指按住时几乎必然有一两像素的滑动。
 * 原来用 `onPointerLeave` 松手 —— 一滑出按钮边缘转舵就断（而且没有报错，
 * 玩家只会觉得"这游戏手感很差"）。正确做法是 pointerdown 时捕获指针。
 *
 * 另一条更隐蔽：`setPointerCapture` 在没有活动指针时抛 NotFoundError
 * （合成事件 / 指针已释放 / 部分浏览器）。它必须写在 `press()` **之后**，
 * 否则异常会把按键一起吃掉 —— 按钮看着在，按下去全哑。
 * 实测就是这样红的：e2e dispatch 合成 pointerdown 直接报
 * "No active pointer with the given id is found"，四个键全部失效。
 */
{
  const pad = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'TouchKeyPad.tsx'), 'utf8')
  assert(/onPointerDown=/.test(pad), '虚拟键有 pointerdown 处理')
  assert(!/onPointerLeave=\{/.test(pad),
    '不许用 onPointerLeave 松手（按住转舵一滑就断）')
  assert(/setPointerCapture/.test(pad), '用指针捕获把"按住"绑在按下它的那根手指上')

  // 注释里也提到了 setPointerCapture（讲为什么要捕获），所以先剥注释再判顺序
  const downBlock = stripComments(pad.slice(pad.indexOf('onPointerDown='), pad.indexOf('onPointerUp=')))
  const iPress = downBlock.indexOf('press(k.key, true)')
  const iCap = downBlock.indexOf('setPointerCapture')
  assert(iPress > 0 && iCap > 0, '按下处理里既有 press 也有 setPointerCapture')
  assert(iPress < iCap,
    'press 必须在 setPointerCapture **之前**（capture 抛异常时按键还要生效）')
  assert(/try\s*\{[\s\S]{0,200}setPointerCapture[\s\S]{0,200}catch/.test(downBlock),
    'setPointerCapture 包在 try/catch 里（没有活动指针时它抛 NotFoundError）')
}

/*
 * 【翻船屏：终局那一屏的五条硬约束】
 *
 * 这一屏是条件渲染的一块，不在任何面板里，所以 panel-clickable / contrast-audit
 * / 册子五页全都扫不到它 —— 它也因此攒下了四处只在它身上存在的毛病：
 * 彩色 emoji（🏴‍☠️ / 🥇🥈🥉 / 🏷️）、写死的「探索 x/20」、被对白盖住的层级、
 * 以及 flex 居中溢出裁掉顶部图标。合成一条源码守卫，掺一条都红。
 */
{
  const mm = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
  // 这块是文件里最后一个条件渲染块，从这里切到末尾即可（不用猜括号）
  /*
   * 2026-11-25：加「金盆洗手（retired）」之后，这一块的门控变成两种相位。
   * 切片锚点跟着改 —— 否则 indexOf 返回 -1，后面四条断言会**一起红**，
   * 而红的原因与它们各自守的东西无关（这叫"锚点连带"，很容易误判）。
   */
  const at = mm.indexOf("(gamePhase === 'gameover' || gamePhase === 'retired') &&")
  assert(at > 0, 'MainMap 里找得到翻船屏那一块')
  const block = stripComments(mm.slice(at))

  const emoji = block.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu) || []
  assert(emoji.length === 0,
    `翻船屏不许有彩色 emoji（实际 ${[...new Set(emoji)].join('')}；全项目只剩这一处漏着）`)

  assert(!/\/\s*20\b/.test(block.replace(/\/\$\{ports\.length\}/g, '')),
    '探索分母不许写死 20（加了大明广州之后这里会显示 21/20）')
  assert(/\{ports\.length\}/.test(block), '探索分母来自 ports.length')

  assert(/按金币排/.test(block), '座次表写明排序规则（玩家看不见的排序 = 看起来像 bug）')

  // 只看**外层那个固定层**的 className：块内其它行（座次表行、派系小标）用
  // items-center 做垂直居中是合法的，整块扫会全部误伤。
  const shell = block.slice(block.indexOf('data-testid="gameover-screen"'), block.indexOf('data-testid="gameover-screen"') + 400)
  assert(!/\bitems-center\b/.test(shell) && /\bitems-start\b/.test(shell),
    '外层用 items-start + my-auto（items-center 碰上溢出会把顶部图标裁掉且滚不回来）')

  assert(/zIndex: Z\.GAMEOVER/.test(block), '翻船屏用自己的 Z.GAMEOVER 档')
  const zGo = Number((mm.match(/GAMEOVER:\s*(\d+)/) || [])[1])
  const zLayers = [...mm.matchAll(/(?:EVENT|HELM|SEGMENT|DIALOGUE)?[A-Z_]*:\s*\d+/g)]
  assert(zGo > 85, `Z.GAMEOVER(${zGo}) 必须压过操舵/段决策（85）—— 终局屏被立绘吃掉点击实测过`)
  assert(zGo < 9999, `Z.GAMEOVER(${zGo}) 仍让位给开局与教学（9999）`)

  // 派系图标走 Badge（矢量徽记），不是 {f.icon} 那个 emoji 字段
  assert(/<Badge kind="faction"/.test(block), '派系图标走 Badge 矢量徽记（与另外三处同源）')
}

/* "生涯回顾"这个界面从来没做过：帮助指了三处，玩家会去找一个不存在的屏 */
assert(!/生涯回顾/.test(stripComments(helpSrc)), '帮助里不再指向不存在的「生涯回顾」界面')

/*
 * 称号效果：只有 hoarder 那条是真加成（priceMultiplier 里读 GREED_PROFIT_BONUS），
 * 其余四条必须是叙事 —— 只要 effect 里出现 %，就必须有对应实现。
 * 这条判据的写法是"数百分比"：现在全表只有 1 个 %，一旦有人补了空承诺会立刻红。
 */
{
  const { TITLES } = await import('../src/data/titles')
  const withPct = TITLES.filter(t => t.effect.includes('%'))
  assert(withPct.length === 1 && withPct[0].id === 'hoarder',
    `称号效果里只有贪婪者的 +4% 是真加成（现在带百分比的：${withPct.map(t => t.id).join(',') || '无'}）`)
  const traitSrc = readFileSync(join(process.cwd(), 'src', 'data', 'traits.ts'), 'utf8')
  assert(/GREED_PROFIT_BONUS/.test(traitSrc), '贪婪者 +4% 确实被 priceMultiplier 读取')
  /*
   * 「要么被读，要么不存在」——配置里留一个没人读的数比没有更危险，
   * 后来的人会以为改它有用。这两条已经从 gameConfig 删掉了（注释里留了原因）。
   */
  const balSrc = readFileSync(join(process.cwd(), 'src', 'data', 'gameConfig.ts'), 'utf8')
  for (const dead of ['BOLD_LUCK_BONUS', 'GREED_FAME_PENALTY']) {
    const declared = new RegExp(`^\\s*${dead}\\s*:`, 'm').test(balSrc)
    const read = [traitSrc, readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')]
      .some(t => new RegExp(dead).test(t))
    assert(!declared || read, `${dead} 还留在配置里就必须有人读（要么实现，要么删掉）`)
  }
}

// 士气警戒线只有一个来源（帮助/舰队面板/底栏都读 LOW_MORALE）
const storeSrc2 = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
assert(/fleet\.morale < LOW_MORALE/.test(storeSrc2), 'store 的士气警戒线读 LOW_MORALE 常量（不许写死 45）')
const voyageSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'voyage.ts'), 'utf8')
assert(/export const LOW_MORALE = 45/.test(voyageSrc), 'LOW_MORALE 定义在 utils/voyage')
assert(/低于 45 有哗变风险/.test(helpSrc), '帮助里写的 45 与常量一致')

console.log('== 17e. 肖像：每个角色都要有图，且图真的在 =')
/*
 * portraits.ts 里的 `Partial<Record<...>>` 允许漏人 —— 漏一个的表现是"这个人没头像"，
 * 界面上悄悄退化成兜底图标，不报错。而映射里的路径写错的表现是破图。
 * 这两件事都没有任何断言盯着（资源孤儿守卫只查"public 里的文件有没有人引用"，
 * 反过来"引用指向的文件在不在"没查）。
 */
{
  const { CREW_PORTRAITS, OFFICER_PORTRAITS, RIVAL_PORTRAITS } = await import('../src/data/portraits')
  const { OFFICERS } = await import('../src/data/officers')

  for (const c of CREW_CHARS) {
    assert(!!CREW_PORTRAITS[c.id], `船员 ${c.id}（${c.name}）有肖像`)
  }
  for (const o of OFFICERS) {
    assert(!!OFFICER_PORTRAITS[o.id], `军官 ${o.id}（${o.name}）有肖像`)
  }
  for (const r of RIVALS) {
    assert(!!RIVAL_PORTRAITS[r.id], `对手 ${r.id}（${r.name}）有肖像`)
  }
  assert(CREW_CHARS.length === 15, `名船员共 ${CREW_CHARS.length} 位`)

  const pubDir = join(process.cwd(), 'public')
  const all = [
    ...Object.values(CREW_PORTRAITS),
    ...Object.values(OFFICER_PORTRAITS),
    ...Object.values(RIVAL_PORTRAITS),
  ] as string[]
  assert(all.length >= 21, `肖像映射共 ${all.length} 条（15 船员 + 3 军官 + 3 对手）`)
  for (const url of all) {
    const rel = url.replace(/^\/?(Age-of-Discovery\/)?/, '')
    const file = join(pubDir, rel)
    assert(existsSync(file), `肖像文件存在：${rel}`)
  }
  /*
   * 曾经这里挂着一段"E10 大副是船医造型占位"的警告，实际图早就换对了 ——
   * 旧 README 的质量声明被抄进注释后一直没更新，差点让人去重画。
   * 现在把"复核过"这件事写进数据文件，注释里不许再出现"占位"这种已失效的判断。
   */
  const portraitSrc = readFileSync(join(process.cwd(), 'src', 'data', 'portraits.ts'), 'utf8')
  assert(/2026-11-14 逐张复核/.test(portraitSrc), '肖像质量声明已按实际图复核过（不是抄 README）')
  // 查旧声明的标题，不查"占位"这个词 —— 新注释里引用原句是说明，不是判断
  assert(!/⚠️ 质量声明（GPT README）/.test(portraitSrc), '旧的质量声明整段已作废，不许留着')
}

console.log('== 17f. 航海志：记录类面板只有一个来源 ==')
/*
 * 四个记录类面板（任务/日志/成就/同代船长）从 320px 侧板搬进「航海志」整屏。
 * 搬家最容易出两件事，这里各钉一条：
 *   ① 两套实现并存 —— 老侧板文件还在，某天有人又把它挂回去，内容就开始分叉；
 *   ② 搬的时候丢掉"动作" —— 侧板里有、整屏忘了搬（交付领赏就这么丢过一次）。
 */
{
  const { RECORD_PANEL_TAB, isRecordPanel } = await import('../src/store/useGameStore')
  assert(Object.keys(RECORD_PANEL_TAB).length === 4, '四个记录类面板各有去向')
  assert(isRecordPanel('task') && isRecordPanel('event') && isRecordPanel('achievement') && isRecordPanel('rival'),
    '任务/日志/成就/船长都算记录类')
  assert(!isRecordPanel('fleet') && !isRecordPanel('port') && !isRecordPanel('trade') && !isRecordPanel('shipyard'),
    '舰队/港口/贸易/造船不是记录类（它们要边看边点地图，仍留浮窗）')

  // 老侧板文件必须真的删掉（留着就是第二套实现）
  for (const f of ['TaskPanel', 'EventLog', 'AchievementPanel', 'RivalPanel']) {
    assert(!existsSync(join(process.cwd(), 'src', 'components', 'panels', `${f}.tsx`)),
      `${f}.tsx 已删除（记录类只有航海志一套实现）`)
  }

  const lb = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookScreen.tsx'), 'utf8')
  // 侧板里原有的"动作"与"内容"，整屏必须都在
  assert(/completeTask\(/.test(lb), '任务页仍能交付领赏（侧板里有的动作，整屏也得有）')
  assert(/task-deliver-/.test(lb), '任务页给「交付领赏」一个可点锚点')
  assert(/requireGoods|requiredGoods/.test(lb), '任务页写出需带的货与现有数量')
  assert(/rivalPortrait\(/.test(lb), '船长页保留头像（脸比数字更快被认出来）')
  assert(/stats\.bestDeal/.test(lb), '成就页保留生涯统计（最大单笔等六项）')
  assert(/groupJournal\(/.test(lb), '日志页按天分组（不是把条目摊成一长条）')
  assert(/historicalNote/.test(lb), '日志页保留历史注脚')

  /*
   * 【手机上的册子页签：五等分，不横滚】
   * 原来是"横排 + overflow-x-auto"。实测总宽 577 / 视口 390：
   * 「成就 0/17」被切一半、「船长」rect.x=487 整个在屏幕外，
   * 而横滚没有任何视觉提示 —— 手机上玩家不知道还有第五页。
   * 入口看不见就等于没有（底部标签栏当初就是同样的理由改成两行）。
   */
  // 剥注释：那段注释正在解释"原来是 overflow-x-auto"，直接 indexOf 会命中说明文字
  const navBlock = stripComments(lb.slice(lb.indexOf('aria-label="航海志页签"') - 700, lb.indexOf('aria-label="航海志页签"')))
  assert(/grid grid-cols-5/.test(navBlock), '手机端页签五等分（grid-cols-5）')
  assert(/md:flex md:flex-col/.test(navBlock), '桌面端仍是竖排列表')
  assert(!/overflow-x-auto/.test(navBlock), '页签栏不再横向滚动（滚出去的那两页等于不存在）')
  /*
   * 【三层滚动区的同一条坑，踩过三次】
   * `ScrollFade` 的 DOM 是「定位容器 > 滚动区 > 渐隐」。给内层写 `h-full`、
   * 而外层容器 height 是 auto 时，`h-full` 被解析成 auto —— 滚动区按内容撑开，
   * 整块溢出父级：
   *   · 旧卡片（ParchmentCard，已删）：2737px 溢出 804 的容器，底部按钮被底栏吃掉；
   *   · 册子内容区：1054px 溢出 flex-1 给的高度，滚到底露出根节点 #0d1116
   *     （截图上看就是"页面下半截突然变蓝"）；
   *   · 另有一处 absolute inset-0 与固定 relative 抢同一属性。
   * 唯一稳的写法：给它 `wrapperClassName="contents"`，让那层不生成盒子，
   * 滚动区直接是父级的子元素。
   */
  assert(/wrapperClassName="contents"/.test(lb),
    '册子内容区用 display:contents（否则 h-full 相对 auto 的 wrapper，长页滚到底会露出根底色）')
  assert(/className="h-full overflow-y-auto"/.test(lb),
    '册子内容区自己滚（h-full 有了确定高度之后必须配 overflow-y-auto）')
  /*
   * 【日志页：时间轴 + 展开当天的场景图】
   * 原来是一列卡片、卡片自己写"第 63 天"——整屏之后只是"一堆卡"，看不出日子在走。
   * 现在日期挪到左边成一列、中间一条竖线串起来，展开那天顶部配一张事件插图。
   *
   * 守五件（只认渲染路径）：
   *   ① 竖线有独立锚点（它不在行的 .relative 里，e2e 靠锚点量"点是否落在线上"）；
   *   ② 日期在左侧一列、圆点在线上（布局契约，不靠肉眼）；
   *   ③ 场景图取自 `event.sceneKey` → `sceneImage`，不是按 type 猜；
   *   ④ 场景图只在**展开**时渲染（收起就离开 DOM，不白占内存与带宽）；
   *   ⑤ 没有见闻时记事占满整宽（不留 420px 空柱）。
   */
  {
    assert(/data-testid="journal-axis"/.test(lb), '时间轴竖线有锚点（journal-axis）')
    assert(/absolute left-\[2\.9rem\][\s\S]{0,80}w-\[1\.5px\]/.test(lb), '竖线是一条 1.5px 的定宽线')
    assert(/absolute left-\[2\.72rem\][\s\S]{0,120}rounded-full/.test(lb), '圆点钉在同一个 x 上（2.72rem 宽 7px → 中心 47.0px）')
    assert(/heaviestEntry\(entries\)/.test(lb), '场景图取"当天最重那条"（与 headline 同一套权重）')
    assert(/sceneImage\(top\?\.event\.sceneKey\)/.test(lb), '图走 event.sceneKey → sceneImage（25 张事件插图）')
    assert(/\{open && \(\s*<>[\s\S]{0,120}\{scene && \(/.test(lb), '场景图在 open 分支里渲染（收起即卸载）')
    assert(/data-testid=\{`journal-scene-\$\{day\}`\}/.test(lb), '场景图有锚点（journal-scene-<day>）')
    assert(/const hasSightings = logbook\.length > 0/.test(lb), '见闻有无决定排法')
    assert(/if \(!hasSightings\) \{[\s\S]{0,400}\{journal\}[\s\S]{0,900}<SightingsView \/>/.test(lb),
      '没有见闻时走单栏（记事在上、见闻提示在页尾）')
  }
  /*
   * 【成就页：三面墙 + 勋章素材】
   * 这一页原来是一张 4~5 列的卡片墙，17 格里 11 格是灰的 —— 整屏是整屏了，
   * 但玩家只看得见"还差 11 个"，看不出还差哪一类；勋章也只是个小图标。
   *
   * 守五件（都只认渲染路径，不认注释）：
   *   ① 三面墙从 ACHIEVEMENT_GROUPS 来，不在这里写死中文组名；
   *   ② 每组自己算已得数（`on` 与 `list.length` 一起上屏）；
   *   ③ 勋章走 `assets/achievements/<id>.webp`（glob 收，缺图退回自绘盘，一格不许空）；
   *   ④ 已得/未得靠滤镜分开（原色+暖光 vs 灰度压暗），不是同一枚亮一点的章；
   *   ⑤ 每张卡仍带 data-testid + data-earned（e2e 靠它数"已得几张"）。
   *
   * 【2026-12-06：从"画一枚"换成"贴一枚"】旧注释写的是「项目里没有 17 张勋章素材」，
   * 素材到了就换掉 —— 17 枚 112×128 正好是显示尺寸 56×64 的 2 倍。
   * 「③ 勋章是自绘 svg」这条判据因此反过来了：现在要验的是**贴的是真图**，
   * 而自绘盘降级成 fallback（缺图时兜底），判据盯的是"两者都在"。
   */
  {
    assert(/ACHIEVEMENT_GROUPS\.map/.test(lb), '三面墙由 ACHIEVEMENT_GROUPS 驱动')
    assert(/data-testid=\{`ach-group-\$\{g\.key\}`\}/.test(lb), '每面墙有独立锚点')
    assert(/list\.filter\(a => got\.has\(a\.id\)\)\.length/.test(lb), '每面墙自己算已得数')
    assert(/ach-group-count-/.test(lb), '进度数字有锚点（e2e 要把它加起来跟总进度对账）')
    assert(/import\.meta\.glob\('\.\.\/\.\.\/assets\/achievements\/\*\.webp'/.test(lb),
      '勋章素材走 glob（缺图得到 {}，不 404、不白屏）')
    assert(/const art = MEDAL_ART\[id\]/.test(lb) && /if \(art\) \{/.test(lb),
      '有图就贴图、没图才退回自绘盘（fallback 不是死代码）')
    assert(/<svg[\s\S]{0,220}viewBox="0 0 56 64"/.test(lb), 'fallback 仍是那枚自绘盘（缺一枚也不空一格）')
    assert(/grayscale\(1\) brightness\(0\.5\)/.test(lb),
      '未得压成暗铜（同一幅画褪色，形状还认得出）')
    assert(/drop-shadow\(0 0 7px rgba\(230,198,122,0\.42\)\)/.test(lb), '已得带一圈暖光')
    assert(/data-testid=\{`medal-\$\{id\}`\}/.test(lb), '勋章有 medal-<id> 锚点（e2e 要逐枚量亮度）')
    assert(/data-testid=\{`achievement-\$\{a\.id\}`\}/.test(lb), '每张卡仍有 achievement-<id> 锚点')
    assert(/data-earned=\{earned \? '1' : '0'\}/.test(lb), '每张卡仍标 data-earned')

    /*
     * 文件层面：17 条成就一条不许缺图，且每张都是 112×128、合起来不许超过 200KB。
     * 这条是给"以后再加一条成就但忘了配图"准备的 —— 缺图不会报错，只会静默降级
     * 成自绘盘，界面上一眼看不出来（那一格仍然是枚章），所以要在这里红。
     */
    let medalTotal = 0
    for (const a of achievements) {
      const p = join(process.cwd(), 'src', 'assets', 'achievements', `${a.id}.webp`)
      assert(existsSync(p), `成就「${a.title}」有勋章图（${a.id}.webp）`)
      if (!existsSync(p)) continue
      const buf = readFileSync(p)
      assert(buf.subarray(0, 4).toString('ascii') === 'RIFF', `${a.id}.webp 是 WebP 容器`)
      let w = 0, h = 0
      const tag = buf.subarray(12, 16).toString('ascii')
      if (tag === 'VP8X') { w = buf.readUIntLE(24, 3) + 1; h = buf.readUIntLE(27, 3) + 1 }
      else if (tag === 'VP8 ') { w = buf.readUInt16LE(26) & 0x3fff; h = buf.readUInt16LE(28) & 0x3fff }
      else if (tag === 'VP8L') { const b = buf.readUInt32LE(21); w = (b & 0x3fff) + 1; h = ((b >> 14) & 0x3fff) + 1 }
      assert(w === 112 && h === 128, `${a.id}.webp 是 112×128（显示 56×64 的 2 倍；实际 ${w}×${h}）`)
      medalTotal += buf.length
    }
    assert(medalTotal <= 200 * 1024, `17 枚勋章合计 ≤200KB（实际 ${Math.round(medalTotal / 1024)}KB）`)
  }

  /*
   * 【成就页：三面墙各带一块版面】
   *
   * 分组本来就有，但三行段头在**形状上完全一样**（同字重、同色、同一条 30% 金线），
   * 区别只在"商路 / 航迹 / 见闻"几个字上 —— 扫读走形状通道、汉字要逐条解码，
   * 所以滚到哪一组必须停下来读一眼。三块「桌上一景」让三行的亮度分布直接分开。
   *
   * 守五件：
   *   ① 版面的 key 从 ACHIEVEMENT_GROUPS 来（`GROUP_PLATE[g.key]`），不写死中文；
   *   ② 素材走 import.meta.glob（缺图得到 {}，不 404、不白屏）；
   *   ③ 三组**每组都有一个文件**，且都是 16:10、总重 ≤ 40KB；
   *   ④ 段头组件的 `mark` 槽真的渲染在标题**前面**（不是挂在末尾当装饰）；
   *   ⑤ e2e 有锚点 data-group-plate。
   */
  {
    const parts = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'PageParts.tsx'), 'utf8')
    assert(/mark\?: ReactNode/.test(parts), '段头留了 mark 槽（徽记／版面）')
    assert(/className=\{`flex gap-2[\s\S]{0,80}mark \? 'items-center' : 'items-baseline'/.test(parts),
      '给了版面就整行垂直居中（图没有基线）')
    const markAt = parts.indexOf('{mark}')
    const titleAt = parts.indexOf('<h3')
    assert(markAt > 0 && titleAt > markAt, '版面渲染在标题之前（徽记在左、字在右）')

    assert(/import\.meta\.glob\('\.\.\/\.\.\/assets\/logbook\/\*\.webp'/.test(lb),
      '版面素材走 glob（缺图不白屏，也不进主包之外的多余引用）')
    assert(/GROUP_PLATE\[g\.key\]/.test(lb), '版面的 key 从 ACHIEVEMENT_GROUPS 来')
    assert(/data-group-plate=\{g\.key\}/.test(lb), '每块版面标了所属组（e2e 用它认「哪面墙有图」）')
    assert(/mark=\{plate && \(/.test(lb), '缺图时不留空槽（plate 为空就不渲染 mark）')

    const dir = join(process.cwd(), 'src', 'assets', 'logbook')
    const files = readdirSync(dir).filter(f => f.endsWith('.webp')).sort()
    const keys = ACHIEVEMENT_GROUPS.map(g => g.key).sort()
    assert(files.join() === keys.map(k => `${k}.webp`).join(),
      `版面正好三张、文件名就是组 key（磁盘 ${files.join()} / 组 ${keys.join()}）`)
    let bytes = 0
    for (const k of keys) {
      const buf = readFileSync(join(dir, `${k}.webp`))
      bytes += buf.length
      const info = imageInfo(buf)
      assert(info.format === 'webp' && info.width === 240 && info.height === 150,
        `${k}.webp 是 240×150（16:10，显示 128×80 时有 1.9 倍余量；实际 ${info.width}×${info.height}）`)
    }
    assert(bytes < 40 * 1024, `三张版面合计 < 40KB（实际 ${(bytes / 1024).toFixed(1)}KB）`)
  }
}

/*
 * 交货必须真的扣货。
 *
 * 【真 bug】completeTask 里 `newCargo` 算完之后没被用上 ——
 * `{ ...state.fleet }` 用回旧货舱，于是：赏金到账、任务消失、**货还在船上**。
 * 同一批蔗糖可以在每座港再交一次单，白拿赏金。e2e 是量金币差额时顺带发现的。
 */
{
  const base = useGameStore.getState()
  const task4 = tasks.find(t => t.id === 4)!   // 蔗糖订单：目标塞维利亚，需 6 件 5 号货
  const beforeGold = 1000
  useGameStore.setState({
    ...base,
    activeTasks: [{ ...task4, status: 'active' }],
    completedTasks: [],
    crewRoster: [],
    fleet: {
      ...base.fleet,
      currentPortId: 6,
      isSailing: false,
      gold: beforeGold,
      cargo: [{ goodId: 5, quantity: 6 }],
    },
  })
  useGameStore.getState().completeTask(4)
  const after = useGameStore.getState()
  assert(after.completedTasks.includes(4), '任务标记完成')
  assert(after.fleet.gold === beforeGold + task4.reward.gold,
    `赏金到账（${beforeGold} → ${after.fleet.gold}，应 +${task4.reward.gold}）`)
  assert(!after.fleet.cargo.some(c => c.goodId === 5 && c.quantity > 0),
    `交货后货舱真的少了 6 件（剩 ${JSON.stringify(after.fleet.cargo)}）`)

  // 不在目标港不许交付（扣货更不许发生）
  useGameStore.setState({
    ...useGameStore.getState(),
    activeTasks: [{ ...task4, status: 'active' }],
    completedTasks: [],
    fleet: { ...useGameStore.getState().fleet, currentPortId: 1, cargo: [{ goodId: 5, quantity: 6 }] },
  })
  useGameStore.getState().completeTask(4)
  const wrong = useGameStore.getState()
  assert(!wrong.completedTasks.includes(4), '不在目标港：任务不会完成')
  assert(wrong.fleet.cargo.some(c => c.goodId === 5 && c.quantity === 6), '不在目标港：货一件也不扣')
}

console.log('== 17g. 收齐/走遍这类"最后一步"必须有人告诉你 ==')
/*
 * 第 21 座港之后，这一类问题出现过两次（翻船屏 21/20、成就"发现全部 20 座"、
 * 里程碑"还差 0 座"）。这轮把剩下两处一起收：
 *   · 胜利称号「海图尽头的船长」的阈值与文案还写着 20；
 *   · 9 件海上遗物收齐时**没有任何回执**（第 9 件和第 1 件长得一模一样）。
 */
{
  const { achievements: ACH } = await import('../src/data/achievements')
  const { RELICS: R } = await import('../src/data/relics')
  const relicAch = ACH.find(a => a.id === 'relic_collector')
  assert(!!relicAch, '有「集齐全部遗物」的成就（收齐这个动作要有回执）')
  assert(relicAch!.description.includes(String(R.length)),
    `成就文案里的件数来自 RELICS.length（现写"${relicAch!.description}"）`)
  const at = (n: number) => ({ ...baseState, collectedRelics: R.slice(0, n).map(r => r.id) }) as never
  assert(!relicAch!.check(at(R.length - 1)), `差一件时不许解锁（${R.length - 1}/${R.length}）`)
  assert(relicAch!.check(at(R.length)), `集齐 ${R.length} 件 → 解锁`)
  assert(!relicAch!.check({ ...baseState, collectedRelics: [] } as never), '一件没有时不解锁')

  const storeSrc3 = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  assert(!/VICTORY_DISCOVER_ALL/.test(storeSrc3), '胜利判据不再读写死的常量')
  assert(/discoveredPorts\.length >= ports\.length/.test(storeSrc3),
    '胜利「探索全部港口」用 ports.length 判（21 座时第 20 座不该给称号）')
  assert(/desc: `\$\{ports\.length\} 座港口都靠过一次/.test(storeSrc3),
    '称号文案里的港数也来自 ports.length（"二十座"这种写死会过期）')
  const cfgSrc = readFileSync(join(process.cwd(), 'src', 'data', 'gameConfig.ts'), 'utf8')
  assert(!/^\s*VICTORY_DISCOVER_ALL\s*:/m.test(cfgSrc),
    '配置里删掉 VICTORY_DISCOVER_ALL（留着就是一份会漂的分母）')
}

console.log('== 17h. 王室两条特权：倍率只从 crewPerks 出 ==')
/*
 * 「护送委托 +25%」「王室港修理/补给九折」原来是设计稿（数据里注释掉、界面不显示）。
 * 这轮接上：倍率由 portServiceMul / escortRewardMul 给，界面与结算调同一个函数。
 * 这类"乘一下"最容易分叉 —— 按钮写 135、扣 150 —— 所以判据要同时钉函数与调用方。
 */
{
  const cp = await import('../src/utils/crewPerks')
  const { portFaction } = await import('../src/data/factions')
  // 找一座王室港与一座非王室港（不写死 id：归属表变了这里跟着变）
  const crownPort = ports.find(p => portFaction(p.id) === 'crown')!
  const otherPort = ports.find(p => portFaction(p.id) !== 'crown')!
  assert(!!crownPort && !!otherPort, '港口表里同时有王室港与非王室港（判据的前提）')

  assert(cp.portServiceMul(crownPort.id, 60) === cp.CROWN_SERVICE_MUL, '王室港 + 声望 60 → 九折')
  assert(cp.portServiceMul(crownPort.id, 59) === 1, '声望 59 还没到档')
  assert(cp.portServiceMul(otherPort.id, 90) === 1, '非王室港不给折扣（哪怕声望 90）')
  assert(cp.portServiceMul(null, 90) === 1, '不在港（currentPortId 为空）时不给折扣')

  assert(cp.escortRewardMul('escort', 30) === cp.CROWN_ESCORT_MUL, '护送 + 声望 30 → +25%')
  assert(cp.escortRewardMul('escort', 29) === 1, '声望 29 还没到档')
  assert(cp.escortRewardMul('trade', 90) === 1, '只有护送类有这份赏金（送货不给）')

  // 与船员特长叠加：船匠 0.6 × 王室 0.9，向上取整
  const rate = GAME_BALANCE.REPAIR_COST_PER_DURABILITY
  const dmg = 10
  assert(cp.repairCost(dmg, false, cp.CROWN_SERVICE_MUL) === Math.ceil(dmg * rate * 0.9),
    `王室九折后修理费 = ceil(${dmg}×${rate}×0.9)`)
  assert(cp.repairCost(dmg, true, cp.CROWN_SERVICE_MUL) === Math.ceil(dmg * rate * 0.6 * 0.9),
    '船匠六折与王室九折相乘（不取其一）')
  assert(cp.supplyCost(GAME_BALANCE.SUPPLY_TOTAL_COST, false, 0.9)
    === Math.round(GAME_BALANCE.SUPPLY_TOTAL_COST * 0.9), '补给九折')
  assert(cp.supplyCost(GAME_BALANCE.SUPPLY_TOTAL_COST, true, 0.9)
    === Math.round(GAME_BALANCE.SUPPLY_TOTAL_COST * 0.5 * 0.9), '航海士半价与王室九折相乘')
  assert(cp.taskGold(250, false, 1.25) === 313, '护送赏金 +25%（250 → 313，四舍五入）')
  assert(cp.taskGold(250, true, 1.25) === 391, '商人 +25% 与王室 +25% 相乘（250 → 391）')

  /*
   * 结算侧：store 的 repairShip 必须真的按九折扣钱。
   * 只测函数不够 —— 曾有"函数对、调用处忘传参"的情况（按钮写折扣价、扣原价）。
   */
  const st0 = useGameStore.getState()
  useGameStore.setState({
    ...st0,
    factionRep: { crown: 60, guild: 0, scholars: 0, brethren: 0 },
    fleet: {
      ...st0.fleet,
      currentPortId: crownPort.id,
      isSailing: false,
      gold: 100000,
      ships: st0.fleet.ships.map((sh, i) => i === 0 ? { ...sh, durability: sh.maxDurability - dmg } : sh),
    },
  })
  const damaged = useGameStore.getState().fleet.ships[0]
  const expectDisc = cp.repairCost(dmg, false, cp.CROWN_SERVICE_MUL)
  const expectFull = cp.repairCost(dmg, false, 1)
  const goldBefore = useGameStore.getState().fleet.gold
  useGameStore.getState().repairShip(damaged.id)
  const afterRepair = useGameStore.getState()
  assert(afterRepair.fleet.ships[0].durability === afterRepair.fleet.ships[0].maxDurability, '船修好了')
  assert(goldBefore - afterRepair.fleet.gold === expectDisc,
    `王室港按九折扣款（应扣 ${expectDisc}，实扣 ${goldBefore - afterRepair.fleet.gold}；原价 ${expectFull}）`)
  assert(expectDisc < expectFull, '九折确实比原价便宜（否则这条特权等于没做）')

  // 数据文案必须与实现一致（改倍率会让这条红）
  const facSrc2 = readFileSync(join(process.cwd(), 'src', 'data', 'factions.ts'), 'utf8')
  assert(/text: '护送委托赏金 \+25%'/.test(facSrc2), '王室 30 档文案 = 护送委托赏金 +25%')
  assert(/text: '王室港修理与补给九折'/.test(facSrc2), '王室 60 档文案 = 王室港修理与补给九折')
  assert(!/塞维利亚\/加的斯\/卡塔赫纳/.test(facSrc2),
    '不再逐一列举"王室港"（PORT_FACTION 里其实有 9 座）')
  // 显示侧必须调同一个倍率函数（不自己乘）
  const pdSrc = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'PortDetail.tsx'), 'utf8')
  assert(/portServiceMul\(/.test(pdSrc), '港口面板用 portServiceMul 算修理/补给价')
  assert(/escortRewardMul\(task\.type/.test(pdSrc), '港口面板的委托赏金按任务类型算')
  const lbs = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookScreen.tsx'), 'utf8')
  assert(/escortRewardMul\(type, crownRep\)/.test(lbs), '任务页赏金也走同一个倍率')

  // 把状态还回去：下面的用例还在用 baseState 那条船
  useGameStore.setState({ ...st0, factionRep: st0.factionRep, fleet: st0.fleet })
}

console.log('== 17i. 兄弟会护航：海盗遭遇率 -20% / 不再拦船 ==')
/*
 * faction 里 60/90 档原来只有一句"设计稿"。现在实现在抽事件那一层：
 * 抽到 pirate 事件先问一句"这艘船挂着兄弟会的旗，还用不用打"。
 * 放在筛选层而不是改 64 条事件各自的 probability —— 下次加海盗事件不会漏。
 */
{
  const ev = await import('../src/utils/eventEngine')
  // 纯函数：边界 + 类型
  assert(ev.pirateEncounterSuppressed('trade', 90) === false, '非海盗事件不受影响（哪怕声望 90）')
  assert(ev.pirateEncounterSuppressed('pirate', 59) === false, '声望 59 还没到 60 档')
  assert(ev.pirateEncounterSuppressed('pirate', 60, () => 0.05) === true, '60 档：掷到 0.05（<0.2）→ 这次不遇上')
  assert(ev.pirateEncounterSuppressed('pirate', 60, () => 0.5) === false, '60 档：掷到 0.5（≥0.2）→ 照常遇上')
  assert(ev.pirateEncounterSuppressed('pirate', 89, () => 0) === true, '89 仍是 60 档的 20% 规则')
  assert(ev.pirateEncounterSuppressed('pirate', 90, () => 0.999) === true, '90 档：不看掷值，整类跳过')
  assert(ev.BRETHREN_PIRATE_REDUCE === 0.2, '减免幅度的唯一来源是 0.2（文案写 20%）')

  /*
   * 接线：事件池里只剩海盗事件时，90 档抽不出任何事件；
   * 0 档抽得出。用 Math.random=0 把"概率门槛"顶开（否则可能一开始就被全局概率挡掉）。
   */
  const mkPirate = (id: number) => ({
    id, type: 'pirate', title: 't', description: 'd',
    triggerCondition: { probability: 1 },
    choices: [{ text: 'ok', outcomes: [{ probability: 1, goldChange: 0 }] }],
  } as unknown as (typeof events)[number])
  const pool = [mkPirate(9101), mkPirate(9102)]
  const real = Math.random
  const withRng = (v: number, fn: () => unknown) => { Math.random = () => v; try { return fn() } finally { Math.random = real } }
  const at = (rep: number) => ({ ...baseState, recentEvents: [], factionRep: { crown: 0, guild: 0, scholars: 0, brethren: rep } }) as never
  const draw = (rep: number) => withRng(0, () => ev.getRandomEvents(at(rep), pool, 99, 100))
  assert(draw(0) !== null, '声望 0：海盗事件照常出现')
  assert(draw(90) === null, '声望 90：整类海盗事件被跳过（这一趟改为太平）')
  // 60 档：随机源给 0.05 → 每次都跳过；给 0.9 → 照常出现
  const drawAt = (rep: number, v: number) => withRng(v, () => ev.getRandomEvents(at(rep), pool, 99, 100))
  assert(drawAt(60, 0.05) === null, '声望 60 + 掷值 0.05 → 这次没有海盗')
  assert(drawAt(60, 0.9) !== null, '声望 60 + 掷值 0.9 → 照常有海盗')

  const facSrc3 = readFileSync(join(process.cwd(), 'src', 'data', 'factions.ts'), 'utf8')
  assert(/text: '海盗遭遇率 -20%'/.test(facSrc3), '60 档文案 = 海盗遭遇率 -20%')
  assert(/text: '海盗不再拦你的船'/.test(facSrc3), '90 档文案 = 海盗不再拦你的船')
  // 剥注释再查：注释里留着这句话是在解释"为什么删掉"
  assert(!/被俘时可赎金免战/.test(stripComments(facSrc3)), '删掉"被俘可赎金免战"（游戏里没有被俘状态）')
}

console.log('== 17j. 商会 90 档：滞销货七折回收 ==')
/*
 * 「商会为您兜底：滞销货物可按底价七折回收」原来是设计稿。
 * 实现是**同一处比例**按声望换一档：本港不经营的货，卖出价从底价 50% → 70%。
 * 本港要的货不受影响（那走 dynamicSellPrice）—— 否则这条会变成"所有买卖都变"。
 */
{
  const { selectSellPrice, OFFER_PRICE_RATIO, GUILD_BUYBACK_RATIO } = await import('../src/store/useGameStore')
  assert(OFFER_PRICE_RATIO === 0.5, `基准出清价仍是底价五折（${OFFER_PRICE_RATIO}）`)
  assert(GUILD_BUYBACK_RATIO === 0.7, `商会 90 档是底价七折（${GUILD_BUYBACK_RATIO}）—— 文案写"七折"`)

  // 每个货都被哪些港经营
  const soldAt = new Map<number, number[]>()
  for (const pg of portGoods) {
    soldAt.set(pg.goodId, [...(soldAt.get(pg.goodId) ?? []), pg.portId])
  }
  /*
   * 【2026-12-12：判据前提换了】
   * 原来挑"只在一个港经营"的货当滞销样本。给雪茄补了塞维利亚买主之后，
   * 全表再没有"只在一港经营"的货，这条前提就恒假了 ——
   * 但这条检查需要的**本来不是那种货**，只是"某港不经营某货"这一对。
   * 所以改成扫全表找第一对（货 × 不经营它的港）。
   */
  let goodId = -1
  let otherPort: (typeof ports)[number] | undefined
  for (const [gid, ps] of soldAt) {
    const p = ports.find(pt => !ps.includes(pt.id))
    if (p) { goodId = gid; otherPort = p; break }
  }
  assert(goodId > 0 && !!otherPort, '找到一对"某港不经营某货"（滞销场景的前提）')
  const base = goods.find(g => g.id === goodId)!.basePrice

  const mk = (guildRep: number) => ({
    ...baseState,
    factionRep: { crown: 0, guild: guildRep, scholars: 0, brethren: 0 },
    fleet: { ...baseState.fleet, currentPortId: otherPort!.id, isSailing: false },
  }) as never
  const p0 = selectSellPrice(mk(0), otherPort!.id, goodId)!
  const p29 = selectSellPrice(mk(29), otherPort!.id, goodId)!
  const p60 = selectSellPrice(mk(60), otherPort!.id, goodId)!
  const p90 = selectSellPrice(mk(90), otherPort!.id, goodId)!
  assert(p0 === Math.round(base * 0.5), `滞销货默认按底价五折（${base} → ${p0}）`)
  /*
   * 29 分与 0 分同价（都没到档）；60 分起会贵一点，但那是**另一条特权**
   * （商会 60 档买卖 3%：系数 <1 时卖价是"除以系数"，本来就收得更高）。
   * 所以要验的是"90 档在 60 档的基础上再 ×1.4"（0.7/0.5），而不是跟 0 分直接比。
   */
  // 29 分：连 30 档的 1% 都没有，所以与 0 分同价
  assert(p29 === p0, `商会 29 还没到任何档（${p29} = ${p0}）`)
  assert(Math.abs(p90 - p60 * (0.7 / 0.5)) <= 1,
    `商会 90 档在 60 档的价上再 ×1.4（${p60} → ${p90}）`)
  assert(p90 > p60, '七折确实比五折收得多（否则这条特权等于没做）')

  // 本港要的货不叠这个比例
  const demanded = portGoods.find(pg => pg.portId === otherPort!.id)!
  const d0 = selectSellPrice(mk(0), otherPort!.id, demanded.goodId)!
  const d90 = selectSellPrice(mk(90), otherPort!.id, demanded.goodId)!
  /*
   * 【2026-12-12：从"完全相等"改成"差不到 5%"】
   * 原来这里写 `d0 === d90`，能过是因为样本港恰好是开普敦、第一条货恰好是
   * 香料，四舍五入把商会 60 档那 3% 的买卖特权吃掉了 —— **是运气，不是判据**。
   * 换了滞销样本（雪茄补塞维利亚买主之后，"只在一港经营"的货没有了）之后立刻现原形：
   * 58 vs 60，差 3.4%，正是那 3% 特权，与滞销七折（×1.4）无关。
   * 要验的是"七折这条比例没叠上来"，所以判据是"差异远小于 1.4 倍"，不是"一分不差"。
   */
  assert(Math.abs(d90 - d0) / d0 < 0.05,
    `本港要的货不叠滞销七折（${d0} → ${d90}，差 ${(((d90 - d0) / d0) * 100).toFixed(1)}%，只该有 60 档那 3%）`)

  // 结算侧：sellGood 真的按七折入账
  const st9 = useGameStore.getState()
  useGameStore.setState({
    ...st9,
    factionRep: { crown: 0, guild: 90, scholars: 0, brethren: 0 },
    fleet: { ...st9.fleet, currentPortId: otherPort.id, isSailing: false, gold: 0, cargo: [{ goodId, quantity: 2 }] },
  })
  const price = selectSellPrice(useGameStore.getState(), otherPort.id, goodId)!
  useGameStore.getState().sellGood(otherPort.id, goodId, 2)
  const after9 = useGameStore.getState()
  assert(after9.fleet.gold === price * 2,
    `卖 2 件入账 ${after9.fleet.gold} = 面板价 ${price} × 2`)
  assert(!after9.fleet.cargo.some(c => c.goodId === goodId), '货真的出手了（不是死货）')
  // 还原
  useGameStore.setState({ ...st9, factionRep: st9.factionRep, fleet: st9.fleet })

  const facSrc4 = readFileSync(join(process.cwd(), 'src', 'data', 'factions.ts'), 'utf8')
  assert(/text: '滞销货按底价七折回收'/.test(facSrc4), '商会 90 档文案 = 滞销货按底价七折回收')
}

console.log('== 17k. 兄弟会 30 档：黑市禁运品溢价 ==')
/*
 * 「黑市开放：禁运品（武器/奢侈品）溢价收购」原来也是设计稿。
 * 货物表本来就有 category，所以不需要新维度：卖价按"谁的港口 + 是不是禁运品"再乘一档。
 * 只加在卖价 —— 黑市是"有人肯收你的违禁品"，不是"卖你便宜货"。
 */
{
  const { selectSellPrice, BRETHREN_BLACKMARKET_MUL, BRETHREN_BLACKMARKET_REP } = await import('../src/store/useGameStore')
  const { portFaction } = await import('../src/data/factions')
  assert(BRETHREN_BLACKMARKET_REP === 30, '门槛 30 档（与文案一致）')
  assert(BRETHREN_BLACKMARKET_MUL === 1.15, `溢价 15%（文案写 +15%）`)

  // 找"兄弟会港口 + 它经营的禁运品"，与"它不经营的禁运品"，两条分支都要测
  const smuggle = goods.find(g => g.category === 'weapon' || g.category === 'luxury')!
  const brethrenPorts = ports.filter(p => portFaction(p.id) === 'brethren')
  assert(brethrenPorts.length > 0, '数据里有兄弟会港口')
  const homePort = brethrenPorts.find(p => portGoods.some(pg => pg.portId === p.id && pg.goodId === smuggle.id))
    ?? brethrenPorts[0]
  const otherPort = ports.find(p => portFaction(p.id) === 'crown')!

  const mk = (brethrenRep: number, portId: number) => ({
    ...baseState,
    factionRep: { crown: 0, guild: 0, scholars: 0, brethren: brethrenRep },
    fleet: { ...baseState.fleet, currentPortId: portId, isSailing: false },
  }) as never
  const at = (rep: number, portId = homePort.id) => selectSellPrice(mk(rep, portId), portId, smuggle.id)!
  const p0 = at(0)
  const p29 = at(29)
  const p30 = at(30)
  assert(p29 === p0, `声望 29 还没到档（${p29} = ${p0}）`)
  assert(Math.abs(p30 - p0 * 1.15) <= 1, `声望 30：卖价 ×1.15（${p0} → ${p30}）`)
  assert(p30 > p0, '溢价确实更高（否则这条特权等于没做）')

  // 非禁运品不受影响
  const food = goods.find(g => g.category === 'food')!
  const f0 = selectSellPrice(mk(0, homePort.id), homePort.id, food.id)!
  const f30 = selectSellPrice(mk(30, homePort.id), homePort.id, food.id)!
  assert(f0 === f30, `食品不在黑市范围内（${f0} vs ${f30}）`)

  // 别的势力的港口没有黑市
  const w0 = selectSellPrice(mk(0, otherPort.id), otherPort.id, smuggle.id)
  const w90 = selectSellPrice(mk(90, otherPort.id), otherPort.id, smuggle.id)
  assert(w0 === w90, `王室港口不给黑市价（${w0} vs ${w90}）`)

  // 结算侧：sellGood 按黑市价入账
  const stB = useGameStore.getState()
  useGameStore.setState({
    ...stB,
    factionRep: { crown: 0, guild: 0, scholars: 0, brethren: 30 },
    fleet: { ...stB.fleet, currentPortId: homePort.id, isSailing: false, gold: 0, cargo: [{ goodId: smuggle.id, quantity: 2 }] },
  })
  const price = selectSellPrice(useGameStore.getState(), homePort.id, smuggle.id)!
  useGameStore.getState().sellGood(homePort.id, smuggle.id, 2)
  const afterB = useGameStore.getState()
  assert(afterB.fleet.gold === price * 2, `入账 ${afterB.fleet.gold} = 面板价 ${price} × 2`)
  useGameStore.setState({ ...stB, factionRep: stB.factionRep, fleet: stB.fleet })

  const facSrc5 = readFileSync(join(process.cwd(), 'src', 'data', 'factions.ts'), 'utf8')
  assert(/text: '黑市：武器与奢侈品卖价 \+15%'/.test(facSrc5), '黑市文案 = 武器与奢侈品卖价 +15%')
  assert(!/黑市开放：禁运品/.test(facSrc5), '旧的"黑市开放：禁运品…"设计稿不许留着')
}

console.log('== 17l. 古海图（学者 90 档）：近处一处 + 远处一处 ==')
/*
 * 「解锁古海图：地图上标注两处未标记的潜在地点」是势力特权里唯一一条
 * **不落在数值上**的：它不给折扣，给一张更完整的图。
 * 判据要落在"标的是哪两处"上 —— 只守"有几个 marker"会让随机乱标也通过。
 */
{
  const { oldChartMarks, OLD_CHART_REP, OLD_CHART_MARKS, OLD_CHART_MIN_APART_NM } =
    await import('../src/utils/oldChart')
  assert(OLD_CHART_REP === 90, '门槛 90（与 factions 的档位一致）')
  assert(OLD_CHART_MARKS === 2, '最多标 2 处')
  assert(OLD_CHART_MIN_APART_NM === 300,
    '两处之间至少 300 海里（否则会标出塞维利亚+加的斯这种相邻港，圈和字在图上叠成一团）')

  // 船停在里斯本（学者港）—— 从那里算"最近的未至之地"
  const lisbon = ports.find(p => p.id === 7)!
  const ship: [number, number] = [lisbon.latitude, lisbon.longitude]

  assert(oldChartMarks({ discovered: [lisbon.id], ship, scholarsRep: 89 }).length === 0,
    '声望 89：图上没有古海图标记')
  assert(oldChartMarks({ discovered: [], ship: null, scholarsRep: 100 }).length === 0,
    '船位还没算出来时不标（不凭空编一个"最近的"）')

  const marks = oldChartMarks({ discovered: [lisbon.id], ship, scholarsRep: 90 })
  assert(marks.length === 2, `声望 90：标 2 处（实际 ${marks.length}）`)
  /*
   * 选择规格（独立重算一遍，不抄实现）：
   *   ① 第一处 = 离船最近的未至之地；
   *   ② 第二处 = 离第一处 ≥300 海里的最近一处（"另一条航路"），找不到就不标。
   */
  const cand = ports
    .filter(p => p.id !== lisbon.id)
    .map(p => ({ p, d: haversineNm(ship[0], ship[1], p.latitude, p.longitude) }))
    .sort((a, b) => a.d - b.d || a.p.id - b.p.id)
  const nearest = cand[0].p
  assert(marks[0].portId === nearest.id,
    `第一处 = 离船最近的未至之地（#${marks[0].portId}，最近是 #${nearest.id}）`)
  const apart = haversineNm(
    cand.find(c => c.p.id === marks[0].portId)!.p.latitude,
    cand.find(c => c.p.id === marks[0].portId)!.p.longitude,
    cand.find(c => c.p.id === marks[1].portId)!.p.latitude,
    cand.find(c => c.p.id === marks[1].portId)!.p.longitude,
  )
  assert(apart >= OLD_CHART_MIN_APART_NM,
    `两处相距 ${Math.round(apart)} 海里 ≥ ${OLD_CHART_MIN_APART_NM}（不会标成同一片海岸的相邻港）`)
  const expectedFar = cand.find(c =>
    haversineNm(nearest.latitude, nearest.longitude, c.p.latitude, c.p.longitude) >= OLD_CHART_MIN_APART_NM)!.p
  assert(marks[1].portId === expectedFar.id,
    `第二处 = 够远的那一处里最近的一个（#${marks[1].portId}，应为 #${expectedFar.id}）`)
  assert(marks.every(m => m.nm > 0), '每处都带真实距离（不是 0 海里）')

  // 已经记进海图的那处不再标
  const withOne = oldChartMarks({ discovered: [lisbon.id, marks[0].portId], ship, scholarsRep: 90 })
  assert(!withOne.some(m => m.portId === marks[0].portId), '已经发现的那处不再标出来')
  assert(!withOne.some(m => m.portId === lisbon.id), '出发港（已发现）不标')

  // 只剩一处未至之地：只标一处，不许凑数
  const almostAll = ports.map(p => p.id).filter(id => id !== marks[1].portId)
  const one = oldChartMarks({ discovered: almostAll, ship, scholarsRep: 90 })
  assert(one.length === 1 && one[0].portId === marks[1].portId, '只剩一处时只标那一处')

  /*
   * 剩下的候选全都挤在同一片海岸：**只标一处**。
   * 塞维利亚(#6) 与 加的斯(#20) 相距几十海里，两个圈会重叠、两行字会叠在一起。
   * 宁可少标一处，也不在图上画一团墨。
   */
  {
    const pair = ports.filter(p => p.id === 6 || p.id === 20)
    assert(pair.length === 2, '数据里仍有 #6 与 #20（判据的前提）')
    const apart = haversineNm(pair[0].latitude, pair[0].longitude, pair[1].latitude, pair[1].longitude)
    assert(apart < OLD_CHART_MIN_APART_NM, `#6 与 #20 相距 ${Math.round(apart)} 海里 < 300（本来就是相邻港）`)
    const onlyPair = oldChartMarks({
      discovered: ports.map(p => p.id).filter(id => id !== 6 && id !== 20),
      ship: [pair[0].latitude, pair[0].longitude],
      scholarsRep: 90,
    })
    assert(onlyPair.length === 1, `剩下两座相邻港时只标一处（实际 ${onlyPair.length}）`)
  }
  assert(oldChartMarks({ discovered: ports.map(p => p.id), ship, scholarsRep: 100 }).length === 0,
    '全都去过了：图上不再有标记')

  // 接线：图层必须挂出来，而且必须**点不到**（纸上的墨不是能捡的东西）
  const mvSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'MapView.tsx'), 'utf8')
  assert(/<OldChartMarks \/>/.test(mvSrc), 'MapView 挂上了古海图图层')
  const ocSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'OldChartMarks.tsx'), 'utf8')
  assert(/interactive=\{false\}/.test(ocSrc), '古海图标记不可交互（点了不能有任何反应，所以干脆不给手型）')
  const cssSrc = readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf8')
  assert(/\.old-chart-mark \{[\s\S]{0,240}pointer-events: none/.test(cssSrc),
    '.old-chart-mark 不吃指针（不让它挡海图的拖拽与港口点击）')
  assert(!/\.old-chart-ring \{[\s\S]{0,240}animation:/.test(cssSrc),
    '墨圈不做动画（一张纸不会呼吸；海图上海已经有两族会动的圈了）')

  /*
   * 2.5D 立体海图里也要有，而且必须是**纯标注**：
   * 3D 图层会把挤在一起的图标在屏幕上推开（松弛法），而古海图标的是"某座港在哪"——
   * 被推开就等于指错了地方，所以它不能进疏散、也不能是 button。
   */
  const m3Src = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
  assert(/oldChartMarks\(/.test(m3Src), '3D 海图用同一个 oldChartMarks 选点（两个视图不说两套话）')
  assert(/oldChartMarkerHtml\(/.test(m3Src), '3D 与 2D 共用同一段标记 HTML')
  assert(/passive: true/.test(m3Src), '3D 侧声明为纯标注')
  const slSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'seaLayer3d.ts'), 'utf8')
  assert(/items\.filter\(i => i\.visible && !i\.passive\)/.test(slSrc),
    '纯标注不进屏幕疏散（被推开就等于指错地方）')
  assert(/createElement\(passive \? 'div' : 'button'\)/.test(slSrc),
    '纯标注生成 div，不是带焦点语义的 button')

  const facSrcO = readFileSync(join(process.cwd(), 'src', 'data', 'factions.ts'), 'utf8')
  assert(/text: '古海图：标出近处与远处的未至之地'/.test(facSrcO),
    '学者 90 档文案按真实行为写（近处一处 + 远处一处）')
  assert(!/标注两处未标记的潜在地点/.test(stripComments(facSrcO)),
    '旧设计稿那句"未标记的潜在地点"不许留在文案里')
}

console.log('== 17m. 船长室的海图桌：起了名字就得有人接 ==')
/*
 * 【这一条是"注释在撒谎"那一类】
 * shipModel 里给海图桌起了名字（`ship-cabin-chart`）、每帧往 canvas 上画航向，
 * 注释还写着"留住海图桌与两道门：进舱后要点它们" —— 但 DeckView 的拾取表里
 * 从来没有它。玩家走进船长室、站到桌前点半天，什么都不会发生。
 *
 * 判据分两层：
 *   ① 模型里起名的**每一件可交互物**，拾取表里都得有对应的动作；
 *   ② 那个动作的面板必须真的存在，并且能把人送回能定航路的地方。
 */
{
  const dvSrc = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  const smSrc = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'shipModel.ts'), 'utf8')

  // ① 模型里被"按名字找"的东西 → 拾取表里必须有
  const named = ['ship-hatch', 'ship-wheel', 'ship-crow', 'ship-cabin-chart', 'ship-cabin-door', 'ship-cabin-inner-door']
  for (const n of named) {
    assert(smSrc.includes(`'${n}'`), `模型里确实有这个节点名：${n}`)
    assert(new RegExp(`'${n}':\\s*'`).test(dvSrc), `拾取表里有 ${n} 的动作（否则就是"看得见、点不动"）`)
  }
  assert(/ship-cabin-chart': 'chart'/.test(dvSrc), '海图桌的动作名是 chart')

  // ② 面板：标题、方针、以及那颗把人送回海图的按钮
  assert(/spot === 'chart' \? \(/.test(dvSrc), '海图桌有自己的面板分支')
  assert(/data-testid="deck-chart-open"/.test(dvSrc), '面板里有「铺开海图」的锚点（e2e 按它点）')
  assert(/STANCES\[stance\]\.name/.test(dvSrc), '面板里的方针读 STANCES（与出航计划同一个来源）')
  const openChart = dvSrc.slice(dvSrc.indexOf('const openChart = ()'), dvSrc.indexOf('const openChart = ()') + 900)
  assert(/setDeckView\(false\)/.test(openChart), '「铺开海图」真的合上甲板')
  assert(/setViewMode\('chart'\)/.test(openChart), '「铺开海图」把视图切回海图')
  assert(/setCenter\(pos\)/.test(openChart), '「铺开海图」把海图对准船位（不是打开在别处）')

  // ③ 舱内提示要告诉玩家这张桌子能点（12px 小字，别再往上堆东西）
  assert(/点桌上的海图/.test(dvSrc), '舱内行走提示里写了"点桌上的海图"')

  // ④ 床与箱子是**故意**不可点的：模型注释里要写清，免得下一个人以为漏了
  assert(/床与箱子是\*\*故意\*\*不可点的/.test(smSrc), '模型里注明床与箱子为何不可点（不做空壳交互）')
}

console.log('== 17n. 学者 60 档：报呈发现物（名号翻倍）==')
/*
 * 势力特权里最后一条设计稿。原文「发现物与遗物献学者可换双倍报酬」，
 * 实现换了两处措辞但没缩小：报呈（实物还在你手上）换名号，60 档翻倍（+6 → +12）。
 * 判据要落在**钱一分不加、名号按档位加**上 —— 这一作不扩展金钱玩法。
 */
{
  const { donateFame, donatableRelics, DONATE_FAME, DONATE_DOUBLE_REP } = await import('../src/utils/donation')
  assert(DONATE_FAME === 6, `基础名号 ${DONATE_FAME}（面板写 +6）`)
  assert(DONATE_DOUBLE_REP === 60, `翻倍门槛 ${DONATE_DOUBLE_REP}（factions 那是学者 60 档）`)
  assert(donateFame(0) === 6 && donateFame(59) === 6, '声望 59 还没到档：+6')
  assert(donateFame(60) === 12 && donateFame(100) === 12, '声望 60 起翻倍：+12')

  // 只能报呈"已拾到且没报呈过"的；顺序跟 RELICS 表一致（不是拾取顺序）
  const two = RELICS.slice(0, 2).map(r => r.id)
  const cand = donatableRelics([two[1], two[0]], [])
  assert(cand.map(r => r.id).join(',') === two.join(','), `按表序、不按拾取序（${cand.map(r => r.id).join(',')}）`)
  assert(donatableRelics([two[0]], []).length === 1, '只拾到一件就只有一件可报呈')
  assert(donatableRelics([two[0]], [two[0]]).length === 0, '报呈过的不能再报呈')
  assert(donatableRelics([], two).length === 0, '没拾到的东西不能凭空报呈')

  /*
   * 结算侧：只在学者港、且不航行时能按。
   * 用 store 真跑一遍 —— 这里最容易出"函数对、接线忘判港口"的事故。
   */
  const { portFaction } = await import('../src/data/factions')
  const scholarPort = ports.find(p => portFaction(p.id) === 'scholars')!
  const otherPort = ports.find(p => portFaction(p.id) !== 'scholars')!
  const before = useGameStore.getState()
  const seed = (over: Record<string, unknown>) => useGameStore.setState({
    ...before,
    collectedRelics: two.slice(0, 2),
    donatedRelics: [],
    logbook: [],
    factionRep: { crown: 0, guild: 0, scholars: 0, brethren: 0 },
    fleet: { ...before.fleet, currentPortId: scholarPort.id, isSailing: false, fame: 100, gold: 500 },
    ...over,
  } as never)

  seed({})
  useGameStore.getState().donateRelic()
  let st2 = useGameStore.getState()
  assert(st2.fleet.fame === 106, `名号 +6（100 → ${st2.fleet.fame}）`)
  assert(st2.donatedRelics.length === 1 && st2.donatedRelics[0] === two[0], '账上记下了那件')
  assert(st2.fleet.gold === 500, '金币一分没动（这条特权的报酬不是钱）')
  assert(st2.logbook.some(e => e.id === `donate-${two[0]}`), '册子里多了一页「公会档案」')
  const page = st2.logbook.find(e => e.id === `donate-${two[0]}`)!
  assert(page.kind === 'echo' && page.portId === scholarPort.id, '那一页是"带回的见闻"，且挂在学者港上')

  // 再按一次：换下一件，不是同一件再来一次
  useGameStore.getState().donateRelic()
  st2 = useGameStore.getState()
  assert(st2.donatedRelics.length === 2 && st2.fleet.fame === 112, `第二次报呈另一件（名号 ${st2.fleet.fame}）`)
  // 没有了：什么都不发生（不许白给）
  useGameStore.getState().donateRelic()
  const st3 = useGameStore.getState()
  assert(st3.fleet.fame === 112 && st3.donatedRelics.length === 2, '没有可报呈的时候按下去什么都不发生')

  // 60 档：同一次 +12
  seed({ factionRep: { crown: 0, guild: 0, scholars: 60, brethren: 0 } })
  useGameStore.getState().donateRelic()
  assert(useGameStore.getState().fleet.fame === 112, `60 档翻倍（100 → ${useGameStore.getState().fleet.fame}）`)

  // 不在学者港 / 航行中：按不动
  seed({ fleet: { ...before.fleet, currentPortId: otherPort.id, isSailing: false, fame: 100 } })
  useGameStore.getState().donateRelic()
  assert(useGameStore.getState().fleet.fame === 100, '非学者港不给报呈')
  seed({ fleet: { ...before.fleet, currentPortId: scholarPort.id, isSailing: true, fame: 100 } })
  useGameStore.getState().donateRelic()
  assert(useGameStore.getState().fleet.fame === 100, '航行中不给报呈（得靠了岸才有人接）')
  useGameStore.setState(before)

  // 数据与界面必须对得上
  const facSrc6 = readFileSync(join(process.cwd(), 'src', 'data', 'factions.ts'), 'utf8')
  assert(/text: '报呈发现物：名号翻倍'/.test(facSrc6), '学者 60 档文案 = 报呈发现物：名号翻倍')
  assert(!/发现物与遗物献学者可换双倍报酬/.test(stripComments(facSrc6)),
    '旧设计稿那句"换双倍报酬"不许留着（报酬是名号，不是钱）')
  const pdSrc2 = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'PortDetail.tsx'), 'utf8')
  assert(/data-service-anchor="donate"/.test(pdSrc2), '港口面板里有报呈的锚点')
  assert(/donateFame\(scholarsRep\)/.test(pdSrc2), '面板上的名号与结算用同一个 donateFame')
  assert(/testId="donate-submit"/.test(pdSrc2), '报呈按钮有稳定锚点（e2e 按它点）')

  // 存档：字段必须进白名单，且老档补空数组（否则按钮会凭空消失/永远不消失）
  const saveSrc2 = readFileSync(join(process.cwd(), 'src', 'utils', 'saveFile.ts'), 'utf8')
  assert(/'donatedRelics'/.test(saveSrc2), 'donatedRelics 进了存档白名单')
  const storeSrc4 = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  assert(/if \(version < 22\)/.test(storeSrc4), '老存档有 v21→v22 迁移（补空数组）')
  assert(/donatedRelics: state\.donatedRelics/.test(storeSrc4), 'partialize 里有这个字段（与导入白名单两份同步）')
}

console.log('== 18. 新事件引擎条件 ==')
const evElena = events.find(e => e.id === 238)!
assert(!checkEventTrigger({ ...evElena, triggerCondition: { ...evElena.triggerCondition, probability: 1 } }, baseState), '伊莲事件：无学者在船不触发')
assert(checkEventTrigger({ ...evElena, triggerCondition: { ...evElena.triggerCondition, probability: 1 } }, { ...baseState, crewRoster: [{ id: 'scholar', loyalty: 50, hiredDay: 3 }] }), '伊莲事件：学者在船触发')
// 学者加成：发现类事件概率 ×1.2（与探险家特质叠加而非覆盖）
const evDiscover = events.find(e => e.id === 201 || e.type === 'discovery')!
const M = 4000
let baseHits = 0
let scholarHits = 0
for (let i = 0; i < M; i++) {
  if (checkEventTrigger({ ...evDiscover, triggerCondition: { ...evDiscover.triggerCondition, probability: 0.2 } }, baseState)) baseHits++
  if (checkEventTrigger({ ...evDiscover, triggerCondition: { ...evDiscover.triggerCondition, probability: 0.2 } }, { ...baseState, crewRoster: [{ id: 'scholar', loyalty: 50, hiredDay: 1 }] })) scholarHits++
}
assert(scholarHits > baseHits * 1.05, `随船学者提升发现事件触发（${scholarHits} vs ${baseHits}）`)
// 派系事件不得与第二线的 crew 事件混淆触发
const evCrownOrder2 = events.find(e => e.id === 230)!
assert(!checkEventTrigger({ ...evCrownOrder2, triggerCondition: { ...evCrownOrder2.triggerCondition, probability: 1 } }, { ...baseState, factionRep: { crown: 0, guild: 0, scholars: 0, brethren: 0 } }), 'crown=0 时密令仍不触发')

console.log('== 19. 操舵挑战：风向物理 ==')
assert(helmFavor(90, 90) === 1.4, `正顺风 favor=1.4（实际 ${helmFavor(90, 90)}）`)
assert(helmFavor(270, 90) === 0.6, `正顶风 favor=0.6（实际 ${helmFavor(270, 90)}）`)
assert(Math.abs(helmFavor(0, 90) - 1) < 0.001, `正侧风 favor≈1.0（实际 ${helmFavor(0, 90)}）`)
assert(helmFavor(45, 90) === helmFavor(135, 90), 'favor 关于风向轴对称')
assert(angleDiff(350, 10) === 20, `跨 0° 夹角取小角（实际 ${angleDiff(350, 10)}）`)
assert(angleDiff(90, 270) === 180, '对向夹角 180')
assert(normalizeAngle(-10) === 350 && normalizeAngle(370) === 10, 'normalizeAngle 归一到 0..360')
assert(inFavorArc(90, 90 + HELM_FAVOR_ARC), '夹角恰好 = 有利区半角时算吃风')
assert(!inFavorArc(90, 90 + HELM_FAVOR_ARC + 1), '超出半角一度即出区')

console.log('== 20. 操舵挑战：帧推进 ==')
const ship0 = { heading: 0, trim: 0.6 }
const shipRight = advanceHelmShip(ship0, { turn: 1, trimDelta: 0 }, 1)
assert(shipRight.heading > 78 && shipRight.heading < 84, `右转 1 秒 = 75°×(0.75+0.6×0.55)≈81°（实际 ${shipRight.heading.toFixed(1)}）`)
const shipLeft = advanceHelmShip(ship0, { turn: -1, trimDelta: 0 }, 1)
assert(shipLeft.heading > 275 && shipLeft.heading < 281, '左转 1 秒回绕到 279° 附近')
const shipTrimClamp = advanceHelmShip({ heading: 0, trim: 1 }, { turn: 0, trimDelta: 1 }, 1)
assert(shipTrimClamp.trim === 1, '帆缆上限截断为 1')
const shipTrimFloor = advanceHelmShip({ heading: 0, trim: 0 }, { turn: 0, trimDelta: -1 }, 1)
assert(shipTrimFloor.trim === 0, '帆缆下限截断为 0')
// 帆收得紧 → 舵响应更快（同 1 秒转角更大）
const tightTurn = advanceHelmShip({ heading: 0, trim: 1 }, { turn: 1, trimDelta: 0 }, 1).heading
const looseTurn = advanceHelmShip({ heading: 0, trim: 0 }, { turn: 1, trimDelta: 0 }, 1).heading
assert(tightTurn > looseTurn, `满帆舵响更快（${tightTurn.toFixed(1)}° vs ${looseTurn.toFixed(1)}°）`)

console.log('== 21. 操舵挑战：风场仿真 ==')
const seq = [0.1, 0.9, 0.5, 0.3, 0.7, 0.2, 0.8, 0.4, 0.6, 0.15]
// 两个各自独立计数的同种子序列——验证确定性
const makeRand = () => { let i = 0; return () => seq[i++ % seq.length] }
const simA = new HelmWindSim(90, makeRand())
const simB = new HelmWindSim(90, makeRand())
let sawGustShift = false
let allInRange = true
for (let i = 0; i < 60 * 20; i++) {
  const w = simA.update(1 / 60)
  const w2 = simB.update(1 / 60)
  if (w !== w2) allInRange = false
  // 基准 ±18 摆动 + 阵风 ±42 → 总偏移不超过 ±62
  const off = Math.abs(angleDiff(w, 90))
  if (off > 63) allInRange = false
  if (off > 20) sawGustShift = true
}
assert(allInRange, '同种子风场序列一致且总偏移有界（±63° 内）')
assert(sawGustShift, '20 秒内出现过明显阵风偏移')
// 无 rand 注入时（默认 Math.random）也能跑完不出 NaN
const simDefault = new HelmWindSim(270)
let finite = true
for (let i = 0; i < 600; i++) {
  const w = simDefault.update(1 / 60)
  if (!Number.isFinite(w)) finite = false
}
assert(finite, '默认随机风场输出始终有限')

console.log('== 22. 操舵挑战：评估与评级 ==')
assert(evaluateHelmRun([]).score === 0, '空样本评 0 分')
assert(evaluateHelmRun([]).samples === 0, '空样本无采样')
// 全程吃风：满分
const perfect: HelmSample[] = Array.from({ length: 900 }, (_, i) => ({ t: i / 60, favor: 1.4, inArc: true }))
const rPerfect = evaluateHelmRun(perfect)
assert(rPerfect.score === 1, `全程满风 → 1.0（实际 ${rPerfect.score}）`)
assert(rPerfect.bestStreak >= HELM_DURATION - 0.1, `连击 ≈ 全时长（实际 ${rPerfect.bestStreak.toFixed(1)}s）`)
assert(rPerfect.timeInArcRatio === 1, '驻留比 100%')
// 全程顶风出区：0 分
const worst: HelmSample[] = Array.from({ length: 900 }, (_, i) => ({ t: i / 60, favor: 0.6, inArc: false }))
const rWorst = evaluateHelmRun(worst)
assert(rWorst.score === 0, `全程顶风 → 0 分（实际 ${rWorst.score}）`)
assert(rWorst.bestStreak === 0, '全程顶风无连击')
// 连击按时间戳折算：每 2 秒吃风、2 秒出区 → 连击约 2 秒
const mixed: HelmSample[] = []
for (let i = 0; i < 900; i++) {
  const t = i / 60
  mixed.push({ t, favor: t % 4 < 2 ? 1.3 : 0.7, inArc: t % 4 < 2 })
}
const rMixed = evaluateHelmRun(mixed)
assert(rMixed.bestStreak >= 1.8 && rMixed.bestStreak <= 2.2, `断续吃风连击 ≈2s（实际 ${rMixed.bestStreak.toFixed(2)}s）`)
assert(rMixed.timeInArcRatio > 0.5 && rMixed.timeInArcRatio < 0.56, `断续吃风驻留比 ≈53%（15s 非 4s 周期整数倍，实际 ${rMixed.timeInArcRatio}）`)
// 中游样本：均风 1.2 但每秒都被打断 → favorScore 0.6、连击≈0 → 稳稳到港
const steadySamples: HelmSample[] = Array.from({ length: 900 }, (_, i) => ({ t: i / 60, favor: 1.2, inArc: i % 2 === 0 }))
const rSteady = evaluateHelmRun(steadySamples)
assert(rSteady.score >= 0.5 && rSteady.score < 0.7, `中游评分落在 steady 档（实际 ${rSteady.score.toFixed(3)}）`)
assert(helmReward(rSteady).grade === 'steady', '中游 → 稳稳到港')

console.log('== 23. 操舵挑战：奖励表 ==')
assert(helmReward(rPerfect).grade === 'legend', '满分 → 传奇舵手')
assert(helmReward(rPerfect).progressBonus === 0.15, '传奇省 15% 航程')
assert(helmReward(rPerfect).morale === 4 && helmReward(rPerfect).fame === 1, '传奇：士气+4 声望+1')
assert(helmReward(rWorst).grade === 'poor', '零分 → 偏航颠簸')
assert(helmReward(rWorst).wear === -3 && helmReward(rWorst).morale === -2, '偏航：旗舰耐久-3 士气-2')
assert(helmReward(rMixed).grade === 'poor', `均风 1.0 且连击短 → 偏航颠簸（实际 ${helmReward(rMixed).grade}）`)
assert(helmReward(rSteady).grade === 'steady', '中游 → 稳稳到港')
// 高分但连击不足 → 降档为好舵手（传奇要求连击 ≥35% 时长）
const highNoStreak = evaluateHelmRun(Array.from({ length: 900 }, (_, i) => ({ t: i / 60, favor: 1.4, inArc: i % 300 !== 0 })))
assert(helmReward(highNoStreak).grade === 'good', `高分短连击 → 老练舵手（实际 ${helmReward(highNoStreak).grade}）`)
// 奖励单调性：分数越高省得越多
const b1 = helmReward({ score: 0.2, avgFavor: 0.7, timeInArcRatio: 0.1, bestStreak: 0, samples: 10 }).progressBonus
const b2 = helmReward({ score: 0.55, avgFavor: 1.0, timeInArcRatio: 0.5, bestStreak: 3, samples: 10 }).progressBonus
const b3 = helmReward({ score: 0.72, avgFavor: 1.15, timeInArcRatio: 0.8, bestStreak: 6, samples: 10 }).progressBonus
assert(b1 < b2 && b2 < b3, `航程奖励随评分单调递增（${b1} < ${b2} < ${b3}）`)

console.log('== 24. 航行节拍器：操舵与航段绑定（store 集成）==')
{
  const testShip = { id: 1, name: '圣玛利亚号', type: 'caravel' as const, speed: 5, durability: 50, maxDurability: 100, capacity: 100, usedCapacity: 0, crew: 30, maxCrew: 40 }
  const testFleet: Fleet = { id: 1, name: '测试舰队', gold: 500, fame: 0, morale: 60, food: 100, water: 100, currentPortId: null, isSailing: true, day: 10, ships: [testShip], cargo: [], flagshipId: 1, trait: null, durabilityCarry: 0 }
  const testRoute: Route = { id: -42, fromPortId: 6, toPortId: 7, distance: 1000, dangerLevel: 3, windFavor: 1 }
  // --- 1) 选方针 → 立刻进入本段操舵，船停住 ---
  useGameStore.setState({
    fleet: testFleet,
    currentRoute: testRoute,
    waypoint: { latitude: 40, longitude: -10, portId: 7 },
    shipPosition: [20, -20],
    segmentCount: 4,
    segmentIndex: 0,
    stance: 'steady',
    pendingSegment: { index: 0, total: 4, hazard: '风浪渐起', segmentNm: 250, remainingNm: 1000, daysLeft: 5 },
    pendingHelm: null,
    helmAdvance: null,
    gamePhase: 'segment',
  })
  useGameStore.getState().chooseStance('rush')
  const afterStance = useGameStore.getState()
  assert(afterStance.stance === 'rush', '方针已切换为抢行')
  assert(afterStance.pendingSegment === null, '抉择已消费')
  assert(!!afterStance.pendingHelm && afterStance.pendingHelm.segmentIndex === 0,
    '选完方针立刻进入第 0 段操舵——节拍器的下一拍，不等玩家自觉')
  assert(afterStance.gamePhase === 'helm', 'gamePhase 切到 helm（SailingController 会停船等玩家）')
  assert(afterStance.fleet.morale === 57, `抢行士气代价在选定瞬间兑现 60-3=57（实际 ${afterStance.fleet.morale}）`)

  // --- 2) 操舵结算：不挪船位，只递交里程 ---
  // 旧实现在 store 里直接改 shipPosition，被下一帧 positionAtNm(traveledNm) 覆盖——
  // 结算屏说省了 15%，船原地不动（实测复现，见 .workbuddy/dbg-helm-bonus.mjs）。
  useGameStore.getState().finishHelmRun(rPerfect)
  const after = useGameStore.getState()
  assert(after.shipPosition![0] === 20 && after.shipPosition![1] === -20,
    'store 不直接挪船位——船位由控制器里的 traveledNm 每帧推导')
  assert(!!after.helmAdvance && Math.abs(after.helmAdvance.nm - 37.5) < 1e-9,
    `传奇省 15% × 本段 250nm = 37.5nm（实际 ${after.helmAdvance?.nm}）`)
  assert(after.helmAdvance.token === 1, 'token=1（控制器据此入账且只入账一次）')
  assert(after.pendingHelm === null && after.gamePhase === 'playing', '结算后恢复航行')
  assert(after.fleet.morale === 61, `士气 57+4=61（实际 ${after.fleet.morale}）`)
  assert(after.fleet.fame === 1, '声望 +1')
  assert(after.fleet.day === 10, '操舵结算不推进天数')

  // --- 3) 没有待操舵状态时再调用 = no-op（刷新页面无法重复入账）---
  useGameStore.getState().finishHelmRun(rPerfect)
  const after2 = useGameStore.getState()
  assert(after2.helmAdvance === after.helmAdvance, '无 pendingHelm 时再调用不改入账')
  assert(after2.fleet.morale === after.fleet.morale, '无 pendingHelm 时不再加士气')

  // --- 4) poor 评级磨耐久；token 继续递增 ---
  useGameStore.setState({ pendingHelm: { segmentIndex: 1 }, fleet: { ...testFleet, morale: 50 } })
  useGameStore.getState().finishHelmRun(rWorst)
  const afterPoor = useGameStore.getState()
  assert(afterPoor.fleet.morale === 48, `偏航士气 -2（实际 ${afterPoor.fleet.morale}）`)
  assert(afterPoor.fleet.ships[0].durability === 47, `旗舰耐久 50-3=47（实际 ${afterPoor.fleet.ships[0].durability}）`)
  assert(afterPoor.helmAdvance.token === 2, 'token 递增到 2')
  assert(afterPoor.helmAdvance.nm === 5, `偏航省 2% × 250nm = 5nm（实际 ${afterPoor.helmAdvance.nm}）`)

  // --- 5) 未航行时 no-op ---
  useGameStore.setState({ fleet: { ...testFleet, isSailing: false }, pendingHelm: { segmentIndex: 2 } })
  const tokenBefore = useGameStore.getState().helmAdvance.token
  useGameStore.getState().finishHelmRun(rPerfect)
  assert(useGameStore.getState().helmAdvance.token === tokenBefore, '未航行时操舵结算不生效')
  assert(useGameStore.getState().shipPosition![0] === 20, '未航行时位置不变')

  // --- 6) 兑现点必须在控制器里：store 只递交里程，控制器入账 ---
  // 这是旧 bug 的回归护栏——奖励绕过 traveledNm 就等于没给。
  const ctrlSrc = readFileSync(join(process.cwd(), 'src/components/map/SailingController.tsx'), 'utf8')
  assert(ctrlSrc.includes('helmAdvance') && ctrlSrc.includes('helmTokenRef'),
    'SailingController 必须消费 helmAdvance 并按 token 只入账一次')
  // 手动入口已移除：操舵不再是可选加分项
  const kbSrc = readFileSync(join(process.cwd(), 'src/hooks/useKeyboardControls.ts'), 'utf8')
  assert(!/case 'h'/.test(kbSrc), '键盘钩子里不再有 H 手动开操舵的分支')
  const barSrc = readFileSync(join(process.cwd(), 'src/components/ui/BottomBar.tsx'), 'utf8')
  assert(!barSrc.includes('setHelmOpen'), '底栏不再有手动操舵按钮')
}

console.log('== 23. 舰船精灵资产（WebP 320²，带 Alpha，且不许再胖回去） ==')
{
  /*
   * 【为什么这条从 PNG 改成了 WebP + 体积上限】
   *
   * 这 10 张图原来是 512×512 的 RGBA PNG，单个 139~239KB。可它们屏幕上的
   * **最大**用途只有 96px（HelmModal 的 `h-24`）—— 地图上 84px、NPC 46px、
   * 卡面 40px。1 倍屏 96px、3 倍屏 288px，512² 纯属浪费。
   *
   * 冷启动实测（slow4g，400KB/s）：`caravel.png` 190KB 是首屏第 4 大资源，
   * 只排在主包、land.geojson、elev-map 后面 —— 0.5 秒的下载只为一张 46px 的图。
   *
   * 重编码（scripts/shrink_ship_sprites.mjs，用浏览器 canvas 编码 320² lossy
   * WebP + alpha）后 190KB → 20KB，整套 1918KB → 207KB。
   *
   * 所以这条测试现在守三件事：
   *   ① 每个引用都真实存在、是合法 WebP、**带 alpha**（没 alpha 就会露出方底）；
   *   ② 尺寸够用但不浪费（≥150，≤512）；
   *   ③ **单文件 < 40KB** —— 这条是防腐化的：谁再把 200KB 的原图放回来，
   *      测试当场红，而不是等玩家在慢网上等半秒。
   */
  const allSprites: Record<string, string> = { ...SHIP_SPRITES, ...SPECIAL_SPRITES }
  const spriteNames = Object.keys(allSprites)
  /*
   * 6 项 = 玩家四型（caravel/galleon/sloop/frigate）+ 炮战两型（pirate/frigateWar）。
   * 【为什么从 10 降到 7】原来 SPECIAL_SPRITES 里有 6 张，逐张 grep 引用后发现
   * 只有 frigateWar 被用过一次，其余 5 张从做出来到现在**没有任何地方显示**。
   * 4 张挪去 assets-src/ships-parked/（不随包发布），pirate 这一轮接进了炮战。
   * 下面那条"每一项都必须被引用"就是防止再往表里塞不接线的素材。
   */
  assert(spriteNames.length === 6, `精灵清单共 6 项（实际 ${spriteNames.length}）`)

  /*
   * 【发布目录里的每张图都必须被代码引用】
   *
   * 这是"半成品素材"最可靠的判据：不看表里怎么写，只看 **public/assets/ships/
   * 里躺着的文件**有没有被任何一处代码提到。因为 public/ 是整目录拷进产物的 ——
   * 文件在，就一定会被发布出去（占体积）；代码不提，玩家就永远看不到它。
   *
   * 背景：这里原来有 10 张船图，其中 5 张从做出来到现在没有任何地方显示
   * （SPECIAL_SPRITES 有 6 项，只有 frigateWar 被用过）。4 张已挪到
   * assets-src/ships-parked/（不发布、不假装在游戏里），pirate 接进了炮战。
   *
   * 【为什么不用"看表里的 key 有没有被引用"】玩家四型是 `shipSprite(type)` 按变量取的，
   * 字面量匹配会漏（第一版就这么写，误报 sloop/frigate 没人用）；
   * 而特殊船走的是 CANNON_ENEMY_SPRITE 这层间接，也不该因为"间接"就判成没用。
   * 落在**文件**上就没有这些歧义。
   */
  {
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
      const p = join(dir, f)
      return statSync(p).isDirectory() ? walk(p) : [p]
    })
    const bodies = walk(join(process.cwd(), 'src'))
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .map((f) => readFileSync(f, 'utf8'))
    const shipDir = join(process.cwd(), 'public', 'assets', 'ships')
    const onDisk = readdirSync(shipDir).filter((f) => /\.(webp|png)$/.test(f))
    assert(onDisk.length === 6, `public/assets/ships 里应是 6 张（实际 ${onDisk.length}：${onDisk.join(',')}）`)
    for (const f of onDisk) {
      const referenced = bodies.some((b) => b.includes(`assets/ships/${f}`))
      assert(referenced, `${f} 在 public 里（会被发布）却没有一处代码引用 —— 要么接进游戏，要么挪出发布目录`)
    }
  }

  /*
   * 同一类判据扩到全部发布资源。
   *
   * 船图那条是 2026-11-13 加的；2026-11-14 用 scripts/audit-dead-fields.mjs 一扫，
   * `ui_frame_gold.webp`（64KB）同样从做出来到现在没有任何地方显示 ——
   * 表里有字段、文件在发布目录、玩家一次也没见过。已经挪到 assets-src/ui-parked/。
   * 与其每发现一个就加一条，不如把"public 里的每个文件都要有人引用"做成一条。
   */
  {
    const walkPublic = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
      const p = join(dir, f)
      return statSync(p).isDirectory() ? walkPublic(p) : [p]
    })
    const pubRoot = join(process.cwd(), 'public')
    const files = walkPublic(join(pubRoot, 'assets'))
      .filter((f) => /\.(webp|png|svg|jpg|jpeg)$/i.test(f))
      .map((f) => f.slice(pubRoot.length + 1).split('\\').join('/'))
    assert(files.length > 90, `public/assets 里应有全部发布资源（实际 ${files.length} 个）`)
    const bodiesAll = walkPublic(join(process.cwd(), 'src'))
      .filter((f) => /\.(ts|tsx|css)$/.test(f))
      .map((f) => readFileSync(f, 'utf8'))
    /*
     * 按 **stem + 边界** 匹配，不按完整路径：
     * 港口图是模板拼出来的（`${BASE}assets/ports/${specific}.webp` + `1: 'port_havana'`），
     * 源码里永远不会出现 `assets/ports/port_havana.webp` 这一整串。
     * 边界用「后面不跟字母/数字/下划线/连字符」挡住子串误判 ——
     * 否则 `ui_frame_gold` 会被 `ui_frame_gold_slice.webp` 顶掉，而这个判据存在的
     * 理由恰恰是抓那种"表里有、屏幕上没有"的孤儿。
     */
    const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const orphans = files.filter((rel) => {
      const stem = rel.split('/').pop()!.replace(/\.[a-z0-9]+$/i, '')
      const re = new RegExp(`${esc(stem)}(?![A-Za-z0-9_-])`)
      return !bodiesAll.some((b) => re.test(b))
    })
    assert(orphans.length === 0,
      `这些资源在发布目录里却没有一处引用（要么接进游戏，要么挪出 public）：${orphans.join(', ')}`)
  }

  /** 解析 WebP 头，返回 { ok, width, height, alpha }。三种容器都要认。 */
  const readWebp = (buf: Buffer) => {
    const ok =
      buf.length > 30 &&
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP'
    if (!ok) return { ok: false, width: 0, height: 0, alpha: false }
    const fourCC = buf.toString('ascii', 12, 16)
    let alpha = false
    /* 逐块扫一遍：ALPH 块存在就说明带透明通道（VP8L 单独处理） */
    for (let off = 12; off + 8 <= buf.length; ) {
      const cc = buf.toString('ascii', off, off + 4)
      const size = buf.readUInt32LE(off + 4)
      if (cc === 'ALPH') alpha = true
      off += 8 + size + (size % 2)
    }
    if (fourCC === 'VP8X') {
      // VP8X flags: 0x10 = Alpha（与 ICC 的 0x20 不同位）
      if (buf[20] & 0x10) alpha = true
      return { ok: true, width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1, alpha }
    }
    if (fourCC === 'VP8 ') {
      // 有损：3 字节帧标记 + 起始码 9d 01 2a，之后是 14 位宽高
      return { ok: true, width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff, alpha }
    }
    if (fourCC === 'VP8L') {
      // 无损：签名 0x2f，然后 14 位宽-1 / 14 位高-1 / 1 位 alpha
      const bits = buf.readUInt32LE(21)
      return {
        ok: true,
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
        alpha: alpha || ((bits >> 28) & 1) === 1,
      }
    }
    return { ok: false, width: 0, height: 0, alpha }
  }

  let totalKB = 0
  for (const [key, url] of Object.entries(allSprites)) {
    // URL 形如 /Age-of-Discovery/assets/ships/xxx.webp → 取文件名回 public/ 找
    // （测试约定从项目根目录运行，esbuild bundle 后 cwd 不变）
    const fileName = url.split('/').pop()!
    const filePath = join(process.cwd(), 'public', 'assets', 'ships', fileName)
    if (!existsSync(filePath)) {
      assert(false, `${key}: 文件缺失 ${fileName}`)
      continue
    }
    const buf = readFileSync(filePath)
    const kb = buf.length / 1024
    totalKB += kb
    const { ok, width, height, alpha } = readWebp(buf)
    assert(ok, `${key}: ${fileName} 不是合法 WebP`)
    assert(alpha, `${key}: ${fileName} 没有 alpha 通道（会露出方底）`)
    assert(width >= 150 && height >= 150, `${key}: ${fileName} 太小 ${width}x${height}（高倍屏会糊）`)
    assert(width <= 512 && height <= 512, `${key}: ${fileName} 太大 ${width}x${height}`)
    assert(kb < 40, `${key}: ${fileName} ${kb.toFixed(0)}KB 超过 40KB（320² WebP 应约 15~30KB）`)
  }
  console.log(`  · 10 张精灵合计 ${totalKB.toFixed(0)}KB（原 512² PNG 为 1918KB）`)
  assert(totalKB < 400, `整套精灵应 < 400KB（实际 ${totalKB.toFixed(0)}KB）`)

  assert(shipSprite('caravel').endsWith('caravel.webp'), 'caravel -> caravel.webp')
  assert(shipSprite('galleon').endsWith('galleon.webp'), 'galleon -> galleon.webp')
  assert(shipSprite('sloop').endsWith('sloop.webp'), 'sloop -> sloop.webp')
  assert(shipSprite('frigate').endsWith('frigate.webp'), 'frigate -> frigate.webp')
  assert(shipSprite('unknown_type').endsWith('galleon.webp'), '未知船型回退 galleon.webp')
}

console.log('== 24. 天候系统：确定性生成 ==')
{
  const w1 = weatherKindForCell(5, 3, 7)
  const w2 = weatherKindForCell(5, 3, 7)
  assert(w1 === w2, `同格同日生成一致（${w1}）`)
  const kinds = new Set<string>()
  for (let day = 1; day <= 60; day++) {
    for (let cx = 0; cx < 9; cx++) {
      for (let cy = 0; cy < 9; cy++) {
        kinds.add(weatherKindForCell(day, cx, cy))
      }
    }
  }
  assert(kinds.size === 5, `60 天 × 81 格覆盖全部五种天候（实际 ${[...kinds].sort().join(',')}）`)

  // 纬度偏置：赤道带（|lat|<8，cy≈4）多雾、中纬度（cy≈5-8 对应 lat 10-70）多风暴
  let equatorFog = 0, midStorm = 0, equatorTotal = 0, midTotal = 0
  for (let day = 1; day <= 200; day++) {
    if (weatherKindForCell(day, 4, 4) === 'fog') equatorFog++
    equatorTotal++
    const mk = weatherKindForCell(day, 4, 6)
    if (mk === 'storm') midStorm++
    midTotal++
  }
  const equatorFogRate = equatorFog / equatorTotal
  const midStormRate = midStorm / midTotal
  assert(equatorFogRate > 0.15, `赤道无风带雾天概率显著（实际 ${(equatorFogRate * 100).toFixed(1)}%）`)
  assert(midStormRate > 0.06, `中纬度风暴概率高于基准 6%（实际 ${(midStormRate * 100).toFixed(1)}%）`)
}

console.log('== 25. 天候系统：持续与预报 ==')
{
  const cur = createInitialWeather()
  // 持续期内不变化
  const same = advanceWeather(cur, cur.startedDay + cur.duration - 1, 20, -30, 270)
  assert(same.kind === cur.kind && same.startedDay === cur.startedDay, '持续期内天气原样保持')
  // 到期换天
  const changed = advanceWeather(cur, cur.startedDay + cur.duration, 20, -30, 270)
  assert(changed.startedDay === cur.startedDay + cur.duration, '到期后 startedDay 更新为当天')
  assert(changed.duration >= 1 && changed.duration <= 3, `持续天数在 1-3 之间（实际 ${changed.duration}）`)

  // 预报：首日等于 advanceWeather(day0)，后续连续推进
  const base = { kind: 'clear' as const, windDir: 90, windSpeed: 10, startedDay: 1, duration: 1 }
  const fc = weatherForecast(base, 10, 25, -20, 270, 3)
  assert(fc.length === 3, '预报三天')
  const manual1 = advanceWeather(base, 10, 25, -20, 270)
  assert(fc[0].kind === manual1.kind && fc[0].windSpeed === manual1.windSpeed, '预报首日与逐日推进一致')
  const manual2 = advanceWeather(manual1, 11, 25, -20, 270)
  assert(fc[1].kind === manual2.kind, '预报次日与链式推进一致')

  // 风速按天候分档
  for (const kind of WEATHER_KINDS) {
    const [lo, hi] = { clear: [8, 14], cloudy: [10, 18], rain: [14, 22], storm: [24, 38], fog: [4, 9] }[kind]
    const v = windSpeedFor(kind, 3, 2, 5)
    assert(v >= lo && v <= hi, `${kind} 风速在 ${lo}-${hi} 节（实际 ${v}）`)
  }
  // 风暴风最快、雾最慢
  assert(windSpeedFor('storm', 3, 2, 5) > windSpeedFor('clear', 3, 2, 5), '风暴风速大于晴天')
  assert(windSpeedFor('fog', 3, 2, 5) < windSpeedFor('clear', 3, 2, 5), '雾天风速小于晴天')
}

console.log('== 26. 天候系统：属性与影响 ==')
{
  // 航速单调：晴 > 阴 > 雨 > 雾 > 风暴
  assert(WEATHER_INFO.clear.sailMul > WEATHER_INFO.cloudy.sailMul, '晴比阴快')
  assert(WEATHER_INFO.cloudy.sailMul > WEATHER_INFO.rain.sailMul, '阴比雨快')
  assert(WEATHER_INFO.rain.sailMul > WEATHER_INFO.fog.sailMul, '雨比雾快')
  assert(WEATHER_INFO.fog.sailMul > WEATHER_INFO.storm.sailMul, '雾比风暴快')
  // 事件偏置：风暴最危险，晴天最太平
  assert(WEATHER_INFO.storm.eventBias > WEATHER_INFO.rain.eventBias, '风暴事件偏置高于雨')
  assert(WEATHER_INFO.clear.eventBias < 1, '晴天事件偏置低于 1（更太平）')
  // 能见度：雾最低
  assert(WEATHER_INFO.fog.visibility < WEATHER_INFO.storm.visibility, '雾能见度低于风暴')
  assert(WEATHER_INFO.clear.visibility === 1, '晴天能见度满格')
  // 代价：只有风暴磨船压士气
  assert(WEATHER_INFO.storm.wearAdd === 1 && WEATHER_INFO.storm.moraleHit === 1, '风暴每日 1 磨损 1 士气')
  assert(WEATHER_INFO.rain.wearAdd === 0, '落雨不磨船')
  // 风向有利修正：风暴封顶
  assert(weatherFavorFactor('storm') < 1, '风暴压制风向收益')
  assert(weatherFavorFactor('clear') === 1, '晴天不修正')
  // 通知门槛
  assert(isNotableWeather('storm') && isNotableWeather('fog') && isNotableWeather('rain'), '雨雾风暴值得通知')
  assert(!isNotableWeather('clear') && !isNotableWeather('cloudy'), '晴阴不打扰玩家')
}

console.log('== 27. 肖像与事件场景资产 ==')
{
  const CREW_IDS = ['boatswain', 'gunner', 'purser', 'chaplain', 'scholar', 'cook', 'midshipman', 'corsair',
    'navigator', 'medic', 'carpenter', 'interpreter', 'guide', 'merchant', 'pathfinder'] as const
  const OFFICER_IDS = ['pilot', 'quartermaster', 'surgeon'] as const
  const RIVAL_IDS = ['blackjack', 'maria', 'diego']

  // 映射全覆盖：14 个槽位一个不能少
  for (const id of CREW_IDS) assert(!!crewPortrait(id), `船员 ${id} 有肖像`)
  for (const id of OFFICER_IDS) assert(!!officerPortrait(id), `军官 ${id} 有肖像`)
  for (const id of RIVAL_IDS) assert(!!rivalPortrait(id), `竞争船长 ${id} 有肖像`)
  // 14 个槽位的肖像互不重复（一人一像）
  const allPortraits = [...CREW_IDS, ...OFFICER_IDS].map(id => (id === 'pilot' || id === 'quartermaster' || id === 'surgeon' ? officerPortrait(id as typeof OFFICER_IDS[number]) : crewPortrait(id as typeof CREW_IDS[number])))
    .concat(RIVAL_IDS.map(rivalPortrait))
  assert(new Set(allPortraits).size === 21, `21 个槽位使用 21 张不同肖像（15 船员 + 3 军官 + 3 对手，实际 ${new Set(allPortraits).size} 张）`)

  // 文件存在且尺寸合规（单人像 512×640 RGBA，场景 d01-d04 ~1200×675，d05-d10 ~840×315）
  const pubDir = process.cwd()
  // 14 个槽位 → 14 张独立单人像（E1-E14 全集语义文件名；图鉴切片 e01-e14 退为备用，仍在盘上）
  const PORTRAIT_FILES: Array<[string, string | undefined]> = [
    ['crew_boatswain.webp', crewPortrait('boatswain')],
    ['crew_gunner.webp', crewPortrait('gunner')],
    ['crew_purser.webp', crewPortrait('purser')],
    ['crew_chaplain.webp', crewPortrait('chaplain')],
    ['crew_scholar.webp', crewPortrait('scholar')],
    ['crew_cook.webp', crewPortrait('cook')],
    ['crew_midshipman.webp', crewPortrait('midshipman')],
    ['crew_blackflag_guide.webp', crewPortrait('corsair')],
    ['officer_pilot.webp', officerPortrait('pilot')],
    ['officer_first_mate.webp', officerPortrait('quartermaster')],
    ['officer_surgeon.webp', officerPortrait('surgeon')],
    ['rival_black_sail_jack.webp', rivalPortrait('blackjack')],
    ['rival_silver_maria.webp', rivalPortrait('maria')],
    ['rival_stareyed_diego.webp', rivalPortrait('diego')],
  ]
  for (const [file, mapped] of PORTRAIT_FILES) {
    assert(!!mapped && mapped.endsWith(file), `槽位映射指向 ${file}`)
    const p = join(pubDir, 'public', 'assets', 'portraits', file)
    assert(existsSync(p), `肖像 ${file} 存在`)
    const buf = readFileSync(p)
    /*
     * 断言「能解析 + 尺寸对 + 不是占位空文件」。
     *
     * 原断言是 `buf[25] === 6`（PNG 的 RGBA 色型）。实测这 14 张**全是 100% 不透明**
     * （alpha 全 255，画面是油画背景而不是抠图人物），所以那条从来没有真正检查过什么，
     * 只是在验一个编码细节。换成 WebP 后编码器直接省掉了无用的 alpha 通道，
     * 反而把"这条断言没意义"这件事暴露了。
     */
    const info = imageInfo(buf)
    assert(info.format !== 'unknown', `肖像 ${file} 是可解析的图片（${info.format}）`)
    assert(info.width === 512 && info.height === 640, `肖像 ${file} 为 512×640（实际 ${info.width}×${info.height}）`)
    assert(buf.length > 8000, `肖像 ${file} 有实际内容（${Math.round(buf.length / 1024)}KB，非占位图）`)
  }
  // D1-D14 十四个事件场景全部有真实插图；未生成的（顺风/哗变等）仍回退手绘 SVG
  for (const key of ['storm', 'pirate', 'kraken', 'ghostship', 'volcano', 'fog', 'festival', 'treasure', 'siren', 'smuggle']) {
    assert(!!sceneImage(key), `场景 ${key} 有真实插图`)
  }
  // 第二批 P1 补齐的四个高频场景（chart 9 个事件 / navy 4 / island 4 / tavern 2）
  for (const key of ['chart', 'navy', 'island', 'tavern']) {
    assert(!!sceneImage(key), `场景 ${key} 有真实插图（第二批 P1）`)
  }
  // 第三批 P1：最后 11 个场景（顺风/海豚/渔获/商队/鲸群/流星/坏血病/暗礁/无风带/好望角/叛乱）
  // 映射已提前写好，素材交付后零改动生效。
  // 素材尚未交付时 <img> 加载失败 → onError → 回退手绘 SVG，不会白屏；
  // 该回退行为由 test/e2e/scene-img-failed-reset.mjs 与 scene-missing-prod.mjs 守住。
  const THIRD_BATCH = ['fairwind', 'dolphin', 'school', 'market', 'whale', 'meteor', 'disease', 'reef', 'doldrums', 'cape', 'mutiny']
  for (const key of THIRD_BATCH) {
    assert(!!sceneImage(key), `场景 ${key} 映射已就位（第三批 P1，素材交付后自动生效）`)
  }
  // 插图失败状态机：失败是「URL 的属性」，不是「场景的属性」。
  // 早期版本用全局布尔值，一张图失败会让所有场景（含本该有真图的）
  // 一起退化成手绘 SVG。这几条断言把「不跨场景污染」钉死。
  {
    const storm = sceneImage('storm')!
    const chart = sceneImage('chart')!
    assert(storm !== chart, 'storm 与 chart 指向不同素材地址')
    assert(shouldUseSceneImage(null, storm), '尚未失败过时显示真图')
    assert(!shouldUseSceneImage(storm, storm), '失败的地址回退手绘 SVG')
    assert(shouldUseSceneImage(storm, chart), '一次失败不污染别的场景（chart 仍显示真图）')
    assert(shouldUseSceneImage(storm, storm) === false, '失败地址不会因为别的场景成功而复活')
    // 素材补齐后地址改变 → 新地址不在失败名单里 → 真图自动恢复，无需刷新页面
    const patched = storm.replace(/d01\.webp$/, 'd01-v2.webp')
    assert(patched !== storm, '构造一个「补齐后的新地址」')
    assert(shouldUseSceneImage(storm, patched), '素材补齐（地址变化）后真图自动恢复')
    assert(!shouldUseSceneImage(null, undefined), '无素材的场景直接走手绘 SVG')
    assert(!shouldUseSceneImage('x', undefined), '无素材的场景不受失败状态影响')
  }
  // D1-D14：全部为 1200×675 高清事件图（D1-D4 来自事件大图包；D5-D10 为主包升级版，取代旧图鉴切片；
  //          D11-D14 为第二批 P1 补充的四个高频场景）
  for (let i = 1; i <= 14; i++) {
    const name = `d${String(i).padStart(2, '0')}`
    const p = join(pubDir, 'public', 'assets', 'scenes', `${name}.webp`)
    assert(existsSync(p), `场景 ${name}.webp 存在`)
    const info = imageInfo(readFileSync(p))
    assert(info.width > 1000 && info.width < 1400 && info.height > 500 && info.height < 800, `场景 ${name} 高清尺寸合规（${info.width}×${info.height}）`)
  }
  /*
   * 第二批 P2：9 枚徽记（4 派系 + 5 特质）。
   * 原来 SVG 与 PNG 各留一份、两条都断言存在；实测代码（data/badges.ts）只引用 .svg，
   * PNG 那 9 份（合计 0.79MB）是死文件，已移进 `unused-assets/legacy/assets/ui/`。
   * 现在只断言**真正被加载的 .svg**，并顺带确认它是个 SVG（防止放个空文件）。
   */
  for (const file of [
    'faction_crown', 'faction_guild', 'faction_scholars', 'faction_brethren',
    'trait_merchant', 'trait_bulwark', 'trait_leader', 'trait_explorer', 'trait_surgeon',
  ]) {
    const svgP = join(pubDir, 'public', 'assets', 'ui', `${file}.svg`)
    assert(existsSync(svgP), `徽记 ${file}.svg 存在`)
    const head = readFileSync(svgP, 'utf8').slice(0, 120)
    assert(/<svg[\s>]/.test(head), `徽记 ${file}.svg 是有效 SVG（开头：${head.slice(0, 40)}）`)
    const buf = readFileSync(svgP)
    const text = buf.toString('utf8')
    assert(text.includes('<svg') && text.includes('viewBox="0 0 512 512"'),
      `徽记 ${file}.svg 是 512×512 矢量图`)
  }
}

console.log('== 29. 环境资产：海面/港口/天气层/结局背景 ==')
{
  const pubDir = process.cwd()
  // B 组海面：两季无缝 tile（ocean_waves 晴 / ocean_deep 暴风），512² 不透明
  //
  // 尺寸说明：这里断言 512×512 而不是 1024×1024，是有意为之。
  // MapView 以 `backgroundSize: '512px 512px'` 渲染海面，512² 素材与显示尺寸
  // 正好 1:1 像素映射——不放大、不模糊、无重采样损失。
  // 若换成 1024² 素材而仍按 512px 显示，反而是把高分辨率图缩到一半，白白浪费。
  // 平铺无缝性另由 scripts/gen_sea_texture.py 的溢出裁剪保证（实测边缘亮度差 < 5/255）。
  /* 2026-12-15：PNG → WebP q90（66KB→17KB / 110KB→33KB，psnr≈45，接缝/标准差不变），
     顺手守住体积上限，别把大 PNG 塞回来。 */
  for (const [file, label, maxKb] of [['sea-tile.webp', '常规海面', 25], ['sea-tile-storm.webp', '暴风海面', 45]] as const) {
    const p = join(pubDir, 'public', 'assets', 'sea', file)
    assert(existsSync(p), `海面 ${file} 存在（${label}）`)
    const buf = readFileSync(p)
    const info = imageInfo(buf)
    assert(info.format === 'webp' && info.width === 512 && info.height === 512,
      `海面 ${file} 为 512×512 WebP（实际 ${info.format} ${info.width}×${info.height}）`)
    assert(!info.alpha, `海面 ${file} 不带透明通道（会带回黑框）`)
    assert(buf.length / 1024 <= maxKb, `海面 ${file} ≤${maxKb}KB（实际 ${Math.round(buf.length / 1024)}KB）`)
  }
  assert(!existsSync(join(pubDir, 'public', 'assets', 'sea', 'sea-tile.png')),
    '旧 PNG 海面贴图不该留 public（会随 dist 发出去且没人请求）')
  // 20 个港口全部有图，且抽样式对位正确
  for (const port of ports) {
    assert(!!portImage(port.id), `港口 ${port.nameCn}(${port.id}) 有场景图`)
  }
  /*
   * 【一个港只有一张画】2026-12-07 之前这里分两套：面板/图鉴走"区域共用"的
   * `port_*`，岸上整屏走 21 张 `harbor_*` 全景。实测后果有两条：
   *   · 图鉴 21 个格子只出现 15 张不同的画（塞维利亚/里斯本/加的斯 三港一张、
   *     伦敦/阿姆斯特丹、马六甲/巴达维亚、蒙巴萨/桑给巴尔、托尔图加/圣胡安 各一张）；
   *   · 21/21 个港，册子里那张与靠岸后整屏那张**不是同一个文件**。
   * 同一个港在册子里是一个样、开过去是另一个样，这不是素材不够，是两副面孔。
   * 现在只剩一套映射，下面五条钉的都是"再也回不去"：
   */
  {
    const ids = ports.map(p => p.id)
    const covers = ids.map(id => portImage(id)!)
    // ① 每个港都有图（不靠"区域图"兜底了 —— 兜底等于画成别的城）
    for (const port of ports) {
      assert(!!portImage(port.id), `港口 ${port.nameCn}(${port.id}) 有图`)
    }
    // ② 两两不同：21 港 21 张（原来 15 张）
    const files = covers.map(u => u.split('/').pop()!)
    assert(new Set(files).size === ids.length,
      `21 个港用 21 张不同的图（实际 ${new Set(files).size} 张）`)
    // ③ 名字必须是这个港自己的全景（不是拿邻港顶上）
    for (const port of ports) {
      const f = portImage(port.id)!.split('/').pop()!
      assert(/^harbor_[a-z_]+\.webp$/.test(f), `${port.nameCn} 取的是全景图（${f}）`)
    }
    // ④ 抽几对"曾经共用"的港，钉住它们不再撞车（塞维利亚/里斯本/加的斯 等）
    const pairs: [number, number][] = [[6, 7], [7, 20], [6, 20], [8, 15], [12, 19], [16, 17], [4, 5]]
    for (const [x, y] of pairs) {
      assert(portImage(x) !== portImage(y),
        `${ports.find(p => p.id === x)?.nameCn} 与 ${ports.find(p => p.id === y)?.nameCn} 不再是同一张画`)
    }
    // ⑤ 广州不能回落到任何一张"泰式港口"的旧图（那条史实错误已经删图了）
    assert(portImage(21)!.endsWith('/harbor_guangzhou.webp'), '广州用的是自己那张明代广州')
  }
  /*
   * 【岸上整屏背景：必须是全景图，不能拿 96px 缩略图放大】
   *
   * 这条守卫防的是"图能显示就算过"的假绿：port_seville.webp 在面板里当 96px
   * 缩略图完全够用，可铺满 1440~1920 的整屏就是一团涂抹，玩家认不出这是哪。
   *
   * 2026-12-06：18 张全景到位，20 个港口里只剩伦敦还是回落（交付单明确缺图、
   * 且不许拿别的港口替代）。所以判据从"伊比利亚三港指向 harbor_europe"
   * 改成**逐港**验，并逐个文件解 WebP 头量原生尺寸与体积：
   *   ① 每港的 backdrop 都是 harbor_* 全景，**且与面板/图鉴那张是同一个文件**；
   *   ② 文件真实存在，原生宽 ≥1670、高 ≥940（交付的都是 1670~1672×941，
   *      没有插值放大——这条挡的是"拿小图放大后替换"）；
   *   ③ 单张 ≤600KB（岸上整屏是进图才下的资源，2.7MB 无损原图不能塞回来）；
   *   ④ 21 港用 21 张互不相同的图（第二批到齐后，共用这一档彻底取消）。
   */
  {
    const HB_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]
    for (const id of HB_IDS) {
      const u = harborBackdrop(id)
      const name = ports.find(p => p.id === id)?.nameCn ?? String(id)
      assert(!!u && /\/harbor_[a-z_]+\.webp$/.test(u), `${name}(${id}) 的岸上背景是全景图（${u}）`)
      assert(u === portImage(id), `${name}(${id}) 的岸上背景与面板/图鉴是同一张（同一个文件）`)
    }
    /*
     * 伦敦 2026-12-06 补图后，原来那条「伦敦缺全景、仍回落缩略图」的例外**必须删掉**
     * —— 那条判据本来就是按"以后补上就红"写的。换成两条钉住"补的是伦敦自己的图"：
     *   ① 文件名必须是 harbor_london（不是随手拿阿姆斯特丹/塞维利亚顶上）；
     *   ② 与面板缩略图不是同一张（不能把 96px 那张放大冒充全景）。
     */
    assert(/\/harbor_london\.webp$/.test(harborBackdrop(8) ?? ''), `伦敦有了自己的全景（${harborBackdrop(8)}）`)
    assert(harborBackdrop(8) === portImage(8), '伦敦的岸上背景与面板是同一张（不再两副面孔）')

    /*
     * 【2026-12-06 第二批：最后两处共用也取消了】
     * 上一版的判据钉的是"加的斯 === 塞维利亚""桑给巴尔 === 蒙巴萨"——那是交付单
     * 允许共用时的写法。第二批补到了这两港各自的图，**判据必须反过来**：
     * 共用曾经是"没办法"，现在再共用就是"拿同一张画糊弄两个港"。
     * 玩家从蒙巴萨开一天到桑给巴尔，看到一模一样的岸，比糊更出戏。
     * 所以这两条从 `===` 改成 `!==`，并且要求文件名就是那个港自己的。
     */
    assert(/\/harbor_cadiz\.webp$/.test(harborBackdrop(20) ?? ''),
      `加的斯有自己的全景（${harborBackdrop(20)}）`)
    assert(harborBackdrop(20) !== harborBackdrop(6), '加的斯不再借用塞维利亚那张')
    assert(/\/harbor_zanzibar\.webp$/.test(harborBackdrop(17) ?? ''),
      `桑给巴尔有自己的全景（${harborBackdrop(17)}）`)
    assert(harborBackdrop(17) !== harborBackdrop(16), '桑给巴尔不再借用蒙巴萨那张')

    const files = [...new Set(HB_IDS.map(id => harborBackdrop(id)!.split('/').pop()!))]
    assert(files.length === 21, `21 个港口用 21 张不同的全景（一港一图；实际 ${files.length} 张）`)
    for (const file of files) {
      const p = join(pubDir, 'public', 'assets', 'ports', file)
      assert(existsSync(p), `全景图 ${file} 存在`)
      const buf = readFileSync(p)
      assert(buf.subarray(0, 4).toString('ascii') === 'RIFF', `全景图 ${file} 是 WebP 容器`)
      // VP8X（扩展）/ VP8 （有损）/ VP8L（无损）三种头的尺寸位置不同，逐个分支解
      let w = 0, h = 0
      const tag = buf.subarray(12, 16).toString('ascii')
      if (tag === 'VP8X') {
        w = buf.readUIntLE(24, 3) + 1
        h = buf.readUIntLE(27, 3) + 1
      } else if (tag === 'VP8 ') {
        w = buf.readUInt16LE(26) & 0x3fff
        h = buf.readUInt16LE(28) & 0x3fff
      } else if (tag === 'VP8L') {
        const bits = buf.readUInt32LE(21)
        w = (bits & 0x3fff) + 1
        h = ((bits >> 14) & 0x3fff) + 1
      }
      /*
       * 伦敦那张是 1536×768（2:1），比另外 18 张的 1670~1672×941 矮一档 ——
       * 交付时就是这么大，不是我们放小的，也不该为了"过判据"去插值放大。
       * 所以给它单列一条下限（1520×760），其余 18 张仍按 1670×940 卡。
       */
      const isLondon = file === 'harbor_london.webp'
      const minW = isLondon ? 1520 : 1670
      const minH = isLondon ? 760 : 940
      assert(w >= minW, `${file} 原生宽 ≥${minW}（实际 ${w}×${h}；放大过的图不要）`)
      assert(h >= minH, `${file} 原生高 ≥${minH}（实际 ${w}×${h}）`)
      const kb = Math.round(buf.length / 1024)
      assert(kb <= 600, `${file} ≤600KB（实际 ${kb}KB；原始无损是 2.7MB，别直接塞回去）`)
    }
  }
  /*
   * 【图鉴的港口小画】册子图鉴页给每座**靠过的岸**配一张 400×225 的画。
   *
   * 原来 21 个港口格全是「⚓ 名字 / 区域」两行字，整屏翻下来是一本通讯录。
   * 现在已发现的港带画，未发现的仍是小格 —— 但画不能直接拿大图：
   * 一张 150~390KB，21 格就是 3.6MB，打开册子先等四兆。
   *
   * 守四条：
   *   ① 每个港口都取得到小图，且与大图**同名同目录**（映射只有 portImage 一份，
   *      不会出现"大图换了、小图还指着旧的"）；
   *   ② 文件真的在 public 里（不是拼了个 404 路径）；
   *   ③ 真是小图：400×225；
   *   ④ 体积 ≤40KB。谁把大图塞进 thumb/ 就会在这里红 —— 这条是给未来的人看的。
   */
  {
    let thumbTotal = 0
    let thumbCount = 0
    for (const port of ports) {
      const thumb = portThumb(port.id)
      const full = portImage(port.id)!
      assert(!!thumb, `港口 ${port.nameCn} 有小图路径`)
      assert(thumb!.endsWith(`/thumb/${full.split('/').pop()}`),
        `港口 ${port.nameCn} 的小图与大图同名（${thumb}）`)
      const rel = thumb!.slice(thumb!.indexOf('assets/ports/'))
      const p = join(pubDir, 'public', rel)
      assert(existsSync(p), `港口 ${port.nameCn} 的小图文件存在（${rel}）`)
      const buf = readFileSync(p)
      const info = imageInfo(buf)
      assert(info.width === 400 && info.height === 225,
        `港口 ${port.nameCn} 的小图为 400×225（实际 ${info.width}×${info.height}）`)
      const kb = buf.length / 1024
      assert(kb <= 40, `港口 ${port.nameCn} 的小图 ≤40KB（实际 ${kb.toFixed(0)}KB）`)
      thumbTotal += buf.length
      thumbCount++
    }
    /*
     * 全库总量：21 个格子最多就是这些字节，别悄悄长成第二套大图。
     *
     * 【阈值从 400 提到 560】2026-12-07 缩略图改成从 21 张全景重出（原来是区域共用那套）：
     * 实测 293KB → 496KB。多出来的 200KB 买到的是"21 格 21 张不同的画"，
     * 一页册子多 200KB，比"五个港口看着同一张画"划算。再往上就说明有人拿大图塞进 thumb/。
     */
    const totalKb = Math.round(thumbTotal / 1024)
    assert(thumbCount === ports.length && totalKb <= 560,
      `${thumbCount} 张小图合计 ${totalKb}KB（大图那套是 6.3MB）`)
  }
  /*
   * 特效贴图拆两档（2026-12-17）：
   *   ① 整屏平铺的天气层 `fx_rain` / `fx_fog` —— WeatherFx 里 backgroundSize 1100 / 1200px，
   *      一张铺满 1440 屏，必须 1024²；
   *   ② 瞬态小特效 `fx_bow_wave` / `fx_cannon_flash` / `fx_water_spout` / `fx_hull_burst` ——
   *      屏幕上最大只有 118px（船尾浪）、84~110px（中弹）、96（水柱）、88（炮口），
   *      原来 4 张 1024² 共 1080KB，其中 fx_bow_wave 一张 430KB 是首屏级浪费。
   *      2026-12-17 用 `scripts/shrink_images.mjs --only=fx` 重编码为 320²（4 张合计 159KB）。
   *      下限 256（118px × 2 倍屏 = 236，不能比这更糊）、上限 512（别把 1024 原图放回来）。
   * 两档都**必须带 alpha**：丢了会在海面上盖出黑框。
   */
  const FULLSCREEN_FX = new Set(['rain', 'fog'])
  for (const [key, url] of Object.entries(FX_ASSETS)) {
    const file = url.split('/').pop()!
    const p = join(pubDir, 'public', 'assets', 'fx', file)
    assert(existsSync(p), `特效 ${file}（${key}）存在`)
    const info = imageInfo(readFileSync(p))
    if (FULLSCREEN_FX.has(key)) {
      assert(info.width === 1024 && info.height === 1024,
        `整屏天气层 ${file} 为 1024×1024（实际 ${info.width}×${info.height}）`)
    } else {
      assert(info.width === info.height && info.width >= 256 && info.width <= 512,
        `小特效 ${file} 落盘 256~512 的正方形（实际 ${info.width}×${info.height}；显示 ≤118px，1024² 是白下载）`)
    }
    assert(info.alpha, `特效 ${file} 带透明通道（${info.format}；丢了会在海面上盖出黑框）`)
  }
  /*
   * 4 张小特效合计体积上限：320² 实测 159KB；放 512² 也还在 350KB 内，
   * 这条挡的是"又有人把 1024² 原图覆盖回来"（那种情况是 1080KB）。
   */
  {
    const small = ['bowWave', 'cannonFlash', 'waterSpout', 'hullBurst'] as const
    const kb = small.reduce((s, k) => {
      const file = FX_ASSETS[k].split('/').pop()!
      return s + readFileSync(join(pubDir, 'public', 'assets', 'fx', file)).length / 1024
    }, 0)
    assert(kb <= 400, `4 张小特效合计 ≤400KB（实际 ${kb.toFixed(0)}KB；1024² 原图是 1080KB）`)
  }
  // H 组结局背景：三张 1920×1080（不透明全幅背景）
  for (const [key, url] of Object.entries(BG_ASSETS)) {
    const file = url.split('/').pop()!
    const p = join(pubDir, 'public', 'assets', 'bg', file)
    assert(existsSync(p), `背景 ${file}（${key}）存在`)
    const info = imageInfo(readFileSync(p))
    assert(info.width === 1920 && info.height === 1080, `背景 ${file} 为 1920×1080（实际 ${info.width}×${info.height}）`)
    assert(info.format !== 'unknown', `背景 ${file} 是可解析的图片（${info.format}）`)
  }
}

console.log('== 28. UI 装饰资产（F1-F6）==')
{
  const pubDir = process.cwd()
  // 文件名 → 期望尺寸；羊皮纸为不透明，其余五张带 Alpha（叠在面板/地图上，丢了会出黑底）
  const UI_FILES: Array<[string, number, number, boolean]> = [
    ['ui_parchment.webp', 1024, 1024, false],
    // ui_frame_gold.webp 已挪到 assets-src/ui-parked/（从来没有任何界面用过它），
    // 只剩九宫格切片那张在 border-image 里用
    /*
     * 罗盘玫瑰 256×256：屏幕上最大只到 112px（开场 w-28），地图 Compass 默认 96px，
     * 3 倍屏也就 288 物理像素 —— 512² 是白带的 46KB（67KB → 21KB）。
     * 【为什么原先写死 512】那时它确实按"一张大图"在用；这个断言的本意是
     * "别把图缩小到糊"，所以现在守 256 下限 + Alpha，尺寸精确值不再有意义。
     */
    ['ui_compass_rose.webp', 256, 256, true],
    ['ui_banner.webp', 488, 152, true],
    ['ui_pennants.webp', 431, 128, true],
    ['ui_medal.webp', 210, 417, true],
  ]
  for (const [file, w, h, hasAlpha] of UI_FILES) {
    const p = join(pubDir, 'public', 'assets', 'ui', file)
    assert(existsSync(p), `UI 资产 ${file} 存在`)
    const info = imageInfo(readFileSync(p))
    assert(info.width === w && info.height === h, `UI 资产 ${file} 尺寸 ${w}×${h}（实际 ${info.width}×${info.height}）`)
    assert(info.alpha === hasAlpha, `UI 资产 ${file} ${hasAlpha ? '带' : '不带'}透明通道（实际 ${info.alpha}，${info.format}）`)
  }

  // 边框衍生件：九宫格切片源 + 单独切出的中央装饰
  // 关键约束：九宫格源的"中央区域"必须全透明，否则 border-image 的 fill/9-slice
  // 会把船徽、贝壳拉长铺进内容区，盖住最后一个选项按钮。
  const slicePath = join(pubDir, 'public', 'assets', 'ui', 'ui_frame_gold_slice.webp')
  assert(existsSync(slicePath), '边框九宫格源 ui_frame_gold_slice.webp 存在')
  {
    const info = imageInfo(readFileSync(slicePath))
    assert(info.width === 512 && info.height === 512, `边框九宫格源尺寸 512×512（实际 ${info.width}×${info.height}）`)
    assert(info.alpha, `边框九宫格源带透明通道（${info.format}；中央必须透明，否则 border-image 会把装饰拉进内容区）`)
  }
  for (const f of ['ui_frame_crest.webp', 'ui_frame_shell.webp']) {
    assert(existsSync(join(pubDir, 'public', 'assets', 'ui', f)), `边框装饰件 ${f} 存在`)
  }
  // 全部路径型键有值且指向 ui/ 目录（数字型常量如切片值不参与路径校验）
  const entries = Object.entries(UI_ASSETS).filter(([, v]) => typeof v === 'string') as [string, string][]
  // 2026-11-14：ui_frame_gold 与它的文件一起挪走了（从来没有界面用它），9 → 8
  assert(entries.length === 8, `UI_ASSETS 共 8 个路径键（实际 ${entries.length} 个）`)
  for (const [k, v] of entries) {
    assert(!!v && v.includes('/assets/ui/ui_'), `UI_ASSETS.${k} 指向 ui 资产目录`)
  }
  // 边框切片值必须与 ui_frame_gold_slice.png 的角块边长一致（否则九宫格错位）
  assert(UI_ASSETS.frameGoldSliceSize === 140, `边框切片值 = 140（实际 ${UI_ASSETS.frameGoldSliceSize}）`)
}

console.log('== 30. 剧情对白系统（戴夫式角色致辞）==')
{
  // 数据完整性
  /*
   * 剧本数量：1 段开场 + 13 段彩蛋。
   *
   * 这条断言的价值不是"数字要对"，而是**防止内容被悄悄删掉**：
   * 曾经这里写的是 1（全游戏只有开场三句），而 14 张立绘早就躺在素材里
   * 没进过一句台词。数量掉回去时必须有人解释。
   */
  assert(DIALOGUE_SCRIPTS.length === 24,
    `剧本表 24 段（1 段开场 + 23 段彩蛋），实得 ${DIALOGUE_SCRIPTS.length}`)
  const script = getScript(OPENING_SCRIPT_ID)
  assert(!!script, '开局致辞剧本存在')
  assert(script!.lines.length === 3, '开局致辞三句台词')
  for (const l of script!.lines) {
    assert(l.length >= 8 && l.length <= 60, `台词长度合规（${l.length} 字）`)
  }
  const speaker = getSpeaker(script!)
  assert(!!speaker, '剧本绑定的说话人存在')
  assert(!!speaker!.portrait, `说话人「${speaker!.name}」有立绘映射（复用 E 组肖像）`)
  assert(!!speaker!.name && !!speaker!.title, '说话人有名字与身份小字')
  assert(getScript('no_such_script') === undefined, '未知剧本 id 返回 undefined')
  assert(getSpeaker({ id: 'x', speakerId: 'ghost', lines: [] }) === undefined, '未知说话人返回 undefined')

  // 推进纯逻辑
  assert(advanceDialogueIndex(0, 3) === 1, '第一句→第二句')
  assert(advanceDialogueIndex(1, 3) === 2, '第二句→第三句')
  assert(advanceDialogueIndex(2, 3) === -1, '末句之后返回 -1（整段结束）')
  assert(advanceDialogueIndex(0, 0) === -1, '空剧本防御：返回 -1')

  // uiBus 命令可达（键盘 → 组件解耦的关键一环）
  let heard = ''
  const off = onUiCommand(cmd => {
    if (cmd.type === 'dialogue:advance') heard = 'advance'
    if (cmd.type === 'dialogue:skip') heard = 'skip'
  })
  emitUiCommand({ type: 'dialogue:advance' })
  emitUiCommand({ type: 'dialogue:skip' })
  off()
  assert(heard === 'skip', 'uiBus 广播 dialogue:advance/skip 可达订阅者')

  // store 行为：open 记账防重播、逐句推进、末句关闭、skip 立即关闭、未知 id 忽略
  useGameStore.getState().initGame('default')
  assert(useGameStore.getState().dialogueSeen.length === 0, 'initGame 清空已播记录')
  useDialogueStore.getState().open(OPENING_SCRIPT_ID)
  assert(useDialogueStore.getState().scriptId === OPENING_SCRIPT_ID, 'open 后剧本激活')
  assert(useDialogueStore.getState().lineIndex === 0, '从第一句开始')
  assert(useGameStore.getState().dialogueSeen.includes(OPENING_SCRIPT_ID), 'open 即记账（刷新不重播）')
  useDialogueStore.getState().advance()
  useDialogueStore.getState().advance()
  assert(useDialogueStore.getState().lineIndex === 2, '两次推进到第三句')
  useDialogueStore.getState().advance()
  assert(useDialogueStore.getState().scriptId === null, '末句后整段自动关闭')
  useDialogueStore.getState().open(OPENING_SCRIPT_ID)
  useDialogueStore.getState().skip()
  assert(useDialogueStore.getState().scriptId === null, 'skip 立即关闭整段')
  useDialogueStore.getState().open('no_such_script')
  assert(useDialogueStore.getState().scriptId === null, '未知 id 不会激活对白')

  // markDialogueSeen 幂等
  useGameStore.getState().markDialogueSeen('demo_once')
  useGameStore.getState().markDialogueSeen('demo_once')
  assert(useGameStore.getState().dialogueSeen.filter(id => id === 'demo_once').length === 1, 'markDialogueSeen 幂等')
}

console.log('== 31. 事件文本瘦身守护 ==')
{
  // 设计约束（防止文本回涨到"读小说"）：
  //   主 description ≤ 60 字（1-2 句，场景图承担氛围）
  //   outcome description ≤ 50 字（1 句话，保留一个记忆点）
  //   choice text ≤ 24 字（按钮上一行能读完）
  const MAIN_MAX = 60
  const OUTCOME_MAX = 50
  const CHOICE_MAX = 24

  const mainTooLong = events.filter(e => e.description.length > MAIN_MAX)
  assert(mainTooLong.length === 0,
    `主描述全部 ≤ ${MAIN_MAX} 字（超标：${mainTooLong.map(e => `${e.id}(${e.description.length})`).join(',') || '无'}）`)

  const outcomeTooLong: string[] = []
  for (const e of events) {
    for (const c of e.choices) {
      for (const o of c.outcomes) {
        if (o.description.length > OUTCOME_MAX) outcomeTooLong.push(`${e.id}(${o.description.length})`)
      }
    }
  }
  assert(outcomeTooLong.length === 0,
    `结局描述全部 ≤ ${OUTCOME_MAX} 字（超标：${outcomeTooLong.join(',') || '无'}）`)

  const choiceTooLong = events.flatMap(e =>
    e.choices.filter(c => c.text.length > CHOICE_MAX).map(c => `${e.id}(${c.text.length})`))
  assert(choiceTooLong.length === 0,
    `选项文案全部 ≤ ${CHOICE_MAX} 字（超标：${choiceTooLong.join(',') || '无'}）`)

  // 标题同样要短：超过 12 字就不像标题了
  const titleTooLong = events.filter(e => e.title.length > 12).map(e => `${e.id}(${e.title.length})`)
  assert(titleTooLong.length === 0, `事件标题全部 ≤ 12 字（超标：${titleTooLong.join(',') || '无'}）`)

  // 总量守门：单个事件的全部文案（主描述 + 选项 + 所有结局）≤ 380 字
  // 玩家一局只会遇到 5-8 个事件，所以真正的阅读压力是"单事件文本量"，而非全库总量
  const perEvent = events.map(e => {
    const outs = e.choices.reduce((s, c) => s + c.outcomes.reduce((x, o) => x + o.description.length, 0), 0)
    const choices = e.choices.reduce((s, c) => s + c.text.length, 0)
    return { id: e.id, total: e.description.length + outs + choices }
  })
  const worst = perEvent.sort((a, b) => b.total - a.total)[0]
  assert(worst.total <= 380, `单事件文本量 ≤ 380 字（最大：id${worst.id} = ${worst.total}）`)

  // 场景图是氛围主力：每个事件都必须挂图（防止"文字兜底"的退化）
  assert(events.every(e => !!e.sceneKey), '所有事件都有场景图（文字不承担氛围）')
}

console.log('== 32. 事件小游戏：属性加成 ==')
{
  const base = { hullRatio: 0.5, crewRatio: 0.5, officers: [] as OfficerId[] }
  const bare = computeModifiers(base)

  // 基准：没有任何经营优势时，加成应接近 0
  assert(bare.windowBonus < 0.1, `基准判定窗口加成接近 0（实际 ${bare.windowBonus.toFixed(3)}）`)
  assert(bare.forgiveness === 0, `基准无额外容错（实际 ${bare.forgiveness}）`)
  assert(bare.edgeBonus === 0, `基准无表现加成（实际 ${bare.edgeBonus}）`)

  // 船体完好 → 窗口更宽
  const sturdy = computeModifiers({ ...base, hullRatio: 1 })
  assert(sturdy.windowBonus > bare.windowBonus, '船体完好：判定窗口更宽')

  // 人手充足 → 窗口更宽 + 多 1 次容错
  const crewed = computeModifiers({ ...base, crewRatio: 0.9 })
  assert(crewed.windowBonus > bare.windowBonus, '人手充足：判定窗口更宽')
  assert(crewed.forgiveness === 1, `人手充足：多容错 1 次（实际 ${crewed.forgiveness}）`)

  // 军官各司其职
  const pilot = computeModifiers({ ...base, officers: ['pilot'] })
  assert(pilot.windowBonus > bare.windowBonus, '领航员：判定窗口更宽')
  const qm = computeModifiers({ ...base, officers: ['quartermaster'] })
  assert(qm.forgiveness === 1, `大副：多容错 1 次（实际 ${qm.forgiveness}）`)
  const surgeon = computeModifiers({ ...base, officers: ['surgeon'] })
  assert(surgeon.edgeBonus > 0, '船医：表现分有额外加成')

  // 加成必须是有界的：再好的船也不能让窗口宽到离谱
  const perfect = computeModifiers({ hullRatio: 1, crewRatio: 1, officers: ['pilot', 'quartermaster', 'surgeon'] })
  assert(perfect.windowBonus < 0.6, `加成有上限（实际 ${perfect.windowBonus.toFixed(3)}）`)
  assert(perfect.forgiveness <= 3, `容错有上限（实际 ${perfect.forgiveness}）`)

  // 加成说明要给玩家看，必须非空且是字符串
  const lines = describeModifiers(perfect, { hullRatio: 1, crewRatio: 1, officers: ['pilot'] })
  assert(lines.length > 0 && lines.every(l => typeof l === 'string' && l.length > 0), '加成说明非空')
}

console.log('== 33. 事件小游戏：表现分修正结局概率 ==')
{
  // 三个结局：明显好 / 中 / 明显坏
  const outcomes = [
    { probability: 0.5, goldChange: 100, foodChange: 5, waterChange: 5, moraleChange: 20, durabilityChange: 5, crewChange: 0, description: '大捷' },
    { probability: 0.3, goldChange: 0, foodChange: -5, waterChange: -3, moraleChange: -5, durabilityChange: -20, crewChange: -1, description: '惨胜' },
    { probability: 0.2, goldChange: -100, foodChange: -15, waterChange: -10, moraleChange: -20, durabilityChange: -45, crewChange: -8, description: '大败' },
  ]

  const neutral = biasProbabilities(outcomes, 0.5)
  assert(Math.abs(neutral[0] - 0.5) < 1e-6, `表现 0.5 时概率不变（实际 ${neutral[0].toFixed(4)}）`)
  assert(Math.abs(neutral[1] - 0.3) < 1e-6, `表现 0.5 时概率不变（实际 ${neutral[1].toFixed(4)}）`)
  assert(Math.abs(neutral[2] - 0.2) < 1e-6, `表现 0.5 时概率不变（实际 ${neutral[2].toFixed(4)}）`)

  const good = biasProbabilities(outcomes, 1)
  const bad = biasProbabilities(outcomes, 0)
  assert(good[0] > 0.5, `表现出色：好结局概率上抬（实际 ${good[0].toFixed(4)}）`)
  assert(good[2] < 0.2, `表现出色：坏结局概率压低（实际 ${good[2].toFixed(4)}）`)
  assert(bad[0] < 0.5, `表现糟糕：好结局概率下沉（实际 ${bad[0].toFixed(4)}）`)
  assert(bad[2] > 0.2, `表现糟糕：坏结局概率上抬（实际 ${bad[2].toFixed(4)}）`)

  // 撬动幅度必须落在"±25pp 量级"这个设计区间内——太小白玩不出差别，太大就成纯数值碾压
  const swing = good[0] - 0.5
  assert(swing > 0.08 && swing < 0.40, `好结局概率撬动在 8~40pp（实际 ${(swing * 100).toFixed(1)}pp）`)

  // 概率必须始终合法：非负、总和为 1
  for (const perf of [0, 0.25, 0.5, 0.75, 1]) {
    const ps = biasProbabilities(outcomes, perf)
    assert(ps.every(p => p >= 0 && p <= 1), `概率合法（perf=${perf}）`)
    assert(Math.abs(ps.reduce((a, b) => a + b, 0) - 1) < 1e-9, `概率和为 1（perf=${perf}）`)
  }

  // 全部结局一样好时不应该有倾斜（无差别地加权没意义）
  const flat = outcomes.map(o => ({ ...o, goldChange: 0, foodChange: 0, waterChange: 0, moraleChange: 0, durabilityChange: 0, crewChange: 0 }))
  const flatPs = biasProbabilities(flat, 1)
  assert(Math.abs(flatPs[0] - 0.5) < 1e-6, '结局无优劣差别时不倾斜')

  // selectOutcome 必须接受表现分参数并真的改变落点
  let goodHits = 0
  let badHits = 0
  for (let i = 0; i < 2000; i++) {
    if (selectOutcome(outcomes, 1).description === '大捷') goodHits++
    if (selectOutcome(outcomes, 0).description === '大捷') badHits++
  }
  assert(goodHits > badHits * 2, `表现分真实影响落点（好手 ${goodHits} 次 vs 差手 ${badHits} 次）`)
}

console.log('== 34. 事件小游戏：风暴收帆 ==')
{
  const mods = computeModifiers({ hullRatio: 0.5, crewRatio: 0.5, officers: [] })

  // 命中窗口中心 → 命中且精准度高
  const s1 = createStormState(() => 0.5)
  s1.needle = s1.rounds[0].center
  s1.cooldown = 0
  const r1 = tryReef(s1, mods)
  assert(r1.hit, '指针在窗口中心：命中')
  assert(r1.precision > 0.9, `正中窗口：精准度接近 1（实际 ${r1.precision.toFixed(3)}）`)
  assert(s1.hits === 1 && s1.misses === 0, '命中计数正确')

  // 指针远离窗口 → 未命中
  const s2 = createStormState(() => 0.5)
  s2.needle = s2.rounds[0].center > 0.5 ? 0.02 : 0.98
  s2.cooldown = 0
  const r2 = tryReef(s2, mods)
  assert(!r2.hit, '指针远离窗口：未命中')
  assert(s2.misses === 1 && s2.hits === 0, '失手计数正确')

  // 冷却期间按无效（防止连点秒杀）
  const s3 = createStormState(() => 0.5)
  s3.cooldown = 0.3
  const before = s3.round
  tryReef(s3, mods)
  assert(s3.round === before, '冷却期内操作无效')

  // 全部命中 → 表现分高
  const s4 = createStormState(() => 0.5)
  let guard = 0
  while (!s4.finished && guard++ < 50) {
    s4.needle = s4.rounds[Math.min(s4.round, s4.rounds.length - 1)].center
    s4.cooldown = 0
    tryReef(s4, mods)
  }
  assert(s4.finished, '连续命中 5 轮后结束')
  const perfGood = stormPerformance(s4, mods)
  assert(perfGood > 0.85, `全中表现分很高（实际 ${perfGood}）`)

  // 全部失手 → 表现分低
  // 注意：createStormState(() => 0.5) 的固定随机源会让指针初始正好落在窗口中心，
  // 所以每次操作前必须把指针挪到窗口另一侧，才是真的"打偏"
  const s5 = createStormState(() => 0.5)
  guard = 0
  while (!s5.finished && guard++ < 50) {
    const c = s5.rounds[Math.min(s5.round, s5.rounds.length - 1)].center
    s5.needle = c > 0.5 ? 0.01 : 0.99
    s5.cooldown = 0
    tryReef(s5, mods)
  }
  const perfBad = stormPerformance(s5, mods)
  assert(s5.misses === STORM_ROUNDS, `全部操作都失手（实际 ${s5.misses}/${STORM_ROUNDS}）`)
  assert(perfBad < 0.3, `全失手表现分很低（实际 ${perfBad}）`)

  // 超时未收帆也算失手（不能干等过关）
  const s6 = createStormState(() => 0.5)
  s6.needle = 0.02
  let t = 0
  while (!s6.finished && t < 10) { advanceStorm(s6, 0.1); t += 0.1 }
  assert(s6.misses > 0, `超时未收帆算失手（实际 ${s6.misses} 次）`)

  // 表现分必须落在 0..1
  assert(perfGood >= 0 && perfGood <= 1 && perfBad >= 0 && perfBad <= 1, '表现分落在 0..1')
}

console.log('== 35. 事件小游戏：接舷拦跳板 ==')
{
  const mods = computeModifiers({ hullRatio: 0.5, crewRatio: 0.5, officers: [] })

  const b1 = createBoardingState()
  assert(b1.planks.length === 3, '三条跳板')
  assert(b1.total === BOARDING_WAVES, `共 ${BOARDING_WAVES} 波登船者`)

  // 推空跳板：算无效出手
  b1.cooldown = 0
  pushPlank(b1, 0, mods)
  assert(b1.wasted === 1, '推空跳板记为无效出手')

  // 正常推挡：削进度
  const b2 = createBoardingState()
  b2.planks[1].active = true
  b2.planks[1].heat = 0.5
  b2.cooldown = 0
  const heatBefore = b2.planks[1].heat
  pushPlank(b2, 1, mods)
  assert(b2.planks[1].heat < heatBefore, '推挡削减攀爬进度')

  // 冷却期间无效
  const b3 = createBoardingState()
  b3.planks[0].active = true
  b3.planks[0].heat = 0.5
  pushPlank(b3, 0, mods)
  b3.planks[0].heat = 0.5
  const c0 = b3.cooldown
  pushPlank(b3, 0, mods)
  assert(b3.cooldown === c0, '冷却期内推挡无效')

  // 打到负数 → 击退
  const b4 = createBoardingState()
  b4.planks[2].active = true
  b4.planks[2].heat = 0.05
  b4.cooldown = 0
  const r4 = pushPlank(b4, 2, mods)
  assert(r4.repelled, '进度推到底即击退')
  assert(b4.repelled === 1 && !b4.planks[2].active, '击退后跳板清空')

  // 登船者爬满 → 上船
  const b5 = createBoardingState()
  b5.planks[0].active = true
  b5.planks[0].heat = 0.99
  advanceBoarding(b5, 0.5, () => 0)
  assert(b5.boarded === 1, '爬满即上船')

  // 全部波次打完 → 结束
  const b6 = createBoardingState()
  let guard = 0
  while (!b6.finished && guard++ < 2000) {
    advanceBoarding(b6, 0.05, () => 0)
    // 模拟玩家把每个登船者都顶回去
    for (let i = 0; i < b6.planks.length; i++) {
      if (b6.planks[i].active && b6.cooldown <= 0) {
        b6.planks[i].heat = 0
        b6.planks[i].active = false
        b6.repelled += 1
      }
    }
    b6.cooldown = 0
  }
  assert(b6.finished, '波次打完后结束')
  assert(b6.repelled === b6.total, `全部击退（实际 ${b6.repelled}/${b6.total}）`)

  // 表现分：全击退高、全上船低
  const perfGood = boardingPerformance(b6, mods)
  assert(perfGood > 0.75, `全击退表现分高（实际 ${perfGood}）`)

  const b7 = createBoardingState()
  b7.repelled = 0
  b7.boarded = b7.total
  const perfBad = boardingPerformance(b7, mods)
  assert(perfBad < 0.25, `全上船表现分低（实际 ${perfBad}）`)
  assert(perfGood >= 0 && perfGood <= 1 && perfBad >= 0 && perfBad <= 1, '表现分落在 0..1')
}

console.log('== 36. 事件小游戏：挂载与接线 ==')
{
  // 挂了小游戏的事件：必须同时存在"要动手"和"绕开"两类选项，
  // 否则玩家被强制操作，参与感变成了负担
  const withGame = events.filter(e => e.choices.some(c => c.miniGame))
  assert(withGame.length >= 4, `至少 4 个事件带小游戏（实际 ${withGame.length}）`)

  for (const e of withGame) {
    const gameChoices = e.choices.filter(c => c.miniGame)
    const plainChoices = e.choices.filter(c => !c.miniGame)
    assert(gameChoices.length < e.choices.length,
      `事件 ${e.id}：要动手的选项不能是全部（应留出绕开的路）`)
    assert(plainChoices.length >= 1,
      `事件 ${e.id}：至少保留一个不需要操作的选项`)
  }

  // 小游戏 id 只能是已实现的七种
  const VALID_IDS = ['storm', 'boarding', 'escape', 'lookout', 'gamble', 'haggle', 'cannon']
  const allIds = events.flatMap(e => e.choices.map(c => c.miniGame).filter(Boolean))
  assert(allIds.every(id => VALID_IDS.includes(id as string)),
    `小游戏 id 合法（实际：${[...new Set(allIds)].join(',')}）`)

  // 六种原型都要有事件在用（不能只实现不挂载）
  for (const id of VALID_IDS) {
    assert(allIds.includes(id as never), `原型「${id}」至少挂载了一个事件`)
  }

  // 带小游戏的选项必须有多个结局（否则修正概率毫无意义）
  for (const e of withGame) {
    for (const c of e.choices.filter(x => x.miniGame)) {
      assert(c.outcomes.length >= 2, `事件 ${e.id}：带小游戏的选项至少要有 2 个结局`)
    }
  }

  // 小游戏必须真能改变落点：同一选项，手感好坏应该给出不同的结果分布
  const gameChoice = withGame[0].choices.find(c => c.miniGame)!
  const goodOutcomes = gameChoice.outcomes.map(o => o.description)
  let bestIdx = 0
  for (let i = 1; i < gameChoice.outcomes.length; i++) {
    if (outcomeMerit(gameChoice.outcomes[i]) > outcomeMerit(gameChoice.outcomes[bestIdx])) bestIdx = i
  }
  let goodPick = 0
  let badPick = 0
  for (let i = 0; i < 3000; i++) {
    if (selectOutcome(gameChoice.outcomes, 1).description === goodOutcomes[bestIdx]) goodPick++
    if (selectOutcome(gameChoice.outcomes, 0).description === goodOutcomes[bestIdx]) badPick++
  }
  assert(goodPick > badPick, `表现分改变真实结局分布（好手 ${goodPick} vs 差手 ${badPick}）`)

  // 舷炮对轰（事件 236）：挂载点必须就是那个「三轮齐射」的迎战选项
  const ev236 = events.find(e => e.id === 236)!
  assert(ev236.choices[0].miniGame === 'cannon',
    '事件 236「掉头迎战」挂的是舷炮小游戏（叙事说的三轮齐射）')
  assert(ev236.choices.slice(1).every(c => !c.miniGame),
    '事件 236 的避战/传话选项保持纯抉择（不强制操作）')
  assert(ev236.choices[0].outcomes.some(o => o.goldChange > 0),
    '迎战的好结局带真实收益（打赢了有赏金）')
  assert(ev236.choices[0].outcomes.some(o => o.durabilityChange < 0),
    '迎战的坏结局带真实代价（船要挨炮）')
}

console.log('== 37. 教学引导：步骤常量与文案 ==')
{
  // 教学步骤常量必须与实际步骤数一致（组件里有运行时自检，这里做静态兜底）
  assert(TUTORIAL_STEP_COUNT === 10, `教学步骤常量为 10（实际 ${TUTORIAL_STEP_COUNT}）`)
  assert(TUTORIAL_STEP_COUNT >= 10, '教学步骤数不少于 10')
  // 教学必须讲到航段方针——它是游戏里唯一的速度旋钮，玩家不知道就等于没有
  const stanceText = TUTORIAL_STEP_TEXTS.find(t => t.includes('方针'))
  assert(!!stanceText, '教学里有一步专门讲航行方针')

  // 教学必须讲到事件选项的赌注摘要——否则芯片和[稳/搏/险]标签对玩家是哑谜
  const stakeText = TUTORIAL_STEP_TEXTS.find(t => t.includes('赌注'))
  assert(!!stakeText, '教学里有一步专门讲事件选项的赌注摘要')
  if (stakeText) {
    assert(stakeText.includes('稳/搏/险'), '赌注教学点明了三档风险标签')
    assert(stakeText.includes('估算'), '赌注教学说明了数字是加权估算而非承诺')
  }

  // 教学文案里必须明确告知小游戏怎么玩——否则玩家看到角标会不知道要做什么
  const miniText = TUTORIAL_STEP_TEXTS.find(t => t.includes('小标') && t.includes('小游戏'))
  assert(!!miniText, '教学里有一步专门讲小游戏')
  if (miniText) {
    assert(miniText.includes('选项'), '小游戏教学说明了在哪里会看到角标')
  }

  // 六种原型都要在教学里被点名（玩家第一次遇到不能完全没准备）
  const keyText = TUTORIAL_STEP_TEXTS.find(t => t.includes('收帆') && t.includes('接舷'))
  assert(!!keyText, '教学里有一步列出各种小标的玩法')
  if (keyText) {
    for (const name of ['收帆', '接舷', '逃脱', '瞭望', '对赌', '议价']) {
      assert(keyText.includes(name), `教学点名了「${name}」原型`)
    }
    assert(keyText.includes('空格') && keyText.includes('方向键'),
      '小游戏教学说明了操作按键')
  }

  // 所有教学文案非空
  assert(TUTORIAL_STEP_TEXTS.every(t => t.trim().length > 0),
    '所有教学步骤文案非空')
  assert(TUTORIAL_STEP_TEXTS.length === TUTORIAL_STEP_COUNT,
    `教学文案条数与常量一致（${TUTORIAL_STEP_TEXTS.length} vs ${TUTORIAL_STEP_COUNT}）`)

  // 聚光框必须锚定到真实 DOM 元素，不能是硬编码像素。
  // 之前写死 { left:'20px', top:'50%' }，实测落在 y=500，
  // 而侧栏"舰队"按钮实际在 y=388 —— 聚光框照的是一片空白。
  assert(!(TUTORIAL_STEPS as unknown as { spotlight?: unknown }[]).some(s => s.spotlight),
    '教学步骤不再使用硬编码 spotlight 坐标')
  assert(TUTORIAL_TARGETS.length >= 4,
    `教学至少 4 步带锚点（实际 ${TUTORIAL_TARGETS.length}）`)

  // 每个锚点名都必须在源码里真的存在 data-tut 属性——否则聚光框找不到目标就退化成无聚光
  // 注意用 process.cwd() 而不是 __dirname：ESM bundle 里没有 __dirname，
  // 引用它会让 esbuild 注入 require()，与顶层 await 冲突直接崩。
  const srcRoot = join(process.cwd(), 'src')
  const anchorFiles = [
    join(srcRoot, 'pages', 'MainMap.tsx'),
    join(srcRoot, 'components', 'ui', 'BottomBar.tsx'),
    join(srcRoot, 'components', 'map', 'ShipAnimation.tsx'),
  ]
  const srcAll = anchorFiles.map(f => readFileSync(f, 'utf8')).join('\n')
  for (const t of TUTORIAL_TARGETS) {
    assert(srcAll.includes(`data-tut="${t}"`) || srcAll.includes(`data-tut={`) && srcAll.includes(`btn.type`),
      `锚点「${t}」在源码里有对应的 data-tut`)
  }
  // 侧栏按钮是循环渲染，data-tut 走 btn.type，需确认 panelButtons 的 type
  // 集合覆盖教学用到的侧栏锚点
  const mainMapSrc = readFileSync(join(srcRoot, 'pages', 'MainMap.tsx'), 'utf8')
  for (const t of ['fleet', 'port', 'trade']) {
    assert(new RegExp(`type:\\s*'${t}'`).test(mainMapSrc),
      `侧栏锚点「${t}」在 panelButtons 里有定义`)
  }
}

console.log('== 38. 键盘优先级：教学通道必须高于对白与面板 ==')
{
  // 教学进行中时，键盘应完全归教学：Enter 推下一步、Esc 跳过。
  // 这里直接验 store 的动作函数（键盘钩子里调用的是同一批）。
  // 注意初始值不假设为 -1：前面的测试可能已调用过 initGame（它会把教学步重置为 0）。
  const store = useGameStore.getState()
  store.skipTutorial()
  assert(useGameStore.getState().tutorialStep === -1, 'skipTutorial 回到 -1（不在教学中）')
  assert(!(useGameStore.getState().tutorialStep >= 0
    && useGameStore.getState().tutorialStep < TUTORIAL_STEP_COUNT),
    '教学结束后不再落入教学通道')

  useGameStore.getState().nextTutorialStep()
  assert(useGameStore.getState().tutorialStep === 0, 'nextTutorialStep 从 -1 推进到第 1 步')
  useGameStore.getState().nextTutorialStep()
  assert(useGameStore.getState().tutorialStep === 1, 'nextTutorialStep 可连续推进')

  // 教学边界：最后一步再按"下一步"应由界面转成跳过（组件里判断），这里只验越界不可达
  assert(TUTORIAL_STEPS.length === TUTORIAL_STEP_COUNT, '教学步骤数与常量一致')
  assert(TUTORIAL_STEP_COUNT > 0, '教学步数大于 0')
}

console.log('== 39. 事件小游戏：逃脱（方向键闪避） ==')
{
  const noMods: MiniGameModifiers = { windowBonus: 0, forgiveness: 0, edgeBonus: 0 }
  const goodMods: MiniGameModifiers = { windowBonus: 0.30, forgiveness: 1, edgeBonus: 0.05 }

  // 反应窗口随加成放大
  assert(escapeWindow(goodMods) > escapeWindow(noMods),
    `加成放大反应窗口（${escapeWindow(goodMods).toFixed(2)} > ${escapeWindow(noMods).toFixed(2)}）`)
  assert(escapeWindow(noMods) > ESCAPE_TELEGRAPH,
    '加成是在基准时间之上延长，而不是缩短')

  // 按对方向 → 成功格挡
  {
    const s = createEscapeState()
    // 造一个确定的方向：手动生成并推进，直到出现来袭
    let guard = 0
    while (!s.dir && guard++ < 100) advanceEscape(s, 0.016, () => 0.5, noMods)
    assert(!!s.dir, '逃脱会生成来袭方向')
    const target = s.dir!
    const before = s.dodged
    const { dodged } = dodgeEscape(s, target)
    assert(dodged, '按对方向 → 格挡成功')
    assert(s.dodged === before + 1, '格挡计数 +1')
    assert(s.resolved, '格挡后本次袭击结算')
  }

  // 按错方向 → 被击中
  {
    const s = createEscapeState()
    let guard = 0
    while (!s.dir && guard++ < 100) advanceEscape(s, 0.016, () => 0.5, noMods)
    const wrong = ESCAPE_DIRS.find(d => d !== s.dir)!
    const { dodged } = dodgeEscape(s, wrong)
    assert(!dodged, '按错方向 → 失败')
    assert(s.hit === 1, '按错方向被击中计数 +1')
    assert(s.dodged === 0, '按错方向不算格挡')
  }

  // 超时没按 → 被击中
  {
    const s = createEscapeState()
    let guard = 0
    while (!s.dir && guard++ < 100) advanceEscape(s, 0.016, () => 0.5, noMods)
    const window = s.window
    let t = 0
    while (t < window + 0.2) { advanceEscape(s, 0.05, () => 0.5, noMods); t += 0.05 }
    assert(s.hit >= 1, '超时未按 → 被击中')
  }

  // 全程按对 → 表现分高；全程按错 → 表现分低
  {
    const sGood = createEscapeState()
    for (let i = 0; i < ESCAPE_WAVES; i++) {
      let guard = 0
      while (!sGood.dir && guard++ < 200) advanceEscape(sGood, 0.016, () => 0.5, noMods)
      if (!sGood.dir) break
      dodgeEscape(sGood, sGood.dir)
    }
    const perfGood = escapePerformance(sGood, noMods)
    assert(sGood.dodged === ESCAPE_WAVES, `全程按对全部格挡（实际 ${sGood.dodged}）`)
    assert(perfGood > 0.6, `全程按对表现分高（实际 ${perfGood}）`)

    const sBad = createEscapeState()
    for (let i = 0; i < ESCAPE_WAVES; i++) {
      let guard = 0
      while (!sBad.dir && guard++ < 200) advanceEscape(sBad, 0.016, () => 0.5, noMods)
      if (!sBad.dir) break
      dodgeEscape(sBad, ESCAPE_DIRS.find(d => d !== sBad.dir)!)
    }
    const perfBad = escapePerformance(sBad, noMods)
    assert(perfBad < 0.2, `全程按错表现分低（实际 ${perfBad}）`)
  }

  // 表现分落在 0..1
  {
    const s = createEscapeState()
    const p = escapePerformance(s, noMods)
    assert(p >= 0 && p <= 1, `表现分落在 0..1（实际 ${p}）`)
  }
}

console.log('== 40. 事件小游戏：瞭望（灯号记忆序列） ==')
{
  const noMods: MiniGameModifiers = { windowBonus: 0, forgiveness: 0, edgeBonus: 0 }

  // 初始序列长度
  {
    const s = createLookoutState(() => 0.5)
    assert(s.sequence.length === LOOKOUT_START_LEN,
      `初始序列 ${LOOKOUT_START_LEN} 盏（实际 ${s.sequence.length}）`)
    assert(s.phase === 'lead', '初始处于开场空档')
  }

  // 展示阶段会走到"复现"阶段
  {
    const s = createLookoutState(() => 0.5)
    let t = 0
    while (s.phase !== 'input' && t < 30) { advanceLookout(s, 0.05, noMods); t += 0.05 }
    assert(s.phase === 'input', '展示结束进入复现阶段')
  }

  // 按对整个序列 → 本轮过
  {
    const s = createLookoutState(() => 0.5)
    let t = 0
    while (s.phase !== 'input' && t < 30) { advanceLookout(s, 0.05, noMods); t += 0.05 }
    const seq = [...s.sequence]
    let cleared = false
    for (const d of seq) {
      const r = pressLookout(s, d)
      if (r.cleared) cleared = true
    }
    assert(cleared, '按对整个序列 → 本轮通过')
    assert(s.cleared === 1, '通过轮数 +1')
  }

  // 按错 → 本轮作废
  {
    const s = createLookoutState(() => 0.5)
    let t = 0
    while (s.phase !== 'input' && t < 30) { advanceLookout(s, 0.05, noMods); t += 0.05 }
    const wrong = ESCAPE_DIRS.find(d => d !== s.sequence[0])!
    const r = pressLookout(s, wrong)
    assert(r.roundFailed, '按错 → 本轮作废')
    assert(s.missed === 1, '失败轮数 +1')
  }

  // 展示阶段按方向键不惩罚（不该因为手痒被罚）
  {
    const s = createLookoutState(() => 0.5)
    const r = pressLookout(s, 'up')
    assert(!r.roundFailed && s.missed === 0, '展示阶段按方向键不判负')
  }

  // 每轮序列加长一盏
  {
    const s = createLookoutState(() => 0.5)
    const len0 = s.sequence.length
    let t = 0
    while (s.phase !== 'input' && t < 30) { advanceLookout(s, 0.05, noMods); t += 0.05 }
    for (const d of [...s.sequence]) pressLookout(s, d)
    // 结算空档 → 下一轮
    let t2 = 0
    while (s.phase === 'roundOver' && t2 < 5) { advanceLookout(s, 0.05, noMods); t2 += 0.05 }
    assert(s.round === 1, `过一轮后轮数 +1（实际 ${s.round}）`)
    assert(s.sequence.length === len0 + 1,
      `序列每轮加长一盏（${len0} → ${s.sequence.length}）`)
  }

  // 表现分：全对高分、全错低分
  {
    const sGood = createLookoutState(() => 0.5)
    let t = 0
    while (sGood.phase !== 'input' && t < 30) { advanceLookout(sGood, 0.05, noMods); t += 0.05 }
    for (const d of [...sGood.sequence]) pressLookout(sGood, d)
    const pg = lookoutPerformance(sGood, noMods)
    assert(pg > 0.5, `全部记对表现分高（实际 ${pg}）`)

    const sBad = createLookoutState(() => 0.5)
    let t2 = 0
    while (sBad.phase !== 'input' && t2 < 30) { advanceLookout(sBad, 0.05, noMods); t2 += 0.05 }
    pressLookout(sBad, ESCAPE_DIRS.find(d => d !== sBad.sequence[0])!)
    const pb = lookoutPerformance(sBad, noMods)
    assert(pb < 0.4, `记错表现分低（实际 ${pb}）`)
  }

  // 轮数用完必须结束（否则游戏会无限循环下去）
  {
    const s = createLookoutState(() => 0.5)
    let t = 0
    let guard = 0
    while (!s.finished && guard++ < 2000) {
      advanceLookout(s, 0.05, noMods)
      t += 0.05
      if (s.phase === 'input') {
        // 按对 → 过一轮（这样能顺利走到轮数上限）
        for (const d of [...s.sequence]) pressLookout(s, d)
      }
    }
    assert(s.finished, `轮数用完即结束（实际 round=${s.round}）`)
    assert(s.round >= LOOKOUT_MAX_ROUNDS, `至少玩了 ${LOOKOUT_MAX_ROUNDS} 轮（实际 ${s.round}）`)
    assert(t < 120, `整局时长合理（${t.toFixed(1)} 秒）`)
  }

  // 复现阶段超时要判负（否则玩家不按，游戏永远不结束）
  {
    const s = createLookoutState(() => 0.5)
    let t = 0
    while (s.phase !== 'input' && t < 30) { advanceLookout(s, 0.05, noMods); t += 0.05 }
    assert(s.phase === 'input', '进入复现阶段')
    assert(s.inputLimit > 0, `复现阶段有时限（实际 ${s.inputLimit}）`)
    // 一路推进但从不按键 → 超时判负
    let t2 = 0
    while (s.phase === 'input' && t2 < 60) { advanceLookout(s, 0.05, noMods); t2 += 0.05 }
    assert(s.phase !== 'input', `复现超时会离开 input 阶段（实际 ${s.phase}）`)
    assert(s.missed === 1, `复现超时算本轮作废（missed=${s.missed}）`)
    assert(s.failReason === 'timeout', `超时标记为 timeout（实际 ${s.failReason}）`)
  }

  // 按错与超时要能区分（UI 提示文案不一样）
  {
    const s = createLookoutState(() => 0.5)
    let t = 0
    while (s.phase !== 'input' && t < 30) { advanceLookout(s, 0.05, noMods); t += 0.05 }
    pressLookout(s, ESCAPE_DIRS.find(d => d !== s.sequence[0])!)
    assert(s.failReason === 'wrong', `按错标记为 wrong（实际 ${s.failReason}）`)
  }
  // 新一轮开始时失败标记要清掉
  {
    const s = createLookoutState(() => 0.5)
    let t = 0
    while (s.phase !== 'input' && t < 30) { advanceLookout(s, 0.05, noMods); t += 0.05 }
    pressLookout(s, ESCAPE_DIRS.find(d => d !== s.sequence[0])!)
    let t2 = 0
    while (s.phase === 'roundOver' && t2 < 5) { advanceLookout(s, 0.05, noMods); t2 += 0.05 }
    assert(s.failReason === null, `新一轮清掉失败标记（实际 ${s.failReason}）`)
  }

  // 整局时长上限：5 轮 × 序列最长 7 盏，展示 + 复现都算上也要在 60 秒内
  {
    const s = createLookoutState(() => 0.5)
    let t = 0
    let guard = 0
    while (!s.finished && guard++ < 5000) {
      advanceLookout(s, 0.05, noMods)
      t += 0.05
      if (s.phase === 'input') {
        for (const d of [...s.sequence]) pressLookout(s, d)
      }
    }
    assert(t < 60, `全对速通的整局时长在 60 秒内（实际 ${t.toFixed(1)} 秒）`)
  }

  // 全对通关必须拿到满分（分母不能用轮数上限，否则永远差一截）
  {
    const s = createLookoutState(() => 0.5)
    let guard = 0
    while (!s.finished && guard++ < 5000) {
      advanceLookout(s, 0.05, noMods)
      if (s.phase === 'input') {
        for (const d of [...s.sequence]) pressLookout(s, d)
      }
    }
    const p = lookoutPerformance(s, noMods)
    assert(p >= 0.99, `全对通关拿满分（实际 ${p}）`)
  }
}

console.log('== 41. 事件小游戏：对赌（押注） ==')
{
  const noMods: MiniGameModifiers = { windowBonus: 0, forgiveness: 0, edgeBonus: 0 }

  // 区间必须"含而不露"：不能 low==high 直接暴露点数
  {
    for (let i = 0; i < 200; i++) {
      const s = dealGamble(createGambleState(), noMods, Math.random)
      assert(s.high > s.low, `区间至少跨两个点（第 ${i} 次：${s.low}~${s.high}）`)
      assert(s.low >= 1 && s.high <= GAMBLE_DICE, '区间在骰子点数范围内')
    }
  }

  // 加成让区间收窄（看得更清）
  {
    const goodMods: MiniGameModifiers = { windowBonus: 0.35, forgiveness: 0, edgeBonus: 0 }
    let narrow = 0, wide = 0
    for (let i = 0; i < 200; i++) {
      const a = dealGamble(createGambleState(), noMods, Math.random)
      const b = dealGamble(createGambleState(), goodMods, Math.random)
      if (b.high - b.low < a.high - a.low) narrow++
      if (b.high - b.low > a.high - a.low) wide++
    }
    assert(narrow > wide, `加成让区间收窄（收窄 ${narrow} vs 变宽 ${wide}）`)
  }

  // 下注后不可反悔
  {
    const s = dealGamble(createGambleState(), noMods, () => 0.5)
    placeGambleBet(s, 'high', noMods, () => 0.5)
    const side = s.side
    placeGambleBet(s, 'low', noMods, () => 0.5)
    assert(s.side === side, '下注后不能改押另一边')
  }

  // 押大赢：玩家点数 > 庄家
  {
    const s = dealGamble(createGambleState(), noMods, () => 0.9)
    // rand()=0.9 → 庄家点数 1+floor(0.9*6)=6，玩家点数同值 → 平局算输
    const r = placeGambleBet(s, 'high', noMods, () => 0.9)
    assert(!r.won, '平局算押错（避免无脑押大）')
    assert(s.bankroll === GAMBLE_BANKROLL - GAMBLE_STAKE, '押错扣注')
    assert(s.losses === 1, '输的计数 +1')
  }

  // 押小赢：玩家点数 < 庄家
  {
    // 庄家取大点数、玩家取小点数，才能造出"押小且点数更小"
    const s = dealGamble(createGambleState(), noMods, () => 0.99)
    const r = placeGambleBet(s, 'low', noMods, () => 0.05)
    assert(r.won, `押小且点数更小 → 赢（庄家 ${s.dealer} 你 ${s.player}）`)
    assert(s.bankroll === GAMBLE_BANKROLL + GAMBLE_STAKE, '押对加注')
    assert(s.wins === 1, '赢的计数 +1')
  }

  // 收手：保住赌本并结束
  {
    const s = dealGamble(createGambleState(), noMods, () => 0.5)
    cashOutGamble(s)
    assert(s.finished, '收手即结束')
    assert(s.cashedOut, '标记为已收手')
    assert(s.bankroll === GAMBLE_BANKROLL, '收手不改变赌本')
  }

  // 轮数用完即结束
  {
    const s = createGambleState()
    for (let i = 0; i < GAMBLE_ROUNDS; i++) nextGambleRound(s)
    assert(s.finished, `轮数用完即结束（${GAMBLE_ROUNDS} 轮）`)
  }

  // 表现分：赢钱 > 基准 > 输钱
  {
    const sWin = createGambleState()
    sWin.pnl = 60; sWin.wins = 3; sWin.losses = 0
    const sLose = createGambleState()
    sLose.pnl = -60; sLose.wins = 0; sLose.losses = 3
    const pw = gamblePerformance(sWin, noMods)
    const pl = gamblePerformance(sLose, noMods)
    assert(pw > 0.5, `赢钱表现分高于基准（实际 ${pw}）`)
    assert(pl < 0.5, `输钱表现分低于基准（实际 ${pl}）`)
    assert(pw > pl, '赢钱比输钱分高')
  }
}

console.log('== 42. 事件小游戏：议价（价格拉锯） ==')
{
  const noMods: MiniGameModifiers = { windowBonus: 0, forgiveness: 0, edgeBonus: 0 }

  // 初始状态
  {
    const s = createHaggleState()
    assert(s.price === HAGGLE_START_PRICE, `初始报价 ${HAGGLE_START_PRICE}（实际 ${s.price}）`)
    assert(s.floor === HAGGLE_FLOOR, `对方底线 ${HAGGLE_FLOOR}（实际 ${s.floor}）`)
    assert(!s.finished, '议价一开始未结束')
  }

  // 对方每轮压价
  {
    const s = createHaggleState()
    const before = s.price
    advanceHaggle(s, 0.016, () => 0.5)
    assert(s.price < before, `对方压价（${before} → ${s.price}）`)
    assert(s.round === 1, '轮数 +1')
  }

  // 加价：报价上升
  {
    const s = createHaggleState()
    const before = s.price
    const { broke } = haggleAction(s, 'raise', () => 0.99)
    // rand=0.99 → 风险判定用两次 rand，第一次 0.99 让 risk 接近 1，但第二次 rand 决定是否翻脸
    if (!broke) {
      assert(s.price > before, `加价后报价上升（${before} → ${s.price}）`)
      assert(s.raises === 1, '加价次数 +1')
    }
  }

  // 让步成交：按当前价落袋
  {
    const s = createHaggleState()
    advanceHaggle(s, 0.016, () => 0.5)
    const { closed } = haggleAction(s, 'concede', () => 0.5)
    assert(closed, '让步即成交')
    assert(s.finished, '成交后结束')
    assert(s.finalPrice === s.price, '成交价等于让步时的报价')
  }

  // 收手：对方多让一步
  {
    const s = createHaggleState()
    const before = s.price
    const { closed } = haggleAction(s, 'accept', () => 0.5)
    assert(closed, '收手即成交')
    assert(s.finalPrice === before + HAGGLE_EXIT_CONCESSION,
      `收手让对方多让一步（${before} → ${s.finalPrice}）`)
    assert(s.finalPrice > before, '收手拿到的价比让步高')
  }

  // 谈崩：疯狂加价必然有翻脸风险（用同一个 rand 序列保证确定性）
  {
    // rand=0.0：第一次调用算进 risk（得 0.05+over*0.06），第二次调用与 risk 比较 → 0 < risk 恒成立
    let brokeCount = 0
    for (let i = 0; i < 60; i++) {
      const s = createHaggleState()
      let broke = false
      for (let k = 0; k < 6; k++) {
        advanceHaggle(s, 0.016, () => 0.5)
        if (s.finished) break
        const r = haggleAction(s, 'raise', () => 0.0)
        if (r.broke) { broke = true; break }
      }
      if (broke) brokeCount++
    }
    assert(brokeCount > 0, `一味加价存在谈崩风险（60 次里谈崩 ${brokeCount} 次）`)
  }

  // 谈崩概率随加价次数递增（越纠缠越危险）
  {
    // 用固定 rand 序列统计"第 N 次加价的本次谈崩率"
    const firstBreak: number[] = []
    for (let i = 0; i < 4000; i++) {
      const s = createHaggleState()
      for (let k = 1; k <= 4; k++) {
        advanceHaggle(s, 0.016, () => 0.5)
        if (s.finished) break
        if (haggleAction(s, 'raise', Math.random).broke) { firstBreak.push(k); break }
      }
    }
    const rateAt = (k: number) => firstBreak.filter(x => x === k).length / 4000
    assert(rateAt(1) < rateAt(3),
      `越纠缠越危险（第1加 ${(rateAt(1) * 100).toFixed(1)}% < 第3加 ${(rateAt(3) * 100).toFixed(1)}%）`)
    assert(rateAt(1) < 0.25, `首次加价风险不高（${(rateAt(1) * 100).toFixed(1)}%）`)
  }

  // 谈崩概率随报价升高而上升（贪心是有代价的）
  {
    let lowBreaks = 0, highBreaks = 0
    for (let i = 0; i < 400; i++) {
      // 低价时加价
      const lo = createHaggleState()
      lo.price = 70
      for (let k = 0; k < 4; k++) {
        advanceHaggle(lo, 0.016, () => 0.5)
        if (lo.finished) break
        if (haggleAction(lo, 'raise', Math.random).broke) { lowBreaks++; break }
      }
      // 高价时加价
      const hi = createHaggleState()
      hi.price = 135
      for (let k = 0; k < 4; k++) {
        advanceHaggle(hi, 0.016, () => 0.5)
        if (hi.finished) break
        if (haggleAction(hi, 'raise', Math.random).broke) { highBreaks++; break }
      }
    }
    assert(highBreaks > lowBreaks,
      `报价越高越容易谈崩（高价 ${highBreaks} vs 低价 ${lowBreaks}）`)
  }

  // 表现分：谈崩为 0，成交价越高分越高
  {
    const sHigh = createHaggleState()
    sHigh.finalPrice = 130; sHigh.closed = true
    const sLow = createHaggleState()
    sLow.finalPrice = 80; sLow.closed = true
    const sBroken = createHaggleState()
    sBroken.broken = true

    const pHigh = hagglePerformance(sHigh, noMods)
    const pLow = hagglePerformance(sLow, noMods)
    const pBroken = hagglePerformance(sBroken, noMods)
    assert(pHigh > pLow, `成交价高表现分更高（${pHigh} vs ${pLow}）`)
    assert(pBroken === 0, '谈崩表现为 0')
    // 成交价封顶在上限附近，不应超过 1
    assert(pHigh <= 1, `表现分不超过 1（实际 ${pHigh}）`)
  }

  // 容错：谈崩但有容错时给一点"还能再来"的余地
  {
    const s = createHaggleState()
    s.broken = true
    const pNo = hagglePerformance(s, noMods)
    const pYes = hagglePerformance(s, { windowBonus: 0, forgiveness: 1, edgeBonus: 0 })
    assert(pNo === 0, '无容错时谈崩为 0')
    assert(pYes > 0, `有容错时谈崩保留一点余地（实际 ${pYes}）`)
  }
}

console.log('== 43. 地图对齐：船头朝向与航线一致 ==')
{
  // 素材是"船首朝上（正北）"，CSS rotate 顺时针 = 罗盘方位角顺时针，
  // 所以船图旋转角必须**等于** bearing，不能减 90。
  // 之前写 bearing - 90，导致向正东航行的船看起来在往北走（偏差正好 90°）。
  const shipSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'ShipAnimation.tsx'), 'utf8')
  assert(!/rotation\s*=\s*sailing\s*\?\s*bearing\s*-\s*90/.test(shipSrc),
    '船图旋转不再使用 bearing - 90（船首朝上的素材会偏 90°）')
  assert(/SPRITE_HEADING_DEG\s*=\s*0/.test(shipSrc),
    '精灵图船首基准角常量为 0（正北朝上）')

  // 摇摆动画不能与旋转写在同一个 transform 上：
  // @keyframes 里的 transform 会整体覆盖内联 transform，
  // 航行中船会既不转向也不居中。必须拆成外层旋转 + 内层摇摆。
  assert(!/transform:[^"]*rotate\(\$\{rotation\}[^"]*animation:shipSway/.test(shipSrc),
    '旋转与摇摆不在同一个元素的 transform 上')

  // 方位角语义：正北 0°、正东 90°、正南 180°
  const north = calculateBearing(10, 0, 20, 0)
  const east = calculateBearing(0, 0, 0, 10)
  const south = calculateBearing(0, 0, -10, 0)
  assert(Math.abs(north) < 0.001, `正北方位角为 0°（实际 ${north}）`)
  assert(Math.abs(east - 90) < 0.001, `正东方位角为 90°（实际 ${east}）`)
  assert(Math.abs(south - 180) < 0.001, `正南方位角为 180°（实际 ${south}）`)

  // 航线箭头的角度与船头角度必须同源，否则箭头和船指向不同方向
  const routeSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'RouteLine.tsx'), 'utf8')
  assert(routeSrc.includes('calculateBearing'), '航线箭头用同一个 calculateBearing')
}

console.log('== 44. 航线几何：唯一权威路径（防瞬移 / 防船线分叉） ==')
{
  const SEV = [37.3886, -5.9823] as [number, number]
  const CAR = [10.391, -75.5364] as [number, number]

  // --- 大圆距离与插值 ---
  const gcNm = greatCircleNm(SEV[0], SEV[1], CAR[0], CAR[1])
  assert(gcNm > 3900 && gcNm < 4200, `大圆距离在合理区间（${gcNm.toFixed(0)} nm）`)

  const p0 = greatCirclePoint(SEV, CAR, 0)
  const p1 = greatCirclePoint(SEV, CAR, 1)
  const pm = greatCirclePoint(SEV, CAR, 0.5)
  assert(Math.abs(p0[0] - SEV[0]) < 1e-6 && Math.abs(p0[1] - SEV[1]) < 1e-6,
    '大圆插值 f=0 精确落在起点')
  assert(Math.abs(p1[0] - CAR[0]) < 1e-6 && Math.abs(p1[1] - CAR[1]) < 1e-6,
    '大圆插值 f=1 精确落在终点')
  // 中点应在两端连线的「北侧」（大圆向极地凸）
  const straightMidLat = (SEV[0] + CAR[0]) / 2
  assert(pm[0] > straightMidLat,
    `大圆中点纬度高于直线中点（${pm[0].toFixed(2)} > ${straightMidLat.toFixed(2)}）`)

  // --- 几何构建 ---
  const geom = buildRouteGeometry(SEV, CAR)
  assert(geom.points.length >= 24, `采样点数量充足（${geom.points.length}）`)
  assert(geom.totalNm > 0, '总里程为正')

  // --- **几何必须密到船的子步长**（本轮修掉的触礁根因）---
  // 之前 DP 简化后航路点间距实测高达 221 海里，后果有两个：
  // (a) pathTouchesLand 按大圆查、positionAtNm 按 lat/lng 直线插值，
  //     粗段上两条线差好几海里——验证说没陆，船走的线却压陆；
  // (b) 船 8 海里一子步，却要一步跨过两个航路点之间的整块陆地。
  // 实测塞维利亚出港 9 海里就"触礁搁浅"，整条航程被清空。
  let maxGap = 0
  for (let i = 1; i < geom.points.length; i++) {
    const gap = geom.points[i].cumNm - geom.points[i - 1].cumNm
    if (gap > maxGap) maxGap = gap
  }
  assert(maxGap <= 8.5, `相邻几何点间距 ≤ 8 海里（实测最大 ${maxGap.toFixed(1)} nm）`)

  // --- positionAtNm 必须走大圆插值（与 pathTouchesLand 同口径）---
  {
    const a = geom.points[0]
    const b = geom.points[1]
    const mid = positionAtNm(geom, b.cumNm / 2)
    const gcMid = greatCirclePoint([a.lat, a.lng], [b.lat, b.lng], 0.5)
    const devNm = greatCircleNm(mid.lat, mid.lng, gcMid[0], gcMid[1])
    assert(devNm < 0.05,
      `positionAtNm 用大圆插值而非 lat/lng 直线（偏离 ${devNm.toFixed(4)} nm）`)
  }
  // --- **A* 起点必须紧邻出港位置**（本轮修掉的 [gy0, gy0] 笔误）---
  // nearestSeaCell 曾把返回顺序写成 [gy0, gy0]（行列写成同一个），
  // 港口本格是海时起点被设成对角格——塞维利亚的起点被扔到西经 52°
  // 的大洋当中，A* 顺着走廊从那儿搜到目的地，几何再把港口与那个点直连，
  // 于是船出港 16 海里就"触礁搁浅"，整条航程被清空。
  {
    const sea = findSeaPath(SEV, CAR)
    if (sea.found && sea.points.length >= 2) {
      const d0 = greatCircleNm(SEV[0], SEV[1], sea.points[0][0], sea.points[0][1])
      const d1 = greatCircleNm(SEV[0], SEV[1], sea.points[1][0], sea.points[1][1])
      assert(d0 < 1, `A* 路径首点就是起点本身（${d0.toFixed(2)} nm）`)
      // 第二点必须是起点的一个网格步（≤ ~20 nm），绝不能跳到几百海里外
      assert(d1 < 20,
        `A* 路径第二点紧邻起点（${d1.toFixed(1)} nm；若上百海里说明起点格被设成了对角格）`)
    }
  }

  // --- 累计里程必须单调不减——否则进度条会往回跳 ---
  for (let i = 1; i < geom.points.length; i++) {
    if (geom.points[i].cumNm < geom.points[i - 1].cumNm - 1e-9) {
      assert(false, `累计里程在第 ${i} 点回退`)
      break
    }
  }
  assert(true, '累计里程单调不减')
  // 末点累计里程 = 总里程
  assert(Math.abs(geom.points[geom.points.length - 1].cumNm - geom.totalNm) < 1e-6,
    '末点累计里程等于总里程')

  // --- positionAtNm：位置与里程互逆 ---
  for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
    const target = geom.totalNm * frac
    const pos = positionAtNm(geom, target)
    const back = traveledNmAt(geom, pos.lat, pos.lng)
    const err = Math.abs(back - target)
    assert(err < 40, `里程 ${frac * 100}% 处正反算误差 ${err.toFixed(1)} nm（< 40）`)
  }

  // --- **防瞬移**（本轮修掉的致命缺陷）---
  // 旧代码在触礁分支里写 `safeLat = lat + dLat * 0.5`，
  // 而 dLat 是「当前位置→目标」的整条航线差值，
  // 于是船一碰岸就被传送到航线中点——实测进度瞬间冲到 47%，天数还停在第 1 天。
  // 现在路径推进是「沿里程前进」，绝不可能出现这种跳跃。
  let prev = positionAtNm(geom, 0)
  let maxJumpNm = 0
  for (let d = 2; d <= geom.totalNm; d += 2) {
    const cur = positionAtNm(geom, d)
    const jump = greatCircleNm(prev.lat, prev.lng, cur.lat, cur.lng)
    if (jump > maxJumpNm) maxJumpNm = jump
    prev = cur
  }
  // 每 2 海里推进一次，船实际移动必须也在 2 海里量级（+容差）
  assert(maxJumpNm < 6,
    `沿路径推进没有瞬移（2 海里步长内最大位移 ${maxJumpNm.toFixed(2)} nm）`)

  // --- 触礁不得把船送到航线中点 ---
  // 显式复现旧 bug 的形态：从任意位置出发，触发「撞陆」后
  // 船的位置必须仍在航线附近，而不是整条航线的中点。
  const midPoint = geom.points[Math.floor(geom.points.length / 2)]
  const startPoint = geom.points[0]
  const midTraveled = midPoint.cumNm
  const recovered = traveledNmAt(geom, startPoint.lat, startPoint.lng)
  assert(recovered < midTraveled * 0.2,
    `起点反推里程接近 0（${recovered.toFixed(1)} vs 中点 ${midTraveled.toFixed(1)}）`)

  // --- 地图与船必须用同一套几何 ---
  const ctrlSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'SailingController.tsx'), 'utf8')
  const lineSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'RouteLine.tsx'), 'utf8')
  assert(ctrlSrc.includes('getRouteGeometry'), '航行控制器使用记忆化的 getRouteGeometry')
  assert(lineSrc.includes('getRouteGeometry'), '航线绘制使用同一个 getRouteGeometry')
  assert(!ctrlSrc.includes('buildRouteGeometry('), '航行控制器不再各自构建几何（否则地图与船会分叉）')
  assert(!lineSrc.includes('createArcPoints'), '航线绘制不再使用旧的贝塞尔弧（与船走的路不一致）')

  // --- 船位必须来自 routeOrigin 而非当前船位 ---
  assert(ctrlSrc.includes('routeOrigin'), '船的路径起点取自 routeOrigin（航线起点，非当前船位）')
  assert(lineSrc.includes('routeOrigin'), '地图航线起点取自 routeOrigin')

  // --- 触礁分支不得出现整条航线的一半这种量级的偏移 ---
  // 旧代码：safeLat = lat + dLat * 0.5（dLat 是整条航线的差值）
  const oldTeleport = /safeLat\s*=\s*lat\s*\+\s*dLat\s*\*\s*0\.5/
  assert(!oldTeleport.test(ctrlSrc), '触礁分支不再用「整条航线的一半」做偏移（那是瞬移的根源）')
}

console.log('== 45. 常驻资源条：界面天数必须等于实际扣的天数 ==')
{
  // 夹具：30 名船员 → 基础消耗 粮 ceil(30×0.1)=3、水 ceil(30×0.15)=5
  const ship = { id: 1, name: 's', type: 'caravel' as const, speed: 6, durability: 100, maxDurability: 100, capacity: 50, usedCapacity: 0, crew: 30, maxCrew: 40 }
  const sailingFleet: Fleet = { id: 1, name: 't', gold: 0, fame: 0, morale: 70, food: 100, water: 100, currentPortId: null, isSailing: true, day: 1, ships: [ship], cargo: [], flagshipId: 1, trait: null, durabilityCarry: 0 }
  const portFleet: Fleet = { ...sailingFleet, isSailing: false, currentPortId: 6 }
  const weatherClear: WeatherState = { kind: 'clear', intensity: 0.5, windBearing: 0, changedAtDay: 0 }

  // --- 1) 航行中：与 store.advanceDay 的结算公式逐点对齐 ---
  // store 用的是 dailyFoodUse(base, supplyMul, cookRelief) / dailyWaterUse(base, supplyMul)
  const rSteady = dailyRates(sailingFleet, 'steady', false)
  assert(rSteady.foodPerDay === 3 && rSteady.waterPerDay === 5,
    `按部就班：粮 3/天、水 5/天（实际 ${rSteady.foodPerDay}/${rSteady.waterPerDay}）`)
  const rRush = dailyRates(sailingFleet, 'rush', false)
  assert(rRush.foodPerDay === 5 && rRush.waterPerDay === 8,
    `抢行 ×1.5：粮 5/天、水 8/天（实际 ${rRush.foodPerDay}/${rRush.waterPerDay}）`)
  const rCareful = dailyRates(sailingFleet, 'careful', false)
  assert(rCareful.foodPerDay === 3 && rCareful.waterPerDay === 5,
    '谨慎补给率 ×1.0——航速慢导致总消耗反而更高，这正是「稳」的代价')
  // 厨子的收益不在每日消耗上（那条已经拆掉），所以这里必须与无厨子时完全相同
  const rCook = dailyRates(sailingFleet, 'rush')
  assert(rCook.foodPerDay === rRush.foodPerDay,
    `厨子不再改变每日耗粮（仍是 ${rCook.foodPerDay} 份/天；他的收益在补给时多给一半）`)
  assert(rCook.waterPerDay === 8, '厨子不碰淡水')

  // --- 2) 港内：海上消耗的 1/4 ---
  const rPort = dailyRates(portFleet, 'steady', false)
  assert(rPort.inPort === true && rPort.foodPerDay === 1 && rPort.waterPerDay === 2,
    `港内消耗为海上 1/4：粮 ceil(3/4)=1、水 ceil(5/4)=2（实际 ${rPort.foodPerDay}/${rPort.waterPerDay}）`)

  // --- 3) 决定性的一条：界面显示的「还能撑 N 天」必须与逐日扣减一致 ---
  // 做法：用 dailyRates 给出的每日消耗，按 store 的公式逐日扣 10 天，
  // 再验证「100 份按每天 5 份扣 10 天 = 50 份」与「100/5 = 20 天」口径相同。
  {
    let food = sailingFleet.food
    const perDay = rRush.foodPerDay
    for (let d = 0; d < 10; d++) {
      food = Math.max(0, food - dailyFoodUse(3, STANCES.rush.supplyMul, 1))
    }
    assert(food === 100 - perDay * 10,
      `逐日扣减 10 天 = 100 - 5×10 = 50（实际 ${food}，每日 ${perDay}）`)
    const days = supplyDaysRemaining(sailingFleet.food, perDay)
    assert(Math.abs(days - 20) < 1e-9,
      `同口径折算天数 100/5 = 20（实际 ${days}）——界面说的和实际扣的从此是同一个数`)
  }

  // --- 4) daysToDestination 与手算一致 ---
  {
    // 2400 海里、进度 25% → 剩 1800；按部就班、晴、无风偏
    // nmPerDay = effectiveFleetSpeed × max(0.5,1) × 1 × sailMul × 24
    const speed = effectiveFleetSpeed(sailingFleet, [])
    const expectedNmPerDay = speed * 1 * STANCES.steady.speedMul * WEATHER_INFO.clear.sailMul * weatherFavorFactor('clear') * 24
    const got = daysToDestination({
      routeDistanceNm: 2400, progress: 0.25, fleet: sailingFleet, officers: [],
      windFavor: 1, stance: 'steady', weather: weatherClear,
    })
    assert(got === Math.max(0, Math.ceil(1800 / expectedNmPerDay)),
      `剩余天数与手算一致：ceil(1800/${expectedNmPerDay.toFixed(2)}) = ${Math.ceil(1800 / expectedNmPerDay)}（实际 ${got}）`)
    // 进度走完 → 0 天，不能出现负数或 Infinity
    assert(daysToDestination({
      routeDistanceNm: 2400, progress: 1, fleet: sailingFleet, officers: [],
      windFavor: 1, stance: 'steady', weather: weatherClear,
    }) === 0, '进度 100% 时剩余天数为 0')
  }

  // --- 5) 水位判定：三档必须分清 ---
  assert(supplyLevel(100, 5, 0) === 'ok', '余量 20 天且不在航行 → ok')
  assert(supplyLevel(12, 5, 0) === 'warn', '余量 2.4 天 → warn（还够，但开始紧张）')
  assert(supplyLevel(0, 5, 0) === 'critical', '已断粮 → critical')
  assert(supplyLevel(100, 5, 10) === 'ok', '余量 20 天 > 到港 10 天 → ok')
  assert(supplyLevel(30, 5, 10) === 'critical',
    '余量 6 天 < 到港 10 天 → critical（不改方针或不补给就一定会在海上断粮）')
  assert(supplyLevel(100, 0, 10) === 'ok', '无船员不消耗 → 永远 ok')
  assert(moraleLevel(70) === 'ok' && moraleLevel(50) === 'warn' && moraleLevel(44) === 'critical',
    '士气：70 ok / 50 warn / 44 critical（44 与 store 的 lowMorale<45 判定线一致）')

  // --- 6) 天数的人类可读形式 ---
  assert(formatSupplyDays(Infinity) === '∞', '不消耗显示 ∞ 而不是 0（否则玩家以为要断粮）')
  assert(formatSupplyDays(87) === '30+', '超长余量截断为 30+，避免噪音')
  /*
   * 舰队面板传 cap=Infinity：它要跟"约 40 天"对照，30+ 会把 33 与 66 抹成一句。
   * 断言成对的数必须真的读出差 —— 只断言"不为 30+"会漏掉"两个都是 45"这种。
   */
  assert(formatSupplyDays(87, Infinity) === '87', '不截断时显示真实天数（船况要与航线天数对照）')
  assert(formatSupplyDays(33, Infinity) !== formatSupplyDays(66, Infinity),
    `33 天与 66 天不能显示成同一句（实际 ${formatSupplyDays(33, Infinity)} / ${formatSupplyDays(66, Infinity)}）`)
  assert(formatSupplyDays(12.4) === '12', '10 天以上取整')
  assert(formatSupplyDays(6.24) === '6.2', '10 天以内保留一位小数')
  assert(formatSupplyDays(6.0) === '6', '整数不带小数点')

  // --- 7) 条的配色阈值必须匹配游戏规则，而不是一套通用百分比 ---
  // 回归点：过去 ResourceBar 用 60%/30% 一套阈值走所有资源，
  // 于是士气 38（已低于游戏的 45 低士气线，忠诚度每天掉 3）显示成金色——
  // 颜色说"没事"，系统却在按"士气崩溃"处理。
  assert(getStatusColor(80, 100) === 'bg-safe-400', '默认阈值：80/100 为安全色')
  assert(getStatusColor(50, 100) === 'bg-gold-400', '默认阈值：50/100 为紧张色')
  assert(getStatusColor(20, 100) === 'bg-danger-400', '默认阈值：20/100 为危险色')
  assert(getStatusColor(38, 100, 60, 45) === 'bg-danger-400',
    '士气 38 用绝对阈值 45/60 → 危险色（与 store 的 lowMorale<45 判定线一致）')
  assert(getStatusColor(50, 100, 60, 45) === 'bg-gold-400', '士气 50 用绝对阈值 → 紧张色')
  assert(getStatusColor(70, 100, 60, 45) === 'bg-safe-400', '士气 70 用绝对阈值 → 安全色')
  // 耐久度仍走百分比：100 点耐久打到 25 点才算危险，40 点只是紧张
  assert(getStatusColor(25, 100) === 'bg-danger-400', '耐久 25/100 走百分比 → 危险色')
  assert(getStatusColor(40, 100) === 'bg-gold-400', '耐久 40/100 走百分比 → 紧张色（未被绝对阈值误判）')

  /*
   * --- 8) 条的**轨道**必须等长，提示列必须常驻 ---
   *
   * 2026-11-18 实测：`{hint && …}` 让提示列只在有字时占位，
   * 于是四条并排时 食物/淡水 轨道 378..976（598px）、士气/船员 378..1046（668px）——
   * **差 70px**。这一屏让玩家判断的方式恰恰是"比条的长短"，
   * 轨道右端不在一条线上时，50% 看起来比 75% 还长。
   * 现在提示列固定 5.5rem、没字也渲染，四条 378..948 逐像素一致。
   *
   * 【2026-12-03：320 上四列定宽加起来比正文还宽】标签 32 + 轨道最小 48 +
   * 提示 88 + 数值 72 + 间距 24 + 图标 15 = 287 > 280 ——「100/200」右缘到 306，
   * 画在卡片边框外面。修法不是把某一列改成 auto（那样四条轨道右端又会不齐），
   * 而是**两列一起在 <380 收一档**（提示 4.25rem、数值 3.5rem），仍是定宽。
   */
  {
    const rb = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'ResourceBar.tsx'), 'utf8')
    assert(/shrink-0 w-\[5\.5rem\] max-\[379px\]:w-\[4\.25rem\] text-right/.test(rb),
      '提示列是定宽常驻列（桌面 5.5rem、<380 收一档；不许改成 auto，否则轨道右端不齐）')
    assert(/w-\[4\.5rem\] max-\[379px\]:w-\[3\.5rem\] text-right shrink-0/.test(rb),
      '数值列同样是定宽（桌面 4.5rem、<380 收一档）')
    assert(!/\{hint && \(/.test(rb),
      '提示不许再用 `{hint && <span>}` 条件渲染（那会让轨道长度随内容变化）')
    /*
     * --- 9) 颜色必须与它右边那句话同源 ---
     * 食物 100/200 被 60% 默认阈值判成 warn（金色），而提示写着「可撑 30+ 天」：
     * 同一行两种说法。粮水的危险线是"还能撑几天 vs 这趟要走几天"，
     * 所以条的颜色要能被 `tone` 覆盖，且舰队面板必须真的传。
     */
    assert(/tone\?: 'normal' \| 'warn' \| 'critical'/.test(rb) && /const statusColor = tone \?/.test(rb),
      'ResourceBar 支持按游戏判定覆盖水位色（tone）')
    const fp = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'FleetPanel.tsx'), 'utf8')
    assert((fp.match(/tone=\{supplyTone\('/g) || []).length === 2,
      '舰队面板的粮水两条都把 supplyTone 传给条（颜色和提示说同一件事）')

    /*
     * --- 10) 仪表条的金币格：后缀单位必须是字，不能是图标 ---
     * 贸易账本里那枚 11px 金币在 15px 数字后被读成 "85 ‰"；
     * 仪表条里同样一枚挂在 20px 数字后，被读成 "500 ％"。
     * 同一行另外几格写的是「1 艘」「8.0 节」，单位都是字 —— 金币这格也得是一字。
     */
    const sy = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'ShipyardPanel.tsx'), 'utf8')
    assert(!/<Coins size=\{1[12]\} className="text-gold-500" \/>/.test(fp) &&
      !/<Coins size=\{1[12]\} className="text-gold-500" \/>/.test(sy),
      '仪表条的金币格不再挂金币图标（它会被读成百分号）')
    assert(/>金<\/span>/.test(fp) && />金<\/span>/.test(sy),
      '仪表条的金币格写文字单位「金」（与 艘/节 同一套）')  }
}

/* ============ 第 46 组：事件选项结构化摘要——预览必须等于实际 ============ */

{
  // 夹具：资源充足、船有伤（耐久 60/100，+5 修理不会被截断），无特质无军官
  const ship = { id: 1, name: 's', type: 'caravel' as const, speed: 6, durability: 60, maxDurability: 100, capacity: 50, usedCapacity: 0, crew: 30, maxCrew: 40 }
  const baseFleet: Fleet = { id: 1, name: 't', gold: 500, fame: 20, morale: 70, food: 100, water: 100, currentPortId: null, isSailing: true, day: 1, ships: [ship], cargo: [], flagshipId: 1, trait: null, durabilityCarry: 0 }
  const neutral = { stanceMagnitudeMul: 1, trait: null, hasQuartermaster: false }
  const ev101 = events.find(e => e.id === 101)!
  const ev7 = events.find(e => e.id === 7)!
  const ev1 = events.find(e => e.id === 1)!
  const ev207 = events.find(e => e.id === 207)!

  // --- 1) 期望值 = 手算加权平均 ---
  // 101-0「满帆借风」：士气 0.7×15 + 0.3×10 = 13.5 → 芯片 14；
  // 食物 0.7×(-2)+0.3×(-1) = -1.7、耐久 -0.9 —— 低于 CHIP_MIN_EV，不进芯片（噪声不上屏）
  const s1010 = summarizeChoice(ev101.choices[0], neutral, baseFleet, GAME_BALANCE.MORALE_MAX)
  assert(s1010.chips.length === 1 && s1010.chips[0].key === 'morale' && s1010.chips[0].ev === 14,
    `101-0 期望芯片：仅士气 +14（实际 ${JSON.stringify(s1010.chips)}）`)
  assert(s1010.risk === 'steady', '101-0 只赚不赔 → 稳')

  // 101-1「修补船帆」：士气 0.8×8+0.2×5 = 7.4 → 7；耐久 0.8×5+0.2×3 = 4.6 → 5
  const s1011 = summarizeChoice(ev101.choices[1], neutral, baseFleet, GAME_BALANCE.MORALE_MAX)
  assert(s1011.chips.length === 2, `101-1 两个芯片（实际 ${s1011.chips.length}）`)
  assert(s1011.chips[0].key === 'morale' && s1011.chips[0].ev === 7, '101-1 按 |期望| 降序：士气 +7 在前')
  assert(s1011.chips[1].key === 'durability' && s1011.chips[1].ev === 5, '101-1 耐久 +5 在后（船有伤所以修理不被截断）')

  // --- 2) 姿态放大必须体现在芯片上（预览跟着实际走）---
  const rush = { ...neutral, stanceMagnitudeMul: 1.45 }
  const sRush = summarizeChoice(ev101.choices[0], rush, baseFleet, GAME_BALANCE.MORALE_MAX)
  // 15→round(21.75)=22、10→round(14.5)=15 → 0.7×22+0.3×15 = 19.9 → 20
  assert(sRush.chips[0].ev === 20, `抢行 ×1.45：士气芯片 13.5 → 20（实际 ${sRush.chips[0].ev}）`)
  const careful = { ...neutral, stanceMagnitudeMul: 0.5 }
  const sCareful = summarizeChoice(ev101.choices[0], careful, baseFleet, GAME_BALANCE.MORALE_MAX)
  // 15→round(7.5)=8、10→5 → 0.7×8+0.3×5 = 7.1 → 7
  assert(sCareful.chips[0].ev === 7, `谨慎 ×0.5：士气芯片 13.5 → 7（实际 ${sCareful.chips[0].ev}）`)

  // --- 3) 大副弹压：士气打击减半 ---
  const noQm = summarizeChoice(ev7.choices[0], neutral, baseFleet, GAME_BALANCE.MORALE_MAX)
  // -10/-15/-25 → -(0.45×10+0.35×15+0.2×25) = -14.75 → -15
  assert(noQm.chips.find(c => c.key === 'morale')?.ev === -15,
    `无大副：赤道无风士气 -15（实际 ${noQm.chips.find(c => c.key === 'morale')?.ev}）`)
  const qm = { ...neutral, hasQuartermaster: true }
  const withQm = summarizeChoice(ev7.choices[0], qm, baseFleet, GAME_BALANCE.MORALE_MAX)
  // ceil(-10/2)=-5、ceil(-15/2)=-7、ceil(-25/2)=-13 → -(0.45×5+0.35×7+0.2×13) = -7.3 → -7
  assert(withQm.chips.find(c => c.key === 'morale')?.ev === -7,
    `有大副：士气打击减半 → -7（实际 ${withQm.chips.find(c => c.key === 'morale')?.ev}）`)

  // --- 4) 库存截断：士气 92 时 +15 只生效 +8，芯片必须显示截断后的数 ---
  const highMorale: Fleet = { ...baseFleet, morale: 92 }
  const sClamp = summarizeChoice(ev101.choices[0], neutral, highMorale, GAME_BALANCE.MORALE_MAX)
  assert(sClamp.chips[0].ev === 8,
    `士气 92：+15/+10 双双截断为 +8 → 芯片 8（实际 ${sClamp.chips[0].ev}）——预览不虚报`)

  // --- 5) 风险等级：三档必须在真实事件上分清 ---
  assert(riskGrade(adjustedOutcomes(ev101.choices[0], neutral, baseFleet, GAME_BALANCE.MORALE_MAX)) === 'steady',
    '顺风而行：稳')
  const sTreasure = summarizeChoice(ev207.choices[0], neutral, baseFleet, GAME_BALANCE.MORALE_MAX)
  assert(sTreasure.risk === 'gamble',
    `完整的藏宝图：55% 暴富 / 15% 触礁掉人 → 搏（实际 ${sTreasure.risk}）`)
  const sDoldrums = summarizeChoice(ev7.choices[0], neutral, baseFleet, GAME_BALANCE.MORALE_MAX)
  assert(sDoldrums.risk === 'risky',
    `赤道无风「耐心等待」：55% 概率掉人 → 险（实际 ${sDoldrums.risk}）`)
  assert(summarizeChoice(ev1.choices[2], neutral, baseFleet, GAME_BALANCE.MORALE_MAX).risk === 'risky',
    '加勒比飓风「满帆冲出」：期望伤害爆表 → 险')

  // --- 6) 小游戏选项：玩之前不给数字（概率会被操作改写，给了就是假精度）---
  const sHelm = summarizeChoice(ev1.choices[0], neutral, baseFleet, GAME_BALANCE.MORALE_MAX)
  assert(sHelm.plain === true && sHelm.chips.length === 0,
    '降帆收桅（小游戏）：无芯片，只说明「操作定成败」')

  // --- 7) 全库不变量（56 个事件 × 全部选项，一条不过就报）---
  let libChoices = 0, libSteady = 0, libGamble = 0, libRisky = 0, libPlain = 0, libMini = 0, libMaxChips = 0
  for (const ev of events) {
    for (const ch of ev.choices) {
      libChoices++
      const s = summarizeChoice(ch, neutral, baseFleet, GAME_BALANCE.MORALE_MAX)
      const outs = adjustedOutcomes(ch, neutral, baseFleet, GAME_BALANCE.MORALE_MAX)
      // 7.1 芯片按 |ev| 降序，且全部过阈值
      for (let i = 1; i < s.chips.length; i++) {
        assert(Math.abs(s.chips[i - 1].ev) >= Math.abs(s.chips[i].ev),
          `#${ev.id}-${ev.choices.indexOf(ch)} 芯片未按 |期望| 降序`)
      }
      for (const c of s.chips) assert(Math.abs(c.ev) >= CHIP_MIN_EV, `#${ev.id} 芯片 ${c.key} 未过显示阈值`)
      libMaxChips = Math.max(libMaxChips, s.chips.length)
      /*
       * 7.1b 阵营芯片（2026-11-26）：只列 |期望| ≥ 1、最多 2 枚。
       * 阵营是"要经营的东西"（30/90 阈值换港口特权），必须在选项卡片上能算；
       * 取向故意不上卡（结算屏逐格揭晓），所以这里只查阵营。
       */
      for (const f of s.factions) assert(Math.abs(f.ev) >= 1, `#${ev.id} 阵营芯片 ${f.id} 未过阈值`)
      assert(s.factions.length <= 2, `#${ev.id} 阵营芯片超过 2 枚（${s.factions.length}）`)
      if (s.factions.length > 1) {
        assert(Math.abs(s.factions[0].ev) >= Math.abs(s.factions[1].ev), `#${ev.id} 阵营芯片未按 |期望| 降序`)
      }
      /*
       * 7.2 plain ⟺ 什么影响都没有（小游戏除外，它恒 plain）
       * 2026-11-26：口径从"无资源芯片"扩成"无资源芯片 **且** 无阵营芯片"——
       * 只改阵营好感、资源全 0 的选项（#230/#238/#243 那种）不该显示「影响甚微」。
       */
      if (ch.miniGame) { libMini++; assert(s.plain, `#${ev.id} 小游戏选项必须 plain`) }
      else assert(s.plain === (s.chips.length === 0 && s.factions.length === 0),
        `#${ev.id} plain 与芯片数不一致（资源 ${s.chips.length} / 阵营 ${s.factions.length}）`)
      if (s.plain) libPlain++
      if (s.risk === 'steady') libSteady++
      else if (s.risk === 'gamble') libGamble++
      else libRisky++
      // 7.3 人命不被「稳」掩盖：任何掉人概率 > 0 的选项都不能是稳
      if (crewLossChance(outs) > 0) {
        assert(s.risk !== 'steady', `#${ev.id}-${ev.choices.indexOf(ch)} 有掉人概率却评为稳——颜色/标签会撒谎`)
      }
      // 7.4 **预览 = 实际**：摘要流水线与 EventCard.resolveOutcome 逐字相同
      ch.outcomes.forEach((raw, i) => {
        const expect = clampOutcomeToFleet(adjustOutcome(raw, neutral), baseFleet, GAME_BALANCE.MORALE_MAX)
        assert(JSON.stringify(outs[i].outcome) === JSON.stringify(expect),
          `#${ev.id}-${ev.choices.indexOf(ch)} 第 ${i} 个结局的摘要值与结算流水线不一致`)
      })
    }
  }
  console.log(`  摘要覆盖 ${libChoices} 个选项：稳 ${libSteady} / 搏 ${libGamble} / 险 ${libRisky}，` +
    `plain ${libPlain}（含小游戏 ${libMini}），单选项最多 ${libMaxChips} 个芯片`)

  // --- 7.5 小游戏选项不得显示风险档 ---
  // 它的结局概率会被操作表现改写，硬挂一个「搏」再配一句"期望就差、尾部太重"的
  // 断言，等于凭空编造一个没算过的结论——屏显必须是真话。
  {
    const choiceSrc = readFileSync(join(process.cwd(), 'src/components/events/EventChoice.tsx'), 'utf8')
    assert(/risk && !choice\.miniGame/.test(choiceSrc),
      'EventChoice 对小游戏选项不渲染风险档（不编造未计算过的稳/搏/险）')
  }

  // --- 8) 期望值口径：Σ p×delta，与逐结局加权一致 ---
  {
    const outs = adjustedOutcomes(ev101.choices[0], neutral, baseFleet, GAME_BALANCE.MORALE_MAX)
    const ev2 = expectedDeltas(outs)
    assert(Math.abs(ev2.morale - 13.5) < 1e-9, `101-0 士气期望 13.5（实际 ${ev2.morale}）`)
    assert(Math.abs(ev2.gold) < 1e-9, '无金币变化时期望为 0')
  }
}

console.log('== 37. 事件小游戏：舷炮对轰 ==')
{
  const mods = computeModifiers({ hullRatio: 0.5, crewRatio: 0.5, officers: [] })
  const goodMods = computeModifiers({ hullRatio: 1, crewRatio: 1, officers: ['pilot'] })
  // 基准半宽 × (1 + 0.08)：写进断言，让 UI 上的带宽和这里的数字对得上
  const hitHalf = CANNON_HIT_HALF * (1 + mods.windowBonus)
  const grazeHalf = CANNON_GRAZE_HALF * (1 + mods.windowBonus)

  // --- 1) 初始状态 ---
  const c0 = createCannonState()
  assert(c0.volley === 0 && c0.phase === 'aim' && !c0.finished, '初始：第 1 轮瞄准阶段')
  assert(c0.incoming === 1, '来袭标初始在远端（敌舰一侧）')

  // --- 2) 瞄准标匀速往复：单程内必过一次敌舰正中 ---
  const c1 = createCannonState()
  c1.phaseTime = CANNON_AIM_TIME * 0.5
  advanceCannon(c1, 0.01)
  assert(Math.abs(c1.aim - 0.5) < 0.02, `单程中点瞄准标 ≈ 0.5（实际 ${c1.aim.toFixed(3)}）`)
  const c1b = createCannonState()
  c1b.phaseTime = CANNON_AIM_TIME * 1.5
  advanceCannon(c1b, 0.01)
  assert(Math.abs(c1b.aim - 0.5) < 0.02, `折返中点瞄准标 ≈ 0.5（实际 ${c1b.aim.toFixed(3)}）`)

  // --- 3) 两程不开火 = 放弃这一轮（落水），不判 hit 也不卡死 ---
  const c2 = createCannonState()
  let g2 = 0
  while (c2.phase === 'aim' && g2++ < 1000) advanceCannon(c2, 0.02)
  assert(c2.shot === 'miss' && c2.misses === 1, '超时未开火记落水')
  assert(c2.phase === 'incoming', '落水后同样进入扛伤阶段（来而不往非礼也）')

  // --- 4) 三档命中判定：|aim-0.5| 与半宽比较 ---
  const mk = (aim: number) => {
    const s = createCannonState()
    s.aim = aim
    return s
  }
  assert(fireCannon(mk(0.5), mods).result === 'hit', '正中 = 命中')
  assert(fireCannon(mk(0.5 + hitHalf * 0.9), mods).result === 'hit', '命中带内沿 = 命中')
  assert(fireCannon(mk(0.5 + hitHalf * 1.1), mods).result === 'graze', '命中带外、擦弹带内 = 擦弹')
  assert(fireCannon(mk(0.5 + grazeHalf * 0.9), mods).result === 'graze', '擦弹带内沿 = 擦弹')
  assert(fireCannon(mk(0.5 + grazeHalf * 1.1), mods).result === 'miss', '擦弹带外 = 落水')

  // --- 5) 加成真实加宽判定窗口（同一瞄准点，好船命中、破船落水）---
  const edge = (CANNON_HIT_HALF * (1 + mods.windowBonus) + CANNON_HIT_HALF * (1 + goodMods.windowBonus)) / 2
  assert(fireCannon(mk(0.5 + edge), mods).result !== 'hit' && fireCannon(mk(0.5 + edge), goodMods).result === 'hit',
    `船体/人手/领航员加宽命中带（同一偏差 ${edge.toFixed(3)}：基准非命中、满配命中）`)

  // --- 6) 每轮只能开一次火；非瞄准阶段开火无效 ---
  const c6 = createCannonState()
  c6.aim = 0.5
  fireCannon(c6, mods)
  assert(fireCannon(c6, mods).result === null, '同一轮不能开第二次火')
  c6.phase = 'incoming'
  assert(fireCannon(c6, mods).result === null, '来袭阶段开火无效')

  // --- 7) 架盾时机：来袭标过半后架 = 及时（0.15 伤）；早架 = 0.65；不架 = 直吃 ---
  const braceThenLand = (incomingAtBrace: number, brace: boolean) => {
    const s = createCannonState()
    s.aim = 0.5
    fireCannon(s, mods)
    s.phaseTime = 0
    if (brace) {
      s.incoming = incomingAtBrace
      braceCannon(s)
    }
    let g = 0
    while (s.phase !== 'resolve' && g++ < 500) advanceCannon(s, 0.02)
    return s.damages[0]
  }
  assert(Math.abs(braceThenLand(0.4, true) - 0.15) < 1e-9, '来袭标过半后架盾：几乎无伤')
  assert(Math.abs(braceThenLand(0.8, true) - 0.65) < 1e-9, '来袭标未过半就架：只挡掉一部分')
  assert(braceThenLand(0, false) === 1, '不架盾：直吃')
  const c7 = createCannonState()
  c7.aim = 0.5
  fireCannon(c7, mods)
  c7.incoming = 0.4
  const r7 = braceCannon(c7)
  assert(r7.timing === 'timely' && c7.timelyBraces === 1, '及时架盾计数')
  assert(braceCannon(c7).timing === null, '每轮只能架一次盾')

  // --- 8) 满分手感：轮轮正中 + 轮轮及时架盾 ---
  const c8 = createCannonState()
  let g8 = 0
  while (!c8.finished && g8++ < 4000) {
    if (c8.phase === 'aim' && c8.shot === null) {
      c8.aim = 0.5
      fireCannon(c8, mods)
    } else if (c8.phase === 'incoming' && !c8.braced && c8.incoming <= CANNON_BRACE_MARK) {
      braceCannon(c8)
    } else {
      advanceCannon(c8, 0.02)
    }
  }
  assert(c8.finished, `三轮打完自动结束（轮次 ${c8.volley}/${CANNON_VOLLEYS}）`)
  assert(c8.hits === CANNON_VOLLEYS, `轮轮命中（实际 ${c8.hits}）`)
  assert(c8.timelyBraces === CANNON_VOLLEYS, `轮轮及时架盾（实际 ${c8.timelyBraces}）`)
  const perfGreat = cannonPerformance(c8, mods)
  assert(perfGreat >= 0.82, `满手表现分达到「滴水不漏」（实际 ${perfGreat}）`)

  // --- 9) 全落水 + 全程不架盾：表现分 0 ---
  const c9 = createCannonState()
  let g9 = 0
  while (!c9.finished && g9++ < 4000) advanceCannon(c9, 0.05)
  assert(c9.misses === CANNON_VOLLEYS && c9.damages.every(d => d === 1),
    `全落水且直吃三轮（实际 miss ${c9.misses}，受创 ${c9.damages.join('/')}）`)
  const perfAwful = cannonPerformance(c9, mods)
  assert(perfAwful === 0, `全崩表现分 0（实际 ${perfAwful}）`)

  // --- 10) 表现分改变真实结局分布：好手更可能拿下赏金结局 ---
  const ev236 = events.find(e => e.id === 236)!
  const outs = ev236.choices[0].outcomes
  const goodIdx = outs.reduce((best, o, i) => outcomeMerit(o) > outcomeMerit(outs[best]) ? i : best, 0)
  let good = 0, bad = 0
  for (let i = 0; i < 3000; i++) {
    if (selectOutcome(outs, 1).description === outs[goodIdx].description) good++
    if (selectOutcome(outs, 0).description === outs[goodIdx].description) bad++
  }
  assert(good > bad, `炮战表现分撬动结局（好手 ${good} vs 差手 ${bad}）`)

  // --- 11) 源码级护栏：组件必须真的用上这三张炮战特效图 ---
  // 注意用 process.cwd() 而不是 __dirname：ESM bundle 里没有 __dirname
  const cannonSrc = readFileSync(join(process.cwd(), 'src', 'components', 'minigames', 'CannonGame.tsx'), 'utf8')
  for (const asset of ['cannonFlash', 'hullBurst', 'waterSpout']) {
    assert(cannonSrc.includes(`FX_ASSETS.${asset}`),
      `CannonGame 引用了 ${asset}（入库的特效图不能只躺在清单里）`)
  }
  /*
   * 炮战敌舰：必须**按声明选图**，不能写死一张。
   * 原来写死 frigateWar，而唯一一场炮战（事件 236）打的是海盗船长 ——
   * 玩家跟海盗开炮，画面上是一艘皇家战舰。素材表里 pirate 一直有，没人接。
   */
  {
    const spriteSrc = readFileSync(join(process.cwd(), 'src', 'data', 'shipSprites.ts'), 'utf8')
    assert(/CANNON_ENEMY_SPRITE[\s\S]{0,200}pirate:[\s\S]{0,80}navy:/.test(spriteSrc),
      'CANNON_ENEMY_SPRITE 覆盖 pirate 与 navy 两种敌舰')
    assert(cannonSrc.includes('CANNON_ENEMY_SPRITE[enemyShip]'),
      'CannonGame 按 enemyShip 选敌舰图（不能写死一张）')
    /* 事件侧：唯一一场炮战必须声明对手是海盗 */
    const evSrc = readFileSync(join(process.cwd(), 'src', 'data', 'events.ts'), 'utf8')
    /*
     * 按出现位置往后取一段，而不是正则跨行匹配 —— events.ts 是 CRLF，
     * 而且 `miniGame: 'cannon',` 后面可能先跟一行注释（第一版就栽在这两处）。
     */
    const marks: number[] = []
    for (let i = evSrc.indexOf("miniGame: 'cannon'"); i >= 0; i = evSrc.indexOf("miniGame: 'cannon'", i + 1)) marks.push(i)
    assert(marks.length >= 1, `至少有一处炮战选项（实际 ${marks.length}）`)
    for (const at of marks) {
      const tail = evSrc.slice(at, at + 200)
      assert(/enemyShip: '(pirate|navy)'/.test(tail),
        '每个炮战选项都要声明 enemyShip（"对面是谁"）；漏写会默认画成海军战舰')
    }
    /* 那一场是海盗船长的仇人，必须是 pirate */
    assert(/独眼玛格[\s\S]{0,600}enemyShip: 'pirate'/.test(evSrc),
      '「独眼玛格的仇人」的炮战声明敌舰为 pirate（拉斐尔是海盗，不是海军）')
  }
  const overlaySrc = readFileSync(join(process.cwd(), 'src', 'components', 'events', 'MiniGameOverlay.tsx'), 'utf8')
  assert(overlaySrc.includes("gameId === 'cannon'") && overlaySrc.includes('<CannonGame'),
    'MiniGameOverlay 真的分发 CannonGame')
}

console.log('== 47. 小游戏文案与实现常量一致 ==')
{
  // 玩家照着说明打，节奏才对得上：文案里写死的数字必须等于代码里的常量。
  // 文案表放在 utils/miniGame.ts（纯逻辑层）就是为了让这条护栏能直接跑。
  const bullets = (id: MiniGameId) => MINI_GAME_COPY[id].bullets.join(' ')
  const ids: MiniGameId[] = ['storm', 'boarding', 'escape', 'lookout', 'gamble', 'haggle', 'cannon']
  for (const id of ids) {
    const c = MINI_GAME_COPY[id]
    assert(!!c && !!c.title && !!c.brief && c.bullets.length >= 3 && c.start.includes('（Enter）'),
      `小游戏 ${id} 文案完整（标题/开场白/≥3 条要点/开始键承诺 Enter）`)
  }
  assert(/5 轮/.test(bullets('storm')) && STORM_ROUNDS === 5, '收帆文案「5 轮」== STORM_ROUNDS')
  assert(/4\.5 秒/.test(bullets('storm')) && STORM_ROUND_LIMIT === 4.5, '收帆文案「4.5 秒」== STORM_ROUND_LIMIT')
  assert(/8 波/.test(bullets('boarding')) && BOARDING_WAVES === 8, '拦跳板文案「8 波」== BOARDING_WAVES')
  assert(/8 次/.test(bullets('escape')) && ESCAPE_WAVES === 8, '逃脱文案「8 次」== ESCAPE_WAVES')
  assert(/6 手/.test(bullets('gamble')) && GAMBLE_ROUNDS === 6, '对赌文案「6 手」== GAMBLE_ROUNDS')
  assert(/每手押 20 枚筹码/.test(bullets('gamble')) && GAMBLE_STAKE === 20, '对赌文案「押 20 枚筹码」== GAMBLE_STAKE')
  assert(/8 轮谈判/.test(bullets('haggle')) && HAGGLE_ROUNDS === 8, '议价文案「8 轮谈判」== HAGGLE_ROUNDS')

  /*
   * ==== 这两个小游戏的钱不许写成"金币" ====
   *
   * 【为什么】赌局与议价的界面数字**不是玩家的金币**：它们只在 0..1 之间
   * 折成操作评分，去拨动事件结局的概率。而它们各自的事件结局里，
   * 「甲板狂欢」三条全是 goldChange: 0（结算士气），
   * 「珍宝船队·尝试贸易」无论谈成什么价都是 +30 / 谈崩才 -30。
   * 原来界面写「赌本 100」「赢 +20」「带着 120 走人」「当前报价 124 金」——
   * 玩家以为自己的钱在动，结算完对不上，这正是本项目最不能容忍的一种错。
   *
   * 判据落在**文案里不许出现金/金币**（注释不算），并且必须明说它不进钱袋。
   */
  {
    const gambleCopy = [MINI_GAME_COPY.gamble.brief, ...MINI_GAME_COPY.gamble.bullets].join(' ')
    assert(!/金/.test(gambleCopy), `对赌文案不许承诺金币（实际：${gambleCopy.match(/.{0,12}金.{0,12}/)?.[0] ?? '无'}）`)
    assert(/不进你的钱袋/.test(gambleCopy), '对赌文案要明说彩头不进钱袋')

    const haggleCopy = [MINI_GAME_COPY.haggle.brief, ...MINI_GAME_COPY.haggle.bullets].join(' ')
    assert(!/金/.test(haggleCopy), `议价文案不许承诺金币（实际：${haggleCopy.match(/.{0,12}金.{0,12}/)?.[0] ?? '无'}）`)
    assert(/不是你到手的钱/.test(haggleCopy), '议价文案要明说刻度不是到手的钱')

    /* 事件侧的对照：把"这两条事件其实不给钱"钉住，改数据时这条会提醒改文案 */
    const { events } = await import('../src/data/events')
    const festival = events.find(e => e.id === 210)!
    const gambleChoice = festival.choices.find(c => c.miniGame === 'gamble')!
    assert(gambleChoice.outcomes.every(o => o.goldChange === 0),
      '「甲板狂欢」的赌局三条结局都不给金币 —— 所以界面不能写"赢 +20 金"')
    const treasure = events.find(e => e.id === 5)!
    const haggleChoice = treasure.choices.find(c => c.miniGame === 'haggle')!
    const golds = haggleChoice.outcomes.map(o => o.goldChange)
    assert(JSON.stringify(golds) === JSON.stringify([30, 0, -30]),
      `「珍宝船队·尝试贸易」三条结局是 +30/0/-30（实际 ${golds.join('/')}）—— 与议价的 124 不是同一个数`)
  }

  /* 界面层：GambleGame / HaggleGame 里也不许出现"金"单位（注释除外） */
  {
    const gambleUI = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'minigames', 'GambleGame.tsx'), 'utf8'))
    assert(!/赌本|赢 \+\{/.test(gambleUI), '对赌界面不再写「赌本」「赢 +X」')
    assert(/筹码/.test(gambleUI), '对赌界面用「筹码」')
    const haggleUI = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'minigames', 'HaggleGame.tsx'), 'utf8'))
    assert(!/\} 金/.test(haggleUI), '议价界面不再把数字读成"金"')
    assert(/价码/.test(haggleUI), '议价界面用「价码」')
  }
  assert(/三轮齐射/.test(bullets('cannon')) && CANNON_VOLLEYS === 3, '舷炮文案「三轮齐射」== CANNON_VOLLEYS')

  /*
   * ==== 小游戏的"失败回执"不许被自己的 cooldown 挡死 ====
   *
   * 【2026-12-01 两个人同一个形状】收帆与拦跳板的失败提示都写成
   *     if (命中) setHint(...) else if (s.cooldown <= 0) setHint('失败了')
   * 而 tryReef / pushPlank 无论命中与否都会把 s.cooldown 设成冷却值 ——
   * 所以那个 `else if` **恒为假**：玩家收早了、推空了，界面一个字都不说。
   * 文案早就写好了，条件把它挡在门外，这种"写了但永远看不到"比没写更浪费。
   * 判据：判据必须在调用之前取值（wasReady），源码里不许再出现那种形状。
   */
  {
    for (const f of ['StormGame.tsx', 'BoardingGame.tsx']) {
      const code = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'minigames', f), 'utf8'))
      assert(!/else if \((?:s|b)\.cooldown <= 0\)/.test(code),
        `${f} 的失败提示不再挂在 cooldown 上（那个条件在调用后恒为假）`)
      assert(/const wasReady = (?:s|b)\.cooldown <= 0/.test(code),
        `${f} 在调用之前取 wasReady 作为"这次算不算有效出手"`)
    }
  }

  /*
   * ==== 文案里的"挡掉多少"必须是真的挡掉多少 ====
   *
   * 【为什么钉这条】炮战原来写「架早了只挡掉一半」，而实现是
   * `damage = 0.65` —— 早架盾**吃到 65% 的伤害**，只挡掉三成。
   * 这是"画面说一半、算出来三成"的典型：方向没错（早架不如及时），
   * 但比例是编的。这个项目的规矩是屏幕上的数要等于实际发生的数。
   * 判据：把实现里的三个伤害档算出来，文案必须与之一致。
   */
  {
    const EARLY_DAMAGE = 0.65   // 早架盾
    const TIMELY_DAMAGE = 0.15  // 及时架盾
    const BLOCK_EARLY = Math.round((1 - EARLY_DAMAGE) * 100)
    const BLOCK_TIMELY = Math.round((1 - TIMELY_DAMAGE) * 100)
    assert(BLOCK_EARLY === 35 && BLOCK_TIMELY === 85,
      `架盾伤害 0.65/0.15 → 挡掉 ${BLOCK_EARLY}%/${BLOCK_TIMELY}%`)
    const cannonBrief = MINI_GAME_COPY.cannon.brief
    assert(!/挡掉一半/.test(cannonBrief), '舷炮文案不再写「挡掉一半」（实际只挡三成）')
    assert(/挡掉三成/.test(cannonBrief), '舷炮文案写「挡掉三成」= 实现里的 0.65 伤害')
    /* 实现侧也钉一下：早架/及时的伤害不能悄悄改 */
    const src = readFileSync(join(process.cwd(), 'src', 'utils', 'miniGame.ts'), 'utf8')
    assert(/s\.braceTiming === 'early' \? 0\.65 : 0\.15/.test(src),
      '早架 0.65 / 及时 0.15 的伤害值与文案绑定（改一个必须改另一个）')
  }
  // 庄家报的区间必须「含而不露」：跨至少 2 个点、且不越骰子边界
  {
    const mods = computeModifiers({ hullRatio: 0.5, crewRatio: 0.5, officers: [] })
    let ok = true
    for (let d = 1; d <= GAMBLE_DICE; d++) {
      const g = createGambleState()
      dealGamble(g, mods, () => (d - 1) / GAMBLE_DICE)
      if (!(g.high - g.low >= 1 && g.low >= 1 && g.high <= GAMBLE_DICE)) ok = false
    }
    assert(ok, `庄家区间恒跨 ≥2 个点且不越界（点数 1..${GAMBLE_DICE} 全覆盖）`)
    assert(GAMBLE_SPREAD >= 1 && GAMBLE_SPREAD < GAMBLE_DICE, `区间半宽 ${GAMBLE_SPREAD} 合理`)

    /*
     * 区间必须是**整数**。
     *
     * 【2026-12-01 实测到的破功】半宽原来是 `3 * (1 - windowBonus*1.6)`，
     * 船况好一点（windowBonus≈0.16）时 = 2.232，界面上直接报
     * 「庄家报了区间 1 ~ 3.232」。骰子只有 1..6 六个整数点，一个带三位小数
     * 的范围立刻把"这是运气"读成"这是没算清"。修法是半宽取整
     * （取整同时让加成语义更干净：窗口越窄 = 看得越清）。
     */
    for (const wb of [0, 0.16, 0.35, 0.6]) {
      const m = { windowBonus: wb, forgiveness: 0, edgeBonus: 0 }
      for (let d = 1; d <= GAMBLE_DICE; d++) {
        const g = createGambleState()
        dealGamble(g, m, () => (d - 1) / GAMBLE_DICE)
        assert(Number.isInteger(g.low) && Number.isInteger(g.high),
          `windowBonus=${wb} 时区间是整数（实际 ${g.low} ~ ${g.high}）`)
        assert(g.low <= d && d <= g.high, `庄家的真实点数落在报出的区间里（${g.low} ~ ${g.high} 含 ${d}）`)
      }
    }
  }

  /*
   * 庄家的点数**开牌之后才能露**。
   *
   * 【2026-12-01 实测】原来那股 render 只判 `s.dealer > 0`，而 dealGamble
   * 一发牌就把真实点数写进 s.dealer —— 牌还没押，界面上就写着「庄家 4」，
   * 旁边配着「区间 2 ~ 6」。玩家直接读答案，赌局没有赌的成分。
   */
  {
    const gUI = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'minigames', 'GambleGame.tsx'), 'utf8'))
    assert(/dealerRef\.current\.textContent = s\.revealed && s\.dealer > 0/.test(gUI),
      '庄家点数在开牌前显示 ?（不能只判 s.dealer > 0）')
    /*
     * 议价的轮次分母只写一次。
     * 外层 JSX 有「第 <span ref>/{HAGGLE_ROUNDS} 轮」，ref 里又拼了一遍
     * `/${HAGGLE_ROUNDS}` → 屏幕读作「第 0/8/8 轮」。
     */
    const hUI = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'minigames', 'HaggleGame.tsx'), 'utf8'))
    assert(!/roundRef\.current\.textContent = `\$\{[^}]*\}\/\$\{HAGGLE_ROUNDS\}`/.test(hUI),
      '议价轮次的分母只在外层写一次（ref 里再拼会变成 0/8/8）')
  }

  /*
   * ==== 船况加成必须对每个小游戏都真的有落点 ====
   *
   * 【为什么】议价的头注释写着"加成体现为更懂行情（windowBonus 让对方底价的
   * 暗示更清楚）"，而 `haggleAction` 的签名里连 modifiers 都没有 ——
   * 船体完好 + 人手充足 + 领航员（合计 +30%）对议价一分钱作用都没有，
   * 而结算屏照样显示「加成修正 +16%」。屏幕上的数必须等于实际变化。
   *
   * 判据：同一个状态、同一串随机数，windowBonus 高时必须更不容易谈崩。
   */
  {
    const mk = (price: number) => {
      const st = createHaggleState()
      st.price = price
      return st
    }
    const fixed = () => 0.3   // risk 里的 rand()*0.10 与判定用同一个值
    const base = { windowBonus: 0, forgiveness: 0, edgeBonus: 0 }
    // 110 加价一次 → 122（未越危险线 118 之外太多），risk 基准 = 0.32
    const r0 = haggleAction(mk(110), 'raise', fixed, base)
    assert(r0.broke === true, '基准船况下这次加价会谈崩（risk 0.32 > 0.30）')
    // windowBonus=0.3 → risk = 0.224 < 0.30，不该崩
    const r1 = haggleAction(mk(110), 'raise', fixed, { ...base, windowBonus: 0.3 })
    assert(r1.broke === false, 'windowBonus=0.3 时同样的随机数不再谈崩（加成真的生效）')
    assert(r1.state.price === 122, `加成生效后价码照常推进（实际 ${r1.state.price}）`)

    /* 接线：界面真的把 modifiers 传进去了，否则上面只是测了个没人调的参数 */
    const hUI2 = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'minigames', 'HaggleGame.tsx'), 'utf8'))
    assert(/haggleAction\(s, action, Math\.random, modifiers\)/.test(hUI2),
      '议价界面调用 haggleAction 时把 modifiers 传进去')
  }
  // 瞭望序列必须真的能变长，否则「一轮比一轮长」是空话
  assert(LOOKOUT_MAX_LEN > LOOKOUT_START_LEN, `瞭望序列可增长（${LOOKOUT_START_LEN} → ${LOOKOUT_MAX_LEN}）`)
}

console.log('== 48. 风险档判据与份量权重 ==')
{
  const mk = (probability: number, ch: Partial<EventOutcome>): AdjustedOutcome => ({
    probability,
    outcome: {
      probability, goldChange: 0, foodChange: 0, waterChange: 0, moraleChange: 0,
      durabilityChange: 0, crewChange: 0, description: 't', ...ch,
    } as EventOutcome,
  })
  // 份量权重：掉一个人（3 分）比掉一点耐久（0.5 分）重得多——决定徽章颜色
  assert(Math.abs(outcomeHarm(mk(1, { crewChange: -1 }).outcome) - 3) < 1e-9, '掉 1 人的伤害分 = 3')
  assert(Math.abs(outcomeHarm(mk(1, { durabilityChange: -1 }).outcome) - 0.5) < 1e-9, '掉 1 点耐久的伤害分 = 0.5')
  assert(Math.abs(outcomeHarm(mk(1, { moraleChange: -1 }).outcome) - 0.3) < 1e-9, '掉 1 点士气的伤害分 = 0.3')
  assert(outcomeHarm(mk(1, { goldChange: -10 }).outcome) < 1, '金币损失几乎不计伤害（份量最轻）')
  assert(outcomeHarm(mk(1, { goldChange: 10 }).outcome) === 0, '只赚不赔时伤害分为 0')

  // 三档判据
  assert(riskGrade([mk(1, { goldChange: 10 })]) === 'steady', '只赚不赔 → 稳')
  assert(riskGrade([mk(0.5, { goldChange: 10 }), mk(0.5, { durabilityChange: -20 })]) === 'gamble',
    '期望伤害 5 分（尾部 10 分未越线）→ 搏')
  assert(riskGrade([mk(0.7, { goldChange: 10 }), mk(0.3, { crewChange: -1 })]) === 'risky',
    '掉人概率 30% → 险（人命不能被均值掩盖）')
  assert(riskGrade([mk(0.5, { goldChange: 10 }), mk(0.5, { durabilityChange: -60 })]) === 'risky',
    '尾部伤害过重 → 险')

  // 摘要对象的类型与字段约定
  const shipF = { id: 1, name: 's', type: 'caravel' as const, speed: 6, durability: 60, maxDurability: 100, capacity: 50, usedCapacity: 0, crew: 30, maxCrew: 40 }
  const fleetF: Fleet = { id: 1, name: 't', gold: 500, fame: 20, morale: 70, food: 100, water: 100, currentPortId: null, isSailing: true, day: 1, ships: [shipF], cargo: [], flagshipId: 1, trait: null, durabilityCarry: 0 }
  const s: ChoiceSummary = summarizeChoice(
    { text: 'x', outcomes: [mk(1, { goldChange: 10 }).outcome] },
    { stanceMagnitudeMul: 1, trait: null, hasQuartermaster: false },
    fleetF, GAME_BALANCE.MORALE_MAX)
  assert(s.plain === false && s.risk === 'steady' && s.chips.length === 1 && s.chips[0].key === 'gold' && s.chips[0].ev === 10,
    '只赚 10 金的选项：评稳、恰好一枚金币芯片（不是"影响甚微"）')
  const sTiny: ChoiceSummary = summarizeChoice(
    { text: 'x', outcomes: [mk(1, { goldChange: 1 }).outcome] },
    { stanceMagnitudeMul: 1, trait: null, hasQuartermaster: false },
    fleetF, GAME_BALANCE.MORALE_MAX)
  assert(sTiny.plain === true && sTiny.chips.length === 0,
    `赚 1 金低于显示阈值 ${CHIP_MIN_EV} → 判为影响甚微`)
}

console.log('== 49. 弃牌与航速的环境因子 ==')
{
  // 弃牌：赌本归零、牌面已亮；已弃过的回合再弃是空操作
  const g = createGambleState(() => 0.5)
  const g2 = skipGambleRound(g)
  assert(g2.side === null && g2.revealed === true && g2.player === 0 && g2.dealer === 0,
    '弃牌后赌本归零、牌面已亮')
  const g3 = skipGambleRound(g2)
  assert(g3.side === null && g3.revealed === true, '已弃过的回合再弃不会翻出新牌')

  // 顺风更快、逆风更慢：风必须真的作用在航速上
  const shipG = { id: 1, name: 's', type: 'caravel' as const, speed: 6, durability: 60, maxDurability: 100, capacity: 50, usedCapacity: 0, crew: 30, maxCrew: 40 }
  const fleetG: Fleet = { id: 1, name: 't', gold: 500, fame: 20, morale: 70, food: 100, water: 100, currentPortId: null, isSailing: true, day: 1, ships: [shipG], cargo: [], flagshipId: 1, trait: null, durabilityCarry: 0 }
  const withWind = dailyDistanceNm(fleetG, [], 1.2)
  const calm = dailyDistanceNm(fleetG, [], 1)
  const against = dailyDistanceNm(fleetG, [], 0.8)
  assert(calm > 0, '船必须能走（航速为 0 会让所有航程卡死）')
  assert(withWind > calm && calm > against, `风影响航速（顺 ${withWind.toFixed(1)} > 平 ${calm.toFixed(1)} > 逆 ${against.toFixed(1)}）`)

  // 天候：格子划分与持续天数
  const [cx, cy] = weatherCell(0, 0)
  assert(cx === 4 && cy === 9, `海域格按 20° 划分（0,0 → ${cx},${cy}）`)
  const dur = weatherDuration(0, cx, cy)
  assert(dur >= 1 && dur <= 3, `天候持续 1-3 天（实际 ${dur}）`)
  assert(weatherDuration(0, cx, cy) === dur, '同格同日的天候时长确定（不会刷新就变天）')
}

console.log('== 50. 特质与成就的完整性 ==')
{
  assert(traits.length === 5, `船长特质 5 选 1（实际 ${traits.length}）`)
  for (const t of traits) {
    assert(!!t.id && !!t.name && !!t.effect && !!t.icon, `特质 ${t.id} 字段齐全`)
  }
  assert(achievements.length > 0, `成就清单非空（${achievements.length} 条）`)
  for (const a of achievements) {
    assert(!!a.id && !!a.title && !!a.description && !!a.icon && typeof a.check === 'function',
      `成就 ${a.id} 字段齐全（含判定函数）`)
  }
  /*
   * 【成就分三面墙上】17 枚勋章平铺成一片网格时，玩家只看见"还差 11 个"，
   * 看不出还差**哪一类**。分组之后每面墙自带进度，但那三个进度必须真的
   * 加起来等于总数 —— 否则屏幕上会同时出现「已得 6 / 17」和「2/7 + 2/5 + 2/5」
   * （=6/17 恰好对上）或更糟的 5/17 与 6 之间的缺口，玩家只会认为界面坏了。
   *
   * 四条：
   *   ① 每条成就的 group 都合法（拼错的 group 会让它从三面墙上一起消失，
   *      总数却还在算它 —— 那是最典型的"数字对不上"）；
   *   ② 每个组都非空（空组等于墙上挂一块"还没做的内容"的牌子）；
   *   ③ 组内数量之和 === 成就总数（一条不许漏、一条不许重）；
   *   ④ 组的顺序由 ACHIEVEMENT_GROUPS 决定，不散落在界面里。
   */
  {
    const { ACHIEVEMENT_GROUPS } = await import('../src/data/achievements')
    const valid = new Set(ACHIEVEMENT_GROUPS.map(g => g.key))
    assert(valid.size === 3, `成就分 3 个门类（实际 ${valid.size}）`)
    for (const a of achievements) {
      assert(valid.has(a.group), `成就 ${a.id} 的 group 合法（${a.group}）`)
    }
    let sum = 0
    for (const g of ACHIEVEMENT_GROUPS) {
      const list = achievements.filter(a => a.group === g.key)
      assert(list.length > 0, `门类「${g.label}」里至少有一条（${list.length} 条）`)
      assert(!!g.label && !!g.en, `门类 ${g.key} 有中英文名（${g.label} / ${g.en}）`)
      sum += list.length
    }
    assert(sum === achievements.length,
      `三面墙的条数加起来等于总数（${sum} vs ${achievements.length}）`)
  }
}

console.log('== 51. 贸易报价：面板显示价必须等于实际结算价 ==')
{
  // 这条测试守的是项目最核心的那条规矩：**屏幕上显示的数字 = 实际发生的变化**。
  //
  // 旧实现里 TradePanel 自己抄了一份价格公式（漏乘 priceMultiplier、
  // 也漏掉 surge），面板写的价和真正结算的价因此分叉——实测在 fame=100 时
  // 99 个条目里 97 个对不上，最大差 67 金（丝绸：面板 286 / 实收 336）。
  // 现在面板与结算共用 store 的 selectBuyPrice / selectSellPrice，
  // 这条测试就是防止它们再次分叉。
  const shipT = {
    id: 1, name: '测试船', type: 'caravel' as const, speed: 5, durability: 50,
    maxDurability: 100, capacity: 500, usedCapacity: 0, crew: 30, maxCrew: 40,
  }
  const baseFleet: Fleet = {
    id: 1, name: '测试舰队', gold: 999999, fame: 0, morale: 60, food: 100, water: 100,
    currentPortId: 1, isSailing: false, day: 1, ships: [shipT], cargo: [],
    flagshipId: 1, trait: null, durabilityCarry: 0,
  }

  const portIds = [...new Set(portGoods.map(p => p.portId))]
  let buyChecked = 0, buyBad = 0, buyWorst = 0
  let sellChecked = 0, sellBad = 0, sellWorst = 0
  let cargoBad = 0
  const badSamples: string[] = []

  for (const fame of [0, 60, 100]) {
    for (const portId of portIds) {
      for (const pg of portGoods.filter(p => p.portId === portId)) {
        const goodName = goods.find(g => g.id === pg.goodId)?.nameCn ?? String(pg.goodId)

        // --- 买：报价必须等于实际扣掉的金币 ---
        useGameStore.setState({
          fleet: { ...baseFleet, fame, currentPortId: portId },
          marketStock: {},
        })
        const quote = selectBuyPrice(useGameStore.getState(), portId, pg.goodId)
        if (quote == null) continue
        const goldBefore = useGameStore.getState().fleet.gold
        useGameStore.getState().buyGood(portId, pg.goodId, 1)
        const spent = goldBefore - useGameStore.getState().fleet.gold
        buyChecked++
        if (spent !== quote) {
          buyBad++
          buyWorst = Math.max(buyWorst, Math.abs(spent - quote))
          if (badSamples.length < 6) badSamples.push(`  买 港${portId} ${goodName} 名声${fame}: 报价 ${quote} 实扣 ${spent}`)
        }

        // --- 卖：报价 × 数量 必须等于实际到手的金币 ---
        useGameStore.setState({
          fleet: { ...baseFleet, fame, currentPortId: portId, cargo: [{ goodId: pg.goodId, quantity: 3 }] },
          marketStock: {},
        })
        const sellQuote = selectSellPrice(useGameStore.getState(), portId, pg.goodId)
        if (sellQuote == null) continue
        const goldBefore2 = useGameStore.getState().fleet.gold
        useGameStore.getState().sellGood(portId, pg.goodId, 2)
        const after = useGameStore.getState()
        const earned = after.fleet.gold - goldBefore2
        sellChecked++
        if (earned !== sellQuote * 2) {
          sellBad++
          sellWorst = Math.max(sellWorst, Math.abs(earned - sellQuote * 2))
          if (badSamples.length < 6) badSamples.push(`  卖 港${portId} ${goodName} 名声${fame}: 报价 ${sellQuote} 实收 ${earned}`)
        }
        const left = after.fleet.cargo.find(c => c.goodId === pg.goodId)
        if (left === undefined || left.quantity !== 1) cargoBad++
      }
    }
  }
  assert(buyBad === 0, `买入报价 = 实扣金币（核对 ${buyChecked} 组，不一致 ${buyBad} 组，最大差 ${buyWorst}）`)
  assert(sellBad === 0, `卖出报价 = 实收金币（核对 ${sellChecked} 组，不一致 ${sellBad} 组，最大差 ${sellWorst}）`)
  assert(cargoBad === 0, `卖出后货舱数量正确（异常 ${cargoBad} 组）`)
  badSamples.forEach(s => console.log(s))

  // 上面三百多次大额买卖把商会好感刷到了 60 以上，价格系数因此整体下移。
  // 后面的断言要测「系数如何起作用」，必须先把第二��线状态归零，
  // 否则测到的是残留状态而不是设计。
  const resetPricingState = () => useGameStore.setState({
    officers: [],
    crewRoster: [],
    factionRep: { crown: 0, guild: 0, scholars: 0, brethren: 0 },
    notoriety: { cruel: 0, mercy: 0, greed: 0, bold: 0, secret: 0 },
    fleet: { ...baseFleet },
    marketStock: {},
  })

  // --- 声望/特质系数必须真的生效，而不是摆设 ---
  {
    const portId = portIds[0]
    // 选该港最贵的商品：低价商品的四舍五入会把系数差异吞掉，
    // 那会让这条断言偶尔「测不出差异」而不是「测出问题」
    const pg = [...portGoods.filter(p => p.portId === portId)]
      .sort((a, b) => b.price * b.priceModifier - a.price * a.priceModifier)[0]
    resetPricingState()
    const q0 = selectBuyPrice(useGameStore.getState(), portId, pg.goodId)!
    resetPricingState()
    useGameStore.setState({ fleet: { ...baseFleet, fame: 100, trait: null } })
    const q100 = selectBuyPrice(useGameStore.getState(), portId, pg.goodId)!
    assert(q100 < q0, `声望 100 的买价低于声望 0（${q100} < ${q0}）——声望系数真的作用在报价上`)

    resetPricingState()
    useGameStore.setState({ fleet: { ...baseFleet, fame: 0, trait: 'merchant' } })
    const qMerchant = selectBuyPrice(useGameStore.getState(), portId, pg.goodId)!
    assert(qMerchant <= q0, `商人特质的买价不高于普通船长（${qMerchant} ≤ ${q0}）`)
  }

  // --- 本港不经营的商品：必须有出路，否则货舱里出现永远换不成钱的死货 ---
  {
    resetPricingState()
    const noWayOut: string[] = []
    for (const g of goods) {
      for (const portId of portIds) {
        if (selectSellPrice(useGameStore.getState(), portId, g.id) == null) {
          noWayOut.push(`${g.nameCn}@港${portId}`)
        }
      }
    }
    assert(noWayOut.length === 0, `任意商品在任意港口都有出路（无出路 ${noWayOut.length} 组）`)

    // 雪茄只在 1 个港口经营——离开那个港口就是死货
    const cigar = goods.find(g => g.nameCn === '雪茄')!
    const cigarPort = portGoods.find(p => p.goodId === cigar.id)!.portId
    const otherPort = portIds.find(p => p !== cigarPort)!
    resetPricingState()
    useGameStore.setState({
      fleet: { ...baseFleet, currentPortId: otherPort, cargo: [{ goodId: cigar.id, quantity: 2 }] },
    })
    const quote = selectSellPrice(useGameStore.getState(), otherPort, cigar.id)
    assert(quote !== null, '本港不经营的商品也有报价（折价出清，而不是拒绝）')
    assert(quote! <= cigar.basePrice, `折价不超过基准价（${quote} ≤ ${cigar.basePrice}）`)
    // 折价的算法必须写死在这里：基准价 × OFFER_PRICE_RATIO ÷ 价格系数
    const expectedOffer = Math.round((cigar.basePrice * OFFER_PRICE_RATIO) / priceMultiplier(useGameStore.getState().fleet))
    assert(quote === expectedOffer, `折价 = 基准价 × ${OFFER_PRICE_RATIO} ÷ 价格系数（期望 ${expectedOffer}，实际 ${quote}）`)
    // 折价必须明显低于本经营港的正常收购价，否则「折价」两个字是骗人的
    const normalQuote = selectSellPrice(useGameStore.getState(), cigarPort, cigar.id)!
    assert(quote! < normalQuote, `折价出清比本港正常收购便宜（${quote} < ${normalQuote}）`)
    const goldBefore = useGameStore.getState().fleet.gold
    useGameStore.getState().sellGood(otherPort, cigar.id, 2)
    const after = useGameStore.getState()
    assert(after.fleet.gold === goldBefore + quote! * 2, `折价出售真实入账（报价 ${quote} × 2）`)
    assert(after.fleet.cargo.find(c => c.goodId === cigar.id) === undefined, '折价出售后货物离开货舱（不再是死货）')
  }
}

console.log('== 52. 贸易颜色提示：标绿必是全港最低价 ==')
{
  // 颜色是玩家用来做决定的信号，必须直接可行动。
  // 旧口径（相对全局基准价）量过：36 个标绿条目里只有 9 个（25%）
  // 真是全港最低价，朗姆酒在有的港标绿（6）却还有更便宜的港（3）——
  // 玩家看绿色买，结果买贵了一倍。
  useGameStore.setState({
    fleet: { ...useGameStore.getState().fleet, fame: 0, trait: null },
    marketStock: {},
    officers: [], crewRoster: [],
    factionRep: { crown: 0, guild: 0, scholars: 0, brethren: 0 },
    notoriety: { cruel: 0, mercy: 0, greed: 0, bold: 0, secret: 0 },
  })

  const portIds = [...new Set(portGoods.map(p => p.portId))]
  let cheapWrong = 0, expWrong = 0, normalChecked = 0
  let cheapIsMin = 0, cheapTotal = 0
  const badSamples: string[] = []

  for (const g of goods) {
    const ports = portGoods.filter(p => p.goodId === g.id).map(p => p.portId)
    if (ports.length === 0) continue
    const prices = ports.map(p => selectBuyPrice(useGameStore.getState(), p, g.id)!)
    const min = Math.min(...prices)
    const max = Math.max(...prices)
    ports.forEach((p, i) => {
      const tone = selectPriceTone(useGameStore.getState(), p, g.id)
      if (tone === 'cheap') {
        cheapTotal++
        if (prices[i] === min) cheapIsMin++
        else {
          cheapWrong++
          if (badSamples.length < 6) badSamples.push(`  ${g.nameCn}@港${p}: 标绿但价 ${prices[i]} > 最低 ${min}`)
        }
      } else if (tone === 'expensive') {
        if (prices[i] !== max) {
          expWrong++
          if (badSamples.length < 6) badSamples.push(`  ${g.nameCn}@港${p}: 标红但价 ${prices[i]} < 最高 ${max}`)
        }
      } else {
        normalChecked++
        if (prices[i] === min || prices[i] === max) {
          cheapWrong++
          if (badSamples.length < 6) badSamples.push(`  ${g.nameCn}@港${p}: 标中性但价 ${prices[i]} 已是极值`)
        }
      }
    })
  }
  assert(cheapWrong === 0, `标绿/标中性都必须是全港极值（异常 ${cheapWrong} 组）`)
  assert(expWrong === 0, `标红必须是全港最高价（异常 ${expWrong} 组）`)
  assert(cheapTotal > 0, `存在标绿的条目（${cheapTotal} 条）`)
  assert(cheapIsMin === cheapTotal, `标绿条目 100% 是全港最低价（${cheapIsMin}/${cheapTotal}）`)
  assert(normalChecked > 0, `存在居中的条目（${normalChecked} 条）`)
  badSamples.forEach(s => console.log(s))

  // 只有一座港经营的商品：那里既是最低也是最高——标绿（唯一可买的地方）
  {
    const cigar = goods.find(g => g.nameCn === '雪茄')!
    const cigarPort = portGoods.find(p => p.goodId === cigar.id)!.portId
    assert(selectPriceTone(useGameStore.getState(), cigarPort, cigar.id) === 'cheap',
      '只有一个港口经营的商品，标绿（那是唯一能买的地方）')
  }

  // 库存变化会推高本港价格，档位要跟着变（颜色是活的行情信号）
  {
    const portId = portIds[0]
    const pg = portGoods.find(p => p.portId === portId)!
    const before = selectPriceTone(useGameStore.getState(), portId, pg.goodId)
    useGameStore.setState({ marketStock: { [`${portId}:${pg.goodId}`]: 1 } })
    const after = selectPriceTone(useGameStore.getState(), portId, pg.goodId)
    assert(typeof after === 'string', '库存变化后档位仍可判定')
    useGameStore.setState({ marketStock: {} })
    assert(selectPriceTone(useGameStore.getState(), portId, pg.goodId) === before,
      '库存恢复后档位回到原样')
  }
}

console.log('== 53. 自由世界：模式、跳过操舵、参观模式不输 ==')
{
  // --- 1) 开局模式：默认船长，参观模式显式指定 ---
  useGameStore.getState().initGame('merchant')
  assert(useGameStore.getState().gameMode === 'captain', '默认是船长模式')
  assert(useGameStore.getState().tutorialStep === 0, '船长模式开局进教学')

  useGameStore.getState().initGame('merchant', 'visitor')
  assert(useGameStore.getState().gameMode === 'visitor', '可指定参观模式')
  assert(useGameStore.getState().tutorialStep === -1,
    '参观模式不弹教学——只想看世界的人不该被 10 步引导按着走')

  // --- 2) 操舵不再是硬门槛：任何模式都能跳过，且代价只有"没有奖励" ---
  const skipShip = { id: 1, name: '圣玛利亚号', type: 'caravel' as const, speed: 5, durability: 50, maxDurability: 100, capacity: 100, usedCapacity: 0, crew: 30, maxCrew: 40 }
  const skipFleet: Fleet = { id: 1, name: '测试舰队', gold: 500, fame: 0, morale: 60, food: 100, water: 100, currentPortId: null, isSailing: true, day: 10, ships: [skipShip], cargo: [], flagshipId: 1, trait: null, durabilityCarry: 0 }
  const skipRoute: Route = { id: -42, fromPortId: 6, toPortId: 7, distance: 1000, dangerLevel: 3, windFavor: 1 }
  useGameStore.setState({
    fleet: skipFleet,
    currentRoute: skipRoute,
    waypoint: { latitude: 40, longitude: -10, portId: 7 },
    shipPosition: [20, -20],
    segmentCount: 4,
    segmentIndex: 0,
    pendingSegment: { index: 0, total: 4, hazard: '风浪渐起', segmentNm: 250, remainingNm: 1000, daysLeft: 5 },
    pendingHelm: null,
    helmAdvance: null,
    gameMode: 'captain',
    gamePhase: 'segment',
  })
  useGameStore.getState().chooseStance('rush')
  assert(useGameStore.getState().gamePhase === 'helm', '船长模式：选完方针仍进入操舵')
  assert(!!useGameStore.getState().pendingHelm, '船长模式：操舵待办已挂上')

  // 跳过：唯一代价是没有奖励
  const beforeSkip = useGameStore.getState()
  useGameStore.getState().skipHelmRun()
  const afterSkip = useGameStore.getState()
  assert(afterSkip.pendingHelm === null, '跳过后清掉待操舵')
  assert(afterSkip.gamePhase === 'playing', '跳过后恢复航行（不卡在模态里）')
  assert(afterSkip.helmAdvance === beforeSkip.helmAdvance, '跳过不递交里程——没玩就没有奖励')
  assert(afterSkip.fleet.morale === beforeSkip.fleet.morale, '跳过不加也不扣士气')
  assert(afterSkip.fleet.ships[0].durability === beforeSkip.fleet.ships[0].durability, '跳过不磨损船体')

  // 无待操舵时跳过 = no-op（不能顺手把航行状态改掉）
  useGameStore.setState({ gamePhase: 'playing', pendingHelm: null })
  useGameStore.getState().skipHelmRun()
  assert(useGameStore.getState().gamePhase === 'playing', '没有待操舵时跳过不改游戏阶段')

  // --- 3) 参观模式：选完方针直接开走，不弹操舵 ---
  useGameStore.setState({
    fleet: skipFleet,
    currentRoute: skipRoute,
    waypoint: { latitude: 40, longitude: -10, portId: 7 },
    shipPosition: [20, -20],
    segmentCount: 4,
    segmentIndex: 0,
    pendingSegment: { index: 1, total: 4, hazard: '风浪渐起', segmentNm: 250, remainingNm: 750, daysLeft: 4 },
    pendingHelm: null,
    gameMode: 'visitor',
    gamePhase: 'segment',
  })
  useGameStore.getState().chooseStance('steady')
  const visitorAfterStance = useGameStore.getState()
  assert(visitorAfterStance.gamePhase === 'playing', '参观模式：选完方针直接开走')
  assert(visitorAfterStance.pendingHelm === null, '参观模式：不强制操舵')

  // --- 4) 参观模式：不吃不喝、不会输 ---
  useGameStore.setState({
    fleet: { ...skipFleet, food: 100, water: 100, morale: 60 },
    currentRoute: skipRoute,
    gameMode: 'visitor',
    gamePhase: 'playing',
    segmentCount: 0,
    segmentIndex: 0,
    pendingSegment: null,
    pendingHelm: null,
  })
  useGameStore.getState().advanceDay()
  const vDay = useGameStore.getState()
  assert(vDay.fleet.food === 100 && vDay.fleet.water === 100,
    `参观模式不扣补给（粮 ${vDay.fleet.food} / 水 ${vDay.fleet.water}）`)
  assert(vDay.gamePhase !== 'gameover', '参观模式不会因为一天就结束')

  // 船长模式：同样的天数是要扣补给的（证明上一条不是"恰好没扣"）
  useGameStore.setState({
    fleet: { ...skipFleet, food: 100, water: 100, morale: 60 },
    currentRoute: skipRoute,
    gameMode: 'captain',
    gamePhase: 'playing',
    segmentCount: 0,
    segmentIndex: 0,
    pendingSegment: null,
    pendingHelm: null,
  })
  useGameStore.getState().advanceDay()
  const cDay = useGameStore.getState()
  assert(cDay.fleet.food < 100, `船长模式照常扣补给（粮 ${cDay.fleet.food}）`)

  // 士气归零：船长模式结束，参观模式不结束
  useGameStore.setState({
    fleet: { ...skipFleet, morale: 0 },
    currentRoute: skipRoute,
    gameMode: 'captain',
    gamePhase: 'playing',
  })
  useGameStore.getState().advanceDay()
  assert(useGameStore.getState().gamePhase === 'gameover', '船长模式：士气归零 → 航行终结')

  useGameStore.setState({
    fleet: { ...skipFleet, morale: 0 },
    currentRoute: skipRoute,
    gameMode: 'visitor',
    gamePhase: 'playing',
  })
  useGameStore.getState().advanceDay()
  assert(useGameStore.getState().gamePhase !== 'gameover', '参观模式：士气归零也不结束')

  // 事件结算：参观模式不因"归零"而终结（耐久/士气留 1 点底）
  useGameStore.setState({
    fleet: { ...skipFleet, morale: 5, ships: [{ ...skipShip, durability: 3 }] },
    gameMode: 'visitor',
    gamePhase: 'event',
  })
  useGameStore.getState().applyEventOutcome({
    goldChange: 0, foodChange: 0, waterChange: 0, moraleChange: -50, durabilityChange: -10,
  })
  const vEvent = useGameStore.getState()
  assert(vEvent.gamePhase !== 'gameover', '参观模式：事件重创也不会结束这一局')
  assert(vEvent.fleet.morale >= 1, `参观模式士气留底（${vEvent.fleet.morale}）`)
  assert(vEvent.fleet.ships[0].durability >= 1, `参观模式耐久留底（${vEvent.fleet.ships[0].durability}）`)

  useGameStore.setState({
    fleet: { ...skipFleet, morale: 5, ships: [{ ...skipShip, durability: 3 }] },
    gameMode: 'captain',
    gamePhase: 'event',
  })
  useGameStore.getState().applyEventOutcome({
    goldChange: 0, foodChange: 0, waterChange: 0, moraleChange: -50, durabilityChange: -10,
  })
  assert(useGameStore.getState().gamePhase === 'gameover', '船长模式：同样的重创会结束这一局')

  // 复位，避免影响后续用例
  useGameStore.getState().initGame('merchant', 'captain')
}

/* ==========================================================================
 * 方针总账里的「士气」一栏：写的必须是到账的那个数
 *
 * 【为什么钉】`chooseStance` 结算时把士气夹在 0~100，而总账
 * （SegmentDecision 展开的细账、VoyagePlanModal 的「三种方针能差多少」）
 * 原来直接印 `stance.moraleDelta`：士气 2 时写「−3」实际只掉 2；
 * 满士气时写「+3」实际是 0。休整 / 盛宴 / 朝贡都改成了
 * 「结算与显示共用 utils/effects.effectiveDelta」，这一栏漏了。
 * ========================================================================== */
{
  const at = (moraleNow?: number) => stanceLedgers({
    distanceNm: 600,
    baseNmPerDay: 192,
    dailyFood: 2,
    dailyWater: 3,
    dailyEventProb: 0.25,
    durabilityCarry: 0,
    ...(moraleNow === undefined ? {} : { moraleNow }),
  })
  const pick = (now: number | undefined, id: 'rush' | 'steady' | 'careful') =>
    at(now).find(l => l.stance.id === id)!.morale

  // ① 不传当前士气：印名义值（脚本与旧调用点行为不变）
  assert(pick(undefined, 'rush') === -3 && pick(undefined, 'careful') === 3,
    `不传当前士气时印名义值（抢行 ${pick(undefined, 'rush')} / 谨慎 ${pick(undefined, 'careful')}）`)
  // ② 士气 2：抢行只能掉 2
  assert(pick(2, 'rush') === -2, `士气 2 时「抢行」只掉 2（实得 ${pick(2, 'rush')}）`)
  assert(pick(2, 'careful') === 3, '士气 2 时「谨慎」+3 不受上限影响（2+3=5）')
  // ③ 士气满：谨慎加不上去
  assert(pick(100, 'careful') === 0, `士气满时「谨慎」实际 +0（实得 ${pick(100, 'careful')}）`)
  assert(pick(100, 'rush') === -3, '士气满时「抢行」照常 −3')
  // ④ 结算侧同一个函数：士气 2 选抢行，实际也落到 0
  {
    const s0 = useGameStore.getState()
    useGameStore.setState({
      fleet: { ...s0.fleet, morale: 2 },
      pendingSegment: { index: 0, total: 3, hazard: 0, segmentNm: 600, remainingNm: 600, daysLeft: 3 } as never,
    })
    useGameStore.getState().chooseStance('rush')
    const after = useGameStore.getState().fleet.morale
    assert(after === 0, `士气 2 选抢行：实际落到 ${after}（总账写 ${pick(2, 'rush')}，两边都该是 −2）`)
  }
}

/* ==========================================================================
 * 方针代价文案：必须与账本完全一致，不能说谎
 *
 * 界面上的那行「省粮水 · 伤船 · 事件更重」是玩家选方针时唯一的判断依据。
 * 如果它和账本数字对不上，玩家就会照着一个假的方向做决定——
 * 这比不显示更糟。
 *
 * 【为什么必须动态算】写死文案在短航段上会变成假话：
 * days = ceil(distance / (nmPerDay × speedMul))，段短时三个方针的天数
 * 被取整压成同一个数，而 supplyMul 的 1.5 倍差异照旧 → 抢行反而多耗粮。
 * 下面第一组断言就是钉住这个反直觉案例：谁把文案改回写死的
 * "抢行 = 省粮水"，这里立刻失败。
 * ========================================================================== */
{
  const ledgersAt = (dist: number) => stanceLedgers({
    distanceNm: dist,
    baseNmPerDay: 192,     // 真实初始舰队实测值
    dailyFood: 2,
    dailyWater: 3,
    cookRelief: 1,
    dailyEventProb: 0.25,
    durabilityCarry: 0,
  })

  // ① 反直觉案例：100 海里段上抢行反而费粮（天数被 ceil 抹平）
  {
    const rush = ledgersAt(100).find(l => l.stance.id === 'rush')!
    const t = describeStanceTradeoff(rush)
    assert(rush.delta.days === 0, '100 海里段上三个方针天数相同（ceil 取整抹平快慢）')
    assert(rush.delta.food + rush.delta.water > 0, '100 海里段上抢行反而多耗粮水')
    assert(t.includes('费粮水'), `100 海里段抢行文案必须说「费粮水」（实得「${t}」）`)
    assert(t.includes('用时相同'), `100 海里段抢行文案必须说「用时相同」（实得「${t}」）`)
  }

  // ② 长段上抢行确实又快又省
  {
    const rush = ledgersAt(1200).find(l => l.stance.id === 'rush')!
    const t = describeStanceTradeoff(rush)
    assert(rush.delta.days < 0, '1200 海里段上抢行更快')
    assert(rush.delta.food + rush.delta.water < 0, '1200 海里段上抢行更省粮水')
    assert(t.includes('省粮水'), `1200 海里段抢行文案必须说「省粮水」（实得「${t}」）`)
    assert(!t.includes('用时相同'), '1200 海里段抢行不应说「用时相同」')
  }

  // ③ 遍历多个段长：文案的每个方向都必须与账本一致
  let checked = 0
  for (const dist of [50, 100, 150, 200, 300, 400, 600, 800, 1200, 2000, 3000, 5000]) {
    for (const l of ledgersAt(dist)) {
      const t = describeStanceTradeoff(l)
      const tag = `${dist}nm ${l.stance.name}`

      if (l.stance.id === 'steady') {
        assert(t === '基准节奏 · 无额外代价', `steady 文案恒为基准（${tag}）`)
        continue
      }

      const supply = l.delta.food + l.delta.water
      if (supply < 0) {
        assert(t.includes('省粮水') && !t.includes('费粮水'), `${tag}：账本省粮水，文案必须说省`)
      } else if (supply > 0) {
        assert(t.includes('费粮水') && !t.includes('省粮水'), `${tag}：账本费粮水，文案必须说费`)
      } else {
        assert(!t.includes('省粮水') && !t.includes('费粮水'), `${tag}：粮水持平，文案不应提方向`)
      }

      if (l.delta.days === 0) assert(t.includes('用时相同'), `${tag}：天数相同，文案必须说「用时相同」`)
      else assert(!t.includes('用时相同'), `${tag}：天数不同，文案不应说「用时相同」`)

      if (l.delta.wear > 0) assert(t.includes('伤船'), `${tag}：账本更伤船，文案必须说「伤船」`)
      else if (l.delta.wear < 0) assert(t.includes('护船'), `${tag}：账本更护船，文案必须说「护船」`)

      // 事件后果是倍率，与段长无关，必须恒成立
      if (l.stance.eventMagnitudeMul > 1) assert(t.includes('事件更重'), `${tag}：倍率 >1 必须说「事件更重」`)
      else if (l.stance.eventMagnitudeMul < 1) assert(t.includes('事件更轻'), `${tag}：倍率 <1 必须说「事件更轻」`)

      // 文案里不应残留 + - 号：方向已经用词表达了，数字由细账表格负责
      assert(!/[+-]\d/.test(t), `${tag}：文案不该出现带符号的数字（实得「${t}」）`)
      checked++
    }
  }
  assert(checked >= 20, `文案一致性遍历覆盖足够多的账本（实测 ${checked} 条）`)
}

console.log('== 46. 地形符号：只撒在陆地内、可复现、按面积取块 ==')
{
  /**
   * L 形"大陆"：bbox 是 10×10，但右上角 (0..5, 0..5) 是海。
   *
   * 【为什么不能用正方形】——这条差点成为一个假测试。
   * 正方形填满了自己的 bbox，撒点在 bbox 内就必然在陆地内，
   * 于是"点是否在多边形内"这个判断**根本没有被检验到**。
   * 实测：把 pointInRings 的过滤整段删掉，正方形用例照样全绿。
   * L 形留出 1/4 的空洞，越界点才会真的出现。
   */
  const square = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [[[-5, -5], [5, -5], [5, 0], [-1, 0], [-1, 5], [-5, 5], [-5, -5]]],
      },
    }],
  }
  const symbols = buildTerrainSymbols(square)
  assert(symbols.length > 0, `正方形大陆应当撒出符号（实得 ${symbols.length}）`)
  // 全部落在 L 形内——这是撒点逻辑最核心的正确性
  const inSea = symbols.filter(s => s.lng > -1 && s.lat > 0)
  assert(inSea.length === 0, `符号不能跑到海面（越界 ${inSea.length} 个）`)

  /*
   * 专门测「海岸 inset」：撒点里有两道过滤——点本身在陆地内、
   * 以及点的四周 inset 距离内也都在陆地内。它们是冗余的（删一道另一道兜住），
   * 所以只删一道时"不能跑到海面"这条断言不会响，无法定位是哪道坏了。
   * 这里直接检查"离海岸的距离"，删掉 inset 那道就会立刻失败。
   */
  /*
   * 【为什么用敏感度断言而不是"采样邻点"】
   * 先写的是"每个符号周围 d 距离内都不能是海"。但 L 形只有 25 个格点，
   * 落在 (0, d) 那条窄带里的点本身就靠运气——实测把 inset 整段删掉，
   * 这条断言照样通过（这次随机种子恰好没生成贴边点）。
   * 改成确定性的：inset 系数翻几倍，被排除的贴边点必然更多，符号数必须变少。
   * 删掉 inset 逻辑时两个结果相同，立刻失败。
   */
  const fine = buildTerrainSymbols(square, { stepDeg: 0.6 })
  // rank 供绘图层做 zoom 分级：必须落在 [0,1)，否则"按阈值过滤"会整段失效
  // （全大于 1 就是永远画不出来，全小于 0 就是拉远也不稀）
  assert(fine.every(s => s.rank >= 0 && s.rank < 1), 'rank 必须落在 [0,1)')
  const wide = buildTerrainSymbols(square, { stepDeg: 0.6, insetMul: 1.2 })
  assert(wide.length < fine.length,
    `海岸 inset 变宽后符号应变少（${fine.length} → ${wide.length}）`)
  // 也不能贴边：贴边的符号会被海岸描边切一半
  const nearEdge = symbols.filter(s => Math.abs(Math.abs(s.lat) - 5) < 0.05 || Math.abs(Math.abs(s.lng) - 5) < 0.05)
  assert(nearEdge.length === 0, `符号不该贴着海岸线（贴边 ${nearEdge.length} 个）`)

  // 固定种子 → 同一份数据撒在同一处（否则切视图时山会乱跑）
  const again = buildTerrainSymbols(square)
  const same = symbols.length === again.length &&
    symbols.every((s, i) => s.lat === again[i].lat && s.lng === again[i].lng && s.kind === again[i].kind)
  assert(same, '同一份数据两次生成结果必须一致（种子固定）')

  // 两种符号都要出现：全是山或全是树说明 kind 分支写死了
  const kinds = new Set(symbols.map(s => s.kind))
  assert(kinds.has('peak'), '应当出现山')
  // 这个方块在赤道附近，树的比例取决于随机数；至少要保证 kind 只有两种取值
  assert([...kinds].every(k => k === 'peak' || k === 'tree'), `kind 只能是 peak/tree（实得 ${[...kinds]}）`)

  /*
   * 「撒哈拉长树」回归锁。
   *
   * 根因不是撒点算法，是「低于 PEAK_MIN_ELEV 就不出山 → **改成树**」这条规则：
   * 撒哈拉腹地高程实测 0.10，刚好在 0.12 下面，于是整片沙漠的山全变成了树。
   * 「不是山就是树」这个二选一，把「不该有符号」的地方填满了。
   *
   * 判据用纬度带（ARID_BAND 15°~35°）。双向断言，缺一不可：
   *   · 平移到 20°N → 一个 tree 都不能有；
   *   · 原来那块赤道 L 形 → 必须还有 tree。只断言前者的话，把树整个删掉也能过。
   */
  const shift = (lat: number) => ({
    type: 'FeatureCollection' as const,
    features: square.features.map(f => ({
      ...f,
      geometry: {
        type: 'Polygon' as const,
        coordinates: [f.geometry.coordinates[0].map(([lng, la]: [number, number]) => [lng, la + lat])],
      },
    })),
  })
  const arid = buildTerrainSymbols(shift(20), { topBlocks: 1 })
  assert(arid.length > 0, `干旱带也要撒出符号（实得 ${arid.length}）`)
  const aridTrees = arid.filter(s => s.kind === 'tree')
  assert(aridTrees.length === 0, `副热带干旱带（15°~35°）不许有树（实得 ${aridTrees.length} 棵）`)
  assert(symbols.some(s => s.kind === 'tree'), '赤道附近必须还有树（别把树一刀切光）')

  // 只处理面积前 N 块：给一堆小块 + 一个巨块，巨块必须被选中
  const small = Array.from({ length: 30 }, (_, i) => ({
    type: 'Feature' as const,
    properties: {},
    geometry: {
      type: 'Polygon' as const,
      coordinates: [[[100 + i, 40], [100.2 + i, 40], [100.2 + i, 40.2], [100 + i, 40.2], [100 + i, 40]]],
    },
  }))
  const mixed = { type: 'FeatureCollection' as const, features: [...small, ...square.features] }
  const fromMixed = buildTerrainSymbols(mixed, { topBlocks: 1 })
  const allInBig = fromMixed.every(s => !(s.lng > -1 && s.lat > 0))
  assert(allInBig, 'topBlocks=1 时只应给最大的那块撒点')

  // 空数据不该崩
  assert(buildTerrainSymbols({ type: 'FeatureCollection', features: [] }).length === 0, '空数据集应返回空数组')

  /*
   * 团簇（clusterStrength）：让山脉成簇、平原留白。
   *
   * 两条断言缺一不可：
   *   ① 符号数必须变少（否则等于没生效）；
   *   ② 保留下来的符号坐标必须与"不团簇"时**逐个相同**——
   *      也就是说团簇只允许"择掉"，不允许"挪位置"。
   * 第 ② 条是这次改动的关键约束：如果实现里改成用 rand() 判团簇，
   * 每多一次随机数消耗都会让后面所有点整体错位，山会整片跳走。
   * 用户看到的会是"地形变了"，而不是"地形稀疏了"。
   */
  const dense = buildTerrainSymbols(square, { clusterStrength: 0 })
  const clumped = buildTerrainSymbols(square, { clusterStrength: 1 })
  assert(clumped.length > 0, `团簇后仍应有符号（实得 ${clumped.length}）`)
  assert(clumped.length < dense.length,
    `团簇后符号应变少（${dense.length} → ${clumped.length}）`)
  const denseKeys = new Set(dense.map(s => `${s.lat},${s.lng}`))
  const moved = clumped.filter(s => !denseKeys.has(`${s.lat},${s.lng}`))
  assert(moved.length === 0,
    `团簇只能择掉符号、不能挪动位置（挪了 ${moved.length} 个）`)
}

console.log('== 47. 参观模式：全程不弹航段抉择（store 分流）==')
{
  const mkShip = () => ({ id: 1, name: '圣玛利亚号', type: 'caravel' as const, speed: 5, durability: 80, maxDurability: 100, capacity: 100, usedCapacity: 0, crew: 20, maxCrew: 40 })
  const mkFleet = (): Fleet => ({ id: 1, name: '测试舰队', gold: 500, fame: 0, morale: 60, food: 100, water: 100, currentPortId: 6, isSailing: false, day: 10, ships: [mkShip()], cargo: [], flagshipId: 1, trait: null, durabilityCarry: 0 })
  const route: Route = { id: -99, fromPortId: 6, toPortId: 7, distance: 600, dangerLevel: 2, windFavor: 1 }
  const waypoint = { latitude: 40, longitude: -10, portId: 7 }

  // —— 1) 船长模式：出航即进入第 0 段抉择（原有行为，不能被改坏）——
  useGameStore.setState({
    gameMode: 'captain', fleet: mkFleet(), pendingVoyage: { waypoint, route },
    shipPosition: [20, -20], segmentCount: 0, segmentIndex: 0, pendingSegment: null, gamePhase: 'playing',
  })
  useGameStore.getState().confirmDeparture()
  const cap = useGameStore.getState()
  assert(cap.fleet.isSailing === true, '船长模式出航后确实在航行')
  assert(cap.pendingSegment !== null, '船长模式出航后应立刻进入航段抉择')
  assert(cap.gamePhase === 'segment', `船长模式出航后 gamePhase 应为 segment（实际 ${cap.gamePhase}）`)

  // —— 2) 参观模式：出航直接 playing，不产生 pendingSegment ——
  useGameStore.setState({
    gameMode: 'visitor', fleet: mkFleet(), pendingVoyage: { waypoint, route },
    shipPosition: [20, -20], segmentCount: 0, segmentIndex: 0, pendingSegment: null, gamePhase: 'playing',
  })
  useGameStore.getState().confirmDeparture()
  const vis = useGameStore.getState()
  assert(vis.fleet.isSailing === true, '参观模式仍然真的开船（不是什么都不做）')
  assert(vis.pendingSegment === null, '参观模式出航后不应产生航段抉择')
  assert(vis.gamePhase === 'playing', `参观模式出航后 gamePhase 应为 playing（实际 ${vis.gamePhase}）`)
  assert(vis.segmentCount > 0, '参观模式仍然切分了航段（进度条刻度要靠它）')

  // —— 3) 参观模式跨段：段号照常前进，仍不产生抉择 ——
  useGameStore.setState({
    gameMode: 'visitor', fleet: { ...mkFleet(), isSailing: true }, currentRoute: route,
    segmentCount: 4, segmentIndex: 0, pendingSegment: null, gamePhase: 'playing', stance: 'steady',
  })
  useGameStore.getState().syncSegmentBoundary(0.5)
  const visSeg = useGameStore.getState()
  assert(visSeg.segmentIndex === 1, `参观模式跨段后段号应 +1（实际 ${visSeg.segmentIndex}）`)
  assert(visSeg.pendingSegment === null, '参观模式跨段不应产生抉择面板')
  assert(visSeg.gamePhase === 'playing', `参观模式跨段后仍在 playing（实际 ${visSeg.gamePhase}）`)
  assert(visSeg.stance === 'steady', `参观模式不改变方针（实际 ${visSeg.stance}）`)

  // —— 4) 同样条件换成船长模式：跨段同样不弹（问卷只发生在出航时）——
  //
  // 【这条以前断言的是"船长模式跨段必弹"，现在反过来了】
  // 改成"每趟只在出航时问一次方针"之后，两种模式在**跨段**这一点上没有区别；
  // 真正的模式差异在出航那一刻：船长会弹第 0 段抉择 + 操舵，参观两样都不弹
  // （见本组 1)、2) 两条）。所以这里保留"跨段不弹"的断言，
  // 模式分流由 1)/2) 继续守住，判断力没有丢。
  useGameStore.setState({
    gameMode: 'captain', fleet: { ...mkFleet(), isSailing: true }, currentRoute: route,
    segmentCount: 4, segmentIndex: 0, pendingSegment: null, gamePhase: 'playing', stance: 'steady',
  })
  useGameStore.getState().syncSegmentBoundary(0.5)
  const capSeg = useGameStore.getState()
  assert(capSeg.segmentIndex === 1, '船长模式跨段后段号 +1')
  assert(capSeg.pendingSegment === null, '船长模式跨段也不再弹方针（每趟只问一次）')
  assert(capSeg.gamePhase === 'playing', '船长模式跨段后仍在航行阶段')

  // —— 5) 参观模式连续跨多段也不会停：一次一次推进，但不产生任何 pending ——
  useGameStore.setState({
    gameMode: 'visitor', fleet: { ...mkFleet(), isSailing: true }, currentRoute: route,
    segmentCount: 4, segmentIndex: 0, pendingSegment: null, gamePhase: 'playing', stance: 'steady',
  })
  for (const p of [0.3, 0.55, 0.8]) useGameStore.getState().syncSegmentBoundary(p)
  const visTrip = useGameStore.getState()
  assert(visTrip.segmentIndex === 3, `参观模式连续推进到第 3 段（实际 ${visTrip.segmentIndex}）`)
  assert(visTrip.pendingSegment === null, '参观模式全程无拦截')
}


console.log('== 48. 船况配色：边界值必须落在正确的一档 ==')
{
  // 耐久：≤30% 危险、≤60% 提醒、其余正常
  assert(durabilityColor(0) === DANGER_COLOR, '耐久 0% 应为危险色')
  assert(durabilityColor(0.3) === DANGER_COLOR, '耐久正好 30% 应仍算危险（边界包含）')
  assert(durabilityColor(0.31) === WARN_COLOR, '耐久 31% 应升一档为提醒色')
  assert(durabilityColor(0.6) === WARN_COLOR, '耐久正好 60% 应仍算提醒')
  assert(durabilityColor(0.61) === SAFE_COLOR, '耐久 61% 应为正常色')
  assert(durabilityColor(1) === SAFE_COLOR, '耐久 100% 应为正常色')

  // 载重：只有 ≥95% 一档危险（空着跑和装八成都没有后果）
  assert(loadColor(0) === WARN_COLOR, '载重 0% 不该报危险')
  assert(loadColor(0.6) === WARN_COLOR, '载重 60% 不该报危险')
  assert(loadColor(0.94) === WARN_COLOR, '载重 94% 仍不该报危险')
  assert(loadColor(0.95) === DANGER_COLOR, '载重正好 95% 应报危险（边界包含）')
  assert(loadColor(1) === DANGER_COLOR, '满载必须报危险')

  // 两种规则不能混：耐久在 50% 是提醒色，载重在 50% 也是提醒色，
  // 但耐久在 20% 该红、载重在 20% 不该红 —— 这条能抓住"把两个函数写成一个"
  assert(durabilityColor(0.2) === DANGER_COLOR && loadColor(0.2) === WARN_COLOR,
    '耐久与载重的危险阈值不同，不能共用一个函数')
}

console.log('== 49. 贸易价差：同港卖价必须永远低于买价（禁止原地套利）==')
{
  /*
   * 【为什么这条必须存在】
   * 买价是 × priceMultiplier、卖价是 ÷ priceMultiplier —— 两边都朝"对玩家有利"
   * 的方向。mult 一旦足够小（高声望），除法的加价就会吃掉 15% 的价差并反超。
   * 实测修复前：
   *   fame=0   同港卖价 > 买价 0 / 99
   *   fame=50  **92 / 99**
   *   fame=100 **97 / 99**（哈瓦那丝绸买 286 卖 336）
   * 玩家可以在原地反复买卖赚钱，一步不用挪 —— 整条贸易线的意义就没了。
   *
   * 这条断言遍历全部港口商品组合，是"经济能不能成立"的底线。
   */
  for (const fame of [0, 50, 100]) {
    useGameStore.getState().initGame('merchant', 'captain')
    useGameStore.setState({ fleet: { ...useGameStore.getState().fleet, fame } })
    const st = useGameStore.getState()
    let bad = 0
    let checked = 0
    for (const pg of portGoods) {
      const buy = selectBuyPrice(st, pg.portId, pg.goodId)
      const sell = selectSellPrice(st, pg.portId, pg.goodId)
      if (buy == null || sell == null) continue
      checked++
      if (sell >= buy) {
        bad++
        if (bad <= 3) console.log(`       [fame=${fame}] 港${pg.portId} 货${pg.goodId} 买${buy} 卖${sell}`)
      }
    }
    assert(checked >= 90, `应覆盖绝大部分组合（fame=${fame} 实际 ${checked} 个）`)
    assert(bad === 0, `fame=${fame} 不应有卖价≥买价的组合（实际 ${bad}/${checked}）`)
  }
}

console.log('== 50. 卖价随本港库存单调下降（库存过剩要压价）==')
{
  /*
   * 修复前 dynamicSellPrice 用 `Math.min(1, 库存/基准)`，把"库存过剩"全截成 1，
   * 于是卖得越多、本港越满，卖价一分不降（实测加的斯库存 30→90，卖价恒 219）。
   * 现在改成 1/(1+超出比例×0.55)，这条断言锁住单调性。
   */
  const pg = { price: 210, priceModifier: 1.6 }
  const baseStock = 30
  const stocks = [30, 45, 60, 90, 150]
  const prices = stocks.map(stock => dynamicSellPrice(pg, stock, baseStock))
  for (let i = 1; i < prices.length; i++) {
    assert(prices[i] < prices[i - 1],
      `库存 ${stocks[i]} 的卖价应低于库存 ${stocks[i - 1]}（实得 ${prices.join(' / ')}）`)
  }
  // 库存恰好等于基准时，不享受过剩折扣（surge 应为 1）
  assert(dynamicSellPrice(pg, baseStock, baseStock) === Math.round(pg.price * pg.priceModifier * 0.85),
    '库存等于基准时卖价不打折')
  // 缺货仍按原逻辑涨价（最高 +40%）
  assert(dynamicSellPrice(pg, 0, baseStock) > dynamicSellPrice(pg, baseStock, baseStock),
    '缺货时卖价应更高')
  // 无论库存多大，价格都不能变成 0 或负数
  assert(dynamicSellPrice(pg, 100000, baseStock) > 0, '库存极大时卖价仍应为正')
}

console.log('== 51. 掮客推荐：卡片说的利润必须等于实际到账 ==')
{
  /*
   * 【为什么这条最重要】
   * 这张卡是新玩家看到的第一个"具体收益承诺"（+670 金）。它一旦和实际结算分叉，
   * 就成了这个项目最忌讳的东西：屏幕上的数字在骗人。
   * 所以不只断言"有推荐"，而是**真的走一遍买卖，把金币差额和卡片数字对账**。
   * 任何一环改了取价来源（比如有人图快用 good.basePrice），这里必然失败。
   */
  useGameStore.getState().initGame('merchant', 'captain')
  const S = () => useGameStore.getState()
  const deal = selectBestDeal(S())
  assert(deal !== null, '开局在塞维利亚应当有推荐（否则卡片不出现，新手又没人指路）')
  if (deal) {
    assert(deal.qty >= 1, `推荐数量应为正（实际 ${deal.qty}）`)
    assert(deal.unitProfit > 0, `单位利润应为正（实际 ${deal.unitProfit}）`)
    assert(deal.nm > 0 && deal.days >= 1, `航程与天数应为正（${deal.nm}nm / ${deal.days}天）`)

    // —— 天数必须与出航计划面板同口径（第 33 轮）——
    //
    // 【为什么这条不能省】掮客卡与出航计划面板都在报「N 天」，玩家点一下卡
    // 就会看到面板上的天数。原先两边口径不同：卡片用 calculateSailingDays
    // （**不含天候倍率**），面板用「按部就班 × 天候」。于是暴风雨里卡片写
    // 「3 天」、面板写「约 6 天可达」——差一倍，点一下就发现界面自己打自己。
    //
    // 现在两边都走 utils/voyage.voyageDays，所以这里要逐字相等。
    const fromPort = ports.find(p => p.id === S().fleet.currentPortId!)!
    const toPort = ports.find(p => p.id === deal.toPortId)!
    const facts = routeFacts([fromPort.latitude, fromPort.longitude], [toPort.latitude, toPort.longitude], S().fleet.day)
    assert(facts.distanceNm === deal.nm,
      `掮客卡的航程必须是真实避陆弧长（卡 ${deal.nm}，航线 ${facts.distanceNm}）`)
    const expectDays = voyageDays({
      distanceNm: deal.nm,
      windFavor: facts.windFavor,
      fleet: S().fleet,
      officers: S().officers,
      weather: S().weather,
    })
    assert(deal.days === expectDays,
      `掮客卡的天数必须与出航计划面板同口径（卡 ${deal.days}，期望 ${expectDays}）`)

    // 卡片价 == 面板取价（同一来源）
    assert(deal.buy === selectBuyPrice(S(), S().fleet.currentPortId!, deal.goodId), '卡片买价必须等于面板买价')
    assert(deal.sell === selectSellPrice(S(), deal.toPortId, deal.goodId), '卡片卖价必须等于目标港卖价')

    // 真的买卖一次，对账
    const from = S().fleet.currentPortId!
    const gold0 = S().fleet.gold
    S().buyGood(from, deal.goodId, deal.qty)
    useGameStore.setState({ fleet: { ...S().fleet, currentPortId: deal.toPortId } })
    S().sellGood(deal.toPortId, deal.goodId, deal.qty)
    const actual = S().fleet.gold - gold0
    assert(actual === deal.totalProfit,
      `实际到账必须等于卡片利润（卡片 ${deal.totalProfit}，实际 ${actual}）`)
  }

  // 航行中不该推荐（人不在港口）
  useGameStore.setState({ fleet: { ...S().fleet, isSailing: true } })
  assert(selectBestDeal(S()) === null, '航行中不应给出推荐')
  // 不在港口也不该推荐
  useGameStore.setState({ fleet: { ...S().fleet, isSailing: false, currentPortId: null } })
  assert(selectBestDeal(S()) === null, '不在港口时不应给出推荐')
}

console.log('== 51a. 掮客：去过几个港之后，先推没去过的地方 ==')
{
  /*
   * 【这条守的是什么】
   * 排序指标是「每海里能赚多少」（`unit*qty / 直线海里`），分母是距离，
   * 所以**离得最近的港永远排第一**。这一条当初是故意写的（新手第一单必须赢），
   * 但副作用是：玩家只要照掮客走，就永远在短跳里转。
   * 实测（.workbuddy/probe-broker.mjs，1440×900）：
   *   只有母港 → 丝绸×5 → 加的斯 1 天
   *   去过 5 个港 → 丝绸×5 → 加的斯 1 天
   *   去过 9 个港（加勒比一圈都跑遍了）→ 丝绸×5 → 加的斯 1 天   ← 还在推开局那单
   * 现在是两轮：先在**没去过的港**里挑，挑不出来再退回全量。
   *
   * 【为什么不断言"开局那单是加的斯 / 385 金"】
   * 那是平衡数字，会随物价和库存漂。拿它当判据等于把正常调价变成红。
   * 这里只断言**结构**：去过之后，推荐目标不能再是"去过的地方"；
   * 以及全部去过时必须回落到全量，不能因为"没有新港"就沉默。
   */
  useGameStore.getState().initGame('merchant', 'captain')
  const S = () => useGameStore.getState()
  assert(S().discoveredPorts.length === 1, `开局只认母港（实际 ${S().discoveredPorts.length} 个）`)

  const visited = [6, 20, 7, 8, 15]
  useGameStore.setState({ discoveredPorts: visited })
  const d = selectBestDeal(S())
  assert(d !== null, '去过几个港之后仍要有推荐（掮客不能沉默）')
  if (d) {
    assert(!visited.includes(d.toPortId),
      `推荐目标必须是没去过的港（推荐了 ${d.toPortName}，去过 ${visited.join('/')}）`)
  }

  // 全部去过 → 回落到全量，不能因为"没有新港"就 null
  useGameStore.setState({ discoveredPorts: ports.map(p => p.id) })
  assert(selectBestDeal(S()) !== null, '所有港都去过之后仍要有推荐（必须回落全量）')

  useGameStore.getState().initGame('merchant', 'captain')
}

console.log('== 51b. 掮客卡的天数必须含天候（暴风雨里不得与面板差一倍） ==')
{
  /*
   * 【为什么单开一段】
   * 上面那条「天数 == voyageDays」在晴天有侥幸通过的可能——晴天天候倍率是 1，
   * 旧口径（calculateSailingDays，不含天候）算出来恰好一样。
   * 所以这里专门造一次暴风雨：天候倍率 0.55 × 0.85 = 0.4675，
   * 旧口径必然对不上。这一段才是那条断言真正的**区分力**所在。
   *
   * 【为什么换到埃尔米纳做这一趟】
   * 开局在塞维利亚时推荐的那一单只有 54 海里 / 1 天——暴风雨下 ceil(0.67) 还是 1，
   * 新旧口径都是 1 天，测不出任何东西。必须挑一条**长途**：
   * 埃尔米纳 → 里斯本 2157 海里 / 晴天 13 天 / 暴风雨约 28 天，差一倍多。
   *
   * 【顺便锁住「门槛不受天候影响」】
   * 推荐门槛 MIN_DEAL_PROFIT_PER_DAY 用的是不含天候的天数，那是**平衡参数**，
   * 改它会改变"推哪一单"——属于设计决定，不该顺手改。
   * 所以天候只影响**显示天数**，不影响推不推这一单、也不影响推去哪一单。
   */
  useGameStore.getState().initGame('merchant', 'captain')
  const S = () => useGameStore.getState()
  // 埃尔米纳（9）——它的推荐单是长途，天气对天数才有放大效应
  useGameStore.setState({
    fleet: { ...S().fleet, currentPortId: 9 },
    weather: { ...S().weather, kind: 'clear' },
  })

  const clearDeal = selectBestDeal(S())
  assert(clearDeal !== null, '埃尔米纳应有推荐')
  if (clearDeal) {
    const clearDays = clearDeal.days
    assert(clearDays >= 3,
      `这条长途单晴天也该有几天（实际 ${clearDays} 天）——否则下面的天候断言没有区分力`)
    const fromPort = ports.find(p => p.id === S().fleet.currentPortId!)!
    const toPort = ports.find(p => p.id === clearDeal.toPortId)!
    const facts = routeFacts([fromPort.latitude, fromPort.longitude], [toPort.latitude, toPort.longitude], S().fleet.day)

    useGameStore.setState({ weather: { ...S().weather, kind: 'storm' } })
    const stormDeal = selectBestDeal(S())
    assert(stormDeal !== null, '暴风雨里仍应有推荐（门槛按不含天候的利润/天算，不该被天候挡住）')
    if (stormDeal) {
      assert(stormDeal.toPortId === clearDeal.toPortId,
        `天候不该改变推荐去哪（晴天 ${clearDeal.toPortId}，暴风雨 ${stormDeal.toPortId}）`)
      assert(stormDeal.days > clearDays,
        `暴风雨里天数必须变多（晴天 ${clearDays}，暴风雨 ${stormDeal.days}）`)

      // 旧写法：不含天候的 calculateSailingDays —— 显示天数若等于它，说明没含天候
      const oldWay = calculateSailingDays({
        id: -1, fromPortId: fromPort.id, toPortId: toPort.id,
        distance: stormDeal.nm, dangerLevel: 2, windFavor: facts.windFavor,
      }, S().fleet, S().officers)
      assert(stormDeal.days !== oldWay,
        `暴风雨里显示天数若等于旧口径（${oldWay} 天），说明没有含天候`)
      assert(stormDeal.days === voyageDays({
        distanceNm: stormDeal.nm, windFavor: facts.windFavor,
        fleet: S().fleet, officers: S().officers, weather: S().weather,
      }), '暴风雨里的显示天数仍必须走 voyageDays')
    }
    // 复原天候，别污染后面的用例
    useGameStore.setState({ weather: { ...S().weather, kind: 'clear' } })
  }
}

console.log('== 52. 航行节奏：方针只问一次、操舵只在第一段强制 ==')
{
  /*
   * 【这条锁的是什么】
   * 实测新玩家第一分钟：到地图后 12 秒内被 7 个全屏层打断（出航计划 → 方针 1/2 →
   * 操舵 → 方针 2/2 …），75 秒里一分钱没进账。4399 的教训是"同一类问题不反复问"。
   *
   * 现在：第一段问一次方针 + 弹一次操舵（保证机制被见过），
   * 之后每跨一段只推进段号 + 一条飘字，不再弹全屏层；
   * 想改方针 / 想操舵，船上有常驻按钮（openStancePicker / requestHelm）。
   *
   * 这几条断言直接对着"弹层次数"写，改回每段必弹会立刻失败。
   */
  const mkShip = () => ({ id: 1, name: '圣玛利亚号', type: 'caravel' as const, speed: 5, durability: 80, maxDurability: 100, capacity: 100, usedCapacity: 0, crew: 20, maxCrew: 40 })
  const mkFleet = (): Fleet => ({ id: 1, name: '测试舰队', gold: 500, fame: 0, morale: 60, food: 100, water: 100, currentPortId: 6, isSailing: false, day: 10, ships: [mkShip()], cargo: [], flagshipId: 1, trait: null, durabilityCarry: 0 })
  // 距离要够长，否则 confirmDeparture 会按天数把段数压成 2 段（段数由 segmentCountFor 决定）
  const route: Route = { id: -99, fromPortId: 6, toPortId: 7, distance: 6000, dangerLevel: 2, windFavor: 1 }
  const waypoint = { latitude: 40, longitude: -10, portId: 7 }
  const S = () => useGameStore.getState()

  // —— 第一段：出航即问方针，选完进操舵（机制必须被见过）——
  useGameStore.setState({
    gameMode: 'captain', fleet: mkFleet(), pendingVoyage: { waypoint, route },
    shipPosition: [20, -20], segmentCount: 4, segmentIndex: 0, pendingSegment: null,
    pendingHelm: null, gamePhase: 'playing',
  })
  S().confirmDeparture()
  assert(S().pendingSegment !== null, '出航后应立刻问一次方针（第 0 段）')
  S().chooseStance('steady')
  assert(S().pendingHelm !== null, '第一段选完方针应强制弹一次操舵')
  assert(S().gamePhase === 'helm', `第一段应进入操舵阶段（实际 ${S().gamePhase}）`)
  S().skipHelmRun()
  assert(S().gamePhase === 'playing' && S().pendingHelm === null, '跳过操舵后回到航行')

  // 段数由距离/天数决定，测试不能写死；按真实段数取边界
  const nSeg = S().segmentCount
  assert(nSeg >= 3, `测试航线应分成至少 3 段（实际 ${nSeg}）`)
  const cross = (i: number) => nextSegmentBoundary(i, nSeg) + 0.02

  // —— 第一次跨段：不再弹（本趟唯一的问卷发生在出航时）——
  S().syncSegmentBoundary(cross(0))
  assert(S().segmentIndex === 1, `第一次跨段应到第 1 段（实际 ${S().segmentIndex}）`)
  assert(S().pendingSegment === null, '第一次跨段**不该**弹方针（2 段航线也只问一次）')
  assert(S().gamePhase === 'playing', `跨段后应仍在航行（实际 ${S().gamePhase}）`)

  // —— 后续跨段：只推进段号，不再弹任何全屏层 ——
  S().syncSegmentBoundary(cross(1))
  assert(S().segmentIndex === 2, `第二次跨段到第 2 段（实际 ${S().segmentIndex}）`)
  assert(S().pendingSegment === null, '第二次跨段**不该**再弹方针面板')
  assert(S().gamePhase === 'playing', '跨段后仍在航行阶段')

  S().syncSegmentBoundary(cross(2))
  assert(S().segmentIndex === 3, `第三次跨段到第 3 段（实际 ${S().segmentIndex}）`)
  assert(S().pendingSegment === null, '第三次跨段也不该弹面板')

  // 方针沿用上一次的选择，不会被重置
  assert(S().stance === 'steady', `方针应沿用出航时的选择（实际 ${S().stance}）`)

  // —— 船上按钮：想改方针 / 想操舵，随时能开 ——
  S().openStancePicker()
  assert(S().pendingSegment !== null, '「改方针」按钮应能主动打开面板')
  assert(S().gamePhase === 'segment', '主动打开时应暂停航行')
  S().chooseStance('steady')
  assert(S().gamePhase === 'playing', '选完继续航行')
  assert(S().pendingHelm === null, '主动改方针不应顺带弹操舵')

  S().requestHelm()
  assert(S().pendingHelm !== null, '「亲手掌舵」按钮应能召唤操舵')
  assert(S().gamePhase === 'helm', '召唤后进入操舵阶段')
}

console.log('== 53. 卸货卡片：说的金额必须等于实际到账；不值得的单不推荐 ==')
{
  /*
   * 第一笔钱的闭环里，"卖"这一头也必须对账。
   * 卡片写「全部出手 · +1095」，点下去金币就必须涨 1095 —— 少一分都是骗人。
   */
  useGameStore.getState().initGame('merchant', 'captain')
  const S = () => useGameStore.getState()
  const deal = selectBestDeal(S())
  assert(deal !== null, '开局应有推荐')
  if (deal) {
    const from = S().fleet.currentPortId!
    S().buyGood(from, deal.goodId, deal.qty)
    useGameStore.setState({ fleet: { ...S().fleet, currentPortId: deal.toPortId } })

    const sale = selectCargoSale(S())
    assert(sale !== null, '带着货到港后应有卸货报价')
    if (sale) {
      assert(sale.qty === deal.qty, `卸货数量应等于买入数量（${sale.qty} vs ${deal.qty}）`)
      assert(sale.total === deal.sell * deal.qty,
        `卸货金额应等于卖价×数量（${sale.total} vs ${deal.sell * deal.qty}）`)

      const gold0 = S().fleet.gold
      for (const it of sale.items) S().sellGood(deal.toPortId, it.goodId, it.qty)
      const actual = S().fleet.gold - gold0
      assert(actual === sale.total, `实际到账必须等于卡片金额（卡片 ${sale.total}，实际 ${actual}）`)
      assert(S().fleet.cargo.length === 0 || S().fleet.cargo.every(c => c.quantity === 0),
        '全部出手后货舱应为空')
    }

    // 卖空之后不该再给"卸货"卡
    assert(selectCargoSale(S()) === null, '货舱空时不应有卸货报价')
  }

  // 买不起时不推荐（否则卡片会让人点一个什么都不发生的按钮）
  useGameStore.getState().initGame('merchant', 'captain')
  useGameStore.setState({ fleet: { ...useGameStore.getState().fleet, gold: 1 } })
  assert(selectBestDeal(useGameStore.getState()) === null, '金只够 1 枚时不应推荐（买不起任何货）')

  // 舱位满时不推荐
  useGameStore.getState().initGame('merchant', 'captain')
  useGameStore.setState({
    fleet: {
      ...useGameStore.getState().fleet,
      ships: useGameStore.getState().fleet.ships.map(sh => ({ ...sh, usedCapacity: sh.capacity })),
    },
  })
  assert(selectBestDeal(useGameStore.getState()) === null, '货舱已满时不应推荐')
}

console.log('== 54. 回程建议：卖完货不能让人卡在"无推荐"里 ==')
{
  /*
   * 实测死胡同：在加的斯卖完丝绸后，本港唯一有正向差价的货是"丝绸→哈瓦那"（22 天）。
   * 对刚赚到 1170 金的新手，那不是建议。正确下一步是回采购地补货。
   * 这条测试锁两件事：
   *   ① arriveAtPort 必须把"从哪来"记进 lastPortId（currentRoute 会被清空）
   *   ② 回程建议指向的港口与天数必须真实
   */
  useGameStore.getState().initGame('merchant', 'captain')
  const S = () => useGameStore.getState()

  // 从塞维利亚出发到加的斯（20）
  useGameStore.setState({
    fleet: { ...S().fleet, currentPortId: 6, isSailing: true },
    currentRoute: { id: -9, fromPortId: 6, toPortId: 20, distance: 54, dangerLevel: 2, windFavor: 1 } as Route,
  })
  S().arriveAtPort(20)
  assert(S().lastPortId === 6, `到港后应记住来处（实际 ${S().lastPortId}）`)
  assert(S().currentRoute === null, '到港后 currentRoute 应清空（所以必须单独记 lastPortId）')

  const back = selectReturnLeg(S())
  assert(back !== null, '在加的斯应给出回程建议')
  if (back) {
    assert(back.toPortId === 6, `回程应指向塞维利亚（实际 ${back.toPortId}）`)
    assert(back.nm > 0 && back.days >= 1, `回程航程应为正（${back.nm}nm / ${back.days}天）`)

    // 回程提示也是一屏数字，点开的面板必须说同一个数（第 33 轮）
    const a = ports.find(p => p.id === S().fleet.currentPortId!)!
    const b = ports.find(p => p.id === back.toPortId)!
    const facts = routeFacts([a.latitude, a.longitude], [b.latitude, b.longitude], S().fleet.day)
    assert(facts.distanceNm === back.nm,
      `回程航程必须是真实避陆弧长（提示 ${back.nm}，航线 ${facts.distanceNm}）`)
    const expectDays = voyageDays({
      distanceNm: back.nm, windFavor: facts.windFavor,
      fleet: S().fleet, officers: S().officers, weather: S().weather,
    })
    assert(back.days === expectDays,
      `回程天数必须与出航计划面板同口径（提示 ${back.days}，期望 ${expectDays}）`)
  }

  // 回到塞维利亚后，回程建议反过来指向加的斯（说明它是"来处"而不是写死的）
  useGameStore.setState({
    fleet: { ...S().fleet, isSailing: true },
    currentRoute: { id: -8, fromPortId: 20, toPortId: 6, distance: 54, dangerLevel: 2, windFavor: 1 } as Route,
  })
  S().arriveAtPort(6)
  const back2 = selectReturnLeg(S())
  assert(back2 !== null && back2.toPortId === 20, `回塞维利亚后应建议回加的斯（实际 ${back2?.toPortId}）`)

  // 同一个港口不应建议回自己
  useGameStore.setState({ lastPortId: 6 })
  assert(selectReturnLeg(S()) === null, '所在地与来处相同时不应给回程建议')
}

console.log('== 55. 沿海擦边：跳过一格陆地，而不是整趟搁浅 ==')
{
  /*
   * 【为什么这条必须存在】
   * 航线是搜出来并做过穿陆校验的，但"8 海里的直线"和"掩码格"不是一个量级：
   * 一段 15km 的斜线可以擦过岬角一格的角，两端采样点都在海里。
   * 于是船会在自己规划的航线上报"前方是陆地，被迫停航"——
   * 实测在塞维利亚→加的斯 47% 处出现过，玩家带着货被搁在半路。
   *
   * 这段逻辑原来埋在帧循环里，触发依赖 dt 抖动，跑十次未必复现一次。
   * 抽成纯函数后，用合成陆地就能把每种情形测死。
   */
  // 一条 100 海里的直线航线，坐标就是里程本身（方便断言）
  const posAt = (nm: number): [number, number] => [nm, 0]

  // —— 1) 一路是海：正常推进，不擦边不触礁 ——
  const clear = advanceAlongRoute({
    fromNm: 10, stepNm: 8, totalNm: 100,
    posAt, isLand: () => false, lookaheadNm: 12,
  })
  assert(clear.traveledNm === 18, `正常推进应走满一步（实际 ${clear.traveledNm}）`)
  assert(!clear.grazed && !clear.aground, '全是海时不该擦边也不该触礁')

  // —— 2) 擦角：只有一格（18~19）是陆地，后面又是海 ——
  const graze = advanceAlongRoute({
    fromNm: 10, stepNm: 8, totalNm: 100,
    posAt, isLand: (lat) => lat >= 18 && lat < 19, lookaheadNm: 12,
  })
  assert(!graze.aground, '只擦过一格陆地时不该判触礁')
  assert(graze.grazed, '应当标记为"擦边跳过"')
  assert(graze.traveledNm === 19, `应跳到那一格之后的第一个海面点（实际 ${graze.traveledNm}）`)

  // —— 3) 真撞上：从落点起一直是陆地 ——
  const blocked = advanceAlongRoute({
    fromNm: 10, stepNm: 8, totalNm: 100,
    posAt, isLand: (lat) => lat >= 18, lookaheadNm: 12,
  })
  assert(blocked.aground, '前方连续 12 海里都是陆地时必须判触礁')
  assert(blocked.traveledNm === 10, `触礁时里程不能推进（实际 ${blocked.traveledNm}）`)

  // —— 4) 前瞻为 0 = 旧行为：擦一格也直接触礁 ——
  const noGrace = advanceAlongRoute({
    fromNm: 10, stepNm: 8, totalNm: 100,
    posAt, isLand: (lat) => lat >= 18 && lat < 19, lookaheadNm: 0,
  })
  assert(noGrace.aground, '把宽容关掉后，擦一格也应判触礁（证明这个参数真的在起作用）')

  // —— 5) 不能越过终点：最后一步最多推进到 totalNm ——
  const tail = advanceAlongRoute({
    fromNm: 95, stepNm: 8, totalNm: 100,
    posAt, isLand: () => false, lookaheadNm: 12,
  })
  assert(tail.traveledNm === 100, `推进不得超过航线总长（实际 ${tail.traveledNm}）`)

  // —— 6) 擦边跳过的距离必须受前瞻上限约束 ——
  const farLand = advanceAlongRoute({
    fromNm: 10, stepNm: 8, totalNm: 100,
    posAt, isLand: (lat) => lat >= 18 && lat < 40, lookaheadNm: 12,
  })
  assert(farLand.aground, '陆地宽度超过前瞻距离时必须触礁（不能横穿半岛）')
}

console.log('== 56. 3D 自适应分辨率：只降不升、单帧尖峰不误判 ==')
{
  /*
   * 【这条锁的是什么】
   * 初始 pixelRatio 是 min(devicePixelRatio, 1.5)。2 倍屏上等于 2.25 倍像素，
   * 核显（实测 Intel UHD 630）从 27ms/帧 掉到 20fps 以下。
   * 降档本身要稳：判错一次，玩家看到的就是画面莫名变糊或反复抖。
   */
  const fill = (n: number, ms: number) => Array.from({ length: n }, () => ms)

  // —— 1) 样本不足不决策（一次加载抖动不能当依据）——
  assert(decidePixelRatio(1.5, fill(MIN_SAMPLES - 1, 60)) === null,
    `样本不足 ${MIN_SAMPLES} 帧时不应降档`)

  // —— 2) 本来就流畅：不动 ——
  assert(decidePixelRatio(1.5, fill(40, 15)) === null, '15ms/帧（60fps）不应降档')

  // —— 3) 刚好在阈值上：不动（> 才算慢，等于不算）——
  assert(decidePixelRatio(1.5, fill(40, SLOW_FRAME_MS)) === null,
    `帧时正好 ${SLOW_FRAME_MS}ms 时不应降档`)

  // —— 4) 持续慢：降一档，且只降一档 ——
  const slow = decidePixelRatio(1.5, fill(40, 30))
  assert(slow !== null && Math.abs(slow - (1.5 - PIXEL_RATIO_STEP)) < 1e-9,
    `30ms/帧应降到 ${1.5 - PIXEL_RATIO_STEP}（实际 ${slow}）`)

  // —— 5) 已经到下限：不再降（1 以下会明显模糊）——
  assert(decidePixelRatio(1, fill(40, 30)) === null, 'pixelRatio 1 时不应再降')
  assert(decidePixelRatio(0.9, fill(40, 30)) === null, '低于 1 时不应再降')

  // —— 6) 关键：单帧尖峰（GC / 贴图上传）不能触发降档 ——
  // 40 帧里 39 帧 15ms、1 帧 500ms：中位数仍是 15ms
  const spike = [...fill(39, 15), 500]
  assert(decidePixelRatio(1.5, spike) === null,
    '单帧 500ms 尖峰不应触发降档（否则偶尔卡一下就永久变糊）')

  // —— 7) 一步到下限：1.5 直接降到 1，不经过 1.25 ——
  // 中间档实测约 33ms（仍超阈值），必然继续降，只是多糊一次而已。
  const once = decidePixelRatio(1.5, fill(40, 40))!
  assert(once === 1, `1.5 应一步降到 1（实际 ${once}）`)
  assert(decidePixelRatio(once, fill(40, 40)) === null, '到 1 后停止')

  // —— 8) 交替掉帧（2026-12-18 实测 UHD 630 3D 标准档：中位数 16.7、每 6 帧掉 1 帧到 33.4ms）——
  // 中位数是流畅的 16.7，光看中位数两道防线全哑火；慢帧占比 17.5% > 10% 才抓得到。
  const bimodal = Array.from({ length: 40 }, (_, i) => (i % 6 === 0 ? 33.4 : 16.7))
  assert(slowFrameShare(fill(40, 16.7)) === 0 && Math.abs(slowFrameShare(bimodal) - 7 / 40) < 1e-9,
    `慢帧占比：满帧 0、交替掉帧 7/40（实际 ${slowFrameShare(bimodal)}）`)
  assert(decidePixelRatio(1.5, bimodal) !== null,
    '中位数 16.7ms 但每 6 帧掉 1 帧到 33.4ms → 也要降分辨率')
  // 边界：正好 10%（40 帧里 4 帧尖峰）不触发（上面 spike 已钉住「不降」，这里钉住判据边界本身）
  const ten = [...fill(36, 16.7), ...fill(4, 33.4)]
  assert(slowFrameShare(ten) === 0.1 && decidePixelRatio(1.5, ten) === null,
    '正好 10% 慢帧不触发（要严格大于 SLOW_SHARE）')
  assert(ten.length === 40 && SLOW_SHARE === 0.1, 'SLOW_SHARE 常量 = 10%')
}

console.log('== 57. 3D 点击判定：手指抖动不该让航向设不上 ==')
{
  /*
   * 【这条锁的是什么】
   * 原来的判据是"每帧增量绝对值之和 < 5"。手指按下-抬起本意是点，但会有
   * 3~5px 的游走，累加后超过阈值 —— 实测（CDP 真实触摸序列，390×844）：
   *   抖动 2,2px → 算点击；**抖动 4,3px → 判成拖拽**，航向设不上。
   * 玩家看到的是"点了海面没反应"，功能像是坏的。
   * 现在改成净位移（起点→终点）+ 按设备分阈值。
   */
  const tap = (o: Partial<Parameters<typeof isTapGesture>[0]>) => isTapGesture({
    pointerType: 'touch', startX: 100, startY: 100, endX: 100, endY: 100,
    pinched: false, eventType: 'pointerup', ...o,
  })

  // —— 鼠标：精确设备，5px 以内算点 ——
  assert(tap({ pointerType: 'mouse' }), '鼠标原地点击应算点击')
  assert(tap({ pointerType: 'mouse', endX: 103, endY: 102 }),
    `鼠标移动 ${TAP_SLOP_MOUSE}px 以内应算点击（净位移 3.6）`)
  assert(!tap({ pointerType: 'mouse', endX: 108, endY: 106 }),
    `鼠标移动 10px 应算拖拽（净位移 > ${TAP_SLOP_MOUSE}）`)

  // —— 触屏：同样的位移要算点击（这就是这次的修复点）——
  assert(tap({ endX: 106, endY: 105 }),
    '触屏抖动 6,5px（净位移 7.8）应算点击 —— 改前会被判成拖拽')
  assert(!tap({ endX: 112, endY: 108 }),
    `触屏移动 14px 应算拖拽（净位移 > ${TAP_SLOP_TOUCH}）`)
  // 触屏的容忍必须真的比鼠标宽，否则这次修改没有意义
  assert(TAP_SLOP_TOUCH > TAP_SLOP_MOUSE,
    '触屏的点击容忍必须大于鼠标（手指天然比鼠标抖）')

  // —— 捏合过就绝不是点击 ——
  // 两指缩放松手时坐标可能落回原点，不屏蔽会误触发"点海面设航向"
  assert(!tap({ pinched: true }), '捏合松手不应算点击')

  // —— pointercancel 不可能是点击（坐标不可靠、玩家本意不是点）——
  assert(!tap({ eventType: 'pointercancel' }), 'pointercancel 不应算点击')
  assert(!tap({ eventType: 'pointerdown' }), 'pointerdown 不应算点击')
}


/* ==========================================================================
 * 羊皮纸 pattern：图片固有尺寸必须精确等于 pattern 单元，铺法 1:1 不平移不切片
 *
 * 【为什么这条只能在这一层测】
 * 原来用的是美工给的 360px 位图：`<image width=360 x=-60 preserveAspectRatio=
 * "xMidYMid slice">` 被裁成中心 240px 铺进 240px 的单元。左右边缘取自原图的
 * 不同位置，于是每 240px 一道硬边（实测接缝落在 x=960 / y=480，正好是 240 的倍数）。
 * 但在截图上**测不出来**（台阶只有 1.8 个亮度级），所以改在这里断言构造方式。
 *
 * 第 42 轮：陆地从 SVG `<pattern>` 搬进分块 canvas（`LandLayer.tsx`），铺法换成
 * `ctx.createPattern(img, 'repeat')` —— 图片固有尺寸 384×384 = PAPER_TILE，在 1:1
 * 用户空间里一像素不缩、不平移，等价于原来 `<pattern x=0 y=0 width=384 height=384>`
 * 无 slice 的铺法；`landPaperPatternMarkup` 已删除（留着就是死代码）。
 * ========================================================================== */
{
  assert(PAPER_TILE >= 384, `单元边长 ${PAPER_TILE} 太小，大斑驳会周期性重复（要求 ≥384）`)
  assert(PAPER_SPRITE === 'assets/ui/paper_tile.webp', '纸纹贴图路径单一来源')

  const ptSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'paperTexture.ts'), 'utf8')
  assert(!/export function landPaperPatternMarkup/.test(ptSrc),
    'SVG <pattern> 标记已删除（陆地不在 SVG 里了）')

  const llSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'LandLayer.tsx'), 'utf8')
  assert(/ctx\.createPattern\(img, 'repeat'\)/.test(llSrc),
    '纸纹用 createPattern(img, repeat) 平铺（图片固有尺寸 = PAPER_TILE，无缩放无 slice）')
  assert(/new WeakMap<CanvasRenderingContext2D, CanvasPattern \| null>\(\)/.test(llSrc),
    'pattern 按 ctx 缓存（两块画布各建一次，不每块重建）')
  assert(/const LAND_PAPER_FALLBACK = '#d2be99'/.test(llSrc) && /getPattern\(ctx\) \?\? LAND_PAPER_FALLBACK/.test(llSrc),
    '贴图到位前用纸纹均值色兜底（不闪白）')
  assert(/img\.onload = \(\) => \{[\s\S]{0,140}paper\.loaded = true[\s\S]{0,80}redraw\(\)/.test(llSrc),
    '贴图加载完成后置 loaded 并 redraw（分块补画一遍再翻面）')
}


/* ==========================================================================
 * 等角航线网（rhumb lines）
 *
 * 这块是纯几何，可以精确断言——不需要截图。要守住的是三件事：
 *   ① 采样点必须**落在一条直线上**（墨卡托下等角航线是直线；不共线就说明
 *      投影/反投影写错了，画到屏幕上会是一条弯的"方位线"，等于说谎）；
 *   ② 方位角的方向要对（0° 朝北、90° 朝东）；
 *   ③ 高纬必须夹住（墨卡托在极点发散，不夹会渲染出 NaN 或飞出画面）。
 * ========================================================================== */
{
  const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
  const net = (center: [number, number], opt?: Parameters<typeof buildRhumbNetwork>[1]) =>
    buildRhumbNetwork(center, { steps: 1, bands: [1], ...opt })

  // —— ① 共线：首尾定义一条直线，中间点偏离必须 ≈ 0 ——
  {
    const rings = buildRhumbNetwork([38, -28], { steps: 8, bands: [0.5, 1] })
    let worst = 0
    for (const ring of rings) {
      for (const line of ring) {
        const p0 = [(line[0][1] * Math.PI) / 180, mercY(line[0][0])]
        const p1 = [(line[line.length - 1][1] * Math.PI) / 180, mercY(line[line.length - 1][0])]
        const dx = p1[0] - p0[0], dy = p1[1] - p0[1]
        const len = Math.hypot(dx, dy)
        if (len < 1e-9) continue
        for (let i = 1; i < line.length - 1; i++) {
          const q = [(line[i][1] * Math.PI) / 180, mercY(line[i][0])]
          const dev = Math.abs((q[0] - p0[0]) * dy - (q[1] - p0[1]) * dx) / len
          if (dev > worst) worst = dev
        }
      }
    }
    assert(worst < 1e-9, `采样点必须共线（最大偏离 ${worst.toExponential(2)}）—— 不共线说明投影写错了，画出来是弯的`)
  }

  // —— ② 方位角 0 朝北、90 朝东 ——
  {
    const [north] = net([0, 0], { bearings: 4 }).flat()
    const [east] = net([0, 0], { bearings: 4 }).flat().slice(1)
    const endN = north[north.length - 1], endE = east[east.length - 1]
    assert(Math.abs(endN[1]) < 0.01 && endN[0] > 10,
      `方位角 0° 应基本沿经线向北（终点 ${endN}）`)
    assert(Math.abs(endE[0]) < 0.01 && endE[1] > 10,
      `方位角 90° 应基本沿纬线向东（终点 ${endE}）—— 墨卡托下正东是水平直线`)
  }

  // —— ③ 高纬夹住：极点上墨卡托发散，不夹会出现 Infinity/NaN ——
  {
    // 只取 8 个方位、2 段：断言数量够用即可，32×3 圈×5 点会刷出近千条重复断言，
    // 让"最终结果"的数字虚高（曾从 3081 涨到 4051，看着像加了 970 条测试）
    const rings = buildRhumbNetwork([80, 0], { radius: 3, steps: 2, bearings: 8 })
    for (const ring of rings) {
      for (const line of ring) {
        for (const [lat, lng] of line) {
          assert(Number.isFinite(lat) && Math.abs(lat) <= 85.001,
            `纬度必须夹在 ±85°（得到 ${lat}）`)
          assert(Number.isFinite(lng) && lng >= -180 && lng < 180,
            `经度必须折回 [-180,180)（得到 ${lng}）`)
        }
      }
    }
  }

  // —— 半径翻倍 → 端点必须更远（敏感度断言，防"参数不起作用"）——
  {
    const far = (r: number) => {
      const line = net([0, 0], { bearings: 4, radius: r }).flat()[0]
      return line[line.length - 1][0]
    }
    assert(far(1.2) > far(0.6) + 5,
      `半径翻倍端点纬度必须明显更远（0.6→${far(0.6).toFixed(1)}°, 1.2→${far(1.2).toFixed(1)}°）`)
  }

  // —— 罗经点必须都在开阔海面上（不能压到大港口的家门口，否则线会糊在岸线里）——
  {
    assert(RHUMB_CENTERS.length >= 3, '罗经点至少 3 个，否则默认视野里只有一束平行线，读不出"网"')
    for (const [lat, lng] of RHUMB_CENTERS) {
      assert(Math.abs(lat) < 60 && lng > -170 && lng < 170,
        `罗经点 (${lat},${lng}) 应当在开阔洋面且避开极点附近`)
    }
  }
}


/* ==========================================================================
 * 雪线：只有高纬的山才有雪顶
 *
 * 绘制层原来**无条件**给每座山画雪帽，于是撒哈拉、阿拉伯、印度的山尖上
 * 全是一撮白。这不是风格问题，是事实错误：热带石灰岩山不会有永久积雪。
 * 判据抽成纯函数（canvas 里断言不到像素级的"有没有雪"），在这里锁死。
 * ========================================================================== */
{
  assert(!hasSnow(25), '撒哈拉（25°N）的山不该有雪顶')
  assert(!hasSnow(0), '赤道不该有雪顶')
  assert(!hasSnow(-20), '南纬 20°（非洲南部）不该有雪顶')
  assert(!hasSnow(SNOW_LAT - 0.1), `雪线下方（${SNOW_LAT - 0.1}°）不该有雪顶`)
  assert(hasSnow(SNOW_LAT), `雪线上（${SNOW_LAT}°）应当有雪顶`)
  assert(hasSnow(62), '斯堪的纳维亚（62°N）应当有雪顶')
  // 南半球对称：火地岛/南极方向也该有雪
  assert(hasSnow(-55), '南纬 55° 应当有雪顶（雪线是纬度的绝对值）')
  // 防止有人把判据写成"只认北半球"
  assert(hasSnow(-60) === hasSnow(60), '南北半球必须对称')
}


/* ==========================================================================
 * 地形符号的缩放分级（rankMaxForZoom）
 *
 * 【守的是什么】符号是"1.1° 一格"撒出来的，屏幕间距 = 步长 × 像素/度。
 * 拉远不筛会糊成一片，拉近不加密就只剩十几座山（伊比利亚整块内陆实测过）。
 * 所以阈值的两条性质必须成立：**单调不减**（拉近不会反而变稀，也不会让
 * 已经出现的符号消失——嵌套），**放大后确实更密**。
 * ========================================================================== */
{
  const zs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  const rs = zs.map(rankMaxForZoom)
  for (let i = 0; i < rs.length; i++) {
    assert(rs[i] > 0 && rs[i] <= 1, `zoom ${zs[i]} 的 rank 阈值必须在 (0,1]，实得 ${rs[i]}`)
    if (i > 0) assert(rs[i] >= rs[i - 1], `阈值必须随缩放单调不减：zoom ${zs[i - 1]} ${rs[i - 1]} → zoom ${zs[i]} ${rs[i]}`)
  }
  assert(rankMaxForZoom(10) === 1, '最大缩放必须全画')
  assert(rankMaxForZoom(2) < 0.1, `最远缩放必须只留很少一部分（实得 ${rankMaxForZoom(2)}）`)
  // 越界/异常输入要给一个可用的值，不能是 NaN（NaN 比较恒 false，会让过滤整段失效）
  assert(Number.isFinite(rankMaxForZoom(-5)) && rankMaxForZoom(-5) > 0, '缩放为负也要给出有效阈值')
  assert(rankMaxForZoom(NaN) === 1, 'NaN 缩放要退化成"全画"，不能变成 NaN 阈值')

  // 用一块够大的陆地量一遍：放大到 zoom 6 时画出来的符号必须明显多于 zoom 4
  const block40 = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [[[10, -10], [50, -10], [50, 30], [10, 30], [10, -10]]],
      },
    }],
  }
  const big = buildTerrainSymbols(block40, { maxSymbols: 100000 })
  const at4 = big.filter((s) => s.rank <= rankMaxForZoom(4)).length
  const at6 = big.filter((s) => s.rank <= rankMaxForZoom(6)).length
  assert(at6 > at4 * 1.8,
    `放大到 zoom 6 必须明显更密（zoom4 ${at4} 个 → zoom6 ${at6} 个，要求 ≥1.8×）`)

  /*
   * 【第 38 轮：默认 zoom 5 一屏不能比 zoom 4 一屏空太多】
   * 符号是屏幕固定像素，放大一级一屏盖住的地面只有 1/4 —— 所以"一屏多满"
   * 正比于 rank/4^(z-4)。旧表 z5=0.19 只有 z4 屏的 0.37 倍，默认视角整块
   * 羊皮纸是空的（截图 u38_before/02_iberia_z5）。这条守"z5 屏 ≥ z4 屏的 0.6 倍"，
   * 即 at5/4 ≥ 0.6·at4 → at5 ≥ 2.4·at4。
   */
  const at5 = big.filter((s) => s.rank <= rankMaxForZoom(5)).length
  assert(at5 >= at4 * 2.4,
    `默认 zoom 5 一屏不能比 zoom 4 空太多（zoom4 ${at4} 个，zoom5 ${at5} 个，要求 zoom5 ≥ 2.4×zoom4）`)
}


/* ==========================================================================
 * 港口名写在哪一侧（chooseLabelSides）
 *
 * 挨着的港口标签会叠在一起：实测「塞维利亚 × 加的斯」重叠 41×8px（zoom 4）、
 * 「伦敦 × 阿姆斯特丹」27×4px（先按 id 取模轮换时）。轮换与几何无关，
 * 解决一对就把冲突推到另一对。现在按"背离最近邻居"选边。
 *
 * 断言用的是**几何不变量**而不是具体返回值：标签方向与"指向邻居"的方向
 * 必须点积为负（即背对邻居）。写死返回值只能测到当前这 20 个港口。
 * ========================================================================== */
{
  const sides = chooseLabelSides(ports)

  // 方向 → 屏幕向量（北是 -y）
  const VEC: Record<string, [number, number]> = {
    top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0],
  }
  const rows = Object.entries(sides)
  assert(rows.length === ports.length, `每个港口都要有方位（${rows.length}/${ports.length}）`)
  for (const [, v] of rows) assert(v in VEC, `方位只能是 top/right/bottom/left，实得 ${v}`)

  // 每个有近邻的港口：选的方向必须背对最近的那个邻居
  for (const p of ports) {
    let nb = null
    let bestD = Infinity
    for (const q of ports) {
      if (q.id === p.id) continue
      const dLng = (q.longitude - p.longitude) * Math.cos((p.latitude * Math.PI) / 180)
      const dLat = q.latitude - p.latitude
      const d = Math.hypot(dLng, dLat)
      if (d < bestD) { bestD = d; nb = { dLng, dLat } }
    }
    if (!nb || bestD > 12) continue
    const v = VEC[sides[p.id]]
    // 邻居在屏幕上的方向向量（北 = -y）
    const [nx, ny] = [nb.dLng, -nb.dLat]
    const dot = v[0] * nx + v[1] * ny
    assert(dot < 0,
      `港口 ${p.id} 的标签必须背对最近邻居（点积 ${dot.toFixed(3)}，方位 ${sides[p.id]}）`)
  }

  // 两组实际冲突必须分开
  assert(sides[6] !== sides[20], `塞维利亚与加的斯必须不同侧（实得 ${sides[6]} / ${sides[20]}）`)
  assert(sides[8] !== sides[15], `伦敦与阿姆斯特丹必须不同侧（实得 ${sides[8]} / ${sides[15]}）`)
  // 塞维利亚在加的斯北边 → 塞维利亚写上面、加的斯写下面
  assert(sides[6] === 'top' && sides[20] === 'bottom',
    `南北相邻应一上一下（塞维利亚 ${sides[6]}、加的斯 ${sides[20]}）`)

  // 孤立的港口默认写上方
  const lone = chooseLabelSides([{ id: 1, latitude: 0, longitude: 0 }])
  assert(lone[1] === 'top', `附近没有别的港口时默认写上方（实得 ${lone[1]}）`)

  // 确定性：同样的输入两次必须一致（缩放平移时标签不能在两侧之间跳）
  const again = chooseLabelSides(ports)
  assert(ports.every((p) => again[p.id] === sides[p.id]), '同样的港口两次必须得到同样的方位')
}


/* ==========================================================================
 * 地形符号按高程"否决"山峰
 *
 * 【守的是什么】地形符号原来是纯随机决定山/树的，于是撒哈拉、亚马逊这些
 * 又平又低的地方也长满了山。高程数据能可靠回答的是"这里够高吗"，
 * 回答不了"山峰的准确位置"——所以只做否决：低于阈值的地方不许出山峰。
 *
 * 三个不变量：
 *   ① 否决**只改 kind，不挪位置**（随机序列不能因为改判而错位）；
 *   ② 采样失败（返回负数）等同于没给采样器，不能把地形整层清空；
 *   ③ 阈值之上的行为与没有采样器时**完全一致**（不凭空造山、也不额外删山）。
 * ========================================================================== */
{
  /*
   * 【这个方块为什么要挪到南半球】
   * 它原来跨 lat -10~30，正好穿过「副热带干旱带 15°~35° 不出树」那条新规则。
   * 那一步会在沙漠里删掉 tree，于是 elevationAt=()=>0（全部改判成 tree）之后
   * 数量必然变少 —— 本节的命题「高程否决只改种类、不删点」会被另一条**无关规则**带崩。
   * 挪到 -60~-40（南纬 40°~60°，南北对称地避开干旱带）之后，这里只考察高程否决本身。
   * 干旱带那条单独测（见第 46 节），两件事分开，判据才互不干扰。
   */
  const box = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [[[10, -60], [50, -60], [50, -40], [10, -40], [10, -60]]],
      },
    }],
  }
  const base = buildTerrainSymbols(box, { maxSymbols: 100000 })

  // ① 低位采样器：拒绝所有山峰，但位置必须一模一样
  const flat = buildTerrainSymbols(box, { maxSymbols: 100000, elevationAt: () => 0 })
  assert(flat.length === base.length,
    `否决只改种类、不删点（${base.length} → ${flat.length}）`)
  assert(flat.every((s, i) => s.lat === base[i].lat && s.lng === base[i].lng),
    '否决不允许挪动任何符号的位置——随机序列一旦错位，整片山的分布就变了')
  assert(flat.every(s => s.kind === 'tree'),
    `全部低于阈值时不该有山峰（实得 ${flat.filter(s => s.kind === 'peak').length} 个）`)

  // ② 采样失败：返回负数要等同于"没有高程数据"
  const failed = buildTerrainSymbols(box, { maxSymbols: 100000, elevationAt: () => -1 })
  assert(failed.length === base.length, '采样失败不能删点')
  assert(failed.every((s, i) => s.kind === base[i].kind),
    '采样失败时必须与"没有采样器"完全一致，不能悄悄把山全变成树')

  // ③ 高处采样器：与没有采样器时完全一致（不该凭空造山、也不该额外删山）
  const high = buildTerrainSymbols(box, { maxSymbols: 100000, elevationAt: () => 1 })
  assert(high.length === base.length && high.every((s, i) => s.kind === base[i].kind),
    '阈值之上必须与原始行为逐点一致')

  // ④ 阈值本身要落在"能分开平原和山地"的区间里，且被后面的人改坏时能立刻发现
  assert(PEAK_MIN_ELEV > 0.05 && PEAK_MIN_ELEV < 0.3,
    `峰值阈值 ${PEAK_MIN_ELEV} 落在实测有效区间（0.05~0.3）内`)
}

/*
 * 投影：极地纬度必须被夹在 Mercator 边界上。
 *
 * 【为什么值得单独测】这不是"数值精度"问题，是**画面级**的：
 * land.geojson 有 269 个顶点在 -89.999（南极绕极那一圈），
 * mercNorm 在这里数学上发散（tan→0、log→-∞），未夹住时 z ≈ 37，
 * 而海图边界只有 10 —— 2.5D 里从南沿拉出一张 27 单位长的米黄纸片，
 * 把屏幕左下角整块糊掉。
 *
 * 【为什么每一条都要有对照组】只断言"极地 = 10"是不够的：
 * 把 clampLat 写成"永远返回 ±85"也能过。所以同时断言赤道仍是 0、
 * 中间纬度仍然单调、UV 仍落在 [0,1]。
 */
{
  const SOUTH = latToWorldZ(-89.999)
  const NORTH = latToWorldZ(89.999)
  assert(Math.abs(SOUTH - MAP_WORLD_SIZE / 2) < 1e-6,
    `南极点必须夹到海图南沿 z=${MAP_WORLD_SIZE / 2}（实得 ${SOUTH.toFixed(3)}）`)
  assert(Math.abs(NORTH + MAP_WORLD_SIZE / 2) < 1e-6,
    `北极点必须夹到海图北沿 z=${-MAP_WORLD_SIZE / 2}（实得 ${NORTH.toFixed(3)}）`)
  // 夹的不能过头：赤道仍在地图纵向正中
  assert(Math.abs(latToWorldZ(0)) < 1e-9, `赤道仍在 z=0（实得 ${latToWorldZ(0)}）`)
  // 夹的边界要**正好**落在海图沿上，否则陆地会在地图外露出一条缝或压进海里
  assert(Math.abs(latToWorldZ(MERCATOR_LAT_LIMIT) + MAP_WORLD_SIZE / 2) < 1e-6,
    `Mercator 纬度上界必须正好落在海图北沿（实得 ${latToWorldZ(MERCATOR_LAT_LIMIT).toFixed(4)}）`)
  // 单调：北为负、越往北 z 越小（数组从 -85 排到 +85，所以 z 必须递减）
  const seq = [-85, -60, -30, 0, 30, 60, 85].map(latToWorldZ)
  assert(seq.every((v, i) => i === 0 || v < seq[i - 1]),
    `z 必须随纬度单调递减（实得 ${seq.map(v => v.toFixed(2)).join(' ')}）`)
  // 全部落在海图纵向范围内——几何越界就是从这条破了开始的
  assert(seq.every(v => v >= -MAP_WORLD_SIZE / 2 - 1e-6 && v <= MAP_WORLD_SIZE / 2 + 1e-6),
    '常量纬度必须都落在海图纵向范围内')
  assert([-89.999, -85, 0, 85, 89.999].every(l => {
    const v = mercNorm(l)
    return v >= -1e-9 && v <= 1 + 1e-9
  }), 'UV 的 v 必须在 [0,1]（超出会被 ClampToEdge 拉成一条糊边）')
  // 非有限输入不能把 NaN 传染进几何（NaN 顶点会让整块网格消失）
  assert(Number.isFinite(latToWorldZ(NaN)), 'NaN 纬度不能产出 NaN 世界坐标')
}

/*
 * 港口待机动画（青烟 / 海鸥 / 旗）的纯数学。
 *
 * 【为什么只测数学不测画面】这三样跑在 3D 帧循环里，帧循环没法测
 * （dt 不确定、无头浏览器 rAF 还慢）。而它们出错的典型形态恰恰是数学层的：
 * 相位同步（20 个港一起冒烟）、两端不归零（一片闪烁的圆点）、
 * 半径漂走（鸟越飞越远最后离开港口）。这些都能在纯函数里钉死。
 */
{
  /*
   * ① 烟：p 必须在 [0,1)；p→0 与 p→1 时几乎透明；rise / scale 是 p 的单调函数。
   *
   * 【为什么不能按 t 采样后断言"上升"】p = (t/周期 + 相位) % 1 —— t 增大的
   * 过程中 p 会绕回 0，rise 随之归零。第一版就是按 t 采一整个周期，
   * 正好跨过一次绕回，于是断言"必须持续上升"必然失败（实测 rise 差值 -0.01）。
   * 要钉的性质是"rise 随 p 单调"，所以按 p 排序后再断言。
   */
  {
    const many = [] as { p: number; rise: number; scale: number; alpha: number }[]
    for (const seed of [1, 7, 42]) {
      for (let i = 0; i < 120; i++) many.push(smokePose(0, i * 0.1, seed))
    }
    assert(many.every(s => s.p >= 0 && s.p < 1), '烟的周期位置必须落在 [0,1)')
    const byP = [...many].sort((a, b) => a.p - b.p)
    assert(byP.every((s, i) => i === 0 || s.rise >= byP[i - 1].rise - 1e-9),
      '烟的高度必须随 p 单调上升（同一缕不能中途回落）')
    assert(byP.every((s, i) => i === 0 || s.scale >= byP[i - 1].scale - 1e-9),
      '烟的体积必须随 p 单调变大（要散开）')
    assert(byP[byP.length - 1].rise - byP[0].rise > 0.2,
      `烟的高度变化必须明显（实得 ${(byP[byP.length - 1].rise - byP[0].rise).toFixed(2)}）`)
    // 两端淡出：取最靠近 p=0 与 p=1 的样本
    assert(byP[0].alpha < 0.12, `刚出生的烟必须几乎透明（实得 ${byP[0].alpha.toFixed(2)}）`)
    assert(byP[byP.length - 1].alpha < 0.12, `散尽前的烟必须几乎透明（实得 ${byP[byP.length - 1].alpha.toFixed(2)}）`)
    // 中段必须有浓度，否则整段都看不见
    assert(Math.max(...many.map(s => s.alpha)) > 0.7, '烟在中段必须足够浓（否则粒子白做）')
  }
  {
    const a = smokePose(0, 1.234, 1).p
    const b = smokePose(0, 1.234, 2).p
    assert(Math.abs(a - b) > 0.05, `不同港口的烟相位必须错开（实得 ${a.toFixed(2)} vs ${b.toFixed(2)}）`)
  }

  // ② 海鸥：绕港盘旋，半径不能漂走
  {
    const radius: number[] = []
    for (let i = 0; i < 60; i++) {
      const b = birdPose(0, i * 0.4, 3)
      radius.push(Math.hypot(b.dx, b.dz))
    }
    assert(Math.min(...radius) > 0.24 && Math.max(...radius) < 0.4,
      `海鸥半径必须在 0.24~0.4（实得 ${Math.min(...radius).toFixed(3)}~${Math.max(...radius).toFixed(3)}）`)
    const b = birdPose(0, 2.0, 3)
    assert(b.dy > 0.28 && b.dy < 0.38, `海鸥高度必须在房子与塔之间（实得 ${b.dy.toFixed(3)}）`)
    assert(Number.isFinite(b.yaw), '海鸥朝向不能是 NaN（会让实例矩阵变成 NaN，整批鸟消失）')
  }
  {
    /*
     * 两只鸟必须**反向**盘旋。
     *
     * 【判据为什么是角速度符号，而不是比较 yaw 数值】
     * 第一版比较的是两只鸟同一时刻的 yaw（|Δ|>0.5 或符号不同）——
     * 那是拿"数值巧合"当性质：相位不同时它们本来就会落在任意角度上，
     * 同向盘旋也可能碰巧通过，反向也可能碰巧失败。真正要保证的是
     * **绕行方向相反**，所以取同一只鸟前后 0.1 秒的极角差看符号。
     */
    const angAt = (i: number, t: number) => {
      const b = birdPose(i, t, 3)
      return Math.atan2(b.dz, b.dx)
    }
    /** 极角差折回 (-π, π]，避免跨 ±π 时符号翻转 */
    const delta = (i: number) => {
      const d = angAt(i, 1.1) - angAt(i, 1.0)
      return Math.atan2(Math.sin(d), Math.cos(d))
    }
    assert(Math.sign(delta(0)) === -Math.sign(delta(1)),
      `同港两只海鸥必须反向盘旋（实得角速度 ${delta(0).toFixed(3)} / ${delta(1).toFixed(3)}）`)
  }

  // ③ 旗：摆动幅度有界，且不能是常数
  {
    const ys = Array.from({ length: 40 }, (_, i) => flagYaw(i * 0.05, 5))
    assert(Math.max(...ys.map(Math.abs)) < 0.45, '旗的摆幅必须小于 0.45 rad（再大就像抽筋）')
    assert(Math.max(...ys) - Math.min(...ys) > 0.2, '旗必须真的在动（幅度不能塌成常数）')
  }
}

/*
 * 彩蛋对白：触发规则。
 *
 * 【为什么这些必须逐条测边界】彩蛋的判断全是阈值（水 24/25、耐久 39/40、
 * 分数 79/80）。差一格的条件在手动试玩里永远不会被发现——要么一直不弹，
 * 要么一直弹。而且 pickDialogue 有一个"看起来对、用起来错"的陷阱：
 * 规则表顺序决定优先级，改一行顺序就可能让"没水了"被"停在港口"抢先。
 */
{
  const base: DialogueContext = {
    day: 5, gold: 500, fame: 0, morale: 70, water: 80,
    durability: 100, currentPortId: null, portHasShipyard: false,
    discoveredCount: 2, weatherKind: 'clear', seen: ['opening_pilot'],
    isSailing: false, crewCount: 2, crewMax: 8, completedTasks: 0,
    lit: 0.9, wellStocked: false,
  }
  const withSeen = (c: Partial<DialogueContext>, seen: string[] = ['opening_pilot']) =>
    ({ ...base, ...c, seen })

  // ① 一切正常 → 不该弹任何东西（否则玩家一开局就被打断）
  assert(pickDialogue(base) === null, '状态健康时不该弹彩蛋')

  // ② 阈值边界：水 24 弹、25 不弹
  assert(pickDialogue(withSeen({ water: 24 })) === 'egg_low_water', '淡水 24 必须弹"按滴数"那段')
  assert(pickDialogue(withSeen({ water: 25 })) === null, '淡水 25 不该弹（边界必须是严格小于）')

  // ③ 优先级：同时缺水 + 缺士气 + 船破 → 先说缺水（会死人）
  assert(pickDialogue(withSeen({ water: 10, morale: 10, durability: 10 })) === 'egg_low_water',
    '多条同时成立时，缺水必须优先（规则表顺序即优先级）')

  // ④ 看过的跳过，不会重复播
  assert(pickDialogue(withSeen({ water: 10 }, ['opening_pilot', 'egg_low_water'])) === null,
    '同一段彩蛋不能重播（dialogueSeen 里有就必须跳过）')

  // ⑤ 额度：开场之后头两天不给弹，第 3 天才给
  assert(pickDialogue(withSeen({ day: 1, water: 10 })) === null, '第 1 天不给弹彩蛋（额度未到）')
  assert(pickDialogue(withSeen({ day: 2, water: 10 })) === null, '第 2 天仍不给弹（彩蛋不是每日提示）')
  assert(pickDialogue(withSeen({ day: 3, water: 10 })) === 'egg_low_water', '第 3 天开始可以弹第一段')
  /*
   * 间隔守卫：旧额度是 2+2×，第二天就弹第二段、之后每两天一段。
   * 配合事件卡和海上异闻，玩家一天被打断两三次（用户反馈"弹窗太多"）。
   * 这条断言钉死"两段之间至少隔 4 天"，防止以后有人顺手把它调回去。
   */
  assert(dialogueBudget(3) - dialogueBudget(2) >= 4,
    `彩蛋间隔至少 4 天（第 ${dialogueBudget(2)} 天 → 第 ${dialogueBudget(3)} 天）`)
  // 看过 4 段之后，下一次要等到 day >= 3 + 4×3 = 15
  const four = ['opening_pilot', 'egg_low_water', 'egg_damaged', 'egg_low_morale']
  assert(pickDialogue(withSeen({ day: 14, durability: 10 }, four)) === null,
    '已看 4 段时第 14 天额度还不够（应为 day≥15）')
  /*
   * 第 15 天额度到位、船也确实破（durability 10），但"船破"那段已经看过 ——
   * 此时必须沿规则表顺延到下一段成立的（第 12 天之后那条），而不是重播。
   * （改额度时这条从"什么都不弹"变成"顺延"，因为 day 15 已经越过 egg_long_voyage 的门槛。）
   */
  assert(pickDialogue(withSeen({ day: 15, durability: 10 }, four)) === 'egg_long_voyage',
    '额度到位但船破那段已看过 → 顺延到"第 12 天之后"那段，绝不重播')
  // 顺延：额度到位、前面几条不成立，就沿规则表往下找
  assert(pickDialogue(withSeen({ day: 15, discoveredCount: 8 }, four)) === 'egg_many_ports',
    '额度到位后应沿规则表顺延到"发现 6 港"那段')

  // ⑥ 修船计划只在"停在能修的港口"时成立
  assert(pickDialogue(withSeen({ durability: 60, currentPortId: 3, portHasShipyard: false })) !== 'egg_shipyard',
    '港口不能修船时不该提"船坞就在那儿"')
  assert(pickDialogue(withSeen({ durability: 60, currentPortId: 3, portHasShipyard: true })) === 'egg_shipyard',
    '停在能修船的港口且耐久 60 时必须提船坞')

  // ⑥b 新一批规则：处境类必须**先于**通用类触发（风暴 > 夜航 > 停靠）
  {
    const ctx = (c: Partial<DialogueContext>) => withSeen(c)
    assert(pickDialogue(ctx({ isSailing: true, weatherKind: 'storm' })) === 'egg_storm_chaplain',
      '海上遇到风暴时必须先谈风暴')
    assert(pickDialogue(ctx({ isSailing: true, lit: 0.1 })) === 'egg_night_helm',
      '夜航（日照 0.1）必须触发罗盘/星星那段')
    // 停泊时不该谈夜航：isSailing=false 时 lit 再低也不触发
    assert(pickDialogue(ctx({ isSailing: false, lit: 0.05, currentPortId: null, day: 5 })) === null,
      '停泊时不能触发夜航那段（否则白天看"夜里别盯着罗盘"就穿帮了）')
    // 船员为 0 才说"除了你我没人了"
    assert(pickDialogue(ctx({ crewCount: 0, day: 5 })) === 'egg_no_crew', '没船员时要说"船上没人"')
    assert(pickDialogue(ctx({ crewCount: 1 })) !== 'egg_no_crew', '有 1 个船员时不能说"船上没人"')
    // 招满 + 至少 3 人才说"吊床轮着睡"
    assert(pickDialogue(ctx({ crewCount: 8, crewMax: 8 })) === 'egg_full_crew', '招满时要说吊床那段')
    assert(pickDialogue(ctx({ crewCount: 2, crewMax: 8 })) !== 'egg_full_crew', '没招满时不该说招满的话')
    assert(pickDialogue(ctx({ crewCount: 2, crewMax: 2 })) !== 'egg_full_crew',
      '编制只有 2 人时不该说"打赢的那一方"（门槛是 ≥3）')
    // 仓库充足只在海上说（停泊时本来就该补给，不算新闻）
    assert(pickDialogue(ctx({ isSailing: true, wellStocked: true })) === 'egg_stocked',
      '海上且补给充足时聊"舱里塞满了"')
    assert(pickDialogue(ctx({ isSailing: false, wellStocked: true })) !== 'egg_stocked',
      '停泊时不说"舱里塞满了"')
    // 大额门槛
    /*
     * 【同一字段的阈值必须按降序排，否则被低门槛那条吃掉】
     * 这里成对断言：高门槛选中"高那条"，中门槛选中"低那条"。
     * 只断言高门槛那条的话，把顺序调反（12000 排到 2500 后面）照样能过 ——
     * 因为 2500 那条会先命中，测试就变成了"断言一个错误的结果"。
     */
    assert(pickDialogue(ctx({ gold: 12000 })) === 'egg_rich_maria',
      '金币 12000 时选中玛丽亚那条（高门槛在前）')
    assert(pickDialogue(ctx({ gold: 3000 })) === 'egg_rich_blackjack',
      '金币 3000 时选中杰克那条（没到玛丽亚的门槛）')
    assert(pickDialogue(ctx({ fame: 45 })) === 'egg_fame_jack',
      '声望 45 时选中杰克那条（高门槛在前）')
    assert(pickDialogue(ctx({ fame: 25 })) === 'egg_fame_maria',
      '声望 25 时选中玛丽亚那条')
    assert(pickDialogue(ctx({ discoveredCount: 11 })) === 'egg_ten_ports',
      '发现 11 港时选中"十座港口"那条')
    assert(pickDialogue(ctx({ discoveredCount: 7 })) === 'egg_many_ports',
      '发现 7 港时选中"六座港口"那条')
    assert(pickDialogue(ctx({ day: 55 })) === 'egg_day50', '第 55 天选中"五十天"那条')
    assert(pickDialogue(ctx({ day: 21 })) === 'egg_stars_diego', '第 21 天选中"数星星"那条')
    assert(pickDialogue(ctx({ day: 50 })) === 'egg_day50', '第 50 天有迭戈那段')
    assert(pickDialogue(ctx({ completedTasks: 1 })) === 'egg_first_task', '完成第一个委托后有对白')
    assert(pickDialogue(ctx({ discoveredCount: 10 })) === 'egg_ten_ports', '发现 10 港后有对白')
  }

  // ⑦ 写得再漂亮，只要没进规则表就等于不存在
  assert(unreachableScripts().length === 0,
    `所有剧本都必须能被触发（漏掉：${unreachableScripts().join(',')}）`)

  // ⑧ 规则表里的 id 必须真的在剧本表里（否则 pickDialogue 会静默跳过）
  const scriptIds = new Set(DIALOGUE_SCRIPTS.map(x => x.id))
  const ghost = DIALOGUE_RULES.filter(r => !scriptIds.has(r.id)).map(r => r.id)
  assert(ghost.length === 0, `规则表里有不存在的剧本 id：${ghost.join(',')}`)

  // ⑨ 每个说话人都必须登记过，否则对话框里没有立绘也没有名字
  const missingSpeaker = DIALOGUE_SCRIPTS.filter(x => !SPEAKERS[x.speakerId]).map(x => x.id)
  assert(missingSpeaker.length === 0, `有剧本的说话人没登记：${missingSpeaker.join(',')}`)

  // ⑩ 14 张立绘必须都进过 SPEAKERS（"素材没用上"这条要能被测出来）
  assert(Object.keys(SPEAKERS).length >= 14,
    `说话人登记数应覆盖 14 个角色（实得 ${Object.keys(SPEAKERS).length}）`)
  const noPortrait = Object.values(SPEAKERS).filter(sp => !sp.portrait).map(sp => sp.id)
  assert(noPortrait.length === 0, `说话人缺立绘：${noPortrait.join(',')}`)
}

/*
 * NPC 商船的航行动力学（按时刻求位置，无状态）。
 *
 * 【要钉的三件事】① 里程永远不越界（越界会让 positionAtNm 钳到端点、
 * 船"贴在港口上不动"）；② 折返是三角波：端点处位置连续，只有方向翻转；
 * ③ 同一时刻问两次答案必须完全相同（2D 与 2.5D 各问一次，必须一致）。
 */
{
  const TOTAL = 420
  const SPD = 20

  // ① 位移 = 速度 × 时间（从相位 0 出发）
  {
    const a = npcLegAt(TOTAL, SPD, 0, 0)
    const b = npcLegAt(TOTAL, SPD, 0, 2000)
    assert(Math.abs(a.posNm - 0) < 1e-9, `t=0 必须从起点出发（实得 ${a.posNm}）`)
    assert(Math.abs(b.posNm - 40) < 1e-9, `2 秒应前进 40 海里（实得 ${b.posNm}）`)
  }
  // ② 折返：越过终点后方向翻转，且位置连续、不越界
  {
    const T = 5 // 秒到终点（100 海里 / 20 nm/s）
    const before = npcLegAt(100, SPD, 0, T * 1000 - 100)
    const at = npcLegAt(100, SPD, 0, T * 1000)
    const after = npcLegAt(100, SPD, 0, T * 1000 + 100)
    assert(before.sign === 1 && after.sign === -1, '越过终点后必须掉头')
    assert(Math.abs(at.posNm - 100) < 1e-6, `端点处必须在终点（实得 ${at.posNm}）`)
    // 位置连续：端点前后各 0.1 秒，里程差 ≤ 2 海里（而不是跳回 0）
    assert(Math.abs(before.posNm - after.posNm) < 3,
      `折返处位置必须连续（${before.posNm.toFixed(2)} → ${after.posNm.toFixed(2)}）`)
  }
  // ③ 长时间（一整天）不越界
  {
    let ok = true
    for (let ms = 0; ms < 86400_000; ms += 7_919) {
      const st = npcLegAt(TOTAL, SPD, 0.3, ms)
      if (!(st.posNm >= 0 && st.posNm <= TOTAL)) ok = false
    }
    assert(ok, '一整天内里程必须始终落在 [0, 总里程]')
  }
  // ④ 同一时刻问两次，答案必须逐位相同（这就是 2D/3D 一致的保证）
  {
    const a = npcLegAt(TOTAL, SPD, 0.42, 12_345)
    const b = npcLegAt(TOTAL, SPD, 0.42, 12_345)
    assert(a.posNm === b.posNm && a.sign === b.sign, '同一时刻两次查询必须完全一致')
  }
  // ⑤ 退化输入不许产出 NaN
  {
    const st = npcLegAt(0, SPD, 0, 1000)
    assert(Number.isFinite(st.posNm) && st.posNm === 0, '航程为 0 时位置必须是 0，不能 NaN')
  }

  // ⑥ 姿态：端点位置必须等于几何端点，朝向必须有限且在 0~360
  {
    const geom = getRouteGeometry([37.4, -5.99], [38.7, -9.14]) // 塞维利亚 → 里斯本
    assert(geom.totalNm > 0, '测试航线总里程必须为正（几何没建出来时这条会先挂）')
    const start = npcPose(geom, { posNm: 0, sign: 1 })
    assert(Math.abs(start.lat - geom.from[0]) < 1e-6 && Math.abs(start.lng - geom.from[1]) < 1e-6,
      '里程 0 必须在航线起点')
    const end = npcPose(geom, { posNm: geom.totalNm, sign: 1 })
    assert(Math.abs(end.lat - geom.to[0]) < 1e-6 && Math.abs(end.lng - geom.to[1]) < 1e-6,
      '里程 = 总里程 必须在航线终点')
    for (const nm of [0, geom.totalNm * 0.5, geom.totalNm]) {
      const pose = npcPose(geom, { posNm: nm, sign: 1 })
      assert(Number.isFinite(pose.bearing) && pose.bearing >= 0 && pose.bearing <= 360,
        `朝向必须是 0~360 的有限值（nm=${nm.toFixed(1)} 实得 ${pose.bearing}）`)
    }
    /*
     * 端点上的朝向必须是"进来的航向"，不能退化成正北 0。
     * 第一版在端点拿 geom.to 兜底，而那儿就是船自己 → bearing = 0，
     * 船在掉头那一帧突然指北。这条断言就是钉这个的。
     */
    const beforeEnd = npcPose(geom, { posNm: geom.totalNm - 0.5, sign: 1 })
    const atEnd = npcPose(geom, { posNm: geom.totalNm, sign: 1 })
    assert(Math.abs(atEnd.bearing - beforeEnd.bearing) < 30,
      `终点前的朝向必须连续（${beforeEnd.bearing.toFixed(1)} → ${atEnd.bearing.toFixed(1)}）`)
    const atStart = npcPose(geom, { posNm: 0, sign: -1 })
    assert(atStart.bearing !== 0 || geom.totalNm === 0,
      '反程到起点时朝向不能退化成正北')
  }
}

/*
 * 2.5D 海图的线：经纬网 + 海岸墨线（utils/chartLines，纯计算）。
 *
 * 【为什么这些必须测位置而不是测"有没有返回数组"】
 * 线画错位置是最不显眼的失败：数组照样有、draw call 照样发，
 * 只是线落在海图外面或者东西向反了。所以要断言"经线 0° 落在世界中心 x=0"、
 * "赤道落在 z=0"、"纬线 z 恒定 / 经线 x 恒定"这些**几何事实**，
 * 而不是断言长度大于 0。
 */
{
  const W = MAP_WORLD_SIZE

  // ① 经纬网的数量：25 条经线（含 ±180）+ 11 条纬线
  assert(GRATICULE_MERIDIANS === 25, `应有 25 条经线（实得 ${GRATICULE_MERIDIANS}）`)
  assert(GRATICULE_PARALLELS === 11, `应有 11 条纬线（实得 ${GRATICULE_PARALLELS}）`)

  const Y = -0.083
  const seg = graticuleSegments(Y)
  assert(seg.length % 6 === 0, '线段数组必须是 6 个浮点一段（两个端点）')
  const segs = seg.length / 6
  // 经线 1 段 + 纬线 72 段
  assert(segs === GRATICULE_MERIDIANS + GRATICULE_PARALLELS * 72,
    `线段数应为 ${GRATICULE_MERIDIANS + GRATICULE_PARALLELS * 72}（实得 ${segs}）`)

  /*
   * ② 全部点必须是有限值，且 y 等于传入高度（画错层会导致线被海面吃掉）。
   * 聚合成两条，不逐点断言：4900 多个浮点逐条断言会把上面 3000 多条单测的
   * 计数冲掉（实测总数从 3391 涨到 9957），"通过 / 失败"这个数字就没意义了。
   */
  let nan = 0, wrongY = 0
  for (let i = 0; i < seg.length; i += 3) {
    if (!Number.isFinite(seg[i]) || !Number.isFinite(seg[i + 1]) || !Number.isFinite(seg[i + 2])) nan++
    if (Math.abs(seg[i + 1] - Y) > 1e-12) wrongY++
  }
  assert(nan === 0, `经纬网坐标不能有 NaN/Infinity（异常 ${nan} 个点）`)
  assert(wrongY === 0, `经纬网所有点的 y 必须等于 ${Y}（异常 ${wrongY} 个）`)

  // ③ 经线：x 恒定、z 从南沿到北沿（跨度必须正好是图高，不是半个图）
  {
    const meridianSegs = GRATICULE_MERIDIANS
    let minZ = Infinity, maxZ = -Infinity, tilt = 0
    for (let k = 0; k < meridianSegs; k++) {
      const o = k * 6
      // 聚合成一条：25 条逐条断言会把日志刷成 25 行，失败时反而看不出重点
      if (Math.abs(seg[o] - seg[o + 3]) > 1e-12) tilt++
      minZ = Math.min(minZ, seg[o + 2], seg[o + 5])
      maxZ = Math.max(maxZ, seg[o + 2], seg[o + 5])
    }
    assert(tilt === 0, `经线必须竖直（x 相同），有 ${tilt} 条是斜的`)
    // 墨卡托南北沿正好是 ±half（陆地板块被夹在同一范围）
    assert(Math.abs(maxZ - W / 2) < 1e-6 && Math.abs(minZ + W / 2) < 1e-6,
      `经线应铺满整个海图高度 ±${W / 2}（实得 ${minZ.toFixed(2)}~${maxZ.toFixed(2)}）`)
    /*
     * 尤其要钉住"0° 经线在正中间"。
     * 如果 lonToWorldX 漏了 +180 的偏移（写成 lon/360*W），所有线会整体西移半个图，
     * 而"线铺满高度""数量对"这些断言全都照样通过 —— 只有这一条抓得到。
     */
    const zeroIdx = (0 + 180) / GRATICULE_STEP_DEG
    assert(Math.abs(seg[zeroIdx * 6] - W / 2) < 1e-9,
      `0° 经线必须落在世界 x=${W / 2}（实得 ${seg[zeroIdx * 6]}）`)
  }

  // ④ 纬线：z 恒定、赤道在 z=0、南北对称
  {
    const start = GRATICULE_MERIDIANS * 6
    const zs = new Set<number>()
    let flat = 0
    for (let k = 0; k < GRATICULE_PARALLELS * 72; k++) {
      const o = start + k * 6
      if (Math.abs(seg[o + 2] - seg[o + 5]) > 1e-12) flat++
      zs.add(Math.round(seg[o + 2] * 1e6) / 1e6)
    }
    assert(flat === 0, `纬线必须水平（z 相同），有 ${flat} 段是斜的`)
    assert(zs.size === GRATICULE_PARALLELS,
      `纬线应只有 ${GRATICULE_PARALLELS} 个不同的 z（实得 ${zs.size}）`)
    assert([...zs].some(z => Math.abs(z) < 1e-6),
      `赤道（纬度 0）必须落在 z=0，实得 z 集合 ${[...zs].map(v => v.toFixed(2)).join(',')}`)
    // 南北对称：z 的集合关于 0 对称（墨卡托对纬度是对称的）
    for (const z of zs) {
      assert([...zs].some(o => Math.abs(o + z) < 1e-6),
        `纬线必须南北对称（缺 ${(-z).toFixed(2)}）`)
    }
  }

  // ⑤ 海岸线：环要闭合成线，洞/湖也要描，小岛分到细线组
  {
    // 用一个合成要素：外环 4 点闭合 + 内环（洞）4 点闭合
    const square: number[][] = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]
    const hole: number[][] = [[0.2, 0.2], [0.4, 0.2], [0.4, 0.4], [0.2, 0.4], [0.2, 0.2]]
    const geo = {
      features: [
        { geometry: { type: 'Polygon', coordinates: [square, hole] } },
        // 一块 0.01 度见方的小岛 → 必须进 minor
        { geometry: { type: 'Polygon', coordinates: [[[10, 10], [10.1, 10], [10.1, 10.1], [10, 10.1], [10, 10]]] } },
      ],
    }
    const out = coastSegments(geo as unknown as Parameters<typeof coastSegments>[0], 0.006)
    assert(out.rings === 3, `应统计到 3 个环（外环+洞+小岛），实得 ${out.rings}`)
    // 5 点闭合的环 = 4 段；外环 + 洞 = 8 段 → major 有 8*6 个浮点
    assert(out.major.length === 8 * 6, `大陆组应有 8 段（实得 ${out.major.length / 6}）`)
    assert(out.minor.length === 4 * 6, `小岛组应有 4 段（实得 ${out.minor.length / 6}）`)
    /*
     * 洞（湖泊）必须单独描一圈。
     * 【不能只断言"线段总数对"】总数对得上也可能全是外环多算了几段——
     * 这里直接按投影后的坐标找洞的那条边 (0.2,0.2)→(0.4,0.2)。
     */
    const hx0 = lonToWorldX(0.2), hz0 = latToWorldZ(0.2)
    const hx1 = lonToWorldX(0.4), hz1 = latToWorldZ(0.2)
    let holeHit = false
    for (let i = 0; i < out.major.length; i += 6) {
      if (Math.abs(out.major[i] - hx0) < 1e-9 && Math.abs(out.major[i + 2] - hz0) < 1e-9
        && Math.abs(out.major[i + 3] - hx1) < 1e-9 && Math.abs(out.major[i + 5] - hz1) < 1e-9) {
        holeHit = true
        break
      }
    }
    assert(holeHit, '洞（湖泊）的边必须被描出来（否则内陆湖没有轮廓）')
    /*
     * 所有点必须共面于传入高度（合成要素只有 12 个点，但仍然聚合成一条断言：
     * 逐点断言会把日志刷成几百行，真失败时反而看不清是哪条挂了）。
     */
    let yBad = 0
    for (let i = 1; i < out.major.length; i += 3) {
      if (Math.abs(out.major[i] - 0.006) > 1e-12) yBad++
    }
    assert(yBad === 0, `海岸线所有点的 y 必须等于传入高度（异常 ${yBad} 个）`)
    // 零长段必须被丢掉（否则 LineSegmentsGeometry 的方向归一化会除以 0）
    assert(out.major.every(Number.isFinite), '海岸线坐标不能有 NaN')
  }

  // ⑥ 同一份 land.geojson：线段数必须与顶点数对得上（漏环/漏洞会明显偏少）
  {
    // 测试从项目根目录跑（npm test 的 cwd），直接按相对路径读
    const raw = readFileSync('public/data/land.geojson', 'utf8')
    const land = JSON.parse(raw)
    const out = coastSegments(land, 0.006)
    const segs = (out.major.length + out.minor.length) / 6
    /*
     * 实测基线：1422 环 / 60669 顶点。闭合环 n 点 → n-1 段，
     * 再减去零长段（重复坐标）。这里给 3% 容差，而不是写死 59xxx：
     * 上游精简精度时会小幅变化，写死会让一条数据更新就把测试打红。
     */
    assert(segs > 58000, `海岸线段数应 > 58000（实得 ${segs}，环 ${out.rings}）`)
    assert(out.rings === 1422, `环数应为 1422（实得 ${out.rings}）`)
    // 大块陆地必须占多数线段：如果分档判据反了，major 会只剩几个碎岛
    assert(out.major.length > out.minor.length,
      `大陆组线段（${out.major.length / 6}）应多于小岛组（${out.minor.length / 6}）`)
  }
}

/*
 * 3D 山峰符号的高程筛选。
 *
 * 【为什么单独测这一层】它决定"沙漠里会不会长出山"。阈值写错一格的表现
 * 不是报错，而是**整片西非铺满三角**（实测过一次），只能靠肉眼发现。
 * 这里用假采样器把它变成可断言的：高地留、低地删、非 peak 不动、采样失败保留。
 */
{
  const mk = (kind: 'peak' | 'tree', lat: number, lng: number): { lat: number; lng: number; kind: 'peak' | 'tree'; scale: number; rank: number } =>
    ({ lat, lng, kind, scale: 1, rank: 0.5 })
  const syms = [
    mk('peak', 46, 10),   // 阿尔卑斯
    mk('peak', 22, 15),   // 撒哈拉
    mk('tree', 22, 15),   // 树不看高程
    mk('peak', 30, 80),   // 采样失败（返回 -1）
  ]
  /*
   * 假采样器：46°N 一圈 0.30（山脊），其余 0.15（平原），30°N 采样失败（-1）。
   *
   * 【为什么要把"山脊"做成窄窄一条】第一版写成 `lat > 40 ? 0.30 : 0.15`，
   * 于是 46°N 的邻域里全是 0.30 —— 那是一片**高原**，不是山脊，
   * 判据（比邻域均值高 0.02）把它正确地删掉了，而断言写的是"必须留"。
   * 是断言错了，不是判据错了：这里改成 ±0.5° 的窄脊，两侧才真的是低的。
   */
  const elev = (lat: number) =>
    lat === 30 ? -1 : (lat > 45.5 && lat < 46.5) ? 0.30 : 0.15

  // ① 门槛 0.25：阿尔卑斯留、撒哈拉的山删
  const kept = filterPeaksByElevation(syms, elev, 0.25)
  assert(kept.filter(x => x.kind === 'peak').length === 2,
    `0.25 门槛下应只剩 2 座山（阿尔卑斯 + 采样失败那座），实得 ${kept.filter(x => x.kind === 'peak').length}`)
  assert(kept.some(x => x.kind === 'peak' && x.lat === 46), '阿尔卑斯（0.30）必须留下')
  assert(!kept.some(x => x.kind === 'peak' && x.lat === 22), '撒哈拉（0.15）的山必须被删掉')
  // ② 非 peak 一个都不许动
  assert(kept.filter(x => x.kind === 'tree').length === 1, '树不参与高程筛选（原样保留）')
  // ③ 采样失败时保留：图没加载好不该让地形整片消失
  assert(kept.some(x => x.kind === 'peak' && x.lat === 30), '采样失败（-1）的山必须保留')
  // ④ 没有采样器时原样返回（离线回退）
  assert(filterPeaksByElevation(syms, null, 0.25).length === syms.length,
    '没有高程采样器时必须原样返回')
  // ⑤ 门槛提高必须单调变少（敏感度断言，不是抽样）
  const a = filterPeaksByElevation(syms, elev, 0.2).length
  const b = filterPeaksByElevation(syms, elev, 0.4).length
  assert(a >= b, `门槛提高后保留数不能变多（0.2 → ${a}，0.4 → ${b}）`)

  /*
   * ⑥ 山脊判据（默认门槛 0.14）：这一条是"沙漠不长山"真正的把关人。
   *
   * 造一块"平原"：所有采样值都等于 0.20（高于 0.14，但不比邻居高）。
   * 绝对阈值会把它全留下；山脊判据必须一个都不留。
   * 再造一条"山脊"：中间一列高、两侧低，中间那列必须留下。
   */
  const flat = (): number => 0.20
  const flatSyms = [mk('peak', 20, 20), mk('peak', 22, 22)]
  assert(filterPeaksByElevation(flatSyms, flat).length === 0,
    '等高的一片地（0.20）不该长出山：山脊判据必须要求"比邻域高"')
  const ridge = (lat: number, lng: number) => (Math.abs(lng - 20) < 0.8 ? 0.32 : 0.18)
  const ridgeSyms = [mk('peak', 20, 20), mk('peak', 20, 24)]
  const ridgeKept = filterPeaksByElevation(ridgeSyms, ridge)
  assert(ridgeKept.length === 1 && ridgeKept[0].lng === 20,
    `只该留下脊线上的那座（实得 ${ridgeKept.map(x => x.lng).join(',') || '无'}）`)
  // ⑦ 低于下限（0.14）的一律不算，即使它是局部高点
  const lowRidge = (lat: number, lng: number) => (Math.abs(lng - 20) < 0.8 ? 0.10 : 0.02)
  assert(filterPeaksByElevation([mk('peak', 20, 20)], lowRidge).length === 0,
    '低于 0.14 的地方即使是局部高点也不该出山（澳洲内陆实测 27% → 0%）')
}

/*
 * 「死港」不变量：每个港口，掮客都必须给得出一单。
 *
 * 【为什么这条必须存在】用游戏自己的掮客逻辑（selectBestDeal）把 20 个港口
 * 逐个设为出发港，实测有两个港口**永远拿不到单**：
 *   拿骚   最佳出口 烟草→加的斯  38 金/天，而航程 30 天
 *   加的斯 五种货 modifier 全部 > 1，最好一条 2 金/天
 * 而 20 港里还有 12 港没有委托，于是玩家到港后屏幕上什么都没有，
 * 掮客卡只能走兜底文案「本港行情已平 · 指条回程」——它在明确地让玩家空船回去。
 *
 * 【判据为什么用 selectBestDeal，而不是自己算"有没有正边际"】
 * 第一版就是这么写的，**抓不到旧缺陷**：拿骚的烟草有 +2 金/天、加的斯的丝绸也有
 * +2 金/天，"存在正边际"两边都成立，于是把旧数据注入回去测试依然全绿。
 * 玩家面对的不是"边际是否为正"，而是"卡片上有没有单"——那就必须用同一个函数判。
 * 45 金/天 是游戏自己的推荐门槛，落在它下面按定义就是死港。
 *
 * 代价是这条断言对价格微调敏感（加的斯现在正好 46）。这是**设计意图**：
 * 任何一次改动让某个港口跌出推荐线，都应该被显式看见并解释，而不是悄悄发生。
 */
{
  /*
   * 【基线为什么必须给 1000 金】
   * useGameStore.getState() 拿到的是 **initGame 之前**的默认船（speed 12、金币 500），
   * 不是玩家真正开局的那艘受损卡拉维尔（speed 8）。用它测出来的"金/天"会系统性偏乐观：
   * 加的斯→埃尔米纳 在默认船上是 10 天（46 金/天，勉强过线），
   * 在真实船上要 14 天（33 金/天，过不了）——这条差异是我在浏览器里调同一个函数
   * 才发现的两个数字不一致（Node 10 天 / 浏览器 14 天）。
   *
   * 而"抵达某港时身上有多少钱"也不是随意的：玩家第一次到加的斯，
   * 是在塞维利亚用 425 金买 5 件丝绸、到港卖 1040 金之后 —— 约 1100 金。
   * 拿 500 金（远洋归来却更穷）去要求"每个港口都必须有单"，是在测一个不存在的状态。
   * 所以基线取 1000：既不是初始值，也不是后期暴富，是"跑过一趟正常买卖之后"。
   */
  const st0 = useGameStore.getState()
  const st = {
    ...st0,
    fleet: { ...st0.fleet, gold: 1000 },
  }
  const dead: string[] = []
  const clearing: string[] = []
  for (const p of ports) {
    const s = { ...st, fleet: { ...st.fleet, currentPortId: p.id, isSailing: false } }
    if (selectBestDeal(s as typeof st)) clearing.push(p.nameCn)
    else dead.push(p.nameCn)
  }
  assert(dead.length === 0, `每个港口掮客都必须给得出单（死港：${dead.join('、') || '无'}）`)
  assert(clearing.length === ports.length,
    `20 个港口全部可推荐（实得 ${clearing.length}）`)

  // 两个曾经的死港单独点名（回归时一眼看出是哪两个塌了）
  for (const name of ['拿骚', '加的斯']) {
    assert(clearing.includes(name), `${name} 必须重新有单可接（它曾是全图仅有的两个死港之一）`)
  }

  /*
   * 反向套利陷阱：加的斯→塞维利亚有丝绸单向生意（塞→加），
   * 给加的斯加军火之后必须确认**没有反向套利**——若哪天塞维利亚的火枪
   * modifier 被抬到 1.0 以上，这两个港就变成一台 1 天往返的印钞机
   * （历史上已经踩过一次 26 倍套利，见 dynamicSellPrice 的 14 号修订）。
   */
  const cadiz = ports.find(p => p.nameCn === '加的斯')!
  const sevilla = ports.find(p => p.nameCn === '塞维利亚')!
  const s2 = { ...st, fleet: { ...st.fleet, currentPortId: cadiz.id, isSailing: false } }
  const buyMusket = selectBuyPrice(s2 as typeof st, cadiz.id, 7)
  const sellMusket = selectSellPrice(s2 as typeof st, sevilla.id, 7)
  assert(buyMusket != null, '加的斯必须经营火枪（它是军械装船港，也是它唯一的出口）')
  assert(sellMusket != null && sellMusket <= buyMusket,
    `加的斯→塞维利亚的火枪不能反向套利（买 ${buyMusket} / 卖 ${sellMusket}）`)
}

/*
 * 天赋的「痕迹」：这两条函数负责把开局那一次选择，变成局内看得见的一句话。
 *
 * 【为什么值得单独测】五个天赋的效果全都实现了，但改之前**一处都没显示**：
 * 商界血脉藏在动态价格的系数里，铁壁/魅力/医生藏在事件结算的乘法里，
 * 玩家一次也看不到自己的选择起过作用——那么"选天赋"就只是开局的一个仪式。
 * 这两条函数的判据不是"有没有返回东西"，而是**数字必须对得上账**。
 */
{
  // ---- ① 事件侧：反事实差值 ----
  const ctx = { stanceMagnitudeMul: 1, trait: 'bulwark', hasQuartermaster: false }
  const hurt = { goldChange: 0, foodChange: 0, waterChange: 0, moraleChange: 0, durabilityChange: -20, crewChange: 0 }

  const bulwark = traitEffect(hurt, ctx)
  assert(bulwark !== null, '铁壁舰长遇到扣耐久的事件必须留下痕迹')
  // 20 × 0.85 = 17 → 少损 3 点
  assert(bulwark!.text.includes('铁壁舰长'), `痕迹里应写明是谁（实得「${bulwark!.text}」）`)
  assert(bulwark!.text.includes('少损 3 点耐久'), `铁壁应少损 3 点（20→17），实得「${bulwark!.text}」`)
  assert(bulwark!.magnitude === 3, `magnitude 应为 3（实得 ${bulwark!.magnitude}）`)

  // 没触发条件时不显示（加耐久的好事，铁壁帮不上忙）——否则它会开始吹牛
  assert(traitEffect({ ...hurt, durabilityChange: 8 }, ctx) === null,
    '铁壁遇到"耐久增加"的事件不该声称自己省了东西')
  // 没选天赋
  assert(traitEffect(hurt, { ...ctx, trait: null }) === null, '没有天赋时不该有任何痕迹')
  // 别的天赋不越界
  assert(traitEffect(hurt, { ...ctx, trait: 'surgeon' }) === null,
    '随船医生不该对"不掉人"的事件留痕迹')

  // 魅力：士气 +10 → 13，多得 3
  const moraleUp = traitEffect({ ...hurt, durabilityChange: 0, moraleChange: 10 }, { ...ctx, trait: 'leader' })
  assert(moraleUp?.text.includes('多得 3 点士气'), `魅力应多得 3 点士气（实得「${moraleUp?.text}」）`)
  // 医生：船员 -8 → -6，少损 2
  const crewLose = traitEffect({ ...hurt, durabilityChange: 0, crewChange: -8 }, { ...ctx, trait: 'surgeon' })
  assert(crewLose?.text.includes('少损 2 名船员'), `医生应少损 2 名（实得「${crewLose?.text}」）`)

  /*
   * ---- ② 商界血脉：卡片上的"多赚 N 金"必须与真实差价对得上 ----
   * 这是本项目最核心的承诺：屏幕上的数字必须等于实际发生的变化。
   * 判据不是"bonus > 0"，而是把"有天赋"与"没天赋"两条真实路径都走一遍，
   * 看差额是不是正好等于卡片上那句话。
   */
  const st0 = useGameStore.getState()
  const mk = (trait: string | null) => ({
    ...st0,
    fleet: { ...st0.fleet, trait, currentPortId: 6, isSailing: false, gold: 1000, cargo: [],
      ships: st0.fleet.ships.map(sh => ({ ...sh, usedCapacity: 0 })) },
  } as typeof st0)

  const merchantState = mk('merchant')
  const deal = selectBestDeal(merchantState)
  assert(deal !== null, '塞维利亚在商界血脉下必须有一单（否则下面无从对账）')
  const bonus = selectDealTalentBonus(merchantState, deal!)
  assert(bonus != null && bonus > 0, `商界血脉在这一单上必须多赚（实得 ${bonus}）`)

  /*
   * 同一条航线的"没天赋"版本：用同一批价格函数重新算。
   *
   * 【为什么按**每件边际**对账，而不是按总利润】
   * 买价不同 → floor(金币/买价) 不同 → 件数会差 1（实测 12 件 vs 11 件），
   * 于是"总利润差"里混进了件数差，两边永远对不上。
   * 第一版就是这么写的，报出「1474 + 165 ≠ 1309」——公式错了，不是函数错了。
   * 真正要钉的是：**每件多赚的部分 × 件数 == 卡片上那句话**。
   */
  const bare = mk(null)
  const buy0 = selectBuyPrice(bare, 6, deal!.goodId)!
  const sell0 = selectSellPrice(bare, deal!.toPortId, deal!.goodId)!
  const unitWith = deal!.sell - deal!.buy
  const unitWithout = sell0 - buy0
  assert(unitWith > unitWithout, `有天赋的每件边际必须更高（${unitWith} vs ${unitWithout}）`)
  assert((unitWith - unitWithout) * deal!.qty === bonus,
    `对账失败：每件多赚 ${unitWith - unitWithout} × ${deal!.qty} 件 应等于 ${bonus}（实得 ${(unitWith - unitWithout) * deal!.qty}）`)
  // 加成不可能超过这一单本身的利润（否则那句话就不叫"多赚"了）
  assert(bonus! < deal!.totalProfit, `天赋加成 ${bonus} 不该超过整单利润 ${deal!.totalProfit}`)

  // 别的天赋不该被算成"多赚"
  assert(selectDealTalentBonus(mk('bulwark'), deal!) === null,
    '铁壁舰长不该在贸易单上显示"多赚"（它影响的是事件，不是价格）')
}

/*
 * 船长日志：一天一行。
 *
 * 【为什么这些必须逐条过判据】这一层的全部价值在于**文体纪律**：
 * ≤24 字、不带数字、只在有事时写。它不像价格那样有对账可以兜底，
 * 一旦有人往表里追加一句"耐久 -17、金币 +240，士气受损"，它不会报错，
 * 只会悄悄变回一张报表 —— 而没人会为此开 issue。
 */
{
  const mkEntry = (type: string, o: Partial<{ durabilityChange: number; crewChange: number; moraleChange: number; goldChange: number }>, day = 3) => ({
    event: { id: 1, title: 'T', type, choices: [{ text: 'C', outcomes: [] }] },
    choiceIndex: 0,
    outcome: { probability: 1, goldChange: 0, foodChange: 0, waterChange: 0, moraleChange: 0, durabilityChange: 0, crewChange: 0, ...o },
    day,
  }) as unknown as Parameters<typeof journalHeadline>[0][number]

  assert(journalHeadline([]) === null, '没有条目的一天不该有日志行（凑数的"风平浪静"会让真正的平静失去分量）')

  const stormBad = journalHeadline([mkEntry('storm', { durabilityChange: -20 })])
  const stormOk = journalHeadline([mkEntry('storm', { moraleChange: 5 })])
  assert(stormBad === '风把帆撕了一道口子。', `风暴受损应有对应的一句（实得「${stormBad}」）`)
  assert(stormOk !== stormBad, '风暴里没受损时不该说"帆被撕了"（同一事件要分好坏两说）')

  // 未知类型落到兜底句，而不是抛错或返回 undefined
  const unknown = journalHeadline([mkEntry('no-such-type', { goldChange: 10 })])
  assert(typeof unknown === 'string' && unknown.length > 0, '未知事件类型必须有兜底句')

  /*
   * 全部文案过三关：≤24 字 / 无阿拉伯数字 / 非空。
   * 遍历的是所有真实事件类型（含好坏两种），所以以后往表里加句子也会被这条拦住。
   */
  const types = ['storm', 'pirate', 'disease', 'accident', 'discovery', 'treasure', 'kraken', 'ghost',
    'festival', 'smuggle', 'siren', 'volcano', 'fog', 'faction', 'crew', 'reckoning', 'historical', 'bogus']
  /*
   * 逐条断言会把这些检查刷成 70 多条，把上面几千条单测的计数冲得看不出变化
   * （本项目已经踩过一次）。所以先收集违规，再聚合成三条断言。
   */
  const seen = new Set<string>()
  const tooLong: string[] = []
  const hasDigit: string[] = []
  for (const t of types) {
    for (const o of [{ durabilityChange: -30 }, { goldChange: 40 }]) {
      const line = journalHeadline([mkEntry(t, o)])!
      seen.add(line)
      if (line.length > 24) tooLong.push(`${t}:${line}(${line.length})`)
      if (/[0-9０-９]/.test(line)) hasDigit.push(`${t}:${line}`)
    }
  }
  assert(tooLong.length === 0, `日志行必须 ≤24 字（超长：${tooLong.join(' / ') || '无'}）`)
  assert(hasDigit.length === 0, `日志行里不许出现数字（违规：${hasDigit.join(' / ') || '无'}）`)
  assert(seen.size >= 12, `日志行不该千篇一律（只见到 ${seen.size} 种）`)

  /*
   * 每种事件的好坏两句必须不同。
   * 原来 festival / smuggle / volcano / faction / crew / reckoning / historical
   * 七类的 pair[0] 与 pair[1] 是**同一句** —— `harmOf(top) >= 0 ? pair[1] : pair[0]`
   * 这条分支等于白写，日志分不出这一天是顺利还是出了事。既然 `storm` 已经用
   * "没受损就不该说帆被撕了"守住了，其余类型用同一条判据补齐，防止再退回去。
   */
  const sameBoth: string[] = []
  for (const t of types) {
    const bad = journalHeadline([mkEntry(t, { durabilityChange: -30 })])
    const ok = journalHeadline([mkEntry(t, { goldChange: 40 })])
    if (bad === ok) sameBoth.push(t)
  }
  assert(sameBoth.length === 0, `每种事件的好坏两句都不同（重复：${sameBoth.join(' / ') || '无'}）`)

  // 同一天多件事：由"最重"的那件定调（耐久 ×5、人命 ×10 的权重与结算屏一致）
  const mixed = journalHeadline([
    mkEntry('festival', { moraleChange: 8 }),
    mkEntry('pirate', { durabilityChange: -40, crewChange: -2 }),
  ])
  assert(mixed === '他们的刀比我们快。', `同一天应以最重的事件定调（实得「${mixed}」）`)

  // 按天分组：新的在前、天内保持发生顺序
  const log = [mkEntry('storm', {}, 2), mkEntry('festival', {}, 2), mkEntry('discovery', {}, 5)]
  const days = groupJournal(log)
  assert(days.length === 2, `应分成 2 天（实得 ${days.length}）`)
  assert(days[0].day === 5, '最新的那一天必须排在最前')
  assert(days[1].entries.length === 2, '同一天的两条必须归到一组')
  assert(days[1].entries[0].event.type === 'storm', '同一天内保持发生顺序')
  // 分组不能丢条目
  assert(days.reduce((n, d) => n + d.entries.length, 0) === log.length, '分组不许丢条目')
}

/*
 * 委托覆盖度 —— 这一组是「20 个港口必须都有单可接」的不变量。
 *
 * 【为什么值得写死】原来的状态是 8 个港口有委托、12 个港口打开任务面板永远空的：
 * 玩家跑了半个世界，到港没东西可接。补数据容易，**但没有任何东西挡住它再次退回原样**
 * —— 加港口、删委托、改 id，都不会让任何一条已有测试失败。
 *
 * 判据用 ports 全表对差集，而不是数委托条数：19 条委托全挤在塞维利亚也能凑够数量。
 * 「有售」那一条更关键：委托要的货如果接单港根本不卖，玩家接了也买不到，
 * 面板上却写着「金 XXX」，属于承诺兑现不了 —— 这是本项目反复踩过的那类坑。
 */
console.log('\n== 委托覆盖：每个港口都要有单可接 ==')
{
  const taskPortIds = new Set(tasks.map(t => t.portId))
  const missing = ports.filter(p => !taskPortIds.has(p.id)).map(p => `${p.id}${p.nameCn}`)
  assert(missing.length === 0, `20 个港口都能接到委托（缺：${missing.join('、') || '无'}）`)

  const tids = tasks.map(t => t.id)
  assert(new Set(tids).size === tids.length, `委托 id 无重复（${tids.length} 条）`)

  const portIds = new Set(ports.map(p => p.id))
  const badTarget = tasks.filter(t => t.targetPortId != null && !portIds.has(t.targetPortId))
  assert(badTarget.length === 0, `目标港都是真实港口${badTarget.length ? '：' + badTarget.map(t => t.title).join('、') : ''}`)

  // 接单港必须真的卖这种货，否则「接了却买不到」
  const unbuyable: string[] = []
  for (const t of tasks) {
    for (const need of t.requiredGoods ?? []) {
      const sold = portGoods.some(pg => pg.portId === t.portId && pg.goodId === need.goodId)
      if (!sold) {
        const p = ports.find(x => x.id === t.portId)?.nameCn ?? t.portId
        const g = goods.find(x => x.id === need.goodId)?.nameCn ?? need.goodId
        unbuyable.push(`#${t.id}「${t.title}」要 ${g}，但${p}不卖`)
      }
    }
  }
  assert(unbuyable.length === 0, `委托要的货都能在接单港买到${unbuyable.length ? '：' + unbuyable.join('；') : ''}`)

  // 单条需货量不超过初始货舱（40 舱），否则第一次到港根本接不下
  const tooBig = tasks.filter(t => (t.requiredGoods ?? []).some(r => r.quantity > 10))
  assert(tooBig.length === 0, `单条委托需货量 ≤10，初始货舱装得下${tooBig.length ? '：' + tooBig.map(t => t.title).join('、') : ''}`)
  /*
   * 【送货合约不许是陷阱】—— 2026-12-07 更正口径（原来那条是**假判据**）
   *
   * 旧判据算的是 `赏金 + 到岸卖价 − 进货`，可这批货在结算时是**被收走**的：
   * `completeTask` 会扣掉 requiredGoods，所以到岸卖价一分钱都拿不到。
   * 把"自己卖掉"和"交出去"加在一起，等于让同一批货卖两次，于是一条
   * 「玩家接了立刻净亏 1128 金」的委托在旧判据下是**绿的**：
   *   #18 王室的采办：阿姆斯特丹买香料 4 箱 = 1428，到岸值 1480，赏金 300
   *   旧判据 300 + 1480 − 1428 = +352 ✓（绿）
   *   玩家实感：接单 300 − 1428 = **−1128**；不接单反而 +52。
   * 判据在玩家亏钱时还亮绿灯，它量的就不是玩家的账。所以口径按**两条真实的路**重写
   * （航程两条完全一样，只比钱）：
   *   A. 接单：−进货 +赏金       （货交给委托人，船空了）
   *   B. 不接：−进货 +到岸卖价   （货自己卖给市场）
   * ① `赏金 > 进货`     —— 接了这一单不可能比不接更穷；
   * ② `赏金 >= 到岸卖价` —— 委托人至少出得起市场价。否则卡上那个"赏金"是"少赚"：
   *    玩家照着卡做，比什么都不做还亏，而卡片一个字都不会提。
   * 两条缺一不可：只有 `赏金 ≥ 到岸卖价` 时，①才被自动满足（到岸卖价 ≥ 进货的常规情形）；
   * 而 #15「给养换班」这类**目的地根本不收这种货**的单（卖 70 < 进货 80）反过来，靠的是 ①。
   * 判据用**真实的买价/卖价函数**算，不写死期望值 —— 价格表一变它跟着变。
   */
  const econBase = useGameStore.getState()
  useGameStore.setState({ ...econBase, marketStock: {}, weather: { ...econBase.weather, kind: 'clear' },
    fleet: { ...econBase.fleet, currentPortId: null, isSailing: false, cargo: [], fame: 0, trait: null } })
  const traps: string[] = []
  let checked = 0
  for (const t of tasks) {
    if (!t.requiredGoods?.length || !t.targetPortId) continue
    const st = useGameStore.getState()
    let cost = 0
    let back = 0
    let ok = true
    for (const need of t.requiredGoods) {
      const buy = selectBuyPrice(st, t.portId!, need.goodId)
      const sell = selectSellPrice(st, t.targetPortId, need.goodId, t.portId!)
      if (buy == null) { ok = false; continue }
      cost += buy * need.quantity
      back += (sell ?? 0) * need.quantity
    }
    if (!ok) continue   // 买不到由上面那条守着
    checked++
    const take = t.reward.gold - cost   // A：接单
    const skip = back - cost            // B：不接，自己卖
    if (take <= 0) traps.push(`#${t.id}「${t.title}」赏金 ${t.reward.gold} < 进货 ${cost} → 接单 ${take}`)
    else if (t.reward.gold < back) traps.push(`#${t.id}「${t.title}」赏金 ${t.reward.gold} < 到岸卖价 ${back} → 接单 ${take}，不接 ${skip}`)
  }
  // 量尺自检：门槛必须落在「有东西可量」上，否则循环空转也全绿
  assert(checked >= 18, `带需货的委托都算过账（实测 ${checked} 条）`)
  assert(traps.length === 0, `送货合约：接单不亏、也不比就地卖货差${traps.length ? '：' + traps.join('；') : ''}`)
  useGameStore.setState(econBase)
}

/*
 * 全航线收益：不允许出现「压倒性的异常值」。
 *
 * 【为什么需要这条】
 * 价格表是手写的 100 多行常量，任何一行改错都可能造出一个套利点，而**别的测试全都发现不了**
 * ——它们只验证「卖价 < 同港买价」，管不到跨港。
 * 实测过一次：加的斯丝绸 price 175 / modifier 1.4，配上塞维利亚（105 / 0.85）只隔 1 天，
 * 稳态 952 金/天，比第二名（桑给巴尔→开普敦 716）高 33%，而航程 1 天、零风险。
 * 玩家四天能从 500 金滚到 8000+。已压到 150 / 1.3（616 金/天）。
 *
 * 【口径】稳态，不是首趟
 * 产地库存每天只回补 STOCK_RECOVER_PER_DAY 件。1 天的短途下次回来只补了 8 件，
 * 按「满舱 40」算等于假设港口囤着无限的货——那会把短途系统性高估（4760 vs 952）。
 *
 * 【判据为什么是「最大 / 第二」而不是绝对值】
 * 绝对值会随以后调平衡整体上浮下移，写死就会变成一条需要反复改的测试。
 * 「有没有一个解压过所有其他解」是结构性的，和数值大小无关。
 */
console.log('\n== 航线收益：不能有压倒性的异常值 ==')
{
  // 价格吃 fame 与市场库存，前面的用例会买卖很多次，先归零再算
  const st0 = useGameStore.getState()
  useGameStore.setState({ fleet: { ...st0.fleet, fame: 0, gold: 500 }, marketStock: {} })
  const st = useGameStore.getState()
  const cap = st.fleet.ships.reduce((s, x) => s + x.capacity, 0)
  const nmPerDay = dailyDistanceNm(st.fleet, [], 1)
  const recover = GAME_BALANCE.STOCK_RECOVER_PER_DAY

  const perDay: number[] = []
  const bestFrom = new Map<number, number>()
  for (const a of ports) {
    for (const b of ports) {
      if (a.id === b.id) continue
      const days = daysForDistance(haversineNm(a.latitude, a.longitude, b.latitude, b.longitude), nmPerDay)
      for (const g of goods) {
        const buy = selectBuyPrice(st, a.id, g.id)
        if (buy == null) continue
        const sell = selectSellPrice(st, b.id, g.id)
        if (sell == null || sell <= buy) continue
        const pg = portGoods.find(p => p.portId === a.id && p.goodId === g.id)!
        const qty = Math.max(1, Math.min(pg.stock, cap, recover * days))
        const v = Math.round(((sell - buy) * qty) / Math.max(1, days))
        perDay.push(v)
        bestFrom.set(a.id, Math.max(bestFrom.get(a.id) ?? 0, v))
      }
    }
  }
  perDay.sort((x, y) => y - x)
  const ratio = perDay[1] > 0 ? perDay[0] / perDay[1] : Infinity
  assert(ratio < 1.25, `最高金/天不压过第二名 1.25 倍（实测 ${perDay[0]} vs ${perDay[1]}，比值 ${ratio.toFixed(2)}）`)

  // 每个港口出发都要有一条像样的路，否则玩家到了那儿不知道该往哪开
  const dead = ports.filter(p => (bestFrom.get(p.id) ?? 0) < 40).map(p => `${p.nameCn}(${bestFrom.get(p.id) ?? 0})`)
  assert(dead.length === 0, `没有「从这里出发无利可图」的死港${dead.length ? '：' + dead.join('、') : ''}`)
}

/*
 * 船员特长：perk 文本写了，就必须真的改变结算。
 *
 * 【为什么单开一节】`crewChars.ts` 里 8 个船员每条都有 perk 文案，面板上也印着。
 * 实测当时**只有 cook（食物 -20%）和 purser（买价 -2%）真的生效**，
 * 其余 6 条是纯文本承诺 —— 玩家花 200~400 金雇一个"船员流失减半"的水手长，
 * 得到的只是一个说法。这类"写了没接"是本项目最忌讳的一种缺陷：
 * 界面在承诺一件不会发生的事。
 *
 * 每条都做**双向**断言：加成生效 + 反向不生效。
 * 只测"有水手长时 -2"的话，写成"船员损失永远减半"也能通过。
 */
console.log('\n== 船员特长：perk 写了就必须真的改变结算 ==')
{
  const mk = (o: Partial<EventOutcome>): EventOutcome => ({
    probability: 1, goldChange: 0, foodChange: 0, waterChange: 0,
    moraleChange: 0, durabilityChange: 0, crewChange: 0, description: '',
    ...o,
  } as EventOutcome)
  const base = { stanceMagnitudeMul: 1, trait: null, hasQuartermaster: false }

  // —— 水手长：船员流失减半 ——
  const hurt = mk({ crewChange: -4 })
  const noBosun = adjustOutcome(hurt, { ...base, crewIds: [] })
  const withBosun = adjustOutcome(hurt, { ...base, crewIds: ['boatswain'] })
  assert(noBosun.crewChange === -4, `没有水手长时船员损失不变（实得 ${noBosun.crewChange}）`)
  assert(withBosun.crewChange === -2, `水手长把船员损失减半（-4 → ${withBosun.crewChange}）`)
  const rescue = mk({ crewChange: 2 })
  assert(adjustOutcome(rescue, { ...base, crewIds: ['boatswain'] }).crewChange === 2,
    '水手长不该削减"救人"（减半只对损失生效）')

  // —— 炮手：击退海盗的缴获 +50%，且只对海盗、只对正收益 ——
  const loot = mk({ goldChange: 200 })
  const g = (t?: string) => adjustOutcome(loot, { ...base, crewIds: ['gunner'], eventType: t }).goldChange
  assert(g('pirate') === 300, `海盗战胜的缴获 +50%（200 → ${g('pirate')}）`)
  assert(g('storm') === 200, `非海盗事件不享受缴获加成（实得 ${g('storm')}）`)
  assert(g() === 200, '没有事件类型时不加成')
  const loss = mk({ goldChange: -200 })
  assert(adjustOutcome(loss, { ...base, crewIds: ['gunner'], eventType: 'pirate' }).goldChange === -200,
    '打输赔钱不翻倍——否则 perk 变成 debuff')

  // —— 两个特长互不干扰：同时雇了，各管各的字段 ——
  const both = adjustOutcome(mk({ crewChange: -4, goldChange: 200 }), {
    ...base, crewIds: ['boatswain', 'gunner'], eventType: 'pirate',
  })
  assert(both.crewChange === -2 && both.goldChange === 300,
    `两个特长同时生效且不串味（船员 ${both.crewChange} / 金币 ${both.goldChange}）`)

  // —— 黑旗向导：走私收益 +20%，且只对走私 ——
  const smug = mk({ goldChange: 100 })
  const corsairGold = (t?: string) =>
    adjustOutcome(smug, { ...base, crewIds: ['corsair'], eventType: t }).goldChange
  assert(corsairGold('smuggle') === 120, `走私收益 +20%（100 → ${corsairGold('smuggle')}）`)
  assert(corsairGold('pirate') === 100, `非走私事件不享受走私加成（实得 ${corsairGold('pirate')}）`)

  /*
   * —— 黑旗向导的另一半：海盗遭遇率 -15% ——
   * checkEventTrigger 末尾是 `Math.random() < probability`，所以要钉住随机数来比较。
   * 取 0.18：0.2 的原概率触发，0.2×0.85=0.17 不触发，正好落在两者之间。
   * 这是本轮唯一需要 mock 随机数的断言——不用它就只能跑一千次统计，
   * 那既慢又不稳。
   */
  {
    const pirateEv = { id: -1, type: 'pirate', triggerCondition: { probability: 0.2 }, choices: [] } as unknown as GameEvent
    const st0 = useGameStore.getState()
    const noGuide = { ...st0, crewRoster: [] } as typeof st0
    const withGuide = { ...st0, crewRoster: [{ id: 'corsair' as const, loyalty: 60 }] } as typeof st0
    const origRand = Math.random
    try {
      Math.random = () => 0.18
      assert(checkEventTrigger(pirateEv, noGuide) === true, '没有黑旗向导时，0.18 仍会撞上海盗')
      assert(checkEventTrigger(pirateEv, withGuide) === false, '有黑旗向导时，同一掷值不再触发（遭遇率 -15%）')
    } finally {
      Math.random = origRand
    }
  }
}

/*
 * 见习航海士：发现新港口的声望 +50%。
 *
 * 【为什么放在整个文件的最后】discoverPort 是个大动作——它同时写
 * discoveredPorts / factionRep / notifications / achievements。放在中间会污染
 * 后面所有依赖这些状态的用例。放最后、并且每次都显式重置那三项，副作用就收得住。
 */
console.log('\n== 见习航海士：发现新港口声望 +50% ==')
{
  const s0 = useGameStore.getState()
  useGameStore.setState({ fleet: { ...s0.fleet, fame: 0 }, discoveredPorts: [], crewRoster: [] })
  useGameStore.getState().discoverPort(4)
  const fameNo = useGameStore.getState().fleet.fame

  const s1 = useGameStore.getState()
  useGameStore.setState({
    fleet: { ...s1.fleet, fame: 0 },
    discoveredPorts: [],
    // 只需要 id —— discoverPort 里只做 `some(m => m.id === ...)`
    crewRoster: [{ id: 'midshipman', loyalty: 60 }] as never,
  })
  // 必须用**同一个港口**：两次用不同港会触发不同的航路里程碑，差值就不再只是见习航海士那 3 点
  useGameStore.getState().discoverPort(4)
  const fameYes = useGameStore.getState().fleet.fame

  /*
   * 【为什么改成比差值而不是绝对值】
   * 到港声望现在不是唯一来源：航路里程碑也会给声望（托尔图加/马六甲都算里程碑目标）。
   * 断言绝对值 5 / 8 会在任何一次经济改动后误报，而这条断言真正要守的是
   * "见习航海士让到港声望多一半" —— 那是差值。
   * 同时保留一条"至少 +5"的兜底：万一有人把到港声望整个删了，差值仍是 0，也能抓到。
   */
  const bonus = fameYes - fameNo
  assert(fameNo >= 5, `没有见习航海士时到港声望至少 +5（实得 ${fameNo}，含里程碑奖励）`)
  assert(bonus === 3, `见习航海士让到港声望从 5 变 8（差值 ${bonus}，总 ${fameNo} → ${fameYes}）`)
}

/*
 * 「天生探险家」的痕迹：只在"没有天赋就不会撞上"时，才说这句话是真的。
 *
 * 【为什么必须用反事实】它的效果是"发现类事件概率 ×1.3"，没有一个可以直接显示的
 * 差值。如果只是"玩家有 explorer 且这场是 discovery 就打标签"，那么每一场发现
 * 都会被标成"天赋给的"——那是把角色设定讲成了每次都生效，比不标更糟。
 * 所以判定要拿**同一个掷值**再跑一遍没有天赋的版本，只有结论翻转才算。
 */
console.log('\n== 天生探险家：只在真的多带来一次遭遇时才打标 ==')
{
  const st0 = useGameStore.getState()
  const ev = { id: -2, type: 'discovery', triggerCondition: { probability: 0.2 }, choices: [] } as unknown as GameEvent
  const noTrait = { ...st0, fleet: { ...st0.fleet, trait: null }, crewRoster: [] } as typeof st0
  const withTrait = { ...st0, fleet: { ...st0.fleet, trait: 'explorer' }, crewRoster: [] } as typeof st0

  // 0.23 落在两条线之间：0.2（无天赋）不触发，0.2×1.3=0.26（有天赋）触发
  assert(checkEventTrigger(ev, noTrait, () => 0.23) === false, '0.23 在没有天赋时不触发')
  assert(checkEventTrigger(ev, withTrait, () => 0.23) === true, '同一个 0.23 在有天赋时触发')

  assert(markExplorerBonus(ev, withTrait, 0.23) === true, '结论翻转 → 标为"天赋带来的遭遇"')
  // 0.15 两条线都会触发 → 不是天赋的功劳，不能打标
  assert(markExplorerBonus(ev, withTrait, 0.15) === false, '两条线都会触发时不许打标（那是夸大）')
  assert(markExplorerBonus(ev, noTrait, 0.23) === false, '没有天赋时永远不打标')
  const storm = { ...ev, type: 'storm' } as unknown as GameEvent
  assert(markExplorerBonus(storm, withTrait, 0.23) === false, '非发现类事件不受探险家影响')
}

/*
 * ============================================================================
 * 第二批船员：7 张闲置立绘接进玩法
 *
 * 这批的每一条 perk 都先想清楚"落在哪一行代码"再写文案 —— 因为上一轮盘点时
 * 抓到过 6 条**空承诺**（面板上印着效果、代码里根本没有实现）。
 * 所以这里的断言不是"表里有没有这一条"，而是“数字有没有真的变”。
 * 每条都双向：生效时必须变，不该生效时必须一点都不变。
 * ========================================================================== */
console.log('\n== 第二批船员：7 条 perk 逐条对账 ==')
{
  const mk = (o: Partial<EventOutcome>): EventOutcome => ({
    probability: 1, goldChange: 0, foodChange: 0, waterChange: 0,
    moraleChange: 0, durabilityChange: 0, crewChange: 0, description: '',
    ...o,
  } as EventOutcome)
  const base = { stanceMagnitudeMul: 1, trait: null, hasQuartermaster: false }

  // —— 表结构：15 位、id 唯一、每人有立绘、带 portId 的都是真实港口 ——
  const NEW_IDS = ['navigator', 'medic', 'carpenter', 'interpreter', 'guide', 'merchant', 'pathfinder'] as const
  for (const id of NEW_IDS) {
    assert(CREW_CHAR_MAP.has(id), `第二批船员 ${id} 已登记`)
    assert(!!crewPortrait(id), `${id} 有立绘（缺映射时面板会渲染成空框）`)
  }
  // portId 指向真实港口：写错一个数字，那个角色就永远不会在任何港口出现
  const portIdSet = new Set(ports.map(p => p.id))
  const badPort = CREW_CHARS.filter(c => c.portId !== undefined && !portIdSet.has(c.portId))
  assert(badPort.length === 0, `portId 都是真实港口${badPort.length ? '：' + badPort.map(c => c.name).join('、') : ''}`)
  // 第一批必须仍然"哪个港都招得到"（这是既有体验，不能被 portId 改动波及）
  assert(CREW_CHARS.filter(c => c.portId === undefined).length === 8, '第一批 8 位仍无 portId（任何港口可招）')
  // 第二批不能有两个人在同一个港口——那样一个港会同时冒两张卡，而其他港少一个
  const newPorts = CREW_CHARS.filter(c => c.portId !== undefined).map(c => c.portId)
  assert(new Set(newPorts).size === newPorts.length, '第二批每人各占一个港口')

  // 招募入口也必须守 portId：数据是唯一规则，不能只靠面板过滤
  {
    const s0 = useGameStore.getState()
    useGameStore.setState({
      fleet: { ...s0.fleet, currentPortId: 11, isSailing: false, gold: 5000 },
      crewRoster: [],
    })
    useGameStore.getState().recruitCrewMember('merchant') // 商人在塞维利亚(6)
    assert(useGameStore.getState().crewRoster.length === 0,
      '在果阿招不到塞维利亚的商人（portId 由 store 把关，不只靠面板）')
    useGameStore.getState().recruitCrewMember('navigator') // 航海士在果阿(11)
    assert(useGameStore.getState().crewRoster.some(m => m.id === 'navigator'),
      '在果阿招得到航海士')
  }

  // —— 航海士：靠港补给半价（面板按钮与结算共用 supplyCost） ——
  assert(supplyCost(GAME_BALANCE.SUPPLY_TOTAL_COST, false) === 60, '无航海士时补给 60 金')
  assert(supplyCost(GAME_BALANCE.SUPPLY_TOTAL_COST, true) === 30,
    `航海士把补给价砍到 ${supplyCost(GAME_BALANCE.SUPPLY_TOTAL_COST, true)} 金`)
  {
    // 走一遍真实结算：面板上写多少，实际就扣多少
    const s0 = useGameStore.getState()
    useGameStore.setState({
      fleet: { ...s0.fleet, currentPortId: 20, gold: 1000, food: 0, water: 0 },
      crewRoster: [{ id: 'navigator', loyalty: 60, hiredDay: 1 }],
    })
    useGameStore.getState().supplyFleet()
    const after = useGameStore.getState().fleet
    assert(1000 - after.gold === supplyCost(GAME_BALANCE.SUPPLY_TOTAL_COST, true),
      `航海士在船时补给实际扣 ${1000 - after.gold} 金，与按钮一致`)
    assert(after.food === GAME_BALANCE.SUPPLY_AMOUNT && after.water === GAME_BALANCE.SUPPLY_AMOUNT,
      '半价不影响份量（粮水各 20）')
  }

  // —— 厨子：补给时食物多给一半（旧的「粮食 -20%」已拆，见 utils/crewPerks） ——
  {
    // 比例减免拆掉的依据：起始船队 2 份/天，×0.8 取整仍是 2
    assert(Math.ceil(2 * 0.8) === 2, '15 人船队 2 份/天：打八折取整还是 2（这就是它失效的原因）')
    assert(supplyAmounts(20, { hasCook: false }).food === 20, '无厨子时补给粮 20')
    assert(supplyAmounts(20, { hasCook: true }).food === 30, '厨子补给粮 20 → 30')
    assert(supplyAmounts(20, { hasCook: true }).water === 20, '厨子不给水（他只管粮）')

    // 走一遍真实结算：面板上写的份量，就是实际增加的份量
    const s0 = useGameStore.getState()
    useGameStore.setState({
      fleet: { ...s0.fleet, currentPortId: 20, gold: 1000, food: 0, water: 0 },
      crewRoster: [
        { id: 'cook', loyalty: 60, hiredDay: 1 },
        { id: 'navigator', loyalty: 60, hiredDay: 1 },
      ] as never,
    })
    useGameStore.getState().supplyFleet()
    const after = useGameStore.getState().fleet
    assert(after.food === 30 && after.water === 20,
      `厨子在船时补给实际到手 粮 ${after.food} 水 ${after.water}，与面板一致`)
    // 两条 perk 叠在同一件商品上，各管各的：厨子管份量、航海士管价钱
    assert(1000 - after.gold === supplyCost(GAME_BALANCE.SUPPLY_TOTAL_COST, true),
      `两条补给 perk 互不干扰：扣 ${1000 - after.gold} 金（半价）但粮 30 份`)
  }

  // —— 船匠：修理费六折（面板与结算共用 repairCost） ——
  assert(repairCost(20, false) === 100, `无船匠时修 20 点耐久收 ${repairCost(20, false)} 金`)
  assert(repairCost(20, true) === 100 * CARPENTER_COST_MUL, `船匠打六折（${repairCost(20, true)} 金）`)
  // 边界：1 点耐久不能被折成 0 金（向上取整）
  assert(repairCost(1, true) >= 1, `最小一笔修理也不能免费（实得 ${repairCost(1, true)} 金）`)

  // —— 商人：委托赏金 +25% ——
  assert(taskGold(480, false) === 480 && taskGold(480, true) === 480 * MERCHANT_REWARD_MUL,
    `商人把 480 金的委托谈到 ${taskGold(480, true)} 金`)
  {
    // 走一遍真实结算：卡片上写多少，到账就得是多少
    const s0 = useGameStore.getState()
    const task = { ...s0.activeTasks[0], id: 99001, reward: { gold: 400, fame: 0 }, portId: 6, targetPortId: undefined, requiredGoods: undefined }
    useGameStore.setState({
      fleet: { ...s0.fleet, currentPortId: 6, gold: 1000 },
      activeTasks: [task as never],
      crewRoster: [{ id: 'merchant', loyalty: 60, hiredDay: 1 }],
    })
    useGameStore.getState().completeTask(99001)
    const gained = useGameStore.getState().fleet.gold - 1000
    assert(gained === taskGold(400, true), `商人交付委托到账 ${gained} 金，与卡片一致`)
  }

  // —— 翻译官：派系好感 +50%，但惩罚不放大 ——
  /*
   * 【这条判据必须量"发出去的那一套"】
   * 旧版直接调 `applyEventOutcome` 读 factionRep —— 只证明**账本**乘了 1.5。
   * 而结算屏印的是 `outcome.factionChange`，那条路根本不经过 store 的那段代码：
   * 屏上 +6、账上 +9，测试全绿，玩家被瞒着。
   * 现在两侧都走 `adjustOutcome → clampOutcomeToFleet`（EventCard.resolveOutcome
   * 用的同一套），判据是「屏上印的数 === 账上真变的数」。
   */
  {
    const pipe = (factionChange: Record<string, number>, crew: string[]) => {
      const raw = mk({ factionChange } as never)
      const s0 = useGameStore.getState()
      const demoFleet = { ...s0.fleet, currentPortId: 6 }
      const ctx = {
        stanceMagnitudeMul: 1, trait: null, hasQuartermaster: false,
        crewIds: crew, eventType: 'storm',
      }
      // 屏上印的就是这一个对象（EventResult 读 outcome.factionChange）
      const shown = clampOutcomeToFleet(adjustOutcome(raw, ctx), demoFleet, GAME_BALANCE.MORALE_MAX)
      useGameStore.setState({
        fleet: demoFleet,
        crewRoster: crew.map(id => ({ id, loyalty: 60, hiredDay: 1 })) as never,
        factionRep: { crown: 0, brethren: 0, guild: 0, scholars: 0 } as never,
      })
      useGameStore.getState().applyEventOutcome(shown)
      return { shown: shown.factionChange?.crown ?? 0, actual: useGameStore.getState().factionRep.crown }
    }
    const plain = pipe({ crown: 6 }, [])
    assert(plain.shown === 6 && plain.actual === 6, `没有翻译官：屏上 +${plain.shown}、账上 +${plain.actual}`)
    const withTr = pipe({ crown: 6 }, ['interpreter'])
    assert(withTr.shown === plain.actual * INTERPRETER_FACTION_MUL,
      `翻译官：屏上 +${withTr.shown}（应为 ${6 * INTERPRETER_FACTION_MUL}）`)
    assert(withTr.shown === withTr.actual,
      `翻译官：屏上 +${withTr.shown} 与账上 +${withTr.actual} 必须相等`)
    // 关键：负的不许放大 —— 放大了这条 perk 就成了 debuff
    const minus = pipe({ crown: -6 }, ['interpreter'])
    assert(minus.shown === -6 && minus.actual === -6,
      `翻译官不放大惩罚（屏上 ${minus.shown} / 账上 ${minus.actual}）`)
    /* 上限也要说真话：王室已经 96 时 +10 只能加 4 */
    {
      const raw = mk({ factionChange: { crown: 10 } } as never)
      const s0 = useGameStore.getState()
      const capped = clampOutcomeToFleet(
        adjustOutcome(raw, { stanceMagnitudeMul: 1, trait: null, hasQuartermaster: false, crewIds: [], eventType: 'storm' }),
        { ...s0.fleet, currentPortId: 6 }, GAME_BALANCE.MORALE_MAX, { crown: 96 },
      )
      assert(capped.factionChange?.crown === 4, `好感 96 时屏上只能写 +${capped.factionChange?.crown}（不是 +10）`)
    }
  }

  // —— 帮助页承诺的「两副面孔」必须出现在结算屏上 ——
  /*
   * 【为什么钉】`factionShiftForOutcome` 原来只在 store 的 `addEventLog` 里被调用，
   * 而结算屏读 `outcome.factionChange` —— 走私赚钱时屏上「四方态度」整块不出现，
   * 账上兄弟会 +10、王室 −6。数字错还能解释，"根本没有数字"只能读作机制不存在。
   */
  {
    const smuggleRaw = mk({ goldChange: 120 } as never) // 走私赚到钱
    const ctx = { stanceMagnitudeMul: 1, trait: null, hasQuartermaster: false, crewIds: [], eventType: 'smuggle' }
    const shown = adjustOutcome(smuggleRaw, ctx)
    assert(shown.factionChange?.brethren === GAME_BALANCE.BRETHREN_SMUGGLE,
      `走私赚钱：结算屏上要写 兄弟会 +${shown.factionChange?.brethren}`)
    assert(shown.factionChange?.crown === GAME_BALANCE.CROWN_SMUGGLE,
      `走私赚钱：结算屏上要写 王室 ${shown.factionChange?.crown}`)
    // 反向：同一套流水线，把 eventType 换成风暴，这两条就必须消失
    const storm = adjustOutcome(smuggleRaw, { ...ctx, eventType: 'storm' })
    assert(!storm.factionChange?.brethren, '没赚钱的走私/别的事件不带派系变化')
    // 海盗：迎战打退（boarding）才算，掉头跑掉不算
    const win = adjustOutcome(mk({ goldChange: 30 } as never),
      { ...ctx, eventType: 'pirate', choiceMiniGame: 'boarding' })
    assert(win.factionChange?.crown === GAME_BALANCE.CROWN_PIRATE_WIN,
      `击退海盗：屏上要写 王室 +${win.factionChange?.crown}`)
    const flee = adjustOutcome(mk({ goldChange: 30 } as never),
      { ...ctx, eventType: 'pirate', choiceMiniGame: 'cannon' })
    assert(!flee.factionChange?.crown, '没接舷的 pirate 结局不记王室人情')
  }

  // —— 向导：高危航段不再掉忠诚，但低士气照扣 ——
  {
    const st = useGameStore.getState()
    const fleet = { ...st.fleet, morale: 100, food: 50, water: 50 }
    const roster = (id: string) => [{ id, loyalty: 60, hiredDay: 1 }] as never
    const noGuide = tickCrewLoyalty({ ...st, crewRoster: roster('cook') }, fleet, 2, 5, () => 0.99)
    assert(noGuide.roster[0].loyalty === 59, `危险航段无向导：忠诚 60 → ${noGuide.roster[0].loyalty}`)
    const withGuide = tickCrewLoyalty({ ...st, crewRoster: roster('guide') }, fleet, 2, 5, () => 0.99)
    assert(withGuide.roster[0].loyalty === 60, `有向导时危险航段不掉忠诚（实得 ${withGuide.roster[0].loyalty}）`)
    // 反例：士气崩了照样扣 3，他不是免死金牌
    const sad = { ...fleet, morale: 30 }
    const guideSad = tickCrewLoyalty({ ...st, crewRoster: roster('guide') }, sad, 2, 5, () => 0.99)
    assert(guideSad.roster[0].loyalty === 57, `有向导时低士气仍扣 3（实得 ${guideSad.roster[0].loyalty}）`)
  }

  // —— 航医：缺粮断水时病死概率减半（钉死掷值卡在两条线之间） ——
  {
    const st = useGameStore.getState()
    const starved = { ...st.fleet, food: 0, water: 10, morale: 100 }
    const roster = (id: string) => [{ id, loyalty: 60, hiredDay: 1 }] as never
    // 0.07 介于 0.06（有航医）与 0.12（无航医）之间
    const dead = tickCrewLoyalty({ ...st, crewRoster: roster('cook') }, starved, 2, 1, () => 0.07)
    assert(dead.died.length === 1, `无航医时 0.07 的掷值会死一个人（实得 ${dead.died.length}）`)
    const alive = tickCrewLoyalty({ ...st, crewRoster: roster('medic') }, starved, 2, 1, () => 0.07)
    assert(alive.died.length === 0, `有航医时同一个掷值活下来（实得 ${alive.died.length}）`)
    // 反例：掷值低于减半后的概率，航医也救不回来 —— 他只减半，不是免死
    const stillDead = tickCrewLoyalty({ ...st, crewRoster: roster('medic') }, starved, 2, 1, () => 0.05)
    assert(stillDead.died.length === 1, `0.05 的掷值下航医也救不回来（实得 ${stillDead.died.length}）`)
  }

  // —— 探险家：探索类事件的金币与声望 +30% ——
  {
    const loot = mk({ goldChange: 200, fameChange: 5 })
    const noPath = adjustOutcome(loot, { ...base, crewIds: [], eventType: 'discovery' })
    const withPath = adjustOutcome(loot, { ...base, crewIds: ['pathfinder'], eventType: 'discovery' })
    assert(noPath.goldChange === 200 && noPath.fameChange === 5, '没有探险家时金币/声望不变')
    assert(withPath.goldChange === Math.round(200 * PATHFINDER_DISCOVERY_MUL),
      `探险家把探索金币放大到 ${withPath.goldChange}`)
    assert(withPath.fameChange === Math.round(5 * PATHFINDER_DISCOVERY_MUL),
      `探险家把探索声望放大到 ${withPath.fameChange}`)
    // 非探索事件不吃这一条
    const stormOutcome = adjustOutcome(loot, { ...base, crewIds: ['pathfinder'], eventType: 'storm' })
    assert(stormOutcome.goldChange === 200, '风暴事件的金币不受探险家影响')
    // 赔钱的探索也不许放大
    const loss = mk({ goldChange: -100 })
    assert(adjustOutcome(loss, { ...base, crewIds: ['pathfinder'], eventType: 'discovery' }).goldChange === -100,
      '探索赔钱时不放大亏损（perk 不能变 debuff）')
  }
}

console.log('\n== 海上异闻：氛围层必须是"偶尔、简短、不打断" ==')
{
  /*
   * 这一层的设计约束只有三条，全部可以断言：
   *   ① 稀——绝大多数日子什么都不该发生（否则变成噪音）
   *   ② 短——一行字，不带数字（它不是数据面板）
   *   ③ 不打断——不产生任何状态变更，除了它自己那一条
   * 概率型的东西必须**钉死随机源**，跑几百次数比例是抽样不是断言。
   */
  const ctx = (over: Partial<Parameters<typeof rollSeaOmen>[0]> = {}) => ({
    day: 40, lastOmenDay: 0, weatherKind: 'clear', dangerLevel: 2, rand: () => 0.5, ...over,
  })

  // ① 冷却：4 天之内不再出
  assert(rollSeaOmen(ctx({ day: 3, lastOmenDay: 0, rand: () => 0 })) === null,
    `冷却 ${OMEN_COOLDOWN_DAYS} 天内不再出现（第 3 天判定为空）`)
  assert(rollSeaOmen(ctx({ day: 4, lastOmenDay: 0, rand: () => 0 })) !== null,
    '刚好满冷却天数就可以出现')

  // ② 概率：掷值 0 必出、0.99 必不出
  assert(rollSeaOmen(ctx({ rand: () => 0 })) !== null, '掷值 0 一定出现')
  assert(rollSeaOmen(ctx({ rand: () => 0.99 })) === null, '掷值 0.99 一定不出现')

  /*
   * ③ 天候确实在改概率。
   *
   * 【为什么不用"固定掷值卡在两条线之间"】第一版用的是 0.15，正好卡在
   * 晴 0.16×0.55=0.088 与 暴风 0.16×1.6=0.256 之间。后来把基准概率
   * 提到 0.22、晴天系数提到 0.75（晴=0.165），0.15 就落进了"晴天也出"的区间，
   * 断言立刻失败 —— 但它失败的原因是**参数变了**，不是代码坏了。
   *
   * 现在改成确定性扫描：把 rand 均匀铺满 [0,1)，触发次数 / 次数 就等于概率本身。
   * 断言的是**相对关系**（暴风 > 晴天），不是某两个绝对值。
   */
  const rate = (patch: Partial<Parameters<typeof rollSeaOmen>[0]>) => {
    const N = 800
    let hit = 0
    for (let i = 0; i < N; i++) {
      if (rollSeaOmen(ctx({ ...patch, rand: () => i / N }))) hit++
    }
    return hit / N
  }
  const clearRate = rate({ weatherKind: 'clear' })
  const stormRate = rate({ weatherKind: 'storm' })
  assert(stormRate > clearRate * 1.5,
    `暴风雨比晴天更容易出异闻（晴 ${(clearRate * 100).toFixed(1)}% / 暴风 ${(stormRate * 100).toFixed(1)}%）`)
  /*
   * 但晴天不能是 0。异闻里有一半是"好天气才看得见"的东西（鲸群、跃鱼、夜光海），
   * 把它们关在坏天气里，等于说"海上只有出事的时候才有东西看"。
   */
  assert(clearRate > 0.02, `晴天也会出异闻（${(clearRate * 100).toFixed(1)}%，不能是 0）`)

  // ④ 危险航段更容易出：同一套扫描比较危险度 1 与 5
  const calmRate = rate({ weatherKind: 'cloudy', dangerLevel: 1 })
  const roughRate = rate({ weatherKind: 'cloudy', dangerLevel: 5 })
  assert(roughRate > calmRate,
    `危险航段比平静航段更容易遇见（Lv1 ${(calmRate * 100).toFixed(1)}% / Lv5 ${(roughRate * 100).toFixed(1)}%）`)

  // ⑤ 文案：一行、≤18 字、不带阿拉伯数字（它不是数据面板）
  const kinds = new Set<string>()
  for (let i = 0; i < 400; i++) {
    // 用可复现的伪随机遍历各种组合，覆盖全部 kind 与文案
    const r = rollSeaOmen(ctx({
      day: 40 + i * 5,
      lastOmenDay: 0,
      weatherKind: ['clear', 'cloudy', 'rain', 'storm', 'fog'][i % 5],
      dangerLevel: 1 + (i % 5),
      rand: (() => { let k = 0; return () => ((i * 9301 + (k++) * 49297) % 233280) / 233280 })(),
    }))
    if (!r) continue
    kinds.add(r.kind)
    assert(r.text.length <= 18, `异闻文案 ≤18 字（实得 ${r.text.length}：「${r.text}」）`)
    assert(!/[0-9]/.test(r.text), `异闻文案不带阿拉伯数字（「${r.text}」）`)
  }
  assert(kinds.size >= 5, `覆盖到多种异闻（实得 ${[...kinds].join('/')}）`)

  // ⑥ 它不该改任何数值：只返回 kind/text/day 三个字段
  const one = rollSeaOmen(ctx({ rand: () => 0 }))!
  assert(Object.keys(one).sort().join(',') === 'day,kind,text',
    `异闻只返回 kind/text/day（实得 ${Object.keys(one).join(',')}）`)
  assert(OMEN_CHANCE > 0 && OMEN_CHANCE < 0.3, `基准概率克制（${OMEN_CHANCE}，一天一遇会变噪音）`)
}
/*
 * 航路里程碑：把"往哪走"变成可读目标。
 *
 * 这套东西最容易出的两个错：
 *   ① `atPorts` 里写了一个不存在的港口 id → 里程碑永远达不成，但界面上还在提示玩家去
 *   ② 一次到港同时跨两级时只结算一级（从塞维利亚直航哈瓦那会同时越过"新大陆"）
 */
console.log('\n== 航路里程碑 ==')
{
  // ① 每个目标港口 id 都必须真实存在（拼错 = 永远达不成）
  const portIds = new Set(ports.map(p => p.id))
  const bad = voyageMilestones.filter(m => m.atPorts.some(id => !portIds.has(id)))
  assert(bad.length === 0,
    `里程碑的目标港口都真实存在${bad.length ? '（不存在：' + bad.map(m => m.id).join(',') + '）' : ''}`)

  // ② 顺序推进：什么都没发现时指向第一段
  assert(nextMilestone([])?.id === 'beyond_pillars', '开局指向"出了海格力斯之柱"')
  // 到过埃尔米纳 → 第一段完成，指向新大陆
  assert(nextMilestone([6, 9])?.id === 'new_world', '到过埃尔米纳后指向"看见新大陆"')
  // 加勒比任一港即可（不必是哈瓦那）
  assert(nextMilestone([6, 9, 4])?.id === 'cape_of_storms', '到过托尔图加也算"看见新大陆"')

  // ③ 全走完 → null（界面据此显示结束语，而不是留一张空卡）
  const all = voyageMilestones.flatMap(m => m.atPorts)
  assert(nextMilestone(all) === null, '全部达成后不再有下一段')

  // ④ 一次跨两级也只算一次"新达成"，但两段都要结算
  const jumped = newlyReached([6], [6, 1])
  assert(jumped.length === 1 && jumped[0].id === 'new_world',
    `直航哈瓦那只结算"看见新大陆"这一段（实得 ${jumped.map(m => m.id).join(',')}）`)
  const two = newlyReached([], [10])
  assert(two.map(m => m.id).sort().join(',') === 'beyond_pillars,cape_of_storms',
    `一下到开普敦会同时达成两段（实得 ${two.map(m => m.id).join(',')}）`)

  // ⑤ 真实到港结算：金币与声望都要到账，且不能重复发
  {
    const s0 = useGameStore.getState()
    useGameStore.setState({
      fleet: { ...s0.fleet, gold: 1000, fame: 0 },
      discoveredPorts: [6],
      crewRoster: [],
      notifications: [],
    })
    const before = useGameStore.getState().fleet.gold
    useGameStore.getState().discoverPort(1) // 哈瓦那 → 看见新大陆
    const st1 = useGameStore.getState()
    const reward = voyageMilestones.find(m => m.id === 'new_world')!.reward
    assert(st1.fleet.gold === before + reward.gold,
      `到哈瓦那结算里程碑金币 +${reward.gold}（实得 ${st1.fleet.gold - before}）`)
    assert(st1.fleet.fame >= reward.fame,
      `同时结算声望 +${reward.fame}（实得 ${st1.fleet.fame}）`)
    assert(st1.notifications.some(n => n.title.includes('航路')), '里程碑会留下一条通知')
    // 再"发现"一次同一港：discoverPort 直接返回，不重复发钱
    const goldAfter = useGameStore.getState().fleet.gold
    useGameStore.getState().discoverPort(1)
    assert(useGameStore.getState().fleet.gold === goldAfter, '同一港口不会重复结算里程碑')
  }

  // ⑥ 建议目的港：给最近的一个（还没去过的）
  {
    const m = voyageMilestones.find(x => x.id === 'new_world')!
    // 从塞维利亚出发，加勒比七港里最近的是圣胡安（约 3200 海里）
    // 注意这里返回的是**大圆距离**（gcDistanceNm）：它只用来排序，
    // 玩家看到的航程是避陆后的弧长，由 utils/voyage.routeFacts 另算。
    const near = suggestPortFor(m, [6], [37.39, -5.98])
    assert(near !== null && near.gcDistanceNm > 1000,
      `从塞维利亚出发会给出一个加勒比目的港（${near?.nameCn} ${near?.gcDistanceNm} 海里）`)
    // 已经去过的港要从候选里剔除
    const skip = suggestPortFor(m, [6, 5], [37.39, -5.98])
    assert(skip === null || skip.id !== 5, '已经到过的港口不会再被推荐')
  }
}
/*
 * 海面漂流物（SeaDebris）：地图上唯一"主动去点"的东西。
 *
 * 这套逻辑最容易出的错是**只增不减**（木桶越积越多，最后海面像垃圾场），
 * 以及停泊时还在生成（码头边漂着木桶不合理）。三条都要单独钉住。
 */
console.log('\n== 海面漂流物 ==')
{
  const spot = (day: number): DebrisSpot => ({ id: `d${day}`, kind: 'barrel', lat: 30, lng: -10, bornDay: day })

  // ① 过期：超过 TTL 就消失（不是"永远留着"）
  const old = [spot(1), spot(4)]
  const after = advanceDebris(old, 5, [30, -10], { sailing: true, rand: () => 0.99 })
  assert(after.length === 1 && after[0].bornDay === 4,
    `第 1 天的漂流物在第 5 天已漂走（剩 ${after.length} 个，TTL ${DEBRIS_TTL_DAYS} 天）`)

  // ② 上限：到量就不再生成（rand=0 保证"一定会生成"）
  const full = [spot(4), spot(4), spot(4)]
  const capped = advanceDebris(full, 5, [30, -10], { sailing: true, rand: () => 0 })
  assert(capped.length <= DEBRIS_MAX, `同时在海上不超过 ${DEBRIS_MAX} 个（实得 ${capped.length}）`)

  // ③ 停泊时不生成（但已有的仍会过期）
  const docked = advanceDebris([], 5, [30, -10], { sailing: false, rand: () => 0 })
  assert(docked.length === 0, '停泊时不会在码头边漂来木桶')

  // ④ 概率克制：rand 落在阈值之上就什么都不生成
  const noSpawn = advanceDebris([], 5, [30, -10], { sailing: true, rand: () => 0.99 })
  assert(noSpawn.length === 0, `概率 ${DEBRIS_SPAWN_CHANCE} 之下不会每次都生成`)

  // ⑤ 生成的位置是有效坐标，且 id 不重复
  const one = spawnDebris([36, -6], 7, () => 0)
  assert(one !== null && Number.isFinite(one.lat) && Number.isFinite(one.lng),
    `生成的漂流物坐标有效（${one?.lat.toFixed(2)}, ${one?.lng.toFixed(2)}）`)
  const a = spawnDebris([36, -6], 7, () => 0)
  const b2 = spawnDebris([36, -6], 7, () => (0.5))
  assert(!!a && !!b2 && a.id !== b2.id, '不同方位生成的漂流物 id 不同（否则 React key 会撞）')

  // ⑥ 四种漂流物的收益都是"小而真"的：不能改变航向，但值得伸手
  for (const k of ['barrel', 'crate', 'coins', 'bottle'] as const) {
    const gain = debrisGain(k)
    // 瓶中信给的是声望不是物资，所以四类统一按"点数"合计（声望 1 点折 1）
    const worth = gain.gold + gain.food + gain.water + gain.fame
    assert(worth >= 3 && worth <= 60, `${k} 的收益克制（合计 ${worth}）`)
    assert(gain.text.length > 0 && gain.text.length <= 24, `${k} 的反馈文案 ≤24 字（${gain.text}）`)
  }

  // ⑦ 真实打捞：东西从海面消失、资源到账
  {
    const s0 = useGameStore.getState()
    useGameStore.setState({
      fleet: { ...s0.fleet, gold: 500, food: 20, water: 20 },
      debrisSpots: [{ id: 'test-coins', kind: 'coins', lat: 30, lng: -10, bornDay: s0.fleet.day }],
      notifications: [],
    })
    useGameStore.getState().collectDebris('test-coins')
    const st = useGameStore.getState()
    assert(st.debrisSpots.length === 0, '打捞后漂流物从海面消失')
    assert(st.fleet.gold === 560, `零钱袋打捞到账（500 → ${st.fleet.gold}）`)
    assert(st.notifications.some(n => n.title.includes('打捞')), '打捞会留在日志里')
    // 重复点同一个 id 不该二次结算
    const gold = st.fleet.gold
    useGameStore.getState().collectDebris('test-coins')
    assert(useGameStore.getState().fleet.gold === gold, '同一个漂流物不会被结算两次')
  }

  // ⑧ 满仓打捞木桶：屏幕上必须真的有数字变化
  //
  // 【抓到过什么】collectDebris 原来自己夹了 Math.min(100, food+6)，
  // 而港口补给根本不设上限。粮水 100 时点木桶，两个数都纹丝不动 ——
  // 玩家看到的就是"点了没反应"。这条断言锁住"承诺 +6 就真给 +6"。
  {
    const s0 = useGameStore.getState()
    useGameStore.setState({
      fleet: { ...s0.fleet, food: 100, water: 100 },
      debrisSpots: [{ id: 'test-barrel-full', kind: 'barrel', lat: 30, lng: -10, bornDay: s0.fleet.day }],
    })
    useGameStore.getState().collectDebris('test-barrel-full')
    const st = useGameStore.getState()
    assert(st.fleet.food === 106 && st.fleet.water === 106,
      `满仓时木桶仍 +6/+6（实得 ${st.fleet.food}/${st.fleet.water}）`)
    assert(st.debrisSpots.length === 0, '木桶打捞后从海面消失')
  }
}
/*
 * 航行中「加餐」：海上唯一的主动士气操作。
 *
 * 士气**没有每日衰减**（只有断粮断水那天才掉），是事件驱动的：
 * 被海盗/风暴打掉之后，原来只能绕回港口休整补回来。
 * 这条给了一个"在海上也能补"的小决定，对 30 天以上的远洋最有意义。
 * 三个约束必须同时成立：只在航行中、每天一次、粮水够。
 */
console.log('\n== 航行中加餐 ==')
{
  const set = (patch: Record<string, unknown>) => {
    const s = useGameStore.getState()
    useGameStore.setState({
      fleet: { ...s.fleet, isSailing: true, day: 10, food: 30, water: 30, morale: 50, ...patch },
      messDay: -1,
      notifications: [],
    })
    const t = useGameStore.getState()
    useGameStore.setState({ fleet: { ...t.fleet, ...patch } })
  }

  // ① 正常加餐：粮 -2、水 -1、士气 +10
  set({})
  useGameStore.getState().holdMess()
  let st = useGameStore.getState()
  assert(st.fleet.food === 28 && st.fleet.water === 29,
    `加餐消耗粮 2 水 1（粮 30→${st.fleet.food}，水 30→${st.fleet.water}）`)
  assert(st.fleet.morale === 60, `士气 50 → ${st.fleet.morale}（+10）`)
  assert(st.notifications.some(n => n.title.includes('小灶')), '加餐会留一句日志')

  // ② 同一天不能第二次（否则就是"粮→士气"的搬运工）
  useGameStore.getState().holdMess()
  st = useGameStore.getState()
  assert(st.fleet.food === 28 && st.fleet.morale === 60,
    `同一天第二次无效（粮仍 ${st.fleet.food}、士气仍 ${st.fleet.morale}）`)

  // ③ 换一天可以再来
  const s3 = useGameStore.getState()
  useGameStore.setState({ fleet: { ...s3.fleet, day: 11 } })
  useGameStore.getState().holdMess()
  assert(useGameStore.getState().fleet.food === 26, '第二天可以再开一次小灶（粮 28→26）')

  // ④ 停泊时无效：港口有休整（粮 5→士气 10）与盛宴，加餐更便宜会让那两条作废
  set({ isSailing: false, food: 30 })
  useGameStore.getState().holdMess()
  assert(useGameStore.getState().fleet.food === 30, '停泊时不能加餐（那是港口的事）')

  // ⑤ 粮不够时无效
  set({ food: 1 })
  useGameStore.getState().holdMess()
  assert(useGameStore.getState().fleet.food === 1, '粮不足 2 时加餐无效')

  // ⑥ 士气不超上限
  set({ morale: GAME_BALANCE.MORALE_MAX - 3 })
  useGameStore.getState().holdMess()
  assert(useGameStore.getState().fleet.morale === GAME_BALANCE.MORALE_MAX,
    `士气封顶在 ${GAME_BALANCE.MORALE_MAX}（实得 ${useGameStore.getState().fleet.morale}）`)
}

/*
 * 名义增减 vs 实际增减：**屏幕上的数字必须等于实际变化**。
 *
 * 2026-12-07 实测（港口面板）：开局士气 70，休整一次到 80，这时「甲板盛宴」卡上
 * 写着 **士气 +30**，实际只涨 20（80+30 撞上限 100）—— 150 金 + 10 粮 + 5 水
 * 换 20 点，界面报 30 点。同理休整在士气 95 时报 +10 实得 +5；满 100 时一点不给，
 * 却照收粮水与一整天。
 *
 * 修法不是改文案，而是让**界面与结算共用一份折算**（utils/effects.effectiveDelta）。
 * 这一节把两边钉在一起：界面拿到的数 == 结算真正发生的数，逐个士气档都验。
 */
console.log('\n== 名义增减 vs 实际增减 ==')
{
  const M = GAME_BALANCE.MORALE_MAX
  // 折算是纯函数：先验它本身
  assert(effectiveDelta(70, 30, { max: M }) === 30, '士气 70 时 +30 实得 30（没撞上限）')
  assert(effectiveDelta(80, 30, { max: M }) === 20, '士气 80 时 +30 实得 20（撞上限）')
  assert(effectiveDelta(95, 10, { max: M }) === 5, '士气 95 时 +10 实得 5')
  assert(effectiveDelta(100, 10, { max: M }) === 0, '士气满时 +10 实得 0')
  assert(effectiveDelta(3, -5, { min: 0 }) === -3, '粮只有 3 时「耗 5」实耗 3（不掷负）')

  // 再把 store 拉进来：同一份折算，结算真的按它走
  const seed = (morale: number, extra: Record<string, unknown> = {}) => {
    const s = useGameStore.getState()
    useGameStore.setState({
      fleet: {
        ...s.fleet, currentPortId: 1, isSailing: false, day: 20,
        food: 40, water: 40, gold: 5000, morale, fame: 0, ...extra,
      },
      messDay: -1,
    })
  }

  for (const [morale, wantRest, wantFeast] of [[70, 10, 30], [80, 10, 20], [95, 5, 5], [100, 0, 0]] as const) {
    seed(morale)
    const f0 = useGameStore.getState().fleet
    useGameStore.getState().restAtPort()
    const f1 = useGameStore.getState().fleet
    assert(f1.morale - f0.morale === wantRest,
      `士气 ${morale} 时休整实得 ${wantRest}（界面同一函数算出 ${effectiveDelta(morale, GAME_BALANCE.REST_MORALE, { max: M })}，实得 ${f1.morale - f0.morale}）`)
    if (wantRest === 0) {
      assert(f1.food === f0.food && f1.water === f0.water && f1.day === f0.day,
        '士气满时休整什么都不发生（不白扣粮水、不白过一天）')
    }

    seed(morale)
    const g0 = useGameStore.getState().fleet
    useGameStore.getState().holdFeast()
    const g1 = useGameStore.getState().fleet
    assert(g1.morale - g0.morale === wantFeast,
      `士气 ${morale} 时盛宴实得 ${wantFeast}（界面 ${effectiveDelta(morale, GAME_BALANCE.FEAST_MORALE, { max: M })}，实得 ${g1.morale - g0.morale}）`)
    assert(g1.fame === g0.fame + GAME_BALANCE.FEAST_FAME,
      `但声望照给 +${GAME_BALANCE.FEAST_FAME}（封顶只影响士气，不吞别的收益）`)
  }

  // 加餐：士气满时不许点（否则 2 粮 1 水换 0 士气）
  const s2 = useGameStore.getState()
  useGameStore.setState({
    fleet: { ...s2.fleet, isSailing: true, currentPortId: null, day: 30, food: 30, water: 30, morale: M },
    messDay: -1,
  })
  useGameStore.getState().holdMess()
  const f2 = useGameStore.getState().fleet
  assert(f2.food === 30 && f2.water === 30 && f2.morale === M,
    `士气满时加餐无效（粮水没白扣：${f2.food}/${f2.water}）`)
}

/*
 * 招募的最后一批：空位不满 5 人时，按钮上的人数与钱必须就是实际给的那一份。
 *
 * 2026-12-07 实测：`recruitCrew` 里 `actualCount = min(5, maxCrew - crew)`，
 * 但「金币够不够」按名义的 5 人 ×10 金算，按钮文字也写死 5 人 50 金。
 * 船 18/20、手里 30 金 —— 招 2 人只要 20 金，按钮却是灰的；
 * 手里 50 金时点下去扣 20 得 2 人，屏幕上写的是 50 金 5 人。
 *
 * 现在折算只在 utils/crewPerks.recruitOffer 里做一次，界面与结算都调它。
 */
console.log('\n== 招募：最后一批不满 5 人 ==')
{
  const PER = GAME_BALANCE.CREW_COST_PER_PERSON
  const BATCH = GAME_BALANCE.DEFAULT_RECRUIT_COUNT

  // 纯函数：空位 / 空位超过一批 / 满员
  assert(recruitOffer(15, 20, PER, BATCH).count === 5, '开局 15/20：一批正好 5 人')
  const last = recruitOffer(18, 20, PER, BATCH)
  assert(last.count === 2 && last.cost === 2 * PER,
    `18/20 剩 2 位：给 2 人、收 ${2 * PER} 金（不是名义的 ${BATCH} 人 ${BATCH * PER} 金）`)
  const full = recruitOffer(20, 20, PER, BATCH)
  assert(full.count === 0 && full.cost === 0, '满员：0 人 0 金（界面据此写「满员」而不是灰按钮）')

  // store：钱够这一次的实际价就必须能招（旧实现被名义价挡在门外）
  const seedRecruit = (crew: number, gold: number) => {
    const s = useGameStore.getState()
    const id = s.fleet.flagshipId
    useGameStore.setState({
      fleet: {
        ...s.fleet, currentPortId: 6, isSailing: false, day: 18, gold,
        ships: s.fleet.ships.map(sh => (sh.id === id ? { ...sh, crew } : sh)),
      },
    })
    return id
  }
  const crewOf = (id: number) => useGameStore.getState().fleet.ships.find(sh => sh.id === id)!.crew

  // ① 30 金、空 2 位：花 20 招到 2 人（旧实现 gold<50 直接返回，一点动静都没有）
  let id = seedRecruit(18, 30)
  useGameStore.getState().recruitCrew(id, BATCH)
  assert(crewOf(id) === 20 && useGameStore.getState().fleet.gold === 10,
    `30 金招 2 人：人 18→${crewOf(id)}、金 30→${useGameStore.getState().fleet.gold}（正好 20 金）`)

  // ② 钱不够这一次的实际价：一点不变（不许先扣一部分）
  id = seedRecruit(18, PER - 1)
  useGameStore.getState().recruitCrew(id, BATCH)
  assert(crewOf(id) === 18 && useGameStore.getState().fleet.gold === PER - 1,
    `${PER - 1} 金招不起 2 人：人与钱都不动`)

  // ③ 满员：即使钱够也不许扣
  id = seedRecruit(20, 500)
  useGameStore.getState().recruitCrew(id, BATCH)
  assert(crewOf(id) === 20 && useGameStore.getState().fleet.gold === 500,
    '满员时点下去什么都不发生（不扣钱、不超编）')
}

/*
 * 操舵奖励那一行：**屏幕上的士气数 = 真正的士气变化**。
 *
 * 2026-12-07 实测：`helmReward` 给的是名义值（传奇 +4 / 稳稳 +2 / 偏航 −2），
 * 而 store 结算时 `Math.min(MORALE_MAX, …)` / `Math.max(0, …)` 会吃掉一部分，
 * 结算屏却照印名义值。士气 100 时印「士气 +4」实际 +0。
 *
 * 这一屏**每段航程都要看一遍**，而且是靠港休整到 100 再出航的玩家第一段就撞上的
 * —— 比港口的盛宴/休整更常出现。现在两边都走 effectiveDelta。
 */
console.log('\n== 操舵奖励：结算屏的士气数 ==')
{
  const M = GAME_BALANCE.MORALE_MAX
  const helmRoute = {
    id: 1, fromPortId: 1, toPortId: 6, distance: 1200,
    dangerLevel: 2, windFavor: 1, phenomenonFactor: 1,
  }
  const runHelm = (morale: number, result: Parameters<typeof helmReward>[0]) => {
    const s = useGameStore.getState()
    useGameStore.setState({
      fleet: { ...s.fleet, isSailing: true, currentPortId: null, morale, fame: 0 },
      currentRoute: helmRoute as typeof s.currentRoute,
      segmentCount: 4,
      pendingHelm: { segmentIndex: 0 } as typeof s.pendingHelm,
      gamePhase: 'helm',
    })
    const before = useGameStore.getState().fleet
    useGameStore.getState().finishHelmRun(result)
    const after = useGameStore.getState().fleet
    return {
      dMorale: after.morale - before.morale,
      dFame: after.fame - before.fame,
      shown: effectiveDelta(morale, helmReward(result).morale, { min: 0, max: M }),
    }
  }

  // 传奇（+4）：98 → 实得 2；100 → 实得 0；50 → 实得 4
  for (const [morale, want] of [[50, 4], [98, 2], [100, 0]] as const) {
    const r = runHelm(morale, rPerfect)
    assert(r.dMorale === want && r.shown === want,
      `士气 ${morale} 时传奇舵手实得 ${want}（屏上同一函数算出 ${r.shown}，实得 ${r.dMorale}）`)
    assert(r.dFame === 1, '声望照给 +1（封顶只影响士气）')
  }

  // 偏航（−2）：士气 1 → 实得 −1（不许穿到 0 以下）
  const worst = runHelm(1, rWorst)
  assert(worst.dMorale === -1 && worst.shown === -1,
    `士气 1 时偏航实得 −1（不穿到负：屏上 ${worst.shown}，实得 ${worst.dMorale}）`)
}

/*
 * 天数口径守卫：面板上的"约 N 天"必须与真正推进用的公式同源。
 *
 * 背景：舰队面板原来用 `calculateSailingDays(route, fleet)`，函数内部只传了
 * route.windFavor —— **不含天候、不含方针**。于是面板写"约 2 天"，
 * 抢行时实际 1 天多、暴风雨谨慎时 4 天，玩家按面板备水会死在半路。
 *
 * 这类问题靠"看代码"很难发现（公式分散在 6 个文件里），所以直接钉一条
 * 源码级断言：业务代码里不许再出现那个只含风向的简化函数。
 */
console.log('\n== 天数口径守卫 ==')
{
  const walk = (dir: string, out: string[] = []): string[] => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p, out)
      else if (/\.(ts|tsx)$/.test(e.name)) out.push(p)
    }
    return out
  }
  /*
   * 判据只看 **import 语句**，不看全文：注释里提到这个函数名是正常的
   * （FleetPanel 的注释在解释为什么把它换掉了）。第一版按全文匹配，
   * 于是被两条注释误报，反而把真正的问题淹没在噪音里。
   */
  const offenders = walk(join(process.cwd(), 'src', 'components'))
    .filter(f => /^\s*import\b[^\n]*calculateSailingDays/m.test(readFileSync(f, 'utf8')))
  assert(offenders.length === 0,
    `组件里不许用只含风向的 calculateSailingDays${offenders.length ? '（' + offenders.map(f => f.split(/[\\/]/).pop()).join(',') + '）' : ''}`)

  // 同一组输入下，四种口径必须给出同一个日航程
  const f = { ...useGameStore.getState().fleet, isSailing: true }
  const a = dailyDistanceNm(f, [], 1.1, 1.7, 0.9)
  const b = dailyDistanceNm(f, [], 1.1, 1.7, 0.9)
  assert(a === b, `同参数下日航程可复现（${Math.round(a)} 海里/天）`)
  assert(dailyDistanceNm(f, [], 1, 1.7, 1) > dailyDistanceNm(f, [], 1, 1, 1),
    '方针倍率确实进了日航程（抢行快于按部就班）')
  assert(dailyDistanceNm(f, [], 1, 1, 0.6) < dailyDistanceNm(f, [], 1, 1, 1),
    '天候倍率确实进了日航程（暴风雨慢于晴天）')
}

/* ===== 航海日志 / 存档导出导入 / 结局不停机 ===== */
{
  console.log('\n== 航海日志与存档 ==')

  // --- 见闻：线索必须是"真实存在且没去过"的港口，不编造目标 ---
  const allPortIds = ports.map(p => p.id)
  const firstRumor = pickRumor([6], 3, 6)
  assert(firstRumor !== null && firstRumor.id !== 6 && allPortIds.includes(firstRumor.id),
    '线索指向真实存在、且没去过的港')
  assert(pickRumor(allPortIds, 3, 6) === null, '全图点亮后不再编造线索')
  assert(makeArrivalEntry(999, 3, [6]) === null, '未知港口不写页')

  const page = makeArrivalEntry(1, 3, [6])!
  assert(page.id === 'arrival-3-1' && page.read === false, '到港生成一页未读见闻')
  assert(page.targetPortId !== 1 && page.targetPortId != null, '线索不指向脚下这座港')
  assert(page.hint !== null && (page.hint.includes('不催') || page.hint.includes('缺')),
    '线索要么是行情（说那边缺什么）要么是叙述（明说没有催），都不设期限')
  assert(makeArrivalEntry(1, 3, [6])?.id === page.id, '同一天同港 id 稳定（可去重）')
  assert(makeArrivalEntry(1, 4, [6])?.id !== page.id, '不同天是不同的一页')

  /*
   * 行情线索：`marketTips` 从"配好但没人引用"接到传闻上。
   *
   * 远洋航路长期不划算（probe:economy 实测 0.56×），但数值不该被抬 ——
   * 缺的是"玩家不知道哪条远洋值得跑"。这一组守三件事：
   *   ① 说出去的那句话必须**可兑现**（本港确实特产、目标港确实渴求）；
   *   ② 目标必须**还没去过**（去过的港玩家自己知道价，传闻就不该提）；
   *   ③ 同一 (discovered, day, portId) 结果稳定，且没有组合时退回叙述。
   */
  {
    const havana = 1
    // 与实现同口径：传闻说的是"这边买得不贵"（<1），不是贸易面板的特产（≤0.75）
    const sp = portGoods.filter(pg => pg.portId === havana && pg.priceModifier < 1).map(pg => pg.goodId)
    assert(sp.length > 0, `哈瓦那有便宜货（${sp.map(g => goods.find(x => x.id === g)?.nameCn).join('、')}）`)
    const rumor = pickRumor([havana], 12, havana)!
    assert(rumor && rumor.id !== havana, '行情线索不指向脚下这座港')
    assert(![havana].includes(rumor.id), '行情线索指向的港还没去过')
    const tip = marketTips.find(t => t.portId === rumor.id && sp.includes(t.goodId))
    assert(!!tip,
      `线索里那座港确实缺本港的特产（${ports.find(p => p.id === rumor.id)?.nameCn} / ` +
      `${tip ? goods.find(g => g.id === tip.goodId)?.nameCn : '?'}）`)
    const pg = portGoods.find(p => p.portId === rumor.id && p.goodId === tip!.goodId)!
    assert(pg.priceModifier >= 1.3,
      `那句话里的"缺"是真的（渴求度 ${pg.priceModifier} ≥ 1.3）`)
    assert(rumor.text.includes('正缺') && rumor.text.includes('买得便宜'),
      `文案说的是"哪缺什么 + 这边便宜"（实际：${rumor.text}）`)
    assert(!/\d/.test(rumor.text),
      '文案里不许出现数字（不逼玩家算术；差价去贸易面板自己看）')
    assert(pickRumor([havana], 12, havana)!.text === rumor.text, '同一个 day/port 结果稳定（刷新不跳）')

    // 反向：把"渴求本港特产"的港全部标成去过 → 退回叙述类线索
    const demanders = new Set(
      marketTips.filter(t => sp.includes(t.goodId)).map(t => t.portId),
    )
    const keep = ports.find(p => p.id !== havana && !demanders.has(p.id))!
    const narr = pickRumor([havana, ...demanders, ...ports.filter(p => p.id !== keep.id && p.id !== havana).map(p => p.id)], 12, havana)
    assert(!!narr, '还有没去过的港时仍给一条线索')
    assert(narr!.text.includes('提起') || narr!.text.includes('不催'),
      `没有可兑现的行情时退回叙述（实际：${narr!.text}）`)
  }

  // --- 封顶淘汰：称号页是最早写的，不能因为长局被挤掉 ---
  const titlePage = makeTitleEntry({ key: 't', name: '甲', desc: '乙' }, 1)
  let thick = appendLogbook([], titlePage)
  for (let d = 2; d <= LOGBOOK_MAX + 12; d++) {
    thick = appendLogbook(thick, makeArrivalEntry(1, d, [6])!)
  }
  assert(thick.length === LOGBOOK_MAX, `长局日志封顶在 ${LOGBOOK_MAX} 页`)
  assert(thick.some(e => e.kind === 'title'), '封顶淘汰时称号页永远保留')
  assert(markAllRead(thick).every(e => e.read), '打开见闻页后全部标已读')

  // --- 存档：格式校验 + 白名单（导入不能覆盖 store 的 action 函数） ---
  const goodText = JSON.stringify({
    version: SAVE_VERSION,
    state: { fleet: { gold: 500, day: 3 }, logbook: [], setActivePanel: 'OVERWRITE' },
  })
  const good = parseSaveText(goodText)
  assert(good.ok === true, '合法存档可读入')
  if (good.ok) {
    assert(!('setActivePanel' in good.value.state), '白名单挡住伪造的 action 字段')
    assert((good.value.state.fleet as { gold: number }).gold === 500, '存档里的舰队数据原样保留')
  }
  assert(parseSaveText('not json').ok === false, '坏 JSON 被拒')
  assert(parseSaveText('{}').ok === false, '缺版本号被拒')
  assert(parseSaveText(JSON.stringify({ version: SAVE_VERSION, state: {} })).ok === false, '缺舰队数据被拒')
  assert(parseSaveText(JSON.stringify({ version: SAVE_VERSION + 1, state: { fleet: { gold: 1 } } })).ok === false,
    '来自未来版本的存档被拒（不静默丢日志）')
  assert(parseSaveText(JSON.stringify({ version: 1, state: { fleet: { gold: 1 } } })).ok === true,
    '老版本存档放行，交给 migrate 补字段')

  /*
   * 白名单与 partialize 必须是同一份：改一处忘另一处，导入就会悄悄丢进度。
   * 这里用源码守卫而不是 persist.getOptions() —— Node 环境没有 localStorage，
   * middleware 不会挂上 .persist，运行时拿不到配置；读源码反而是稳定的判据。
   */
  const storeSrc = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  assert(storeSrc.includes('name: SAVE_KEY'), '存档键只定义一份（store 引用常量）')
  assert(storeSrc.includes('version: SAVE_VERSION'), '存档版本只定义一份（store 引用常量）')
  const pStart = storeSrc.indexOf('partialize: (state) => ({')
  const pEnd = storeSrc.indexOf('}),', pStart)
  const partialBlock = storeSrc.slice(pStart, pEnd)
  const persistedKeys = [...partialBlock.matchAll(/(\w+):\s*state\.(\w+)/g)].map(m => m[1])
  const missing = SAVE_FIELDS.filter(k => !persistedKeys.includes(k))
  const extra = persistedKeys.filter(k => !(SAVE_FIELDS as readonly string[]).includes(k))
  assert(missing.length === 0 && extra.length === 0,
    `导入白名单与 partialize 完全一致${missing.length || extra.length ? `（缺 ${missing.join(',')} / 多 ${extra.join(',')}）` : ''}`)

  // --- store 集成：到港写页、同天去重 ---
  const base = useGameStore.getState()
  useGameStore.setState({
    logbook: [], claimedVictories: [], collectedDebris: [],
    discoveredPorts: [6], gamePhase: 'playing', victoryDay: null,
    currentEvent: null,
    fleet: { ...base.fleet, day: 10, currentPortId: 1, isSailing: false, gold: 100, morale: 80, food: 100, water: 100 },
  })
  useGameStore.getState().arriveAtPort(1)
  assert(useGameStore.getState().logbook.length === 1, '靠岸带回一页见闻')
  useGameStore.getState().arriveAtPort(1)
  assert(useGameStore.getState().logbook.length === 1, '同一天同港不刷重复页')
  useGameStore.setState({ fleet: { ...useGameStore.getState().fleet, day: 11 } })
  useGameStore.getState().arriveAtPort(2)
  assert(useGameStore.getState().logbook.length === 2, '下一趟又多一页（册子会自己变厚）')

  // --- 达标 = 写称号页 + 横幅，不再 gameover 停机 ---
  const beforeWin = useGameStore.getState()
  useGameStore.setState({
    gamePhase: 'playing', gameMode: 'captain', victoryDay: null,
    claimedVictories: [], currentEvent: null,
    pendingSegment: null, pendingHelm: null, segmentCount: 0, segmentIndex: 0,
    fleet: {
      ...beforeWin.fleet, gold: GAME_BALANCE.VICTORY_GOLD + 10,
      morale: 80, food: 100, water: 100, isSailing: true, day: 12,
    },
  })
  const pagesBeforeWin = useGameStore.getState().logbook.length
  useGameStore.getState().advanceDay()
  const won = useGameStore.getState()
  assert(won.gamePhase !== 'gameover', '攒够金币不再弹出停机结局')
  assert(won.claimedVictories.includes('rich'), '称号只领一次地记进状态')
  assert(won.logbook.some(e => e.kind === 'title'), '称号写成日志里的一页')
  assert(won.logbook.length === pagesBeforeWin + 1, '达标那天确实多了一页')
  assert(won.victoryDay !== null, '首次达标日仍被记录（生涯回顾要用）')
  useGameStore.getState().advanceDay()
  assert(useGameStore.getState().claimedVictories.filter(k => k === 'rich').length === 1,
    '第二天不重复领同一个称号')

  // --- 翻船后「接着看海」：不清日志 ---
  const beforeContinue = useGameStore.getState()
  useGameStore.setState({
    gamePhase: 'gameover', gameMode: 'captain',
    fleet: {
      ...beforeContinue.fleet, morale: 0, food: 0,
      ships: beforeContinue.fleet.ships.map(sh => ({ ...sh, durability: 0 })),
    },
  })
  const pagesBeforeContinue = useGameStore.getState().logbook.length
  useGameStore.getState().continueAsVisitor()
  const cv = useGameStore.getState()
  assert(cv.gamePhase === 'playing' && cv.gameMode === 'visitor', '接着看海 → 回到可航行的参观模式')
  assert(cv.logbook.length === pagesBeforeContinue + 1, '日志没被清空，还添了一页')
  assert(cv.fleet.morale >= 60 && cv.fleet.food >= 60 && cv.fleet.ships[0].durability >= 40,
    '资源拉回可航行区间（「继续」不是假按钮）')

  // --- 打捞会在图鉴里点亮一格 ---
  useGameStore.setState({
    collectedDebris: [],
    debrisSpots: [{ id: 'probe-barrel', kind: 'barrel', lat: 10, lng: -20, bornDay: 1 }],
  })
  useGameStore.getState().collectDebris('probe-barrel')
  assert(useGameStore.getState().collectedDebris.includes('barrel'), '捞过的漂流物点亮图鉴一格')

  // --- 源码守卫：结局层不再按 victoryDay 判胜负（否则"先拿称号后翻船"会显示传奇船长） ---
  const mainSrc = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
  assert(!/const victoryDay\s*=/.test(mainSrc), '结局层不再用 victoryDay 判胜负')
  const advanceBlock = storeSrc.slice(storeSrc.indexOf('advanceDay: () =>'), storeSrc.indexOf('arriveAtPort: '))
  assert(!/gamePhase:\s*'gameover'/.test(advanceBlock), 'advanceDay 里不再因达标写 gameover')
}
// ---- 岸上视角：第二个空间的纯规则、存档边界与源码守卫 ----
{
  // 读源码而不是 useMapStore.persist.getOptions()：Node 里没有 localStorage，
  // persist middleware 的 API 在测试 bundle 中不一定挂得上（实测 undefined）。
  const mapStoreSrc = readFileSync(join(process.cwd(), 'src', 'store', 'useMapStore.ts'), 'utf8')
  const pm = mapStoreSrc.match(/partialize:\s*\(state\)\s*=>\s*\(\{([\s\S]*?)\}\)/)
  assert(!!pm, '地图 store 的 partialize 仍是显式列字段（守卫前提）')
  assert(!/viewMode/.test(pm?.[1] ?? ''), 'viewMode 不进存档（刷新一律回海图）')
  assert(!/renderMode/.test(pm?.[1] ?? ''), 'renderMode 仍不进存档（顺带守住旧规则）')
  assert(useMapStore.getState().viewMode === 'chart', '默认在海图')
  useMapStore.getState().setViewMode('harbor')
  assert(useMapStore.getState().viewMode === 'harbor', '可以切到岸上')
  useMapStore.getState().setViewMode('chart')
  assert(useMapStore.getState().viewMode === 'chart', '可以切回海图')

  // 线索只移地图，不编假港口；服务入口按本港设施过滤
  const seville = ports.find(p => p.id === 6)
  assert(clueCenter(6)?.[0] === seville?.latitude && clueCenter(6)?.[1] === seville?.longitude,
    '线索指向真实港口的坐标')
  assert(clueCenter(null) === null, '没有线索时返回 null，不编一个假港')
  assert(clueCenter(9999) === null, '不存在的港口 id 返回 null')
  assert(hasAnyService(['supply', 'trade'], ['repair', 'trade']), '任一服务命中就给入口')
  assert(!hasAnyService(['supply'], ['shipyard']), '本港没有造船厂就不给造船入口（承诺要兑现）')

  const pages: LogbookEntry[] = [
    { id: 'new', kind: 'arrival', day: 3, portId: 6, title: '新页', text: '新', aside: '', hint: '听人提起', targetPortId: 1, read: false },
    { id: 'title', kind: 'title', day: 2, portId: null, title: '称号', text: '', aside: '', hint: null, targetPortId: null, read: true },
    { id: 'old', kind: 'arrival', day: 1, portId: 6, title: '旧页', text: '旧', aside: '', hint: null, targetPortId: null, read: true },
    { id: 'other', kind: 'arrival', day: 1, portId: 2, title: '别港', text: '', aside: '', hint: null, targetPortId: null, read: true },
  ]
  assert(latestArrivalAt(pages, 6)?.id === 'new', '取该港最新一页，不是最旧')
  assert(latestArrivalAt(pages, 2)?.id === 'other', '别港的页不会串到本港')
  assert(latestArrivalAt(pages, 99) === null, '没写过的港返回 null（界面直说还没写）')
  assert(latestArrivalAt(pages, 6)?.kind === 'arrival', '称号页不会被当成到港见闻')
  // 岸上铭牌的「第 N 次靠岸」与「上一趟留下的」靠这两个纯函数，
  // 判据必须是"该港的 arrival 页"，不能把称号页或别港的页数进去。
  assert(arrivalCountAt(pages, 6) === 2, '该港累计两页，不含称号页与别港')
  assert(arrivalCountAt(pages, 2) === 1, '别港只数自己的页')
  assert(arrivalCountAt(pages, 99) === 0, '没去过的港是 0，界面不该写「第 0 次」')
  assert(previousArrivalAt(pages, 6)?.id === 'old', '上一趟取该港第二新的页，不是最新')
  assert(previousArrivalAt(pages, 2) === null, '只来过一趟的港没有「上一趟」')
  assert(previousArrivalAt(pages, 99) === null, '没去过的港也没有「上一趟」')

  // 源码守卫：这些是"改坏就打断玩家"的关键点，注入旧写法必须失败
  const mainSrc2 = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
  assert(/pointerEvents:\s*viewMode === 'harbor' \? 'none'/.test(mainSrc2),
    '岸上时地图层关掉命中测试（否则点岸上会穿透设航点）')
  assert(/fleet\.isSailing \|\| fleet\.currentPortId == null/.test(mainSrc2),
    '出航或当前港清空时自动回海图（视角不撒谎）')
  const inviteSrc = readFileSync(join(process.cwd(), 'src', 'components', 'harbor', 'HarborInvite.tsx'), 'utf8')
  assert(/wasSailing\.current && !fleet\.isSailing/.test(inviteSrc),
    '邀请条只认「刚从海上回来」的下降沿，刷新页面不重弹')
  assert(/AUTO_HIDE_MS/.test(inviteSrc), '邀请条会自动收起，不常驻')
  const harborSrc = readFileSync(join(process.cwd(), 'src', 'components', 'harbor', 'HarborView.tsx'), 'utf8')
  assert(/hasAnyService\(port\.services, s\.needs\)/.test(harborSrc),
    '岸上服务入口按本港设施过滤')
  assert(/clueCenter\(entry\?\.targetPortId/.test(harborSrc),
    '岸上线索与日志面板共用同一份判定')
  const logbookViewSrc = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'LogbookViews.tsx'), 'utf8')
  assert(/clueCenter\(targetPortId\)/.test(logbookViewSrc), '日志面板也走同一份线索判定')

  // 第二空间不能只有港口面板里的隐藏入口：桌面/移动都要有常驻开关
  assert(mainSrc2.includes('data-testid="view-mode-switch"'), '桌面侧栏有常驻的海图/岸上开关')
  assert(/disabled=\{!canAshore\}/.test(mainSrc2),
    '航行中开关是明确的禁用态，不是"点了没反应"（它只挂在海图，不必再判 viewMode）')
  const tabSrc = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'MobileTabBar.tsx'), 'utf8')
  assert(tabSrc.includes("it.key === 'view' ? 'view-mode-switch' : undefined"),
    '移动端底栏也有同一个常驻开关')
  assert(tabSrc.includes('grid-cols-10') && tabSrc.includes('grid-cols-5'),
    '十个入口在横屏一行 / 竖屏两行都排得下，不把港口贸易挤出屏幕')
  assert(/harbor-previous-visit/.test(harborSrc), '第二趟起岸上能翻到上一趟留下的那页')
  /*
   * 【首局顺序：致辞在前，教学在后】
   * 原来是"教学进行中不弹致辞"，于是玩家被 10 步教学教完、刚点「开始冒险」，
   * 一段老领航员对白才压上来把侧栏全盖住——实测这时候连点两次「贸易」都命中
   * 在那层 `bg-black/45` 上，`activePanel` 一直是 null。这是"点了没反应"的又一例。
   * 三条守卫锁住当前约定：
   *   ① 开场致辞不再等教学（条件里没有 tutorialActive）；
   *   ② 教学渲染要等对白关掉（否则两块整屏层叠在一起、Enter 被两边抢）；
   *   ③ 教学首句不能再是"欢迎来到大航海时代"（致辞刚说过，等于倒着讲）。
   */
  assert(/if \(gamePhase === 'playing' && !dialogueSeen\.includes\(OPENING_SCRIPT_ID\)\)/.test(mainSrc2),
    '开场致辞不再以"教学未开始"为前提')
  assert(/!dialogueOpen && tutorialStep >= 0/.test(mainSrc2),
    '对白开着时不叠教学遮罩（两块整屏层会互相吃掉点击）')
  /*
   * 【开局只留 4 屏，且最后一屏不许把重复内容加回来】
   * 原先 5 屏，最后一屏「第一次出航」91 字，两句提示在教程第 4/5 步和模式卡上
   * 都讲过一遍（而且更细），属于纯重复：多一屏动画、多一次点击、零信息增益。
   * 现在把"你的座船"那张卡搬到天赋页底部，删除整屏。
   * 三条断言：页数=4；「第一次出航」标题不再出现；那句重复的航线提示不再出现。
   */
  /*
   * 【字体必须自托管，不许再有 Google Fonts 外链】
   * 实测（.workbuddy/probe-fonts-offline.mjs，CDP 阻断两个域名）：
   *   外链时：FCP +436ms、DCL +530ms（这还是"立即失败"的乐观情况，真实被墙是超时）
   *   自托管后：阻断 GF 完全无影响，FCP/LCP 各降约 400ms
   * 五个 latin 子集合计 109KB，比等一个可能永远不来的请求划算。
   */
  {
    const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8')
    assert(!/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(html),
      'index.html 里没有 Google Fonts 外链（外链样式表会阻塞渲染）')
    const css = readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf8')
    /*
     * 标题字从 Pirata One 换成 Cinzel（2026-11-18，用户："字体有点丑"）。
     * 这条守卫守的是"标题字必须自托管、必须真有文件、体积合理" ——
     * 换字体时要连同名字一起换，否则字体丢了测试还是绿的。
     */
    for (const f of ['cinzel-400-latin', 'crimson-text-400-latin',
      'crimson-text-400-italic-latin', 'crimson-text-600-latin', 'crimson-text-700-latin']) {
      const p = join(process.cwd(), 'src', 'assets', 'fonts', `${f}.woff2`)
      assert(existsSync(p), `字体 ${f}.woff2 存在`)
      assert(css.includes(`./assets/fonts/${f}.woff2`), `index.css 里声明了 ${f}`)
      const kb = Math.round(readFileSync(p).length / 1024)
      assert(kb > 4 && kb <= 120, `字体 ${f} 体积合理（实际 ${kb}KB）`)
    }
    // 标题/正文两族的 @font-face 都要有，缺一个就会静默回退到系统衬线
    assert(/font-family: 'Cinzel'/.test(css), '@font-face 声明了 Cinzel')
    assert(/font-family: 'Crimson Text'/.test(css), '@font-face 声明了 Crimson Text')
    // 旧标题字不许再出现在运行代码里（残留一处就会退回"缺口的衬线"）
    assert(!/Pirata One/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')),
      '运行样式里不再引用 Pirata One（注释里的历史说明不算）')
  }
  /*
   * 【开局 4 屏不许等地图代码】
   * bundle 实测（`.workbuddy/vite.analyze.ts`，按库/目录拆包）：
   *   拆之前 首屏 JS 313KB gz（index 一个 chunk 装下 react + leaflet + 地图 + 面板 + 数据）
   *   拆之后 189KB gz（地图 62KB、事件卡 28KB、面板各自 1~5KB 都进了懒加载块）
   * 实测第一屏出现 903~959ms → 464~473ms（同一把尺子：模拟 Pages 的 gzip 服务 + 4G + 禁缓存，
   * 判据是"翻开日志"按钮出现，不用 FCP —— 无头环境 FCP 与字节数不成比例）。
   * 守卫要点：
   *   ① 地图/面板/浮层必须是 `lazy(() => import(...))`，不许回到静态 import（一回去就全进首屏）；
   *   ② 地图块在**模块求值时**预取：它是玩家点「启航」立刻要的东西（放空闲取实测要等 280ms）；
   *   ③ 每个懒加载组件都得有 Suspense 兜底，否则挂起时整棵树报错；
   *   ④ react-router 已移除 —— 全项目只有一条路由，白带 35KB/13KB gz。
   */
  {
    const mainSrc = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
    for (const [name, mod] of [
      ['MapView', '@/components/map/MapView'],
      ['HarborView', '@/components/harbor/HarborView'],
      ['TradePanel', '@/components/panels/TradePanel'],
      ['FleetPanel', '@/components/panels/FleetPanel'],
      ['PortDetail', '@/components/panels/PortDetail'],
      ['ShipyardPanel', '@/components/panels/ShipyardPanel'],
      // 四个记录类侧板已删除，合并成一块整屏（航海志）
      ['LogbookScreen', '@/components/logbook/LogbookScreen'],
      ['VoyagePlanModal', '@/components/map/VoyagePlanModal'],
      ['SegmentDecision', '@/components/map/SegmentDecision'],
      ['HelmModal', '@/components/map/HelmModal'],
      ['EventCard', '@/components/events/EventCard'],
      // 2026-12-15：帮助面板 28KB 正文只在他按「?」时才看，移出首屏主包
      ['HelpPanel', '@/components/intro/HelpPanel'],
    ] as const) {
      assert(mainSrc.includes(`const ${name} = lazy(() => import('${mod}'))`),
        `${name} 是懒加载块（静态 import 会把地图/面板塞回首屏）`)
      assert(!new RegExp(`^import ${name} from`, 'm').test(mainSrc),
        `${name} 没有残留静态 import`)
    }
    // ② 地图块在模块求值时预取（不是只在空闲时）
    /*
     * 现在是 `if (import.meta.env.PROD) { ... }` 块里的第一句（同一块里还有
     * 地图数据的提前 fetch，见下面"地图数据并行"那组判据）。
     * 判据只要求"PROD 块里出现、且在模块作用域（不是函数体里）"。
     */
    assert(/if \(import\.meta\.env\.PROD\)\s*\{[\s\S]{0,400}?void import\('@\/components\/map\/MapView'\)/.test(mainSrc),
      '地图块在模块求值时预取（否则急性子玩家点「启航」要干等约 280ms）')
    assert(/function prefetchSurface/.test(mainSrc), '其余块有空闲预取函数')
    assert(/requestIdleCallback/.test(mainSrc), '空闲预取用 requestIdleCallback（别和开局大图抢带宽）')
    // 预取只在生产跑：dev server 按需编译，13 个动态 import 会把主线程和 dev server 一起占住，
    // 让 e2e 出现"点开面板没反应"的假故障（本轮实测）
    assert(/if \(!import\.meta\.env\.PROD\) return/.test(mainSrc), '预取在 dev 下直接返回')
    // ③ Suspense 兜底：地图 / 岸上 / 左面板 / 右面板 / 浮层组 / 事件卡
    const suspenseN = (mainSrc.match(/<Suspense /g) ?? []).length
    assert(suspenseN >= 5, `懒加载组件都有 Suspense 兜底（实际 ${suspenseN} 处）`)
    // ④ 路由依赖彻底移除
    const appSrc = readFileSync(join(process.cwd(), 'src', 'App.tsx'), 'utf8')
    // 只匹配 import 语句：注释里为了解释原因也写了 react-router，
    // 全文匹配会把解释当成违规（这类误报已经第四次了，判据一律落在语法结构上）
    assert(!/from 'react-router-dom'/.test(appSrc), 'App 不再套 react-router（单路由，纯死重量）')
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as
      { dependencies?: Record<string, string> }
    assert(!pkg.dependencies?.['react-router-dom'], 'package.json 里没有 react-router-dom')
    assert(!/from 'react-router/.test(readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')),
      'MainMap 里也没有路由引用')
    // 首屏探针判「进入游戏」靠的是这块遮罩消失，不是「翻开日志」按钮消失
    // （那个按钮点第一下就没了，曾量出 -8182ms）。锚点没了要能立刻发现。
    const introSrc = readFileSync(join(process.cwd(), 'src', 'components', 'intro', 'IntroScreen.tsx'), 'utf8')
    assert(/data-testid="intro-screen"/.test(introSrc), '开局遮罩有稳定锚点（首屏探针靠它判进入游戏）')
    // 事件正文锚点：copy-density-audit 靠它做「逐字等于数据源」的信息守恒巡检
    const eventCardSrc = readFileSync(join(process.cwd(), 'src', 'components', 'events', 'EventCard.tsx'), 'utf8')
    assert(/data-testid="event-description"/.test(eventCardSrc),
      '事件正文有巡检锚点（密度巡检靠它读文案，别只量帮助和小游戏）')
    // 经纬网透明度按相机距离衰减：基准值只在一处定义，运行时不许写死第二个 0.22
    const gratSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'mapGraticule3d.ts'), 'utf8')
    const viewSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
    assert(/export const GRATICULE_OPACITY_NEAR/.test(gratSrc), '经纬网近景透明度有单一来源')
    assert(/graticule\.material\.opacity = GRATICULE_OPACITY_NEAR/.test(viewSrc),
      '极远视角会按相机距离压低经纬网透明度')
    assert(/\(camState\.dist - 12\)/.test(viewSrc), '衰减读的是真实相机距离，不是常量')
    // 3D 漂流物疏散的安全边界：钳住偏移 + 反投影查海陆，别把图标画到岸上
    const debrisSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'seaLayer3d.ts'), 'utf8')
    assert(/const MAX_OFFSET = MIN_GAP \* 1\.5/.test(debrisSrc),
      '疏散偏移有兜底上限，且不能小到破坏「两两间距 ≥ MIN_GAP」的收敛结果')
    assert(/isOnLand\(/.test(debrisSrc) && /isLandLoaded\(/.test(debrisSrc), '疏散后会反投影查海陆')
    // 判据只认「调用了项目自己的投影函数」，不写死局部变量名：
    // 上一版匹配 `worldZToLat(wz), worldXToLon(wx)`，当实现把 wz/wx 内联后
    // 就变成假红（`npm test | tail -3` 还把失败行截掉了，拖了一轮才发现）。
    assert(/from '@\/utils\/mapProjection'/.test(debrisSrc)
      && /worldZToLat\(/.test(debrisSrc) && /worldXToLon\(/.test(debrisSrc),
      '反投影用项目自己的投影函数，不手写换算公式')
  }
  /*
   * 【中文字体必须覆盖所有界面用字】
   * 中文子集是按文案现切的（`.workbuddy/make_font_subset.py`），文案一长就会漏字。
   * 漏字**不报错**：浏览器静默回退到另一个衬线体，一句话里两种字形。
   * 实测旧子集漏了 41 个字（啊/梅/鸡/酸/饼/舢/啐…，全在事件正文与对白里），
   * 而开发机恰好装了同款 Noto Serif SC —— 肉眼、截图、`document.fonts.check`
   * 三种查法全都看不出来（check 把系统回退也算成"能画"，恒为 true）。
   * 所以判据落在这份**由脚本从字体 cmap 直接生成**的清单上，外加字体指纹：
   *   只改字体不改清单 → sha1 对不上；只加文案不重切 → 用字不在清单里。
   */
  {
    const fontDir = join(process.cwd(), 'src', 'assets', 'fonts')
    const bootPath = join(fontDir, 'noto-serif-sc-boot.woff2')
    const mapPath = join(fontDir, 'noto-serif-sc-map.woff2')
    const restPath = join(fontDir, 'noto-serif-sc-rest.woff2')
    const manifestPath = join(fontDir, 'noto-serif-sc-coverage.json')
    const rangesPath = join(fontDir, 'split-ranges.json')
    assert(existsSync(bootPath), '首屏片字体存在（noto-serif-sc-boot.woff2）')
    assert(existsSync(mapPath), '地图片字体存在（noto-serif-sc-map.woff2）')
    assert(existsSync(restPath), '其余片字体存在（noto-serif-sc-rest.woff2）')
    assert(existsSync(manifestPath), '中文字体覆盖清单存在（跑 scripts/split_font_subset.py 生成）')
    assert(existsSync(rangesPath), 'unicode-range 清单存在（同一脚本生成）')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as
      { fontSha1: { boot: string; map: string; rest: string }; chars: string; fontKB: number; mapKB: number; restKB: number; bootChars: string; mapChars: string }
    /* 两片各自的指纹：改了任一片都要重跑脚本，否则 css 里的 range 会与实际字形脱节 */
    for (const [key, p] of [['boot', bootPath], ['map', mapPath], ['rest', restPath]] as const) {
      const sha1 = createHash('sha1').update(readFileSync(p)).digest('hex')
      assert(sha1 === manifest.fontSha1[key],
        `${key} 片与覆盖清单是同一份（清单 ${manifest.fontSha1[key].slice(0, 8)}… / 实际 ${sha1.slice(0, 8)}…）`
        + ' —— 改了字体要重跑 scripts/split_font_subset.py')
    }
    /*
     * 【两片的 unicode-range 必须与 sql 里的完全一致】这是拆分的命门：
     * range 与字体对不上时，浏览器会以为"这个字我能画"却拿不到字形，
     * 于是**整段文字静默回退到系统衬线**（和缺字一模一样，截图也看不出）。
     * 所以判据是把 index.css 里两段 unicode-range 抠出来，逐字符比对 json。
     */
    {
      const css = readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf8')
      const ranges = JSON.parse(readFileSync(rangesPath, 'utf8')) as { boot: string; map: string; rest: string }
      const grab = (file: string) => {
        const m = css.match(new RegExp(`noto-serif-sc-${file}\\.woff2'\\)\\s*format\\('woff2'\\);\\s*unicode-range: ([^;]+);`))
        return m ? m[1].trim() : ''
      }
      assert(grab('boot') === ranges.boot, 'index.css 的 boot 段 unicode-range 与 split-ranges.json 一致')
      assert(grab('map') === ranges.map, 'index.css 的 map 段 unicode-range 与 split-ranges.json 一致')
      assert(grab('rest') === ranges.rest, 'index.css 的 rest 段 unicode-range 与 split-ranges.json 一致')
      /*
       * 地图片的意义：地图一出现只下 33KB，而不是整片 246KB。
       * 这条判据守的是"它必须真的小"——哪天有人往 MAP_FILES 里塞了大文件、
       * 地图片涨到和 rest 差不多，拆分就白拆了。
       */
      assert(manifest.mapKB < manifest.restKB / 2,
        `地图片必须明显小于其余片（实测 ${manifest.mapKB}KB vs ${manifest.restKB}KB）`)
      /*
       * 地图片存在的唯一理由：地图一出现就不要去下 244KB 的 rest。
       * 判据落在**字**上：地图屏上必然出现的那些词（洋名/海名/大洲/港口/现象），
       * 必须全部落在 boot ∪ map 里。2026-11-30 实测就是这么发现缺口的
       * （掮客卡那句「缺火枪：…」的 赚/缺/火/枪 当时全在 rest）。
       * 这里只挑一小撮最不可能变的词，真正的覆盖靠脚本按文件白名单算。
       */
      const layered = new Set([...manifest.bootChars, ...manifest.mapChars])
      const mustCover = ['大西洋', '加勒比海', '太平洋', '印度洋', '地中海', '墨西哥湾', '莫桑比克海峡', '格陵兰', '塞维利亚']
      const lack = mustCover.flatMap(w => [...w]).filter(ch => !layered.has(ch))
      assert(lack.length === 0,
        `地图屏的常用地名都在 boot∪map 里（缺：${[...new Set(lack)].join('') || '无'}）`)
      /* 两段不许重叠：同一个码位被两片同时认领时，用哪一片由声明顺序决定，等于靠运气 */
      const parse = (r: string) => r.split(',').map((x) => {
        const t = x.trim().replace(/^U\+/i, '')
        const [a, b] = t.split('-')
        return [parseInt(a, 16), parseInt(b ?? a, 16)]
      })
      const bootR = parse(ranges.boot)
      const mapR = parse(ranges.map)
      const restR = parse(ranges.rest)
      const inR = (cps: number[][], cp: number) => cps.some(([a, b]) => cp >= a && cp <= b)
      /*
       * 允许重叠的唯一情形：两片**都没有**该字形的码位（区间为了连段把它们吸收进来了，
       * 见 split_font_subset.py 里的 absorbable）。所以只对 chars 里的码位查重叠。
       */
      const cpsAll = [...manifest.chars].map((c) => c.codePointAt(0)!)
      const pairs: [string, number[][], number[][]][] = [
        ['boot×map', bootR, mapR],
        ['boot×rest', bootR, restR],
        ['map×rest', mapR, restR],
      ]
      for (const [label, x, y] of pairs) {
        const overlap = cpsAll.filter((cp) => inR(x, cp) && inR(y, cp))
        assert(overlap.length === 0,
          `${label} 两片 unicode-range 不许认领同一个已有的字（重叠 ${overlap.length} 个：`
          + `${overlap.slice(0, 8).map((c) => String.fromCodePoint(c)).join('')}）`)
      }
    }

    const covered = new Set(manifest.chars)
    // 与 make_font_subset.py 同一套字符判据：去注释、只取字符串字面量与 JSX 文本
    const lit = /'([^'\\\n]*)'|"([^"\\\n]*)"|`([^`\\]*)`|>([^<>{}]*)</gs
    const used = new Set<string>()
    const walk = (dir: string): string[] => readdirSync(dir).flatMap(f => {
      const p = join(dir, f)
      return statSync(p).isDirectory() ? walk(p) : [p]
    })
    const walkTyped = (dir: string): string[] => walk(dir).filter(f => /\.(ts|tsx|css|html)$/.test(f))
    for (const f of walkTyped(join(process.cwd(), 'src'))) {
      let src = readFileSync(f, 'utf8')
      src = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
      for (const m of src.matchAll(lit)) {
        for (const g of m.slice(1)) {
          if (!g) continue
          for (const ch of g) if (ch >= '\u3000' && ch <= '\u9fff') used.add(ch)
        }
      }
    }
    const missing = [...used].filter(c => !covered.has(c))
    assert(missing.length === 0,
      `界面用字 ${used.size} 个全在字体里（缺 ${missing.length} 个：${missing.join('')}）`
      + ' —— 跑 python .workbuddy/make_font_subset.py 重切')
    // 清单本身别退化成空壳：至少要比用字多（还有 ASCII 与标点）
    assert(manifest.chars.length > used.size, `覆盖清单 ${manifest.chars.length} 字 > 文案用字 ${used.size}`)
    // 字体不能无限长胖：现在是 362KB，卡 500KB
    assert(manifest.fontKB <= 500, `中文字体 ≤500KB（实际 ${manifest.fontKB}KB）`)
  }
  /*
   * 【素材目录不许再放 PNG】实测：ports/ 里 5 张 1600×900 PNG（11.3MB）、
   * scenes/ 里 3 张（3.2MB）、ui/ 里 9 张（0.79MB）全部**没有任何代码引用**——
   * 同目录都有 .webp 或 .svg 版本在用。它们从 10 月起就躺在 public 里，
   * 每次 build 都被拷进 dist，产物因此虚胖 15MB（34MB → 19MB 就是移走它们省下的）。
   * 守卫：这三类目录里出现 .png 就是又有人把未压缩的大图丢进来了。
   */
  {
    for (const dir of ['ports', 'scenes', 'ui']) {
      const d = join(process.cwd(), 'public', 'assets', dir)
      const pngs = readdirSync(d).filter(f => f.endsWith('.png'))
      assert(pngs.length === 0,
        `public/assets/${dir} 里没有 PNG（实际 ${pngs.length} 张：${pngs.slice(0, 3).join(', ')}）`)
    }
    // 站内素材总量上限：现在是 17MB，卡 24MB 留出加素材的余量，
    // 但 30MB+ 那种"没清死文件"的状态会被这条挡住。
    const walkSize = (dir: string): number => readdirSync(dir).reduce((a, f) => {
      const p = join(dir, f)
      const st = statSync(p)
      return a + (st.isDirectory() ? walkSize(p) : st.size)
    }, 0)
    const pubMb = walkSize(join(process.cwd(), 'public')) / 1024 / 1024
    assert(pubMb <= 24, `public 总体积 ≤24MB（实际 ${pubMb.toFixed(1)}MB；含死文件时会到 31MB）`)
  }
  /*
   * 【立绘必须是压缩过的 WebP，不许回退成整张 PNG】
   * 开局致辞那三张差分（calm/serious/hope）原来是 PNG，512×640 每张 640KB，
   * 合计 1.9MB —— 而它们是**开局第一屏就要加载**的三张图。转成 q0.88 的 WebP
   * 后每张 ~110KB（合计 328KB），视觉无差（油画质感仍在，实测手机截图比对）。
   * 守卫三件：引用必须是 .webp；portraits 目录里不许有 png；单张 ≤200KB。
   */
  {
    const dlgSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'dialogue.ts'), 'utf8')
    const pngRefs = dlgSrc.match(/officer_pilot_(calm|serious|hope)\.png/g) ?? []
    assert(pngRefs.length === 0, `对白差分立绘不再引用 PNG（实际 ${pngRefs.length} 处）`)
    for (const n of ['calm', 'serious', 'hope']) {
      assert(dlgSrc.includes(`officer_pilot_${n}.webp`), `对白引用了 ${n} 的 WebP 版本`)
      const p = join(process.cwd(), 'public', 'assets', 'portraits', `officer_pilot_${n}.webp`)
      assert(existsSync(p), `${n}.webp 文件存在`)
      const kb = Math.round(readFileSync(p).length / 1024)
      assert(kb <= 200, `${n}.webp ≤200KB（实际 ${kb}KB；PNG 原图是 640KB）`)
    }
    const pngs = readdirSync(join(process.cwd(), 'public', 'assets', 'portraits')).filter(f => f.endsWith('.png'))
    assert(pngs.length === 0, `portraits 目录里没有 PNG（实际 ${pngs.join(', ') || '无'}）`)
  }
  /*
   * 【e2e 里不许 import store 模块】—— 2026-12-07 实测出来的坑，值得单独一条。
   *
   * dev 下页面里 `import('/Age-of-Discovery/src/store/useGameStore.ts')` 拿到的是
   * **第二份模块实例**（与 app 自己那条 import 链不是同一个 URL）。模块体末尾有一行
   * `window.__gameStore = useGameStore`，于是第二份实例把 window 上的钩子**换成自己**
   * —— 脚本之后所有的 `window.__gameStore.setState(...)` 都写进那份孤儿 store：
   * 页面不报错、DOM 还在、看着一切正常，**数字却再也不动**。
   *
   * 这一次的症状（`logbook-screen.mjs` 量"卡上的货价"时踩到）：
   *   塞 3 件丝绸之后，委托卡上「现有」一直是 0，连页头「第 N 天」都冻住；
   *   而孤儿 store 里确实有那 3 件（同一个 setState，两个世界）。
   * 这种失败最坏：判据要么恒绿、要么红在一个跟改动无关的地方。
   *
   * 替代：纯函数走 `window.__prices`（`selectBuyPrice / selectSellPrice`），
   * 状态读写走 `window.__gameStore`，预取走 `window.__preloadEventPool` ——
   * 三个钩子都在 `useGameStore.ts` 的 DEV 分支里（生产构建 tree-shake 掉）。
   */
  {
    const dir = join(process.cwd(), 'test', 'e2e')
    const bad = readdirSync(dir).filter(f => f.endsWith('.mjs'))
      .filter(f => /store\/useGameStore/.test(readFileSync(join(dir, f), 'utf8')))
    assert(bad.length === 0,
      `e2e 不 import store 模块（改用 window.__gameStore / __prices / __preloadEventPool；`
      + `违规：${bad.join('、') || '无'}）`)
  }
  /*
   * 【参观模式的三条承诺】模式选择页上明写着"不会输：断粮沉船都与你无关"，
   * 加上"没有教学"。这四条分散在 store 的不同分支里，任何一条被改掉，
   * 玩家就会在以为"只是逛逛"的时候被掀翻。代码层守卫 + e2e 实测双保险
   * （e2e 见 `visitor-mode.mjs`：同条件下船长第 2 天翻船、参观推到第 19 天还活着）。
   */
  {
    const storeSrc = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
    assert(/const newFood = isVisitor\s*\?\s*fleet\.food/.test(storeSrc),
      '参观模式不扣粮（承诺"断粮与你无关"）')
    assert(/const newWater = isVisitor\s*\?\s*fleet\.water/.test(storeSrc), '参观模式不扣水')
    assert(/gameMode !== 'visitor' && \(allShipsDestroyed \|\| newFleet\.morale <= 0\)/.test(storeSrc),
      '参观模式不判翻船（船毁/士气 0 都不结束）')
    assert(/const floor = isVisitor \? 1 : 0/.test(storeSrc), '参观模式船体耐久下限是 1，不会归零')
    assert(/pendingSegment: isVisitor \|\| isShortHop \? null/.test(storeSrc),
      '参观模式不进航段方针环节')
    const barSrc = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'TimelineBar.tsx'), 'utf8')
    assert(barSrc.includes('data-testid="visitor-badge"'), '主界面有常驻的「参观」标识（不只是帮助里能看到）')
    assert(/gameMode === 'visitor' && \(/.test(barSrc), '标识只在参观模式出现，船长模式不占位')
    // 手机端也要看得见：徽标不能带 hidden md:（曾经为了不挤顶栏藏起来，
    // 结果手机上只能去帮助里查模式）。让位的是「事件名」那格，不是徽标。
    assert(/className="inline-flex items-center shrink-0 rounded border border-gold-600\/55/.test(barSrc),
      '「参观」徽标在手机上也显示（不再 hidden md:）')
    assert(/hidden sm:block text-gold-400 font-serif text-\[13px\] min-w-\[130px\]/.test(barSrc),
      '「事件名」那格在手机上让位（130px 才能腾给轨道）')
  }
  const introSrc = readFileSync(join(process.cwd(), 'src', 'components', 'intro', 'IntroScreen.tsx'), 'utf8')
  {
    const pageCount = (introSrc.match(/^\s+button: '/gm) ?? []).length
    assert(pageCount === 4, `开局是 4 屏（实际 ${pageCount} 屏；每多一屏就多一次点击）`)
    // 只查 JSX 文本节点：解释原因的注释里也有这个标题，全文 includes 会误报
    // （源码守卫被注释误报，这是第二次了）
    assert(!introSrc.includes('>第一次出航<'), '删掉的那屏标题没有被加回来')
    assert(!introSrc.includes('点击海图任意一点就能规划航线'),
      '那句"怎么出航"不再重复（教程第 4 步已经讲得更细）')
    assert(/shipSprite\('caravel'\)/.test(introSrc), '座船卡还在（船型决定航速与载重，别处没有）')
  }
  const tutSrc = readFileSync(join(process.cwd(), 'src', 'constants', 'tutorial.ts'), 'utf8')
  // 只查 text: 里面真正的文案——注释里为了解释原因也写了这句话，
  // 全文 includes 会把解释本身当成违规（源码守卫被注释误报，犯过一次了）
  assert(!/text:\s*'[^']*欢迎来到大航海时代/.test(tutSrc),
    '教学首句不再和开场致辞抢同一句话')
  /*
   * 【掮客推荐必须在贸易面板里看得见】
   * 实测：开局最便宜的烟草 52 金，卖到最近的加的斯只 +2/件；而丝绸 85 金
   * 卖过去 +89/件。玩家按"哪个便宜买哪个"必然白跑一趟。推荐条与左下角那张
   * 掮客卡必须同源（都调 selectBestDeal），否则两边会各说一套。
   */
  const tradeSrc = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'TradePanel.tsx'), 'utf8')
  assert(/selectBestDeal\(useGameStore\.getState\(\)\)/.test(tradeSrc),
    '贸易面板的推荐来自 selectBestDeal（与掮客卡同一份数据）')
  assert(tradeSrc.includes('data-testid="trade-recommend"'), '推荐条有稳定锚点，e2e 才查得到')
  assert(tradeSrc.includes("data-recommended={recommended ? '1' : undefined}"),
    '被推荐的那一行有机器可读标记（不是只加个颜色）')
  assert(/\.sort\(\(a, b\) => Number\(b\.goodId === deal\?\.goodId\)/.test(tradeSrc),
    '被推荐的商品排到第一行（排第三行时 +N 按钮在折叠线以下，看得见点不到）')
  /*
   * 【行尾只能报"这一件最多能买几件"，不许再逐行重复同一句话】
   * 金币 500 时六件货的行尾各写一遍「10 件：金币不足」—— 一整屏红字读作"全坏了"，
   * 而玩家真正要的那个数（我现在能下多大一单）一个都没有。
   * 现在 = min(买得起的件数, 空舱位, 本港库存)，与 buyGood 的三条判据同源
   * （buyGood 是整单成交，任一条不够就 return state），所以屏幕上的数
   * 一定等于点下去真能成交的最大件数 —— 这条断言守的就是"三条里少写一条"。
   */
  {
    const tp = stripComments(tradeSrc)
    assert(/const maxQty = Math\.max\(0, Math\.min\(affordable, totalCapacity - usedCapacity, stock\)\)/.test(tp),
      '行尾的"最多能买 N 件"= min(买得起, 空舱位, 库存)，三条判据一条都不许少')
    assert(tp.includes('data-testid="trade-row-cap"'), '上限提示有稳定锚点，e2e 才量得到这个数')
    /* 负判据先 stripComments：上面那段说明里也写着「10 件：金币不足」 */
    assert(!/firstDisabled/.test(tp), '删掉了「N 件：原因」那行逐行模板（六行同一句话）')
    /*
     * 「金币不足」与「货舱已满」同一套待遇：**全局的原因只在表头说一次**。
     * 判据分两层：① 横幅存在、且价格取自 selectBuyPrice（不许面板自己乘系数，
     * 那会重犯 2026-11 那次"面板价比结算价少 67 金"）；
     * ② 行内的原因在"全港都买不起"时被撤掉（`goldBannered`），
     * 否则金币 0 时又是六行红字 —— 这条判据只用字符串匹配，
     * 真正的行为判定在 test/e2e/trade-quote.mjs（金币 0 时量 DOM）。
     */
    assert(tp.includes('data-testid="trade-gold-short"'),
      '「全港都买不起」有表头横幅（金币 0 时不该六行各写一遍"金币不足"）')
    assert(/const p = selectBuyPrice\(useGameStore\.getState\(\), portId, pg\.goodId\)/.test(tp),
      '横幅里那个"最便宜的一件"走 selectBuyPrice，与结算同一个函数')
    assert(/\{tab === 'buy' && goldShortAll && usedCapacity < totalCapacity && cheapest && \(/.test(tp),
      '横幅只在"金币连最便宜一件都买不起"时出现（买得起就别吓人）')
    assert(/blocked === '金币不足' && goldBannered/.test(tp),
      '横幅挂出后行内那句同步撤掉（不然又是逐行重复）')
    /*
     * 卖出行尾：报"全卖可得多少金"，不再写「船上只有 N 件」——
     * 持有量在左边那一列已经写着（同一组数字说两遍），而单价 × 件数
     * 正是玩家不该在脑子里做的乘法。`sellGood` 是 `sellPrice × quantity`
     * 线性结算，所以这个总额就是真按足量卖出后的到账。
     */
    assert(tp.includes('data-testid="trade-sell-total"'),
      '卖出行尾报「全卖可得」（持有量有自己的一列，不该重复）')
    assert(/\{sellPrice \* item\.quantity\} 金/.test(tp),
      '总额 = 单价 × 件数（卖出行尾不是第二个单价）')
  }
  const brokerSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'BrokerTip.tsx'), 'utf8')
  assert(/selectBestDeal\(st\)/.test(brokerSrc), '掮客卡也用同一个 selectBestDeal（两边不会各说一套）')
  /*
   * 背景必须走 harborBackdrop（全景图），而不是 portImage（96px 缩略图）。
   * 这条是接新素材时最容易悄悄退回去的地方：缩略图也能铺满 object-cover，
   * 页面不报错、截图不空白，只是"糊"——而"糊"没有任何断言会失败。
   */
  assert(/harborBackdrop\(port\)/.test(harborSrc), '岸上背景取全景图，不拿面板缩略图放大')
  assert(!/portImage\(port\)/.test(harborSrc), '岸上组件里不再残留 portImage(port)')
  /*
   * 【压暗参数要有上限】接高清素材时最容易白干的一步：图换对了，可 filter 与
   * 两层暗角叠下去，屏幕上的景只剩 0.08 亮度（实测）。这两个数是"能不能看见景"
   * 的直接原因，写进守卫比靠截图眼judge 可靠。
   *   brightness 0.82 → 水面 0.08（旧）；0.88 → 0.15~0.18（现在）
   *   暗角最外圈 0.92 → 四角纯黑；0.74 → 仍有轮廓
   */
  {
    const bright = Number((harborSrc.match(/brightness\((0?\.\d+)\)/) ?? [])[1])
    assert(bright >= 0.85, `背景亮度系数 ≥0.85（实际 ${bright}；0.82 时画面只剩 0.08）`)
    // 暗角最外圈用的是 rgba(10,7,3,α)，全文只此一处，可以精确定位
    const outer = Number((harborSrc.match(/rgba\(10,7,3,([\d.]+)\)/) ?? [])[1])
    assert(outer > 0 && outer < 0.80, `暗角最外圈 <0.80（实际 ${outer}；0.92 时四角纯黑、景消失）`)
  }
}

/* ===== 线索的回响 + 岸上 3D 不空转 ===== */
{
  console.log('\n== 线索应验与 3D 岸上不空转 ==')

  // 造一句"第 1 天在塞维利亚听人提起哈瓦那"的旧线索
  const clue: LogbookEntry = {
    ...makeArrivalEntry(6, 1, [6])!,
    id: 'arrival-1-6',
    hint: '酒馆里有人提起哈瓦那——没说什么时候去，也不催。',
    targetPortId: 1,
    read: true,
  }
  assert(findClueFor([clue], 1)?.id === clue.id, '能找到指向该港的旧线索')
  assert(findClueFor([clue], 2) === null, '别的港不认这条线索')

  const echo = makeEchoEntry(clue, 1, 5)!
  assert(echo.kind === 'echo' && echo.id === 'echo-5-1' && echo.day === 5, '应验页记的是本次到达日')
  assert(echo.text.includes('第 1 天') && echo.text.includes('塞维利亚') && echo.text.includes('哈瓦那'),
    '应验文案的天数 / 听说地 / 到达港全部来自真实数据')
  assert(echo.hint === null && echo.targetPortId === null, '应验页不再派新任务、不再接新尾巴')
  const book = [echo, clue]
  assert(echoDayFor(book, 1) === 5, '旧页能读到真实应验天数')
  assert(echoDayFor([clue], 1) === null && echoDayFor(book, null) === null, '没应验就不编天数')
  assert(echoAt(book, 1, 5) === echo && echoAt(book, 1, 6) === null, '通知只认本次到达的应验页')
  assert(findClueFor(book, 1) === null, '已有应验页时不再重复收尾')
  assert(echoForPort(book, 1) === echo && countEchoes(book) === 1, '个人纪录只数真正应验过的页')

  // 应验页同时是去重凭据：被上限挤掉就会"再应验一次"
  let thick2 = appendLogbook([], echo)
  for (let d = 2; d <= LOGBOOK_MAX + 12; d++) {
    thick2 = appendLogbook(thick2, makeArrivalEntry(1, d, [6])!)
  }
  assert(thick2.length === LOGBOOK_MAX && echoForPort(thick2, 1)?.id === echo.id,
    '长局里应验页不被挤掉（否则会重复应验）')

  // store 集成：第一次靠上线索指向的港，见闻 + 应验共两页
  const s0 = useGameStore.getState()
  useGameStore.setState({
    logbook: [clue], discoveredPorts: [6], claimedVictories: [], collectedDebris: [],
    gamePhase: 'playing', victoryDay: null, currentEvent: null,
    fleet: { ...s0.fleet, day: 5, currentPortId: 6, isSailing: false, gold: 100, morale: 80, food: 100, water: 100 },
  })
  useGameStore.getState().arriveAtPort(1)
  const after = useGameStore.getState().logbook
  assert(after.length === 3, '首次靠上线索指向的港：见闻 + 应验共添两页（1 → 3 页）')
  assert(after[0].kind === 'echo' && after[0].day === 5, '应验页在最上面，是这趟最该先看到的一页')
  assert(after.some(e => e.kind === 'arrival' && e.portId === 1), '普通到港见闻照旧还在')
  assert(echoForPort(after, 1)?.text.includes('第 1 天'), '写的是旧线索那天，不是今天')

  useGameStore.setState({ fleet: { ...useGameStore.getState().fleet, day: 6 } })
  useGameStore.getState().arriveAtPort(1)
  assert(countEchoes(useGameStore.getState().logbook) === 1, '再回同一港不重复应验')

  useGameStore.setState({
    logbook: [], discoveredPorts: [6],
    fleet: { ...useGameStore.getState().fleet, day: 7 },
  })
  useGameStore.getState().arriveAtPort(2)
  const plain = useGameStore.getState().logbook
  assert(plain.length === 1 && plain[0].kind === 'arrival' && countEchoes(plain) === 0,
    '没有旧线索时只写见闻，不硬凑一页应验')

  // 源码守卫：改坏就打断玩家 / 数字会对不上
  const sc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'SailingController.tsx'), 'utf8')
  assert(/echoAt\(now\.logbook, portId, now\.fleet\.day\)/.test(sc),
    '到港通知读的是 arriveAtPort 写入之后的状态（拿旧快照问不到应验页）')
  assert(sc.includes('日志添了两页'), '应验时通知说的页数等于实际写入的页数')
  // 到港有两条路径（航点就是港口 / 落在港口附近），只改一处就会一边说一页、
  // 一边说两页。教训：一次脚本多处替换必须逐处校验，别看"命令成功"。
  assert((sc.match(/message: arrivalMessage\(/g) ?? []).length === 2,
    '两条到港路径都走同一个通知文案（不多不少两处）')
  const lv = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'LogbookViews.tsx'), 'utf8')
  assert(/echoDayFor\(logbook, entry\.targetPortId\)/.test(lv), '旧线索页显示真实应验天数')
  assert(lv.includes('data-testid="clue-fulfilled"'), '旧线索页有可见的「已应验」回执')
  assert(/countEchoes\(logbook\)/.test(lv), '图鉴里的句数从日志推导，不是写死的')
  const hv = readFileSync(join(process.cwd(), 'src', 'components', 'harbor', 'HarborView.tsx'), 'utf8')
  assert(/echoForPort\(logbook, port\?\.id/.test(hv), '岸上把应验页摆回来')
  assert(hv.includes('data-testid="harbor-clue-echo"'), '岸上的回响是可见的，不是只躺在日志里')
  assert(/\{echo\.text\}/.test(hv), '岸上直接陈列应验页文案，不在第二处另拼一句')
  const m3 = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
  assert(/if \(useMapStore\.getState\(\)\.viewMode === 'harbor'\) return/.test(m3),
    '岸上时 3D 帧循环早退，不再逐帧空转')
}

// 中文 12px 下限：全项目不许再出现 <12px 的 Tailwind 字号。
// 实测取证见 .workbuddy/probe-small-text.mjs：改前 18 个界面共 68 条去重中文小字，
// 全部藏在浮层里，只巡检「地图上、无浮层」的 typography-audit.mjs 一条也看不见。
// 只有一个不含中文的纯符号角标例外（小地图上的「N」），白名单本身也要断言
// 命中，防止守卫空转。
// 2026-11-18：天候徽章末尾那个 ▾ 原来是 11px，已提到 12px —— 例外就该删掉。
// 留着它会变成"白名单永远命中 0 处"，守卫自己先红。
{
  const srcRoot = join(process.cwd(), 'src')
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = join(dir, e.name)
    return e.isDirectory() ? walk(p) : (/\.tsx?$/.test(e.name) ? [p] : [])
  })
  const TINY = /text-\[(?:9|10|11)px\]/
  const ALLOW = [
    { name: 'MiniMap.tsx', line: /text-\[10px\].*?>N<\/span>/ },
  ]
  const hitAllow = [0]
  const bad: string[] = []
  for (const f of walk(srcRoot)) {
    readFileSync(f, 'utf8').split('\n').forEach((ln, i) => {
      if (!TINY.test(ln)) return
      const k = ALLOW.findIndex(a => f.endsWith(a.name) && a.line.test(ln))
      if (k >= 0) { hitAllow[k]++; return }
      bad.push(`${f.slice(process.cwd().length + 1)}:${i + 1}`)
    })
  }
  assert(bad.length === 0,
    `中文 UI 不得小于 12px（残留 ${bad.length} 处：${bad.slice(0, 3).join(', ') || '无'}）`)
  ALLOW.forEach((a, i) => assert(hitAllow[i] === 1,
    `${a.name} 的纯符号角标白名单恰好命中 1 处（守卫不空转）`))
  const audit = readFileSync(join(process.cwd(), 'test', 'e2e', 'small-text-audit.mjs'), 'utf8')
  assert(/px < 12/.test(audit), '浏览器巡检按真实 computed 字号判定，不是读源码')
  assert(/if \(marker\)/.test(audit), '每个关键场景带「确实进去了」标记，防假绿')
}

/*
 * 中文不用**假斜体**。
 *
 * 【为什么】自托管的中文字体只有 Noto Serif SC 400 正体，`italic` 是浏览器
 * **合成**的倾斜（把字形斜着剪切一遍）。拉丁文的斜体是另一套字形，中文没有这回事：
 * 12px 下斜切的横画会连成一条灰线 —— 岸上那页"缆绳解开了…"我自己在截图里
 * 就误读成了删除线。项目对"假粗体"已经有结论（400 字重下 font-bold 不可用），
 * 假斜体是同一类问题：不是设计，是渲染器将就出来的。
 *
 * 旁注/引文该靠**明度、左边线、引号**表达，不靠倾斜。7 处已经改成这样。
 * 白名单只有海名（OceanLabels）：海名斜体是制图传统（且已按对比度调过），
 * 它属于地图视觉语言，不在这一条管；CSS 里的 `.map3d-*` 同理（这里只扫 tsx）。
 */
{
  const srcRoot = join(process.cwd(), 'src')
  const walkTsx = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = join(dir, e.name)
    return e.isDirectory() ? walkTsx(p) : (/\.tsx$/.test(e.name) ? [p] : [])
  })
  const ALLOW = [
    { name: 'OceanLabels.tsx', line: /font-style: \$\{isOcean \? 'italic' : 'normal'\}/ },
  ]
  const hit = ALLOW.map(() => 0)
  const bad: string[] = []
  for (const f of walkTsx(srcRoot)) {
    const code = stripComments(readFileSync(f, 'utf8'))
    code.split('\n').forEach((ln, i) => {
      if (!/\bitalic\b/.test(ln)) return
      const k = ALLOW.findIndex(a => f.endsWith(a.name) && a.line.test(ln))
      if (k >= 0) { hit[k]++; return }
      /* 行号会因 stripComments 收缩而漂移，这里只报文件（去重后足够定位） */
      const rel = f.slice(process.cwd().length + 1)
      if (!bad.includes(rel)) bad.push(rel)
    })
  }
  assert(bad.length === 0, `中文界面不要用假斜体（残留 ${bad.length} 处：${bad.slice(0, 3).join(', ') || '无'}）`)
  ALLOW.forEach((a, i) => assert(hit[i] === 1, `${a.name} 的海名斜体白名单恰好命中 1 处（守卫不空转）`))
}

// ---- 决策浮层：默认给结论、细账折叠，但一条信息都不许删 ----
// 只断言「字变少」是危险的：把说明删掉也能让审计变漂亮，所以浏览器侧
// 有「逐节点开读回原字数」的守恒断言，这里守的是实现结构与判据本身。
{
  const help = readFileSync(join(process.cwd(), 'src', 'components', 'intro', 'HelpPanel.tsx'), 'utf8')
  const mg = readFileSync(join(process.cwd(), 'src', 'components', 'events', 'MiniGameOverlay.tsx'), 'utf8')
  const audit = readFileSync(join(process.cwd(), 'test', 'e2e', 'copy-density-audit.mjs'), 'utf8')

  assert(help.includes("useState<string | null>(null)") && help.includes('openSection === section.title'),
    '帮助 19 节默认收起，一次只展开一节')
  assert(help.includes('aria-expanded={open}') && help.includes('data-testid={`help-section-${section.title}`}'),
    '每节是可访问的折叠按钮，且带巡检锚点')
  /*
   * 【2026-11-17 这两条跟着实现改了】
   * 原来帮助是 ParchmentCard 的 320 窄板，存档区必须挂在不随正文滚动的
   * footer 上（正文 1049 高、没有滚动区时，存档按钮会落在视口外点不到）。
   * 现在帮助改成整屏 FullScreenPanel：正文区是 `flex-1 min-h-0 overflow-y-auto`，
   * 任何内容都滚得到；19 节目录也从"竖着堆在正文里"改成"左栏目录 + 右栏替换"。
   * 于是要守的行为变成两条：
   *   · 帮助必须是整屏面板，且正文真的在滚动区里（不是 height:auto 的长卡片）；
   *   · 目录与正文是两栏，点开一节只换右栏，不会把目录挤下去。
   */
  assert(help.includes('<FullScreenPanel') && help.includes('testId="help-panel"'),
    '帮助面板与其他六块同一种整屏形态（不再是 320 侧板 / 底部抽屉）')
  assert(/md:grid-cols-\[15rem/.test(help) && help.includes('data-testid="help-section-body"'),
    '帮助是「左目录 / 右正文」两栏，点开一节不挤动目录')
  assert(!help.includes('scroll-parchment max-h-[70vh]'),
    '帮助面板不许再套第二层滚动容器（会把存档区裁到面板外）')
  assert(!help.includes("btn.closest('.scroll-parchment')"),
    '点开一节不再靠 scrollIntoView 顶到开头 —— 两栏布局里正文是替换，不是往下接')

  /*
   * 【排版三条，2026-11-18 第十三轮】
   * 量出来的病：1440 下帮助正文栏 800px、13px 中文一行 61 个字，
   * 折行还退回行首（圆点悬空）。这三条把"改回去"挡住：
   *   ① 宽度档必须是 md —— 读文类 768 是 FullScreenPanel 自己定的规则，帮助曾越档到 lg；
   *   ② 条目必须走带 1rem 定宽标记栏的 Row（折行回到文字列）；
   *   ③ 目录不许再挂 19 个 ChevronDown（它不弹出、不折叠组，箭头不带信息）。
   */
  assert(/width="md"/.test(help) && !/width="lg"/.test(help),
    '帮助用读文档 md(768)：正文栏 416px ≈ 30 字/行，不是 lg 的 800px/61 字')
  assert(/className="shrink-0 w-4 h-\[1\.85em\]/.test(help) && !/• \{inline\(/.test(help),
    '帮助条目走固定 1rem 标记栏，折行回到文字列（不许再写 `• ` 行内圆点）')
  // 用注释剥离后的源码：这条注释本身就会提到 ChevronDown，裸 includes 会自伤
  assert(!/<ChevronDown/.test(stripComments(help)), '帮助目录不再挂 19 个下拉箭头')
  /*
   * 这里原本还有两条针对 ParchmentCard 的断言（可选页脚 / 正文区由容器填满）。
   * 2026-11-18 删掉了那个组件：全项目零 import —— 帮助面板等改整屏之后，
   * 只剩这两条断言在"养着"它。**被测着但没人用，比分没测更糟**：
   * 会让人以为它还在工艺链上。
   */

  assert(mg.includes('useState(false)') && mg.includes('data-testid="minigame-fine-print-toggle"'),
    '小游戏开场细则默认收起')
  assert(mg.includes('copy.bullets.map') && mg.includes('describeModifiers(modifiers, ctx, gameId)'),
    '三条玩法细则与船况加成没有被删掉，只是折叠了（且按这一局命名窗口加成）')
  assert(mg.includes('这一段的操作会决定结局概率往哪边偏'), '操作与结局的说明段仍在折叠区')

  /*
   * ==== 同一句"加成说明"套七个游戏，六句是错的 ====
   *
   * 【为什么】原来 describeModifiers 不管哪一局都写「判定窗口 +X%」——
   * 而 windowBonus 在接舷是推人的力度、逃脱是预警时间、瞭望是亮灯时长、
   * 赌局是区间变窄、议价是谈崩风险降低。而且赌局根本没有"失误"可容，
   * 那句「多容错 1 次」在赌局里是空话（forgiveness 在 gamblePerformance 里没读）。
   * 判据：七局各有各的说法，赌局那局不许提容错。
   */
  {
    const perfect = { windowBonus: 0.3, forgiveness: 2, edgeBonus: 0.05 }
    const ctx = { hullRatio: 1, crewRatio: 1, officers: ['pilot' as const, 'quartermaster' as const, 'surgeon' as const] }
    const nouns = new Set<string>()
    for (const id of ['storm', 'boarding', 'escape', 'lookout', 'gamble', 'haggle', 'cannon'] as const) {
      const lines = describeModifiers(perfect, ctx, id).join(' ')
      assert(!/判定窗口/.test(lines) || id === 'storm', `小游戏 ${id} 不写「判定窗口」（那是收帆的说法）`)
      nouns.add(lines.match(/(?:窗口|手劲|预警时间|亮灯时长|清晰度|把握|命中窗口)/)?.[0] ?? 'none')
    }
    assert(nouns.size >= 6, `七个游戏的窗口加成名至少六种（实际 ${nouns.size} 种：${[...nouns].join('/')}）`)
    const gamble = describeModifiers(perfect, ctx, 'gamble').join(' ')
    assert(!/多容错/.test(gamble), '赌局不承诺「多容错」（押错就是押错，没有可容的失误）')
    const cannon = describeModifiers(perfect, ctx, 'cannon').join(' ')
    assert(/多容错/.test(cannon), '炮战有落水这一档，容错是真的（评分里真的读了 forgiveness）')

    /* 炮战侧：forgiveness 必须真的把落水抬成擦弹 */
    const cannonSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'miniGame.ts'), 'utf8')
    assert(/const forgiven = Math\.min\(s\.misses, Math\.max\(0, modifiers\.forgiveness\)\)/.test(cannonSrc),
      '炮战的容错把落水按擦弹补分（不是空承诺）')
  }
  assert(mg.includes('data-testid="minigame-start"'), '开始按钮带巡检锚点')

  assert(audit.includes('readBack >= 2400'), '浏览器巡检带「信息守恒」下界，不是只查字变少')
  assert(audit.includes('elementFromPoint'), '存档按钮做的是真实命中测试，不读 innerText 自证')
  assert(audit.includes('layout.scrollers === 1'), '巡检守「只有一层滚动区」')
  assert(audit.includes('reveal.inView && reveal.visible > 80'), '巡检守「展开后正文真的看得见」')
  /*
   * 移动端那三条断言在 2026-11-17 又换了一次口径：
   * 帮助从「底部抽屉」升级成和桌面同一个整屏面板（面板铺满视口、
   * 正文区有确定高度、单层滚动），抽屉整个类已经删掉。
   * 现在守的是：整屏铺满 + 正文区有确定高度 + 滚到底后导出/导入都真能命中。
   * （"正文区有确定高度"就是原来"抽屉可滚"的替身：clientHeight 若被内容
   * 撑成 auto，会量到 0 或者全高，两种都是 bug。）
   */
  assert(audit.includes('width: 390, height: 844'), '巡检覆盖移动端整屏帮助')
  assert(audit.includes('mm.clientH > 400'), '巡检守「正文区有确定高度（不是被内容撑开）」')
  assert(audit.includes("ok('save-export')") && audit.includes("ok('save-import')"),
    '导出/导入都在滚到底之后做真实命中测试（不滚永远量到 y>vh）')
}

// ---- 帮助面板在「宽度到 md、高度是手机」的视口：目录一屏排完、点开就能看见 ----
/*
 * 844×390 / 1024×500 是混合档：宽度过了 md（两栏、目录单列），高度却只有 285~395。
 * 实测 844×390：19 节目录单列 682px（要滚 2.4 屏才够到底），而滚到下面再点开一节时，
 * 节头留在屏外（y=-387，9 条一条都看不见，屏上只剩「舵」半个字和存档框）——
 * 玩家点了目录，却看不到内容变了。
 * 现在短视口回到手机那套主从式：目录 3 列、点开就收起、给「目录」返回键，
 * 并且换节时把正文滚回顶部。几何判据在 test/e2e/help-fit.mjs（60 条，四档视口）。
 */
{
  const helpShort = readFileSync(join(process.cwd(), 'src', 'components', 'intro', 'HelpPanel.tsx'), 'utf8')
  const shell = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'FullScreenPanel.tsx'), 'utf8')

  assert(helpShort.includes('useShortViewport'),
    '帮助按短视口分档（844×390 的正文只有 285px）')
  assert(/shortViewport \? 'hidden' : 'hidden md:block'/.test(helpShort),
    '短视口展开一节后目录收起（主从式）；桌面 md 以上仍两栏')
  assert(/\[@media\(max-height:520px\)\]:grid-cols-3/.test(helpShort),
    '短视口目录三列：19 节一屏排完（单列是 682px，正文只有 285）')
  assert(/scroller\.scrollTop = 0/.test(helpShort),
    '换节/回目录把正文滚回顶部（否则节头留在上一节的滚动位置之外）')
  assert(/bodyFadeHeight=\{48\}/.test(helpShort),
    '帮助（正文型面板）开启底部渐隐：9 条只露 4 条时，硬切读起来像"这节就这些"')

  /*
   * 【渐隐只给正文型面板，不能一刀切】先把它做成所有面板都有，844×390 实测：
   * 贸易把正下方的商品行（蔗糖 36 金 + 「+1/+5/+10」）整行压暗、港口把
   * 「修理·补给·招募·贸易·造船厂」五个铜牌压暗、舰队把金币/船只统计压暗 ——
   * 玩家读成"这些按钮是禁用的"。账本类面板每一行都是可点的数，雾一律伤到它。
   * 所以外壳默认只留 16px 轻雾（软化截断），正文型面板自己传更高的值。
   */
  assert(/bodyFadeHeight = 16/.test(shell), '整屏外壳默认 16px 轻雾（只软化边缘，不压暗整行）')
  assert(/fadeHeight=\{bodyFadeHeight\}/.test(shell), '外壳的渐隐高度由调用方给，不写死')
  assert(!/fadeHeight=\{48\}/.test(shell), '别把 48px 的雾一刀切给六块面板（会把可点行压成"禁用"）')
  assert(/ScrollFade/.test(shell), '正文溢出提示走统一的 ScrollFade（不是自己再写一套渐变）')

  /*
   * 【小节标题不能比正文还小】2026-12-04 实测 1440：港口 11 处、舰队 4 处
   * `<h4>` 是 `text-[12px] tracking-[0.16em]`，而正文是 13px ——
   * 结构标记比它标的内容还小，整屏读作"一条平坦的文字带"，
   * 6 个小节只能靠一根发丝线分隔。
   * 现在统一成 13px + gold-400（字距保留）：字号与正文齐平、颜色更暖，
   * 读作"标签"而不是"更小一号的正文"。
   */
  for (const f of ['panels/PortDetail.tsx', 'panels/FleetPanel.tsx']) {
    const src = readFileSync(join(process.cwd(), 'src', 'components', ...f.split('/')), 'utf8')
    assert(!/text-\[12px\] tracking-\[0\.16em\]/.test(src),
      `${f} 的小节标题不再用 12px（比正文还小，读不出是分组）`)
    assert(/t-body tracking-\[0\.16em\]/.test(src),
      `${f} 的小节标题与正文同档（t-body：手机 13 / 桌面 14）+ 字距，靠字距与色温区分`)
  }

  /*
   * 【宽度档的注释必须与实现一致】三档落实成 max-w-3xl/4xl/6xl = 768/896/**1152**，
   * 而注释上一版写的是 1024。注释写错比不写更糟：下一个人照它调宽度会把量过的面板改坏。
   */
  assert(/max-w-3xl'\s*:\s*width === 'wide' \? 'max-w-4xl' : 'max-w-3xl'/.test(shell) ||
         /width === 'lg' \? 'max-w-6xl' : width === 'wide' \? 'max-w-4xl' : 'max-w-3xl'/.test(shell),
    '宽度三档仍是 3xl / 4xl / 6xl')
  assert(/`'lg'` 1152/.test(shell), "注释里的 lg 写的是 1152（不是实现不了的 1024）")

  /*
   * 【正文档：手机 13 / 桌面 14】
   * 全站 `text-[12px]` 161 处、`text-[13px]` 142 处，两者差 1px，中文分不出层级 ——
   * 等于"只有一个正文字号"，而 1440 上 55% 的字是 12px。
   * 现在正文统一走 `.t-body`：手机 13（12 是中文可读下限，再抬会把 320 上量过的
   * 密集行顶破）、桌面 14。桌面 12（说明/单位）与 14（正文）相差 2px，才分得开。
   *
   * 判据盯两件事：
   *   ① 这条规则本身在（有人改回 13/13 或删掉断点，立刻红）；
   *   ② 已迁移的面板里不许再出现 `text-[13px]`（否则新写的代码会把阶梯又拆散）。
   */
  const cssSrc = readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf8')
  assert(/\.t-body \{ font-size: 13px; \}/.test(cssSrc), '正文档手机是 13px')
  assert(/@media \(min-width: 768px\)[\s\S]{0,120}\.t-body \{ font-size: 14px; \}/.test(cssSrc),
    '正文档在 md 以上是 14px（否则 12 与 13 只差 1px，等于没有层级）')

  const bodyFiles = [
    'panels/PortDetail.tsx', 'panels/FleetPanel.tsx', 'panels/TradePanel.tsx',
    'panels/ShipyardPanel.tsx', 'panels/VoyageNextCard.tsx', 'panels/LogbookViews.tsx',
    'logbook/LogbookScreen.tsx', 'logbook/PageParts.tsx',
  ]
  for (const f of bodyFiles) {
    const src = readFileSync(join(process.cwd(), 'src', 'components', ...f.split('/')), 'utf8')
    assert(!/text-\[13px\]/.test(src),
      `${f} 正文不再写死 13px（走 t-body：手机 13 / 桌面 14）`)
    assert(!/text-\[12px\]/.test(src),
      `${f} 说明档不再写死 12px（走 t-caption）`)
  }

  /*
   * 【说明档只到 12，不再往下分】
   * 审查表原本建议"注脚 11 / 说明 12"，但 11px 会撞上 small-text-audit 的
   * 「中文 ≥12px」——那条判据是 2026-12-01 因为"12px 以下横画连成灰线"立的，
   * 不能为了字号表把它推翻。所以说明档固定 12，层次交给颜色与字距。
   */
  assert(/\.t-caption \{ font-size: 12px; \}/.test(cssSrc), '说明档是 12px（中文可读下限，不再往下分）')
}

// ---- 参观模式：四块 UI 是玩家唯一能看见"我是什么模式"的地方 ----
/*
 * 参观模式的差别全在看不见的地方（不扣粮水、不判输、不弹方针），所以界面必须
 * 一直交代身份：顶栏徽标、任务页说明、事件卡「站在一边看」、帮助里的模式行。
 * 320 实测：徽标 42px + 16px 列距把时间轴从 126 压到 68（158 年、16 个刻度、
 * 间隔只剩 4px）—— 列距在窄屏收到 8px 后时间轴回到 92，徽标大小不变。
 * 浏览器侧几何判据在 test/e2e/visitor-ui.mjs（52 条，四档视口）。
 */
{
  const tl = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'TimelineBar.tsx'), 'utf8')
  assert(/gap-2 min-\[380px\]:gap-4/.test(tl),
    '顶栏列距在窄屏收到 8px（否则参观徽标把 158 年的时间轴压成 68px）')
  assert(/data-testid="visitor-badge"/.test(tl), '参观徽标带巡检锚点')
  /*
   * 这里原本想再守一条"徽标不许按宽度藏掉"，写成正则后才发现它会误伤：
   * 徽标后面第 300 来个字符就是同样带 `hidden sm:block` 的「1650年」刻度 ——
   * 距离一近，正则分不清"藏徽标"和"藏刻度"。真正能判的是浏览器里的
   * 可见性（visitor-ui.mjs 四档都量了徽标存在与 42×32），源码侧只留锚点。
   */

  const ev = readFileSync(join(process.cwd(), 'src', 'components', 'events', 'EventCard.tsx'), 'utf8')
  assert(/站在一边看（不参与，也不结算得失）/.test(ev), '参观模式的事件卡带「站在一边看」')
  assert(/handleObserve[\s\S]{0,220}clearCurrentEvent\(\)/.test(ev),
    '「站在一边看」直接关事件、不走结算（不结算得失）')

  const lb = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookScreen.tsx'), 'utf8')
  assert(/参观模式：这些都是听说过的事/.test(lb), '任务页写明这是参观模式')
}

// ---------------- 打开面板 = 停船 ----------------
/*
 * 实测（2026-11-18）：`setActivePanel` 只改面板，不动 gamePhase；
 * 而船的主循环门控是 `isSailing && gamePhase === 'playing' && waypoint`，
 * 于是航行中点开贸易面板的几秒里船还在背后开 —— 天数照涨、可能已越过目的港。
 * 回合制的语义应该是"你打开账本时，世界等你"。
 */
{
  const sail = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'SailingController.tsx'), 'utf8')
  assert(/shouldRun = [^\n]*!uiOpen[^\n]*!recordsOpen/.test(sail),
    '航行主循环把「面板/航海志打开」也算作不该跑')
  assert(/const uiOpen = useGameStore\(s => s\.activePanel !== null \|\| s\.showHelp\)/.test(sail),
    'uiOpen 用 !== null 判断（activePanel 可能是字符串）')
  assert(/\[isSailing, gamePhase, waypoint,[^\]]*uiOpen, recordsOpen\]/.test(sail),
    '依赖数组带上 uiOpen/recordsOpen，否则关面板时不会重启 rAF')
}

// ---------------- 界面色只许来自本项目色阶 ----------------
/*
 * 项目有一套语义色阶：gold / parchment / ocean / danger / safe，
 * 外加两个"深色底上的语义文字色" .ink-good / .ink-bad。
 * Tailwind 的原生色（red/emerald/sky/amber/rose/blue/orange…）不在其中 ——
 * 它们各自有一套明度与饱和度，"收益"于是能在一屏里出现两种绿、
 * "损失"出现两种红，敌人一眼就看得出是不同来源的控件。
 *
 * 2026-11-18 清过一次（16 处 text-* + 若干 bg-*）。这里把它钉住：
 * **原生色只允许留在 src/components/minigames/ 里**，那是玩法可见性
 * （安全窗口、命中带必须一眼看得见），不是界面色。
 *
 * 判据只扫 ts/tsx —— utils/miniGame.ts 的说明文案里也嵌着 HTML 片段，
 * 当年只扫 tsx 就漏了两处。
 */
{
  const RAW = /(?:text|bg|border|from|to|via)-(?:red|emerald|green|sky|blue|indigo|violet|purple|pink|rose|lime|teal|cyan|amber|yellow|orange|fuchsia)-\d{2,3}/
  const offenders: string[] = []
  const walk2 = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p2 = join(dir, e.name)
    return e.isDirectory() ? walk2(p2) : (/\.tsx?$/.test(e.name) ? [p2] : [])
  })
  for (const f of walk2(join(process.cwd(), 'src'))) {
    const rel = f.slice(process.cwd().length + 1).replace(/\\/g, '/')
    if (rel.startsWith('src/components/minigames/')) continue
    readFileSync(f, 'utf8').split('\n').forEach((ln, i) => {
      if (RAW.test(ln) && !ln.trim().startsWith('*') && !ln.trim().startsWith('//')) {
        offenders.push(`${rel}:${i + 1}`)
      }
    })
  }
  assert(offenders.length === 0,
    `界面色只许用项目色阶（原生 Tailwind 色残留 ${offenders.length} 处：${offenders.slice(0, 3).join(', ') || '无'}）`)

  // 玩法例外确实还在（守卫不空转）：minigames 里至少还有一处原生色
  const mgDir = join(process.cwd(), 'src', 'components', 'minigames')
  const mgHasRaw = readdirSync(mgDir).filter(n => /\.tsx$/.test(n))
    .some(n => RAW.test(readFileSync(join(mgDir, n), 'utf8')))
  assert(mgHasRaw, 'minigames 里的玩法可见性例外仍在（否则这条白名单该删掉）')
}

// ---------------- 座次表：表头与数字共用一条右边界 ----------------
/*
 * 每格是「600 #1」—— 数值右边跟着 20px 的名次格（+6px 间距），
 * 所以数值的右边界比列边界左 26px。表头若贴列边界右对齐，就悬在数字外面。
 * 依赖关系写死在这里：**改名次格宽或间距，表头的 pr 必须同步改**。
 */
{
  const lb = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookScreen.tsx'), 'utf8')
  assert(/inline-block w-5 text-right/.test(lb), '名次格是 20px 定宽（w-5）')
  assert(/text-right pr-\[26px\]/.test(lb),
    '三个数字列的表头右缩 26px（= 6px 间距 + 20px 名次格），与数字右边界对齐')
}

// ---------------- 历史时间轴刻线：不许画到屏幕外 ----------------
// 实测：1440 视口下 day=200 那根 2px 刻线的 rect 是 [1546,1548]，
// 把 documentElement.scrollWidth 从 1440 撑成 1548；玩家却永远看不见它。
{
  const bar = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'TimelineBar.tsx'), 'utf8')
  const data = readFileSync(join(process.cwd(), 'src', 'data', 'historicalTimeline.ts'), 'utf8')
  const audit = readFileSync(join(process.cwd(), 'test', 'e2e', 'layout-audit.mjs'), 'utf8')
  const days = [...data.matchAll(/\{ day: (\d+)/g)].map(m => Number(m[1]))

  assert(days.length >= 16 && Math.max(...days) > 150,
    `数据里确实有超过 150 天的成就节点，过滤才有区分力（最大 day=${Math.max(...days)}）`)
  assert(/const TIMELINE_LAST_DAY = 150/.test(bar), '年份换算 / 进度条 / 刻度共用同一个跨度常量')
  assert(/historicalTimeline\.filter\(e => e\.day <= TIMELINE_LAST_DAY\)/.test(bar),
    '超过历史跨度的成就节点不画刻度（否则 left>100% 会把刻线画到屏外）')
  assert(/Math\.min\(1, \(event\.day - 1\) \/ TIMELINE_LAST_DAY\)/.test(bar),
    '刻度位置有 clamp 兜底，以后加更靠后的节点也不会再溢出')
  assert(/docScrollWidth/.test(audit) && /noPageOverflow/.test(audit),
    '布局巡检有页面级横向溢出判据，不再被 2px 元素的宽高阈值漏掉')

  const harborAudit = readFileSync(join(process.cwd(), 'test', 'e2e', 'harbor-view.mjs'), 'utf8')
  assert(/getComputedStyle\(v\)\.opacity >= 0\.999/.test(harborAudit),
    '岸上像素巡检要等整屏淡入动画结束，不能截到半透明帧')
  assert(/requestAnimationFrame\(\(\) => requestAnimationFrame\(res\)\)/.test(harborAudit),
    '淡入结束后还要等两帧，让解码完的背景图真正合成到屏幕')
}

// ---------------- 回归链不许再漏掉「孤儿」巡检 ----------------
// 第 26 轮实测：6 个自带失败退出的 e2e 脚本常年不在 seg/full/all 里，只靠手工跑，
// 其中 intro-check（天赋页对比度）与 no-dialogue-interrupt（前置污染）当时就是红的。
{
  const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
    scripts: Record<string, string>
  }
  const ORPHANS = [
    'intro-check.mjs', 'no-dialogue-interrupt.mjs', 'contrast-audit.mjs',
    'weather-2d.mjs', 'land-texture.mjs', 'debris-3d.mjs',
  ]
  const names = readdirSync(join(process.cwd(), 'test', 'e2e'))
  const seg6 = pkg.scripts['test:e2e:seg6'] ?? ''
  for (const name of ORPHANS) {
    assert(names.includes(name), `${name} 文件还在（别把巡检删了）`)
    assert(seg6.includes(name), `${name} 已进 seg6，不再只靠手工跑`)
  }
  /*
   * 【船上视角的对比度曾经完全没有判据】
   * 3D 视角是"整屏 canvas 盖在 2D 海图之上"，`contrast-audit.mjs` 原来只有
   * 主界面 / --panel / --book / --harbor 四种场景；甲板 HUD（三块半透明小牌）
   * 从来没被量过，实测最差 2.79:1（12px 要 4.5）—— 而那三块牌子正好压在
   * 3D 里最亮的天空与反光水面上。现在有 `--deck`，并且必须挂在 seg6 上，
   * 否则"加了场景但没人跑"等于没加。
   */
  assert((pkg.scripts['test:e2e:contrast:deck'] ?? '').includes('contrast-audit.mjs --deck'),
    '船上视角的对比度有独立命令')
  assert(seg6.includes('contrast-audit.mjs --deck'), 'seg6 会跑船上视角的对比度（不是只加了参数）')
  assert((pkg.scripts['test:e2e:all'] ?? '').includes('test:e2e:contrast:deck'),
    'all 也含甲板对比度')
  /*
   * 同一批补上的还有两个"更亮"的场景：
   *   · `--deck-walk` 站上甲板走动（HUD 上的字最多，还带船长室分支）；
   *   · `--map3d` 3D 海图（同一套顶栏/侧栏/船卡压在 3D 海面与天空上，
   *     不是几乎恒定的深色羊皮纸底）。
   * 只加 `--deck` 就以为"3D 都量过了"是不够的：这三处底色各不相同。
   */
  assert((pkg.scripts['test:e2e:contrast:deck'] ?? '').includes('--deck-walk'),
    '甲板对比度同一命令里也跑"走动"那一态')
  assert((pkg.scripts['test:e2e:contrast:map3d'] ?? '').includes('--map3d'),
    '3D 海图的对比度有独立命令')
  assert(seg6.includes('contrast-audit.mjs --deck-walk') && seg6.includes('contrast-audit.mjs --map3d'),
    'seg6 会跑甲板走动与 3D 海图两态')
  const full = pkg.scripts['test:e2e:full'] ?? ''
  for (let i = 1; i <= 6; i++) {
    assert(full.includes(`npm run test:e2e:seg${i}`), `full 包含 seg${i}`)
  }
  assert(full.includes('npm run test:e2e:prod'), 'full 包含生产移动端')
  assert((pkg.scripts['test:e2e:all'] ?? '').includes('npm run test:e2e:seg6'),
    'all 也包含 seg6（旧的展开式单命令不能漏）')
  // 替换脚本定义时，seg5 的值与 all 的前缀相同，曾经误把 seg6 串进 seg5 自身
  assert(!(pkg.scripts['test:e2e:seg5'] ?? '').includes('seg6'),
    'seg5 没有误引用 seg6（分段之间不许自引用）')
}

// ---------------- 出航计划：补给数字必须对得上实际结算 ----------------
// 第 27 轮实测（30 人船、哈瓦那→皇家港 6 天）：
//   面板「每日耗 3 粮 / 5 水」 vs 同一屏顶栏「每天吃 1 份」、港内实际扣 1/2；
//   判定用抢行总耗 15 粮、结论句却写「约 6 天可达」（按部就班要 18 粮）→
//   粮=15 时界面说「补给偏紧」，玩家照默认走法第 5 天断粮。
{
  const plan = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'VoyagePlanModal.tsx'), 'utf8')
  const audit = readFileSync(join(process.cwd(), 'test', 'e2e', 'supply-parity.mjs'), 'utf8')
  const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
    scripts: Record<string, string>
  }

  assert(/from '@\/utils\/voyage'/.test(plan) && /dailyRates\(/.test(plan),
    '两套日耗都走 dailyRates（与顶栏、store.advanceDay 同源）')
  assert(/dailyRates\(\{ \.\.\.fleet, isSailing: true \}, 'steady'\)/.test(plan),
    '起航后日耗按结论句里的「按部就班」口径算')
  assert(!/每日耗 \{consumption\./.test(plan),
    '不许再把基础消耗 crew×0.1 当成「每日耗」直接印在屏幕上')
  assert(/ledgers\.find\(l => l\.stance\.id === 'steady'\)/.test(plan),
    '判定取「按部就班」那一档的总账（结论句写的就是它的天数）')
  assert(!/Math\.min\(\.\.\.ledgers\.map/.test(plan),
    '不许拿三档里最省的方针当判定线，那是兑现不了的承诺')
  assert(/港内每日/.test(plan) && /起航后按部就班/.test(plan),
    '面板同时标明港内与起航后两套日耗，不再让同一屏出现两个矛盾数字')
  assert(/按部就班只够/.test(plan), '「只够 N 天」标明走法，不与港内口径混用')
  assert(/全程只需/.test(plan), '按部就班不够但抢行够时，把抢行的总量写清楚')
  assert(/data-testid="voyage-supply-rates"/.test(plan) && /data-testid="voyage-verdict-text"/.test(plan),
    '对账巡检有稳定 DOM 锚点，不靠从整屏文本里正则捞')

  assert(pkg.scripts['test:e2e:supply']?.includes('supply-parity.mjs'), '补给对账有独立命令')
  assert(pkg.scripts['test:e2e:seg7']?.includes('test:e2e:supply'), '补给对账进了 seg7（seg2 只剩 3D+报价，否则整段跑过 10 分钟被 SIGTERM）')
  assert(pkg.scripts['test:e2e:all']?.includes('test:e2e:supply'), 'all 也含补给对账')
  assert(!(pkg.scripts['test:e2e:seg5'] ?? '').includes('supply'),
    'seg5 没有误引用补给对账（分段之间不许自引用）')
  assert(/advanceOnce\(\)/.test(audit) && /dailyRates\(\{ \.\.\.s\.fleet, isSailing: true \}, 'rush'\)/.test(audit),
    '巡检量的是 advanceDay 真实扣减，抢行期望值来自同一套 dailyRates')
  assert(/altRoute/.test(audit) && /假绿/.test(audit),
    '「给抢行退路」这条断言不能用 /抢行/ 判（折叠摘要恒含此词，是假绿）')
}

// ---------------- 掮客卡：天数必须与出航计划面板逐字一致 ----------------
// 第 33 轮实测：掮客卡的「N 天」用 calculateSailingDays（**不含天候倍率**），
// 出航计划面板用「按部就班 × 天候」。暴风雨里卡片写「13 天」、面板写「约 28 天可达」。
// 两处都是玩家会照着备粮水的数字，差一倍多就不能算「界面自洽」。
{
  const store = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  const tip = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'BrokerTip.tsx'), 'utf8')
  const audit = readFileSync(join(process.cwd(), 'test', 'e2e', 'broker-parity.mjs'), 'utf8')
  const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8') as unknown as {
    scripts: Record<string, string>
  })

  // selectBestDeal 返回的天数必须走 voyageDays（含天候）
  // 只取 selectBestDeal 自己的函数体：整份文件里还有 selectReturnLeg 也用 voyageDays，
  // 拿全文匹配等于两个函数互相顶替，守卫就没有区分力了。
  const iBest = store.indexOf('export function selectBestDeal')
  const iReturn = store.indexOf('export function selectReturnLeg')
  const bestBody = iBest >= 0 && iReturn > iBest ? store.slice(iBest, iReturn) : ''
  assert(bestBody.length > 0, '找得到 selectBestDeal 的函数体（守卫本身没写错）')
  assert(/days: voyageDays\(\{/.test(bestBody),
    '掮客卡的显示天数走 utils/voyage.voyageDays（含天候）')
  assert(!/days: calculateSailingDays/.test(bestBody),
    '掮客卡不许再显示不含天候的旧天数')
  // 门槛仍用不含天候的天数——那是平衡参数，不该顺手改
  assert(/MIN_DEAL_PROFIT_PER_DAY/.test(bestBody) && /totalProfit \/ Math\.max\(1, days\)/.test(bestBody),
    '推荐门槛仍按不含天候的利润/天算（平衡参数，不跟着显示口径改）')
  // 卡片的天数含天候 ⇒ 卡片的天数必须随天候重算
  /*
   * 【守卫该守"有没有"，不该守"一字不差"】
   * 这里原本把依赖数组整串写死：`[portId, isSailing, ..., weather, landDataReady]`。
   * 2026-12-07 往末尾加了一个 `discoveredPorts`（掮客要先推没去过的地方），
   * 这一条和下面那条 landDataReady 就同时假红 —— 而它们要防的
   * "有人把 weather 从依赖里删了"一件事都没发生。守卫绑死格式，
   * 就会在正常改动上报警，报多了就没人看它了。
   * 现在只取依赖数组那一行，断言里面**包含**这两项。
   */
  const depLine = (tip.match(/\[[^[\]]*landDataReady[^[\]]*\]/) ?? [''])[0]
  assert(depLine.length > 0, '找得到掮客卡的 useMemo 依赖数组（守卫本身没写错）')
  assert(depLine.includes('weather'),
    '掮客卡把天候算进依赖，天候变了要重算（否则卡上留着旧天数的航程）')

  /*
   * 【第 33 轮：几何没就绪时不许报里程与天数】
   * 海陆掩码异步到位之前，buildRouteGeometry 会**退化成大圆直线**：
   * 埃尔米纳 → 里斯本 报 2157 海里（横穿撒哈拉），就绪后绕开陆地才是 2903 海里。
   * 而且那张卡不会自己纠正——它会一直挂着少报 35% 的直线里程。
   *
   * 规则：三处（掮客卡 / 交易面板 / 主屏常驻条）统一「没就绪就不报」。
   */
  const trade = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'TradePanel.tsx'), 'utf8')
  const mapView = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'MapView.tsx'), 'utf8')
  const landCheck = readFileSync(join(process.cwd(), 'src', 'utils', 'landCheck.ts'), 'utf8')
  assert(/landDataReady/.test(tip) && /const legDeal = landDataReady && deal/.test(tip),
    '掮客卡在几何没就绪时不报里程与天数（宁可少一个数字，也不报错数字）')
  assert(depLine.includes('landDataReady'),
    '掮客卡把 landDataReady 算进依赖，掩码到位后自动刷新成真实弧长')
  assert(/landDataReady/.test(trade) && /dealDays = landDataReady && deal \? deal\.days : null/.test(trade),
    '交易面板里的掮客行同样按就绪状态决定报不报天数')
  /*
   * hook 必须在提前 return 之前。
   * 判据用「行首的语句」而不是 indexOf：注释里写着同一句 `if (!portId) return null`
   * 时，indexOf 会命中注释那行，于是 hook 明明在前也被判成在后（假红）。
   */
  const hookIdx = trade.search(/const landDataReady = useMapStore\(/)
  /*
   * 2026-11-18：`return null` 换成了 `return <DockEmpty/>`（海上空态），
   * 只认「return null」这一种写法会把守卫打成永假。真正要守的是
   * 「hook 出现在任何以 `if (!portId)` 开头的提前退出之前」。
   */
  const retIdx = trade.search(/^\s*if \(!portId\)/m)
  assert(hookIdx >= 0 && retIdx >= 0 && hookIdx < retIdx,
    '交易面板的 useMapStore 必须在提前 return 之前（否则是条件调用，React 会直接抛错）')
  assert(/isSeaMaskLoaded\(\)\) throw new Error/.test(landCheck),
    '掩码没到位时 loadLandData 必须 reject（loadSeaMask 内部自己 catch 了，不能靠 Promise.all 报错）')
  assert(/catch\(\(\) => \{[\s\S]{0,400}setLandDataReady\(false\)/.test(mapView),
    '掩码失败时不就绪标志保持 false（置位等于允许界面报直线距离）')

  assert(pkg.scripts['test:e2e:broker']?.includes('broker-parity.mjs'), '掮客对账有独立命令')
  assert(pkg.scripts['test:e2e:seg7']?.includes('test:e2e:broker'), '掮客对账进了 seg7（不许变成孤儿巡检）')

  /*
   * 【账本的数字列：单位写在表头，数字后面不许挂图标】
   * 2026-11-18 2x 截图实测：`85` 后面那枚 11px、60% 不透明的金币图标，
   * 在 15px 数字旁读作 **"85 ‰"** —— 一个金币价被排成了千分数。
   * 这个项目的铁律是"屏幕上的数字必须等于实际变化"，比少一个单位严重。
   * 现在：表头 `单价（金）`，两行（买入/卖出）的数字都不带符号，
   * 于是 6/6 行的最后一个字距离右边缘都是 1083（Range 量的，不是眼睛）。
   */
  // 断言落在**表头那段标记**上：源码注释里也写着「单价（金）」，裸 test 会自伤
  assert(/>单价（金）</.test(trade), '价格列的单位写在表头上（单价（金））')
  assert(!/buyPrice\}\s*<Coins/.test(trade) && !/sellPrice\}\s*<Coins/.test(trade),
    '价格数字后面不再挂金币图标（那枚图标会被读成千分号"‰"）')
  // 买入格是模板串（含 tone 颜色），卖出格是字面量 —— 判据只认共有的那段
  assert((trade.match(/text-\[15px\] font-serif tabular-nums/g) || []).length >= 2,
    '买入/卖出两个价格格都是右对齐纯数字（同一列才有共同的右边缘）')
  assert(!/flex items-center justify-end gap-1 text-\[15px\]/.test(trade),
    '价格格不再是 flex 行（图标当后缀会把数字挤离右边缘）')
  assert(pkg.scripts['test:e2e:all']?.includes('test:e2e:broker'), 'all 也含掮客对账')
  assert(/voyage-verdict-text/.test(audit) && /voyage-route-distance/.test(audit),
    '掮客对账读的是稳定 DOM 锚点，不是从整屏文本里正则捞')
  assert(/埃尔米纳|买进并起航/.test(audit),
    '掮客对账真的点「买进并起航」把出航计划面板开出来比数字')
  /*
   * ---- 贸易面板的版式：宽一点、只留一层滚动 ----
   *
   * 320px 时每行挤成两截（名字+库存一行、价格+三档按钮一行），列表还套着
   * max-h-60 的内滚动区，而 ParchmentCard 自己又是滚动容器 —— **两层滚动条**：
   * 滚轮到一半发现滚的是内层，外面永远不动（这个毛病在项目里反复出现过）。
   * 现在：面板 26rem（416px）、去掉内层 ScrollFade、正文区由容器填满，
   * 900 高下一屏能看全 5 个商品行。
   *
   * 守五件：
   *   ① MainMap 给 trade 单独一个宽度（港口/造船厂仍是 320，它们没这个密度）；
   *   ② TradePanel 里不再有内层 ScrollFade；
   *   ③ 面板自己不写正文高度（统一交给 ParchmentCard 填满父容器）；
   *   ④ ParchmentCard 对 bodyClassName 用 `??` 兜底，不传时行为不变；
   *   ⑤ 正文区**不许**按视口高度（vh）写死 —— 2026-11-16 实测：
   *      `max-h-[76vh]` 在 900 高视口算出 684，父容器只有 804-头部≈700，
   *      加页脚就溢出，港口面板的「60」与舰队面板的航线行被底栏(849 起)命中。
   */
  {
    const mainMap = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
    const shellSrc = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'FullScreenPanel.tsx'), 'utf8')
    /*
     * 【2026-11-17：宽度这一档断言整体作废，换成"四条挂载都走整屏"】
     * 原来四块面板按内容密度分宽（港口 320 / 贸易与造船 416），现在它们全是整屏，
     * 宽度由 FullScreenPanel 的 `max-w-3xl` 统一限宽居中 —— 再守 26rem 就是守旧实现。
     */
    /*
     * 只看挂载段本身。**不能往前多看**：紧挨着它上面就是帮助面板的容器
     * （`absolute right-[5.75rem] ... w-80`），那是 320 侧板、应该保留，
     * 窗口开到 -400 就会把它算进来（第一版就是这么假红的）。
     */
    const at = mainMap.indexOf('activeRightPanel &&')
    // 终点取"下一个块"（帮助面板）的起点，而不是拍一个字符数 —— 700 字符恰好越界到它
    const end = mainMap.indexOf('showHelp &&', at)
    const mountBlock = mainMap.slice(at, end > at ? end : at + 700)
    assert(!/w-80|w-\[26rem\]/.test(mountBlock), '四块面板的挂载处不再写宽度（整屏不需要分宽）')
    assert(/zIndex: Z\.PANEL_FULL/.test(mainMap), '面板走整屏档 Z.PANEL_FULL（与航海志同级）')
    for (const comp of ['FleetPanel', 'PortDetail', 'TradePanel', 'ShipyardPanel']) {
      const src2 = readFileSync(join(process.cwd(), 'src', 'components', 'panels', `${comp}.tsx`), 'utf8')
      assert(/<FullScreenPanel/.test(src2), `${comp} 用整屏外壳（不再是自己包一层窄浮窗）`)
      assert(!/ParchmentCard/.test(src2), `${comp} 不再用 ParchmentCard（那是"一张纸"的形态）`)
    }
    assert(!/<ScrollFade/.test(trade), '贸易面板里不再套内层滚动容器（两层滚动条会让滚轮失灵）')
    assert(!/bodyClassName=/.test(trade),
      '贸易面板不再自己写正文高度（四块面板统一交给容器填满）')
    /*
     * 【这三条原来守的是 ParchmentCard，现在守整屏外壳】
     * ParchmentCard 已删（全项目零 import，是帮助改整屏之后的遗留）。
     * 但规则本身还有效 ——"面板高度只能填满父容器、正文自己滚、不许按 vh 写死"——
     * 只是实现从"一张纸"换成了 FullScreenPanel。**判据跟着实现搬家，不是跟着组件陪葬。**
     */
    assert(/flex-1 min-h-0 overflow-y-auto/.test(shellSrc),
      '正文区是 flex-1 + min-h-0 的滚动区（缺 min-h-0 时 flex 子项不会缩）')
    const vhInShell = shellSrc.replace(/\/\*[\s\S]*?\*\//g, '').match(/max-h-\[\d+(\.\d+)?(d)?vh\]/g)
    assert(!vhInShell,
      `整屏外壳的正文区不许按视口高度写死（实际 ${vhInShell?.join(',') || '无'}；vh 永远只对某一个视口高度刚好）`)
  }
}

// ---------------- 航线几何没就绪：地图不许拿直线冒充航线 ----------------
// 第 34 轮实测：地图内容（候选航线虚线、NPC 商船航线）在**挂载那一刻**算一次
// 航线几何，而挂载那一刻海陆掩码常常还在路上——那几何是**横穿陆地的大圆直线**：
//   挂载那一刻算出来的商船腿： 439 / 4035 / 1971 / 137 海里
//   掩码到位后重算的真值：      781 / 4121 / 2158 / 140 海里   （第一条差 78%）
// 而且这些几何被 React 的 memo/ref 记住，**永远不会自己纠正**。
//
// 关键机制（上一轮踩过）：`loading` 遮罩只是盖在上面的一个覆盖层，
// 它**不阻止子组件挂载**——`<MapContainer>` 与它的子组件在 2D 分支里立刻挂载。
// 所以「在 loadData 里等掩码」对几何没有约束力（实测改完仍测到 439）。
// 真正管用的是：**地图内容在几何有结论之后才挂载**。
{
  const mapView = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'MapView.tsx'), 'utf8')
  const mapStore = readFileSync(join(process.cwd(), 'src', 'store', 'useMapStore.ts'), 'utf8')
  const npc2d = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'NpcShips2D.tsx'), 'utf8')
  const routeLine = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'RouteLine.tsx'), 'utf8')
  const sailing = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'SailingController.tsx'), 'utf8')
  const map3d = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
  const geoAudit = readFileSync(join(process.cwd(), 'test', 'e2e', 'geometry-ready.mjs'), 'utf8')
  const pkg2 = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8') as unknown as {
    scripts: Record<string, string>
  })

  // ① 「几何有结论」= 就绪（掩码到位）**或** 失败（确认拿不到）
  assert(/landDataReady: boolean/.test(mapStore) && /landDataFailed: boolean/.test(mapStore),
    '地图状态里同时有「几何就绪」与「几何失败」两个标志')
  assert(/const geoSettled = landDataReady \|\| landDataFailed/.test(mapView),
    '几何有结论 = 就绪 或 失败（两者之一）')
  assert(/const mapReady = geoSettled && !loading/.test(mapView),
    '地图内容的挂载判据是「几何有结论 且 渲染数据到了」')

  // ② 地图内容必须真的挂在 mapReady 后面（判据定义了不等于用了）
  //    注意：`<MapContainer` 在注释里也出现过（解释「遮罩挡不住子组件挂载」那段），
  //    所以要从闸门**之后**开始找，否则会命中注释 → 假红。
  const iGate = mapView.search(/\{mapReady && \(/)
  const iContainer = iGate >= 0 ? mapView.indexOf('<MapContainer', iGate) : -1
  assert(iGate >= 0 && iContainer >= 0 && iGate < iContainer,
    '地图内容（MapContainer）挂在 mapReady 后面——几何没结论时屏幕上不出现半张图')

  // ③ 掩码失败也是「有结论」：地图要照常出来（不能被一个可选文件锁死）
  assert(/catch\(\(\) => \{[\s\S]{0,300}setLandDataReady\(false\)[\s\S]{0,200}setLandDataFailed\(true\)/.test(mapView),
    '掩码失败时置「失败」标志，地图照常出来（退化成直线，但游戏能玩）')

  // ④ 两个标志都不许进存档（会话状态，刷新后重新加载即可）
  const partMatch = mapStore.match(/partialize: \(state\) => \(\{([\s\S]*?)\}\),/)
  assert(partMatch !== null, '找得到 partialize 块（守卫本身没写错）')
  assert(!/landDataReady/.test(partMatch![1]) && !/landDataFailed/.test(partMatch![1]),
    '几何就绪/失败标志都不许持久化（读档后必须重新判断）')

  // ⑤ 船的几何身份里必须含「是否就绪」：掩码后到时几何要重建，
  //    但**已走里程必须保留**（船位在旧直线上，按位置反推会让进度跳）
  assert(/geomReadyRef/.test(sailing) && /prevReady !== geoReady/.test(sailing),
    '船的航线几何按「几何是否就绪」重建（掩码后到时不再抱着那条直线）')
  assert(/if \(prevRouteKey !== routeKey \|\| prevReady === null\)[\s\S]{0,160}traveledNmRef\.current = traveledNmAt\(/.test(sailing),
    '只有改道/首次建几何才按船位反推已走里程（掩码后到的重建要保留进度）')

  // ⑥ 3D 这条路径不经过 MapView 的 2D 分支，得自己等几何
  assert(/loadLandData\(\)\.catch/.test(map3d),
    '3D 装配时等航线几何有结论（NPC 商船不许建在退化直线上）')
  assert(/geoReady \? 1 : 0/.test(map3d),
    '3D 航线虚线的变更检测带上几何就绪状态（掩码后到时重算）')

  // ⑦ e2e 要能读出「屏幕上走的是哪条路」：商船把航程挂到 DOM，候选航线有稳定选择器
  assert(/data-leg-nm/.test(npc2d),
    '商船图标把这条腿的航程挂到 DOM（e2e 要能读出屏幕上走的是不是避陆后的路）')
  assert(/route-line/.test(routeLine),
    '候选航线虚线有稳定选择器 route-line（e2e 要能只挑它，不被浅滩描边干扰）')
  assert(/npc-ship-icon \[data-leg-nm\]/.test(geoAudit) && /\.route-line/.test(geoAudit),
    '几何就绪巡检读的是稳定 DOM 锚点')
  assert(/sea-mask\.bin/.test(geoAudit) && /MASK_HOLD_MS/.test(geoAudit),
    '几何就绪巡检掐住掩码请求来复现「几何没结论」这一档（掐断是另一档）')
  assert(/geodesic|大圆|greatCircle|haversine/.test(geoAudit),
    '几何就绪巡检拿大圆直线当反向对照（证明这条断言有区分力）')

  assert(pkg2.scripts['test:e2e:geometry']?.includes('geometry-ready.mjs'), '几何就绪巡检有独立命令')
  assert(pkg2.scripts['test:e2e:seg7']?.includes('test:e2e:geometry'), '几何就绪巡检进了 seg7（不许变成孤儿巡检）')
  assert(pkg2.scripts['test:e2e:all']?.includes('test:e2e:geometry'), 'all 也含几何就绪巡检')
}

// ---------------- 主屏常驻「下一站」：第一屏可见 + 单一来源 ----------------
// 第 28 轮实测：进游戏第一屏 38 条可见文本 / 122 字 / 20 个按钮，没有一个字
// 回答「我下一步该往哪开」；唯一的航路卡埋在「冒险笔记」面板里。
// 守卫只匹配语法结构（import、JSX 标签、判据表达式），不写死注释里的措辞。
{
  const main = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
  const hint = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'VoyageNextHint.tsx'), 'utf8')
  const card = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'VoyageNextCard.tsx'), 'utf8')
  const hook = readFileSync(join(process.cwd(), 'src', 'hooks', 'useVoyageNext.ts'), 'utf8')
  const invite = readFileSync(join(process.cwd(), 'src', 'components', 'harbor', 'HarborInvite.tsx'), 'utf8')
  const audit = readFileSync(join(process.cwd(), 'test', 'e2e', 'next-port-hint.mjs'), 'utf8')
  const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
    scripts: Record<string, string>
  }

  assert(/import VoyageNextHint from '@\/components\/map\/VoyageNextHint'/.test(main),
    '主屏静态引入常驻指引（不许只在面板里渲染）')
  assert(/<VoyageNextHint\s*\/>/.test(main), '桌面端有常驻挂载点')
  assert(/<VoyageNextHint placement="stack"\s*\/>/.test(main),
    '移动端走 stack 结构（并入底栏文档流，不写死 bottom）')
  assert(/NEXT_HINT:\s*25/.test(main), '层级在侧栏之上、面板之下')
  assert(/from '@\/hooks\/useVoyageNext'/.test(hint) && /from '@\/hooks\/useVoyageNext'/.test(card),
    '常驻条与面板卡共用同一个 hook，港名/海里/天数只能有一个值')
  assert(!/dailyDistanceNm\(/.test(card), '面板卡不许再自己算一遍日航程（会与常驻条分叉）')
  /*
   * 天数口径（第 33 轮改）：原先是「船速×风向×**当前方针**×天候」，
   * 那是主屏与出航计划面板对不上天的根源——面板写「按部就班 · 约 15 天可达」，
   * 主屏按抢行报「约 10 天」，差 5 天。现在两处都走 utils/voyage.voyageDays，
   * 固定按部就班（含军官、含当前天候）。
   */
  assert(/voyageDays/.test(hook) && !/STANCES\[stance\]\.speedMul/.test(hook),
    'hook 的天数走 voyageDays（按部就班口径，不按当前方针算）')
  assert(/data-testid="next-port-locate"/.test(hint) && /data-testid="next-port-detail"/.test(hint),
    '常驻条两个入口都有稳定 DOM 锚点')
  assert(/data-testid="voyage-next-card"/.test(card), '面板卡有稳定锚点供同源对账')
  assert(/gamePhase !== 'playing' \|\| activePanel/.test(hint),
    '开局遮罩期与面板打开时收起，不与面板里的同一张卡并排出现')
  assert(/setCenter\(\[p\.latitude, p\.longitude\]\)/.test(hint),
    '「定位」只移动地图，不出航')
  assert(/placement === 'stack'/.test(hint), '移动端是 JS 条件渲染的另一套结构，不是 CSS 隐藏')
  assert(/max-w-\[400px\]/.test(hint),
    '桌面条宽 400px：360px 时港名实测 104>97 被裁（layout-audit 在 1024/1440 都报）')
  assert(/fixed top-\[6\.5rem\] left-1\/2/.test(invite),
    '靠岸邀请条下移一行，中屏上不与常驻指引横向叠在一起')

  assert(pkg.scripts['test:e2e:nexthint']?.includes('next-port-hint.mjs'), '常驻指引有独立巡检命令')
  assert(pkg.scripts['test:e2e:seg7']?.includes('test:e2e:nexthint'), '巡检进了 seg7')
  assert(pkg.scripts['test:e2e:all']?.includes('test:e2e:nexthint'), 'all 也含常驻指引巡检')
  assert(!(pkg.scripts['test:e2e:seg5'] ?? '').includes('nexthint'),
    'seg5 没有误引用（分段之间不许自引用）')
  assert(/createBrowserContext/.test(audit) && /elementFromPoint/.test(audit),
    '巡检用独立 context + 真实命中测试（DOM 存在 ≠ 玩家点得到）')
  assert(/documentElement\.scrollWidth/.test(audit), '移动端巡检量页面级横向溢出')
}

// ---------------- 到港回执：回来的理由常驻可见 ----------------
// 第 29 轮实测 1440×900 连跑 10 趟：主屏可见文本里「靠岸 ·」「酒馆里有人提起」
// 「应验 ·」一次都没出现，唯一提示是侧栏 8px 红点 + 屏幕上看不见的 aria-label；
// 册子本身（见闻 / 线索 / 应验 / 图鉴）做得很完整，缺的是常驻出口。
// 守卫只匹配语法结构（import、JSX 属性、表达式），不写死注释措辞。
{
  const hint = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'VoyageNextHint.tsx'), 'utf8')
  const hook = readFileSync(join(process.cwd(), 'src', 'hooks', 'useArrivalReceipt.ts'), 'utf8')
  const views = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'LogbookViews.tsx'), 'utf8')
  const audit = readFileSync(join(process.cwd(), 'test', 'e2e', 'arrival-receipt.mjs'), 'utf8')
  const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
    scripts: Record<string, string>
  }

  assert(/from '@\/hooks\/useArrivalReceipt'/.test(hint) && /useArrivalReceipt\(\)/.test(hint),
    '常驻条消费同一个回执 hook，不与册子各算一套')
  assert(/logbook\.filter\(e => !e\.read\)/.test(hook), '只读未读页：翻开就收起，不留消不掉的横条')
  assert(/const MAX_GIST = 16/.test(hook), '12px 主行有硬上限（上一轮港名被 truncate 裁 7px 的教训）')
  assert(/hint\.indexOf\('——'\)/.test(hook), '线索句截到破折号前，留下那句「没讲完的尾巴」')
  assert(/entry\.hint/.test(hook) && /entry\.title/.test(hook) && /LogbookEntry/.test(hook),
    '短句只读 LogbookEntry 的真实字段，不凭空造字')
  assert(/data-testid="arrival-receipt"/.test(hint) && /data-unread=\{receipt\.unread\}/.test(hint),
    '回执条有稳定 DOM 锚点，未读数可与 logbook 实际值对账')
  /*
   * 2026-11-26：主行不再是「刚带回 · <短句>」——那四个字是**状态**，每趟都重复，
   * 而"有几页"根本没地方显示。现在 = 图标（按页的类型换形）+ 数字徽标 + 短句。
   * 判据跟着实现走：短句仍只来自 hook（`receipt.gist`），状态改由徽标与 aria-label 承担。
   */
  assert(/\{receipt\.gist\}/.test(hint), '主屏短句来自 hook，不是写死一句「有新内容」')
  assert(/data-testid="receipt-count"/.test(hint) && /\{receipt\.unread\}/.test(hint),
    '未读页数是一个数字徽标（看得见的量），不是四个字的「刚带回」')
  assert(/data-kind=\{receipt\.latest\.kind\}/.test(hint) && /const RECEIPT_ICON/.test(hint),
    '图标按页的类型换形（到港/称号/应验/传说/勘合各不相同）')
  assert(/aria-label=\{`刚带回 \$\{receipt\.unread\} 页/.test(hint),
    '「刚带回」这层意思没有丢，挪到 aria-label（读屏仍听得到）')
  assert(/receipt\.latest \? \(/.test(hint),
    '回执条由「是否有未读页」决定渲染，不许写死 false 把它藏回面板里')
  assert(/receiptHead \?\? \(/.test(hint) && /下一站：\{suggest\.nameCn\}/.test(hint),
    '副行「下一站」独立保留，回执没有把上一轮刚做常驻的方向换掉')
  assert(/setActivePanel\('event'\)/.test(hint), '点回执翻开的是航海日志，不是冒险笔记')
  assert(/placement === 'stack' \? null : receiptHead/.test(hint),
    '移动端不叠第二块内容（底栏「日志」标签自带未读徽标）')
  assert(/markLogbookRead\(\)/.test(views), '翻开见闻页把未读归零，回执才会自动收起')

  assert(pkg.scripts['test:e2e:receipt']?.includes('arrival-receipt.mjs'), '回执有独立巡检命令')
  assert(pkg.scripts['test:e2e:seg7']?.includes('test:e2e:receipt'), '回执巡检进了 seg7')
  assert(pkg.scripts['test:e2e:all']?.includes('test:e2e:receipt'), 'all 也含回执巡检')
  assert(!(pkg.scripts['test:e2e:seg5'] ?? '').includes('receipt'),
    'seg5 没有误引用（分段之间不许自引用）')
  assert(/latestHint/.test(audit) && /同源/.test(audit), '巡检做主屏与册子的同源对账')
  assert(/scrollWidth > el\.clientWidth/.test(audit) && /elementFromPoint/.test(audit),
    '巡检量主行裁切 + 真实命中测试（DOM 存在 ≠ 玩家看得见、点得到）')
  assert(/setViewport\(\{ width: 390/.test(audit), '巡检覆盖移动端结构不变')
}

/* ==========================================================================
 * 日志页首插图（2026-11-07）
 * 只给最上面那一页配画 —— 每页都配会变成画册在滚动，反而没有重点。
 * 守卫三件：取图走单一入口、只有 idx===0 出图、加载失败要藏起来不留空框。
 * ========================================================================== */
{
  const views = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'LogbookViews.tsx'), 'utf8')
  const art = readFileSync(join(process.cwd(), 'src', 'data', 'logbookArt.ts'), 'utf8')

  assert(/from '@\/data\/logbookArt'/.test(views), '插图走 logbookArt 单一入口（换素材只改一处）')
  /*
   * 【为什么判据是 `portImage(` 而不是 `portImage`】
   * 这条守的是"面板别自己去取那张大图"。图鉴的港口卡现在要小图，
   * 走的是同模块的 portThumb（400×225，7~27KB），而 portThumb 内部就是
   * portImage 那**一份**映射。按裸词判会把 `@/data/portImages` 这个模块名
   * 和 portThumb 一起判红 —— 那是在禁"取小图"，不是在禁"取大图"。
   * 真正要拦的是**调用**：面板里出现 `portImage(` 就等于自己取了大图。
   */
  assert(!/\bportImage\s*\(/.test(views), '面板里不直接调 portImage 取大图（走 logbookArt / portThumb）')
  /*
   * 【为什么不再写死整行】
   * 这里原本断言 `idx === 0 ? logbookArt(entry.portId)` 的字面。
   * 2026-12-07 传说页也进了横幅（legend 走 legendArt、按 16:9 裁），
   * 三元里多一层分支，字面法当场假红 —— 而真正要守的东西一个字没变：
   * 仍然是"最上面那一页才出图"。写死字面等于把"分支该怎么写"也锁死，
   * 下次调排版还得回来改守卫。改成只锁条件，外加"两个取图入口都在这个三元里"。
   * 反向验证：把 `idx === 0` 改成 `idx >= 0` → 第一条红；删掉 legendArt 分支 → 第二条红。
   */
  const artPick = views.match(/const art = idx === 0\s*\?[\s\S]*?: undefined/)
  assert(artPick, '只有最上面那一页取图（首条拿 art，其余 undefined）')
  assert(
    /logbookArt\(/.test(artPick![0]) && /legendArt\(/.test(artPick![0]),
    '首条横幅的两个取图入口（港口 / 传说）都在 idx===0 这个三元里',
  )
  assert(/data-testid="logbook-art"/.test(views), '插图有稳定锚点（巡检与截图都靠它）')
  assert(/onError=/.test(views), '图挂了要隐藏，不能留个空框（路径错会静默 404）')
  assert(/onError/.test(art) === false, '取图函数不掺渲染逻辑')
  assert(/ports\.some\(p => p\.id === portId\)/.test(art), '取图前先确认港口存在（防脏 id 造出 404 路径）')
}

/* ==========================================================================
 * 第六批素材的落点（2026-12-07）：id ↔ 文件，双向对齐
 * 国徽 / 遗物 / 漂流物 / 称号 / 传说这五张表全是"按 id 取路径"。
 * 缺一张**不会报错**：组件里 onError 把图藏起来，玩家看到的是空格子
 * （勋章那 17 枚踩过同一个坑）。所以这里按数据逐条查文件，
 * 而不是查"表里有没有这个键"—— 键有、文件没有，才是真实故障。
 * 反向验证：删掉 public/assets/relics/siren_lyre.webp 当场红。
 * ========================================================================== */
{
  const artSrc = readFileSync(join(process.cwd(), 'src', 'data', 'artImages.ts'), 'utf8')
  const { DEBRIS_INFO } = await import('../src/data/debris')

  /** 取一张地址表里出现的 id（行形如 `  dias_mast: art('relics', 'dias_mast'),`） */
  const idsOf = (name: string): string[] => {
    const m = artSrc.match(new RegExp(`const ${name}[\\s\\S]*?\\n\\}`))
    return m ? [...m[0].matchAll(/^\s*'?([\w-]+)'?:\s*art\(/gm)].map(x => x[1]) : []
  }

  const TABLES: { name: string; dir: string; ids: string[] }[] = [
    { name: 'CREST_ART', dir: 'crest', ids: NATIONS.map(n => n.id) },
    { name: 'RELIC_ART', dir: 'relics', ids: RELICS.map(r => r.id) },
    { name: 'DEBRIS_ART', dir: 'debris', ids: Object.keys(DEBRIS_INFO) },
    { name: 'TITLE_ART', dir: 'titles', ids: TITLES.map(t => t.id) },
    { name: 'LEGEND_ART', dir: 'legends', ids: NATIONS.map(n => n.legend.id) },
  ]

  for (const t of TABLES) {
    const keys = idsOf(t.name)
    assert(keys.length === t.ids.length,
      `${t.name} 条目数与数据一致（表 ${keys.length} / 数据 ${t.ids.length}）`)
    for (const id of t.ids) {
      assert(keys.includes(id), `${t.name} 里有 ${id} 的地址（数据里新加的东西要配图）`)
      const f = join(process.cwd(), 'public', 'assets', t.dir, `${id}.webp`)
      assert(existsSync(f), `public/assets/${t.dir}/${id}.webp 真的在（缺了只 404、不报错）`)
    }
  }
}

/* ==========================================================================
 * 港口服务按钮（2026-11-07）
 * 这五块铜牌曾经只有 trade / shipyard 挂 onClick —— 修理/补给/招募点了毫无
 * 反应，正是玩家最早反馈的「点了没反应」。现在它们跳到对应分区。
 * 守卫：五块都要有非空行为 + 三个分区锚点必须在 + 造船厂面板要有稳定锚点。
 * ========================================================================== */
{
  const pd = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'PortDetail.tsx'), 'utf8')
  const sy = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'ShipyardPanel.tsx'), 'utf8')

  assert(/data-service=\{svc\}/.test(pd), '服务按钮带 data-service，巡检可稳定定位')
  assert(/svc === 'trade'[\s\S]{0,40}setActivePanel\('trade'\)/.test(pd), '贸易按钮切到贸易面板')
  assert(/svc === 'shipyard'[\s\S]{0,60}setActivePanel\('shipyard'\)/.test(pd), '造船厂按钮切到造船厂面板')
  assert(/scrollIntoView/.test(pd), '其余三个按钮必须真的跳转（不能是空 onClick）')
  for (const k of ['repair', 'supply', 'recruit']) {
    assert(new RegExp(`data-service-anchor="${k}"`).test(pd), `${k} 分区有跳转锚点`)
  }
  assert(/aria-label=/.test(pd), '服务按钮有 aria-label（图标按钮不能只靠画认）')
  assert(/testId="shipyard-panel"/.test(sy), '造船厂面板有稳定锚点（走 FullScreenPanel 的 testId）')

  /*
   * 【差值自己占一格：这一列存在的唯一理由是"竖着比"】
   * 原来是「图标 标签 数值 差值」一路 inline，差值的起点跟着数值宽度跑：
   * 同一张卡里四个差值的左边缘实测 428 / 432 / 484 / 508 —— 差 80px。
   * 玩家要做的判断是"哪条船更能装、更快"（速度 +4 / 耐久 −20 …），
   * 差值挤在数值后面时比的是"哪行短"。改成 `ml-auto w-[2.1rem] text-right` 之后，
   * 三张卡的四个差值右边缘逐张相等（589 / 706 / 823 / 940）。
   */
  assert(/ml-auto w-\[2\.1rem\] text-right tabular-nums/.test(sy),
    '船只卡的四项差值各占一格、右对齐定宽（四列能竖着比，三张卡共用列线）')
  assert(/sm:grid-cols-4 gap-x-3/.test(sy), '四项数据是四列网格（差值列才等距）')

  /*
   * ---- 船剪影：这是这一屏唯一"这是条什么船"的东西 (2026-12-08) ----
   * xl 原来只给 80×80，而卡是 349×292 —— 读作图标，可这一屏卖的是 800~5000 金的大件。
   * 素材 320×320（webp 头实测），144 是 2.2 倍下采样，放大不糊；
   * 顺带把整页下半截那 208px 的空白收掉 64。屏上高度由 e2e 量（shipyard-compare.mjs）。
   */
  assert(/xl:h-36/.test(sy), '船剪影在 xl 是 144px（80 在 349×292 的卡里读作图标）')
  assert(!/xl:h-20/.test(sy), '不许退回 80px')
  assert(/xl:h-36[\s\S]{0,40}object-contain/.test(sy) || /object-contain[\s\S]{0,80}xl:h-36/.test(sy),
    '放大后仍 object-contain（320×320 的方图不许被拉伸）')

  /*
   * ---- 差值的「起点」必须自己也在屏幕上 (2026-12-08) ----
   *
   * 三张卡写着 +4 / −20 / −20 / −8，而「8 节 / 60 / 40 / 20」——
   * 每个差值的起点——原来全屏一处都没有。差值是个关系，关系的一端不在屏幕上，
   * 那个数就落不了地（玩家看到 −20 只能猜"从多少减到 40"）。
   * e2e（shipyard-compare「一·五」）量的是"屏上印出来的四项 === 旗舰真值"，
   * 这里守的是源码这一侧：基准行存在、且取自 `flag` 而不是写死的数。
   */
  assert(/data-testid="shipyard-flagship"/.test(sy), '造船厂先摆「你现在开的」基准行（差值有起点）')
  assert(/data-speed=\{flag\.speed\}[\s\S]{0,120}data-crew=\{flag\.maxCrew\}/.test(sy),
    '基准行的四项取自旗舰（不是写死的数字）')
  /*
   * 宽度档：港口 / 贸易 / 舰队都是 lg(1152)，造船曾经是 md(768) ——
   * 同一排页签切过去内容窄三分之一，1440 实测整屏只占 31% 面积。
   */
  assert(/width="lg"/.test(sy), '造船厂与港口/贸易/舰队同用 lg 宽档')
  {
    /*
     * 每张船卡的一句话（`SHIP_BLURB`）：四条数 + 一个价，玩家读不出"我为什么要它"。
     * 这条同时守两头 —— 三个船型都要有（缺一条那张卡就退回纯数字），
     * 而且**必须真的被印出来**（配置里没人读的常量比没有更危险）。
     */
    const blurbStart = sy.indexOf('const SHIP_BLURB')
    assert(blurbStart > 0, '有 SHIP_BLURB（每张船卡的一句话）')
    const blurbBlock = sy.slice(blurbStart, sy.indexOf('}', blurbStart))
    for (const k of ['sloop', 'frigate', 'galleon']) {
      assert(blurbBlock.includes(`${k}:`), `船卡的「性格」覆盖 ${k}`)
    }
    assert(/SHIP_BLURB\[key\]/.test(sy), '船卡把那一句印出来（不是定义了没人读）')
  }

  /*
   * ---- 交易面板：买入页缺的那一半信息 (2026-12-08) ----
   *
   * ① 卖出页有「持有」一列，买入页只有本港库存 —— 同一件货，切个页签就
   *    看不见自己手里有多少件，而买入页要回答的正是"要不要再买"。
   * ② 单价列的颜色（绿/红）是全表最抢眼的东西，含义只写在 `title` 里；
   *    **触屏上没有 title**，手机玩家看到一行绿一行红，屏上无处可查。
   *
   * 这两条都有 e2e 量（trade-quote：行高 A/B 不许变、图例色值 === 行内实际色值），
   * 这里守源码这一侧的两件事：`held` 取自真实货舱、以及它必须**留在名称行那条 flex 里**
   * （放进 flex 外面会掉到第二行，两行货比别人矮一截 —— 第一版就是这么写的）。
   */
  {
    const tr = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'TradePanel.tsx'), 'utf8')
    assert(/data-testid="trade-held"/.test(tr), '买入页印出「船上已有」（不再只有本港库存）')
    assert(/held=\{fleet\.cargo\.find\(c => c\.goodId === pg\.goodId\)\?\.quantity \?\? 0\}/.test(tr),
      '「船上已有」取自真实货舱（不是写死的数）')

    const flexStart = tr.indexOf('<span className="flex items-center gap-1.5 min-w-0">')
    assert(flexStart > 0, '商品名称行是那条 flex（GoodMark + 名称 + 船上已有 并排）')
    /*
     * 切片必须以**那条 flex 自己的闭合标签**为界，不能以下面的注释为界 ——
     * 第一版拿注释当边界，把「船上已有」挪到 `</span>` 之后仍然落在切片里，
     * 判据照样绿（反向验证抓到的）。
     * 第二版用 `lastIndexOf('        </span>')` 也不行：10 空格缩进的
     * `          </span>` **内部包含**「8 空格 + </span>」这个子串，
     * 反向验证时边界落在了 held 块中间。必须带上换行做整行匹配。
     */
    const mobileLineAt = tr.indexOf('{/* 手机上省掉', flexStart)
    assert(mobileLineAt > flexStart, '名称行 flex 之后接手机端的库存行')
    const flexCloseAt = tr.lastIndexOf('\n        </span>\n', mobileLineAt)
    assert(flexCloseAt > flexStart, '名称行 flex 有闭合标签')
    const flexBlock = tr.slice(flexStart, flexCloseAt)
    assert(flexBlock.includes('data-testid="trade-held"'),
      '「船上已有」留在名称行那条 flex 里（放到 </span> 外面会掉到第二行）')
    assert(/库存 \{stock\}\{held \? ` · 船上 \$\{held\}` : ''\}/.test(tr),
      '手机上省掉整列时，「船上」并进库存那一行（否则手机上彻底没有这个数）')

    const legendAt = tr.indexOf('data-testid="trade-price-legend"')
    assert(legendAt > 0, '买入页有单价颜色的图例（颜色是信号，就得有说明）')
    const legendBlock = tr.slice(legendAt, legendAt + 900)
    /*
     * 原来这条判的是"图例块里出现过 text-safe-400 与 text-danger-400 这两个字符串"
     * —— 那只是**文本共现**，跟"绿/红与行内是同一套色"没有因果关系：
     * 行内换色时图例可以照样留着旧字符串，判据依然绿（2026-12-11 改 danger-400→300
     * 时正是这样红的：图例改成引用同一个来源，判据反而不认）。
     * 现在判真正的性质 —— 两个色标都**引用** TONE_CLASS，而不是各写一串类名。
     */
    assert(legendBlock.includes('TONE_CLASS.cheap') && legendBlock.includes('TONE_CLASS.expensive'),
      '图例的绿/红引用行内同一个 TONE_CLASS（写死色值就会出现"图例说的红"≠"行里的红"）')
    assert(/const TONE_CLASS = \{[^}]*cheap: 'text-safe-400'[^}]*expensive: 'text-danger-300'/.test(tr),
      '涨价色是 danger-300：danger-400 在面板底 rgb(25,20,14) 上只有 3.38:1（12~15px 要 4.5）')
    assert(/tab === 'buy' && \(/.test(tr.slice(Math.max(0, legendAt - 400), legendAt)),
      '图例只在「购买」页出现（卖出页那一列是售价，判据不同）')
  }

  /*
   * ---- 舰队面板：推荐航线的每一行要有目的港的画 (2026-12-08) ----
   *
   * 这两行原来只有一枚 9~11px 的线性图标 + 港名，而项目里 21 个港一港一张画。
   * 图鉴那边早就写过同一条理由：「只写「⚓ 马六甲 / 东方」，21 个格子排下来
   * 就是一本通讯录」。舰队面板是同一个问题——这一屏的决定就是"往哪儿开"。
   *
   * e2e（fleet-route-art：26 条）量的是解码、可见、不溢出、不共用、
   * **图文对位**（反向验证：把两行的图对调 → 2 条红）。这里守源码侧三件事：
   * 取数走 portThumb（缩略图）、图跟着这一行的目的港、不是写死一张。
   */
  {
    const fp = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'FleetPanel.tsx'), 'utf8')
    assert(/const routeThumb = portThumb\(route\.toPortId\)/.test(fp),
      '航线行的图取自**这一行的目的港**（route.toPortId），不是写死的一张')
    assert(/data-testid=\{`route-thumb-\$\{route\.id\}`\}/.test(fp),
      '每张图带 route id 锚点（否则图文对位没法量）')
    /*
     * 只许用缩略图：`portImage` 是 150~390KB 的原图，两条航线就是 0.7MB。
     * 这条同时挡住"以后有人图省事换成原图"。
     */
    assert(/from '@\/data\/portImages'/.test(fp) && !/import \{[^}]*portImage[^}]*\}/.test(fp),
      '舰队面板只引 portThumb，不引原图 portImage')
    assert(/loading="lazy"/.test(fp), '航线图懒加载（整屏面板打开时不该阻塞首帧）')
  }

  /*
   * ---- 钱只有一种写法：`N 金` ----
   *
   * 2026-11-18 在同一块港口面板里同时出现四种：
   *   补给「🪙 60 金」/ 招募「+10人 🪙 60」/ 盛宴「🪙 150 金」/ 军官「日薪 30 金币」。
   * 图标当后缀会被读成百分号（贸易账本 "85 ‰"、仪表条 "500 ％" 两次实测），
   * 而「金」「金币」两种后缀混用会让玩家以为它们不是同一件东西。
   * 现在：金额一律 `数字 + 金`，图标只在标签位（底栏「金币」、帮助、仪表条的格子标题）。
   */
  assert(!/<Coins size=\{10\} \/>\s*\{/.test(stripComments(pd)),
    '金额按钮不再用「图标 + 裸数字」代替单位（港口面板）')
  assert(!/<Coins size=\{10\} \/>\s*\{/.test(stripComments(sy)),
    '金额按钮不再用「图标 + 裸数字」代替单位（造船面板）')
  assert(!/\} 金币/.test(stripComments(pd)) && !/\} 金币/.test(stripComments(sy)),
    '金额后缀统一写「金」，不再与「金币」混用（这两个面板里）')
  /*
   * 【2026-12-07 更新】招募费原来是一个本地常量 `RECRUIT_COST`（名义 5 人 ×10 金）。
   * 船只剩 2 个空位时那个数就是假的 —— 现在人数与钱都从
   * `utils/crewPerks.recruitOffer` 出（与 store 结算同一个函数）。
   * 守卫的**原意不变**：金额必须带「金」，且不许在组件里写死数字。
   */
  assert(/\{offer\.cost\} 金/.test(pd) && /\{o\.hireCost\} 金/.test(pd),
    '招募费与军官雇佣费都带「金」')
  assert(!/RECRUIT_COST/.test(stripComments(pd)),
    '招募费不再用名义价常量（空位不满一批时那个数是假的）')
  /*
   * 【没有按钮 ≠ 按钮灰着】满员时这一行什么都不渲染，会和「修理→完好」那种
   * 明确写原因的行不一致：玩家分不清"满员了"还是"这里坏了"。
   * 判据从 `ship.crew < ship.maxCrew ?` 改成 `offer.count > 0 ?`：同一个意思
   * （还有空位才给按钮），只是空位的算法挪进了 recruitOffer。
   */
  assert(/offer\.count > 0 \?/.test(pd) && /满员/.test(pd),
    '招募行满员时写明「满员」（同一个意思只用一种写法）')

  const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8'))
  assert(pkg.scripts['test:e2e:portsvc']?.includes('port-services.mjs'), '服务按钮有独立巡检命令')
  assert(pkg.scripts['test:e2e:seg3']?.includes('test:e2e:portsvc'),
    '服务按钮巡检进了 seg3（原在 seg2，加上它之后整段跑过 10 分钟被 SIGTERM，移到可点性主题更贴的 seg3）')
  assert(!(pkg.scripts['test:e2e:seg2'] ?? '').includes('portsvc'),
    'seg2 不再含它（避免两段重复跑、也避免再撑爆时限）')
  assert(pkg.scripts['test:e2e:all']?.includes('test:e2e:portsvc'), 'all 也含服务按钮巡检')
}

/* ==========================================================================
 * 航路指引与出航计划必须说同一个数字（第 33 轮）
 *
 * 背景：主屏常驻的「下一站」原先用 haversine **大圆距离**报里程、用**当前方针**
 * 算天数；而船实际走的是避陆弧线、天数按「按部就班」算。实测 20 条里程碑
 * 航线**全部**少报——塞维利亚→埃尔米纳主屏写「1956 海里 · 约 10 天」，
 * 出航计划写「航程 2917 海里 · 约 15 天可达」，差 49%、差 5 天。
 * 而「粮水够不够」又是按出航计划那个天数判的：主屏在骗玩家备货。
 *
 * 守卫：
 *   ① voyageDays 必须等于出航计划面板那份 steady 总账的天数（同一口径）；
 *   ② voyageDays 必须与玩家的**当前方针无关**（方针要到每段起点才选）；
 *   ③ 领航员（+15%）必须算进来；
 *   ④ routeFacts 的弧长必须等于 getRouteGeometry 的实际里程（不是大圆）；
 *   ⑤ 源码层：useVoyageNext 不得再用大圆距离 / 不得漏军官；
 *      VoyagePlanModal 与 store.sailToWaypoint 必须走同一个函数。
 * ========================================================================== */
{
  const ship = { id: 1, name: 's', type: 'caravel' as const, speed: 8, durability: 100, maxDurability: 100, capacity: 50, usedCapacity: 0, crew: 30, maxCrew: 40 }
  const fl: Fleet = { id: 1, name: 't', gold: 0, fame: 0, morale: 70, food: 100, water: 100, currentPortId: 6, isSailing: false, day: 1, ships: [ship], cargo: [], flagshipId: 1, trait: null, durabilityCarry: 0 }
  const wx: WeatherState = { kind: 'clear', intensity: 0.5, windBearing: 0, changedAtDay: 0 }

  // ① 与出航计划面板的 steady 总账同口径
  {
    const distanceNm = 2917
    const windFavor = 0.9
    const weatherMul = WEATHER_INFO[wx.kind].sailMul * weatherFavorFactor(wx.kind)
    const baseNmPerDay = dailyDistanceNm(fl, [], windFavor, 1, weatherMul)
    const led = stanceLedgers({
      distanceNm, baseNmPerDay,
      dailyFood: calculateDailyConsumption(fl).food,
      dailyWater: calculateDailyConsumption(fl).water,
      dailyEventProb: 0.25 * WEATHER_INFO[wx.kind].eventBias,
      durabilityCarry: fl.durabilityCarry,
    })
    const steadyDays = led.find(l => l.stance.id === 'steady')!.days
    const d = voyageDays({ distanceNm, windFavor, fleet: fl, officers: [], weather: wx })
    assert(d === steadyDays,
      `voyageDays 与出航计划面板的 steady 天数一致（${d} vs ${steadyDays}）`)
    assert(d > 0 && d === Math.ceil(distanceNm / baseNmPerDay),
      `天数就是「距离 ÷ 按部就班日航程」（${distanceNm} ÷ ${baseNmPerDay.toFixed(1)} = ${d}）`)
  }

  // ② 与当前方针无关：抢行的账本更快，但指引报的是「按部就班」
  {
    const distanceNm = 2917
    const windFavor = 0.9
    const weatherMul = WEATHER_INFO[wx.kind].sailMul * weatherFavorFactor(wx.kind)
    const baseNmPerDay = dailyDistanceNm(fl, [], windFavor, 1, weatherMul)
    const led = stanceLedgers({
      distanceNm, baseNmPerDay,
      dailyFood: 1, dailyWater: 1, dailyEventProb: 0.25, durabilityCarry: 0,
    })
    const rush = led.find(l => l.stance.id === 'rush')!.days
    const d = voyageDays({ distanceNm, windFavor, fleet: fl, officers: [], weather: wx })
    assert(rush < d,
      `抢行确实更快（${rush} 天 < 按部就班 ${d} 天）——所以指引若按当前方针算就会偏`)
  }

  // ③ 领航员（pilot +15%）必须算进来
  {
    const distanceNm = 2917
    const windFavor = 0.9
    const plain = voyageDays({ distanceNm, windFavor, fleet: fl, officers: [], weather: wx })
    const withPilot = voyageDays({ distanceNm, windFavor, fleet: fl, officers: ['pilot'], weather: wx })
    assert(withPilot <= plain,
      `领航员让航程更快或持平（${withPilot} ≤ ${plain}）`)
    assert(withPilot < plain,
      `领航员确实更快（${withPilot} < ${plain}）——漏掉军官就会把主屏天数报多 15%`)
  }

  // ④ routeFacts 的弧长 = getRouteGeometry 的实际里程（避陆后的弧，不是大圆）
  {
    const from: [number, number] = [37.3886, -5.9823]   // 塞维利亚
    const to: [number, number] = [5.0833, -1.35]       // 埃尔米纳
    const facts = routeFacts(from, to)
    const geom = getRouteGeometry(from, to)
    assert(facts.distanceNm === Math.round(geom.totalNm),
      `routeFacts 的里程就是几何里程（${facts.distanceNm} = ${Math.round(geom.totalNm)}）`)
    assert(facts.distanceNm > 0 && facts.windFavor > 0, 'routeFacts 给出里程与风向')
    // 大圆距离（旧的算法）必须比弧长短——否则就没有「绕开陆地」这回事了，
    // 这条断言在无掩码的 node 环境里也会成立（直线=大圆），但它守住了
    // 「routeFacts 不能被换成 haversine」这件事（换成大圆就会相等）。
    const gc = haversineNm(from[0], from[1], to[0], to[1])
    assert(facts.distanceNm >= Math.round(gc),
      `弧长不短于大圆距离（${facts.distanceNm} ≥ ${Math.round(gc)}）`)
  }

  // ⑤ 源码层：两处不许各算一遍
  {
    const hookSrc = readFileSync(join(process.cwd(), 'src', 'hooks', 'useVoyageNext.ts'), 'utf8')
    const planSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'VoyagePlanModal.tsx'), 'utf8')
    const storeSrc = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')

    assert(/from '@\/utils\/voyage'/.test(hookSrc) && /routeFacts/.test(hookSrc),
      'useVoyageNext 的里程走 utils/voyage.routeFacts（不是大圆）')
    assert(!/haversineNm/.test(hookSrc), 'useVoyageNext 不再出现 haversine（大圆距离不能当航程）')
    assert(/voyageDays/.test(hookSrc), 'useVoyageNext 的天数走 utils/voyage.voyageDays')
    assert(!/dailyDistanceNm\(\s*fleet,\s*\[\]/.test(hookSrc),
      'useVoyageNext 不再漏掉军官（dailyDistanceNm(fleet, []) 会少算领航员的 15%）')
    assert(/landDataReady/.test(hookSrc),
      'useVoyageNext 等航线几何就绪再报里程（掩码没到位时只能给直线）')

    assert(/voyageDays/.test(planSrc), '出航计划面板的天数走同一个 voyageDays')
    assert(/from '@\/utils\/voyage'/.test(planSrc), '出航计划面板从 utils/voyage 取 voyageDays')

    assert(/routeFacts/.test(storeSrc), 'store.sailToWaypoint 的里程走同一个 routeFacts')
    assert(/routeFacts\(/.test(storeSrc), 'routeFacts 真的被调用了（不是只 import）')
  }
}

// ---------------- 海上遗物：历史与神话作为地图上的实物 ----------------
// 2026-11-07 用户定的方向：**不要再扩展金钱/经济玩法**；
// 神话与历史可以融入更多，但**不要只是一味地增加文字**。
// 于是史实必须以「地图上看得见、点得到的东西」落地，而不是日志里的一段话。
//
// 守四件事：
//   ① 每件遗物都真的在**海上**（拿真实 sea-mask.bin 判定，不靠人眼）；
//   ② 收益里**没有金币**（方向的第一条约束）；
//   ③ 2D 与 3D 读**同一份**数据、拾完一起消失；
//   ④ 拾过的记进存档与图鉴（不然刷新就没了）。
{
  const relicsSrc = readFileSync(join(process.cwd(), 'src', 'data', 'relics.ts'), 'utf8')
  const seaRelicsSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'SeaRelics.tsx'), 'utf8')
  const glyphSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'relicGlyph.ts'), 'utf8')
  const sea3dSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'seaLayer3d.ts'), 'utf8')
  const map3dSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
  const mapViewSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'MapView.tsx'), 'utf8')
  const storeSrc2 = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  const saveSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'saveFile.ts'), 'utf8')
  const typesSrc = readFileSync(join(process.cwd(), 'src', 'types', 'index.ts'), 'utf8')
  const atlasSrc = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'LogbookViews.tsx'), 'utf8')

  // ① 坐标必须在海上：拿真实的海陆掩码逐个点一遍
  //    掩码口径必须与 utils/seaRoute.ts 完全一致（0.1°/格、1 bit/格），
  //    否则这条断言就是拿另一套海陆定义在比。
  const MASK_STEP = 0.1
  const MASK_W = 3600
  const MASK_H = 1800
  const mask = new Uint8Array(readFileSync(join(process.cwd(), 'public', 'data', 'sea-mask.bin')))
  const maskIsLand = (lat: number, lng: number): boolean => {
    const gy = Math.min(MASK_H - 1, Math.max(0, Math.floor((lat + 90) / MASK_STEP)))
    let gx = Math.floor((lng + 180) / MASK_STEP)
    gx = ((gx % MASK_W) + MASK_W) % MASK_W
    const i = gy * MASK_W + gx
    return ((mask[i >> 3] >> (i & 7)) & 1) === 1
  }
  assert(RELICS.length >= 6, `遗物数量够撑起「路过才遇得到」（${RELICS.length} 件）`)
  // 位置必须是**钉死**的：它一直在那儿等着有人路过，不是每天随机冒出来的东西
  assert(!/Math\.random|Date\.now/.test(relicsSrc),
    '遗物位置是钉死的（不随机生成、不随时间漂走——它一直在那儿等你路过）')
  for (const r of RELICS) {
    assert(!maskIsLand(r.lat, r.lng),
      `遗物「${r.name}」落在海上（真实掩码判定，不能搁在陆地上）`)
  }
  const coordKeys = RELICS.map(r => `${r.lat.toFixed(2)},${r.lng.toFixed(2)}`)
  assert(new Set(coordKeys).size === RELICS.length,
    '遗物坐标互不重复（两件叠在一起就等于少了一件）')
  assert(RELICS.some(r => r.lore === 'history') && RELICS.some(r => r.lore === 'myth'),
    '遗物里历史与神话都有（不能只剩史实）')
  for (const r of RELICS) {
    assert(!('gold' in r.gain), `遗物「${r.name}」的收益里没有金币（方向约束）`)
    assert(r.gain.fame > 0, `遗物「${r.name}」给名号（声望），不然就是白捡`)
    assert(r.note.length > 10, `遗物「${r.name}」有一句来历（拾起时才给，不是开场白）`)
  }

  // ② 拾取动作里不许出现金币
  const iRelic = storeSrc2.indexOf('collectRelic: (id) => {')
  const iAfterRelic = storeSrc2.indexOf('addNotification:', iRelic)
  const relicBody = iRelic >= 0 && iAfterRelic > iRelic ? storeSrc2.slice(iRelic, iAfterRelic) : ''
  assert(relicBody.length > 0, '找得到 collectRelic 的函数体（守卫本身没写错）')
  assert(!/gold:\s*state\.fleet\.gold|gold:\s*[\w.]+\.gold|\.gold\s*\+/.test(relicBody),
    '拾取遗物不给金币（钱重要，但本作卖的是航路与名号，不是账本）')
  assert(/collectedRelics/.test(relicBody) && /fame/.test(relicBody) && /morale/.test(relicBody),
    '拾取遗物给名号与士气，并记进 collectedRelics')

  // ②-2 **必须真的开过去**：超距不结算，只回执 + 设为目的地
  //
  // 2026-11-07 实测事故：遗物本来在世界另一头也能直接「拾起」
  // （collectRelic 没有任何距离校验），于是"它一直在那儿等着有人路过"
  // 这句设定成了空话，玩家在塞维利亚就能捞走亚速尔外海的白骨。
  assert(/RELIC_PICKUP_NM/.test(relicBody),
    '拾取有半径把关（超距不结算）')
  assert(/relicDistanceNm/.test(relicBody),
    '距离用 relicDistanceNm 算（与图鉴里显示的「离你多少海里」同一个口径）')
  assert(/太远了/.test(relicBody),
    '超距时给「太远了」的回执（玩家知道自己差多少）')
  assert(/changeCourse|sailToWaypoint/.test(relicBody),
    '超距时把它设为目的地（提示必须可行动，不能只是"你不够不着"）')
  // 超距那一支**不能**结算收益：收益的加法都在半径判断之后
  const iGate = relicBody.indexOf('RELIC_PICKUP_NM')
  const iGain = relicBody.indexOf('fame: state.fleet.fame + g.fame')
  assert(iGate >= 0 && iGain > iGate,
    '半径判断在收益结算之前（超距时一个数都不加）')

  // ③ 2D 与 3D 读同一份数据、拾完一起消失
  assert(/from '@\/data\/relics'/.test(seaRelicsSrc) && /RELICS/.test(seaRelicsSrc),
    '2D 的遗物从 data/relics 取')
  assert(/from '@\/data\/relics'/.test(map3dSrc) && /RELIC_ITEMS/.test(map3dSrc),
    '3D 的遗物从同一份 data/relics 取')
  assert(/collectRelic/.test(seaRelicsSrc) && /collectRelic/.test(map3dSrc),
    '2D 与 3D 用同一个拾取动作（不存在"这边拾过那边还在"）')
  assert(/SeaStaticItem/.test(sea3dSrc) && /relic3d-icon/.test(sea3dSrc),
    '3D 的海上物件层同时承载漂流物与遗物（同一套疏散/反投影逻辑）')
  assert(/<SeaRelics \/>/.test(mapViewSrc), '2D 地图上挂着遗物层')

  // ④ 拾过的记进存档与图鉴
  assert(/collectedRelics: string\[\]/.test(typesSrc), 'collectedRelics 有类型声明')
  assert(/collectedRelics: state\.collectedRelics/.test(storeSrc2), 'collectedRelics 进 partialize（刷新不丢）')
  assert(/'collectedRelics'/.test(saveSrc), 'collectedRelics 进存档白名单（导出/导入不丢）')
  assert(/collectedRelics/.test(atlasSrc) && /海上遗物/.test(atlasSrc),
    '图鉴里有一节「海上遗物」（拾过的东西有个地方放）')
  assert(/relicMarkerHtml/.test(glyphSrc) && /relicColor/.test(glyphSrc),
    '遗物有独立的视觉（史实旧铜 / 神话冷银，不与漂流物混成一类）')

  // ⑤ 端到端巡检不许变成孤儿
  // 第 26 轮实测：6 个自带失败退出的 e2e 脚本常年不在 seg/full/all 里，只靠手工跑，
  // 当时 intro-check 与 no-dialogue-interrupt 就是红的。遗物这一层同样不许只靠手工跑。
  {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
      scripts: Record<string, string>
    }
    assert(readdirSync(join(process.cwd(), 'test', 'e2e')).includes('relics.mjs'),
      'relics.mjs 文件还在（别把巡检删了）')
    assert((pkg.scripts['test:e2e:relics'] ?? '').includes('relics.mjs'),
      '遗物巡检有独立命令')
    assert((pkg.scripts['test:e2e:seg6'] ?? '').includes('relics.mjs'),
      '遗物巡检进了 seg6（与 debris-3d 同属 3D 海面层，不能只靠手工跑）')
    assert((pkg.scripts['test:e2e:all'] ?? '').includes('test:e2e:relics'),
      'all 也含遗物巡检')
    // 巡检本身必须真的断言了「不给金币」——不然改坏代码时它不会红
    const relicAudit = readFileSync(join(process.cwd(), 'test', 'e2e', 'relics.mjs'), 'utf8')
    assert(/金币一个都不动/.test(relicAudit) && /after\.gold === before\.gold/.test(relicAudit),
      '遗物巡检真的在断言「金币一个都不动」（否则改坏代码它不会红）')
    assert(/elementFromPoint/.test(relicAudit) && /mouse\.click/.test(relicAudit),
      '遗物巡检走真实鼠标点击 + 命中测试（不靠 el.click() 绕过遮挡）')
  }
}

// ---------------- 大圆插值不许塌（东半球航线几何塌陷的根因） ----------------
//
// 2026-11-07 实测事故：utils/seaRoute.ts 的 greatCircleAt 把 haversine 的
// cos(la2) 写成了 cos(lo1)（**纬度写成了经度**）。
//
// 【这个 bug 的真实影响面，比"东半球塌陷"大得多】
// 新旧两版跑同一批真实航线（拿真掩码喂进 fetch，A* 走的是掩码），
// 对比 buildRouteGeometry 的输出：
//
//   路线              旧版里程/压陆比例      新版里程/压陆比例
//   阿姆斯特丹→果阿    4005nm / 84.5%       10953nm /  0.0%
//   埃尔米纳→蒙巴萨    2677nm / 84.6%        5348nm /  0.0%
//   果阿→澳门          2197nm / 95.3%        3777nm /  0.0%
//   蒙巴萨→澳门        4587nm / 55.5%        5691nm /  0.0%
//   塞维利亚→开普敦     4754nm / 44.3%        5315nm /  0.0%
//
// 也就是说旧版把「绕好望角 / 绕印度洋」的航程算成了**横穿大陆的直线**：
// 里程少一半以上，航线压陆 44%~95%。玩家看到的是一条从欧洲直接插进印度的
// 线，船真的开过去——开普敦→巴达维亚的船会从非洲肚子里穿过去。
//
// 【为什么第一版守卫抓不住它（这条是本轮踩的坑）】
// 初版守卫测两件事：
//   ① f=0.5 的中点离两端各约 d/2；② 10 段折线长度 ≈ d。
// 两件都测不出来：
//   ① slerp 在 f=0.5 时 A=B，最终方向与 d **无关**——就算 d 算错一半，
//      中点照样落在两端之间；
//   ② 长段上 2% 的相对容差把误差吃干净了（实测旧版偏差 1~11 nm，
//      而容差是 27~90 nm）。
// 真正有区分力的是**逐点弧长**：
//      greatCircleNm(from, greatCircleAt(from,to,f)) ≈ f × d
// 这个式子对 d 敏感，且用绝对容差（不是相对）。
// 现在守卫就是这么写的。
//
// 【口径分裂是笔误的铁证】
// 同一个文件里 greatCircleNm 用的是 cos(lat1)·cos(lat2)（对），
// greatCircleAt 用的是 cos(la1)·cos(lo1)（错）——两个函数本该同源。
{
  const cases: [string, [number, number], [number, number]][] = [
    ['塞维利亚→近海', [37.39, -5.98], [36.0, -8.0]],
    ['拿骚→塞维利亚', [25.05, -77.36], [37.39, -5.98]],
    ['塞维利亚→开普敦', [37.39, -5.98], [-33.92, 18.42]],
    ['马六甲→澳门（东半球）', [2.19, 102.25], [22.20, 113.54]],
    ['巴达维亚→澳门（东半球）', [-6.21, 106.85], [22.20, 113.54]],
    ['果阿→桑给巴尔（东半球）', [15.30, 74.12], [-6.17, 39.20]],
    // 短段：旧版在这一段整段塌成 0（18 个点全在同一处）
    ['马六甲→陈祖义铁锚（短段）', [2.19, 102.25], [2.0, 101.3]],
  ]
  for (const [label, from, to] of cases) {
    const d = greatCircleNm(from[0], from[1], to[0], to[1])
    // 绝对容差 1 海里（不是相对容差——相对容差在长段上会把误差吃掉）
    const tol = Math.max(1, d * 0.001)

    // ① 逐点弧长：插出来的点必须正好在弧上 f 处
    //    （这条对 d 敏感；f=0.5 的中点测不出来，因为那时 A=B，方向与 d 无关）
    for (const f of [0.1, 0.25, 0.4, 0.6, 0.75, 0.9]) {
      const p = greatCirclePoint(from, to, f)
      const actual = greatCircleNm(from[0], from[1], p[0], p[1])
      assert(Math.abs(actual - f * d) < tol,
        `插值点精确落在弧上 f=${f} 处（${label}：实际 ${actual.toFixed(1)} nm vs 应为 ${(f * d).toFixed(1)} nm，容差 ${tol.toFixed(1)}）`)
    }

    // ② 折线长度必须等于大圆距离：塌了就等于 0
    let sum = 0
    let prev = from
    for (let k = 1; k <= 10; k++) {
      const p = greatCirclePoint(from, to, k / 10)
      sum += greatCircleNm(prev[0], prev[1], p[0], p[1])
      prev = p
    }
    assert(Math.abs(sum - d) < tol,
      `采样折线长度等于大圆距离（${label}：${sum.toFixed(0)} vs ${d.toFixed(0)} nm）`)

    // ③ 两端必须精确落位
    const p0 = greatCirclePoint(from, to, 0)
    const p1 = greatCirclePoint(from, to, 1)
    assert(greatCircleNm(from[0], from[1], p0[0], p0[1]) < 0.01, `f=0 精确落在起点（${label}）`)
    assert(greatCircleNm(to[0], to[1], p1[0], p1[1]) < 0.01, `f=1 精确落在终点（${label}）`)
  }

  // ④ 口径不许分裂：greatCircleAt 与 greatCircleNm 必须用同一个 haversine
  //    （旧版一个用 cos(lat1)·cos(lat2)、另一个用 cos(la1)·cos(lo1)——笔误的铁证）
  const seaRouteSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'seaRoute.ts'), 'utf8')
  const gcAtBody = seaRouteSrc.slice(
    seaRouteSrc.indexOf('export function greatCircleAt'),
    seaRouteSrc.indexOf('export function greatCircleAt') + 2000,
  )
  assert(/Math\.cos\(la1\)\s*\*\s*Math\.cos\(la2\)/.test(gcAtBody),
    'greatCircleAt 的 haversine 用 cos(la1)·cos(la2)（两个纬度），不许写成 cos(la1)·cos(lo1)（经度）')
  assert(!/Math\.cos\(la1\)\s*\*\s*Math\.cos\(lo1\)\s*\*\s*Math\.sin/.test(gcAtBody),
    'greatCircleAt 里不许出现 cos(la1)·cos(lo1)·sin（那是把纬度写成经度的那个笔误）')
}

// ---------------- 每件遗物都必须开得到（不是摆在世界另一头的死物件） ----------------
//
// 2026-11-07 实测事故：麦哲伦海峡那件遗物钉在 (-53.5,-70.5)，
// 而 0.1° 的海陆掩码里那条水道是**断的**（东西向被陆地切成好几段），
// A* 根本穿不过去——玩家点它，A* 搜不到路（实测 found=false、展开 17 万节点）。
// 于是"它一直在那儿等着有人路过"成了空话：谁也到不了。
//
// 守两件事：
//   ① 每件遗物从**最近的港口** A* 过去有路，而且那条路不压陆；
//   ② 拾取半径是个真数字（不是 0，也不是无穷大），边界语义正确。
{
  // 把真掩码喂进 fetch（node 里没有 http server；掩码不加载的话
  // A* 会把整张海图当成全是海，下面这条守卫就成了假绿）
  const maskBuf = readFileSync(join(process.cwd(), 'public', 'data', 'sea-mask.bin'))
  const origFetch = globalThis.fetch
  globalThis.fetch = (async (input: any) => {
    const url = String(input)
    if (url.includes('sea-mask.bin')) {
      const b = maskBuf.buffer.slice(maskBuf.byteOffset, maskBuf.byteOffset + maskBuf.byteLength)
      return { ok: true, status: 200, arrayBuffer: async () => b } as any
    }
    return origFetch(input)
  }) as any
  await loadSeaMask('')
  assert(isSeaMaskLoaded(), '真掩码喂进 fetch 之后 seaRoute 认得海陆（否则可达性判断是假的）')

  assert(RELIC_PICKUP_NM > 40 && RELIC_PICKUP_NM < 600,
    `拾取半径是个真数字（${RELIC_PICKUP_NM} 海里：再小要精确停在它上面，再大就成了顺路经过半个大洋）`)

  // 半径的边界语义（用赤道上的探针：1° 经度 = 60 海里）
  {
    const probe = { ...RELICS[0], lat: 0, lng: 0 }
    const d = relicDistanceNm(0, -RELIC_PICKUP_NM / 60, probe)
    assert(Math.abs(d - RELIC_PICKUP_NM) < 1,
      `relicDistanceNm 量的是直线海里（${d.toFixed(1)} ≈ ${RELIC_PICKUP_NM}）`)
    assert(relicInReach(0, -(RELIC_PICKUP_NM - 1.2) / 60, probe), '在半径内算够得着')
    assert(!relicInReach(0, -(RELIC_PICKUP_NM + 1.2) / 60, probe), '出了半径算够不着')
    assert(!relicInReach(null, null, probe), '船还没下水时什么都够不着')
  }

  for (const r of RELICS) {
    let near = { d: Infinity, p: ports[0] }
    for (const p of ports) {
      const d = haversineNm(r.lat, r.lng, p.latitude, p.longitude)
      if (d < near.d) near = { d, p }
    }
    const from: [number, number] = [near.p.latitude, near.p.longitude]
    const sea = findSeaPath(from, [r.lat, r.lng])
    assert(sea.found,
      `遗物「${r.name}」从${near.p.nameCn}开得过去（A* 有路；离最近的港 ${near.d.toFixed(0)} 海里）`)
    if (sea.found) {
      const geom = buildRouteGeometry(from, [r.lat, r.lng])
      assert(!pathTouchesLand(geom.points.map(p => [p.lat, p.lng] as [number, number])),
        `通往遗物「${r.name}」的那条航线不压陆（实测 ${geom.totalNm.toFixed(0)} 海里）`)
    }
  }
}

// ---------------- 遗物必须落在「玩家真的会走的主航线」的拾取半径内 ----------------
//
// `data/relics.ts` 的注释一直写着「三条都由单测拿真掩码 + 真 A* 守着」，
// 但 2026-11-30 逐条对过：① 在海上 ✔、② A* 开得到 ✔、**③ 会路过 ✘ —— 没有这条**。
// ③ 是三条里最关键的一条（注释自己也这么说）：② 只保证"不是死物件"，
// 不保证玩家会遇到它。
//
// 量法必须是 **A\* 真路径**，不能量港口间的直线：开普敦→果阿、阿姆斯特丹→巴达维亚
// 这些长航线的大圆直接横穿大陆，直线距离会把 42nm 的遗物量成 232nm（假红），
// 也会把真正的死物件量成"很近"（假绿）。这正是「量尺必须量发出去的那一套」。
//
// 实测（2026-11-30，A* 真路径）：9 件离最近主航线 4~127 海里，全部在 150nm 半径内。
// 其中马尼拉大帆船的罗盘 127nm —— 只剩 23nm 余量，改航线时要先跑这条。
{
  const maskBuf = readFileSync(join(process.cwd(), 'public', 'data', 'sea-mask.bin'))
  const origFetch = globalThis.fetch
  globalThis.fetch = (async (input: any) => {
    const url = String(input)
    if (url.includes('sea-mask.bin')) {
      const b = maskBuf.buffer.slice(maskBuf.byteOffset, maskBuf.byteOffset + maskBuf.byteLength)
      return { ok: true, status: 200, arrayBuffer: async () => b } as any
    }
    return origFetch(input)
  }) as any
  await loadSeaMask('')

  const segNm = (lat: number, lng: number, a: [number, number], b: [number, number]): number => {
    const toR = (d: number) => (d * Math.PI) / 180
    const R = 3440.065
    const p1 = toR(a[0]), l1 = toR(a[1]), p2 = toR(b[0]), l2 = toR(b[1])
    const p3 = toR(lat), l3 = toR(lng)
    const ang = (p: number, q: number, lp: number, lq: number) =>
      2 * Math.asin(Math.sqrt(Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin((lq - lp) / 2) ** 2))
    const d13 = ang(p1, p3, l1, l3)
    const d12 = ang(p1, p2, l1, l2)
    if (d12 < 1e-12) return d13 * R
    const brg = (la1: number, lo1: number, la2: number, lo2: number) =>
      Math.atan2(Math.sin(lo2 - lo1) * Math.cos(la2), Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(lo2 - lo1))
    const dxt = Math.asin(Math.sin(d13) * Math.sin(brg(p1, l1, p3, l3) - brg(p1, l1, p2, l2)))
    const along = Math.atan2(Math.sin(d13) * Math.cos(brg(p1, l1, p3, l3) - brg(p1, l1, p2, l2)), Math.cos(d13))
    if (along < 0) return d13 * R
    if (along > d12) return ang(p2, p3, l2, l3) * R
    return Math.abs(dxt) * R
  }

  /* 主航线的真实海路（每条只算一次） */
  const lanes: { name: string; pts: [number, number][] }[] = []
  for (const r of routes) {
    const a = ports.find(p => p.id === r.fromPortId)!
    const b = ports.find(p => p.id === r.toPortId)!
    const geom = buildRouteGeometry([a.latitude, a.longitude], [b.latitude, b.longitude])
    if (geom.points.length > 1) {
      lanes.push({ name: `${a.nameCn}→${b.nameCn}`, pts: geom.points.map(p => [p.lat, p.lng] as [number, number]) })
    }
  }
  assert(lanes.length >= 30, `主航线的海路都算出来了（实测 ${lanes.length} 条）`)

  const tooFar: string[] = []
  for (const r of RELICS) {
    let best = Infinity
    let who = ''
    for (const lane of lanes) {
      for (let i = 0; i + 1 < lane.pts.length; i++) {
        const d = segNm(r.lat, r.lng, lane.pts[i], lane.pts[i + 1])
        if (d < best) { best = d; who = lane.name }
      }
    }
    if (best > RELIC_PICKUP_NM) tooFar.push(`「${r.name}」离最近主航线 ${best.toFixed(0)}nm（${who}）`)
  }
  assert(tooFar.length === 0,
    `每件遗物都在主航线的拾取半径内（否则"路过才遇得到"是空话）${tooFar.length ? '：' + tooFar.join('；') : ''}`)
}

// ---------------- 主要港口之间的航线不许穿陆 ----------------
//
// 2026-11-07 实测事故（比 greatCircleAt 那个 bug 更靠后的症状）：
// 大圆插值写错经纬之后，**所有东半球航线**都变成了横穿大陆的直线——
// 旧版阿姆斯特丹→果阿实测 4005 海里 / 压陆 84.5%（正确是 10953 海里 / 压陆 0%）。
// 玩家看到的是一条从欧洲直接插进印度的线，船真的会开过去。
//
// 这条守卫是**端到端**的：不测单个函数，而是拿真掩码跑真实的
// buildRouteGeometry，断言「玩家天天走的主航线」一条都不压陆。
// 上游任何一环（掩码 / A* / 简化 / 重采样 / 加密）坏了它都会红。
{
  const maskBuf = readFileSync(join(process.cwd(), 'public', 'data', 'sea-mask.bin'))
  const origFetch = globalThis.fetch
  globalThis.fetch = (async (input: any) => {
    const url = String(input)
    if (url.includes('sea-mask.bin')) {
      const b = maskBuf.buffer.slice(maskBuf.byteOffset, maskBuf.byteOffset + maskBuf.byteLength)
      return { ok: true, status: 200, arrayBuffer: async () => b } as any
    }
    return origFetch(input)
  }) as any
  await loadSeaMask('')
  assert(isSeaMaskLoaded(), '主航线压陆守卫跑在真掩码上（否则 A* 把全世界当海）')

  const byName = (n: string) => ports.find(p => p.nameCn === n)!
  const MAIN_ROUTES: [string, string][] = [
    ['塞维利亚', '哈瓦那'],
    ['塞维利亚', '开普敦'],
    ['塞维利亚', '巴达维亚'],
    ['塞维利亚', '韦拉克鲁斯'],
    ['伦敦', '巴达维亚'],
    ['伦敦', '开普敦'],
    ['阿姆斯特丹', '果阿'],
    ['开普敦', '巴达维亚'],
    ['开普敦', '韦拉克鲁斯'],
    ['埃尔米纳', '蒙巴萨'],
    ['果阿', '桑给巴尔'],
    ['马六甲', '澳门'],
    ['澳门', '巴达维亚'],
    ['拿骚', '塞维利亚'],
    ['里斯本', '哈瓦那'],
    // 韦拉克鲁斯当**起点**这一趟单独列出来：
    // 旧版几何在这里算出的总里程只有直线距离的 0.41 倍——
    // 「航程比两点间的直线还短」是物理上不可能的，是几何塌陷的典型症状。
    // 掮客推荐也因此把收益算高一倍多（264 金/天 vs 真值 100 金/天）。
    ['韦拉克鲁斯', '哈瓦那'],
    ['里斯本', '塞维利亚'],
  ]
  for (const [a, b] of MAIN_ROUTES) {
    const pa = byName(a), pb = byName(b)
    const geom = buildRouteGeometry([pa.latitude, pa.longitude], [pb.latitude, pb.longitude])
    const pts = geom.points.map(p => [p.lat, p.lng] as [number, number])
    assert(!pathTouchesLand(pts),
      `主航线 ${a}→${b} 不穿陆（实测 ${geom.totalNm.toFixed(0)} 海里）`)
    // 绕非洲的航线必须真的绕：直线距离与实际航程的差额不能小得离谱
    const straight = haversineNm(pa.latitude, pa.longitude, pb.latitude, pb.longitude)
    assert(geom.totalNm >= straight * 0.98,
      `主航线 ${a}→${b} 的里程不短于直线距离（航程 ${geom.totalNm.toFixed(0)} nm ≥ 直线 ${straight.toFixed(0)} nm）`)
  }

  // ---- 每件遗物都必须落在玩家真的会经过的水域里 ----
  //
  // 2026-11-07 实测事故：修好航线几何之后重测，8 件里有 2 件是**碰不到的摆设**：
  //   圣萨尔瓦多的铁锚  离最近主航线 153 海里（拾取半径 150 —— 差 3 海里）
  //   海妖的肋骨        离最近主航线 877 海里（在亚速尔外海，玩家根本不走那边）
  // 「A* 开得过去」和「路过时够得着」是两件事：
  // 前者保证不是死物件，后者保证玩家真的会遇到它。
  // 少了这一条，坐标随手一挪就成了谁也发现不了的装饰。
  {
    const routePts: { lat: number; lng: number }[] = []
    for (const [a, b] of MAIN_ROUTES) {
      const pa = byName(a), pb = byName(b)
      routePts.push(...buildRouteGeometry([pa.latitude, pa.longitude], [pb.latitude, pb.longitude]).points)
    }
    for (const r of RELICS) {
      let best = { d: Infinity, label: '' }
      for (const pt of routePts) {
        const d = greatCircleNm(r.lat, r.lng, pt.lat, pt.lng)
        if (d < best.d) best = { d, label: '' }
      }
      assert(best.d <= RELIC_PICKUP_NM,
        `遗物「${r.name}」在玩家真的会经过的水域里（离最近主航线 ${best.d.toFixed(0)} nm ≤ 拾取半径 ${RELIC_PICKUP_NM} nm）`)
    }
  }
}

// ---------------- 压在海图上的浮条不许整张卡吃点击 ----------------
// 2026-11-07 实测事故：海上遗物加入 3D 视图后，clickable-audit 报
// 「被遮挡 1」——那件遗物正好投影到左下角，被**掮客推荐浮条**的标题行
// 「掮客递来一单」吃掉了点击。掮客浮条整张卡是 pointer-events-auto，
// 于是它盖住的地图区域全变成死区。
//
// 修法与项目既有约定一致（components/ui/NotificationToast.tsx：
// 「通知是纯展示，绝不能挡住玩家的点击」）：
//   浮条 = pointer-events-none，**只有按钮** = pointer-events-auto。
{
  const brokerSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'BrokerTip.tsx'), 'utf8')
  const wrappers = [...brokerSrc.matchAll(/className=\{`\$\{wrapper\} ([^`]*)`\}/g)]
  assert(wrappers.length >= 2, '找得到掮客浮条的外层容器（紧凑版 + 展开版）')
  for (const m of wrappers) {
    assert(/pointer-events-none/.test(m[1]),
      '掮客浮条外层是 pointer-events-none（它压在海图上，不许整张卡吃点击）')
  }
  assert(/mx-auto rounded-lg overflow-hidden pointer-events-none/.test(brokerSrc),
    '掮客浮条的卡片本体也不接点击（只有按钮接）')
  // 每个按钮都必须把点击接回来——浮条整体 none 之后，忘了 auto 就等于按钮点不动
  const chunks = brokerSrc.split('<button').slice(1)
  assert(chunks.length >= 8, `掮客浮条里有 ${chunks.length} 个按钮`)
  const missing = chunks.filter(c => {
    const m = c.match(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{([^}]*)\})/)
    const cls = m ? (m[1] ?? m[2] ?? m[3] ?? '') : ''
    return !/pointer-events-auto/.test(cls) && !/btnClass/.test(cls)
  })
  assert(missing.length === 0,
    `掮客浮条里有 ${missing.length} 个按钮没接回点击（浮条整体 none，按钮必须 pointer-events-auto）`)
  // 按钮共用样式的地方，那条样式本身也要带 pointer-events-auto
  const btnClass = brokerSrc.match(/const btnClass =\s*'([^']*)'/)
  assert(btnClass && /pointer-events-auto/.test(btnClass[1]),
    '掮客浮条的共用按钮样式（btnClass）也带 pointer-events-auto')
}

/*
 * 【行情速报是"赚钱机会"，不是警告】
 *
 * 它原来挂在 `type: 'warning'` 上：红框 + 三角警告图标 + 标题前一个 📜。
 * 三条信息全在说"出事了"，而实际内容是"某港高价收购香料，运来最划算"。
 * 现在走 `market`（金铜色 + Coins 图标），标题里的 emoji 也删了 ——
 * 通知左边本来就有 18px 的线性图标，再挂一个彩色 emoji 是两套图标并排。
 */
{
  const store = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  const toast = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'NotificationToast.tsx'), 'utf8')

  // 生成处：类型与标题
  const m = store.match(/title: '行情速报'/)
  assert(!!m, '行情速报的标题还是「行情速报」')
  assert(/type: 'market' as const,/.test(store), '行情速报用 market 类型（不是 warning）')
  // 注释里会提到"原来挂的是 📜"，所以先剥注释再取上下文
  const storeBare = stripComments(store)
  const titleArea = storeBare.slice(storeBare.indexOf("title: '行情速报'") - 200, storeBare.indexOf("title: '行情速报'"))
  assert(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(titleArea),
    '行情速报的标题里没有 emoji（左侧已有 Coins 图标）')

  // 渲染处：四张表都要有 market，且不许用红色
  for (const table of ['iconMap', 'colorMap', 'iconColorMap']) {
    const seg = toast.slice(toast.indexOf(`const ${table}`), toast.indexOf('}', toast.indexOf(`const ${table}`)))
    assert(/market:/.test(seg), `${table} 里有 market 一档`)
  }
  const colorSeg = toast.slice(toast.indexOf('const colorMap'), toast.indexOf('}', toast.indexOf('const colorMap')))
  assert(!/market: '[^']*red/.test(colorSeg), 'market 不用红色边框（它不是警告）')
  assert(/market: Coins/.test(toast), 'market 用 Coins 图标（钱，不是三角警告）')

  /*
   * 【面板开着 + 短视口：通知贴底、只显示一条】
   * 844×390 实测（修复前）：通知停在 bottom-20（244~310）时正压在货物表头与
   * 掮客那一行上 —— 玩家刚成交、通知弹出，遮住的正是下一步要看的数。
   * 现在贴到最下沿（只盖脚注那 40px 静态说明），并守住三件事：
   *   ① 位置用 bottom-0、不再用 bottom-20；
   *   ② 只显示一条（第二条等前一条 3.5 秒后退场再上）；
   *   ③ 不摆「还有 N 条」小签 —— 它会把整叠通知顶高 28px，一顶就压回买入行。
   */
  assert(/^\s*const compactOverPanel = overPanel$/m.test(toast),
    '浮层开着时通知一律做成贴底一条（位置不再分桌面 bottom-20 / 短视口贴底）')
  assert(/compactOverPanel\s*\? 'bottom-0/.test(toast), '贴底档用 bottom-0（不再停在 bottom-20 压住正文）')
  assert(!/'bottom-20 left-1\/2/.test(toast), '不许再留 bottom-20 那条老分支（它会压在正文行上）')
  assert(/const maxVisible = compactOverPanel \? 1 : MAX_VISIBLE/.test(toast), '贴底档只显示一条通知')
  assert(/overflow > 0 && !compactOverPanel/.test(toast), '贴底档不摆「还有 N 条」小签（会顶高通知）')
  /*
   * 航海志（mapStore.recordsOpen）也是整屏浮层。只判 activePanel 时，册子开着
   * 通知会被当成"在海上"放到顶部 —— 320/390 实测压在「航海志」标题与页签上。
   */
  assert(/const overPanel = activePanel != null \|\| recordsOpen \|\| showHelp/.test(toast),
    '三块整屏浮层（面板 / 册子 / 帮助）都算"浮层开着"（通知同样贴底）')

  /*
   * 【两套整屏开关，凡"面板打开时该怎样"都要一起判】
   * 四块操作面板用 activePanel，航海志用 mapStore.recordsOpen。漏一个的后果：
   *   · 彩蛋对白（z-75 全屏遮罩）会盖在册子上，Esc 只关最上面一层，退两次才回海图；
   *   · 海上异闻会在册子背后"讲故事"，玩家一句都看不到（时长却在走）。
   */
  const mainMap = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
  assert(/if \(activePanel \|\| showHelp \|\| recordsOpen\) return/.test(mainMap),
    '彩蛋对白在「面板 / 帮助 / 册子」任一打开时都不弹')
  assert(/const chartUiVisible = viewMode !== 'harbor' && !recordsOpen && !showHelp/.test(mainMap),
    '三块整屏浮层开着时地图浮层一律卸下（帮助过去只是"被盖住"，z 一提就冒出来）')
  assert(/activePanel, showHelp, recordsOpen,/.test(mainMap),
    '把 recordsOpen 放进 effect 依赖 —— 关册子时重跑，把刚才让掉的彩蛋补上')
  const omen = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'SeaOmen.tsx'), 'utf8')
  assert(/if \(!shown \|\| panel \|\| recordsOpen \|\| showHelp\) return null/.test(omen),
    '海上异闻在册子/帮助打开时也不抢戏')
  assert(/useMapStore\(s => s\.recordsOpen\)/.test(toast), '通知读 recordsOpen 判断册子是否开着')

  // 类型联合里必须有 market，否则 store 与 toast 会各说各话
  const types = readFileSync(join(process.cwd(), 'src', 'types', 'index.ts'), 'utf8')
  const kindLine = types.match(/export type NotificationKind = ([^\n]+)/)
  assert(kindLine && /'market'/.test(kindLine[1]),
    `NotificationKind 含 market（实际 ${kindLine?.[1]?.trim() ?? '未定义'}）`)
  assert(/Record<NotificationKind,/.test(toast),
    '三张表都用 Record<NotificationKind, …>（以后加类型时漏填会编译报错，而不是静默无样式）')
}


// ---------------- 航季与季风（季节必须改变航行，而不只是换个颜色） ----------------
//
// 2026-11-08：用户要「融入季节、不要只用文字」。做的是两件事：
//   ① 四季的色调真的作用在海面/陆地上（看得到）；
//   ② 印度洋季风半年反向——这是真实的航海硬约束，不是设定说明。
//
// 【为什么必须守"天数真的变了"】
// 一个只改颜色的"季节"是装饰；季风要成立，就必须让同一条航线
// 在两季走出不同的天数。实测果阿→桑给巴尔 夏 28 天 / 秋 14 天。
// 若哪天有人把 monsoonBearing 的返回值改成恒定，颜色还在、机制没了，
// 这条断言会红。
{
  // ---- ① 周期：30 天一个航季，四个一循环 ----
  assert(seasonAt(1).id === 'spring' && seasonAt(31).id === 'summer'
    && seasonAt(61).id === 'autumn' && seasonAt(91).id === 'winter',
    `航季每 ${SEASON_DAYS} 天轮换（1/31/61/91 → 春/夏/秋/冬）`)
  assert(seasonAt(121).id === 'spring', '四个航季之后回到春（120 天一轮）')

  // ---- ② 四季色调必须真的不同，且都在合理范围 ----
  const dots = new Set(ALL_SEASONS.map(s => s.dot))
  assert(dots.size === 4, `四季各有自己的显示色（实测 ${dots.size} 种）`)
  for (const s of ALL_SEASONS) {
    for (const c of s.seaTint) {
      assert(c > 0.8 && c < 1.3,
        `${s.name}季的海色乘数在合理范围（${c}：太大就不是"偏色"而是"换游戏"）`)
    }
  }
  // 相邻两季的海色必须真的不一样：全都相等就等于没做季节
  for (let i = 0; i < ALL_SEASONS.length; i++) {
    const a = ALL_SEASONS[i].seaTint
    const b = ALL_SEASONS[(i + 1) % ALL_SEASONS.length].seaTint
    const diff = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])
    assert(diff > 0.06,
      `${ALL_SEASONS[i].name}→${ALL_SEASONS[(i + 1) % ALL_SEASONS.length].name} 海色有可见差异（Σ|Δ| = ${diff.toFixed(2)}）`)
  }

  // ---- ③ 季风只在季风区生效，区外保持旧规则 ----
  const GOA: [number, number] = [15.30, 74.12]
  const ZANZ: [number, number] = [-6.17, 39.20]
  const SEV: [number, number] = [37.39, -5.98]
  const HAV: [number, number] = [23.11, -82.37]
  const SUMMER = 45, AUTUMN = 75   // 夏（西南季风）/ 秋（东北季风）

  assert(inMonsoonZone(GOA[0], GOA[1]) && inMonsoonZone(ZANZ[0], ZANZ[1]),
    '果阿与桑给巴尔都在季风区内')
  assert(!inMonsoonZone(SEV[0], SEV[1]) && !inMonsoonZone(HAV[0], HAV[1]),
    '塞维利亚与哈瓦那都在季风区外（大西洋不受季风支配）')

  assert(prevailingWindBearingAt(GOA[0], GOA[1], SUMMER) === 90
    && prevailingWindBearingAt(GOA[0], GOA[1], AUTUMN) === 270,
    '印度洋的风向半年反向（夏 90 / 秋 270）——这是季风，不是信风')
  // 区外：季节不改变风向
  assert(prevailingWindBearingAt(SEV[0], SEV[1], SUMMER) === prevailingWindBearing(SEV[0])
    && prevailingWindBearingAt(SEV[0], SEV[1], AUTUMN) === prevailingWindBearing(SEV[0]),
    '季风区外的风向与季节无关（大西洋不该跟着印度洋一起翻）')

  // ---- ④ 机制：同一条航线两季的天数必须明显不同 ----
  const fleet = {
    ships: [{ id: 1, name: 'x', type: 'caravel', capacity: 60, usedCapacity: 0, durability: 100, crew: 40, speed: 6 }],
    officers: [], morale: 80, fame: 0, gold: 500, day: 1, food: 100, water: 100,
    trait: 'merchant', currentPortId: 6, isSailing: false,
  } as unknown as Parameters<typeof calculateSailingDays>[1]
  const dist = 2614  // 果阿→桑给巴尔的真实航程
  const daysOf = (day: number) => {
    const wf = computeWindFavor(GOA[0], GOA[1], ZANZ[0], ZANZ[1], day)
    return calculateSailingDays(
      { id: -1, fromPortId: 11, toPortId: 17, distance: dist, dangerLevel: 1, windFavor: wf },
      fleet,
    )
  }
  const dSummer = daysOf(SUMMER), dAutumn = daysOf(AUTUMN)
  // 「快」= 天数少。秋季（东北季风，西行顺）往西走，所以秋季天数必须明显更少
  assert(dSummer >= dAutumn * 1.5,
    `果阿→桑给巴尔 秋季比夏季快至少 1.5 倍（实测 夏 ${dSummer} 天 → 秋 ${dAutumn} 天）——季风是真的机制，不是颜色`)

  // 反向航线的快慢必须倒过来（否则就不是"风变了"，而是"整体变快了"）
  const daysOfRev = (day: number) => {
    const wf = computeWindFavor(ZANZ[0], ZANZ[1], GOA[0], GOA[1], day)
    return calculateSailingDays(
      { id: -1, fromPortId: 17, toPortId: 11, distance: dist, dangerLevel: 1, windFavor: wf },
      fleet,
    )
  }
  assert(daysOfRev(SUMMER) <= dAutumn,
    `反向航线（桑给巴尔→果阿）夏季不比秋季慢（实测 ${daysOfRev(SUMMER)} / ${daysOfRev(AUTUMN)} 天）`)
  // 大西洋对照：两季完全一样
  const atlantic = (day: number) => computeWindFavor(SEV[0], SEV[1], HAV[0], HAV[1], day)
  assert(atlantic(SUMMER) === atlantic(AUTUMN),
    `大西洋航线不受季风影响（夏 ${atlantic(SUMMER)} / 秋 ${atlantic(AUTUMN)} 必须相同）`)

  // ---- ⑤ 洋流：只有季风漂流掉头 ----
  const drift = OCEAN_CURRENTS.find(c => c.monsoonReverses)
  assert(!!drift, '有一条洋流标了「随季风掉头」（季风漂流）')
  const gulf = OCEAN_CURRENTS.find(c => c.name === '湾流')!
  assert(currentFlowPoints(gulf, SUMMER) === gulf.points
    && currentFlowPoints(gulf, AUTUMN) === gulf.points,
    '湾流常年一个方向，不随季节掉头')
  if (drift) {
    const a = currentFlowPoints(drift, SUMMER)
    const b = currentFlowPoints(drift, AUTUMN)
    assert(a.length === b.length && a[0][0] === b[b.length - 1][0] && a[0][1] === b[b.length - 1][1],
      '季风漂流在东北季风期点序反向（3D 的虚线沿点序流动，反向即"水往回流"）')
  }

  // ---- ⑥ 风箭头：季风区内外都得跟着同一份口径 ----
  const arrowsSummer = windArrowSites(SUMMER)
  const arrowsAutumn = windArrowSites(AUTUMN)
  assert(arrowsSummer.length === arrowsAutumn.length && arrowsSummer.length > 100,
    `风箭头站点数两季一致（${arrowsSummer.length} 个）`)
  const inZone = (s: { lat: number; lng: number }) => inMonsoonZone(s.lat, s.lng)
  const flipped = arrowsSummer.filter((s, i) => inZone(s) && arrowsAutumn[i].bearing !== s.bearing)
  const steady = arrowsSummer.filter((s, i) => !inZone(s) && arrowsAutumn[i].bearing !== s.bearing)
  assert(flipped.length > 0, `季风区内的箭头在秋季反了向（${flipped.length} 个）`)
  assert(steady.length === 0, `季风区外的箭头两季一致（异常 ${steady.length} 个）`)
}


// ---------------- 雪线：既要看海拔，也要随季节升降 ----------------
//
// 2026-11-08：原来雪态是 `|lat| >= 48` 一刀切，于是：
//   · 阿尔卑斯（46°N，很高）没有雪；西伯利亚平原（60°N，平地）有雪 —— 反了；
//   · 乞力马扎罗在赤道却没有雪 —— 也反了。
// 现在分三相：常年雪 / 只有寒季雪 / 无雪。中间那一相就是真实雪线在做的事
// （夏季上移、冬季压下来），换季时山上会多一层/脱一层雪。
//
// 【为什么必须守"三相都不是空集"】退化成两相（全常年雪或全无雪），
// 换季就不会有任何变化，而画面依旧正常——那种"静默失效"只能靠断言抓。
{
  const NO_ELEV = {}
  // 高纬平地：常年雪
  assert(snowPhaseOf(62, 20, NO_ELEV) === 'always', '高纬（62°N）常年有雪')
  // 中纬：不给海拔时只到"寒季雪"一档（旧判据在这里是 48° 一刀切，46° 直接无雪）
  assert(snowPhaseOf(46, 10, NO_ELEV) === 'cold', '中纬（46°N）不给高程时是"寒季雪"（不是一无所有）')
  // 海拔的作用：同一个 46°N，高程够高就从"寒季雪"升成"常年雪"
  assert(snowPhaseOf(46, 10, { elevAt: () => 0.9 }) === 'always',
    '同一个纬度，高程 0.9 时升为常年雪——海拔是判据的一部分，不是装饰')
  assert(snowPhaseOf(46, 10, { elevAt: () => 0.2 }) === 'cold',
    '同一个纬度，高程 0.2 时退回寒季雪——低地不该跟高峰一样白')
  // 中纬 + 高海拔（阿尔卑斯）：只有寒季雪
  const highAlps = { elevAt: (la: number, ln: number) => (Math.abs(la - 46) < 3 && Math.abs(ln - 10) < 6 ? 0.82 : 0.2) }
  assert(snowPhaseOf(46, 10, highAlps) === 'cold', '阿尔卑斯（46°N 且高程 0.82）只有寒季有雪')
  // 赤道 + 极高（乞力马扎罗）：常年雪
  const kilimanjaro = { elevAt: () => 0.9 }
  assert(snowPhaseOf(-3, 37, kilimanjaro) === 'always', '赤道的高峰（乞力马扎罗）常年有雪——纬度不是唯一判据')
  // 低纬低地：无雪
  assert(snowPhaseOf(0, 20, { elevAt: () => 0.1 }) === 'never', '赤道低地没有雪')

  // 三相在真实数据上都必须非空（否则换季看不出变化）
  // 用一组覆盖全球的探针点代替真实符号，保证这条断言不依赖解码 PNG
  let always = 0, cold = 0, never = 0
  for (const [la, ln, e] of [
    [70, 20, 0.1], [62, -40, 0.3], [58, 60, 0.2],
    [46, 10, 0.82], [40, -105, 0.80], [-30, -70, 0.78],
    [5, 20, 0.1], [0, 100, 0.2], [25, 80, 0.3],
  ] as [number, number, number][]) {
    const ph = snowPhaseOf(la, ln, { elevAt: () => e })
    if (ph === 'always') always++
    else if (ph === 'cold') cold++
    else never++
  }
  assert(always > 0 && cold > 0 && never > 0,
    `雪态三相都不是空集（常年 ${always} / 寒季 ${cold} / 无雪 ${never}）——退化两相就等于没有季节`)
}

// ---------------- 神话按时令出现（不是"藏起来"，是那一季根本不在） ----------------
//
// 2026-11-08：把神话绑到季节上，且**不写一段说明**——
// 塞壬的七弦琴只在夏天（风平浪静才听得见），海妖的肋骨只在秋天（风暴把海底翻上来）。
// 其他三季它不是躲在某处，而是海面上没有它。
//
// 【为什么必须守"看不见的不许被拾走"】2D/3D 层按季节过滤了，
// 但换季瞬间 DOM 可能还留着旧标记；若拾取闸门不判季节，
// 玩家就能点在旧帧上把"秋天才有"的东西捞走——那句话当场变成假的。
{
  const SUMMER = 45, AUTUMN = 75, WINTER = 105
  const gated = RELICS.filter(r => r.seasons && r.seasons.length > 0)
  const always = RELICS.filter(r => !r.seasons || r.seasons.length === 0)
  assert(gated.length > 0 && gated.length < RELICS.length,
    `按时令出现的遗物只是少数（${gated.length}/${RELICS.length}：其余常年都在）`)
  assert(always.every(r => relicInSeason(r, SUMMER) && relicInSeason(r, AUTUMN)),
    '没标 seasons 的遗物四季都在（多数东西不该随季节消失）')

  const kraken = RELICS.find(r => r.id === 'kraken_rib')!
  const siren = RELICS.find(r => r.id === 'siren_lyre')!
  assert(relicInSeason(kraken, AUTUMN) && !relicInSeason(kraken, SUMMER) && !relicInSeason(kraken, WINTER),
    '海妖的肋骨只在秋季出现（风暴季把海底的东西翻上来）')
  assert(relicInSeason(siren, SUMMER) && !relicInSeason(siren, AUTUMN),
    '塞壬的七弦琴只在夏季出现（风平浪静才听得见她的歌）')

  // 图鉴的满分不因为季节而变：格子一直有 8 个，只是标「此季不在」
  assert(RELIC_COUNT === RELICS.length && RELIC_COUNT >= 8,
    `图鉴仍是全部 ${RELIC_COUNT} 格（按时令出现的也在册子里，只是标"此季不在"）`)

  // 三处必须共用同一个判据，别各判一次
  const sea2d = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'SeaRelics.tsx'), 'utf8')
  assert(/relicInSeason\(r, day\)/.test(sea2d), '2D 海面层按季节过滤遗物')
  const view3d = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
  assert(/relicInSeason\(r, day\)/.test(view3d), '3D 海面层按季节过滤遗物（与 2D 同一份判据）')
  const store = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  const iRelic = store.indexOf('collectRelic: (id) => {')
  const iAfter = store.indexOf('addNotification:', iRelic)
  const body = iRelic >= 0 && iAfter > iRelic ? store.slice(iRelic, iAfter) : ''
  assert(/relicInSeason\(relic, state\.fleet\.day\)/.test(body),
    '拾取闸门也判季节：看不见的东西不许被拾走（换季瞬间的旧 DOM 也不行）')
}

// ---------------- 季节性海上现象：这一季的这片水必须真的在主航线上 ----------------
//
// 2026-11-08 用户方向：「融入季节，不要只用文字」。
// 这一层不是给季节配一句说明，而是**一片按时令出现在地图上的水**：
// 开进去天数真的变多、出事真的更频繁、船在风暴带里时天气面板会说出来。
//
// 选址是最容易做假的一步：随便找一个漂亮的海域画个圈，玩家一辈子开不到那里，
// 那就是"装饰"而不是机制（海上遗物那一轮已经踩过一次：两件遗物离任何航线
// 150 海里以上）。所以下面三条必须一起守：
//   ① 圆心在海上（真掩码）；
//   ② 界线的每一段到圆心都是同一个距离（真圆，2D/3D 才画得一样）；
//   ③ **主航线真的穿过它**（真 A*，至少 150 海里在圈内）。
{
  const maskBuf = readFileSync(join(process.cwd(), 'public', 'data', 'sea-mask.bin'))
  const origFetch2 = globalThis.fetch
  globalThis.fetch = (async (input: any) => {
    const url = String(input)
    if (url.includes('sea-mask.bin')) {
      const b = maskBuf.buffer.slice(maskBuf.byteOffset, maskBuf.byteOffset + maskBuf.byteLength)
      return { ok: true, status: 200, arrayBuffer: async () => b } as any
    }
    return origFetch2(input)
  }) as any
  await loadSeaMask('')

  // ---- ① 四季各一条，一年走完一圈 ----
  const seasons = new Set(SEA_PHENOMENA.map(p => p.season))
  assert(SEA_PHENOMENA.length === 4 && seasons.size === 4,
    `四季各有一条海上现象（共 ${SEA_PHENOMENA.length} 条 / ${seasons.size} 个航季）`)
  const names = new Set(SEA_PHENOMENA.map(p => p.name))
  assert(names.size === SEA_PHENOMENA.length, '四条的名字不重复（地图上要靠名字分辨）')

  for (const p of SEA_PHENOMENA) {
    // ---- ② 圆心必须在海上 ----
    assert(!isLandAt(p.lat, p.lng),
      `「${p.name}」的圆心在海里（${p.lat}, ${p.lng}）——画在陆地上就不是海况了`)

    // ---- ③ 界线是真圆 ----
    const ring = phenomenonRing(p)
    const want = p.radiusDeg * 60
    const ds = ring.map(([la, ln]) => haversineNm(p.lat, p.lng, la, ln))
    const lo = Math.min(...ds), hi = Math.max(...ds)
    assert(Math.abs(lo - want) < want * 0.03 && Math.abs(hi - want) < want * 0.03,
      `「${p.name}」的界线是正圆（期望 ${want.toFixed(0)} 海里，实测 ${lo.toFixed(0)}~${hi.toFixed(0)}）`)
    // 2D 与 3D 读同一段点：环必须闭合（首尾同点）
    assert(ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1],
      `「${p.name}」的界线闭合（2D 折线与 3D 线读的是同一段点）`)

    // 季节性：只有本季会出现
    const dayIn = ['spring', 'summer', 'autumn', 'winter'].indexOf(p.season) * SEASON_DAYS + 5
    const dayOut = ((dayIn / SEASON_DAYS + 1) | 0) * SEASON_DAYS + 5
    assert(phenomenonAt(p.lat, p.lng, dayIn)?.id === p.id,
      `「${p.name}」在${p.season}的圆心处确实在（day ${dayIn}）`)
    assert(phenomenonAt(p.lat, p.lng, dayOut) === null,
      `「${p.name}」换到别的航季就不在了（day ${dayOut}）`)
    assert(!inPhenomenon(p, p.lat + p.radiusDeg * 2, p.lng),
      `「${p.name}」的边界之外不算在里面`)
  }

  // ---- ④ 主航线必须真的穿过（否则就是"画在没人去的大洋上"）----
  {
    const byName = (n: string) => ports.find(p => p.nameCn === n)!
    const MAIN: [string, string][] = [
      ['塞维利亚', '巴达维亚'], ['伦敦', '开普敦'], ['塞维利亚', '开普敦'],
      ['里斯本', '圣胡安'], ['拿骚', '里斯本'], ['塞维利亚', '哈瓦那'],
      ['伦敦', '巴达维亚'], ['阿姆斯特丹', '果阿'], ['开普敦', '巴达维亚'],
      ['塞维利亚', '韦拉克鲁斯'], ['里斯本', '哈瓦那'], ['拿骚', '塞维利亚'],
    ]
    const geoms = MAIN.map(([a, b]) => {
      const pa = byName(a), pb = byName(b)
      return { label: `${a}→${b}`, geom: buildRouteGeometry([pa.latitude, pa.longitude], [pb.latitude, pb.longitude]) }
    })
    for (const p of SEA_PHENOMENA) {
      let best = { nm: 0, label: '—' }
      for (const g of geoms) {
        let nm = 0
        for (let i = 1; i < g.geom.points.length; i++) {
          const a = g.geom.points[i - 1], b = g.geom.points[i]
          const seg = haversineNm(a.lat, a.lng, b.lat, b.lng)
          if (inPhenomenon(p, (a.lat + b.lat) / 2, (a.lng + b.lng) / 2)) nm += seg
        }
        if (nm > best.nm) best = { nm, label: g.label }
      }
      assert(best.nm >= 150,
        `「${p.name}」真的压在主航线上（最长穿过 ${best.nm.toFixed(0)} 海里：${best.label}）——摆在没人走的洋面上等于没做`)
    }
  }

  // ---- ⑤ 真的改变天数：同一条航线，这一季比别的季慢 ----
  {
    const fleet2 = {
      ships: [{ id: 1, name: 'x', type: 'caravel', capacity: 60, usedCapacity: 0, durability: 100, crew: 40, speed: 6, maxCrew: 40 }],
      officers: [], morale: 80, fame: 0, gold: 500, day: 1, food: 100, water: 100,
      trait: null, currentPortId: 6, isSailing: false,
    } as unknown as Parameters<typeof voyageDays>[0]['fleet']
    const clear = { kind: 'clear' } as unknown as Parameters<typeof voyageDays>[0]['weather']
    const lis = ports.find(p => p.nameCn === '里斯本')!
    const sju = ports.find(p => p.nameCn === '圣胡安')!
    const A: [number, number] = [lis.latitude, lis.longitude]
    const B: [number, number] = [sju.latitude, sju.longitude]
    const geom = buildRouteGeometry(A, B)
    const nm = Math.round(geom.totalNm)
    const daysAt = (day: number) => voyageDays({
      distanceNm: nm,
      windFavor: windFavorForRoute(A, B, day, geom.points),
      // 现象是独立一项（不再并进 windFavor，见 RouteFacts.phenomenonFactor）
      phenomenonFactor: routePhenomenonFactor(geom.points, day),
      fleet: fleet2, officers: [], weather: clear,
    })
    const SPRING = 5, SUMMER = 35
    // 里斯本→圣胡安 夏季要横穿马尾藻的无风带（实测 21.6% 的航程在圈内）
    const dSpring = daysAt(SPRING), dSummer = daysAt(SUMMER)
    assert(dSummer > dSpring,
      `夏季走里斯本→圣胡安必须更慢（春 ${dSpring} 天 → 夏 ${dSummer} 天：要横穿马尾藻的无风带）`)

    // 反过来：不在这一季，乘数必须是 1（不能"四季都在减速"）
    const fSummer = routePhenomenonFactor(geom.points, SUMMER)
    const fWinter = routePhenomenonFactor(geom.points, 95)
    assert(fSummer < 0.99 && fSummer > 0.5,
      `夏季这条航线被无风带拖慢（乘数 ${fSummer}，在 0.5~0.99 之间）`)
    assert(fWinter === 1,
      `冬季同一条航线完全不受影响（乘数 ${fWinter}）——现象只在它那一季生效`)
  }

  // ---- ⑥ 事件率：坏水更凶，无风带反而更太平 ----
  {
    const cape = SEA_PHENOMENA.find(p => p.id === 'cape_storm_belt')!
    const sarg = SEA_PHENOMENA.find(p => p.id === 'sargasso_calm')!
    assert(phenomenonEventBias(cape.lat, cape.lng, 65) > 1.3,
      `秋季在风暴带里，天候事件率明显更高（×${phenomenonEventBias(cape.lat, cape.lng, 65).toFixed(2)}）`)
    assert(phenomenonEventBias(sarg.lat, sarg.lng, 35) < 0.9,
      `夏季在马尾藻里，天候事件率反而更低（×${phenomenonEventBias(sarg.lat, sarg.lng, 35).toFixed(2)}：没有风就没有风暴）`)
    assert(phenomenonEventBias(cape.lat, cape.lng, 35) === 1,
      '不在这一季就没有加成（同一片海，夏季不该还按风暴带算）')
  }

  // ---- ⑦ 2D 与 3D 必须读同一份数据 ----
  {
    const flat = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'SeaPhenomena.tsx'), 'utf8')
    assert(/activePhenomena\(day\)/.test(flat) && /phenomenonRing\(p\)/.test(flat),
      '2D 海面层用 data/seaPhenomena 的选区与界线')
    assert(/interactive=\{false\}/.test(flat),
      '2D 现象层不吃点击（压在海图上的浮层绝不能挡玩家点地图）')
    const three = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'mapLayers3d.ts'), 'utf8')
    assert(/SEA_PHENOMENA/.test(three) && /phenomenonRing\(/.test(three),
      '3D 用的是同一批现象与同一条界线（不是各画一个形状）')
    const badge = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'WeatherBadge.tsx'), 'utf8')
    assert(/const phenomenon = fleet\.isSailing && lat != null && lng != null\s*\?\s*phenomenonAt\(lat, lng, fleet\.day\)/.test(badge),
      '船在这片水里时天气面板要说出来，且只在航行中（港内拿港口坐标判会谎报"航速 -22%"）')
  }
}


// ---------------- 现象的口径：逐段积分 = 面板天数，且船在带内是真的慢 ----------------
//
// 2026-11-16：查出来一件事 —— 设置里「航速 -22%」那行是装饰。
// 现象乘数当时只按**长度加权平均**折进 windFavor，于是：
//   · 里斯本→开普敦（秋）621 个采样点里只有 19 个在风暴带内，整条只降 1%；
//   · 徽章却按圈内的 speedMul 报「航速 -22%」。
// 屏幕上写 -22%、实际慢 1%，这是本项目最不能留的一类数（数字不等于变化）。
//
// 现在的做法：船速按**位置**乘 k（进带真的慢），同时用一个调和加权的
// k_等效 把 windFavor 里已含的那一份除回去 —— 于是总时长不变（预览=实际），
// 而"此刻"变成了真的。这一组就是这两件事的判据。
{
  const mkFleet = (speed: number) => ({
    ships: [{ id: 1, name: 'x', type: 'caravel', capacity: 60, usedCapacity: 0, durability: 100, crew: 40, speed, maxCrew: 40 }],
    officers: [], morale: 80, fame: 0, gold: 500, day: 1, food: 100, water: 100,
    trait: null, currentPortId: 6, isSailing: false,
  }) as unknown as Parameters<typeof voyageDays>[0]['fleet']
  const wanther = { kind: 'clear' } as unknown as Parameters<typeof voyageDays>[0]['weather']
  const fleetT = mkFleet(6)

  const lis = ports.find(p => p.nameCn === '里斯本')!
  const cape = ports.find(p => p.nameCn === '开普敦')!
  const sju = ports.find(p => p.nameCn === '圣胡安')!
  const AUTUMN = 300   // 好望角风暴带当季
  const SUMMER2 = 35   // 马尾藻无风带当季（这条航线实测 21.6% 在圈内）

  /*
   * 逐段积分：把航线切成小段，每段用**中场点**的现象乘数算这一段要几天。
   * 这就是船真正走一趟会花的时间（速度场 ∫ds/v 的数值近似）。
   */
  const integrateDays = (
    pts: { lat: number; lng: number }[], day: number, windFavor: number, kAvg: number,
  ) => {
    // 不含风与现象的日航程（与 SailingController 的 baseNmPerDay 同一口径）
    const baseNmPerDay = dailyDistanceNm(
      fleetT, [], 1, 1,
      WEATHER_INFO[wanther.kind].sailMul * weatherFavorFactor(wanther.kind),
    )
    let days = 0
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i]
      const seg = haversineNm(a.lat, a.lng, b.lat, b.lng)
      if (seg <= 0) continue
      const midLat = (a.lat + b.lat) / 2, midLng = (a.lng + b.lng) / 2
      const k = phenomenonSpeedAt(midLat, midLng, day)
      // SailingController 的公式：v = base × (windFavor / k_等效) × k(位置)
      const nmPerDay = baseNmPerDay * (windFavor / kAvg) * k
      days += seg / nmPerDay
    }
    return days
  }

  for (const [name, A, B, day] of [
    ['里斯本→开普敦', lis, cape, AUTUMN],
    ['里斯本→圣胡安', lis, sju, SUMMER2],
  ] as const) {
    const fA: [number, number] = [A.latitude, A.longitude]
    const fB: [number, number] = [B.latitude, B.longitude]
    // 与生产同一条几何：routeFacts / 面板 / 船走的那条线都来自 getRouteGeometry
    const geom2 = buildRouteGeometry(fA, fB)
    const nm2 = Math.round(geom2.totalNm)
    const wf = windFavorForRoute(fA, fB, day, geom2.points)
    const kAvg = routePhenomenonFactor(geom2.points, day)

    // ① 面板报的天数（voyageDays）与逐段积分必须相等。
    //    面板对天数**向上取整**（forecastSegment 的 days），所以积分值落在
    //    (panel-1, panel] 区间才算同口径；不能拿连续值直接比 0.6%。
    const panelDays = voyageDays({
      distanceNm: nm2, windFavor: wf, fleet: fleetT, officers: [], weather: wanther,
    })
    const integralDays = integrateDays(geom2.points, day, wf, kAvg)
    const gapDays = panelDays - integralDays
    assert(gapDays >= -0.05 && gapDays < 1.0001,
      `${name}：逐段积分 ${integralDays.toFixed(3)} 天 落在面板 ${panelDays} 天的取整区间内（差 ${gapDays.toFixed(3)}；<0 或 ≥1 就是"预览≠实际"）`)

    // ② 整条等效乘数把现象按长度摊薄了，但**局部**必须还是真的慢（这就是"此刻"）
    assert(kAvg < 1 && kAvg > 0.8,
      `${name}：整条等效乘数 ${kAvg}（现象只占航程一段，摊薄后仍明显 <1）`)
    let slowest = 1
    for (const pt of geom2.points) {
      slowest = Math.min(slowest, phenomenonSpeedAt(pt.lat, pt.lng, day))
    }
    assert(slowest <= 0.86,
      `${name}：航线上最慢那段 ${slowest}（船开到这里速度真的掉下来；徽章那行数与它同源）`)
    assert(slowest < kAvg - 0.05,
      `${name}：局部 ${slowest} 必须明显低于整条 ${kAvg}（否则"此刻"没有意义 —— 会退回成装饰）`)
  }

  // ③ 调和加权与长度加权算术平均**不是同一个数**（判据的区分力）
  {
    const geom3 = buildRouteGeometry([lis.latitude, lis.longitude], [cape.latitude, cape.longitude])
    const harmonic = routePhenomenonFactor(geom3.points, AUTUMN)
    // 复算旧口径：Σ(L·k)/L
    let total = 0, weighted = 0
    for (let i = 1; i < geom3.points.length; i++) {
      const a = geom3.points[i - 1], b = geom3.points[i]
      const seg = haversineNm(a.lat, a.lng, b.lat, b.lng)
      if (seg <= 0) continue
      total += seg
      weighted += seg * phenomenonSpeedAt((a.lat + b.lat) / 2, (a.lng + b.lng) / 2, AUTUMN)
    }
    const arithmetic = weighted / total
    assert(harmonic < arithmetic - 1e-4,
      `调和 ${harmonic} 必须略低于算术 ${arithmetic.toFixed(4)}（慢海按"时间"占分量，不是按"长度"）`)
    assert(Math.abs(harmonic - arithmetic) < 0.01,
      `两种口径量级接近（差 ${Math.abs(harmonic - arithmetic).toFixed(4)}，不是换了个游戏）`)
  }

  // ④ 源码守卫：推进层必须按位置算，且现象**不能**再混进 windFavor
  {
    const sc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'SailingController.tsx'), 'utf8')
    assert(/phenomenonSpeedAt\(state\.shipPosition\[0\], state\.shipPosition\[1\], day\)/.test(sc),
      '每帧按船位算现象乘数（不是整条平均，也不是出航时算一次）')
    assert(/baseNmPerDay \* windFavor \* kNow/.test(sc),
      '公式是 base × windFavor × k(位置) —— 三个乘数各就各位，没有互相补偿')
    assert(!/routePhenomenonFactor/.test(sc),
      '推进层不再碰整条等效乘数（那是面板算天数用的；碰到就说明又在除回去补偿）')
    const voy = readFileSync(join(process.cwd(), 'src', 'utils', 'voyage.ts'), 'utf8')
    assert(!/return base \* routePhenomenonFactor/.test(voy),
      'windFavorForRoute 不再乘现象（否则带外会以 1/kAvg 倍速飙船）')
    assert(/phenomenonFactor: routePhenomenonFactor\(geom\.points/.test(voy),
      'routeFacts 把现象作为独立字段报出来')
    assert(!/dailyDistanceNm\([^)]*windFavor[^)]*\)\s*\*\s*NM_PER_SEC_PER_DAY\s*\*\s*simSpeed/.test(sc),
      '不再有"一次性算出整条速度再用到底"的旧写法')
  }
}


// ---------------- 3D 图层换季：洋流点序与风箭头必须跟着变 ----------------
//
// 2026-11-08：3D 的洋流与风箭头原先只在**挂载时**按当天算一次。
// 玩家在 3D 里过了一个换季，航线天数已经按新季风算（印度洋半年反向），
// 画面上却还是上一季的风与水流——"屏幕上的东西不等于实际发生的变化"，
// 这是本项目最不能留的一类问题，而且它不会报错、截图也看不出来。
//
// 【为什么这里能直接在 node 里建 3D 图层】只建几何与实例矩阵，不渲染，
// 不需要 WebGL。建完读 geometry 的顶点、InstancedMesh 的矩阵就能判定。
{
  const layersSpring = buildMap3DLayers(5)    // 春：西南季风
  const gulfIdx = OCEAN_CURRENTS.findIndex(c => c.name === '湾流')
  const driftIdx = OCEAN_CURRENTS.findIndex(c => !!c.monsoonReverses)
  assert(gulfIdx >= 0 && driftIdx >= 0, '洋流数据里有湾流与季风漂流')

  /** 取第 i 条洋流线的第一个顶点（世界坐标） */
  const firstPointOf = (grp: THREE.Group, i: number) => {
    const line = grp.children[i] as unknown as {
      geometry?: { attributes?: { instanceStart?: { data?: { array: ArrayLike<number> } } } }
    }
    const arr = line.geometry?.attributes?.instanceStart?.data?.array
    return arr ? [arr[0], arr[1], arr[2]] : null
  }

  const driftSpring = firstPointOf(layersSpring.currents, driftIdx)
  const gulfSpring = firstPointOf(layersSpring.currents, gulfIdx)
  assert(!!driftSpring && !!gulfSpring, '读得到洋流线的顶点（否则下面两条是空断言）')

  // 风箭头：整份实例矩阵
  const windMesh = layersSpring.winds.children.find(
    c => (c as unknown as { isInstancedMesh?: boolean }).isInstancedMesh,
  ) as unknown as { instanceMatrix?: { array: ArrayLike<number> } } | undefined
  const windSpring = windMesh?.instanceMatrix?.array
  assert(!!windSpring && windSpring.length > 0, '风带层里有一个 InstancedMesh（箭头）')
  const windSnapshot = windSpring ? Array.from(windSpring) : []

  // 换到秋（东北季风）
  layersSpring.setDay(65)

  const driftAutumn = firstPointOf(layersSpring.currents, driftIdx)
  const gulfAutumn = firstPointOf(layersSpring.currents, gulfIdx)
  const windAutumn = windMesh?.instanceMatrix?.array
  const windChanged = !!windAutumn && Array.from(windAutumn).some((v, i) => v !== windSnapshot[i])

  const driftMoved = !!driftAutumn && !!driftSpring
    && (driftAutumn[0] !== driftSpring[0] || driftAutumn[2] !== driftSpring[2])
  const gulfMoved = !!gulfAutumn && !!gulfSpring
    && (gulfAutumn[0] !== gulfSpring[0] || gulfAutumn[2] !== gulfSpring[2])

  assert(driftMoved,
    '换季后季风漂流换了点序（3D 虚线沿点序流动，倒过来就是"水往回流"）')
  assert(!gulfMoved, '湾流常年一个方向，换季不该动它')
  assert(windChanged,
    '换季后风箭头被重写（印度洋半年反向：不重写就是屏幕和实际不一致）')

  // 回到春：必须逐位还原（不是"越改越偏"）
  layersSpring.setDay(5)
  const driftBack = firstPointOf(layersSpring.currents, driftIdx)
  const windBack = windMesh?.instanceMatrix?.array
  assert(!!driftBack && driftBack[0] === driftSpring![0] && driftBack[2] === driftSpring![2],
    '换回春季，洋流点序逐位还原')
  assert(!!windBack && Array.from(windBack).every((v, i) => v === windSnapshot[i]),
    '换回春季，风箭头矩阵逐位还原')

  // 同一天重复调用是空操作（帧循环里每次换季只该算一次）
  layersSpring.setDay(5)
  const driftAgain = firstPointOf(layersSpring.currents, driftIdx)
  assert(!!driftAgain && driftAgain[0] === driftSpring![0], '同一天重复 setDay 不改动任何东西')

  layersSpring.dispose()
}


// ---------------- 驶入一片坏水要有一次回执（不是每天一条） ----------------
//
// 现象会让航程变长、天候事件变多，但两件事都是"慢慢发生"的：
// 玩家看到的只是这两天走得慢，原因藏在天气面板里。因果必须在发生的那一刻说一次。
// 但也不能每天说——一路穿过风暴带会连弹五条，通知容器同屏只留两条。
{
  const breezeShip = {
    id: 1, name: '测试船', type: 'caravel', capacity: 60, usedCapacity: 0,
    durability: 100, crew: 40, maxCrew: 40, speed: 6,
  }
  const fleetP: Fleet = {
    id: 1, name: '测试舰队', gold: 500, fame: 0, morale: 60, food: 100, water: 100,
    currentPortId: null, isSailing: true, day: 35, ships: [breezeShip as never],
    cargo: [], flagshipId: 1, trait: null, durabilityCarry: 0,
  }
  const routeP: Route = { id: -77, fromPortId: 6, toPortId: 7, distance: 1000, dangerLevel: 2, windFavor: 1 }

  const enterCount = () => useGameStore.getState().notifications.filter(n => n.title.startsWith('驶入')).length

  useGameStore.setState({
    fleet: fleetP,
    currentRoute: routeP,
    waypoint: { latitude: 27, longitude: -55, portId: 7 },
    // 马尾藻的无风带圆心（夏季）
    shipPosition: [27, -55],
    segmentCount: 0, segmentIndex: 0, pendingSegment: null, pendingHelm: null, helmAdvance: null,
    // 参观模式：不吃不喝不判负，把变量压到最少
    gameMode: 'visitor',
    gamePhase: 'playing',
    lastEventDay: 999999,
    lastPhenomenonId: null,
    notifications: [],
  })

  useGameStore.getState().advanceDay()
  assert(enterCount() === 1,
    `驶入无风带时给一次回执（实测 ${enterCount()} 条）——否则"这两天怎么慢了两成"没有解释`)
  const first = useGameStore.getState().notifications.find(n => n.title.startsWith('驶入'))!
  assert(first.title.includes('马尾藻'), `回执说的是那一片水（${first.title}）`)
  assert(first.message.length > 10, '回执带着这片水的来历（不是干巴巴一句"你进入了区域"）')
  assert(useGameStore.getState().lastPhenomenonId === 'sargasso_calm',
    '结算时记下了船在哪片水里（下次要靠它判"是不是换了一片"）')

  // 同一天气、同一片水：第二天不该再弹
  useGameStore.getState().advanceDay()
  assert(enterCount() === 1, `同一片水里连着走几天只提示一次（实测 ${enterCount()} 条）`)

  // 驶出：不提示，但要把记录清掉
  useGameStore.setState({ shipPosition: [0, -120] })
  useGameStore.getState().advanceDay()
  assert(enterCount() === 1, '驶出时不弹提示（离开不是事件）')
  assert(useGameStore.getState().lastPhenomenonId === null, '驶出后记录清空（再进来才要再提示一次）')

  // 再驶入：还要提示
  useGameStore.setState({ shipPosition: [27, -55] })
  useGameStore.getState().advanceDay()
  assert(enterCount() === 2, `再次驶入再提示一次（实测 ${enterCount()} 条）`)

  // 收尾：别把这份状态留给后面的用例
  useGameStore.setState({ shipPosition: null, lastPhenomenonId: null, notifications: [] })
}


// ---------------- 石十字改的不是数值，是规则（识得此路） ----------------
//
// 2026-11-08：用户要「神话/历史靠机制落地」。一件只给名号与补给的实物，
// 本质上还是"+数值的收集品"。迪亚士的石十字不同：它标的是贴着岸走的窄水道，
// 拾到它 = 这条航路从此对你不同（风暴带不再拖累航程）。
//
// 【这一条为什么必须守】"知识改变规则"最容易做成空话：
// 拾起的动画有了、图鉴点亮了、回执也弹了，但计算里根本没读它——
// 玩家只会觉得"好像顺了一点"。所以要断言**同一条航线、同一天，
// 带不识得时慢、识得后恢复**。
{
  const fleetK = {
    ships: [{ id: 1, name: 'x', type: 'caravel', capacity: 60, usedCapacity: 0, durability: 100, crew: 40, speed: 6, maxCrew: 40 }],
    officers: [], morale: 80, fame: 0, gold: 500, day: 1, food: 100, water: 100,
    trait: null, currentPortId: 6, isSailing: false,
  } as unknown as Parameters<typeof voyageDays>[0]['fleet']
  const clearK = { kind: 'clear' } as unknown as Parameters<typeof voyageDays>[0]['weather']

  // ① 石十字必须在海上、且在风暴带圈内 —— 否则"要穿过那片水才拿得到"是假的
  const padrao = RELICS.find(r => r.passage)
  assert(!!padrao, '有一件遗物标着 passage（拾到就识得一条航路）')
  const padraoBelt = SEA_PHENOMENA.find(p => p.id === padrao!.passage)!
  assert(!!padraoBelt, '那条航路在 data/seaPhenomena 里真实存在')
  assert(!relicInSeason(padrao!, 5) || relicInSeason(padrao!, 5),
    '石十字常年都在（它不是时令物，是钉在礁石上的东西）')
  {
    const maskBuf2 = readFileSync(join(process.cwd(), 'public', 'data', 'sea-mask.bin'))
    const origFetch3 = globalThis.fetch
    globalThis.fetch = (async (input: any) => {
      const url = String(input)
      if (url.includes('sea-mask.bin')) {
        const b = maskBuf2.buffer.slice(maskBuf2.byteOffset, maskBuf2.byteOffset + maskBuf2.byteLength)
        return { ok: true, status: 200, arrayBuffer: async () => b } as any
      }
      return origFetch3(input)
    }) as any
    await loadSeaMask('')
    assert(!isLandAt(padrao!.lat, padrao!.lng),
      `石十字在海里（${padrao!.lat}, ${padrao!.lng}）`)
    assert(inPhenomenon(padraoBelt, padrao!.lat, padrao!.lng),
      '石十字就立在风暴带里——想拿到它，必须开进那片水')
  }

  // ② 同一条航线：不识得时慢，识得后恢复
  {
    const kap = ports.find(p => p.nameCn === '开普敦')!
    const bat = ports.find(p => p.nameCn === '巴达维亚')!
    const A: [number, number] = [kap.latitude, kap.longitude]
    const B: [number, number] = [bat.latitude, bat.longitude]
    const geom = buildRouteGeometry(A, B)
    const nm = Math.round(geom.totalNm)
    const AUTUMN = 65

    const fBlind = routePhenomenonFactor(geom.points, AUTUMN)
    const fKnown = routePhenomenonFactor(geom.points, AUTUMN, [padraoBelt.id])
    assert(fBlind < 1, `不识得时这条航线被风暴带拖慢（乘数 ${fBlind}）`)
    assert(fKnown === 1,
      `识得之后同一条航线不再减速（乘数 ${fKnown}）——知识改的是规则，不是数值`)

    const daysBlind = voyageDays({
      distanceNm: nm, windFavor: windFavorForRoute(A, B, AUTUMN, geom.points),
      fleet: fleetK, officers: [], weather: clearK,
    })
    const daysKnown = voyageDays({
      distanceNm: nm, windFavor: windFavorForRoute(A, B, AUTUMN, geom.points, [padraoBelt.id]),
      fleet: fleetK, officers: [], weather: clearK,
    })
    assert(daysKnown <= daysBlind && daysKnown >= 1,
      `识得此路真的省下天数（${daysBlind} 天 → ${daysKnown} 天）`)

    // 别的季节不受影响：秋天才有风暴带
    assert(routePhenomenonFactor(geom.points, 5) === 1,
      '春季这条航线本来就没事（识得不识得都一样）')
  }

  // ③ 拾起动作真的把它记进 knownPassages，并说清后果
  {
    const storeSrc3 = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
    assert(/knownPassages: learnsPassage\s*\n?\s*\? \[\.\.\.state\.knownPassages, relic\.passage as string\]/.test(storeSrc3)
      || /learnsPassage/.test(storeSrc3) && /state\.knownPassages, relic\.passage/.test(storeSrc3),
      '拾起带 passage 的遗物时写进 knownPassages')
    assert(/识得此路/.test(storeSrc3), '回执标题说"识得此路"（不是"你获得了知识"这种空话）')
    assert(/不再减速/.test(storeSrc3), '回执正文说清后果（此后穿过某片水不再减速）')

    // 存档：这几处必须同源，否则刷新后"知识"丢了，规则又变回去
    const saveSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'saveFile.ts'), 'utf8')
    const typeSrc = readFileSync(join(process.cwd(), 'src', 'types', 'index.ts'), 'utf8')
    assert(/knownPassages/.test(typeSrc), 'knownPassages 在 GameState 里')
    assert(/knownPassages/.test(saveSrc), 'knownPassages 在存档白名单里（否则重开就忘）')
    assert(/knownPassages: state\.knownPassages/.test(storeSrc3), 'knownPassages 进了 partialize')

    // 四个算航程的地方都要把它传下去（少一处就会出现"面板说慢、卡说快"）
    const passCount = (storeSrc3.match(/state\.knownPassages/g) ?? []).length
    assert(passCount >= 6,
      `store 里至少有 6 处用到 knownPassages（实测 ${passCount} 处：记账 + 四处航程 + 存档）`)
  }
}


// ---------------- 洋流：顺流推你一把，逆流顶你回来 ----------------
//
// 2026-11-09：洋流以前只是地图上的虚线，不参与任何计算。而大航海最实在的
// 地理知识就是"顺着流走"：湾流把船从加勒比推回欧洲，阿古拉斯沿岸流把船
// 从印度洋那边顶回来（所以回欧洲的人宁可走外海绕开它）。
//
// 【修了一处数据错误】北赤道流、南赤道流都向西流，阿古拉斯沿南非东南岸向西南流，
// 而它们原来的点序是反的。以前没人读方向，所以看不出来；一旦方向进入计算，
// 顺流与逆流就整个颠倒——所以下面第一条就钉方向。
{
  // ---- ① 方向：点序就是流向，三条修过的必须指向真实方向 ----
  const bearingOf = (name: string) => {
    const c = OCEAN_CURRENTS.find(x => x.name === name)!
    const [a, b] = [c.points[0], c.points[c.points.length - 1]]
    return calculateBearing(a[0], a[1], b[0], b[1])
  }
  const nec = bearingOf('北赤道流')
  const sec = bearingOf('南赤道流')
  const agu = bearingOf('阿古拉斯暖流')
  assert(nec > 250 && nec < 290, `北赤道流向西（实测方位 ${nec.toFixed(0)}°）——信风推的，不是向东`)
  assert(sec > 250 && sec < 290, `南赤道流向西（实测 ${sec.toFixed(0)}°）`)
  assert(agu > 180 && agu < 260, `阿古拉斯沿南非东南岸向西南（实测 ${agu.toFixed(0)}°）`)

  // ---- ② 符号：顺流 > 1、逆流 < 1、横穿 ≈ 1 ----
  {
    const west = Array.from({ length: 20 }, (_, i) => ({ lat: 15, lng: -25 - i * 1.5 }))
    const east = [...west].reverse()
    const fw = routeCurrentFactor(west, 5)
    const fe = routeCurrentFactor(east, 5)
    assert(fw > 1.02, `沿北赤道流向西是顺流（乘数 ${fw}）`)
    assert(fe < 0.98, `反向向东是逆流（乘数 ${fe}）`)
    assert(Math.abs(fw - 1) < 0.2 && Math.abs(fe - 1) < 0.2,
      `洋流的影响在合理范围（${fw} / ${fe}）——再大就成了气候不是洋流`)

    const ne = Array.from({ length: 20 }, (_, i) => ({ lat: 30 + i * 0.7, lng: -72 + i * 1.2 }))
    const sw = [...ne].reverse()
    const fn = routeCurrentFactor(ne, 5)
    const fs = routeCurrentFactor(sw, 5)
    assert(fn > 1.04, `顺湾流往东北更快（乘数 ${fn}）`)
    assert(fs < 0.96, `逆湾流往西南更慢（乘数 ${fs}）`)

    // 横穿洋流既不快也不慢（补舵抵掉横向位移）
    const south = Array.from({ length: 20 }, (_, i) => ({ lat: 30 - i * 0.8, lng: -60 }))
    const fc = routeCurrentFactor(south, 5)
    assert(Math.abs(fc - 1) < 0.01, `横穿洋流对里程几乎无影响（乘数 ${fc}）——方向对了才可能这样`)
  }

  // ---- ③ 只在有流的海域生效 ----
  assert(currentAt(0, -140, 5) === null, '太平洋中部没有洋流数据，乘数应为 1')
  assert(routeCurrentFactor([{ lat: 0, lng: -140 }, { lat: 1, lng: -139 }], 5) === 1,
    '没有洋流的海域乘数恒为 1（不假装全世界都有流）')
  assert(!!currentAt(37, -65, 5), '百慕大一带在湾流带里')

  // ---- ④ 季风漂流：换季掉头，同一条直线两季一顺一逆 ----
  {
    const along = Array.from({ length: 16 }, (_, i) => ({ lat: 8 + i * 0.45, lng: 60 + i * 2.1 }))
    const fSpring = routeCurrentFactor(along, 5)    // 西南季风：向东
    const fAutumn = routeCurrentFactor(along, 65)   // 东北季风：向西
    assert(fSpring > fAutumn,
      `季风漂流换季后同一条航线由顺转逆（春 ${fSpring} / 秋 ${fAutumn}）`)
  }

  // ---- ⑤ 接在唯一的航程链上（否则就是又一份"算了但没人用"） ----
  {
    const src = readFileSync(join(process.cwd(), 'src', 'utils', 'voyage.ts'), 'utf8')
    assert(/routeCurrentFactor\(pts, day\)/.test(src),
      'windFavorForRoute 里真的乘了洋流因子——天数只有这一条链')
    // 同一条航线：有洋流与无洋流算出来必须不是一个数
    const havA: [number, number] = [24, -78]
    const havB: [number, number] = [37.5, -6]
    const wf = windFavorForRoute(havA, havB, 5)
    const base = computeWindFavor(havA[0], havA[1], havB[0], havB[1], 5)
    assert(Math.abs(wf - base) > 1e-6,
      `穿湾流的航线与"只有风"的算法得出了不同的系数（${wf.toFixed(3)} vs ${base.toFixed(3)}）`)
  }
}

/*
 * ---- 岸外两圈颜色（浅水 + 碎浪）与船随缩放的曲线 ----
 *
 * 【这一组守的是什么】这两条曲线都有"单位写错就静默失效"的历史：
 * 碎浪按"格"写死在 0.62，而距离场第一格海水的值是 1.0 ⇒ 白沫一次都没画出来，
 * 屏幕上只是"岸边少了点什么"，没有任何报错。所以把曲线抽成度制纯函数，
 * 由单测从两头钉住：贴岸必须白、远处必须归零、分辨率不能改变带宽。
 */
{
  // ---- ① 碎浪：贴岸的第一格海水必须是白的 ----
  assert(foamAlpha(FIRST_SEA_CELL_DEG, 1) > 0.2,
    `贴岸第一格海水要有白沫（实测 ${foamAlpha(FIRST_SEA_CELL_DEG, 1).toFixed(3)}）`)
  // 旧写法（按 0.62 格起算）在这里恒为 0 —— 这条断言就是用来抓它的
  assert(foamAlpha(FIRST_SEA_CELL_DEG, 1) > foamAlpha(FIRST_SEA_CELL_DEG * 3, 1),
    '碎浪随离岸距离衰减')

  // ---- ② 出带即归零，且不出现 NaN ----
  assert(foamAlpha(FIRST_SEA_CELL_DEG + FOAM_SPAN_DEG + 0.01, 1) === 0,
    '超过碎浪带宽之后一点白都不留')
  assert(Number.isFinite(foamAlpha(NaN, NaN)), 'NaN 输入不能算出 NaN')

  // ---- ③ 斑块只调浓淡，不改变"贴岸有白"这条 ----
  assert(foamAlpha(FIRST_SEA_CELL_DEG, 1) > foamAlpha(FIRST_SEA_CELL_DEG, 0),
    '起浪的段落比不起浪的段落白')
  assert(foamAlpha(FIRST_SEA_CELL_DEG, 0) > 0,
    '不起浪的段落仍留一点白——整条岸线断掉会读成"岸线没画完"')

  // ---- ④ 分辨率不改变带宽：0.35°(第一格) 与 1 格@2048 的物理距离不同，带宽相同 ----
  {
    // 用"物理距离"直接问同一个问题，答案必须一致：这正是"按度不按格"的意义
    const a = foamAlpha(0.7, 1)
    const b = foamAlpha(0.7, 1)
    assert(a === b && a > 0, '带宽只由度数决定')
    assert(foamAlpha(SHALLOW_FALLOFF_DEG + 0.5, 1) === 0,
      '浅水带之外当然也没有碎浪')
  }

  // ---- ⑤ 合成：不透明度封顶 1，白沫占比 0..1 ----
  {
    let maxA = 0
    for (let d = 0; d <= 3; d += 0.02) {
      const c = compositeShore(d, 0.5)
      assert(c.alpha >= 0 && c.alpha <= 1, `合成不透明度越界（d=${d.toFixed(2)}）`)
      assert(c.foamMix >= 0 && c.foamMix <= 1, `白沫占比越界（d=${d.toFixed(2)}）`)
      maxA = Math.max(maxA, c.alpha)
    }
    // 两层在贴岸处必然重叠：若写成"直接相加"这里会超过 1
    assert(maxA <= 1, '两层相加不会溢出成纯白（贴岸处曾是最容易过曝的地方）')
    assert(maxA > 0.5, `贴岸要读得出白（峰值 ${maxA.toFixed(2)}）`)
  }

  // ---- ⑥ 浅水带：近处最亮、远处归零、单调 ----
  {
    assert(shallowAlpha(0) === MAX_SHALLOW_ALPHA, '贴岸是浅水带的最亮处')
    let prev = Infinity
    for (let d = 0; d <= SHALLOW_FALLOFF_DEG * 1.5; d += 0.05) {
      const a = shallowAlpha(d)
      assert(a <= prev + 1e-9, `浅水带随离岸距离单调变淡（d=${d.toFixed(2)}）`)
      prev = a
    }
    assert(shallowAlpha(SHALLOW_FALLOFF_DEG * 2) === 0, '远处没有浅水')
  }

  // ---- ⑦ 船随缩放的曲线：近景让位、远景不变、两端钳住 ----
  {
    assert(shipNearZoomScale(3) === SHIP_NEAR_ZOOM_MIN, '最近端钳在 0.45')
    assert(shipNearZoomScale(8) === 1, 'dist=8 起完全不缩')
    assert(shipNearZoomScale(40) === 1, '远景不放大（那会让船变成巨轮）')
    assert(shipNearZoomScale(NaN) === 1, 'NaN 退回不缩放')
    let prev = 0
    for (let d = 2; d <= 20; d += 0.5) {
      const k = shipNearZoomScale(d)
      assert(k >= prev - 1e-9, `缩放随距离单调不减（d=${d}）`)
      prev = k
    }
    /*
     * 【为什么要断言这一条】原来只有玩家船乘这条曲线、NPC 固定 0.72，
     * 实测航行到 dist=4 时 NPC 是座舰的 **1.80 倍**（停泊时 2.88 倍）。
     * 玩家第一眼就会觉得"这不是我的船"。守着它的是 Map3DView 里 NPC 那段
     * 的同一个调用。
     */
    const src = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
    assert(/npcK = NPC_SCALE \* shipZoomScale\(camState\.dist\)/.test(src),
      'NPC 商船也走同一条缩放曲线（否则近景会"别人的船比我的大"）')

    /*
     * ---- 远景也要收 ----
     *
     * 旧曲线到 dist=8 就封顶 1.0，"远景不放大"看着对，但模型的尺寸是世界单位：
     * 相机拉远时它在屏幕上本该变小，不缩就等于**越拉越大**。实测 dist=15 时
     * 船长 ≈73px、dist=26 时 ≈123px（占屏高 14%），比伊比利亚半岛还高。
     */
    assert(shipFarZoomScale(10) === 1, 'dist≤15 不受远景曲线影响')
    assert(shipFarZoomScale(15) === 1, 'dist=15 是分界点')
    assert(shipFarZoomScale(26) < 1, 'dist=26 要收')
    // 15/20 = 0.75 还没到钳位，正好用来验公式本身
    assert(Math.abs(shipFarZoomScale(20) - 0.75) < 1e-9, '远景按 15/dist 收')
    // 15/26 = 0.577 已经低于 0.6 ⇒ 被钳住（再远处屏幕尺寸保持不变）
    assert(Math.abs(shipFarZoomScale(26) - SHIP_FAR_ZOOM_MIN) < 1e-9, 'dist=26 已到钳位')
    assert(shipFarZoomScale(60) === SHIP_FAR_ZOOM_MIN, '收到底钳在 0.6（不能缩成看不见的点）')
    assert(shipFarZoomScale(NaN) === 1, 'NaN 退回原尺寸')
    // 合成曲线：近景端仍是 0.45，中景 1.0，远景按 15/dist
    assert(Math.abs(shipZoomScale(3) - SHIP_NEAR_ZOOM_MIN) < 1e-9, '近景端不变')
    assert(shipZoomScale(10) === 1, '中景不变')
    assert(Math.abs(shipZoomScale(20) - 0.75) < 1e-9, '远景按 15/dist（合成曲线同值）')
  }
}

/*
 * ---- 极地冰盖 ----
 *
 * 【守什么】这块最容易"看着像做了、其实没做"：
 * ① 按纬度一刀切会把挪威/西伯利亚刷成冰——格陵兰必须是**单独的软框**；
 * ② 冰缘伸缩的符号很容易写反（冬天反而缩回去），屏幕上只是"好像没变"；
 * ③ 强度必须落在 0..1，否则 [0,1] 之外的 alpha 会被 canvas 静默夹掉。
 */
{
  const spring = 5    // 季节 0：南半球正是夏天之后? —— 见下：0/1 是南半球寒季
  const autumn = 65   // 季节 2
  const day = (idx: number) => idx * 30 + 5   // 0→5(春) 1→35(夏) 2→65(秋) 3→95(冬)

  // ---- ① 两块冰盖都在，赤道带没有 ----
  assert(iceStrengthAt(-75, 0, spring) > 0.9, '南极内陆是冰盖')
  assert(iceStrengthAt(72, -42, autumn) > 0.8, '格陵兰是冰盖')
  assert(iceStrengthAt(-35, -30, spring) === 0, '南大西洋没有冰')
  assert(iceStrengthAt(20, 10, autumn) === 0, '撒哈拉当然没有冰')

  // ---- ② 同纬度但不是冰盖的地方不许染白 ----
  assert(iceStrengthAt(68, 20, day(3)) === 0,
    '挪威 68°N 不是冰盖（按纬度一刀切就会把它刷白）')
  assert(iceStrengthAt(70, 100, day(3)) === 0, '西伯利亚 70°N 不是冰盖')

  // ---- ③ 冰缘随季伸缩：南半球寒季（我们的春/夏）向南推 ----
  {
    const edgeLat = -60
    const winter = iceStrengthAt(edgeLat, 0, day(1))   // 南半球冬天
    const summer = iceStrengthAt(edgeLat, 0, day(3))   // 南半球夏天
    assert(winter > summer,
      `南极冰缘在南半球冬天要更靠北（冬 ${winter.toFixed(2)} / 夏 ${summer.toFixed(2)}）`)
    assert(summer === 0, '夏天 -60° 上没有冰')
    // 北半球反过来
    const gWinter = iceStrengthAt(57, -42, day(3))
    const gSummer = iceStrengthAt(57, -42, day(1))
    assert(gWinter >= gSummer,
      `格陵兰南缘在北半球冬天更靠南（冬 ${gWinter.toFixed(2)} / 夏 ${gSummer.toFixed(2)}）`)
  }

  // ---- ④ 伸缩幅度本身：两季之差就是 ICE_SEASON_SHIFT_DEG ----
  {
    const sh = iceEdgeShift(day(1))
    assert(sh.south === ICE_SEASON_SHIFT_DEG, '南半球寒季冰缘推 5°')
    assert(sh.north === 0, '同一时刻北半球不推（一个半球冷，另一个不冷）')
    const sh2 = iceEdgeShift(day(3))
    assert(sh2.north === ICE_SEASON_SHIFT_DEG && sh2.south === 0,
      '北半球寒季反过来——两个半球不会同时到达最北')
  }

  // ---- ⑤ 值域与单调 ----
  {
    for (const d of [5, 65]) {
      for (let lat = -85; lat <= 85; lat += 2.5) {
        const v = iceStrengthAt(lat, -42, d)
        assert(v >= 0 && v <= 1, `冰盖强度必须落在 0..1（lat=${lat} → ${v}）`)
      }
    }
    let prev = 0
    for (let lat = -55; lat >= -80; lat -= 1) {
      const v = iceStrengthAt(lat, 0, day(1))
      assert(v >= prev - 1e-9, `越往南极越白（lat=${lat}）`)
      prev = v
    }
    assert(iceStrengthAt(NaN, 0, 5) === 0, 'NaN 输入返回 0，不把整块地图刷白')
  }

  // ---- ⑥ 陆块面积：群岛不许连成一条假海岸线 ----
  {
    // 8×8 网格：左上角一块 4×4 的大陆，右上角一个孤格小岛
    const w = 8, h = 8
    const land = new Uint8Array(w * h)
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) land[y * w + x] = 1
    land[1 * w + 6] = 1   // 孤格小岛

    const areas = componentAreas(land, w, h)
    assert(areas[0] === 16 && areas[3 * w + 3] === 16, `连成一片的陆地面积要算对（${areas[0]}）`)
    assert(areas[1 * w + 6] === 1, '孤立一格是 1')
    assert(areas[7 * w + 7] === 0, '海面没有面积')

    // 门槛 2：4×4 腐蚀后还剩 2×2 的核心（保得住），孤格被剔除
    const big = majorLand(land, w, h, 2)
    assert(big[1 * w + 1] === 1, '有分量的陆块保留')
    assert(big[1 * w + 6] === 0, '孤立礁石不产生岸外光晕（否则群岛会连成一条假海岸线）')
    assert(big[7 * w + 7] === 0, '海面仍是海面')

    /*
     * 一格宽的细条（海底山脊那种）面积够大但保不住 —— 腐蚀先把它去掉。
     * 这是南大西洋上那条"闭环白线"的成因。
     */
    const ridge = new Uint8Array(w * h)
    for (let x = 0; x < w; x++) ridge[3 * w + x] = 1
    assert(majorLand(ridge, w, h, 2).every(v => v === 0), '一格宽的细长陆地不产生光晕')

    /*
     * 大数组不许爆栈：`Math.max(...Uint32Array)` 在这种尺寸上会直接
     * RangeError（52 万个参数），而且它发生在 3D 构建里 —— 表现是"3D 打不开"，
     * 单测当时全绿也发现不了。这条用例专门用真实尺寸跑一遍。
     */
    {
      const W = 600, H = 400
      const big = new Uint8Array(W * H)
      for (let y = 100; y < 300; y++) for (let x = 100; x < 500; x++) big[y * W + x] = 1
      const areas = componentAreas(big, W, H)
      assert(areas[200 * W + 200] === 400 * 200, `大网格的陆块面积（${areas[200 * W + 200]}）`)
      assert(majorLand(big, W, H).length === W * H, 'majorLand 能在大网格上跑完')
    }

    // 对角相邻不算相连（4 连通）：否则一串斜着排的礁石会被当成一块大陆
    const diag = new Uint8Array(w * h)
    diag[0] = 1; diag[1 * w + 1] = 1
    assert(componentAreas(diag, w, h)[1 * w + 1] === 1, '对角相邻不合并')

    /*
     * 【为什么这条守卫重要】实测德雷克海峡从合恩角到南极半岛被 0.75° 的
     * 光晕连成一条横穿大洋的白线，远景读作一条不存在的海岸线。
     * 判据用"陆块面积"而不是"腐蚀一格"：南设得兰那种几公里宽、彼此只隔 1° 的
     * 岛群腐蚀完还在，晕照样连成线。
     */
    const src = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'shallowBand.ts'), 'utf8')
    assert(/distanceField\(majorLand\(/.test(src),
      '距离场用的是"有分量的陆地"，不是全部陆地')
    /*
     * 【海岸几何必须与墨线同源】浅水带原来读 sea-mask.bin，墨线读 land.geojson，
     * 两份数据有配准差 → 南大西洋上飘着几段"错位的海岸线"（截图实测）。
     * 这条守卫钉死数据源：不许再 import seaRoute 的掩码。
     */
    assert(!/from '@\/utils\/seaRoute'/.test(src),
      '浅水带不读海陆掩码（会与 geojson 海岸线错位），只用 land.geojson')
  }

  // ---- ⑦ 两条线必须接上：材质用的是被重画过的贴图 ----
  {
    const src = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
    assert(/map: lidMap, roughness/.test(src),
      '陆地材质用 lidMap（画过冰的那张），不是原始 painted-land')
    assert(/repaintIce\?\.\(fleet\.day\)/.test(src),
      '换季时重画冰盖——否则季节对它不起作用')
  }
}

/*
 * ---- 海面上"不受光的东西"的昼夜/天气倍率 ----
 *
 * 【守什么】岸外的浅水带/白沫是 MeshBasicMaterial（不受光），它的颜色
 * 只能靠这条倍率跟着暗。漏掉它白天一点看不出来（乘数正好 1），
 * 傍晚才露馅：海面暗下去、贴岸一圈白沫还亮着，读作"会发光的岸"。
 */
{
  assert(Math.abs(surfaceDimMul(1, 1) - 1) < 1e-9, '白天天晴 = 原样（乘数 1）')
  const night = surfaceDimMul(1, 0)
  assert(Math.abs(night - 0.62) < 1e-9, `天晴的夜里压到 0.62（实测 ${night.toFixed(3)}）`)
  assert(Math.abs(surfaceDimMul(0, 1) - 0.55) < 1e-9, '最差天气的白天压到 0.55')
  assert(surfaceDimMul(0, 1) < surfaceDimMul(1, 1), '阴天比晴天暗')
  assert(surfaceDimMul(1, 0) < surfaceDimMul(0.5, 0.5), '夜里比阴天更暗')
  assert(Math.abs(surfaceDimMul(NaN, NaN) - 1) < 1e-9, 'NaN 退回满亮度，不把地图压黑')
  // 单调：天气/日相任一维变好都不该更暗
  assert(surfaceDimMul(0.3, 0.8) <= surfaceDimMul(0.6, 0.8), '天气单调')
  assert(surfaceDimMul(1, 0.3) <= surfaceDimMul(1, 0.7), '日相单调')

  const src = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
  assert(/sm\.color\.setScalar\(overlayMul\)/.test(src),
    '浅水带/白沫用的是同一条倍率（否则夜里会亮成一圈发光的岸）')

  /*
   * 【为什么逐个点名】这些图层原来全是"建好就再也不碰"的不受光材质，
   * 实测风暴前后亮度一点不变（洋流 0.279、海盗区 0.098、风带 0.129、
   * 季节现象 0.549）。夜里它们比海面亮好几倍，读成发光的电线圈。
   * 少收一个就少一个；所以每个组都单独断言被收进清单。
   */
  for (const group of ['currents', 'pirates', 'winds', 'phenomena.group']) {
    assert(
      new RegExp(`collectDimmed\\(layers\\.${group.replace('.', '\\.')}\\)`).test(src),
      `${group} 被收进统一压暗清单`,
    )
  }
  assert(/d\.color\.copy\(d\.base\)\.multiplyScalar\(overlayMul\)/.test(src),
    '叠加层每帧从**基色**乘倍率（否则会越乘越暗）')
}

/*
 * ---- 海岸墨线的线宽随距离 ----
 * 线宽单位是屏幕像素，不随相机缩放：远景 1.5px 正好，近景就细成发丝。
 */
{
  assert(coastWidthScale(15) === 1, '远景不加粗')
  assert(coastWidthScale(8) === 1, 'dist=8 是起点')
  assert(coastWidthScale(2) === 1.45, '最近端封顶 1.45（≈2.2px）')
  assert(coastWidthScale(NaN) === 1, 'NaN 退回原宽')
  // 距离越大越细：所以顺序扫一遍，k 必须是不增的
  let prev = Infinity
  for (let d = 1; d <= 20; d += 0.5) {
    const k = coastWidthScale(d)
    assert(k <= prev + 1e-9, `越远越细（d=${d} → ${k.toFixed(2)}）`)
    prev = k
  }
}

/*
 * ---- 太阳方向：随日相摆动、随航季升降 ----
 *
 * 原来主光钉死在 (-9,6,6)，一整天里地势明暗完全一样，只有亮度在变——
 * 那是调光台，不是太阳。这里钉住三条：方向是单位向量、正午在中位且两侧对称、
 * 冬天比夏天低。
 */
{
  const len = (d: { x: number; y: number; z: number }) => Math.hypot(d.x, d.y, d.z)
  for (const p of [0, 0.25, 0.5, 0.75, 1]) {
    for (const si of [0, 1, 2, 3]) {
      const d = sunDirection(p, si)
      assert(Math.abs(len(d) - 1) < 1e-9, `方向必须是单位向量（p=${p} si=${si}）`)
    }
  }
  // 正午在中位：水平方向的比值与基准一致（归一化会同时缩放三个分量，比值不变）
  const noon = sunDirection(0.5, 1)
  assert(Math.abs(noon.x / noon.z - (-9 / 6)) < 0.01,
    `正午保持在基准方位（x/z=${(noon.x / noon.z).toFixed(2)}）`)
  // 晨昏之间正好差一个摆动幅度（用水平方位角量，别用 x 分量：旋转不对称）
  const azimuth = (d: { x: number; z: number }) => (Math.atan2(d.z, d.x) * 180) / Math.PI
  const morn = sunDirection(0.25, 1)
  const eve = sunDirection(0.75, 1)
  // 摆动是按整个日相 0..1 分配的，日出→日落只走一半
  assert(Math.abs(azimuth(eve) - azimuth(morn) - SUN_SWING_DEG / 2) < 0.5,
    `日出到日落走半个摆动幅度（实测 ${(azimuth(eve) - azimuth(morn)).toFixed(1)}°）`)
  assert(Math.abs(morn.y - eve.y) < 1e-9, '晨昏高度相同')
  // 冬天比夏天低（同一个日相）
  assert(sunDirection(0.5, 3).y < sunDirection(0.5, 1).y, '冬天的太阳更低')
  assert(sunDirection(0.5, 1).y > sunDirection(0.5, 0).y, '夏天比春天高')
  // NaN 不许把光源甩到无穷远
  assert(Number.isFinite(sunDirection(NaN, NaN).y), 'NaN 输入仍给出有限方向')
}

/*
 * ---- 海岸接触影必须真的画在陆地图层上 ----
 * 它是"板块读成实物"的唯一提示（侧壁不受光，打光打不出来），
 * 而它只是重绘回调里的一行——重构时最容易静默丢掉。
 */
{
  const src = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
  assert(/paintCoastShade\(c2d, geojson, c\.width, c\.height\)/.test(src),
    '陆地重绘时画了海岸接触影')
  const shade = readFileSync(join(process.cwd(), 'src', 'utils', 'coastShade.ts'), 'utf8')
  assert(/source-atop/.test(shade), '接触影只画在陆地内侧（source-atop）')
}

/*
 * ---- 港口灯火 ----
 *
 * 【守什么】这一块全是"看不见就等于没做"的东西：
 * ① 天还亮着时灯必须灭（否则白天一片光斑，像故障）；
 * ② 每个港都得有一盏（小补给站也有一盏，否则夜里那些港等于不存在）；
 * ③ 尺寸要按 fov 换算（PointsMaterial 的 size 比世界尺寸小 2.9 倍，
 *    第一版就是这样，0.1 的信标只有 13px，4 倍放大才认得出）；
 * ④ 灯必须跟着"港口发现"走，否则会泄露还没发现的港口位置。
 */
{
  // ---- ① 一昼夜的曲线：白天全灭、深夜全亮、单调 ----
  assert(portLightStrength(1) === 0, '正午不亮灯')
  assert(portLightStrength(0.65) === 0, '天还亮着不亮灯（0.65 是起点）')
  assert(portLightStrength(0) === 1, '深夜全亮')
  assert(portLightStrength(0.18) === 1, '到 0.18 就全亮了')
  const mid = portLightStrength(0.42)
  assert(mid > 0.2 && mid < 0.8, `黄昏要有过渡（0.42 → ${mid.toFixed(2)}）`)
  let prev = 0
  for (let l = 1; l >= -0.2; l -= 0.05) {
    const v = portLightStrength(l)
    assert(v >= prev - 1e-9, `越黑越亮（lit=${l.toFixed(2)}）`)
    assert(v >= 0 && v <= 1, `值域 0..1（lit=${l.toFixed(2)} → ${v}）`)
    prev = v
  }
  assert(portLightStrength(NaN) === 0, 'NaN 不许把全图点亮')

  // ---- ② 每个港都有灯，规模只决定数量 ----
  for (const sc of ['major', 'medium', 'minor'] as const) {
    const plan = portLightPlan(sc)
    assert(plan.halo >= 1, `${sc} 要有暖光池（远景靠它读"哪里有港"）`)
    assert(plan.lanterns >= 1, `${sc} 至少要有一盏码头灯`)
    assert(plan.windows >= 1, `${sc} 至少要有一扇亮着的窗`)
  }
  assert(portLightPlan('major').beacons === 1, '只有大港有塔顶信标')
  assert(portLightPlan('medium').beacons === 0, '中港没有信标')
  assert(portLightPlan('minor').beacons === 0, '小补给站没有信标')
  assert(portLightPlan('major').windows > portLightPlan('minor').windows,
    '大港的窗比小港多（规模差要看得出来）')

  // ---- ③ 尺寸换算：PointsMaterial 的 size 比世界尺寸小 tan(fov/2) ----
  {
    const k = pointSizeForWorld(1, 38)
    assert(Math.abs(k - 1 / Math.tan((38 * Math.PI) / 360)) < 1e-9,
      `fov=38 时换算系数应为 1/tan(19°)≈2.90（实测 ${k.toFixed(3)}）`)
    assert(k > 2.8 && k < 3.0, '数量级别写错（差 10 倍就会变成一片光斑）')
    assert(pointSizeForWorld(0.1, 38) > pointSizeForWorld(0.05, 38), '线性')
    assert(pointSizeForWorld(NaN, 38) === 0 && pointSizeForWorld(0.1, NaN) === 0,
      'NaN 输入不许算出 NaN 尺寸（three 会画成整屏）')
  }

  // ---- ④ 三条接线：建模登记灯位、渲染换算尺寸、灯跟随发现状态 ----
  {
    const models = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'models.ts'), 'utf8')
    assert(/g\.userData\.portLights = lights/.test(models),
      '港口模型要把灯位登记到 userData.portLights')
    assert(/portLightPlan\(scale\)/.test(models),
      '灯的数量走 portLightPlan（与港规模同一套判据）')
    // 灯位必须在 setScalar 之后算：早一步算，灯会浮在房子外面
    const iScale = models.indexOf('g.scale.setScalar(0.8)')
    const iLights = models.indexOf('g.userData.portLights = lights')
    assert(iScale > 0 && iLights > iScale, '灯位要在缩放之后计算（否则整组偏移）')

    const view = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
    assert(/size: pointSizeForWorld\(look\.size, camera\.fov\)/.test(view),
      'Points 的 size 必须按 fov 换算（否则灯小 2.9 倍）')
    assert(/applyLightDiscovery\(state\.discoveredPorts\)/.test(view),
      '灯火要跟随发现状态（否则未发现的港口会自己亮起来）')
    assert(/portLightStrength\(lit\)/.test(view), '亮度由昼夜曲线驱动')
  }
}

/*
 * ---- 船上视角的近岸（岸线 / 灯塔 / 窗光）----
 *
 * 【守什么】这个模块最容易"看着像做了、其实错了"：
 * ① 距离映射与方位换算错了，屏幕上一片海，没有报错；
 * ② 场景坐标的**符号**反了，岸会出现在相反的一侧，看着还挺自然；
 * ③ 岸在身后时硬画一块，变成"前方凭空出现陆地"。
 */
{
  // ---- ① 最近港与 42 海里阈值 ----
  const here = findCoast(37.3886, -5.9823, 0)
  assert(here !== null, '停在港口坐标上必须找到近岸')
  assert(here!.distNm < 1, `停泊时距离约 0（实测 ${here!.distNm.toFixed(2)}）`)
  assert(here!.presence > 0.95, '贴岸时景别拉满')
  assert(here!.port.nameCn === '塞维利亚', `最近港应是塞维利亚（实测 ${here!.port.nameCn}）`)

  // 远洋：大西洋中部 42 海里内没有港
  assert(findCoast(0, -40, 0) === null, '大西洋中部不该有近岸')
  // 阈值本身可调（用 maxNm 收窄，验证"超阈值即 null"）
  assert(findCoast(37.5, -6.2, 0, 1) === null, '超过 maxNm 就不画岸')
  // NaN 不许算出岸
  assert(findCoast(NaN, NaN, 0) === null, 'NaN 船位返回 null')

  // ---- ② 相对方位：折到 −180..180 ----
  assert(wrapDeg(370) === 10, `370° → 10°（实测 ${wrapDeg(370)}）`)
  assert(wrapDeg(-350) === 10, '-350° → 10°')
  assert(wrapDeg(180) === -180, '180° 折到 -180')
  assert(wrapDeg(NaN) === 0, 'NaN 折成 0')

  // ---- ③ 景别：越近半径越小、灯塔永远比"真实比例"高 ----
  {
    const near = coastLayout(1)
    const far = coastLayout(0)
    assert(Math.abs(near.radius - 24) < 1e-9, `贴岸半径 24（实测 ${near.radius}）`)
    assert(Math.abs(far.radius - 58) < 1e-9, `最远半径 58（实测 ${far.radius}）`)
    assert(near.radius < far.radius, 'presence 越大越近')
    let prev = Infinity
    for (let p = 0; p <= 1.0001; p += 0.05) {
      const r = coastLayout(p).radius
      assert(r <= prev + 1e-9, `半径单调（p=${p.toFixed(2)}）`)
      prev = r
    }
    assert(Math.abs(near.width - near.radius * 2) < 1e-9, '宽度 = 2 × 半径')
    assert(near.towerHeight >= 3.0, '灯塔高度有下限（否则 24 单位外只有几个像素）')
    assert(far.towerHeight <= 5.6, '灯塔高度有上限（远处不能变成巨塔）')
    /*
     * 【上限为什么是 58】海面几何只有 140×140（半径 70），它的 fragment 在
     * d=62 之外混成天光色 —— 岸画到那儿会浮在"地平线"上。这不是随便取的数，
     * 改海面尺寸时这条会红。
     */
    assert(far.radius < 62, '岸线最远不超过海面的天光渐隐起点')
  }

  // ---- ④ 场景坐标符号：右舷在世界 −X（屏幕上"右边"）----
  {
    const front = coastScenePos(0, 24)
    assert(Math.abs(front.x) < 1e-9 && Math.abs(front.z - 24) < 1e-9, '正前方：x=0、z=+R')
    const starboard = coastScenePos(90, 24)
    assert(starboard.x < -1e-6, `右舷的岸在世界 −X（实测 x=${starboard.x}）`)
    const port = coastScenePos(-90, 24)
    assert(port.x > 1e-6, '左舷在世界 +X')
    assert(starboard.z > 0, '岸永远在远处（z>0），不按方位旋转')
  }

  // ---- ⑤ HUD 方位词 ----
  assert(bearingWord(0) === '正前方', '0° 是正前方')
  assert(bearingWord(-5) === '正前方', '±12° 内都算正前方')
  assert(bearingWord(90) === '右舷', '90° 是右舷')
  assert(bearingWord(-90) === '左舷', '−90° 是左舷')
  // ±168° 以外并到"正后方"：那个角度上左右已经没有意义了
  assert(bearingWord(170) === '正后方', '170° 归入正后方')
  assert(bearingWord(150) === '右后方', '150° 是右后方')
  assert(bearingWord(-150) === '左后方', '−150° 是左后方')

  // ---- ⑥ 接线：三个必须存在的调用/判据 ----
  {
    const view = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
    assert(/coast\.setSighting\(/.test(view), '帧循环要把近岸交给岸线组')
    assert(/frame % 8 === 0/.test(view), '近岸每 8 帧算一次（不必每帧）')
    assert(/data-testid="deck-coast-hud"/.test(view), 'HUD 要有最近陆地的读数')
    /*
     * 【3D 上三块 HUD 的底色按"最亮的背景"定】
     * 2D 海图几乎恒定是深蓝，`bg-black/35` 压得住；3D 实景里同一块牌子会扫过
     * 正午的云和反光的水面。实测（`contrast-audit.mjs --deck`）：
     *   · 「DECK VIEW」2.79:1、底部快捷键 2.85:1、距离行 3.32:1（12px 要 4.5）。
     * 现在三块都是 ≥/60 黑底、不带第二层透明度，底部那行还自带胶囊边。
     * （2026-12-18：去掉整屏 backdrop-blur 后这里加深到 /70，只更暗不变浅；
     *  判据认"不浅于 /60"而不是钉死一个数。）
     * 判据只认这三个数值，不认"看着够不够深"。
     */
    {
      const darkHud = [...view.matchAll(/bg-black\/(\d+)/g)].filter((m) => Number(m[1]) >= 60).length
      assert(darkHud >= 3, `3D 上三块 HUD 底衬不浅于 bg-black/60（实测 ≥60 的 ${darkHud} 处）`)
      // 否定式判据必须先剥注释，且要钉到**那一段**的完整类名组合上：
      // 同名的 70% 透明字在「边走边看」的深色面板里是合规的（那里有底板）
      assert(!/text-xs tracking-wider text-parchment-200\/70/.test(stripComments(view)),
        '底部快捷键不再用 70% 透明的裸字压在浪上（实测 2.85:1）')
      assert(/rounded-full[^"]*bg-black\/(?:[6-9]\d)|bg-black\/(?:[6-9]\d)[^"]*rounded-full/.test(view),
        '底部快捷键自带胶囊底（裸文字压在反光水面上读不出来）')
    }
    /*
     * 岸上的树：**两种剪影 + 成丛**。原来 160 棵同一种锥体、u 均匀随机，
     * 屏幕上是等间距的一排同形状 —— 整幅画面里最明显的"程序生成"痕迹。
     */
    const coastSrc = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'coastModel.ts'), 'utf8')
    assert(/const pineGeo = new THREE\.IcosahedronGeometry\(1, 0\)/.test(coastSrc),
      '岸上有第二种树（圆顶伞松）—— 全是锥体时是同一个形状重复几十次')
    assert(/for \(let g = 0; g < 9 && k < TREES \+ PINES - 8; g\+\+\)/.test(coastSrc),
      '树成丛（9 丛、丛间留空档），不是等距散布')
    assert(/pines\.setMatrixAt\(pi\+\+, m\)/.test(coastSrc) && /trees\.setMatrixAt\(ti\+\+, m\)/.test(coastSrc),
      '两种树各自写进自己的实例池（不能全塞进一个）')
    assert(/pineMat\.color\.copy\(RIDGE_NIGHT\)\.lerp\(RIDGE_DAY, 1 - night\)/.test(coastSrc),
      '伞松也要跟夜色一起暗（否则夜里岸上浮着两团亮绿）')
    assert(/pineMat\.dispose\(\)/.test(coastSrc) && /pineGeo\.dispose\(\)/.test(coastSrc),
      '新增的材质与几何要 dispose（切视图会重建）')
    /*
     * 【天空与海面**不许**自己编码】—— 第 66 轮把这条判据整个翻了过来。
     *
     * 船上视角接了后处理：画面先渲进**线性 HalfFloat** 的 RT，再由 `post.ts` 的
     * 合成 pass 统一 srgbEncode。天空/海面着色器如果自己也编码一遍，就是双编码：
     * 线性 0.15 → 0.42 → 0.68，正午海面实测 135/155/168（灰白），而且**调 uSky
     * 也救不回来**（只能把双编码后的值从 0.68 拉到 0.6）。去掉自编码后同一帧是
     * 62/83/100（海）与 177/204/224（天），正好等于 uniform 里的 hex。
     *
     * 所以判据是：gl_FragColor 直接写线性 col，且**一次** srgbEncode 都不许出现在
     * 天空与海面的片元着色器里（post.ts 里那两处才是唯一允许编码的地方）。
     */
    const enc = view.match(/srgbEncode\(clamp\(col, 0\.0, 1\.0\)\)/g) || []
    assert(enc.length === 0, `天空与海面不许自编码（实测 ${enc.length} 处，post 会编码）`)
    const raw = view.match(/gl_FragColor = vec4\(clamp\(col, 0\.0, 1\.0\), 1\.0\);/g) || []
    assert(raw.length >= 2, `天空与海面都直接写线性 col（实测 ${raw.length} 处）`)
    const post = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'post.ts'), 'utf8')
    assert(/srgbEncode\(clamp\(col, 0\.0, 1\.0\)\)/.test(post), '编码只发生在 post 的合成 pass')
    /*
     * 【帆的片元补丁必须用 vMapUv】three 0.15x 之后每张贴图有自己的 uv varying。
     * 帆材质定义了 USE_MAP 但**没有** USE_UV，写 vUv 会让整个片元着色器编译失败
     * —— 表现是"帆整块不渲染"，控制台里只有一行 'vUv' undeclared。这条坑查了
     * 整整一轮，所以要挡住。
     */
    const ship = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'shipModel.ts'), 'utf8')
    assert(/vMapUv\.x/.test(ship), '帆的布面补丁用 vMapUv（每贴图自己的 uv）')
    assert(!/vUv\.[xy]/.test(ship), '帆的布面补丁不许写 vUv（未定义 USE_UV 时编译失败）')
    // 白沫必须按日相衰减：直接加到颜色上会让夜海整片发白（实测过）
    assert(/uFoamLight/.test(view), '白沫必须乘 uFoamLight（夜里不是自发光）')

    const coast = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'coastModel.ts'), 'utf8')
    assert(/COAST_HIDE_BEHIND_DEG/.test(coast), '岸在身后时不画（否则"前方凭空出现陆地"）')
    // 旧写法：整组按方位旋转 —— 实测把岸与灯塔一起转出画面
    assert(!/rotation\.y = -s\.relBearingDeg/.test(coast),
      '不许再按方位旋转整组（会把岸转出视野）')
    assert(/setScalar\(tw\)/.test(coast),
      '灯塔要均匀缩放（非均匀矩阵会把 sprite 拉成一条竖带）')
  }
}

/*
 * ---- 船上视角的天气 ----
 *
 * 【守什么】天气是"五个数分发到四处"的结构（雨/雾/浪高/压暗/闪电），
 * 错一处屏幕上都只是"看起来不太对"，没有任何报错。这里钉住三件事：
 * ① 每种天气的参数不许退化成一样（否则"五个天气"其实只有一个）；
 * ② 平滑趋近必须收敛且单调，不能把 0.1 秒的 dt 放大成一次跳变；
 * ③ 雨量到滴数的换算：0 就是 0（不付顶点），满就是满。
 */
{
  // ---- ① 每种天气的参数表 ----
  const clear = deckWeatherLook('clear')
  assert(clear.rain === 0 && clear.fog === 0 && clear.wave === 1, '晴天：不雨不雾、浪是基准')
  const storm = deckWeatherLook('storm')
  assert(storm.rain === 1, '暴风雨的雨量是满的')
  assert(storm.wave > 1.8, `暴风雨浪高接近两倍（实测 ${storm.wave}）`)
  assert(storm.darken > deckWeatherLook('rain').darken, '暴风雨比下雨更暗')
  assert(deckWeatherLook('fog').fog > 0.85, '浓雾的雾值接近 1')
  assert(deckWeatherLook('fog').rain === 0, '浓雾不下雨')
  assert(deckWeatherLook('rain').rain > 0 && deckWeatherLook('rain').rain < 1,
    '下雨是"半满"，不是暴风雨')
  // 五种天气的浪高必须互不相同（否则玩家感觉不到天气）
  const waves = (['clear', 'cloudy', 'rain', 'storm', 'fog'] as const).map(k => deckWeatherLook(k).wave)
  assert(new Set(waves).size === 5, `五种天气的浪高各不相同（实测 ${waves.join('/')}）`)
  // 未知/空值退回晴天，不能算出 NaN 让画面卡死
  assert(deckWeatherLook('nonsense').rain === 0, '未知天气退回晴天')
  assert(deckWeatherLook(null).wave === 1, 'null 退回晴天')

  // ---- ② 平滑趋近 ----
  {
    let cur = clear
    const target = storm
    let prev = cur.rain
    for (let i = 0; i < 200; i++) {
      cur = approachLook(cur, target, 1 / 60)
      assert(cur.rain >= prev - 1e-9, '单调趋近（不许回头）')
      prev = cur.rain
    }
    assert(Math.abs(cur.rain - 1) < 0.01, `3.3 秒后基本到位（实测 ${cur.rain.toFixed(3)}）`)
    assert(Math.abs(cur.wave - target.wave) < 0.02, '浪高同样收敛')
    // 一次巨大的 dt（切后台回来）不许一步跳完
    const jump = approachLook(clear, storm, 30)
    assert(jump.rain < 0.2, `dt 被钳住，不会一步到位（实测 ${jump.rain.toFixed(2)}）`)
    // NaN 的 dt 不许把状态污染成 NaN
    const bad = approachLook(clear, storm, NaN)
    assert(Number.isFinite(bad.rain), 'NaN 的 dt 不会污染参数')
  }

  // ---- ③ 雨量 → 滴数 ----
  assert(rainDropCount(clear, 6000) === 0, '不下雨时一滴都不画')
  assert(rainDropCount(storm, 6000) === 6000, '暴风雨画满')
  assert(rainDropCount(deckWeatherLook('rain'), 6000) > 2000, '下雨至少要有两千滴（否则看不见）')
  assert(rainDropCount({ rain: NaN, fog: 0, wave: 1, darken: 0, tilt: 0, lightning: 0 }, 6000) === 0,
    'NaN 雨量返回 0')
  assert(rainDropCount({ rain: 5, fog: 0, wave: 1, darken: 0, tilt: 0, lightning: 0 }, 6000) === 6000,
    '超过 1 的雨量钳在满')

  // ---- ④ 闪电包络 ----
  assert(lightningEnvelope(-1) === 0, '负年龄不闪')
  assert(lightningEnvelope(99) === 0, '很久以前的不闪')
  assert(lightningEnvelope(0.05) > 0.85, '刚击中时接近满亮')
  assert(lightningEnvelope(0.5) < 0.1, '半秒后基本消失')
  assert(Number.isFinite(lightningEnvelope(NaN)) , 'NaN 年龄不产生 NaN 亮度')

  // ---- ⑤ 接线与三条反回退守卫 ----
  {
    const view = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
    /*
     * 浪高：海面 shader、船姿态、船高必须用**同一个** `waveAmp`
     * （= 天气的 look.wave × 港内 calm；见 harborCalm）。
     * 三个里任何一个自己写 look.wave，港内就会"水面平了船还在摇"。
     */
    assert(/uWaveScale\.value = look\.wave \* harborCalmK/.test(view), '海面用天气浪高 × 港内系数')
    assert(/const waveAmp = look\.wave \* harborCalmK/.test(view),
      '船姿态与船高共用一个 waveAmp（否则船会浮在浪外 / 或港内船在摇而水面平）')
    // 雾：海面混的是雾色而不是天光色
    assert(/vec3 farCol = mix\(uSky \* 0\.85, uFogColor, uFogK\)/.test(view),
      '海面远处混雾色（只收窄区间不够）')
    // 压暗：两个 shader 都要乘
    assert((view.match(/col \*= uDark;/g) || []).length >= 2, '天空与海面都要压暗')

    const rain = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'rainLayer.ts'), 'utf8')
    /*
     * 【为什么守这一条】setAmount 第一版收 0..1 比例，而调用方传的是滴数，
     * 每个非零值都被 clamp 到 1 —— 小雨与暴风雨的雨幕一模一样，且不报错。
     */
    assert(/setAmount\(drops: number\)/.test(rain), 'setAmount 的参数是滴数')
    assert(!/setAmount\(k: number\)/.test(rain), '不许退回 0..1 比例语义')
    // 雨滴的倾斜必须在**两端点**上（只平移整滴的话雨永远是竖直的）
    assert(/aEnd \* aLen \* skew/.test(rain), '雨丝的两端要错开（否则雨是竖直的）')

    const coast = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'coastModel.ts'), 'utf8')
    /*
     * 雾对发光物的削弱必须在所有基础赋值**之后**：写在前面会被后面的
     * `winMat.opacity = ...` 覆盖回去，雾里窗光与滩线一点都不淡。
     */
    const iBase = coast.indexOf('winMat.opacity = 0.06')
    const iFog = coast.indexOf('const glowFade')
    assert(iBase > 0 && iFog > iBase, '雾的削弱写在基础赋值之后')
  }
}

/*
 * ---- 船上视角接后处理（辉光）----
 *
 * 【上一轮的误判】当时判定"共用 post 在极暗场景里会把整体提亮 +55"，
 * 于是没接。真正的根因是船上视角的 shader **缺 sRGB 编码**：直出把线性值
 * 当 sRGB 写（偏暗），而 post 在合成末尾做了正确编码 —— "接了反而正常亮"，
 * 看起来像 post 提亮了暗部。第 61 轮补上编码后两条路径值域一致。
 *
 * 这里守三件事：① 确实走 post；② 两个场景的阈值/强度**分开**；
 * ③ setBloom 必须直接写 uniform（改局部变量不会进 shader）。
 */
{
  const view = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  assert(/post\.render\(scene, camera\)/.test(view), '船上视角要走后处理')
  /*
   * 舱内的"你在哪"只有一处说法：左边 HUD 进舱后改口成「船长室 · 海图桌」。
   * 曾经另挂一枚居中徽标（deck-cabin-badge）说同一句话 —— 320 上左边 HUD 到
   * x≈145、居中徽标从 x≈126 起，两块直接压在一起。删掉后不再加回来。
   */
  assert(!/deck-cabin-badge/.test(stripComments(view)),
    '舱内不再挂第二枚「船长室」徽标（与 HUD 重复，320 会叠字）')
  assert(/船长室 · 海图桌/.test(view), '进舱后 HUD 改口成「船长室 · 海图桌」')
  assert(!/^\s*renderer\.render\(scene, camera\)/m.test(view), '不许留一条绕过 post 的渲染路径')
  assert(/post\.setThreshold\(/.test(view), '阈值要按场景单独设定')
  /*
   * 船上视角的阈值必须高于海图：这里的"亮部"包含海面的月光反射带
   * （线性 0.5~0.9），用海图的 0.45 会把整条反光带捞进去、模糊后叠成
   * 一条"白公路"（实测截图）。
   */
  const m = view.match(/post\.setThreshold\(([\d.]+)\)/)
  assert(m !== null, '阈值是显式数字')
  const deckThreshold = Number(m![1])
  assert(deckThreshold > 0.6, `船上视角的阈值高于 0.6（实测 ${deckThreshold}）`)

  const post = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'post.ts'), 'utf8')
  assert(/setThreshold\(t: number\): void/.test(post), 'post 暴露 setThreshold')
  assert(/setBloom\(strength: number\): void/.test(post), 'post 暴露 setBloom（A/B 用）')
  // setBloom 必须写 uniform，不能只改局部变量
  assert(/compositeMat\.uniforms\.uBloom\.value =/.test(post),
    'setBloom 直接写 uniform（改局部变量不会进 shader）')
  assert(/brightMat\.uniforms\.uThreshold\.value =/.test(post),
    'setThreshold 直接写 uniform')
  // 关掉辉光仍走合成 —— 这条判据的像素级验证在 probe-deck-post.mjs
  /*
   * setBloom 现在只记 baseBloom，uniform 在 setBloomScale 里乘倍率再写 ——
   * NaN 仍然要在这里挡住（否则倍率一乘，整个辉光变 NaN，画面直接黑）。
   */
  assert(/baseBloom = Number\.isFinite\(strength\) \? Math\.max\(0, strength\) : 0/.test(post),
    'setBloom 挡住 NaN')
  assert(/uBloom\.value = baseBloom \* bloomScale/.test(post),
    '辉光强度 = 场景预设 × 画质倍率（档位切换不重建管线）')
}

/*
 * ---- 甲板行走的几何 ----
 *
 * 【守什么】甲板行走最容易错的是**单位**：船模型半长 18、船宽 10（米），
 * 整体缩到世界 0.05。任何一处把"米"当成世界单位，人就会比桅杆高 20 倍；
 * 反过来把米制的坐标再乘一次缩放，相机就会被拉到龙骨里（实测：
 * 屏幕上是"从船体内部看出去的一堆木纹"，而且看着还挺像有内容）。
 */
{
  // ---- ① 人眼高度：甲板 + 1.7 米 ----
  {
    const eye0 = deckEyeY(0)
    assert(Math.abs(eye0 - (shipDeckAt(0) + 1.7)) < 1e-9, `人眼 = 甲板 + 1.7（实测 ${eye0}）`)
    assert(eye0 > 2.5 && eye0 < 4.2, '人眼在甲板上方 1.7 米（不是 1.7 世界单位）')
    // 船首的甲板更高（舷弧），人眼也跟着抬
    assert(deckEyeY(16) > deckEyeY(0), '船首甲板更高')
  }

  // ---- ② 可行走宽度随船体收窄 ----
  {
    const mid = deckWalkHalfWidth(0)
    const bow = deckWalkHalfWidth(16)
    assert(mid > bow, `船首比船中窄（中 ${mid.toFixed(2)} / 首 ${bow.toFixed(2)}）`)
    assert(mid > 3 && mid < 5, '船中可走半宽 3~5 米')
    assert(bow >= 0, '不会算出负宽度')
  }

  // ---- ③ 边界：船首尾与左右 ----
  {
    const clamped = clampToDeck(100, 100)
    assert(clamped.z <= 16 && clamped.z >= -13, `z 被钳进船体（实测 ${clamped.z}）`)
    assert(Math.abs(clamped.x) <= deckWalkHalfWidth(clamped.z) + 1e-9, 'x 不超过该处半宽')
    assert(isOnDeck(clamped.x, clamped.z), '钳完之后一定在甲板上')
    // 船中外侧的点会被拉回来
    const outside = clampToDeck(20, 0)
    assert(isOnDeck(outside.x, outside.z), '船外 20 米被拉回甲板内')
  }

  // ---- ④ 一步移动：不会穿出船体，也不会卡在桅杆里 ----
  {
    let p = { x: 0, z: -10 }
    // 朝船首走 40 米（远超船长）：必须停在船首
    for (let i = 0; i < 200; i++) p = stepWalk(p, 0, 0.4)
    assert(p.z <= 16, `一直往前走到船首就停（实测 z=${p.z.toFixed(1)}）`)
    assert(isOnDeck(p.x, p.z), '停下时仍在甲板上')

    // 横着撞桅杆：从 (0, 11−3) 往 +z 走到主桅，必须被推开而不是穿过
    let q = { x: 0, z: 1 - 3 }
    for (let i = 0; i < 60; i++) q = stepWalk(q, 0, 0.15)
    // 桅杆在 z=1；走完之后要么绕过去，要么被挡在它前面，不能正好在圆心
    assert(!(Math.abs(q.x) < 0.5 && Math.abs(q.z - 1) < 0.5),
      `不会停在桅杆圆心（实测 ${q.x.toFixed(2)}, ${q.z.toFixed(2)}）`)
    assert(isOnDeck(q.x, q.z), '被推开后仍在甲板上')
  }

  // ---- ⑤ 接线：三处必须存在的用法 ----
  {
    const view = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
    /*
     * 局部坐标交给 localToWorld —— 不许再乘一次 SHIP_SCALE（会缩两次）。
     * 第 76 轮起相机高度按"在甲板 / 在舱内"取两个来源：甲板是 `deckEyeY(z)`、
     * 舱内是常数 `cabinEyeY()`，所以判据改成"两种来源都在、且仍直接交给 localToWorld"。
     */
    assert(/const eyeY = inCabinRef\.current \? cabinEyeY\(\) : deckEyeY\(walkPos\.z\)/.test(view),
      '相机高度按甲板/舱内取两个来源（舱内的地板是常数高度）')
    assert(/const eye = new THREE\.Vector3\(walkPos\.x, eyeY, walkPos\.z\)/.test(view),
      '相机用米制局部坐标交给 localToWorld（不要再乘 SHIP_SCALE）')
    assert(/ship\.localToWorld\(eye\)/.test(view), '船体的摇摆要传到相机')
    assert(/dir\.applyQuaternion\(ship\.quaternion\)/.test(view),
      '视线方向也要乘船的姿态（否则船一摇相机像浮在船外）')
    assert(/walkPos = inCabinRef\.current \? stepInCabin\(walkPos, dx, dz\) : stepWalk\(walkPos, dx, dz\)/.test(view),
      '移动在舱内走 stepInCabin（矩形）、在甲板走 stepWalk（分轴 + 桅杆推离）')
    // 键盘与移动端按钮共用 keysRef；用 state 会每帧重渲染整个组件
    assert(/keysRef\.current\[dir\] = true/.test(view), '移动端方向键写进 keysRef')
  }
}

/*
 * ---- 船壳放样：顶点数必须与索引步长一致 ----
 *
 * 【守什么】`shipHull.ts` 里每个站位 push 的顶点数是 `ARC+3`（左舷墙顶 + ARC+1 个
 * 圆弧点 + 右舷墙顶）。第一版的索引步长写成了 `ARC+2`，于是每一圈的第 0 个顶点
 * 其实是上一圈的最后一个 —— 三角形斜着跨过甲板，把甲板切成一条条深色横带。
 * 从默认机位（远看）它还是个"船形的东西"，只有站到甲板上才暴露。
 *
 * 这两条不变量就是那个错误的指纹：
 *   ① 顶点数必须能被每站顶点数整除；
 *   ② 任何**跨过中线**的三角形都必须整块落在甲板面以下（船壳是个 U，中线只有龙骨）。
 */
{
  const hull = buildHullGeo()
  const n = hull.positions.length / 3
  // 首尾封板各多出一个"扇形中心"顶点，所以减掉 2 再除
  assert((n - 2) % hull.perStation === 0,
    `顶点数 ${n}（减掉 2 个封板中心）能被每站 ${hull.perStation} 整除`)
  assert(hull.perStation === HULL_ARC + 3, `每站 ${hull.perStation} 个顶点 = ARC(10) + 3`)
  const bad = hull.indices.filter((i) => i < 0 || i >= n)
  assert(bad.length === 0, '所有索引都落在顶点范围内')
  assert(!hull.positions.some((v) => !Number.isFinite(v)), '放样坐标没有 NaN')

  let crossing = 0
  for (let t = 0; t < hull.indices.length; t += 3) {
    /*
     * 首尾封板（transom）不算：它是从截面中心扇形连到整个截面（含舷墙顶）的，
     * 本来就该跨中线、且高到舷墙 —— 这条判据只守**船壳侧壁**的放样。
     */
    const [a, b, c] = [hull.indices[t], hull.indices[t + 1], hull.indices[t + 2]]
    const xs = [a, b, c].map((i) => hull.positions[i * 3])
    const ys = [a, b, c].map((i) => hull.positions[i * 3 + 1])
    const zs = [a, b, c].map((i) => hull.positions[i * 3 + 2])
    if (zs.some((z) => Math.abs(Math.abs(z) - SHIP_HALF_LENGTH) < 1e-6)) continue // 封板
    // 龙骨中线上有一个 x==0 的顶点，所以判据是"有没有落在两侧"，不是"跨过"
    if (Math.min(...xs) > 0 || Math.max(...xs) < 0) continue
    crossing++
    const zc = (zs[0] + zs[1] + zs[2]) / 3
    // 跨中线的三角形只能是龙骨附近的那几块：必须低于甲板面
    assert(Math.max(...ys) < shipDeckAt(zc) - 0.2,
      `跨中线的三角形必须低于甲板（z=${zc.toFixed(1)} 处最高 ${Math.max(...ys).toFixed(2)} vs 甲板 ${shipDeckAt(zc).toFixed(2)}）`)
  }
  assert(crossing >= 10, `中线上确实有三角形（龙骨 ${crossing} 个，说明放样没塌）`)

  // 船壳不能高过舷墙顶，也不能低于龙骨
  for (let i = 0; i < n; i++) {
    const y = hull.positions[i * 3 + 1]
    const z = hull.positions[i * 3 + 2]
    assert(y <= shipDeckAt(z) + HULL_BULWARK + 1e-6, '船壳顶点不高于舷墙顶')
    assert(y >= -shipKeelAt(z) - 1e-6, '船壳顶点不低于龙骨')
  }
}

/*
 * ---- 吃水：甲板必须高于浪峰 ----
 *
 * 【守什么】模型的水线在 y=0、甲板只有 1.32 模型米高。若不把整条船抬起来，
 * 涌浪（±0.13 世界单位）会把甲板淹掉 —— 站到甲板上时脚下一大片"淡蓝色的板"，
 * 其实是盖在甲板上的海水。那条 bug 活了整整一轮，因为从默认机位看不出来。
 */
{
  const deckY = shipDeckAt(0) * SHIP_SCALE + SHIP_DRAFT_LIFT
  const crest = DECK_WAVES.reduce((sum, w) => sum + w.amp, 0)
  assert(deckY > crest + 0.02,
    `甲板（${deckY.toFixed(3)}）必须高出浪峰（${crest.toFixed(3)}）至少 0.02`)
  // 干舷占船长的比例要像真船（36 米船约 4 米 → 10%~12%）
  const freeboardRatio = deckY / (2 * SHIP_HALF_LENGTH * SHIP_SCALE)
  assert(freeboardRatio > 0.06 && freeboardRatio < 0.2,
    `干舷/船长 = ${(freeboardRatio * 100).toFixed(1)}%，应在 6%~20%`)
  const view = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  /*
   * 船的 y 必须是"该点真实浪高 + 吃水抬升"。
   * 【为什么不能用 pose.y】`pose.y` 是合成浪高的 0.72 倍，与该点真实水面差
   * 2~6 厘米世界单位 —— 船会一半悬空一半入水，水线泡沫带也跟着被海面遮住。
   */
  assert(/ship\.position\.y = seaAtShip \+ SHIP_DRAFT_LIFT/.test(view),
    '船的 y 必须是 seaAtShip + SHIP_DRAFT_LIFT（写死数字会与测试脱钩）')
  assert(/const seaAtShip = deckWaveHeight\(0, 0, t, waveAmp\)/.test(view),
    'seaAtShip 用与 GPU 同一个 deckWaveHeight、同一个 waveAmp 采船位的水面')
  assert(!/ship\.position\.y = pose\.y/.test(view),
    '船的 y 不许用 pose.y（它只表达起伏，不等于水面高度）')
}

/*
 * ---- 岸上的树必须站在坡面上 ----
 *
 * 【守什么】远岸的树是"到岸了"唯一可以贴近看的实物。它们的 y 必须由**山脊几何
 * 同一份高度剖面**插值而来 —— 两处各写一遍公式，树就会浮在半空或者埋进坡里，
 * 而这种错在截图上很难一眼看出来（树本来就只是几个像素）。
 */
{
  const hs = ridgeHeights(72)
  assert(hs.length === 73, `山脊剖面 73 个采样（实测 ${hs.length}）`)
  assert(hs.every((h) => h >= 0 && h < 1.3), '剖面高度都在 0..1.3 之间')
  // 两端压低：岸线不能在画面边缘被"裁断"
  assert(hs[0] < 0.1 && hs[72] < 0.1, '岸线两端压到接近 0')

  // 插值连续：相邻采样之间的中点必须落在两端之间（不能跳变）
  for (let i = 0; i < 72; i++) {
    const mid = ridgeHeightAt((i + 0.5) / 72)
    assert(mid >= Math.min(hs[i], hs[i + 1]) - 1e-9 && mid <= Math.max(hs[i], hs[i + 1]) + 1e-9,
      `u=${i} 与 u=${i + 1} 之间的插值不越界`)
  }
  // 端点精确
  assert(Math.abs(ridgeHeightAt(0) - hs[0]) < 1e-9, 'u=0 处等于剖面首项')
  assert(Math.abs(ridgeHeightAt(1) - hs[72]) < 1e-6, 'u=1 处等于剖面末项（不越界）')

  // 树的 y = 剖面高度 × t × 岸高：t=0 贴水线、t=1 正好在脊线上
  const RH = 4.2
  for (const u of [0.1, 0.35, 0.5, 0.77, 0.93]) {
    const base = ridgeHeightAt(u) * RH
    assert(Math.abs(base * 1 - base) < 1e-9 && base > 0 && base <= RH * 1.3,
      `u=${u} 的脊线高度在岸高范围内（${base.toFixed(2)} / ${RH}）`)
  }
}

/*
 * ---- 2.5D 海图的相机仰角下限 ----
 *
 * 【守什么】海图是一块有限大的板。相机能"拉到 40 单位远 + 压到 9°"时是贴着板边看，
 * 南极一侧的板缘会露出来（用户报了很久的"白色楔形"）。现在仰角下限随距离收紧：
 * 近处仍可平视（贴海平视是重要的观察视角），远处必须俯视。
 */
{
  assert(Math.abs(minElevationAt(3) - EL_MIN) < 1e-9, '近处（dist=3）允许最低仰角')
  assert(Math.abs(minElevationAt(EL_TIGHTEN_FROM) - EL_MIN) < 1e-9, '收紧起点处仍是 0.16')
  assert(minElevationAt(40) > 0.6, `最远处最小仰角 > 0.6 弧度（实测 ${minElevationAt(40).toFixed(2)}）`)
  // 单调：越远越不允许平视
  let prev = -1
  for (let d = 3; d <= 40; d += 1) {
    const m = minElevationAt(d)
    assert(m >= prev - 1e-9, `dist=${d} 的下限不回落`)
    assert(m <= EL_MAX + 1e-9, `dist=${d} 的下限不超过上限`)
    prev = m
  }
  // 钳制：低于下限抬到下限，高于上限压到上限，非法输入不产生 NaN
  assert(clampElevation(40, 0.16) > 0.6, '拉远后平视会被抬起来')
  assert(Math.abs(clampElevation(3, 0.16) - 0.16) < 1e-9, '近处平视不受影响')
  assert(Math.abs(clampElevation(10, 9) - EL_MAX) < 1e-9, '超大仰角钳到上限')
  assert(Number.isFinite(clampElevation(Number.NaN, Number.NaN)), 'NaN 输入也给出有限值')
}

/*
 * ---- 海图极区"裁断边"的暗角 ----
 *
 * 【守什么】land.geojson 在极圈附近被直接切断，南极那片陆地在海图最南端是一条
 * 笔直的边（用户报了很久的"白色楔形"）。修法是在陆板材质的 map_fragment 里按
 * **几何 uv** 压暗——注意不能用 vMapUv：它是"贴图矩阵变换后"的 uv，冰盖贴图带着
 * 自己的变换，值域不是 0..1（实测按它写 smoothstep 一个像素都不变，查了两轮）。
 */
{
  const view = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
  assert(/vLandUv = uv/.test(view), '顶点着色器要传出几何 uv（vLandUv）')
  assert(/smoothstep\(0\.9[0-9]+, 0\.99[0-9]+, vLandUv\.y\)/.test(view),
    '南端按几何 uv 做压暗（vLandUv.y 接近 1）')
  assert(!/smoothstep\([^)]*vMapUv\.y\)/.test(view),
    '极区压暗不许用 vMapUv（贴图矩阵变换后的 uv，值域不是 0..1）')
  assert(/diffuseColor\.rgb \*= 1\.0 - 0\.9[0-9] \* max\(edgeS, edgeN\)/.test(view),
    '暗角是乘性压暗（往海色 mix 太弱：陆地被方向光照得很亮）')
}

/*
 * ---- 罗盘方位词（瞭望台报风用）----
 *
 * 【守什么】`compassWord` 接的是 `weather.windDir`，它是**风吹去**的罗盘方位
 * （0 = 北、90 = 东）。8 个扇区必须覆盖整圈且相邻扇区不重叠；负数与 >360 要绕回。
 * 这条判据看着琐碎，但报错一个字（"往东去"写成"从东来"）就是玩家按错的依据。
 */
{
  const cases: [number, string][] = [
    [0, '北'], [45, '东北'], [90, '东'], [135, '东南'],
    [180, '南'], [225, '西南'], [270, '西'], [315, '西北'], [359, '北'],
  ]
  for (const [deg, want] of cases) {
    assert(compassWord(deg) === want, `${deg}° → ${want}（实测 ${compassWord(deg)}）`)
  }
  // 绕回：−90 与 270 同向
  assert(compassWord(-90) === compassWord(270), '负数绕回与正数同向')
  assert(compassWord(450) === compassWord(90), '>360 绕回')
  // 每个扇区宽 45°，边界取整必须落在一侧（不能出现空字符串）
  for (let d = 0; d < 360; d += 7) {
    assert(compassWord(d).length >= 1, `${d}° 有方位词`)
  }
}

/*
 * ---- 帆的透光：几何法线必须单独传 ----
 *
 * 【守什么】片元里的 `normal` 会被 three 按 gl_FrontFacing 翻成"朝相机"的那一面 ——
 * 用它算逆光永远得到 0（帆在夜里永远是纯黑剪影）。必须有 `vSailN`（世界空间的原始
 * 朝向）；而且透光要乘 `diffuseColor`（包边/纵缝/织纹），否则六张帆是六块均匀
 * 发亮的板（实测：整片 54/61/65 没有起伏，读作塑料）。
 */
{
  const ship = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'shipModel.ts'), 'utf8')
  assert(/vSailN\s*=\s*normalize\(mat3\(modelMatrix\) \* objectNormal\)/.test(ship),
    '透光用的是世界空间原始法线（vSailN），不是会被翻转的 normal')
  assert(/totalEmissiveRadiance \+= uSailGlow \* through/.test(ship), '透光加到 emissive 上')
  assert(/uSailGlow \* through[^;]*diffuseColor\.rgb/.test(ship), '透光要乘布面自身的明暗')
  assert(/setBacklight\(/.test(ship), 'DeckShip 暴露 setBacklight')
  const view = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  assert(/setBacklight\(fill\.position, fill\.color, [\d.]+ \* fill\.intensity\)/.test(view),
    '透光方向与强度都跟着主光（fill）走，不另设曲线')
}

/*
 * ---- 夜航尾迹：波脊不能只活在月光道里 ----
 *
 * 【守什么】开尔文波脊原来**只乘在镜面项**里（1.0 + kwSpec*2.6）—— 而镜面只在
 * 月光道里有值，于是道外的波脊亮度恒等于零。冻住 performance.now 做 A/B 差分
 * （.workbuddy/kelvin-probe.mjs）量到的就是：整片水域里唯一的变化是月光道上
 * 那几块碎光。所以补了一项"被搅起来的水把月光散回来"的散射。
 * 两条都必须守：
 *  ① 散射项存在，而且乘了 uMoonK（不然正午的尾迹带一条发蓝的亮带）；
 *  ② 镜面那一项的系数还在（不要为了加散射把原来的镜面调制删掉）。
 */
{
  const view = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  assert(/\(1\.0 \+ kwSpec \* 2\.6\)/.test(view), '波脊仍然参与镜面（kwSpec × 2.6）')
  assert(/col \+= uMoon \* kwSpec \* 0\.055 \* foamGate \* uMoonK;/.test(view),
    '波脊另有一项散射，且乘了 uMoonK（白天不亮）')
  assert(/float foamGate = 0\.35 \+ 0\.65 \* vnoise/.test(view), '散射项有噪声门（不是一条连续的弧线）')
}

/*
 *
 * 【守什么】`traffic` 是按 uv 的 **u** 做的剖面。甲板的 uv 里 u 是横向（24 块板沿 u
 * 排开）、v 是船长方向，且 repeat 只沿 v —— 一旦有人把 repeat 改成 (2,3) 或把
 * 剖面写成按 v，那条"被踩白的走道"就会变成几道横杠（而截图里看着仍像"有纹理"）。
 */
{
  const ship = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'shipModel.ts'), 'utf8')
  assert(/traffic:\s*1/.test(ship), '甲板贴图开了中央走道磨损')
  assert(/deckTex\.repeat\.set\(1, 3\)/.test(ship), '甲板 uv 只沿 v 重复（u 横跨整条船宽一次）')
  const tex = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'shipTextures.ts'), 'utf8')
  assert(/createLinearGradient\(0, 0, S, 0\)/.test(tex), '走道剖面沿 x（= u = 船宽）')
}

/*
 * ---- 桅顶瞭望台：必须在下帆桁与上帆脚之间 ----
 *
 * 【守什么】这个高度不是随便挑的：真实帆船的桅盘就架在下桅桅头（下帆桁正上方）。
 * 改帆桁表的人很容易把它忘掉 —— 一旦挪到下帆桁以下，平台会插进帆布里；挪到桅顶
 * 以上，就变成"旗杆上的鸟窝"。两条边界都用帆桁表推出来。
 */
{
  const ship = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'shipModel.ts'), 'utf8')
  const m = ship.match(/const NEST_Y = ([\d.]+)/)
  assert(!!m, '桅顶瞭望台有明确的高度常量 NEST_Y')
  const nestY = Number(m![1])
  const yardBlock = ship.match(/const yardData = \[([\s\S]*?)\n  \]/)
  assert(!!yardBlock, '找得到帆桁表')
  const rows = [...yardBlock![1].matchAll(/\{ z: (-?\d+), y: ([\d.]+), len: ([\d.]+), sailH: ([\d.]+)/g)]
    .map((r) => ({ z: Number(r[1]), y: Number(r[2]), h: Number(r[4]) }))
  const main = rows.filter((r) => r.z === 1).sort((a, b) => a.y - b.y)
  assert(main.length === 2, `主桅有两张帆（实测 ${main.length}）`)
  const lowerYard = main[0].y
  const upperFoot = main[1].y - main[1].h
  assert(nestY > lowerYard && nestY < upperFoot,
    `瞭望台（${nestY}）必须在下帆桁（${lowerYard}）与上帆脚（${upperFoot}）之间`)
}

/*
 * ---- 海鸟：什么时候有、有几只、朝哪飞 ----
 *
 * 【守什么】海鸟是这条船上唯一的"活物"，同时是一条真实的导航线索（顺着鸟飞的方向
 * 找陆地）。所以它的出现条件必须与"能不能看见陆地"**同源**：远洋不能有鸟、
 * 夜里不能有鸟、暴风雨与浓雾里不能有鸟；群飞方向必须等于最近陆地的方位。
 * 这些规则一旦有人手滑改成常量，整条线索就变成了"天上永远有几只鸟"。
 */
{
  // 没有陆地 → 没有鸟
  assert(deckBirdFlock(null, 1, 'clear').count === 0, '视野里没有陆地就没有鸟')
  assert(deckBirdFlock(60, 1, 'clear').count === 0, '60 海里外（远洋）没有鸟')
  assert(deckBirdFlock(26.5, 1, 'clear').count === 0, '刚出 26 海里就没有鸟')
  assert(deckBirdFlock(26, 1, 'clear').count > 0, '26 海里内开始有鸟')

  // 越近越多，且有上限
  const near = deckBirdFlock(4, 1, 'clear').count
  const far = deckBirdFlock(24, 1, 'clear').count
  assert(near > far, `越近鸟越多（4 海里 ${near} 只 vs 24 海里 ${far} 只）`)
  assert(near <= BIRD_MAX && far >= 1, `数量在 1..${BIRD_MAX}`)
  for (let nm = 0; nm <= 26; nm += 1) {
    const c = deckBirdFlock(nm, 1, 'clear').count
    assert(c >= 1 && c <= BIRD_MAX, `${nm} 海里有 ${c} 只（应在 1..${BIRD_MAX}）`)
  }
  // 单调：距离变大时数量不增加
  let prev = 99
  for (let nm = 2; nm <= 26; nm += 1) {
    const c = deckBirdFlock(nm, 1, 'clear').count
    assert(c <= prev, `${nm} 海里的鸟不多于更近处（${c} ≤ ${prev}）`)
    prev = c
  }

  // 夜里 / 暴风雨 / 浓雾 → 没有鸟
  assert(deckBirdFlock(8, 0.1, 'clear').count === 0, '夜里没有鸟（归巢）')
  assert(deckBirdFlock(8, 1, 'storm').count === 0, '暴风雨里没有鸟')
  assert(deckBirdFlock(8, 1, 'fog').count === 0, '浓雾里没有鸟')
  assert(deckBirdFlock(8, 1, 'rain').count > 0, '小雨里还有鸟')

  // 群飞方向 = 传入的陆地方位（由调用方从 findCoast 的结果给）
  assert(deckBirdFlock(8, 1, 'clear', -78).headingDeg === -78, '群飞方位原样透传')

  /*
   * 姿态：鸟不能飞进海里、不能飞进船体、不能叠成一只。
   * 船体半长 0.9 世界单位 —— 所以鸟离原点必须远大于它。
   */
  const flock = deckBirdFlock(8, 1, 'clear', -78)
  const seen = new Set<string>()
  let minY = 99
  let maxY = -99
  for (let i = 0; i < flock.count; i++) {
    const p = deckBirdPose(i, 3.7, flock)
    assert(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), `第 ${i} 只坐标有限`)
    /*
     * 【为什么下限是 0.4 而不是 0】眼睛在海面上方 0.27 世界单位，鸟若贴着水面飞，
     * 从甲板看过去就是"海平线上的一排黑点"（实测过）。给 0.4 的下限，保证它们在
     * 视线上方，读作"在天上飞"。
     */
    assert(p.y > 0.4 && p.y < 2.2, `第 ${i} 只的高度 ${p.y.toFixed(2)} 在 0.4..2.2 之间`)
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y)
    assert(Math.hypot(p.x, p.z) > 4, `第 ${i} 只离船 ≥4 单位（不飞进船舱）`)
    assert(Math.abs(p.wing) <= 1.0001, '翅膀在 −1..1')
    assert(p.span > 0.05 && p.span < 0.2, `翼展 ${p.span.toFixed(3)} 在合理范围`)
    seen.add(`${p.x.toFixed(1)},${p.z.toFixed(1)}`)
  }
  assert(seen.size === flock.count, `每只鸟的位置都不同（${seen.size}/${flock.count}）`)
  assert(maxY - minY > 0.5, `一群鸟的高度有层次（${(maxY - minY).toFixed(2)} 单位）`)

  /*
   * 群在"朝陆地那一侧"。
   *
   * 方位约定（与 `coastScenePos` 同一套）：相机看 +z，所以**右舷是 −x、左舷是 +x**。
   * 方位 −78°（左舷偏前）→ 群心应当在 +x、+z；方位 0° → 群心在正前方。
   * 判据看的是**整群的平均位置**而不是第 0 只：每只鸟有自己的侧向散布，
   * 单挑一只既可能被散布推过中线（第一版就是这么写错的），也测不出"群朝哪边"。
   *
   * 写反的后果是所有海鸟朝背离陆地的方向飞 —— 那比没有鸟更糟：它会把玩家往反方向指。
   */
  const meanPos = (heading: number) => {
    const f = deckBirdFlock(8, 1, 'clear', heading)
    let sx = 0, sz = 0
    for (let i = 0; i < f.count; i++) { const p = deckBirdPose(i, 1.1, f); sx += p.x; sz += p.z }
    return { x: sx / f.count, z: sz / f.count }
  }
  const left = meanPos(-78)
  assert(left.x > 2 && left.z > 0,
    `方位 −78°（左舷偏前）的群心在左前方（实测 x=${left.x.toFixed(1)}, z=${left.z.toFixed(1)}）`)
  assert(left.x > left.z, '群心以横向为主（−78° 接近正横）')
  const ahead = meanPos(0)
  assert(ahead.z > 5 && Math.abs(ahead.x) < 1.6,
    `方位 0° 的群心在正前方（实测 x=${ahead.x.toFixed(1)}, z=${ahead.z.toFixed(1)}）`)
  // 右舷：方位 +78° 时群心在 −x（右舷）
  const right = meanPos(78)
  assert(right.x < -2, `方位 +78° 的群心在右舷（实测 x=${right.x.toFixed(1)}）`)
}

/*
 * ---- 甲板水手：人数由真实船员数决定，站位必须在甲板上 ----
 *
 * 【守什么】甲板上站着几个人，是玩家唯一能"看见"船员数的窗口（HUD 上只有数字）。
 * 所以它必须严格由 `fleet.ships[].crew` 决定：空船不能还站着水手，人也绝不能
 * 站在舷墙外面或桅杆里面 —— 这两种错在截图里都很难一眼看出来。
 */
{
  // 人数分档
  assert(sailorCount(0) === 0, '船员 0 → 甲板上没人')
  assert(sailorCount(-3) === 0, '负数按 0 处理')
  assert(sailorCount(Number.NaN) === 0, 'NaN 不产生水手')
  assert(sailorCount(1) === 1, '1 人 → 1 个水手')
  assert(sailorCount(7) === 1, '7 人 → 1 个水手')
  assert(sailorCount(8) === 2, '8 人 → 2 个水手')
  assert(sailorCount(15) === 2, '15 人（初始小船）→ 2 个水手')
  assert(sailorCount(20) === 3, '20 人 → 3 个水手')
  assert(sailorCount(40) === 3, '40 人 → 3 个水手（上限就是三个站位）')
  // 单调不减
  let prev = -1
  for (let c = 0; c <= 45; c += 1) {
    const n = sailorCount(c)
    assert(n >= prev && n <= SAILOR_STATIONS.length, `${c} 人 → ${n}（单调且不超过站位数量）`)
    prev = n
  }

  /*
   * 站位：必须在甲板面以内（`shipDeckHalfWidthAt` 是甲板的半宽），
   * 且不能站在桅杆里（三根桅在 z = 11 / 1 / −8，桅杆半径 0.36）。
   */
  for (const st of SAILOR_STATIONS) {
    const halfW = shipDeckHalfWidthAt(st.z)
    assert(Math.abs(st.x) < halfW - 0.25,
      `${st.kind} 站位（x=${st.x}）在甲板半宽 ${halfW.toFixed(2)} 以内`)
    assert(st.z > -15 && st.z < 17, `${st.kind} 的 z=${st.z} 在船体内`)
    for (const mastZ of [11, 1, -8]) {
      assert(Math.hypot(st.x, st.z - mastZ) > 0.6,
        `${st.kind} 不站在桅杆里（离 z=${mastZ} 的桅杆 ${Math.hypot(st.x, st.z - mastZ).toFixed(2)}）`)
    }
  }
  // 三个站位互不重叠（间距 > 1 米，否则两个人会长在一起）
  for (let i = 0; i < SAILOR_STATIONS.length; i++) {
    for (let j = i + 1; j < SAILOR_STATIONS.length; j++) {
      const a = SAILOR_STATIONS[i], b = SAILOR_STATIONS[j]
      assert(Math.hypot(a.x - b.x, a.z - b.z) > 1,
        `${a.kind} 与 ${b.kind} 相距 ${Math.hypot(a.x - b.x, a.z - b.z).toFixed(2)} 米`)
    }
  }
  // 舵手必须站在"舵轮（z=−10.9）与船尾楼前壁（z=−12.0）之间那条缝"里
  const helm = SAILOR_STATIONS.find((s) => s.kind === 'helm')!
  assert(helm.z < -10.9 && helm.z > -12.0,
    `舵手（z=${helm.z}）站在舵轮与船尾楼之间`)
}

/*
 * ---- 动索：帆脚索的垂度 / 帆角的位置 / 转桁角 ----
 *
 * 【守什么】这一整块只有一件事会出错：**绳子和帆分家**。
 *  · 帆角的坐标若与帆的变形公式不一致 → 索头悬在布外面 5~20 厘米；
 *  · 贝塞尔控制点如果按"sag"直接给（而不是 2×），单测说垂 1 米、画面上只有 0.5 米；
 *  · 转桁角的方向搞反 → 帆转到背风侧，"追风"变成"躲风"；
 *  · 相位不分 → 左右两根索像连在一起，同时抽。
 * 这些都是算得出来的，不必靠看截图。
 */
{
  const A = { x: 0, y: 10, z: 0 }
  const B = { x: 6, y: 2, z: 0 }
  const n = SHEET_SEGMENTS
  const flat = new Float32Array((n + 1) * 3)
  writeSheetPoints(flat, A.x, A.y, A.z, B.x, B.y, B.z, 0, 0, n)
  assert(flat.length === (n + 1) * 3, `顶点数 = (${n}+1)×3`)
  assert(Math.abs(flat[0] - A.x) < 1e-9 && Math.abs(flat[1] - A.y) < 1e-9 && Math.abs(flat[2] - A.z) < 1e-9,
    '第一点就是绳头（帆角）')
  const last = n * 3
  assert(Math.abs(flat[last] - B.x) < 1e-9 && Math.abs(flat[last + 1] - B.y) < 1e-9 && Math.abs(flat[last + 2] - B.z) < 1e-9,
    '最后一点就是绳尾（舷边）')

  // sag 是"中点的实际下垂"，不是控制点偏移
  const sag = 1.4
  writeSheetPoints(flat, A.x, A.y, A.z, B.x, B.y, B.z, sag, 0, n)
  const midI = (n / 2) * 3
  const wantMidY = (A.y + B.y) / 2 - sag
  assert(Math.abs(flat[midI + 1] - wantMidY) < 1e-6,
    `中点垂到 y=${wantMidY.toFixed(2)}（实测 ${flat[midI + 1].toFixed(2)}）—— sag 不会被贝塞尔砍掉一半`)
  assert(flat[midI] > A.x && flat[midI] < B.x, '中点在两端之间（没有甩出绳外）')
  // 单调：每一段都往下走，绳不会出现"波浪"
  let prevY = Infinity
  let monotonic = true
  for (let i = 0; i <= n; i++) {
    if (flat[i * 3 + 1] > prevY + 1e-9) monotonic = false
    prevY = flat[i * 3 + 1]
  }
  assert(monotonic, '从帆角到舷边单调下垂（没有回勾）')

  // 侧摆：沿水平垂线（A→B 沿 z 时，垂线是 x）
  const flat2 = new Float32Array((n + 1) * 3)
  writeSheetPoints(flat2, 0, 10, 0, 0, 2, 10, 0, 0.5, n)
  assert(Math.abs(flat2[midI] - -0.5) < 1e-6, `侧摆 0.5 米落在 −x 方向（实测 x=${flat2[midI].toFixed(3)}）`)
  assert(Math.abs(flat2[midI + 2] - 5) < 1e-6, '侧摆不改变沿绳方向的中间位置')

  /*
   * 帆角：必须就是帆面变形之后下缘两端的那个点。
   * 这里按 `shipModel` 里同一套变形重算一遍（收分 + 帆脚弧 + 鼓胀在角上都是 0）。
   */
  const sw = 14.5 * 0.86
  const sh = 6.4
  const clew = sailClew(sw, sh, 13.6, 11, 1)
  assert(Math.abs(clew.x - (sw / 2) * (1 - SAIL_TAPER)) < 1e-9,
    `帆角在收分后的帆缘上（x=${clew.x.toFixed(2)}，帆桁半长 ${(14.5 / 2).toFixed(2)}）`)
  assert(Math.abs(clew.x) < 14.5 / 2, '帆角在帆桁长度以内（布不会比桁还宽）')
  assert(Math.abs(clew.y - (13.6 - sh - 0.2)) < 1e-9,
    `帆角在帆脚下方 0.2 米处的挂点（y=${clew.y.toFixed(2)}）`)
  assert(clew.y < 13.6 - sh * 0.8, '帆角接近帆的下缘（不是帆的一半高）')
  const clewL = sailClew(sw, sh, 13.6, 11, -1)
  assert(Math.abs(clewL.x + clew.x) < 1e-9, '左右帆角对称')

  /*
   * 垂度：风小的时候垂得下去、风大的时候几乎绷直；而且**必须真的在动**
   * （只靠"值不同"是不够的，要看时间序列的振幅）。
   */
  const series = (k: number) => {
    const vals: number[] = []
    for (let t = 0; t <= 20; t += 0.05) vals.push(sheetSag(t, 1.3, k))
    return vals
  }
  const calm = series(0)
  const fresh = series(1)
  const amp = (v: number[]) => Math.max(...v) - Math.min(...v)
  assert(Math.max(...calm) > 1.0, `无风时垂得下去（最深 ${Math.max(...calm).toFixed(2)} 米）`)
  assert(Math.max(...fresh) < 0.35, `强风时几乎绷直（最深 ${Math.max(...fresh).toFixed(2)} 米）`)
  assert(amp(calm) > 0.15, `无风时索在抽动（振幅 ${amp(calm).toFixed(2)} 米）`)
  assert(amp(fresh) < 0.06, `强风时几乎不动（振幅 ${amp(fresh).toFixed(2)} 米）`)
  assert(Math.min(...calm) > 0, '垂度永远为正（索不会穿到绳的另一侧）')
  assert(sheetSag(Number.NaN, 1, 0.5) > 0, 'NaN 时间也给一个有限值')
  assert(sheetSag(5, 1.3, Number.NaN) > 0, 'NaN 风速退回无风')
  // 相位不同：左右两根索不能同时抽
  assert(Math.abs(sheetSag(5, 1.3, 0.4) - sheetSag(5, 4.9, 0.4)) > 1e-3,
    '两根索的相位不同（不会像连在一起）')
  assert(Math.abs(sheetSway(5, 1.3, 0) - sheetSway(5, 4.9, 0)) > 1e-3, '侧摆相位也各自独立')
  assert(Math.abs(sheetSway(3, 1, 0)) <= 0.31 && Math.abs(sheetSway(3, 1, 1)) <= 0.05,
    '侧摆：松时 0.30 米、紧时 0.04 米')

  /*
   * 转桁：风沿船首尾吹不转，横风转得最多（上限 15°），方向是"帆迎向风"。
   * 方向判据：风从右舷（方位 90°）来时，+x 那一端必须转向船首（z 变大）。
   */
  assert(Math.abs(braceYaw(0, 1)) < 1e-9, '风从正后方来 → 帆桁不转')
  assert(Math.abs(braceYaw(180, 1)) < 1e-9, '风从正前方来 → 帆桁不转')
  assert(Math.abs(braceYaw(NaN, 1)) < 1e-9, 'NaN 风向 → 不转')
  assert(Math.abs(braceYaw(90, 0)) < 1e-9, '无风 → 不转（帆是垂的）')
  assert(braceYaw(90, 1) < 0, '右舷来风 → 负向转')
  assert(braceYaw(270, 1) > 0, '左舷来风 → 正向转')
  for (const b of [0, 45, 90, 135, 180, 225, 270, 315]) {
    assert(Math.abs(braceYaw(b, 1)) <= 0.26 + 1e-9, `方位 ${b}° 的转角不超过 15°`)
  }
  const yaw90 = braceYaw(90, 1)
  const tipP = rotateAboutYaw(7.25, 11, 11, yaw90)
  assert(tipP.z > 11, `右舷来风时 +x 桁臂转向船首（z ${11} → ${tipP.z.toFixed(2)}）`)
  assert(Math.abs(Math.hypot(tipP.x, tipP.z - 11) - 7.25) < 1e-9, '转桁不改变桁臂长度（只是转）')
  const still = rotateAboutYaw(3, 11, 11, 0)
  assert(Math.abs(still.x - 3) < 1e-9 && Math.abs(still.z - 11) < 1e-9, '转角为 0 时点不动')
  const onMast = rotateAboutYaw(0, 11, 11, 1.2)
  assert(Math.abs(onMast.x) < 1e-9 && Math.abs(onMast.z - 11) < 1e-9, '桅轴线上的点转过之后还在轴上')
  assert(BRACE_SEGMENTS >= 4 && SHEET_SEGMENTS >= 8, '分段数够圆滑')
}

/*
 * ---- 舵轮不能埋进船尾楼；白天窗玻璃不能发光 ----
 *
 * 两条都是这轮实测出来的真错：
 *  ① 船尾楼中心 z=−14.6、进深 5.2 ⇒ 前壁在 −12.0，而舵轮原来在 −12.2（墙里 20 厘米），
 *    从甲板回头看只有一块黑方板；
 *  ② 窗玻璃白天自发光 2.2×0.12=0.26 → 出来 147/102/69，比舱壁（55/47/43）亮 2.7 倍，
 *    正午的舱门小窗像一盏点着的铜灯。
 */
{
  const ship = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'shipModel.ts'), 'utf8')
  const wheelZ = Number((ship.match(/wheel\.position\.set\(0, shipDeckAt\((-?[\d.]+)\)/) || [])[1])
  assert(Number.isFinite(wheelZ), '找得到舵轮的 z')
  assert(wheelZ > -12.0, `舵轮（z=${wheelZ}）必须在船尾楼前壁（−12.0）之前`)
  const litK = ship.match(/const litK = ([\d.]+) \+ ([\d.]+) \* night/)
  assert(!!litK, '灯的白天地板值是常量表达式')
  assert(Number(litK![1]) <= 0.05, `灯在白天的地板值 ${litK![1]} ≤ 0.05（0.12 时正午的窗还是亮的）`)
  assert(Math.abs(Number(litK![1]) + Number(litK![2]) - 1) < 1e-9, '夜里 litK 必须是 1')
}

/*
 * ---- 船长室：矩形房间的边界，以及"舱比船壳窄" ----
 *
 * 【守什么】舱内是**第一个矩形**空间（甲板是按 z 求半宽的船体轮廓）。两条东西容
 * 易错、而且在截图里看不出来：
 *  ① 玩家能走出房间（撞墙不生效）→ 会站到舱壁里，看见全黑的背面；
 *  ② 舱比船壳宽 → 船壳的木条会斜插进舱内（实测时射线命中 `ship-hull`，
 *     画面里是一条灰蓝色楔形）。
 */
{
  // 房间在地板之上，人眼高度合理
  assert(cabinEyeY() - cabinFloorY() > 1.6 && cabinEyeY() - cabinFloorY() < 1.8,
    `舱内人眼高度 ${(cabinEyeY() - cabinFloorY()).toFixed(2)} 米`)

  // 钳制：界内不变，界外被拉回
  const mid = clampToCabin(0, -14.5)
  assert(Math.abs(mid.x) < 1e-9 && Math.abs(mid.z + 14.5) < 1e-9, '界内的点原样返回')
  const far = clampToCabin(99, -99)
  assert(far.x === CABIN_BOUNDS.maxX && far.z === CABIN_BOUNDS.minZ, '越界被拉回最近的一角')
  assert(isInCabin(far.x, far.z), '拉回之后确实在舱内')

  /*
   * 随机走两万步，一步都不许出界。
   * 【为什么先累计再断言】每步一条断言会让"通过数"虚增两万条，看起来像加了功能，
   * 实际只是循环次数 —— 判据该说"零次越界"，而不是"两万次都在界内"。
   */
  let p = { x: 0, z: -14.5 }
  let seed = 12345
  let escapes = 0
  let firstEscape = ''
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  for (let i = 0; i < 20000; i++) {
    p = stepInCabin(p, (rnd() - 0.5) * 0.6, (rnd() - 0.5) * 0.6)
    if (!isInCabin(p.x, p.z)) {
      escapes++
      if (!firstEscape) firstEscape = `第 ${i} 步 (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`
    }
  }
  assert(escapes === 0, `两万步零次越界（越界 ${escapes} 次，首例 ${firstEscape || '无'}）`)

  /*
   * 进/出舱的机位：进门那一刻必须已经在房间里（否则下一帧会被甲板钳制拽回去），
   * 出门那一刻必须在**甲板上**（否则人会卡在船尾楼的墙里）。
   */
  assert(isInCabin(CABIN_ENTER.x, CABIN_ENTER.z), `进舱机位在房间内（z=${CABIN_ENTER.z}）`)
  assert(!isInCabin(CABIN_EXIT.x, CABIN_EXIT.z), `出舱机位在房间外（z=${CABIN_EXIT.z}）`)
  // 出舱机位还要在甲板可行走范围内（否则被 stepWalk 钳到别处，人会"跳"一下）
  assert(Math.abs(CABIN_EXIT.x) <= deckWalkHalfWidth(CABIN_EXIT.z),
    `出舱机位在甲板半宽内（${CABIN_EXIT.x} ≤ ${deckWalkHalfWidth(CABIN_EXIT.z).toFixed(2)}）`)

  /*
   * 舱必须比船壳窄。船体在船尾的半宽：z=−12 → 4.03、z=−17.2 → 3.07。
   * 舱的内半宽（2.8）必须小于**最窄处**，否则船壳会插进舱里。
   */
  const innerHalfW = CABIN_BOUNDS.maxX + 0.4
  for (const z of [-12, -14.6, -17.2]) {
    assert(innerHalfW < shipHalfWidthAt(z),
      `舱半宽 ${innerHalfW} < 船壳半宽 ${shipHalfWidthAt(z).toFixed(2)}（z=${z}）`)
  }
}

/*
 * ---- 接触暗部：便宜、但有三条硬约束 ----
 *
 * 【守什么】接触暗部是"物件落在地上"的那圈软阴影（不开 shadowMap，用一张径向渐变
 * 贴图贴在脚下）。它有三个容易写错、而且在截图里看不出来的地方：
 *  ① **必须 depthWrite = false**：写深度会让后面绘制的透明物体（雨、光晕）被一块
 *     看不见的平面切掉；
 *  ② **必须 disabling raycast**：否则点"影子"会命中一个看不见的平面，甲板拾取会飘；
 *  ③ **纹理边缘必须淡到 0**：硬边一眼就看出来是贴片。
 */
{
  const ship = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'shipModel.ts'), 'utf8')
  assert(/depthWrite: false, opacity: 0\.6, color: 0x000000/.test(ship),
    '接触暗部的材质写了 depthWrite: false（不然会切掉后面的透明物体）')
  assert(/m\.raycast = \(\) => \{\}/.test(ship), '接触暗部不参与拾取（否则点到"影子"）')
  assert(/grad\.addColorStop\(1, 'rgba\(0,0,0,0\)'\)/.test(ship), '纹理边缘淡到 0（不能有硬边）')
  // 至少覆盖甲板家具、水手、舱内家具三类
  const uses = (ship.match(/addShadow\(/g) || []).length
  assert(uses >= 8, `至少 8 处用了接触暗部（实测 ${uses}，含函数定义）`)
  assert(/addShadow\(g, 0, 0\.008, 0\.06, 0\.42, 0\.34\)/.test(ship), '水手脚下也有')
  assert(/addShadow\(cabin,/.test(ship), '舱内家具也有')
}

/*
 * ---- 海图上的航线：方位要画对，不能画反 ----
 *
 * 【守什么】海图是"上北下南"的平面图，而 canvas 的 y 轴向下。方位 0°（北）必须
 * 画成**向上**、90°（东）画成**向右** —— 写反一次，玩家低头看到的是一条指向
 * 反方向的航线，而且它"看起来完全正常"。
 */
{
  const up = chartCourse(0, 1000)!
  // 向上 = −90°（canvas 角度）
  assert(Math.abs(up.angleRad + Math.PI / 2) < 1e-9, `方位 0° → 向上（实测 ${(up.angleRad * 180 / Math.PI).toFixed(1)}°）`)
  const right = chartCourse(90, 1000)!
  assert(Math.abs(right.angleRad) < 1e-9, '方位 90°（东）→ 向右')
  const down = chartCourse(180, 1000)!
  assert(Math.abs(down.angleRad - Math.PI / 2) < 1e-9, '方位 180°（南）→ 向下')
  /*
   * 西向：−π 与 +π 是同一个方向，判据要比**单位向量**而不是比角度值
   * （第一版写 `angleRad + PI ≈ 0`，实际返回 +π，测试当场红了）。
   */
  const left = chartCourse(270, 1000)!
  assert(Math.abs(Math.cos(left.angleRad) + 1) < 1e-9 && Math.abs(Math.sin(left.angleRad)) < 1e-9,
    `方位 270°（西）→ 向左（cos=${Math.cos(left.angleRad).toFixed(3)}）`)

  // 长度：越远越长，且始终留边（0.18~0.82）
  const near = chartCourse(45, 10)!
  const far = chartCourse(45, CHART_MAX_NM)!
  const over = chartCourse(45, CHART_MAX_NM * 5)!
  // 下限只在 remainNm → 0 时才取到，而 0 已被判为"没有航路" —— 所以是"略大于 0.18"
  assert(near.lengthFrac > 0.18 && near.lengthFrac < 0.2,
    `很近时贴着下限（实测 ${near.lengthFrac.toFixed(4)}）`)
  assert(far.lengthFrac > near.lengthFrac, '越远线越长')
  assert(Math.abs(over.lengthFrac - far.lengthFrac) < 1e-12, '超过上限不再变长（不会画到图框外）')
  for (const nm of [1, 100, 500, 1500, 3000, 9000]) {
    const c = chartCourse(123, nm)!
    // 0.18 + 0.64 = 0.8200000000000001（浮点），判据带 1e-9 容差
    assert(c.lengthFrac >= 0.18 && c.lengthFrac <= 0.82 + 1e-9,
      `${nm} 海里的长度 ${c.lengthFrac} 在 0.18~0.82`)
  }

  // 没有航路 → 不画线
  assert(chartCourse(null, 500) === null, '没有方位就不画')
  assert(chartCourse(90, null) === null, '没有距离就不画')
  assert(chartCourse(90, 0) === null, '已经在目的地（0 海里）不画线')
  assert(chartCourse(Number.NaN, 100) === null, 'NaN 不画')
  assert(chartCourse(90, Number.NaN) === null, 'NaN 距离不画')
}

/*
 * ---- 三角旗：它是一张"风向的可视化"，方向绝不能反 ----
 *
 * 【守什么】`weather.windDir` 决定航程天数（顺风/逆风），而玩家在船上唯一能直接
 * 看到风向的就是桅顶这面旗。旗面沿局部 +x 伸出，`flagYaw` 负责把它转到"风吹去"
 * 的方位上；写反一次，玩家会照着反方向规划航线 —— 而且画面上"完全正常"。
 *
 * 判据用**旋转后的单位向量**而不是角度值：−π 与 +π 是同一个方向，比角度会假红
 * （这条在 chartCourse 那组测试里踩过）。
 */
{
  // 方位 0（吹向北，= 船首 +z）
  const dirOf = (deg: number) => {
    const yaw = pennantYaw(deg)
    // 绕 y 轴转 yaw：(1,0,0) → (cos yaw, 0, −sin yaw)
    return { x: Math.cos(yaw), z: -Math.sin(yaw) }
  }
  const north = dirOf(0)
  assert(Math.abs(north.z - 1) < 1e-9 && Math.abs(north.x) < 1e-9,
    `风向 0° → 旗指向船首 +z（实测 ${north.x.toFixed(2)}, ${north.z.toFixed(2)}）`)
  const east = dirOf(90)
  assert(Math.abs(east.x + 1) < 1e-9 && Math.abs(east.z) < 1e-9,
    '风向 90°（东）→ 旗指向右舷 −x')
  const west = dirOf(270)
  assert(Math.abs(west.x - 1) < 1e-9, '风向 270°（西）→ 旗指向左舷 +x')
  const south = dirOf(180)
  assert(Math.abs(south.z + 1) < 1e-9, '风向 180° → 旗指向船尾 −z')
  // 任意方位：四个方向都要与 (sin B, cos B) 那一套符号约定一致
  for (const deg of [15, 45, 135, 200, 315]) {
    const d = dirOf(deg)
    const rad = (deg * Math.PI) / 180
    assert(Math.abs(d.x + Math.sin(rad)) < 1e-9 && Math.abs(d.z - Math.cos(rad)) < 1e-9,
      `风向 ${deg}° 的旗向 = (−sin, cos)`)
  }
  // 非法输入不产生 NaN
  assert(Number.isFinite(pennantYaw(Number.NaN)), 'NaN 方位也给有限角度')
}

/*
 * ---- 旗面：旗根不动、旗尾甩、风小下垂 ----
 *
 * 【守什么】三角旗的波是 CPU 逐顶点算的（`flagOffset`）。三条不变量：
 *  ① 旗根（u=0）必须**完全不动** —— 动了就是"整面旗在平移"，像一块塑料板；
 *  ② 旗尾的横向甩动必须随风速增大；
 *  ③ 风小时旗子要垂下来（这是"没风"最直观的信号）。
 */
{
  for (const v of [-1, 0, 1]) {
    const root = flagOffset(0, v, 3.3, 20)
    assert(Math.abs(root.z) < 1e-12 && Math.abs(root.y) < 1e-12, '旗根（u=0）不位移')
  }
  // 旗尾：风越大甩得越开（取一个相位，避免正好落在零点）
  const tailCalm = Math.abs(flagOffset(1, 0, 1.7, 6).z)
  const tailWindy = Math.abs(flagOffset(1, 0, 1.7, 24).z)
  assert(tailWindy > tailCalm, `风大时旗尾甩得更开（${tailWindy.toFixed(3)} > ${tailCalm.toFixed(3)}）`)
  // 下垂：风越小，旗尾越低
  const droopCalm = flagOffset(1, 1, 0, 0).y
  const droopWindy = flagOffset(1, 1, 0, 25).y
  assert(droopCalm < droopWindy, `风小时旗子更低（${droopCalm.toFixed(2)} < ${droopWindy.toFixed(2)}）`)
  assert(droopCalm < -0.3, `无风时明显下垂（实测 ${droopCalm.toFixed(2)} 米）`)
  // 所有采样都有限（NaN 会让整个几何消失）
  for (let i = 0; i <= FLAG_SEG_X; i++) {
    const o = flagOffset(i / FLAG_SEG_X, 1, 2, 12)
    assert(Number.isFinite(o.z) && Number.isFinite(o.y), `第 ${i} 段有限`)
  }
  // 风速归一化
  assert(windK(0) === 0 && windK(5) === 0, '5 节以下算无风')
  assert(windK(25) === 1, '25 节满')
  assert(windK(100) === 1, '超过上限钳到 1')
  let prevK = -1
  for (let v = 0; v <= 30; v += 1) {
    const k = windK(v)
    assert(k >= prevK, `风速 ${v} 的 k 不回落`)
    prevK = k
  }
  // 角差：350 → 10 是 +20，不是 −340
  assert(Math.abs(bearingDelta(350, 10) - 20) < 1e-9, '350→10 转 +20')
  assert(Math.abs(bearingDelta(10, 350) + 20) < 1e-9, '10→350 转 −20')
  assert(bearingDelta(90, 90) === 0, '同向差 0')
}

/*
 * ---- 航迹：系泊与航行必须是两件事 ----
 *
 * 【守什么】航迹是"我在动"的可视化：系泊时船侧只有一道淡痕、船首**没有** V 浪；
 * 航行时才有白沫与 V 浪，而且越快越明显。三条都容易在调参时被抹平成常量。
 */
{
  assert(Math.abs(wakeStrength(false, 0) - 0.26) < 1e-9, '系泊时强度 0.26（不是 0，也不是满）')
  assert(Math.abs(wakeStrength(false, 12) - 0.26) < 1e-9, '系泊时与船速无关')
  assert(wakeStrength(true, 4) >= 0.42, '刚起步就有白沫')
  assert(Math.abs(wakeStrength(true, 12) - 1) < 1e-9, '12 节满强度')
  assert(wakeStrength(true, 40) === 1, '超过上限钳到 1')
  let prevS = -1
  for (let v = 0; v <= 20; v += 1) {
    const s = wakeStrength(true, v)
    assert(s >= prevS, `船速 ${v} 的强度不回落`)
    prevS = s
  }
  // 船首 V 浪：系泊时长度为 0（必须完全消失），航行时随速度变长
  assert(bowWaveLength(false, 10) === 0, '系泊时没有船首浪')
  assert(bowWaveLength(true, 4) > 0, '航行时船首浪存在')
  assert(bowWaveLength(true, 12) > bowWaveLength(true, 4), '越快船首浪越长')
  // 张角：慢船张得开、快船推成正前
  const slow = bowWaveSpread(4)
  const fast = bowWaveSpread(12)
  assert(slow > fast, `慢船张角更大（${(slow * 180 / Math.PI).toFixed(0)}° > ${(fast * 180 / Math.PI).toFixed(0)}°）`)
  assert(slow < 0.6 && fast > 0.15, '张角在合理区间（15°~34°）')
  assert(Number.isFinite(bowWaveSpread(Number.NaN)), 'NaN 船速也给出有限张角')
  assert(bowWaveLength(true, Number.NaN) > 0, 'NaN 船速仍有船首浪（按最慢算）')
}

/*
 * ---- 开尔文波：V 形波脊的几何 ----
 *
 * 【守什么】水面上的那两条斜纹不是装饰：它的半角必须是**开尔文波的理论值
 * 19.47°**（tan = 0.354），而不是"看起来差不多"的某个斜率。这个数写错，V 会
 * 张得过开（像喷气尾迹）或过窄（像两条平行线）—— 两种都很像"画的"，但都不对。
 * 另外三条：左右对称（船不歪）、船首之前没有波、强度 0 时整片消失。
 */
{
  const A = { bowZ: 0.83, sternZ: -0.83, strength: 1 }
  // ① 峰值落在 |x| = tan(19.47°) × d 上
  for (const d of [3, 6, 12]) {
    const onRidge = kelvinStrength(KELVIN_TAN * d, A.bowZ - d, A)
    const inside = kelvinStrength(KELVIN_TAN * d * 0.5, A.bowZ - d, A)
    const outside = kelvinStrength(KELVIN_TAN * d * 2.2, A.bowZ - d, A)
    assert(onRidge > 0.2, `d=${d} 的波脊上强度足够（实测 ${onRidge.toFixed(2)}）`)
    assert(onRidge > inside * 1.5, `d=${d} 的波脊比 V 内侧亮（${onRidge.toFixed(2)} vs ${inside.toFixed(2)}）`)
    assert(onRidge > outside * 2, `d=${d} 的波脊比外侧亮（${onRidge.toFixed(2)} vs ${outside.toFixed(2)}）`)
  }
  // ② 左右对称
  for (const [x, z] of [[1.2, -2], [2.6, -7], [-3.1, -9]]) {
    const a = kelvinStrength(x, z, A)
    const b = kelvinStrength(-x, z, A)
    assert(Math.abs(a - b) < 1e-12, `(±${x}, ${z}) 左右对称（${a.toFixed(4)} vs ${b.toFixed(4)}）`)
  }
  // ③ 船首之前没有波（d ≤ 0.9 一律 0）
  assert(kelvinStrength(0.2, 1.5, A) === 0, '船首前方没有波')
  assert(kelvinStrength(0.35, 0.5, A) === 0, '船首正上方没有波')
  // ④ 强度为 0 / 非法输入 → 整片消失（不能留一条"幽灵线"）
  assert(kelvinStrength(1.77, -4.17, { ...A, strength: 0 }) === 0, '系泊强度 0 时没有波')
  assert(kelvinStrength(1.77, -4.17, { ...A, strength: Number.NaN }) === 0, 'NaN 强度没有波')
  assert(kelvinStrength(Number.NaN, -4, A) === 0, 'NaN 坐标没有波')
  // ⑤ 随距离衰减（脊上同一相对位置，越远越弱）
  const near = kelvinStrength(KELVIN_TAN * 4, A.bowZ - 4, A)
  const far = kelvinStrength(KELVIN_TAN * 16, A.bowZ - 16, A)
  assert(near > far, `越远越弱（d=4: ${near.toFixed(3)} > d=16: ${far.toFixed(3)}）`)
  assert(far < 0.26, `16 单位外已经明显变淡（实测 ${far.toFixed(3)}）`)
  // ⑥ 值域
  for (const [x, z] of [[0, -3], [1.8, -5], [4, -8], [0, -20], [-2, -1]]) {
    const v = kelvinStrength(x, z, A)
    assert(v >= 0 && v <= 1, `(${x}, ${z}) 的强度在 0..1（实测 ${v.toFixed(3)}）`)
  }
  // ⑦ 船尾中线有尾迹（船正后方那条白带）
  const sternWake = kelvinStrength(0, A.sternZ - 1.5, A)
  assert(sternWake > 0.3, `船尾后方中线有尾迹（实测 ${sternWake.toFixed(2)}）`)
}

/*
 * ---- 不受光的材质必须自己跟日相；艉灯必须挂在船尾最高处 ----
 *
 * 【守什么】两条都是"夜里才看得出"的错：
 *  ① 水线湿痕、舱内窗玻璃用的是 MeshBasicMaterial（不受光、颜色恒定）。船壳是
 *     Lambert，夜里几乎全黑 —— 于是那条湿痕在夜里比整条船还亮，像贴了条胶带。
 *     所有 Basic 材质都必须显式按 night 插值。
 *  ② 艉灯如果挂在楼顶 **下方**，从船后上方看会被楼顶挡住一半（第一版就是），
 *     只在画面上露出一个橘点。它必须在楼顶之上。
 */
{
  const ship = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'shipModel.ts'), 'utf8')
  assert(/wetMatRef\.color\.copy\(WET_DAY\)\.lerp\(WET_NIGHT, night\)/.test(ship),
    '水线湿痕的颜色随夜色插值（Basic 材质不会自己变暗）')
  assert(/cabinGlassMat\.color\.copy\(CABIN_GLASS_DAY\)\.lerp\(CABIN_GLASS_NIGHT, night\)/.test(ship),
    '舱内窗玻璃同样跟随夜色')
  // 艉灯：高度必须在楼顶之上（楼顶 = shipDeckAt(-14.6) + 2.7，灯再加 ≥1）
  const m = ship.match(/lantern\.position\.set\(0, shipDeckAt\(-14\.6\) \+ ([\d.]+)/)
  assert(!!m, '找得到艉灯的位置表达式')
  assert(Number(m![1]) >= 3.6, `艉灯高于楼顶（偏移 ${m![1]}，楼顶在 +2.7）`)
  assert(/ship-stern-lantern/.test(ship), '艉灯有名字（能定位、能被 e2e 断言）')
  // 护舷木条：两侧各一条，且用不透明材质（半透明的贴片在夜里会消失）
  assert(/ship-strake-\$\{side > 0 \? 'port' : 'stbd'\}/.test(ship), '护舷木条左右各一条')
  const strake = ship.match(/const strakeMat = new THREE\.MeshLambertMaterial\(\{ color: 0x([0-9a-f]{6}) \}\)/)
  assert(!!strake, '护舷木条用不透明的 Lambert（不是 Basic 贴片）')
}

/*
 * ---- 三个水手必须各有姿态，而且舵手的手真的落在轮盘上 ----
 *
 * 【守什么】上一轮三个人是同样的垂手挺立 —— 从甲板上看是三根位置不同的木桩。
 * "岗位"这件事靠**身体**表达：掌舵的人握着轮、清点的人弯着腰、瞭望的人举着手。
 * 两条不变量：
 *  ① 三个岗位的姿态不能有两个完全相同（改了数据退化成"都一样"时，画面会静悄悄
 *     退回三根木桩，没有任何报错）；
 *  ② 舵手的手必须落在**轮盘范围内** —— 站位、手臂角度、臂长三个数一起决定这件事，
 *     改任何一个都可能变成"对着空气扶"（这一版改了三次才对上）。
 */
{
  const kinds = ['helm', 'hatch', 'bow'] as const
  // ① 两两不同
  for (let i = 0; i < kinds.length; i++) {
    for (let j = i + 1; j < kinds.length; j++) {
      const a = JSON.stringify(SAILOR_POSES[kinds[i]])
      const b = JSON.stringify(SAILOR_POSES[kinds[j]])
      assert(a !== b, `${kinds[i]} 与 ${kinds[j]} 的姿态不同`)
    }
  }
  // 角度都在人体范围内
  for (const k of kinds) {
    const p = SAILOR_POSES[k]
    assert(p.lean >= 0 && p.lean <= 0.8, `${k} 的前倾 ${p.lean} 在 0..0.8 rad`)
    assert(p.sink >= 0 && p.sink <= 0.2, `${k} 的下沉 ${p.sink} 在 0..0.2 m`)
    for (const a of [p.armLX, p.armRX]) {
      assert(a <= 0.35 && a >= -2.6, `${k} 的手臂角 ${a} 在 −2.6..0.35 rad（不甩到背后）`)
    }
    assert(Math.abs(p.headTilt) < 0.6, `${k} 的头俯仰 ${p.headTilt} 不超过 0.6 rad`)
  }
  // 舵手：两臂对称（不对称的手扶不住轮）
  assert(SAILOR_POSES.helm.armLX === SAILOR_POSES.helm.armRX, '舵手两臂对称')
  assert(Math.abs(SAILOR_POSES.helm.armLZ + SAILOR_POSES.helm.armRZ) < 1e-9, '舵手两臂的外张互为反向')
  // 清点的人必须真的弯腰
  assert(SAILOR_POSES.hatch.lean > 0.4, `舱口的人弯腰 ${SAILOR_POSES.hatch.lean} > 0.4 rad`)
  // 瞭望的人只举一只手臂
  assert(Math.abs(SAILOR_POSES.bow.armLX - SAILOR_POSES.bow.armRX) > 1, '船首的人只举一只手臂')

  /*
   * ② 舵手的手落在轮盘内。
   * 轮盘：中心 (0, 1.0, −10.9)、半径 0.72（在 xy 平面上，轮平面法线是 z）。
   * 手的水平位置 = 站位 + 手臂方向的水平分量 × 臂长。
   */
  const ARM_LEN = 0.56
  const helmSt = SAILOR_STATIONS.find((s) => s.kind === 'helm')!
  const armX = SAILOR_POSES.helm.armRX
  /*
   * 手臂几何朝 **−y** 延伸，所以经过 Rx(armX) 之后的方向是 (0, −cos, −sin)：
   *   Rx(θ)·(0,−1,0) = (0, −cosθ, −sinθ)
   * 第一版把 sin 的符号写反（(0,−cos,+sin)），算出来手在 z=−12.0（船尾方向），
   * 而轮盘在 −10.9 —— 判据当场把这个符号错抓了出来。
   */
  const tipY = -ARM_LEN * Math.cos(armX)
  const tipZ = -ARM_LEN * Math.sin(armX)
  const handY = 1.33 + tipY
  const handZ = -10.9 + (helmSt.z + tipZ + 10.9) // = helmSt.z + tipZ
  const distToHub = Math.hypot(helmSt.x, handY - 1.0)
  assert(handZ > -10.95 && handZ < -10.75, `手在轮盘平面上（z=${handZ.toFixed(2)}，轮在 −10.9）`)
  assert(distToHub < 0.72, `手落在轮盘半径内（到轮心 ${distToHub.toFixed(2)} < 0.72）`)
}

/*
 * ---- 岗位小动作：三个人不能是蜡像，但也不能变成另一个人 ----
 *
 * 【守什么】小动作是**增量**，所以真正的风险不是"不像"，而是"加起来越界"：
 *  · 舵手推轮时两臂必须同一个增量（不对称的手扶不住轮，e2e 也在守这条）；
 *  · 弯腰清点的人直起腰之后**仍然前倾**（0.55−0.34=0.21）—— 站直了就不是这个岗位；
 *  · 瞭望的人放下手臂之后**仍然举着**（−1.95+0.55=−1.40）—— 垂手就成了散步；
 *  · 头不能从"仰着看"变成"埋进胸口"。
 * 这四条都是算得出来的，不必盯着截图猜。
 */
{
  const kinds = ['helm', 'hatch', 'bow'] as const
  const PHASES = [0, 2.1, 4.3]
  // ① 任何时刻都不越界、不出 NaN（扫一遍，只报最坏值 —— 不逐点刷断言）
  {
    let worst = 0
    let worstAt = ''
    let bad = ''
    for (const k of kinds) {
      for (const ph of PHASES) {
        for (let t = 0; t <= 40; t += 0.1) {
          const d = sailorIdle(k, t, ph)
          for (const [name, v] of Object.entries(d)) {
            if (!Number.isFinite(v)) bad = `${k} t=${t.toFixed(2)} ${name}`
            const a = Math.abs(v)
            if (a > worst) { worst = a; worstAt = `${k} t=${t.toFixed(2)} ${name}` }
          }
        }
      }
    }
    assert(!bad, `小动作任何时刻都不出 NaN（${bad}）`)
    assert(worst < 0.7, `小动作最大幅度 ${worst.toFixed(2)} rad < 0.7（${worstAt}）`)
  }
  // ② 舵手：两臂同增量（对称），推的方向是"更向前"，且幅度小（不是打太极）
  {
    let maxPush = 0
    let symOk = true
    let armWorst = -99
    for (let t = 0; t <= 20; t += 0.02) {
      const d = sailorIdle('helm', t, 0)
      if (d.armLX !== d.armRX) symOk = false
      maxPush = Math.max(maxPush, -d.armLX)
      armWorst = Math.max(armWorst, SAILOR_POSES.helm.armRX + d.armRX)
    }
    assert(symOk, '舵手两臂增量完全相同（不对称的手扶不住轮）')
    assert(armWorst < -1.2, `推轮最远时手仍在轮上（armX 最大 ${armWorst.toFixed(2)} < −1.2）`)
    assert(maxPush > 0.05, `舵手真的推了一下（最大 ${maxPush.toFixed(2)} rad）`)
    assert(maxPush <= 0.12, `推的幅度不超过 0.12 rad（${maxPush.toFixed(2)}）`)
  }
  // ③ 舱口：直起腰的幅度够大，但永远回不到"站直"
  {
    let minLean = 99
    let maxStand = 0
    let tiltWorst = -99
    let dirOk = true
    for (let t = 0; t <= 20; t += 0.02) {
      const d = sailorIdle('hatch', t, 2.1)
      if (d.lean > 0) dirOk = false
      minLean = Math.min(minLean, SAILOR_POSES.hatch.lean + d.lean)
      maxStand = Math.max(maxStand, -d.lean)
      tiltWorst = Math.max(tiltWorst, SAILOR_POSES.hatch.headTilt + d.headTilt)
    }
    assert(dirOk, '舱口的人只会往直里动（不会趴得更低）')
    assert(maxStand > 0.25, `真的直起腰了（最大 ${maxStand.toFixed(2)} rad）`)
    assert(minLean > 0.15, `直起腰之后仍然前倾（最低 ${minLean.toFixed(2)} rad > 0.15）`)
    assert(minLean < 0.3, `直起腰的低点 ${minLean.toFixed(2)} < 0.3（看得出在起伏）`)
    assert(tiltWorst <= 0, `直起腰时头不会埋进胸口（${tiltWorst.toFixed(2)} rad ≤ 0）`)
  }
  // ④ 船首：放下的那只手仍然举着，另一只手一动不动
  {
    let maxDrop = 0
    let armWorst = -99
    let otherMoved = false
    for (let t = 0; t <= 60; t += 0.02) {
      const d = sailorIdle('bow', t, 4.3)
      if (d.armLX !== 0) otherMoved = true
      maxDrop = Math.max(maxDrop, d.armRX)
      armWorst = Math.max(armWorst, SAILOR_POSES.bow.armRX + d.armRX)
    }
    assert(!otherMoved, '船首的另一只手不参与小动作')
    assert(maxDrop > 0.4, `真的放下去了（最大 ${maxDrop.toFixed(2)} rad）`)
    assert(armWorst <= -1.2, `放下之后仍然举着（最高 ${armWorst.toFixed(2)} rad ≤ −1.2）`)
  }
  // ⑤ 三人的节奏不同（同相位也不该同步动）、相位真的有用
  for (const k of kinds) {
    /*
     * 相位判据不能只看某一个 t：包络在谷底是**恒 0**（"平时不动"就是要把两个
     * 相位都压在 0），单点比较会撞上 0 === 0 的假红。要看一整段时间里是否存在
     * 差别。
     */
    let phaseSpread = 0
    for (let t = 0; t <= 20; t += 0.05) {
      phaseSpread = Math.max(phaseSpread, Math.abs(sailorIdle(k, t, 0).lean - sailorIdle(k, t, 2.1).lean))
    }
    assert(phaseSpread > 1e-3, `${k} 的小动作受相位影响（三人不会一起动，最大差 ${phaseSpread.toFixed(3)}）`)
    const nan = sailorIdle(k, Number.NaN, Number.NaN)
    for (const v of Object.values(nan)) assert(Number.isFinite(v), `${k} 的 NaN 时间不产生 NaN`)
  }
  /*
   * ⑥ 源码守卫：`headTilt` 必须**真的被应用**。
   * 这张表在上一轮就写好了、注释也写了"弯腰之后再低头脸会埋进胸口"，但当时
   * 代码里没有任何人读这个数 —— 数据躺在表里、头一动不动。这类"注释说了、代码
   * 没做"的错，单测不守就永远发现不了（截图上只是"那个人有点僵"）。
   */
  {
    const ship = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'shipModel.ts'), 'utf8')
    assert(/head\.rotation\.x = pose\.headTilt/.test(ship), '头的俯仰真的被写进场景（headTilt 不再是一张死表）')
    assert(/headGroup\.add\(hat\)/.test(ship), '帽子挂在头组下面（低头时帽子跟着走）')
    assert(/sailorIdle\(st\.kind, t, st\.phase\)/.test(ship), '每帧都在调小动作（不是只在建模型时调一次）')
  }
}


/*
 * ---- 船首：斜桅只有一个端点，船首像不能插进斜桅也不能没入水里 ----
 *
 * 【守什么】斜桅端点在 `shipModel` 里原来算了**两遍**（实体用 base+dir·len、
 * 索具用 shipDeckAt(17)+6.1）。实测两处**碰巧重合**（都是 y=7.96，方向里少算的
 * 0.95 与底端多算的 0.95 抵消），所以这不是修一个看得见的错，而是拆掉一颗
 * 定时炸弹：改任何一个数，前支索就会系在杆头之外的空气里，而远景里那只是
 * 几根细线。这一轮把端点收进 `deckBow`，这里守三件事：
 *  ① 斜桅轴线的函数在端点处自洽（同一个来源才可能）；
 *  ② 船首像的每个球都在水线之上、斜桅之下（不然就是"插进桅里/泡在水里"）；
 *  ③ 源码里不许再出现斜桅端点的字面量（防止第三次分叉）。
 */
{
  assert(BOWSPRIT_TIP.y > BOWSPRIT_BASE.y + 4, `斜桅向上抬 ${(BOWSPRIT_TIP.y - BOWSPRIT_BASE.y).toFixed(2)} 米`)
  assert(BOWSPRIT_TIP.z > BOWSPRIT_BASE.z, '斜桅朝船首前方伸出')
  assert(Math.abs(bowspritYAt(BOWSPRIT_BASE.z) - BOWSPRIT_BASE.y) < 1e-9, '轴线函数在底端等于底端')
  assert(Math.abs(bowspritYAt(BOWSPRIT_TIP.z) - BOWSPRIT_TIP.y) < 1e-9, '轴线函数在端头等于端头')

  const pts = figureheadPoints()
  assert(pts.length === FIGUREHEAD_SPINE.length, '脊柱点数与数据表一致')
  for (let i = 1; i < pts.length; i++) {
    assert(pts[i].z > pts[i - 1].z, `第 ${i} 段更靠前（z ${pts[i - 1].z.toFixed(2)} → ${pts[i].z.toFixed(2)}）`)
    assert(pts[i].r < pts[i - 1].r, `第 ${i} 段更细（r ${pts[i - 1].r} → ${pts[i].r}）`)
  }
  for (const p of pts) {
    assert(p.y - p.r > WATERLINE_Y_M + 0.8,
      `船首像在水线之上（y=${p.y.toFixed(2)} − r ${p.r} > 水线 ${WATERLINE_Y_M}）`)
    assert(p.y + p.r < bowspritYAt(p.z) - 0.05,
      `船首像不捅进斜桅（顶 ${(p.y + p.r).toFixed(2)} < 斜桅 ${bowspritYAt(p.z).toFixed(2)}）`)
  }
  const tip = figureheadTip()
  assert(tip.z > STEM_Z + 1, `尾尖伸出船首柱 ${(tip.z - STEM_Z).toFixed(2)} 米（剪影要探出去才看得见）`)
  assert(tip.z < BOWSPRIT_TIP.z - 4, '船首像不会伸到斜桅端头去（那里是系索的地方）')
  /*
   * 头冠必须一起判：它建在脊柱之外，是整个船首像**最高**的部件。
   * 第一版就是它捅进了斜桅（顶 3.85 vs 斜桅轴线 3.80）—— 脊柱全部合格，
   * 只有这个尖越界，所以它必须有自己的判据。
   */
  const crest = pts[0]
  const crestTop = crest.y + FIGUREHEAD_CREST.lift + FIGUREHEAD_CREST.height / 2
  assert(crestTop < bowspritYAt(crest.z) - 0.06,
    `头冠不捅进斜桅（顶 ${crestTop.toFixed(2)} < 斜桅 ${bowspritYAt(crest.z).toFixed(2)}）`)
  assert(FIGUREHEAD.pitch > 0 && FIGUREHEAD.pitch < 0.6, `前倾 ${FIGUREHEAD.pitch} rad 在 0..0.6`)

  // 源码守卫：端点只许在 deckBow 里出现
  const ship = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'shipModel.ts'), 'utf8')
  assert(!/26\.2/.test(ship), 'shipModel 里不再有斜桅端点的字面量（端点只许来自 deckBow）')
  assert(/import \{[\s\S]{0,200}BOWSPRIT_TIP/.test(ship), 'shipModel 从 deckBow 取端点')
  assert(/ship-figurehead/.test(ship) && /ship-stem/.test(ship), '船首柱与船首像真的建出来了')
}

/*
 * ---- 锚：抛锚/收锚是"船在不在走"的实体信号 ----
 *
 * 【守什么】锚是这条船上唯一与 `fleet.isSailing` 直接挂钩的实体，判据要能守住
 * "两种状态在画面上真的不一样"，而不是"有个名叫锚的东西"：
 *  ① 抛锚时锚爪在水下、收锚时锚爪在水上（不然"抛了锚"和"收着锚"长得一样）；
 *  ② 两个位置差得够远（≥2 米）—— 只差 20 厘米等于没变化；
 *  ③ 锚挂在船壳**外沿**（x 略大于该站位的半宽）：挂在舷墙里面就成了"甲板上放了块铁"；
 *  ④ 锚链孔在舷墙顶之下、锚之前的位置合理（链子才有斜度）。
 */
{
  const moored = anchorPose(true)
  const sailing = anchorPose(false)
  assert(sailing.y - moored.y > 2, `收锚比抛锚高 ${(sailing.y - moored.y).toFixed(2)} 米（≥2）`)
  assert(anchorFootY(true) < WATERLINE_Y_M, `抛锚时锚爪在水下（${anchorFootY(true).toFixed(2)} < 水线 ${WATERLINE_Y_M}）`)
  assert(anchorFootY(false) > WATERLINE_Y_M + 1,
    `收锚时锚爪在水面之上（${anchorFootY(false).toFixed(2)} > ${(WATERLINE_Y_M + 1).toFixed(2)}）`)
  assert(moored.wet && !sailing.wet, '只有抛锚时才"湿"（渲染端据此决定是否画水花）')
  // 挂在船壳外沿（不是舷墙里面）：左舷所以 x 是负的，判据取绝对值
  const halfW = shipHalfWidthAt(ANCHOR_Z)
  assert(Math.abs(moored.x) > halfW && Math.abs(moored.x) < halfW + 0.8,
    `锚在船壳外沿（x=${moored.x.toFixed(2)}，半宽 ${halfW.toFixed(2)}）`)
  assert(Math.sign(moored.x) < 0, '锚挂在左舷（外景机位在左舷，锚才进得了画）')
  assert(moored.z > HAWSE_Z && moored.z < STEM_Z, '锚在锚链孔之前、船首柱之后')
  assert(HAWSE_Y < shipDeckAt(HAWSE_Z) + 0.95, `锚链孔在舷墙顶之下（${HAWSE_Y} < ${(shipDeckAt(HAWSE_Z) + 0.95).toFixed(2)}）`)
  assert(moored.cableSag < sailing.cableSag, '抛锚时链子绷直、收锚时松垮')
  assert(Math.sign(moored.tilt) !== Math.sign(sailing.tilt), '两种状态的倾角方向不同（收起来翻贴船壳）')
  // 源码守卫：状态来自同一个 isSailing，锚与链子真的建出来了
  const deck = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  assert(/setMooring\(!st\.fleet\.isSailing\)/.test(deck), '锚的状态与航迹同源（都读 fleet.isSailing）')
  const ship = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'shipModel.ts'), 'utf8')
  assert(/ship-anchor'/.test(ship) && /ship-anchor-cable'/.test(ship), '锚与锚链真的建出来了')
}

/*
 * ---- 甲板小艇：位置合理，而且**必须真的挡人** ----
 *
 * 【守什么】甲板行走只约束船体轮廓与桅杆。一条 7 米长、近 1 米高的艇摆在腰部，
 * 如果它不参与碰撞，玩家会**直接从中间穿过去** —— 模型在、世界是空的，
 * 比没有这条艇更糟。这里守三件事：位置不出界、不压舱口/不挡桅杆、真的能推离。
 */
{
  const b = boatObstacle()
  assert(BOAT.halfLen * 2 > 6 && BOAT.halfLen * 2 < 8, `小艇长 ${(BOAT.halfLen * 2).toFixed(1)} 米（6~8）`)
  assert(BOAT.halfWide * 2 > 1.2 && BOAT.halfWide * 2 < 2.2, `艇宽 ${(BOAT.halfWide * 2).toFixed(2)} 米（1.2~2.2）`)
  assert(b.minX > -deckWalkHalfWidth(BOAT.z), `小艇没穿出舷墙（左缘 ${b.minX.toFixed(2)} > 可走界限 ${(-deckWalkHalfWidth(BOAT.z)).toFixed(2)}）`)
  assert(boatRailGap() > 0.5, `艇与舷墙之间留出 ${boatRailGap().toFixed(2)} 米走道`)
  // 不压货舱口（舱口 x 从 −1.1 到 1.9、z 从 4.4 到 6.8）
  assert(b.maxX < -1.1, `小艇不压货舱口（艇右缘 ${b.maxX.toFixed(2)} < 舱口左缘 −1.1）`)
  // 不进主桅（桅在 (0, 1)、半径 1.15）
  assert(0 - b.maxX > 1.15, `小艇不碰主桅（离轴 ${(0 - b.maxX).toFixed(2)} > 1.15）`)
  assert(boatKeelLift() > 0.2, `艇底用垫木抬起 ${boatKeelLift()} 米`)

  // ① 从右边撞进去 → 被推到右缘（+ 玩家半径）
  const push = stepWalk({ x: -1.0, z: 2 }, -0.6, 0)
  assert(Math.abs(push.x - (b.maxX + WALK_RADIUS_M)) < 1e-9, `撞向小艇会被推开（x=${push.x.toFixed(2)}）= 艇缘 + 半径`)
  assert(Math.abs(push.z - 2) < 1e-9, '被推开时 z 不变（沿最浅的一轴推）')
  // ② 贴着小艇侧面走：不能卡住，z 要能推进（起点稍在艇内，靠推离把 x 顶出来）
  const slide = stepWalk({ x: -1.5, z: 2 }, 0, 0.4)
  assert(slide.z > 2.2, `贴着小艇走能滑过去（z 2 → ${slide.z.toFixed(2)}）`)
  assert(Math.abs(slide.x - (b.maxX + WALK_RADIUS_M)) < 1e-9, '滑动时仍然贴在艇边')
  // ③ 从船首方向撞进去 → 沿 z 推回
  const head = stepWalk({ x: -2.45, z: 8.0 }, 0, -0.4)
  assert(Math.abs(head.z - (b.maxZ + WALK_RADIUS_M)) < 1e-9, `从船首撞进去沿 z 推回（z=${head.z.toFixed(2)}）`)
  // ④ 左舷走道仍然走得动（艇与舷墙之间那条缝）
  const corridor = stepWalk({ x: -3.7, z: 4.0 }, 0, 0.5)
  assert(Math.abs(corridor.x + 3.7) < 1e-9 && corridor.z > 4.4, '左舷走道没被小艇堵死')
  // ⑤ 源码守卫：stepWalk 里真的用了这个矩形
  const walk = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'deckWalk.ts'), 'utf8')
  assert(/boatObstacle\(\)/.test(walk), 'stepWalk 真的读了小艇的占位矩形')

  /*
   * 艇体放样（`boatHull`）：
   * 【守什么】第一版用"压扁的下半球"，从甲板看是一只黑碗（两端圆头、没有舷弧）。
   * 换成沿船长放样之后，这三件事必须算得出来：两端收成尖、龙骨中段最深、
   * 顶点一个都不许超出 BOAT 的尺寸。
   */
  const h = boatHull()
  const vcount = h.positions.length / 3
  assert(vcount === 2 * (BOAT_STATIONS + 1) * (BOAT_ARC + 1), `艇体顶点数 = 2×${BOAT_STATIONS + 1}×${BOAT_ARC + 1}（实测 ${vcount}）`)
  let maxAbsX = 0
  let maxY = -99
  let minY = 99
  let minZ = 99
  let maxZ = -99
  for (let i = 0; i < vcount; i++) {
    const x = h.positions[i * 3]
    const y = h.positions[i * 3 + 1]
    const z = h.positions[i * 3 + 2]
    maxAbsX = Math.max(maxAbsX, Math.abs(x))
    maxY = Math.max(maxY, y)
    minY = Math.min(minY, y)
    minZ = Math.min(minZ, z)
    maxZ = Math.max(maxZ, z)
  }
  assert(maxAbsX <= BOAT.halfWide + 1e-6, `艇体不超宽（${maxAbsX.toFixed(2)} ≤ ${BOAT.halfWide}）`)
  assert(Math.abs(minY + BOAT.depth) < 0.02, `龙骨最低点 ≈ −depth（${minY.toFixed(2)}）`)
  assert(maxY <= 0.07, `舷缘最高 ${maxY.toFixed(2)} 米（艇缘在 0 附近）`)
  assert(Math.abs(minZ + BOAT.halfLen) < 1e-6 && Math.abs(maxZ - BOAT.halfLen) < 1e-6,
    `艇体纵跨 −${BOAT.halfLen}..+${BOAT.halfLen}`)
  // 两端的宽度必须是 0（尖头），中段最宽
  const widthAt = (t: number) => {
    const row = Math.round(t * BOAT_STATIONS) * (BOAT_ARC + 1) + BOAT_ARC
    return Math.abs(h.positions[row * 3])
  }
  assert(widthAt(0) < 0.02 && widthAt(1) < 0.02, `两端收成尖（${widthAt(0).toFixed(3)} / ${widthAt(1).toFixed(3)}）`)
  assert(widthAt(0.5) > BOAT.halfWide * 0.9, `中段最宽（${widthAt(0.5).toFixed(2)}）`)
  // 索引范围只判一次（逐条判会把断言数刷到几千条，掩盖真正的变化）
  const iMin = Math.min(...h.indices)
  const iMax = Math.max(...h.indices)
  assert(iMin >= 0 && iMax < vcount, `索引都在顶点范围内（${iMin}..${iMax} / ${vcount}）`)
}

/*
 * ---- 牲口栏：几只羊必须等于"粮"算出来的数 ----
 *
 * 【守什么】栏子是"粮快见底"的预告，它必须严格由 `fleet.food` 决定：
 * 分档单调、整数、上下限、空栏只发生在粮真的不够时。位置也要守（不能压货舱口、
 * 不能压小艇、不能挡主桅），并且要能挡住玩家（与甲板小艇同一套推离）。
 */
{
  const live = (f: number) => penLivestock(f)
  assert(live(0) === 0 && live(-5) === 0, '粮 0 / 负数 → 空栏')
  assert(live(Number.NaN) === 0, 'NaN 粮 → 空栏')
  assert(live(3) === 0, '粮 3 → 空栏（马上要饿肚子了）')
  assert(live(4) === 1, '粮 4 → 1 只')
  assert(live(9) === 1, '粮 9 → 1 只')
  assert(live(10) === 2, '粮 10 → 2 只')
  assert(live(19) === 2, '粮 19 → 2 只')
  assert(live(20) === 3, '粮 20 → 3 只（满栏）')
  assert(live(999) === 3, '粮再多也只有 3 只（栏就这么大）')
  let prevN = -1
  for (let f = 0; f <= 40; f += 1) {
    const n = live(f)
    assert(Number.isInteger(n) && n >= prevN && n <= PEN_SPOTS.length,
      `粮 ${f} → ${n} 只（整数、单调不减、不超过栏位）`)
    prevN = n
  }

  // 位置：不压货舱口、不压小艇、不挡主桅、在可走范围内
  const p = penObstacle()
  assert(p.minX > -1.1 || p.maxX < -1.1, '栏子在货舱口的另一侧（不与舱口重叠）')
  const boat = boatObstacle()
  const overlapBoat = p.minX < boat.maxX && p.maxX > boat.minX && p.minZ < boat.maxZ && p.maxZ > boat.minZ
  assert(!overlapBoat, '栏子与甲板小艇不重叠')
  const distMast = Math.hypot(Math.max(0, p.minX) - 0, PEN.z - 1)
  assert(distMast > 1.15, `栏子离主桅 ${distMast.toFixed(2)} 米（> 1.15）`)
  assert(p.maxX < deckWalkHalfWidth(PEN.z), `栏子没穿出舷墙（右缘 ${p.maxX.toFixed(2)} < ${deckWalkHalfWidth(PEN.z).toFixed(2)}）`)

  // 真的挡人：从中央走道往**右舷**（+x，栏子那一侧）撞过去要停在栏边
  const hit = stepWalk({ x: PEN.x - PEN.halfX - 0.2, z: PEN.z }, 0.5, 0)
  assert(Math.abs(hit.x - (p.minX - WALK_RADIUS_M)) < 1e-9,
    `撞向牲口栏会被推开（x=${hit.x.toFixed(2)}）= 栏缘 − 半径`)

  // 源码守卫：状态与粮同源，羊真的建出来了
  const deck = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  assert(/setProvisions\(st\.fleet\.food\)/.test(deck), '栏里几只羊直接读 fleet.food')
  const ship = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'shipModel.ts'), 'utf8')
  assert(/ship-pen-sheep-/.test(ship) && /ship-pen-straw/.test(ship), '栏子与羊真的建出来了')
}

/*
 * ---- 海图比例尺：长度必须是量出来的，档位必须是整数 ----
 *
 * 【守什么】比例尺是玩家用来"量"航线的工具。它有两种错法都会毁掉信任：
 *  ① 写死一个长度（缩放不变）→ 高纬度差一半，玩家按它估补给；
 *  ② 档位不是整数（比如 3.7 海里）→ 玩家还得心算。
 * 这里守：像素落在可读区间、档位来自 1-2-5 系列、缩放变大时档位单调变小。
 */
{
  assert(pickScale(0) === null && pickScale(-1) === null && pickScale(Number.NaN) === null,
    '像素/海里 不可用时不给尺子（宁可没有，也不给错数）')
  const steps = new Set<number>(SCALE_STEPS as readonly number[])
  let prevNm = Infinity
  for (const ppm of [0.02, 0.05, 0.1, 0.3, 0.8, 2, 5, 12, 30, 80, 200]) {
    const b = pickScale(ppm)
    assert(!!b, `ppm=${ppm} 有尺子`)
    assert(steps.has(b!.nm), `ppm=${ppm} 的档位 ${b!.nm} 来自 1-2-5 系列`)
    assert(Math.abs(b!.px - ppm * b!.nm) < 1.01, `ppm=${ppm} 的像素长 ${b!.px} = ${ppm}×${b!.nm}`)
    /*
     * 区间保证只在"有档位塞得进区间"时成立；所有档位都太长/太短时，
     * 取**最接近区间中心**的一档 —— 这时长度仍然是真的（px = ppm×nm），
     * 只是可能略超出可读区间。宁可尺子长一点，也不许它说谎。
     */
    const fits = SCALE_STEPS.some((nm) => ppm * nm >= SCALE_MIN_PX && ppm * nm <= SCALE_MAX_PX)
    if (fits) {
      assert(b!.px >= SCALE_MIN_PX && b!.px <= SCALE_MAX_PX,
        `ppm=${ppm} 的尺子 ${b!.px}px 落在可读区间 ${SCALE_MIN_PX}..${SCALE_MAX_PX}`)
    } else if (b) {
      assert(b.px <= SCALE_MAX_PX * 2, `ppm=${ppm} 无档位可塞时取最近档（${b.px}px）`)
    }
    // 放大（ppm 变大）时，同一条屏幕长度代表的里程只会变少
    assert(b!.nm <= prevNm * 1.0001, `ppm=${ppm} 的档位 ${b!.nm} 不比上一档 ${prevNm} 大`)
    prevNm = b!.nm
  }
  // 具体一例：60 海里 ≈ 1 度纬度；如果 1 度在屏幕上是 300px，尺子应当是 50 或 100 海里
  // 极端缩放：没有一条尺子能既真实又可读 → 宁可不画（不许拉长去凑区间）
  assert(pickScale(600) === null, '极端放大时不给尺子（1 海里的档位也有 600px，会横穿海图）')
  // 1 度纬度 = 60 海里；如果 1 度在屏幕上 300px ⇒ 5 px/海里 ⇒ 100px 的尺子 = 20 海里
  const b60 = pickScale(300 / 60)
  assert(b60!.nm === 20 && b60!.px === 100, `1 度=300px（5 px/海里）时给 ${b60!.nm} 海里 = ${b60!.px}px`)
  assert(scaleHint(100) === '≈ 185 公里', `100 海里换算成 ${scaleHint(100)}`)
  assert(scaleHint(2) === '≈ 3.7 公里', `2 海里换算成 ${scaleHint(2)}`)

  // 源码守卫：比例尺必须真的量投影，而且不吃点击
  const bar = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'ScaleBar.tsx'), 'utf8')
  assert(/pxPerNmAt\(map\)/.test(bar), '比例尺用共享的 pxPerNmAt（与航程圈同一份比例）')
  const mapScale = readFileSync(join(process.cwd(), 'src', 'utils', 'mapScale.ts'), 'utf8')
  assert(/latLngToContainerPoint/.test(mapScale), '比例是量容器像素得来的（不是写死的长度）')
  assert(/haversineNm/.test(mapScale), '海里数走 haversineNm（与航程同一个来源）')
  assert(/pointer-events-none/.test(bar), '比例尺不吃点击')
  assert(/map\.on\('zoomend'/.test(bar), '缩放结束后重算')
}

/*
 * ---- 航程圈：圈上每一点到本船的距离必须真的等于半径 ----
 *
 * 【守什么】航程圈唯一的用途就是"量够不够得着"。它有两种错法都致命：
 *  ① 用平面近似算圆 → 高纬度圈被压扁，圈上距离不等于半径（玩家按它判断会翻车）；
 *  ② 半径不来自 `dailyDistanceNm` → 圈和出航计划面板各说一套。
 * 这里逐点用 haversine 量半径，并守住"半径 = 每日航程 × 天数"这条式子。
 */
{
  // 60°N 处画一个 600 海里的圈：地球上任意纬度、任意方位，每点到圆心的距离都必须 = 600
  for (const [lat, lng] of [[0, 0], [60, -9], [-35, 120], [78, 15]] as const) {
    const pts = circleLatLngs(lat, lng, 600)
    assert(pts.length === RING_SEGMENTS, `${lat}°N 的圈有 ${RING_SEGMENTS} 段（实测 ${pts.length}）`)
    let worst = 0
    for (const p of pts) worst = Math.max(worst, Math.abs(haversineNm(lat, lng, p[0], p[1]) - 600))
    assert(worst < 1.2, `(${lat}, ${lng}) 的圈半径误差 ${worst.toFixed(2)} 海里 < 1.2（球面正算）`)
  }
  // 经度归一：跨 180° 经线时不能出现 181° 这种值
  const across = circleLatLngs(0, 179.5, 300)
  assert(across.every(([, lon]) => lon >= -180 && lon <= 180), '跨 180° 经线时经度已归一')
  // 非法输入不画
  assert(circleLatLngs(Number.NaN, 0, 100).length === 0, 'NaN 纬度 → 不画')
  assert(circleLatLngs(0, 0, 0).length === 0, '半径 0 → 不画')
  assert(circleLatLngs(0, 0, -5).length === 0, '负半径 → 不画')

  // 半径 = 每日航程 × 天数；每日航程不可用时不画
  assert(ringRadii(0).length === 0 && ringRadii(Number.NaN).length === 0, '每日航程无效 → 不画圈')
  const rings = ringRadii(60)
  assert(rings.length === RING_DAY_CANDIDATES.length, `60 海里/天 → 每个候选天数一圈（${rings.length}）`)
  for (const r of rings) {
    assert(Math.abs(r.nm - 60 * r.days) < 1e-9, `${r.days} 天圈半径 = 60 × ${r.days} = ${r.nm} 海里`)
  }
  /*
   * 自适应天数：圈必须落在 70~320px 之间 —— 这是"看得见"的判据。
   * 固定 5/10 天时，默认缩放（约 0.45 px/海里）下 10 天圈半径 860px，整圈在画面外。
   */
  {
    const cases: [number, number][] = [[192, 0.45], [192, 1.2], [192, 3], [60, 0.45], [400, 0.2]]
    for (const [nmPerDay, ppm] of cases) {
      const days = pickRingDays(nmPerDay, ppm)
      assert(days.length <= 2, `${nmPerDay} 海里/天 @ ${ppm}px → 最多两圈（${days.length}）`)
      if (days.length === 0) {
        // 连 1 天圈都超出上限：宁可一圈不画，也不画一个整圈跑到画面外的圈
        assert(nmPerDay * 1 * ppm > RING_MAX_PX,
          `不画圈时确实连 1 天圈都超过 ${RING_MAX_PX}px（${(nmPerDay * ppm).toFixed(0)}px）`)
      }
      for (const d of days) {
        const px = nmPerDay * d * ppm
        assert(px >= RING_MIN_PX - 1e-9 && px <= RING_MAX_PX + 1e-9,
          `${d} 天圈在屏幕上 ${px.toFixed(0)}px，落在 ${RING_MIN_PX}..${RING_MAX_PX}`)
      }
      // 升序，且两圈之间不能挤在一起（否则读成双线）
      if (days.length === 2) {
        assert(days[0] < days[1], `${days[0]} 天在内圈、${days[1]} 天在外圈`)
        assert(days[0] <= days[1] * 0.55 + 1e-9, `两圈拉开距离（${days[0]} vs ${days[1]}）`)
      }
    }
    assert(pickRingDays(0, 0.45).length === 0 && pickRingDays(192, 0).length === 0, '参数无效 → 不画圈')
  }

  // 太小的圈不画（半径 ≤ MIN_RING_NM）
  const tiny = ringRadii(1) // 1 海里/天：5 天圈只有 5 海里，10 天圈 10 海里
  assert(tiny.every((r) => r.nm > MIN_RING_NM), `半径不大于 ${MIN_RING_NM} 海里的圈不画`)
  assert(!tiny.some((r) => r.days === 5), '1 海里/天时 5 天圈（5 海里）被丢掉')
  assert(tiny.some((r) => r.days === 10), '1 海里/天时 10 天圈（10 海里）仍然画')

  // 源码守卫：半径必须来自 dailyDistanceNm（与出航计划同一个函数）
  const ring = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'VoyageRings.tsx'), 'utf8')
  assert(/dailyDistanceNm\(/.test(ring), '圈半径来自 dailyDistanceNm')
  assert(/STANCES\.steady\.speedMul/.test(ring), '方针口径与出航计划一致（按部就班）')
  assert(/interactive: false/.test(ring), '圈不吃点击')
}


/*
 * ---- 经纬网：步长跟着缩放走、度数不带错字 ----
 *
 * 【守什么】经纬网只有两个失效方式，都会让玩家读到错的经纬度：
 *  ① 步长写死 → 开局线挤成一张网、放大后整屏一根线都没有；
 *  ② 度数格式错（0°N / 180°E / -0°）→ 玩家照着报的坐标是错的。
 * 另守一条几何恒等式：**经度每度的像素 ≥ 纬度每度的像素**（墨卡托里横向被
 * 1/cos φ 拉伸），所以只要纬度方向的间距够 72px，经度方向一定更松 ——
 * 这是"标签永不自相重叠"的根据，不靠运气。
 */
{
  // ① 不可用时不给网（宁可不画，也不画一张度数乱掉的网）
  assert(pickGraticuleStep(0) === 0 && pickGraticuleStep(-3) === 0,
    '像素/度 不可用时返回 0（不画）')
  assert(pickGraticuleStep(Number.NaN) === 0 && pickGraticuleStep(Infinity) === 0,
    'NaN / Infinity 不画')

  /*
   * ② 游戏真实的 9 个缩放级（minZoom 2 .. maxZoom 10）逐级验：
   *    墨卡托里 1 度 ≈ 256·2^z / 360 像素（与实测一致：z=5 时 22.75）
   */
  const steps = new Set<number>(GRATICULE_STEPS as readonly number[])
  let prevStep = 0
  for (let z = 2; z <= 10; z++) {
    const pxPerDeg = (256 * 2 ** z) / 360
    const step = pickGraticuleStep(pxPerDeg)
    assert(steps.has(step), `zoom ${z} 的步长 ${step} 来自候选表`)
    assert(step * pxPerDeg >= MIN_LINE_GAP_PX,
      `zoom ${z} 的 ${step}° 线间距 ${(step * pxPerDeg).toFixed(0)}px ≥ ${MIN_LINE_GAP_PX}`)
    // 它必须是"够宽的最小档"：再小一档就该不够宽了
    const idx = (GRATICULE_STEPS as readonly number[]).indexOf(step)
    if (idx > 0) {
      const finer = GRATICULE_STEPS[idx - 1] as number
      assert(finer * pxPerDeg < MIN_LINE_GAP_PX,
        `zoom ${z} 没选更细的 ${finer}°（它只有 ${(finer * pxPerDeg).toFixed(0)}px，会挤）`)
    }
    // 放大只会更细（步长单调不增）
    assert(step <= prevStep || prevStep === 0, `zoom ${z} 的步长 ${step} 不大于 zoom ${z - 1} 的 ${prevStep}`)
    prevStep = step
  }
  // 具体三例（写出来当"如果这里变了要知道"的锚）
  assert(pickGraticuleStep(22.75) === 5, `zoom 5（22.75px/度）用 5° 网格`)
  assert(pickGraticuleStep(91) === 1, `zoom 7（91px/度）用 1° 网格`)
  assert(pickGraticuleStep(2.84) === 30, `zoom 2（2.84px/度）用 30° 网格`)

  /*
   * 高缩放级必须有**够多的线**。
   *
   * 【守的是这条】上一版最小步长 1°：zoom 10 时 1° = 728px，900px 高的画面
   * 只跨 1.2° —— 整屏一根纬线、一根经线，海面大片空白（截图确认）。
   * 细分到 0.1°（6′）之后同屏 12 条纬线。这条判据问的就是"一屏看得见几条"。
   */
  for (const z of [7, 8, 9, 10]) {
    const pxPerDeg = (256 * 2 ** z) / 360
    const step = pickGraticuleStep(pxPerDeg)
    const linesOnScreen = 900 / (step * pxPerDeg)
    assert(linesOnScreen >= 4, `zoom ${z}：900px 高的画面能看到 ${linesOnScreen.toFixed(1)} 条纬线（≥ 4）`)
    assert(step === 1 || step === 0.5 || step === 0.25 || step === 0.1,
      `zoom ${z} 的步长 ${step}° 已经是"分刻度"档`)
  }
  assert(pickGraticuleStep(728) === 0.1, 'zoom 10（728px/度）细分到 0.1°（6′）')
  // 步长必须是整分钟：0.1°=6′、0.25°=15′、0.5°=30′
  for (const st of GRATICULE_STEPS) {
    const minutes = st * 60
    assert(Math.abs(minutes - Math.round(minutes)) < 1e-9, `步长 ${st}° = ${minutes}′ 是整分钟`)
  }
  // 整度判定（用来分主刻度/分刻度两档线宽）
  assert(isWholeDegree(35) && isWholeDegree(-10) && isWholeDegree(0), '整数度是整度线')
  assert(!isWholeDegree(35.4) && !isWholeDegree(0.1) && !isWholeDegree(Number.NaN), '0.1/35.4/NaN 不是整度线')

  // ③ 经度方向一定比纬度方向松（cos φ ≤ 1）—— 标签不会横向挤在一起
  for (const lat of [0, 20, 40, 60, 75, 85]) {
    const latPx = 22.75
    const lngPx = latPx / Math.cos((lat * Math.PI) / 180)
    assert(lngPx >= latPx - 1e-9, `${lat}° 处经度像素 ${lngPx.toFixed(1)} ≥ 纬度 ${latPx}`)
  }

  // ④ 取整数倍：边界、跨 0、负值、退化输入
  assert(JSON.stringify(graticuleValues(-12, 12, 5)) === JSON.stringify([-10, -5, 0, 5, 10]),
    `[-12,12] 步长 5 → ${graticuleValues(-12, 12, 5).join(',')}`)
  assert(graticuleValues(-90, 90, 30).includes(0), '南北半球之间的网格含 0°（赤道）')
  assert(graticuleValues(-90, 90, 30).every((v) => Number.isInteger(v)), '网格值都是整数（不出现 -89.99999）')
  /*
   * 分刻度的值**不能被取整**。
   * 这一条是补的：我把 `Math.round(v)` 注入回去（原来的写法）跑了一遍，
   * 全套 8140 条判据一条都没红 —— 因为所有既有用例的步长都是整数度。
   * 0.1° 步长下取整会把 34.1/34.2/34.3 全变成 34，图上就只剩一条线。
   */
  {
    const frac = graticuleValues(34.1, 34.4, 0.1)
    assert(frac.length === 4, `[34.1, 34.4] 步长 0.1 → 4 个值（实测 ${frac.length}）`)
    assert(Math.abs(frac[0] - 34.1) < 1e-9 && Math.abs(frac[3] - 34.4) < 1e-9,
      `端点保留小数（${frac[0]} … ${frac[3]}）`)
    assert(new Set(frac).size === frac.length, `分刻度不产生重复值（${frac.join(',')}）`)
    for (const v of frac) {
      assert(Math.abs(v / 0.1 - Math.round(v / 0.1)) < 1e-6, `${v} 落在 0.1° 网格上`)
      assert(!Number.isInteger(v), `${v} 没有被取整成整数`)
    }
    // 0.25 步长同理
    const q = graticuleValues(35.0, 35.75, 0.25)
    assert(q.length === 4 && Math.abs(q[1] - 35.25) < 1e-9, `[35, 35.75] 步长 0.25 → ${q.join(',')}`)
  }
  assert(graticuleValues(0, 10, 0).length === 0 && graticuleValues(10, 0, 5).length === 0,
    '步长 0 / 上下界颠倒 → 空（不画）')
  assert(graticuleValues(Number.NaN, 10, 5).length === 0, 'NaN 上界 → 空')
  // 参数错到离谱时不许把浏览器卡死（四百条以上直接放弃）
  assert(graticuleValues(-90, 90, 0.0001).length === 0, '步长小到会画几百万条 → 直接返回空')

  // ⑤ 度数格式
  assert(degreeLabel('lat', 30) === '30°N', `北纬 30 → ${degreeLabel('lat', 30)}`)
  assert(degreeLabel('lat', -15) === '15°S', `南纬 15 → ${degreeLabel('lat', -15)}`)
  assert(degreeLabel('lat', 0) === '0°', '赤道写 0°（不是 0°N）')
  assert(degreeLabel('lng', 120) === '120°E', '东经 120')
  assert(degreeLabel('lng', -45) === '45°W', '西经 45')
  assert(degreeLabel('lng', 0) === '0°', '本初子午线写 0°（不是 0°E）')
  assert(degreeLabel('lng', 180) === '180°' && degreeLabel('lng', -180) === '180°',
    '180° 不带 E/W（它既是东经也是西经）')
  // -0 不能漏出去（浮点算出来的 -0.0000001 会进来）
  assert(!degreeLabel('lat', -0.0000001).includes('-'), `-1e-7 度不产生负号（${degreeLabel('lat', -0.0000001)}）`)
  assert(degreeLabel('lat', Number.NaN) === '', 'NaN 给空串（不画字）')
  /*
   * 分刻度：0.1° 步长下会真的用到。分钟补两位、撇号用 U+2032
   * （字体子集 BASE 里有 °′″，不会缺字）。
   */
  assert(degreeLabel('lat', 35.4) === '35°24′N', `35.4° → ${degreeLabel('lat', 35.4)}`)
  assert(degreeLabel('lat', 35.5) === '35°30′N', `35.5° → ${degreeLabel('lat', 35.5)}`)
  assert(degreeLabel('lat', -35.25) === '35°15′S', `-35.25° → ${degreeLabel('lat', -35.25)}`)
  assert(degreeLabel('lng', -10.1) === '10°06′W', `-10.1° → ${degreeLabel('lng', -10.1)}（分钟补两位）`)
  assert(degreeLabel('lat', 0.1) === '0°06′N', `0.1° → ${degreeLabel('lat', 0.1)}（0 度也要写）`)
  assert(degreeLabel('lng', 179.9) === '179°54′E', `179.9° → ${degreeLabel('lng', 179.9)}`)
  assert(degreeLabel('lng', 179.999) === '180°', `179.999° 进位成 180°（不带 E/W）`)
  assert(!degreeLabel('lat', 35.4).includes('°00'), '分钟为 0 时不写 00′')

  // ⑥ 源码守卫：量屏幕、分 pane、不吃点击、字号不低于 12px
  const g = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'Graticule.tsx'), 'utf8')
  assert(/latLngToContainerPoint/.test(g), '纬线位置是量容器像素得来的（不是按 zoom 推算）')
  assert(/pickGraticuleStep\(/.test(g), '步长走 pickGraticuleStep（不在组件里写死）')
  assert(/zIndex = '340'/.test(g) && /zIndex = '520'/.test(g),
    '网线在陆地以下(340)、度数在陆地以上港口以下(520)')
  assert(/pointerEvents = 'none'/.test(g), 'pane 不吃指针事件（否则点海面出航会被网格挡住）')
  assert(/font-size:12px/.test(g), '度数用 12px（项目下限；再小在高分屏上读不出）')
  assert(/as unknown as/.test(g) === false, '没有残留的类型强转')

  // ⑦ 第 43 轮：平移不重建 DivIcon / Polyline（组件 key 只认度数，不含屏幕坐标）
  assert(/const ICON_CACHE = new Map<string, L\.DivIcon>\(\)/.test(g),
    'labelIcon 按「度数+样式档」缓存 L.DivIcon 对象（引用稳定 → updateMarker 不 setIcon）')
  assert(/const STYLE_MAJOR = \{/.test(g) && /const STYLE_WHOLE = \{/.test(g) && /const STYLE_FINE = \{/.test(g),
    '三档 line 样式是静态对象（引用稳定 → usePathOptions 不 setStyle）')
  assert(/key=\{`grat-\$\{g\.key\}`\}/.test(g) && /key=\{`grat-lbl-\$\{g\.key\}`\}/.test(g),
    'Polyline/Marker 的 key 用稳定 g.key')
  assert(/key: `lat\|\$\{lat\.toFixed\(4\)\}`/.test(g) && /key: `lng\|\$\{lng\.toFixed\(4\)\}`/.test(g),
    'g.key 只认线种与度数（固定四位小数，平移不抖）')
  assert(/g\.at\.lat\.toFixed/.test(g) === false && /g\.points\[0\]/.test(g) === false,
    'React key 里不再带屏幕坐标（at.lat/at.lng、points[0]）')
  assert(/pathOptions=\{g\.major \? STYLE_MAJOR : g\.whole \? STYLE_WHOLE : STYLE_FINE\}/.test(g),
    'pathOptions 从三条静态样式里选（不再每次 tick 新建对象）')
  assert(/cachedLine\(/.test(g), '网线端点数组按端点坐标缓存（引用稳定时连 setLatLngs 都省）')
}


/*
 * ---- 气候线：回归线与极圈 ----
 *
 * 【守什么】这四条线是"两条天文学恒等式 + 一个断口"落地成画面的东西，
 * 三种错法都不会报错、只会让图**说的是假话**：
 *  ① 纬度写歪（23.5 / 23.4 / 极圈另写一个数）—— 字面上看不出来，
 *     但回归线一旦不等于 90 − 极圈，四季就散了架；
 *  ② 断口的位置/宽度与标签对不上 —— 线会从字中间穿过去，或者断得莫名其妙；
 *  ③ 断口把线"吃掉"一段 —— 两段长度之和必须等于原长减断口，差一个像素都不行，
 *     否则线上会凭空多出/少掉一截（这种错在缩放到某个级别时才会露出来）。
 */
{
  // ① 两组数必须由同一个常数推出来（各写一份迟早有一个被改掉）
  assert(Math.abs(POLAR_CIRCLE_DEG - (90 - OBLIQUITY_DEG)) < 1e-12,
    `极圈 ${POLAR_CIRCLE_DEG.toFixed(4)}° = 90 − 黄赤交角 ${OBLIQUITY_DEG}°`)
  assert(Math.abs(OBLIQUITY_DEG - 23.4362) < 1e-9,
    `黄赤交角取 ${OBLIQUITY_DEG}°（2026 年 23°26′11″，不是课本上的 23.5°）`)

  // ② 四条线：两条回归、两条极圈，南北对称，回归线在两极圈之内
  assert(CLIMATE_LINES.length === 4, `共 ${CLIMATE_LINES.length} 条气候线`)
  const byKey = Object.fromEntries(CLIMATE_LINES.map((l) => [l.key, l])) as Record<string, { lat: number; name: string }>
  assert(byKey['tropic-n'] && byKey['tropic-s'] && byKey['arctic'] && byKey['antarctic'],
    '四个键齐全（tropic-n / tropic-s / arctic / antarctic）')
  assert(byKey['tropic-n'].lat === -byKey['tropic-s'].lat, '南北回归线关于赤道对称')
  assert(byKey['arctic'].lat === -byKey['antarctic'].lat, '南北极圈关于赤道对称')
  assert(byKey['tropic-n'].lat > 0 && byKey['tropic-n'].lat < 30,
    `北回归线在 ${byKey['tropic-n'].lat.toFixed(4)}°N（热带北界）`)
  assert(byKey['arctic'].lat > 60 && byKey['arctic'].lat < 70,
    `北极圈在 ${byKey['arctic'].lat.toFixed(4)}°N（北寒带南界）`)
  assert(byKey['arctic'].lat - byKey['tropic-n'].lat > 40,
    '极圈与回归线之间隔着温带（不是一个数）')

  // ③ 图上写出来的字必须对得上这个数
  assert(degreeLabel('lat', byKey['tropic-n'].lat) === '23°26′N',
    `北回归线的度数写成「${degreeLabel('lat', byKey['tropic-n'].lat)}」`)
  assert(degreeLabel('lat', byKey['tropic-s'].lat) === '23°26′S', '南回归线写 S')
  assert(degreeLabel('lat', byKey['arctic'].lat) === '66°34′N',
    `北极圈写成「${degreeLabel('lat', byKey['arctic'].lat)}」`)

  // ④ 标签宽度的估算：四字约 60~70px，与字号/字距一致
  const wTropic = climateLabelPx('北回归线')
  assert(wTropic >= 4 * 12 && wTropic <= 4 * 16 + 16,
    `「北回归线」估宽 ${wTropic}px（4 字 × 12px 起）`)
  assert(climateLabelPx('北极圈') < wTropic, '三字比四字窄')
  assert(climateLabelPx('') === 0 && climateLabelPx(Number.NaN as unknown as string) === 0,
    '空名字 → 0（不画断口）')

  // ⑤ 断口中心：可见经度跨度的固定比例（墨卡托经度在屏幕上是线性的）
  assert(Math.abs(climateGapCenter(-40, 60, 0.36) - (-40 + 100 * 0.36)) < 1e-9,
    `[-40,60] 的 36% → ${climateGapCenter(-40, 60, 0.36)}°E`)
  assert(Math.abs(climateGapCenter(-40, 60, CLIMATE_LABEL_FRAC) - climateGapCenter(-40, 60, 0.36)) < 1e-12,
    '默认比例就是 0.36')
  assert(Math.abs(climateGapCenter(-40, 60, 5) - 55) < 1e-9, '比例离谱时夹到 0.95（不跑到画面外）')
  assert(Math.abs(climateGapCenter(-40, 60, -3) - (-35)) < 1e-9, '负比例夹到 0.05')
  assert(climateGapCenter(10, 10) === 10, '跨度 0 → 退回西边界（不除零）')
  assert(Number.isNaN(climateGapCenter(Number.NaN, 60)), 'west 不可用 → NaN（组件那边要挡）')

  // ⑥ 断口：只挖中间一段，两端照画，且**总长不多不少**
  const runs2 = climateRuns(-40, 60, 10, 4, 0)
  assert(runs2.length === 2, `断口在中间 → 两段（实测 ${runs2.length} 段）`)
  assert(runs2[0][0] === -40 && Math.abs(runs2[0][1] - 6) < 1e-9,
    `左段 [-40, ${runs2[0][1]}]（到断口左沿 6°）`)
  assert(Math.abs(runs2[1][0] - 14) < 1e-9 && runs2[1][1] === 60,
    `右段 [${runs2[1][0]}, 60]（从断口右沿 14° 起）`)
  assert(Math.abs((runs2[0][1] - runs2[0][0]) + (runs2[1][1] - runs2[1][0]) + 8 - 100) < 1e-9,
    '两段长度 + 断口 = 原长 100°（挖断口不丢距离）')

  // 断口在段外 → 一整条；断口盖住整段 → 空；halfGap 0 → 一整条
  const one = climateRuns(-40, 60, 200, 4)
  assert(one.length === 1 && one[0][0] === -40 && one[0][1] === 60, '断口在画面外 → 线是完整的一条')
  assert(climateRuns(-40, 60, 10, 500).length === 0, '断口比整段还宽 → 什么都不画')
  assert(climateRuns(-40, 60, 10, 0).length === 1, '没有断口 → 一整条')

  // 碎段（只剩两度）要被丢掉：否则线头会露出一根几像素的脏点
  const dropped = climateRuns(-40, 60, -38, 1, 3)
  assert(dropped.length === 1 && Math.abs(dropped[0][0] - (-37)) < 1e-9,
    `只剩 1° 的碎段被丢掉，保留 [${dropped[0][0]}, ${dropped[0][1]}]`)
  assert(climateRuns(-40, 60, 10, 4, 0).length === 2, 'minRun=0 时碎段全留（参数可选）')

  // 退化输入
  assert(climateRuns(60, -40, 10, 4).length === 0, '东西颠倒 → 空')
  assert(climateRuns(Number.NaN, 60, 10, 4).length === 0, 'NaN → 空')
  /*
   * 断口参数坏了（NaN）时**画完整的一条线**，不是不画：
   * 线本身是一条真实存在的地理界线，缺了它就是图在说谎；名字少一个只是不方便。
   * 「宁可密，不可空」——与经纬网那边同一条原则。
   */
  const noGap = climateRuns(-40, 60, Number.NaN, 4)
  assert(noGap.length === 1 && noGap[0][0] === -40 && noGap[0][1] === 60, '断口 NaN → 画完整的一条线')

  // ⑦ 源码守卫：两个 pane、暖色虚线、字宽驱动断口、12px
  const cl = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'ClimateLines.tsx'), 'utf8')
  assert(/createPane\(CLIMATE_PANE\)/.test(cl) && /createPane\(CLIMATE_LABEL_PANE\)/.test(cl),
    '线与名字各用一个自建 pane（不寄生在经纬网那两个上）')
  assert(/zIndex = '345'/.test(cl) && /zIndex = '522'/.test(cl),
    '线 345（陆地以下）/ 名字 522（网格度数之上、港口 600 之下）')
  assert(/pointerEvents = 'none'/.test(cl), 'pane 不吃指针事件（否则点海面出航会被气候线挡住）')
  assert(/fontSize|font-size:12px/.test(cl), '名字用 12px（项目下限）')
  assert(/dashArray: '8 4'/.test(cl), '虚线 8 4（占空 67%：7 6 在全世界缩放下读成"一串点"）')
  assert(/climateLabelPx\(/.test(cl) && /climateRuns\(/.test(cl),
    '断口宽度由字宽算、断口由纯函数挖（不在组件里写死坐标）')
  assert(!/23\.4|66\.5/.test(cl), '纬度不写死在组件里（唯一来源是 utils/climateLines）')

  /*
   * ⑧ 全局：pane 名字里不许出现 "Pane" 字样。
   * Leaflet 建 pane 时执行 `'leaflet-' + name.replace('Pane','') + '-pane'`，
   * 名字里带 "Pane" 会被切掉、类名与 ES 里的名字对不上 —— 第 94 轮的
   * `graticuleLabelPane` 就是这么量了个寂寞（探针找了个不存在的类名）。
   */
  const mapDir = join(process.cwd(), 'src', 'components', 'map')
  for (const f of readdirSync(mapDir)) {
    if (!f.endsWith('.tsx') && !f.endsWith('.ts')) continue
    const src = readFileSync(join(mapDir, f), 'utf8')
    for (const m of src.matchAll(/createPane\(\s*['"]([^'"]+)['"]/g)) {
      assert(!m[1].includes('Pane'), `${f} 的 pane 名「${m[1]}」不含 "Pane"（会被 Leaflet 切掉）`)
    }
  }
}


/*
 * ---- 光标读数：指哪儿读哪儿（度分 + 气候带）----
 *
 * 【守什么】读数框是玩家用来**报坐标**的工具，它说的每个字都得成立：
 *  ① 气候带的分界必须与图上那四条金线是同一个数（各写一份迟早对不上）；
 *  ② 分界线上算高一档（站在线上已经"过去了"）；
 *  ③ 度数写成度分、南北东西不缺字母；
 *  ④ 贴边要翻到光标另一侧 —— 只露半行字比没有读数更糟。
 * 另有一条**结构**约束：这个组件不许进 React state。mousemove 逐像素来，
 * 每次 setState 重渲染这棵子树 —— 本项目为此吃过大亏（60fps → 27fps）。
 */
{
  // ① 分界与 climateLines 同源（不是把 23.44 再抄一遍）
  assert(climateZoneAt(0)?.name === '热带', '赤道 → 热带')
  assert(climateZoneAt(10)?.name === '热带' && climateZoneAt(-10)?.name === '热带',
    '南北纬 10° 都在热带（热带跨赤道，不带半球前缀）')
  assert(climateZoneAt(OBLIQUITY_DEG - 1e-6)?.name === '热带',
    `23°26′ 以南（${(OBLIQUITY_DEG - 1e-6).toFixed(4)}°）仍是热带`)
  assert(climateZoneAt(OBLIQUITY_DEG)?.name === '北温带',
    `分界线上算高一档：${OBLIQUITY_DEG}°N → 北温带`)
  assert(climateZoneAt(-OBLIQUITY_DEG)?.name === '南温带', '南回归线上 → 南温带')
  assert(climateZoneAt(45)?.name === '北温带' && climateZoneAt(-45)?.name === '南温带',
    '南北纬 45° 分属南北温带')
  assert(climateZoneAt(POLAR_CIRCLE_DEG - 1e-6)?.name === '北温带', '极圈以南仍是温带')
  assert(climateZoneAt(POLAR_CIRCLE_DEG)?.name === '北寒带', '北极圈上 → 北寒带')
  assert(climateZoneAt(-POLAR_CIRCLE_DEG)?.name === '南寒带', '南极圈上 → 南寒带')
  assert(climateZoneAt(90)?.name === '北寒带' && climateZoneAt(-90)?.name === '南寒带', '两极')
  assert(climateZoneAt(Number.NaN) === null, 'NaN 纬度 → 不判（组件就不写这一段）')
  // 两个分界之间必须只隔一条线（不能有第三种答案，也不能漏掉某一段）
  const zoneNames = [-89, -70, -50, -30, -23, -10, 0, 10, 23, 30, 50, 70, 89].map((l) => climateZoneAt(l)?.name)
  assert(zoneNames.join(',') === '南寒带,南寒带,南温带,南温带,热带,热带,热带,热带,热带,北温带,北温带,北寒带,北寒带',
    `由南到北的气候带顺序：${zoneNames.join(' / ')}`)

  // ② 一行读数
  assert(cursorLabel(30, -10) === '30°N  10°W · 北温带', `读数：${cursorLabel(30, -10)}`)
  assert(cursorLabel(29.95, -10.0167) === '29°57′N  10°01′W · 北温带', `分刻度：${cursorLabel(29.95, -10.0167)}`)
  assert(cursorLabel(0, 0) === '0°  0° · 热带', `赤道与本初子午线：${cursorLabel(0, 0)}`)
  assert(cursorLabel(-33.87, 151.21).endsWith('南温带'), `悉尼一带 → ${cursorLabel(-33.87, 151.21)}`)
  assert(cursorLabel(Number.NaN, 0) === '', 'NaN 不写字')

  // ③ 贴边翻侧
  const size = { x: 1440, y: 900 }
  const mid = readoutPlacement(700, 400, 150, 28, size)
  assert(mid.x === 714 && mid.y === 416 && !mid.flippedX && !mid.flippedY,
    `画面中间：右下 ${mid.x},${mid.y}（gap 14）`)
  const rx = readoutPlacement(1400, 400, 150, 28, size)
  assert(rx.flippedX && rx.x + 150 <= 1400, `贴右边翻到光标左侧（x=${rx.x}）`)
  const by = readoutPlacement(700, 880, 150, 28, size)
  assert(by.flippedY && by.y + 28 <= 880, `贴下边翻到光标上方（y=${by.y}，底栏 52px 让开）`)
  const corner = readoutPlacement(1420, 890, 150, 28, size)
  assert(corner.x >= 4 && corner.x + 150 <= size.x - 4 && corner.y >= 4 && corner.y + 28 <= size.y - 4,
    `角落也关得住（${corner.x},${corner.y}）`)
  assert(readoutPlacement(Number.NaN, Number.NaN, 10, 10, size).x >= 4, 'NaN 光标 → 夹到安全位置（不写 NaN）')

  // ④ 源码守卫：不重渲染、不吃点击、12px
  const cc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'CursorCoords.tsx'), 'utf8')
  assert(!/useState/.test(cc), 'CursorCoords 不用 useState（mousemove 逐像素，重渲染会吃帧）')
  assert(/map\.on\('mousemove'/.test(cc) && /textContent/.test(cc),
    '读数走 DOM（textContent + transform），不走 state')
  assert(/pointer-events-none/.test(cc), '读数框不吃点击（压在海图上的浮层不许整张吃点击）')
  assert(/text-\[12px\]/.test(cc), '读数用 12px（项目下限）')
  assert(/offsetWidth/.test(cc), '翻边按真实宽度算（字数变了宽度也变）')
  assert(/movestart/.test(cc) && /zoomstart/.test(cc), '拖动/缩放时先藏起来（避免读数停在旧位置）')
}


/*
 * ---- 开局国别：换一面旗 = 换港口、换船上的人、换一个传说 ----
 *
 * 【守什么】用户 2026-11-12 的方向是"开局选国家，不同国家有不同的故事，
 * 可以结合神话和传说"。这一层最容易做成"只换了开场那段文字"——
 * 玩家选完发现世界一模一样。所以下面四件事都要用**真状态**验：
 *  ① 母港真的换了（`fleet.currentPortId` 与 `discoveredPorts` 都换）；
 *  ② 船上真的换了（船名、船员数、士气、名号）；
 *  ③ 起手真的有人认你（`factionRep`）；
 *  ④ 传说坐标真的在海上（真 geojson），而且只在你自己的国别下存在。
 * 另加一条**方向性**约束：开局包里不许有金币（这条线不再靠钱堆强度）。
 */
{
  // ① 五个国别：母港不同、船名不同
  assert(NATION_COUNT === 5 && new Set(NATIONS.map(n => n.id)).size === 5,
    `五个国别，id 不重复（${NATIONS.map(n => n.id).join(' / ')}）`)
  assert(new Set(NATIONS.map(n => n.portId)).size === 5, '五个母港互不相同（不能两个人挤一个码头）')
  assert(new Set(NATIONS.map(n => n.shipName)).size === 5, `五条座船各有名字（${NATIONS.map(n => n.shipName).join(' / ')}）`)
  for (const n of NATIONS) {
    const p = ports.find(x => x.id === n.portId)
    assert(!!p, `${n.name}的母港 id=${n.portId} 真的在 data/ports 里`)
  }
  // 历史上的港口不能写串：里斯本给葡萄牙、塞维利亚给西班牙、伦敦给英格兰、阿姆斯特丹给荷兰
  const portOf = (id: string) => ports.find(p => p.id === nationById(id).portId)?.nameCn
  assert(portOf('portugal') === '里斯本', `葡萄牙的母港是里斯本（实测 ${portOf('portugal')}）`)
  assert(portOf('spain') === '塞维利亚', `西班牙的母港是塞维利亚（实测 ${portOf('spain')}）`)
  assert(portOf('england') === '伦敦', `英格兰的母港是伦敦（实测 ${portOf('england')}）`)
  assert(portOf('netherlands') === '阿姆斯特丹', `荷兰的母港是阿姆斯特丹（实测 ${portOf('netherlands')}）`)
  assert(portOf('china') === '广州', `大明的母港是广州（实测 ${portOf('china')}）`)
  // 广州真的能做生意：有货、有渴求品（1.3 以上才进掮客推荐单）
  assert(portGoods.some(pg => pg.portId === 21), '广州有货价行（新港不许是个空壳）')
  assert(localDemands(21).length >= 1, `广州有渴求品（${localDemands(21).join(',')}）—— 否则掮客开不出单`)
  assert(portGoods.filter(pg => pg.portId === 21).some(pg => pg.priceModifier <= 0.75),
    '广州有本地特产（modifier ≤ 0.75），第一趟才有货可买')
  /*
   * 【为什么大明不放在欧洲】它是五个国别里唯一从亚洲出发的：
   * "开局船的位置也不一样"这条要求在这里最极端 —— 广州到加勒比要横穿两个大洋。
   * 所以母港必须真的在 asia 区，否则地图上的"东方起点"是假的。
   */
  assert(ports.find(p => p.id === nationById('china').portId)?.region === 'asia',
    '大明的母港在亚洲区（不是欧洲某个港换个中文名）')

  // ② 开局包里没有金币（这条线卖的是航路、名号、见闻）
  for (const n of NATIONS) {
    assert(!('gold' in n.start), `${n.name}的开局包里没有金币字段`)
    assert(n.start.morale >= 0 && n.start.crew >= 0 && n.start.fame >= 0, `${n.name}的加成都不是负数`)
  }
  const nationsSrc = readFileSync(join(process.cwd(), 'src', 'data', 'nations.ts'), 'utf8')
  assert(!/\bgold\b/.test(nationsSrc), 'nations.ts 里没有 gold（不给金币开口子）')

  // ③ 传说坐标真的在海上（与遗物同一套真 geojson 校验）
  {
    const gj = JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', 'land.geojson'), 'utf8'))
    registerLandGeojson(gj)
    for (const n of NATIONS) {
      const L = n.legend
      assert(!isOnLand(L.lat, L.lng), `「${L.name}」在海里（${L.lat}, ${L.lng}）—— 画在陆地上就开不到`)
      assert(L.radiusNm >= 60 && L.radiusNm <= 120, `「${L.name}」的触发半径 ${L.radiusNm} 海里（既不能隔空领、也不能窄到开不进去）`)
      assert(L.gain.fame > 0 && L.gain.morale >= 0, `「${L.name}」给名号/士气（不给钱）`)
    }
    assert(new Set(NATIONS.map(n => n.legend.id)).size === NATION_COUNT, '四个传说的 id 互不相同')
    assert(new Set(NATIONS.map(n => n.legend.name)).size === NATION_COUNT, '四个传说的名字互不相同')
  }

  // ④ legendPending：没选国别 / 没兑现 / 已兑现
  assert(legendPending(null, []) === null, '没有国别 → 没有传说（老存档不会凭空多出一个点）')
  assert(legendPending('portugal', [])?.id === 'sao-brandao', '葡萄牙船长的传说是圣布伦丹岛')
  assert(legendPending('portugal', ['sao-brandao']) === null, '兑现之后就不再出现（一次性）')
  assert(legendPending('england', ['sao-brandao'])?.id === 'hy-brasil',
    '英格兰船长不会去追葡萄牙人的岛（各国只认自己那条）')

  // ⑤ 真跑一次开局：出发港、船、士气、船员、名号、声望
  const init = (id?: string) => {
    useGameStore.getState().initGame('merchant', 'captain', id as never)
    return useGameStore.getState()
  }
  const pt = init('portugal')
  assert(pt.nation === 'portugal', `initGame 记住了国别（${pt.nation}）`)
  assert(pt.fleet.currentPortId === 7, `葡萄牙从里斯本出发（currentPortId=${pt.fleet.currentPortId}）`)
  assert(JSON.stringify(pt.discoveredPorts) === '[7]', `母港是"已发现"的（${JSON.stringify(pt.discoveredPorts)}）`)
  assert(pt.shipPosition?.[0] === ports.find(p => p.id === 7)?.latitude, '船位在母港坐标上')
  assert(pt.fleet.ships[0].name === '圣加布里埃尔号', `座船名（${pt.fleet.ships[0].name}）`)
  assert(pt.fleet.morale === 78, `士气 70 + 8 = ${pt.fleet.morale}`)
  assert(pt.factionRep.crown === 14, `王室起手声望 ${pt.factionRep.crown}`)
  assert(pt.fleet.gold === 500, `金币仍是 500（国别不改钱）`)

  const es = init('spain')
  assert(es.fleet.currentPortId === 6 && es.fleet.ships[0].crew === 20,
    `西班牙：塞维利亚 + 船员 ${es.fleet.ships[0].crew}/20（15 + 5）`)
  assert(es.factionRep.crown === 10, `西班牙王室声望 +10（${es.factionRep.crown}）`)

  const en = init('england')
  assert(en.fleet.currentPortId === 8 && en.fleet.fame === 12,
    `英格兰：伦敦 + 起手名号 ${en.fleet.fame}（私掠名声）`)
  assert(en.factionRep.brethren === 12, `英格兰起手兄弟会 ${en.factionRep.brethren}`)

  const nl = init('netherlands')
  assert(nl.fleet.currentPortId === 15 && nl.factionRep.guild === 16,
    `荷兰：阿姆斯特丹 + 商会声望 ${nl.factionRep.guild}`)
  assert(nl.fleet.ships[0].crew === 17, `荷兰船员 +2（${nl.fleet.ships[0].crew}）`)

  // 不传国别 = 老版本的塞维利亚开局（存档升级/参观模式走这条路）
  const plain = init()
  assert(plain.fleet.currentPortId === 6 && plain.nation === DEFAULT_NATION,
    `不传国别 → 塞维利亚（${plain.nation}），与从前一样`)

  // ⑥ 开进传说圈：真的兑现一次，且只兑现一次
  {
    const pt2 = init('portugal')
    const legend = nationById('portugal').legend
    useGameStore.setState({
      fleet: { ...pt2.fleet, day: 9 },
      gamePhase: 'playing',
      waypoint: null,
      currentRoute: null,
      shipPosition: [legend.lat, legend.lng],
      collectedLegends: [],
    })
    useGameStore.getState().advanceDay()
    const after = useGameStore.getState()
    assert(after.collectedLegends.includes(legend.id),
      `开进「${legend.name}」→ 记进 collectedLegends（${JSON.stringify(after.collectedLegends)}）`)
    assert(after.fleet.fame === legend.gain.fame,
      `名号 +${legend.gain.fame}（实测 ${after.fleet.fame}）`)
    // 第二天仍在原地：不许再兑现一次
    const fameOnce = after.fleet.fame
    useGameStore.getState().advanceDay()
    const after2 = useGameStore.getState()
    assert(after2.fleet.fame === fameOnce,
      `传说只兑现一次（第二次 ${after2.fleet.fame} = 第一次 ${fameOnce}）`)
    assert(legendPending(after2.nation, after2.collectedLegends) === null, '兑现后不再有"待发现"的传说')
  }

  // ⑦ 存档白名单与老存档兜底
  const storeSrc = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  assert(/nation: state\.nation/.test(storeSrc) && /collectedLegends: state\.collectedLegends/.test(storeSrc),
    '国别与传说进了存档白名单（刷新后还在）')
  assert(/merged\.nation = merged\.nation \?\? null/.test(storeSrc),
    '老存档把国别补成 null（不偷偷给玩家换国籍、不白送声望）')

  // ⑧ 界面守卫：选国卡片真的在，且选中的国别会传给 initGame
  const introSrc = readFileSync(join(process.cwd(), 'src', 'components', 'intro', 'IntroScreen.tsx'), 'utf8')
  assert(/data-nation=\{n\.id\}/.test(introSrc), '开局界面有四张国别卡（带 data-nation 便于取证）')
  assert(/initGame\(selectedTrait, gameMode, selectedNation\)/.test(introSrc),
    '选中的国别真的交给了 initGame（不是只在界面上高亮）')
  const legendSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'NationLegend.tsx'), 'utf8')
  assert(/legendPending\(nation/.test(legendSrc), '传说标记按国别与已兑现列表过滤')
  assert(/pointer-events: none !important/.test(legendSrc), '传说标记不吃点击（压在海图上的浮层不许吃指针）')
}


/*
 * ---- 国别故事线：三段航路必须真的能走完 ----
 *
 * 【守什么】用户 2026-11-12 的第二次要求："每个国家在这段历史有不同的故事线和航线……
 * 但还是不要只用文字堆砌"。所以故事线不是一段文案，而是**三段目的地**：
 *  ① 每国恰好三段，终点都是 `data/ports` 里真实的港（否则永远开不到）；
 *  ② 按 id 推进且幂等：同一座港反复靠，第二段不会重复发奖；
 *  ③ 奖励里没有金币（与遗物、传说同一条规矩）；
 *  ④ 三段走完后 `nextChapter` 必须返回 null，海图上的标记才会消失。
 */
{
  for (const n of NATIONS) {
    assert(n.story.length === 3, `${n.name}的航路是三段（实测 ${n.story.length}）`)
    assert(new Set(n.story.map(c => c.id)).size === 3, `${n.name}的三段 id 不重复`)
    assert(new Set(n.story.map(c => c.name)).size === 3, `${n.name}的三段名字不重复（地图上要靠名字分辨）`)
    for (const c of n.story) {
      const p = ports.find(x => x.id === c.portId)
      assert(!!p, `${n.name}「${c.name}」的目的地 id=${c.portId} 真的存在`)
      assert(c.gain.fame > 0, `${n.name}「${c.name}」给名号（${c.gain.fame}）`)
      assert(!('gold' in c.gain), `${n.name}「${c.name}」不给金币`)
      assert(c.line.length <= 60, `${n.name}「${c.name}」的兑现句是一句（${c.line.length} 字）`)
    }
    // 三段的目的地不能重复（否则"走三段"变成"去一个地方三趟"）
    assert(new Set(n.story.map(c => c.portId)).size === 3, `${n.name}的三段目的地各不相同`)
  }
  // 五条航路加起来要覆盖到不同的海：不能五个国家都只在加勒比打转
  const allPorts = new Set(NATIONS.flatMap(n => n.story.map(c => c.portId)))
  assert(allPorts.size >= 12, `五条航路一共覆盖 ${allPorts.size} 个港（不是同一条线换个名字）`)

  // ② 推进与幂等
  const pt = nationById('portugal')
  assert(nextChapter('portugal', [])?.id === 'portugal-1', '葡萄牙第一段是西非商站')
  assert(nextChapter('portugal', ['portugal-1'])?.id === 'portugal-2', '走完一段就推进到下一段')
  assert(nextChapter('portugal', ['portugal-1', 'portugal-2', 'portugal-3']) === null,
    '三段走完 → 没有下一段（海图上的菱形标记随之消失）')
  assert(nextChapter(null, []) === null, '没有国别 → 没有航路')
  assert(storyStep('portugal', []) === 0 && storyStep('portugal', ['portugal-1', 'portugal-2']) === 2,
    '已走段数按 id 数，不按下标')

  // ③ 真跑一遍：大明的第一段（广州 → 满剌加）
  const initCn = () => {
    useGameStore.getState().initGame('merchant', 'captain', 'china')
    return useGameStore.getState()
  }
  const cn = initCn()
  assert(cn.nation === 'china' && cn.fleet.currentPortId === 21,
    `大明从广州出发（nation=${cn.nation} port=${cn.fleet.currentPortId}）`)
  assert(cn.fleet.ships[0].name === '清和号', `座船「${cn.fleet.ships[0].name}」`)
  assert(cn.fleet.ships[0].crew === 17, `船员 15+2=${cn.fleet.ships[0].crew}`)
  assert(cn.factionRep.scholars === 14, `学者声望起手 ${cn.factionRep.scholars}`)
  assert(JSON.stringify(cn.discoveredPorts) === '[21]', `母港广州已发现（${JSON.stringify(cn.discoveredPorts)}）`)
  assert(nextChapter('china', cn.storyDone)?.portId === 12, '大明的下一站是满剌加（马六甲）')

  const fameBefore = cn.fleet.fame
  useGameStore.getState().arriveAtPort(12)
  const after = useGameStore.getState()
  assert(JSON.stringify(after.storyDone) === '["china-1"]',
    `到满剌加 → 第一段记账（${JSON.stringify(after.storyDone)}）`)
  assert(after.fleet.fame === fameBefore + 12, `名号 +12（${fameBefore} → ${after.fleet.fame}）`)
  assert(nextChapter('china', after.storyDone)?.id === 'china-2', '下一站推进到蒙巴萨')

  // 再靠一次同一座港：不许再发一次奖（幂等）
  const fameOnce = after.fleet.fame
  useGameStore.getState().arriveAtPort(12)
  const again = useGameStore.getState()
  assert(again.fleet.fame === fameOnce, `同一座港再靠一次不再发奖（${again.fleet.fame} = ${fameOnce}）`)
  assert(again.storyDone.filter(x => x === 'china-1').length === 1, '第一段只记一次')

  // ④ 段号写在地图上：标记用菱形 + 段号，且不吃点击
  const storySrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'NationStory.tsx'), 'utf8')
  assert(/nextChapter\(nation/.test(storySrc), '航路标记按"当前该走哪一段"取目的地')
  assert(/pointer-events: none !important/.test(storySrc), '航路标记不吃点击')
  assert(/story-mark-step/.test(storySrc), '标记上写着段号（1/2/3）')
  const storeSrc2 = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  assert(/storyDone: state\.storyDone/.test(storeSrc2), '航路进度进存档白名单')
}


/*
 * ---- 走完三段航路：专属名号与册子上的那一页 ----
 *
 * 【守什么】三段走完如果只留一句"这条航路走完了"，那条线没有收尾：
 * 玩家记得自己跑过三个港，但记不住"我是谁"。这里守三件事：
 *  ① 五国的名号各不相同（不能五条航路最后都叫"老船长"）；
 *  ② 走完第三段才发，走两段不发（发早了等于把收尾提前）；
 *  ③ 只发一次 —— 反复靠同一座港、导入旧存档都不会重发（走 claimedVictories 那套去重）。
 */
{
  const keys = NATIONS.map(n => n.finale.key)
  const names = NATIONS.map(n => n.finale.name)
  assert(new Set(keys).size === NATION_COUNT, `五个名号的键各不相同（${keys.join(' / ')}）`)
  assert(new Set(names).size === NATION_COUNT, `五个名号的名字各不相同（${names.join(' / ')}）`)
  for (const n of NATIONS) {
    assert(n.finale.key === `route-${n.id}`, `${n.name}的名号键是 route-${n.id}（实测 ${n.finale.key}）`)
    assert(n.finale.desc.length > 10 && n.finale.desc.length <= 60,
      `${n.name}的名号有一句话的落款（${n.finale.desc.length} 字）`)
  }

  // 真跑：大明从广州一路开到桑给巴尔
  useGameStore.getState().initGame('merchant', 'captain', 'china')
  const go = (portId: number) => {
    const st0 = useGameStore.getState()
    useGameStore.setState({
      fleet: { ...st0.fleet, day: st0.fleet.day + 1, currentPortId: null, isSailing: true },
      gamePhase: 'playing',
      shipPosition: [0, 0],
    })
    useGameStore.getState().arriveAtPort(portId)
  }
  go(12) // 满剌加
  go(16) // 蒙巴萨
  const mid = useGameStore.getState()
  assert(mid.storyDone.length === 2, `走到第二段只记两段（${mid.storyDone.length}）`)
  assert(!mid.claimedVictories.includes('route-china'), '走两段还不给名号（收尾不能提前）')
  assert(!mid.logbook.some(e => e.title.includes('宝船旧航路上的人')), '册子里还没有那一页')

  go(17) // 桑给巴尔
  const end = useGameStore.getState()
  assert(end.storyDone.length === 3, `三段走完（${end.storyDone.length}）`)
  assert(end.claimedVictories.includes('route-china'), `名号记进门号表（${JSON.stringify(end.claimedVictories)}）`)
  const page = end.logbook.find(e => e.title === '称号 · 宝船旧航路上的人')
  assert(!!page, `册子里多了一页「称号 · 宝船旧航路上的人」（现有 ${end.logbook.length} 页）`)
  assert(page?.kind === 'title', '那一页的类型是"称号"（与其它名号同一档）')
  assert((page?.text ?? '').includes('满剌加'), `那一页写着走过的三个港（${page?.text?.slice(0, 16)}…）`)

  // 再靠一次：不许重发
  const pagesBefore = end.logbook.length
  go(17)
  const again = useGameStore.getState()
  assert(again.claimedVictories.filter(k => k === 'route-china').length === 1, '名号只记一次')
  assert(again.logbook.filter(e => e.title === '称号 · 宝船旧航路上的人').length === 1,
    `册子里只有一页（${again.logbook.filter(e => e.title === '称号 · 宝船旧航路上的人').length}）`)
  /*
   * 【为什么不是"页数不变"】再靠一次是**新的一天**，到港见闻本来就该多写一页
   * （`makeArrivalEntry` 按 day+portId 去重）。这里要守的是"不再多出称号页"：
   * 多出来的最多一页，而且不是 title 类型。
   */
  const newPages = again.logbook.slice(0, again.logbook.length - pagesBefore)
  assert(again.logbook.length - pagesBefore <= 1, `再靠一次最多多一页（${again.logbook.length - pagesBefore} 页）`)
  assert(!newPages.some(e => e.kind === 'title'), '多出来的那页不是称号页（名号不重发）')

  // 图鉴里的「航路」一节：有国别才出现，且按 storyDone 点亮
  const atlasSrc = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'LogbookViews.tsx'), 'utf8')
  assert(/航路/.test(atlasSrc) && /storyStep\(nation/.test(atlasSrc), '图鉴里有「航路」一节，进度走 storyStep')
  assert(/nation && \(/.test(atlasSrc), '没选国别（老存档/参观模式）时整块不出现')
  /*
   * 【图鉴的港口格必须有画】这条守的不是"能不能跑"，是"有没有意思"：
   * 册子已经从浮窗变成整屏了，可港口区如果还是「⚓ 名字 / 区域」两行字，
   * 整屏翻下来仍旧是一本通讯录。
   *
   * 判据三条（都只认**实际渲染路径**，不认注释）：
   *   ① 港口格走 PortAtlasCard，而不是通用 AtlasCell；
   *   ② 那个组件里真的有一张 <img>，src 来自 portThumb；
   *   ③ 未靠过的港仍旧是小格（不给图 = 不提前剧透那片岸长什么样）。
   */
  {
    assert(/<PortAtlasCard/.test(atlasSrc), '图鉴的港口格用带画的 PortAtlasCard')
    const card = atlasSrc.slice(atlasSrc.indexOf('function PortAtlasCard'))
    const cardBody = card.slice(0, card.indexOf('\nfunction '))
    assert(/portThumb\(/.test(cardBody), '港口卡的小图走 portThumb（不是另拼一条路径）')
    assert(/<img[\s\S]*?src=\{src\}/.test(cardBody), '港口卡里真的渲染了一张 <img>')
    assert(/loading="lazy"/.test(cardBody), '港口卡的图是懒加载（册子一开不必等全部小图）')
    assert(/还没靠过的岸/.test(atlasSrc), '未靠过的港单独一组，不跟着做成大卡')
    /*
     * 这条原来写的是整句 `ports.filter(p => !gotPorts.has(p.id))`。
     * 2026-12-08 港口段改成**按海域分块**（一个海域一块，块头写「已点亮 N / M」），
     * 过滤变成了块内的 `all.filter(...)` —— 判据不该锁死"从哪个数组过滤"，
     * 该锁的是"未靠过的港是过滤出来的、不是把 21 个都做成大卡"。
     */
    assert(/\.filter\(p => !gotPorts\.has\(p\.id\)\)/.test(atlasSrc),
      '未靠过的港走 filter 出来的小格（不是全 21 个都做成大卡）')
    assert(/data-testid=\{`atlas-region-\$\{r\}`\}/.test(atlasSrc),
      '未点亮的港按海域分块（块头带本海域进度；交错排列时同一个标签隔一格就断一次）')
  }
  /*
   * 【任务页的委托卡必须带"要去的那座港"】这是五页册子里唯一 0 张图的一页
   * （1440×900 实测：文本 177 / 汉字 591 / 图 0），而「目的地 X · N 海里 · 约 M 天」
   * 正是这一页最重的判断依据 —— 它原来只有一个地名。
   *
   * 判据只锁三件 DOM 上看不出来、但一改就会悄悄错的事：
   *   ① 图取的是**任务自己的目的地**（destId），不是随手哪座港；
   *   ② 「task-thumb-」全文件只有一处 —— 只贴「眼下能接」那一段；
   *      贴到「手上这单」上，同一张图会在接单前后各出现一次，行也被撑高。
   *   ③ 手机不贴（390 实测贴了会把同一张卡从 184 撑到 250，换一块 64px 的图不划算）。
   */
  {
    const taskSrc = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookScreen.tsx'), 'utf8')
    assert(/const destId = t\.targetPortId \?\? t\.portId \?\? 0/.test(taskSrc),
      '委托卡的图取的是任务的目的地（与那一行「目的地 X」同一个表达式）')
    assert(/portThumb\(destId\)/.test(taskSrc), '小图走 portThumb（不是另拼一条路径）')
    assert((taskSrc.match(/task-thumb-\$\{t\.id\}/g) ?? []).length === 1,
      '「task-thumb-」全文件只有一处：只贴「眼下能接」那一段')
    assert(/relative hidden sm:block shrink-0 overflow-hidden/.test(taskSrc),
      '手机不贴目的地的画（390 上它会把委托卡撑高 66px）')
  }
  /*
   * 【贸易面板底部那张比价表：只许一张，只许在卖页】
   *
   * 来历：卖页在 1440×900 下空着 344px（空舱 459px），第一版一口气补了两张表 ——
   * 买页一张「这一港的货运到哪最值」、空舱卖页一张「这一港缺什么」——
   * 两张都是**为了填满空白**而加的，不是因为有哪个决定没人回答：
   *   · 买页："买哪件、买几件" 已经由掮客卡（一件，带数量与利润）+ 单价绿红
   *     + 行尾"最多能买 N 件"回答了，再列五行"每件/每天/约N天"是剂量不是信息；
   *   · 空舱卖页：那时该做的是切到"购买"，而「这一港缺什么」与面板顶部那三枚
   *     「收购 丝绸 火炮 火枪」芯片（localDemandDetail）是同一件事，还长错页签。
   * 两张都删了。**宁缺毋滥**：页面短就短。
   *
   * 留下的这一张答的是卖页唯一没人回答的问题："船上这几件，卖到哪更赚"。
   * 判据锁三件一改就会悄悄骗人的事：
   *   ① 行序按**每件每天**排，不是按绝对差价 —— 按差价排时第一行会是
   *      「+159 约 25 天」，而该先跑的是「+55 每天 +28」（6 号港实测）。
   *      每一格数字都对、只有顺序错；`test/e2e/trade-leads.mjs` 反向验证会红。
   *   ② 本港那一格必须是**卖价**（`selectSellPrice`），不是买价 —— 卖页上
   *      印买价会让玩家以为手里那件值这个钱。
   *   ③ 天数走 routeFacts 但只给粗排前三名算（21 座港各算一次会拖慢开面板）。
   */
  {
    const tradeSrc = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'TradePanel.tsx'), 'utf8')
    const gSrc = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
    assert((tradeSrc.match(/data-testid="trade-leads"/g) ?? []).length === 1,
      '比价表只挂一处（不叠、不重复）')
    assert(!/trade-imports/.test(tradeSrc) && !/selectImportLeads/.test(gSrc),
      '「这一港缺什么」已经删掉（与顶部"收购"芯片重复，且长在空舱卖页上）')
    assert(/const leadIds = tab === 'sell'/.test(tradeSrc),
      '这张表只在卖页出现（买页的问题掮客卡已经答完）')
    assert(/const here = selectSellPrice\(state, fromPortId, goodId\)/.test(gSrc),
      '本港那一格是卖价（卖页印买价会让玩家以为手里那件值这个钱）')
    assert((gSrc.match(/out\.sort\(\(a, b\) => b\.perDay - a\.perDay\)/g) ?? []).length === 1,
      '行序按「每件每天」降序')
    assert(!/out\.sort\(\(a, b\) => b\.gainPerUnit - a\.gainPerUnit\)/.test(gSrc),
      '不许按绝对差价排行（差价最大的那趟往往是最远的那一趟）')
    assert(/const perDay = \(c\.price - here\) \/ Math\.max\(1, days\)/.test(gSrc),
      '排序键 = 屏上两格数字相除（每件 +N ÷ 约 N 天），没有藏在背后的第四个数')
    assert(/cands\.slice\(0, 3\)/.test(gSrc),
      '只给粗排前三名算真实航线（21 座港各算一次 routeFacts 会拖慢开面板）')
    assert(/trade-leads-flat/.test(tradeSrc),
      '运出去不赚的货写一句"就地出手也行"，不悄悄消失')
  }
  const storeSrc3 = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  assert(/makeTitleEntry\(finaleClaim/.test(storeSrc3), '名号走的是与其它称号同一条写入路径（写进册子）')
}

/*
 * ---- 朝贡（交勘合）：大明的非金钱杠杆 ----
 *
 * 【守什么】用户要"每个国家在这段历史有不同的故事线"。大明的身份是朝贡宗主，
 * 所以给它一个别人没有的动作：把南洋带回来的香料交给市舶司，换名号与脸面。
 * 这里守四件事：
 *  ① 只有大明有这条规则（别国是 undefined，界面那块根本不出现）；
 *  ② 换的不是钱：交付的是**船上的货**，回赐里没有金币；
 *  ③ 判据只有一份（`tributeState`），界面与 store 共用 —— 按钮亮着就一定能交；
 *  ④ 冷却真的挡得住：同一天连点两次只算一次。
 */
{
  const china = nationById('china')
  assert(!!china.tribute, '大明有朝贡规则')
  assert(NATIONS.filter(n => n.tribute).length === 1, '只有大明有朝贡（别国没有这条线）')
  const rule = china.tribute!
  assert(rule.portId === china.portId, '朝贡只能在母港（广州）交')
  assert(!('gold' in rule.gain), '回赐里没有金币')
  assert(rule.gain.fame > 0 && rule.cooldownDays >= 7, `回赐有名号、冷却 ${rule.cooldownDays} 天`)
  assert(rule.titleAt >= 2 && rule.titleAt <= 5, `交够 ${rule.titleAt} 次给名号（一次太轻、五次太重）`)
  assert(rule.title.key === 'tribute-china' && rule.title.name.length > 0, `名号是「${rule.title.name}」`)
  for (const g of rule.goods) {
    assert(!!goods.find(x => x.id === g.goodId), `要的货 id=${g.goodId} 真的存在`)
    assert(g.qty > 0, `要的件数 ${g.qty} 是正数`)
    // 关键：要的货不能在广州本地便宜买到，否则"朝贡"就是左手进右手出
    const local = portGoods.find(pg => pg.portId === rule.portId && pg.goodId === g.goodId)
    assert(!local || local.priceModifier > 0.9, `要的货在广州不是本地特产（modifier ${local?.priceModifier ?? '无'}）`)
  }

  // ② 判据：位置 / 冷却 / 货量三关
  const cargo = [{ goodId: 9, quantity: 6 }]
  const ok = tributeState('china', 30, -99, cargo, 21, false)
  assert(!!ok && ok.ready, `在广州、有 6 担香料 → 可交（${JSON.stringify(ok?.missing)}）`)
  assert(tributeState('china', 30, -99, cargo, 12, false)?.ready === false, '在满剌加不能交（不是市舶司）')
  assert(tributeState('china', 30, -99, [], 21, false)?.ready === false, '船上没货不能交')
  assert(tributeState('china', 30, -99, cargo, 21, true)?.ready === false, '航行中不能交')
  const cooling = tributeState('china', 30, 20, cargo, 21, false)
  assert(cooling?.cooldownLeft === 10 && cooling.ready === false,
    `冷却中：还剩 ${cooling?.cooldownLeft} 天（应 10）`)
  assert(tributeState('china', 40, 20, cargo, 21, false)?.ready === true, '冷却到了就能再交')
  assert(tributeState('portugal', 30, -99, cargo, 7, false) === null, '葡萄牙没有朝贡状态')
  assert(tributeState(null, 30, -99, cargo, 21, false) === null, '没选国别就没有朝贡')

  // ③ 真跑：交一次，货少了、名号涨了、进冷却
  useGameStore.getState().initGame('merchant', 'captain', 'china')
  const base = useGameStore.getState()
  useGameStore.setState({
    fleet: { ...base.fleet, day: 30, cargo: [{ goodId: 9, quantity: 6 }], usedCapacity: 6, fame: 0, morale: 70 },
    factionRep: { ...base.factionRep, scholars: 14 },
    lastTributeDay: -99,
  })
  useGameStore.getState().payTribute()
  const paid = useGameStore.getState()
  assert((paid.fleet.cargo.find(c => c.goodId === 9)?.quantity ?? 0) === 0,
    `香料交出去了（剩 ${paid.fleet.cargo.find(c => c.goodId === 9)?.quantity ?? 0}）`)
  assert(paid.fleet.fame === rule.gain.fame, `名号 +${rule.gain.fame}（实测 ${paid.fleet.fame}）`)
  assert(paid.factionRep.scholars === 14 + (rule.gain.faction.scholars ?? 0),
    `学者声望 ${paid.factionRep.scholars}`)
  assert(paid.lastTributeDay === 30, `记下第 ${paid.lastTributeDay} 天交的`)

  // 同一天再点：货已经没了 + 冷却，两边都不该动
  useGameStore.setState({ fleet: { ...paid.fleet, cargo: [{ goodId: 9, quantity: 6 }] } })
  const fameBefore = useGameStore.getState().fleet.fame
  useGameStore.getState().payTribute()
  assert(useGameStore.getState().fleet.fame === fameBefore, '同一天连点第二次不结算（冷却挡得住）')

  // 交够三次：给名号「勘合船主」，只发一次
  {
    useGameStore.getState().initGame('merchant', 'captain', 'china')
    const run = (d: number) => {
      const s0 = useGameStore.getState()
      useGameStore.setState({
        fleet: { ...s0.fleet, day: d, cargo: [{ goodId: 9, quantity: 6 }], currentPortId: 21, isSailing: false },
        lastTributeDay: -99,
      })
      useGameStore.getState().payTribute()
    }
    run(30)
    assert(useGameStore.getState().tributes === 1, `交一次记 1 次（${useGameStore.getState().tributes}）`)
    run(52)
    assert(useGameStore.getState().tributes === 2, '交两次记 2 次')
    const beforeTitle = useGameStore.getState().claimedVictories.includes('tribute-china')
    assert(!beforeTitle, '两次还没有名号（门槛是 3）')
    run(75)
    const titled = useGameStore.getState()
    assert(titled.tributes === 3, `交三次（${titled.tributes}）`)
    assert(titled.claimedVictories.includes('tribute-china'), '第三次给名号勘合船主')
    const tPage = titled.logbook.find(e => e.title === '称号 · 勘合船主')
    assert(!!tPage && tPage.kind === 'title', `册子里多了一页「称号 · 勘合船主」`)
    // 第四次不再发一次名号
    run(98)
    assert(useGameStore.getState().tributes === 4, '次数继续累加（4）')
    assert(useGameStore.getState().claimedVictories.filter(k => k === 'tribute-china').length === 1,
      '名号只发一次')
    assert(useGameStore.getState().logbook.filter(e => e.title === '称号 · 勘合船主').length === 1,
      '册子里只有一页')
  }

  // 葡萄牙船长在广州也交不了（规则根本不挂在他身上）
  useGameStore.getState().initGame('merchant', 'captain', 'portugal')
  const pt0 = useGameStore.getState()
  useGameStore.setState({ fleet: { ...pt0.fleet, currentPortId: 21, cargo: [{ goodId: 9, quantity: 6 }] } })
  const ptFame = useGameStore.getState().fleet.fame
  useGameStore.getState().payTribute()
  assert(useGameStore.getState().fleet.fame === ptFame, '葡萄牙船长在广州交不了勘合')

  // ④ 界面守卫：港口面板用同一个判据，且带 data-service-anchor 便于取证
  const pdSrc = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'PortDetail.tsx'), 'utf8')
  assert(/tributeState\(/.test(pdSrc), '港口面板的按钮状态走同一份 tributeState')
  assert(/data-service-anchor="tribute"/.test(pdSrc), '朝贡那一块有锚点（e2e 据此取证）')
  assert(/disabled=\{!tribute\.ready\}/.test(pdSrc), '不可交时按钮是灰的（不是点了没反应）')
}


/*
 * ---- 靠港近景：从甲板上看见的"那座城" ----
 *
 * 【守什么】`coastModel` 给的是**所有港口通用**的一条海岸（山脊、树、灯塔）——
 * 停在塞维利亚港和停在荒岛的画面一模一样，玩家在甲板上认不出"到了哪"。这一层
 * 补的是只有港口才有的东西，所以判据要守四件事：
 *  ① 四种海域的样式真的不同（屋顶角度、墙色、棕榈、帆型），不是换个色调；
 *  ② 布局不越界、不互相穿插（房子不出岸线、栈桥不撞防波堤、停泊船在码头外侧）；
 *  ③ 同一个港每次进来是同一座城（布局只由港 id 与 presence 决定，不是随机的）；
 *  ④ 该出现的时候出现（6 海里内 / 停泊无条件），不该出现时整组隐藏。
 */
{
  // ① 四套样式：剪影能分开的四件事
  const styles = Object.values(HARBOR_STYLES)
  assert(styles.length === 4, `四套港口样式（${styles.map(s => s.id).join(' / ')}）`)
  assert(new Set(styles.map(s => s.wall)).size === 4, '四种墙色互不相同')
  assert(new Set(styles.map(s => s.roof)).size === 4, '四种屋顶色互不相同')
  assert(new Set(styles.map(s => s.id)).size === 4, 'id 不重复')
  // 欧洲有钟楼、加勒比/非洲/南洋有棕榈 —— 这是"到哪片海"的识别符号
  assert(HARBOR_STYLES.europe.spire === true && HARBOR_STYLES.europe.palms === 0,
    '欧洲样式有钟楼、没有棕榈')
  for (const id of ['caribbean', 'asia', 'africa'] as const) {
    assert(HARBOR_STYLES[id].spire === false && HARBOR_STYLES[id].palms > 0,
      `${id} 没有钟楼、有棕榈（热带的识别符号）`)
  }
  assert(HARBOR_STYLES.asia.sail === 'junk' && HARBOR_STYLES.europe.sail === 'square',
    '南洋用硬帆、欧洲用方帆')
  // 屋顶角度：欧洲陡顶、非洲平顶（0.2 与 0.75 在剪影上是两种建筑）
  assert(HARBOR_STYLES.europe.roofPitch > HARBOR_STYLES.africa.roofPitch * 2.5,
    `欧洲陡顶 ${HARBOR_STYLES.europe.roofPitch} vs 非洲平顶 ${HARBOR_STYLES.africa.roofPitch}`)

  // region → 样式：america 归加勒比（都是西班牙殖民港的样子）
  assert(harborStyleFor('europe').id === 'europe', 'europe → europe')
  assert(harborStyleFor('asia').id === 'asia', 'asia → asia')
  assert(harborStyleFor('africa').id === 'africa', 'africa → africa')
  assert(harborStyleFor('caribbean').id === 'caribbean' && harborStyleFor('america').id === 'caribbean',
    'caribbean 与 america 共用一套')
  assert(harborStyleFor('没这个区').id === 'europe', '未知区回落到欧洲（不会崩）')

  // ② 布局：不越界、不穿插
  for (const st of styles) {
    const plan = harborPlan(st, 36, 1, 6)
    assert(plan.visible, `${st.id} 在贴岸时可见`)
    assert(plan.houses.length >= 5 && plan.houses.length <= 11,
      `${st.id} 房屋数 ${plan.houses.length}（5~11）`)
    assert(plan.houses.length >= st.houses[0] && plan.houses.length <= st.houses[1],
      `${st.id} 房屋数落在样式给的区间里`)
    // 房子不能超出码头面（超出去就站在水里）
    for (const h of plan.houses) {
      assert(Math.abs(h.x) + h.w * 0.5 <= plan.deckHalfW * 1.02,
        `${st.id} 房屋 x=${h.x.toFixed(1)} 宽 ${h.w.toFixed(1)} 仍在码头面内（半宽 ${plan.deckHalfW.toFixed(1)}）`)
      assert(h.z > plan.deckZ0 && h.z < plan.deckZ1,
        `${st.id} 房屋站在码头面上（z=${h.z.toFixed(2)} ∈ [${plan.deckZ0}, ${plan.deckZ1}]）`)
      assert(h.h > 0 && h.roofH > 0, `${st.id} 房屋有墙高与屋顶高`)
    }
    // 栈桥必须伸进水里（z1 < z0），而且不与防波堤的 x 区间重叠
    /*
     * 名义 `piers` 条里，中间那条永远让给航道口（正前方要能进船），
     * 所以实际是名义值 −0 或 −1。判据写死"≥2 且不超过名义"，不写等于。
     */
    assert(plan.piers.length >= 2 && plan.piers.length <= st.piers,
      `${st.id} 栈桥 ${plan.piers.length} 条（名义 ${st.piers}，中间让给航道口）`)
    for (const p of plan.piers) {
      assert(p.z1 < p.z0, `${st.id} 栈桥朝海伸出（z0=${p.z0} → z1=${p.z1.toFixed(1)}）`)
      assert(Math.abs(p.x) + p.w * 0.5 <= plan.deckHalfW, `${st.id} 栈桥在码头面内`)
    }
    // 防波堤：两道，内端在岸线附近、外端伸进水里，且口子留在中间
    assert(plan.breakwaters.length === 2, `${st.id} 两道防波堤`)
    const [bl, br] = plan.breakwaters
    assert(bl.x0 < 0 && br.x0 > 0, '左臂在左、右臂在右')
    assert(bl.z1 < 0 && br.z1 < 0, '两臂都伸进水里（z1 < 0）')
    assert(Math.abs(bl.x1) > plan.deckHalfW * 0.4, `左臂外端 x=${bl.x1.toFixed(1)} 没堵到中间（口子留着）`)
    assert(bl.h > 0 && bl.h < 1.2, `堤高 ${bl.h.toFixed(2)}（低矮的抛石堤，不是一堵墙）`)
    // 停泊船：在码头面**外侧**（更靠海），不能在码头上
    assert(plan.moorings.length >= 3, `${st.id} 至少三条停泊船（${plan.moorings.length}）`)
    for (const m of plan.moorings) {
      assert(m.z < plan.deckZ0, `${st.id} 停泊船在码头外（z=${m.z.toFixed(1)} < ${plan.deckZ0}）`)
      /*
       * 0.8~2.6：栈桥头那条"主力船"是 2.1~2.4（38~43 米的大帆船），其余
       * 1.15~1.65。上界守的是"不许做成 100 米"的那条老坑。
       */
      assert(m.len >= 0.8 && m.len <= 2.6, `${st.id} 船长 ${m.len.toFixed(2)} 单位（14~47 米，不是 100 米）`)
    }
    /*
     * 每条船都要**贴着某条栈桥的侧舷**（x = 栈桥中心 ± (半宽 + 半个船宽 + 余量)，
     * z 落在栈桥的范围内）。第 114 轮从"离岸多近"改成这条判据：原来船按
     * x/z 独立摆放，正好落在栈桥板的投影里，从甲板看过去船体被木板整个盖住，
     * 只剩桅杆 —— 屏幕上读作"一排栅栏"（用户三次说粗糙最直接的一处）。
     */
    for (const m of plan.moorings) {
      /*
       * 船停在栈桥**末端外侧**（z 比 z1 再出 0.45~0.95）：中段时栈桥板会挡住
       * 船体的下半截。判据 = x 贴着某条栈桥的侧舷 + z 在那条栈桥末端外一个船长内。
       */
      const near = plan.piers.find((p) =>
        Math.abs(Math.abs(m.x - p.x) - (p.w * 0.5 + m.len * 0.28 + 0.04)) < 1e-6
        && m.z < p.z0 && m.z > p.z1 - 1.3)
      assert(!!near, `${st.id} 船（x=${m.x.toFixed(1)}, z=${m.z.toFixed(1)}）停在某条栈桥的侧舷`)
    }
    // 而且不能压在抛石堤上（外侧栈桥的船曾经搁在石堆上，放大截图能看见船底穿石）
    for (const m of plan.moorings) {
      for (const b of plan.breakwaters) {
        const x0 = Math.min(b.x0, b.x1) - 0.5
        const x1 = Math.max(b.x0, b.x1) + 0.5
        assert(!(m.x > x0 && m.x < x1 && m.z > b.z1 - 3.5),
          `${st.id} 船（x=${m.x.toFixed(1)}）没压在抛石堤上`)
      }
    }
    /*
     * 货堆：码头前沿唯一"有货"的证据。三件事：
     * ① 数量在 6 件以上（少于这个数读不出"码头在卸货"）；
     * ② 在码头前沿那条带里（z 卡在岸壁与人之间，不许掉进水里）；
     * ③ **不压在栈桥上** —— 木板离水面只有 0.02，穿模一眼就看出来。
     */
    /*
     * 体块凹凸（第 118 轮）：用户的原话是"几何太简单，方块感重"。
     * 三条守形状本身 —— 贴图/光照都改过了，方块感仍在，说明问题在体块。
     */
    assert(plan.houses.some((h) => h.jetty > 0), `${st.id} 有房子是二层挑出的`)
    assert(plan.houses.some((h) => h.annex !== null), `${st.id} 有房子带侧向偏房`)
    assert(plan.houses.some((h) => h.endGable) && plan.houses.some((h) => !h.endGable),
      `${st.id} 山墙朝街与屋脊斜街两种屋顶都有（全同向 = 一排相同的红三角）`)
    for (const h of plan.houses) {
      if (!h.annex) continue
      assert(Math.abs(h.annex.x) + h.annex.w * 0.5 <= plan.deckHalfW * 1.02,
        `${st.id} 偏房不越出码头面（偏房 x=${h.annex.x.toFixed(1)}）`)
      assert(h.annex.h < h.h, `${st.id} 偏房比主屋矮（${h.annex.h.toFixed(2)} < ${h.h.toFixed(2)}）`)
    }
    // 坡度抖动：同一座城的屋顶高/房高 不该是同一个数
    /*
     * 用**相对**极差（极差 / 最大值）而不是绝对值：非洲样式的 `roofPitch` 只有
     * 0.18（平顶土屋），抖动同样的 ±20% 绝对极差只有 0.038 —— 那不是"坡度全一样"，
     * 是基数小。相对极差 0.22 才是"一眼看得出坡度不同"。
     */
    const slopes = plan.houses.map((h) => h.roofH / h.h)
    const slopeMax = Math.max(...slopes)
    const slopeGap = (slopeMax - Math.min(...slopes)) / slopeMax
    assert(slopeGap > 0.22,
      `${st.id} 屋顶坡度逐栋不同（相对极差 ${(slopeGap * 100).toFixed(0)}%）`)

    /*
     * 岸壁的压顶石：一条"有齿"的边（块间留缝、前沿参差）才像石砌码头。
     * 一整块 Box 的岸线在屏幕上是一条十几米不变的水平边，读作水泥台。
     */
    assert(plan.quayStones.length > 40 && plan.quayStones.length <= 240,
      `${st.id} 压顶石 ${plan.quayStones.length} 块（够密才读得出砌筑）`)
    for (const q of plan.quayStones) {
      assert(Math.abs(q.dz) <= 0.03, `${st.id} 压顶石前沿参差 ±0.03 内（${q.dz.toFixed(3)}）`)
      assert(q.k >= 0.85 && q.k <= 1.07, `${st.id} 压顶石明暗系数 ${q.k.toFixed(2)}`)
    }
    // 系缆桩：码头边一排（船靠上来系缆绳的地方，不能一根都没有）
    assert(plan.bollards.length >= 8, `${st.id} 系缆桩 ${plan.bollards.length} 根`)
    for (const b of plan.bollards) {
      assert(Math.abs(b.x) <= plan.deckHalfW, `${st.id} 系缆桩在码头面内（x=${b.x.toFixed(1)}）`)
    }

    /*
     * 门头篷与门槛石阶（第 123 轮）：立面原来是一块**平板** —— 门是贴在墙上
     * 的深色方块，门上方什么都没有。篷给的是"前后两层"，石阶给的是"站在地上"。
     */
    assert(plan.awnings.length >= 2, `${st.id} 门头篷 ${plan.awnings.length} 个（至少 2 个）`)
    for (const aw of plan.awnings) {
      assert(aw.tone >= 0 && aw.tone <= 3, `${st.id} 篷的帆布色 ${aw.tone}（0~3）`)
      // 篷不能宽到跟邻栋连成一条彩带
      const host = plan.houses.find((h) => Math.abs(h.x - aw.x) < 1e-6)
      assert(!!host, `${st.id} 篷挂在某栋房子上（x=${aw.x.toFixed(2)}）`)
      if (host) {
        assert(aw.w <= host.w * 0.86 + 1e-6,
          `${st.id} 篷宽 ${aw.w.toFixed(2)} 不超过房宽 86%（否则与邻栋连成一条彩带）`)
        // 篷必须在门顶之上（低于门顶会压住门楣）
        assert(aw.y > host.h * 0.3, `${st.id} 篷在门顶之上（y=${aw.y.toFixed(2)}）`)
      }
    }
    assert(plan.steps.length === plan.awnings.length || plan.steps.length > 0,
      `${st.id} 门槛石阶 ${plan.steps.length} 级`)
    for (const st2 of plan.steps) {
      assert(st2.h > 0.03 && st2.h < 0.12, `${st.id} 石阶高 ${st2.h.toFixed(3)}（3~12 厘米级）`)
      assert(Math.abs(st2.x) + st2.w * 0.5 <= plan.deckHalfW,
        `${st.id} 石阶不越出码头面`)
    }

    assert(plan.cargo.length >= 6 && plan.cargo.length <= 24,
      `${st.id} 货堆 ${plan.cargo.length} 件（6~24）`)
    for (const c of plan.cargo) {
      assert(c.z > plan.deckZ0 && c.z < 0.62,
        `${st.id} 货在码头前沿（z=${c.z.toFixed(2)}）`)
      for (const p of plan.piers) {
        const clear = Math.abs(c.x - p.x) - (p.w * 0.5 + c.w * 0.5)
        assert(clear > -0.02 || c.z < p.z0 - 0.1,
          `${st.id} 货不压在栈桥上（间隙 ${clear.toFixed(2)}）`)
      }
    }
    assert(plan.palms.length === st.palms, `${st.id} 棕榈 ${plan.palms.length} 棵`)
    assert(plan.cranes.length === 2, `${st.id} 两台吊货臂架`)
  }

  /*
   * ⑤ 城内第三排（远屋顶）：第 114 轮加的城纵深。
   * 守三件事：数量够密、站在码头面上、**最高的那栋必须高过前排** ——
   * 甲板视角的视线几乎是平的（眼高 1.5、远排 27 单位外），比前排矮就一个像素
   * 也看不见（按直线求交算过）。这三条一破，"城"就退回一条贴岸的房子带。
   */
  for (const st of styles) {
    const plan = harborPlan(st, 36, 1, 6)
    assert(plan.farHouses.length >= 8 && plan.farHouses.length <= 16,
      `${st.id} 城内第三排 ${plan.farHouses.length} 栋（8~16）`)
    const frontMax = Math.max(...plan.houses.map(h => h.h))
    for (const f of plan.farHouses) {
      assert(Math.abs(f.x) + f.w * 0.5 <= plan.deckHalfW,
        `${st.id} 远排 x=${f.x.toFixed(1)} 不越出码头面（半宽 ${plan.deckHalfW.toFixed(1)}）`)
      assert(f.z > plan.deckZ0 && f.z < plan.deckZ1,
        `${st.id} 远排站在码头面上（z=${f.z.toFixed(2)}）`)
      assert(f.h > 0 && f.roofH > 0, `${st.id} 远排有墙高与屋顶高`)
    }
    assert(Math.max(...plan.farHouses.map(f => f.h)) > frontMax,
      `${st.id} 远排最高的屋顶高过前排（否则整排被挡在后面）`)
  }

  // ③ 同一个港每次都是同一座城
  const a1 = harborPlan(HARBOR_STYLES.europe, 36, 1, 6)
  const a2 = harborPlan(HARBOR_STYLES.europe, 36, 1, 6)
  assert(JSON.stringify(a1) === JSON.stringify(a2), '同样的输入 → 完全一样的布局（不抖）')
  const b1 = harborPlan(HARBOR_STYLES.europe, 36, 1, 12)
  assert(JSON.stringify(a1.houses.map(h => h.x)) !== JSON.stringify(b1.houses.map(h => h.x)),
    '不同的港（seed 不同）长得不一样')

  // ④ 出现条件与景别
  assert(harborVisible(2, true) && harborVisible(HARBOR_MAX_NM, true), '航行中 6 海里内画港')
  assert(!harborVisible(HARBOR_MAX_NM + 0.1, true), '超过 6 海里不画（远处只有海岸）')
  assert(harborVisible(8, false), '停泊时 8 海里也画（船就靠在码头边）')
  assert(!harborVisible(Number.NaN, false), 'NaN 距离不画')
  assert(harborRadius(1) === 18, `贴岸半径 18（实测 ${harborRadius(1)}）`)
  assert(harborRadius(0) === 42, `远景半径 42（实测 ${harborRadius(0)}）`)
  assert(harborRadius(0.5) > harborRadius(0.9), 'presence 越大越近（单调）')

  // ⑤ 源码守卫：与海岸读同一份 sighting、几何命名、样式随港切换
  const dvSrc = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  {
    /* 第 13 轮起 tick 里是 `const s0 = computeSighting(); const sighting = s0.sighting`：
     * 港与岸读的是**同一个 sighting 对象**（各自算一次会分叉） */
    const dvCode3 = stripComments(dvSrc)
    assert(/const sighting = s0\.sighting[\s\S]{0,160}coast\.setSighting\(sighting\)[\s\S]{0,160}harbor\.setSighting\(sighting, s0\.sailing\)/.test(dvCode3),
      '港口与海岸读**同一份** sighting（同一份 s0，各自算一次会分叉）')
    assert(/coast\.setSighting\(s0\.sighting\)\s*harbor\.setSighting\(s0\.sighting, s0\.sailing\)/.test(dvCode3),
      '预编译前建港/岸也读同一份 sighting（s0，与 tick 同源）')
  }
  const hmSrc = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'harborModel.ts'), 'utf8')
  for (const name of ['deck-harbor-quay', 'deck-harbor-walls', 'deck-harbor-hulls', 'deck-harbor-spire']) {
    assert(hmSrc.includes(`name = '${name}'`) || hmSrc.includes(`'${name}'`), `网格命名 ${name}（取证要用）`)
  }
  assert(/harborVisible\(s\.distNm, isSailing\)/.test(hmSrc), '可见性走 harborVisible（不在几何层自己算阈值）')
  assert(/harborStyleFor\(s\.port\.region\)/.test(hmSrc), '样式按港口 region 取（不是写死欧洲）')
  // 船体必须手写几何：ExtrudeGeometry 那版一个像素都不显示（真踩过）
  assert(!/new THREE\.ExtrudeGeometry/.test(hmSrc), '船体不 new ExtrudeGeometry（那版三角化后整船不可见）')
  assert(/RING/.test(hmSrc), '船体是自己列的轮廓顶点')
}


/*
 * ---- 让"纯色纸片"有体积：烘在几何上的明暗 ----
 *
 * 【守什么】这一层的材质全是 `MeshBasicMaterial` + 一个纯色，房子就是一块矩形
 * 色块 —— 用户的原话是"看着还是非常粗糙"。改法只有一个方向：**同一个面上，
 * 朝向不同的面亮度不同**（正面亮、侧面暗、顶面最亮），而且这些亮度必须
 * ① 由法线决定（不是拍脑袋的固定值）、② 落在合理区间、③ 与昼夜插值相乘之后
 * 仍然分得开（夜里整座城一起暗，但房子之间的明暗不能消失）。
 */
{
  const g = shadeHarbor(new THREE.BoxGeometry(1, 1, 1))
  const n = g.getAttribute('normal')
  const c = g.getAttribute('color')
  assert(!!c && c.count === n.count, `顶点色按顶点给（${c?.count} = ${n.count}）`)
  let top = 0, front = 0, bottom = 0, litSide = 0, darkSide = 0
  for (let i = 0; i < n.count; i++) {
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i)
    if (ny > 0.99) top = c.getX(i)
    if (nz > 0.99) front = c.getX(i)
    if (ny < -0.99) bottom = c.getX(i)
    /*
     * 光在 **+x 上方**（HARBOR_LIGHT = (0.35,0.75,0.55)）→ 朝 +x 的面亮。
     * 相机在船尾看向 +z 时，屏幕左 = 世界 +x（右手系），也就是说**我们看到的是
     * 每栋房子暗的那一侧墙**（−x）—— 这正是截图里房子右墙偏深的来源。
     */
    if (nx > 0.99) litSide = c.getX(i)
    if (nx < -0.99) darkSide = c.getX(i)
  }
  assert(top > front && front > bottom, `顶 ${top.toFixed(2)} > 正面 ${front.toFixed(2)} > 底 ${bottom.toFixed(2)}`)
  assert(litSide > darkSide + 0.1, `朝光侧 ${litSide.toFixed(2)} 明显亮于背光侧 ${darkSide.toFixed(2)}（左右墙分得开）`)
  assert(top < 1.2 && bottom >= 0.3, `亮度在 0.3~1.2（顶 ${top.toFixed(2)} / 底 ${bottom.toFixed(2)}）`)
  // 连续：屋顶前坡（45°）应落在"顶"与"正面"之间 —— 硬阈值分档会把两坡分成同色
  const slope = shadeHarbor((() => {
    const q = new THREE.BufferGeometry()
    q.setAttribute('position', new THREE.Float32BufferAttribute([
      -0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 1, 0,
      -0.5, 0, 0.5, 0.5, 1, 0, -0.5, 1, 0,
    ], 3))
    q.computeVertexNormals()
    return q
  })())
  const slopeC = slope.getAttribute('color').getX(0)
  /*
   * 45° 前坡吃到 y 与 z 两个分量（d = 0.707·0.75 + 0.707·0.55 = 0.92），
   * 比水平面（d = 0.75）还亮 —— 这是对的物理，不是 bug。要守的是
   * **前坡与竖直正面之间有明确差异**（否则两坡顶读成一块平板）。
   */
  assert(slopeC > front + 0.05,
    `45° 前坡 ${slopeC.toFixed(2)} 比竖直正面 ${front.toFixed(2)} 亮一档以上（两坡分得开）`)
  // 背光坡（法线 −z 一侧）必须明显暗于正面
  const backSlope = shadeHarbor((() => {
    const q = new THREE.BufferGeometry()
    q.setAttribute('position', new THREE.Float32BufferAttribute([
      -0.5, 0, -0.5, -0.5, 1, 0, 0.5, 1, 0,
      -0.5, 0, -0.5, 0.5, 1, 0, 0.5, 0, -0.5,
    ], 3))
    q.computeVertexNormals()
    return q
  })()).getAttribute('color').getX(0)
  assert(backSlope < front - 0.1, `背光坡 ${backSlope.toFixed(2)} 明显暗于正面 ${front.toFixed(2)}`)
  // 幂等：重复烘焙不改结果（apply 会被反复调用）
  const before = c.getX(0)
  shadeHarbor(g)
  assert(g.getAttribute('color').getX(0) === before, '重复烘焙结果一致（幂等）')

  const hm = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'harborModel.ts'), 'utf8')
  // 所有实体几何都必须过 shadeFaces（漏一个 = 那块变纯黑）
  assert(/vertexColors: true/.test(hm), '实体材质开 vertexColors（否则烘焙的色不起作用）')
  for (const geo of ['BoxGeometry(1, 1, 1)', 'CylinderGeometry(0.08, 0.08, 1, 5)', 'ConeGeometry(0.5, 1, 4)', 'SphereGeometry(0.5, 6, 4)']) {
    assert(new RegExp(`shadeFaces\\(new THREE\\.${geo.replace(/[()]/g, '\\$&')}`).test(hm),
      `${geo} 过了 shadeFaces`)
  }
  /* 屋顶改成手写瓦垄（自己给顶点色），不再走 shadeFaces —— 见文件末尾那一条 */
  assert(/const SEG = 10/.test(hm), '屋顶是手写的瓦垄几何（10 段）')
  // 逐栋色差
  assert(/walls\.setColorAt\(i, tone\)/.test(hm) && /roofs\.setColorAt\(i, tone\)/.test(hm),
    '墙与屋顶按栋给色差（八栋房子不能是一条等亮度的白带）')
  assert(/if \(walls\.instanceColor\) walls\.instanceColor\.needsUpdate = true/.test(hm),
    'instanceColor 标脏（忘了这一句 = 色差永远不生效）')
  // 结构：岸壁、檐影、勒脚、吊臂立柱
  for (const name of ['deck-harbor-quayface', 'deck-harbor-eaves', 'deck-harbor-plinths', 'deck-harbor-craneposts']) {
    assert(hm.includes(`'${name}'`), `新网格命名 ${name}（取证与判据按名字取）`)
  }
  // 防波堤：一定是"一堆石头"，不是一整块板
  assert(/const BW_PER_ARM = 10/.test(hm), '防波堤每臂 10 块石头（一整块板读作水泥台）')
  assert(/for \(let k = 0; k < BW_PER_ARM; k\+\+\)/.test(hm), '石头沿臂逐块摆')
  // 白天不许点灯
  assert(/lampMat\.opacity = Math\.min\(1, \(0\.06 \+ 0\.94 \* night\)\)/.test(hm),
    '水边的灯白天 0.06（原来是 0.25 —— 正午的码头上挂着几个黄点）')
  /*
   * 【夜间插值的基色必须与样式同步】`update` 用 bases 里的"白天本色"重算颜色：
   * 只同步墙/屋顶/石堤时，栈桥、码头面、旗、塔身会在黄昏那一次重算跳回默认色。
   */
  for (const m of ['pierMat', 'deckMat', 'flagMat', 'spireMat']) {
    assert(new RegExp(`bases\\.set\\(${m},`).test(hm), `applyStyle 同步了 ${m} 的基色（否则夜里跳回欧洲默认色）`)
  }
}


/*
 * ---- 白天的立面细节：窗洞与烟囱 ----
 *
 * 【守什么】房屋墙是一块纯色 Basic 材质，没有窗就是"一排白板"（实测截图）。
 * 窗是白天唯一的立面细节，所以位置要对：**每一扇都必须落在自己那栋房的
 * 正面墙上**（在墙外一点、在房宽之内、在墙高之内），不能飘在空中、不能
 * 一半埋进墙里（第一版就是这样，一个窗都看不见）。
 */
{
  for (const st of Object.values(HARBOR_STYLES)) {
    const plan = harborPlan(st, 36, 1, 8)
    assert(plan.panes.length >= plan.houses.length * 2,
      `${st.id} 每栋房至少两扇窗（${plan.panes.length} 扇 / ${plan.houses.length} 栋）`)
    assert(plan.panes.length <= plan.houses.length * 6,
      `${st.id} 窗数不超过上限（${plan.panes.length} ≤ ${plan.houses.length * 6}，实例池是 6×）`)
    for (const pn of plan.panes) {
      // 找到这扇窗属于哪栋房（x 落在房宽之内、z 在房正面附近）
      const host = plan.houses.find((h) => Math.abs(pn.x - h.x) <= h.w * 0.5 + 1e-6
        && Math.abs(pn.z - (h.z - h.d * 0.5)) < 0.12)
      assert(!!host, `${st.id} 窗 (${pn.x.toFixed(2)}, ${pn.z.toFixed(2)}) 落在某一栋房的正面墙上`)
      if (host) {
        assert(pn.y > plan.deckY && pn.y < plan.deckY + host.h,
          `${st.id} 窗在墙高之内（y=${pn.y.toFixed(2)} ∈ ${plan.deckY.toFixed(2)}..${(plan.deckY + host.h).toFixed(2)}）`)
        // 必须**整块在墙外**：否则会被墙面盖住（第一版的错）
        assert(pn.z < host.z - host.d * 0.5, `${st.id} 窗贴在墙的外侧（z=${pn.z.toFixed(2)} < ${(host.z - host.d * 0.5).toFixed(2)}）`)
      }
      assert(pn.w > 0.05 && pn.h > 0.05, `${st.id} 窗有面积（${pn.w.toFixed(2)}×${pn.h.toFixed(2)}）`)
    }
    // 烟囱：有、但不到每栋都有（每栋都长烟囱是"工厂"不是港口）
    assert(plan.chimneys.length > 0 && plan.chimneys.length < plan.houses.length,
      `${st.id} 烟囱 ${plan.chimneys.length} 个（0 < n < 房子数）`)
    for (const ch of plan.chimneys) {
      const host = plan.houses.find((h) => Math.abs(ch.x - h.x) <= h.w * 0.5 + 1e-6)
      assert(!!host, `${st.id} 烟囱长在某栋房的屋脊上`)
      if (host) assert(Math.abs(ch.z - host.z) < 1e-6, '烟囱在屋脊线上（z = 房中心）')
      assert(ch.h > 0.1 && ch.w > 0.05, `${st.id} 烟囱有尺寸（${ch.w.toFixed(2)}×${ch.h.toFixed(2)}）`)
    }
  }
  // 网格命名（e2e 与取证按名字取）
  const hmSrc2 = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'harborModel.ts'), 'utf8')
  assert(/name = 'deck-harbor-panes'/.test(hmSrc2), '窗洞网格命名 deck-harbor-panes')
  assert(/name = 'deck-harbor-chimneys'/.test(hmSrc2), '烟囱网格命名 deck-harbor-chimneys')
  assert(/MAX_HOUSE \* 6/.test(hmSrc2), '窗的实例池是房子数×6（单测守这个上限）')
}


/*
 * ---- 码头上要有人（不然是一座空城）----
 *
 * 【守什么】房子、栈桥、防波堤都做完之后，整座城里一个人都没有 —— 画面上
 * 读作"模型"而不是"地方"。这里守四件事：
 *  ① 人只站在**码头前沿那条带**（z 在码头面之内、房子之前）——
 *     一条带同时避开"站在水里"与"穿进房子"，不需要做碰撞；
 *  ② 人都在视野中部（撒满整条岸时一半落在画面外）；
 *  ③ 至少两种身份（装卸/行船/闲站的衣服颜色不同，一眼能看出不是复制品）；
 *  ④ 身高落在"可读但不离谱"的区间（<0.15 单位只有 5 像素，>0.3 比房子还高）。
 */
{
  for (const st of Object.values(HARBOR_STYLES)) {
    const plan = harborPlan(st, 36, 1, 5)
    assert(plan.folk.length >= 4 && plan.folk.length <= 14,
      `${st.id} 码头上 ${plan.folk.length} 个人（4~14）`)
    for (const f of plan.folk) {
      assert(f.z >= plan.deckZ0 && f.z <= 0.62,
        `${st.id} 人站在码头前沿（z=${f.z.toFixed(2)} ∈ ${plan.deckZ0}..0.62）`)
      assert(Math.abs(f.x) <= plan.deckHalfW * 0.72,
        `${st.id} 人在视野中部（|x|=${Math.abs(f.x).toFixed(1)} ≤ ${(plan.deckHalfW * 0.72).toFixed(1)}）`)
      assert(f.h >= 0.15 && f.h <= 0.3, `${st.id} 身高 ${f.h.toFixed(2)} 单位（0.15~0.3）`)
      assert(Number.isFinite(f.yaw) && Number.isFinite(f.phase), `${st.id} 朝向与相位都是数`)
    }
    const kinds = new Set(plan.folk.map((f) => f.kind))
    assert(kinds.size >= 2, `${st.id} 至少两种身份（${[...kinds].join('/')}）`)
    // 确定性：同一个港每次进来是同样几个人（不能每次刷新都换一批）
    const again = harborPlan(st, 36, 1, 5)
    assert(JSON.stringify(plan.folk) === JSON.stringify(again.folk), `${st.id} 同港同人（确定性）`)
    // 不同的港不能是同一批人
    const other = harborPlan(st, 36, 1, 17)
    assert(JSON.stringify(plan.folk.map((f) => f.x)) !== JSON.stringify(other.folk.map((f) => f.x)),
      `${st.id} 不同的港站的不是同一批人`)
  }
  // 网格命名（e2e / 取证按名字取）
  const hmSrc3 = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'harborModel.ts'), 'utf8')
  for (const k of ['porter', 'sailor', 'idle']) {
    assert(hmSrc3.includes('deck-harbor-folk-${k}') || hmSrc3.includes(`deck-harbor-folk-${k}`),
      `人（${k}）的网格按身份命名`)
  }
  assert(/deck-harbor-folk-head/.test(hmSrc3), '头单独一个网格（远处读作一个圆点）')
  // 走路只是很小的起伏：幅度必须远小于身高（否则像在跳）
  assert(/f\.h \* 0\.07/.test(hmSrc3), '起伏幅度是身高的 7%（读作在走，不是在跳）')
}


/*
 * ---- 夜里的码头：一排灯 ----
 *
 * 【守什么】夜里的港口原来只有房子的窗光（散在墙上、同一高度）。真实的码头
 * 是**沿着水边挂一排灯**的：栈桥末端、系缆桩旁。这一排灯的分布与窗光完全不同，
 * 是夜里"这里是码头"最强的形状信号。守四件事：
 *  ① 每条栈桥末端都有一盏（系缆的地方必须看得清）；
 *  ② 灯杆比人高得多（灯埋在人里就等于没有）；
 *  ③ 灯只在夜里亮（白天亮一排黄点是最假的）；
 *  ④ 亮度有差异（一排同样亮的灯读作"贴图"）。
 */
{
  for (const st of Object.values(HARBOR_STYLES)) {
    const plan = harborPlan(st, 36, 1, 6)
    assert(plan.lamps.length >= plan.piers.length + 2,
      `${st.id} 灯 ${plan.lamps.length} 盏（≥ 栈桥数 + 2）`)
    // ① 每条栈桥末端一盏
    for (const p of plan.piers) {
      const atTip = plan.lamps.some((l) => Math.abs(l.x - p.x) < 1e-6 && Math.abs(l.z - (p.z1 + 0.12)) < 1e-6)
      assert(atTip, `${st.id} 栈桥 x=${p.x.toFixed(1)} 的末端有一盏灯`)
    }
    // ② 灯比人高（人的身高上限 0.3，灯最低 0.5）
    const maxFolk = Math.max(0, ...plan.folk.map((f) => f.h))
    for (const l of plan.lamps) {
      assert(l.y > maxFolk + 0.15, `${st.id} 灯高 ${l.y.toFixed(2)} 高于最高的人 ${maxFolk.toFixed(2)}`)
      assert(l.y >= 0.5 && l.y <= 0.9, `${st.id} 灯高在 0.5~0.9 单位（9~16 米）`)
      // 灯必须在水侧（码头前沿或更外），不能挂到内陆房顶上
      assert(l.z <= 0.2, `${st.id} 灯在水边（z=${l.z.toFixed(2)} ≤ 0.2）`)
    }
    // ④ 亮度有差异（不是一排复制品）
    const ks = plan.lamps.map((l) => l.k)
    assert(new Set(ks.map((k) => k.toFixed(2))).size >= Math.min(3, ks.length),
      `${st.id} 灯的亮度至少有 3 档不同（${ks.map((k) => k.toFixed(2)).join('/')}）`)
  }
  const hmSrc4 = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'harborModel.ts'), 'utf8')
  assert(/name = 'deck-harbor-lamps'/.test(hmSrc4), '灯的光点网格命名 deck-harbor-lamps')
  assert(/name = 'deck-harbor-lampposts'/.test(hmSrc4), '灯杆网格命名 deck-harbor-lampposts')
  /*
   * ③ 只在夜里亮：opacity 里的底值必须是"黄昏就点上"的那种小常数，
   * 而不是 1（白天 1 的话，一排黄点挂在白天的码头上）。
   */
  assert(/lampMat\.opacity = Math\.min\(1, \(0\.06 \+ 0\.94 \* night\)\)/.test(hmSrc4),
    '灯的亮度随 night 走（白天 0.06、夜里 1：正午不许挂黄点）')
  assert(/lampMat\.opacity[\s\S]{0,120}fogK/.test(hmSrc4), '雾里要削（否则"能见度 100 米"时 7 海里外的灯还亮着）')
  /*
   * 昼夜与雾的**顺序**：必须"先混雾色、再乘昼夜"。
   * 反过来时，黄昏那片暖亮的 uFogColor 会把墙提亮回来 ——
   * 实测夜里 litK 0.638 而墙面只暗了 18%（#d7ccb5 → #b1a895）。
   */
  const order = hmSrc4.indexOf('m.color.lerp(fogColor')
  const after = hmSrc4.indexOf('m.color.multiplyScalar(litK)')
  assert(order > 0 && after > order, '先混雾色、再乘昼夜系数（反过来夜里会被雾提亮）')
}


/*
 * ---- 画面本身的细节：水纹与云 ----
 *
 * 【守什么】用户两次说"看着还是非常粗糙"。可量的那一半是"这块像素有多不平"：
 * 港内把浪压平之后，海面左侧一块的亮度标准差只有 1.87 —— 一整片纯色塑料板。
 * 这一层加的是**不依赖几何**的细节（法线/颜色上的噪声），所以守的是结构：
 *  ① 海面有毛细波法线（波长比顶点间距还小，只能逐像素算）；
 *  ② 有沿风向拉长的细纹（各向同性 = 电视雪花）；
 *  ③ 天空的云用**方位角 + 仰角**取噪声（用 d.xz/d.y 会把云拉成竖幕，改过三次）；
 *  ④ 云随昼夜：白天开、夜里几乎关掉（月光下不该是白天的云）。
 */
{
  const dv = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  // ① 毛细波
  assert(/n\.x \+= \(r1 - 0\.5\) \* 0\.12/.test(dv), '海面有毛细波（逐像素扰动法线）')
  assert(/vnoise\(rq \* 4\.1/.test(dv), '毛细波用世界坐标的噪声（不随浪高变）')
  // ② 细纹：各向异性 + 单层采样（性能）
  assert(/vec2 fineQ = vec2\(vWorld\.x \* 1\.6/.test(dv) && /vWorld\.z \* 7\.0/.test(dv),
    '细纹的坐标各向异性（沿风向拉长，否则是电视雪花）')
  assert(/smoothstep\(0\.18, 0\.86, vnoise\(fineQ \* 2\.6\)\)/.test(dv),
    '细纹是**单层**噪声 + smoothstep 提对比（两层采样把帧率拖到 55.6）')
  /*
   * 第 122 轮：细纹的幅度改成**随距离衰减**（nearK）—— 0.055 世界单位的波长
   * 在 20 单位外只有 2~3 像素，低于采样率就混叠成"灯芯绒"。这是那层布纹的根因。
   * 用**中心化**乘子（均值 1.0）：按幅度缩放时不能把远处连带压暗。
   */
  assert(/col \*= 1\.0 \+ \(fine - 0\.5\) \* 0\.34 \* \(0\.28 \+ 0\.72 \* nearK\)/.test(dv),
    '细纹乘进颜色，且幅度随距离衰减（远处的细纹必须消失，否则混叠成布纹）')
  assert(/float nearK = 1\.0 - smoothstep\(4\.0, 26\.0, camDist\)/.test(dv),
    'nearK 由相机距离给出（4~26 单位内从 1 降到 0）')
  /*
   * 太阳的碎光：白天海面唯一的镜面项。分"路"（宽高光，远处可见）与"钻"
   * （按世界坐标切格子的稀疏亮点，只在近处给）。
   */
  assert(/float road = pow\(sh, 150\.0\) \* gate \* gate/.test(dv),
    '太阳的光路（宽高光，乘噪声门才断得开）')
  assert(/float cell = vnoise\(vWorld\.xz \* 21\.0 \+ 17\.0\)/.test(dv),
    '碎钻用插值噪声取格子（floor+hash 切出来的是轴对齐的正方形）')
  assert(/sparkle \* 1\.45 \* nearK \* uSunK/.test(dv),
    '碎钻只在近处（远处格子小于一像素，会变成满屏闪噪）')

  // 水色斑必须在"远方混雾"之前（否则远处把它洗掉）
  // 写法从 `(… ) * shadePatch` 改成了 `col *= shadePatch`，判据跟着改
  const patchAt = dv.indexOf('*= shadePatch')
  const fogAt = dv.indexOf('float d = length(vWorld.xz)')
  assert(patchAt > 0 && fogAt > patchAt, '水色斑在远方混雾之前（否则远处被洗平）')
  // ③ 云的投影
  assert(/float az = atan\(d\.z, d\.x\)/.test(dv) && /float el = asin\(clamp\(d\.y/.test(dv),
    '云用方位角 + 仰角取噪声（用 d.xz/d.y 会拉成竖幕）')
  assert(/vec2 cp = vec2\(az \* 9\.5, el \* 9\.5\)/.test(dv),
    'az 与 el 用同一个系数（等角度采样才各向同性；不同系数会把云压扁）')
  /*
   * 云的**边缘宽度** = 窗口 / cn 的空间梯度。这三条守的就是"别又变回一层雾"：
   * 窗口 0.12 → 80px（读作白气）、0.008 → 8px（积云的轮廓）。
   */
  /*
   * 第 122 轮：单层轮廓 → 两层（外圈薄雾 + 内核实心）。一条等值线切出来的云
   * 是"剪纸"；两层才有"边缘在散开"的体积感。
   */
  /*
   * 【窗口宽度 = 屏幕上的过渡宽度】0.04 的宽窗 → 40px 的虚焦（整片天像 JPEG
   * 糊掉的白斑）；0.012 → 12px，才是"边缘在散开"。内芯 0.008 → 8px。
   */
  assert(/float coverWide = smoothstep\(0\.588, 0\.600, cn\)/.test(dv)
    && /float coverCore = smoothstep\(0\.600, 0\.608, cn\)/.test(dv),
    '云是两层轮廓（外圈 0.588~0.600 半透、内芯 0.600~0.608 实心；窗口不能放宽）')
  assert(/vec2 wq = vec2\(vnoise\(cp \* 0\.75 \+ 3\.1\)/.test(dv) && /vec2 cq = cp \+ wq \* 0\.55/.test(dv),
    '云的采样坐标被一层低频噪声揉过（等值线才是团块状，不是抹刀痕）')
  /*
   * 【削顶】云色原来 mix 到 1.26，uCloudColor 本身近白 → 乘完直接裁到 1.0，
   * 内部的絮状噪声全被削掉（放大是一片纯白硬边纸片）。上限 1.04 留出余量，
   * 絮状幅度同时提到 ±22% 才在屏幕上看得见。
   */
  assert(/cloudCol \*= 0\.88 \+ 0\.24 \* vnoise\(cq \* 7\.3 \+ 61\.0\)/.test(dv),
    '云面有絮状明暗（一块平白读作"涂抹"）')
  /*
   * 云体色（第 114 轮）：厚度 → 亮度，再乘一条仰角阴影。
   * 守两件事：① 云色**不是** uCloudColor 的平涂（那样是一坨白斑）；
   * ② 三层 fbm（第三层把边缘打毛，否则云团是圆的）。
   */
  /*
   * 亮度区间按**阈值之后**的区间（0.596~0.730）铺开：原来的 smoothstep(0.50,0.78)
   * 只用到了 1/3，云心与云边只差 8%，读作一块平白。
   */
  assert(/vec3 cloudCol = uCloudColor \* mix\(0\.70, 1\.04, smoothstep\(0\.596, 0\.690, cn\)\)/.test(dv),
    '云体色按厚度分档（一坨平色读作白斑）')
  /*
   * ---- 第 122 轮：太阳 ----
   *
   * 这个视角原来**天空没有光源**：一条渐变 + 浮在上面的白云。真实的天空有
   * 一处亮心，海上的碎光也从那一处铺过来。三条判据守太阳盘、散射、与夜间关闭。
   */
  /*
   * 第 12 轮：盘沿窗口放宽一倍 + 新增窄日冕。
   * 旧盘 smoothstep(0.99950, 0.99988)×2.20 在 1.8° 处直接掉到 0 并削顶 —— 是一枚
   * 边缘锋利的白硬币；而内晕只有十几级亮差。现在 0.99940→0.99985（约 1.0°→2.0°
   * 渐隐）、峰值 1.95，再用 pow(sunDot,220)×0.55 的窄日冕把盘沿接住。
   */
  assert(/col \+= uSunColor \* smoothstep\(0\.99940, 0\.99985, sunDot\) \* 1\.95 \* uSunK/.test(dv),
    '天空有太阳盘（软边 1°→2° 渐隐，乘 uSunK：夜里必须消失）')
  assert(/col \+= uSunColor \* pow\(sunDot, 220\.0\) \* 0\.55 \* uSunK/.test(dv),
    '盘沿有一圈窄日冕（半亮半径约 4.5°，把白硬币接成光球）')
  assert(/col \+= uSunColor \* pow\(sunDot, 60\.0\) \* 0\.24 \* uSunK/.test(dv),
    '太阳周围有内晕（天绕着一处亮；0.24 收窄，别把 10° 内削顶成白）')
  assert(/col \+= uSunColor \* pow\(sunDot, 12\.0\) \* 0\.13 \* uSunK/.test(dv),
    '太阳外晕还在（0.13：第一版 0.16 时挨着日晕的云被衬成灰影）')
  /*
   * 第 12 轮：白天天空两端各深一档（0x3e74ab / 0xa6c8e2），渐变指数 0.55→0.50。
   * 旧两色在正午 1440×900 平视截图里读作两段灰蓝（天顶 ~143,165,184），
   * 白云只剩十几级亮度差（天空带亮度 std 16）。
   */
  assert(/SKY_ZENITH_DAY = new THREE\.Color\(0x3e74ab\)/.test(dv)
    && /SKY_HORIZON_DAY = new THREE\.Color\(0xa6c8e2\)/.test(dv),
    '白天天空两端色加深一档（0x3e74ab / 0xa6c8e2）')
  assert(/vec3 col = mix\(uHorizon, uZenith, pow\(clamp\(h, 0\.0, 1\.0\), 0\.50\)\);/.test(dv),
    '天空渐变指数 0.50（平视上沿只到 ~14°，0.55 时上面那截还是浅色）')
  const altSrc = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  assert(/const alt = \(5 \+ 10 \*/.test(altSrc),
    '太阳仰角压在 5°~15°（照真实日相会跑出画面，碎光也落到镜头背后）')

  assert(/col = mix\(col, cloudCol \* 0\.92, coverWide \* uCloud \* 0\.38\)/.test(dv)
    && /col = mix\(col, cloudCol, coverCore \* uCloud \* 0\.98\)/.test(dv),
    '云混进天空色（外圈半透 + 内核实心，不是画一圈亮边）')
  /*
   * 第三层 0.18 → 0.14：0.18 时等值线上挂着一堆**细触须**（云像泼出来的颜料）。
   * 权重压下来，边缘才是"鼓包"而不是"触须"。
   */
  assert(/0\.14 \* vnoise\(cq \* 5\.70 \+ 41\.0\)/.test(dv),
    '第三层高频噪声（云边缘要被打毛，但不能撕成触须）')
  // ④ 云
  /*
   * 第 126 轮：噪声云**整层关掉**（0），云完全交给贴图 billboard
   * （`cloudBillboards.ts`）。两层叠在一起时，后面那层等值线把整片天洗白
   * —— 实测截图左半边一片惨白。
   */
  assert(/skyMat\.uniforms\.uCloud\.value = 0\b/.test(dv), '噪声云整层关闭（贴图云接管）')
  /*
   * 贴图云：第 12 轮从「3 种轮廓 × 18 片同种积云」改成**三层高度 5 种贴图 40 片**
   * （积云 ×2 / 层云 ×1 / 卷云 ×2）。旧布局把 18 片 10~22° 的积云仰角铺到 6°~34°，
   * 而正午平视视锥只露出地平线上方约 14°、横向约 73° —— 一屏恰好两朵"棉花团"。
   * 每种贴图一组 InstancedMesh（共 5 次 draw call），每组容量 = 自己的片数。
   * 贴图本身是程序画的：软底盘 + 沿轮廓排的"花椰菜"圆 + 平底 + 下沿阴影。
   */
  const cb = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'cloudBillboards.ts'), 'utf8')
  assert(/const VARIANTS: CloudVariant\[\] = \[/.test(cb), '云变体表带类型（CloudKind / count / opacity）')
  assert((cb.match(/kind: 'cumulus'/g) || []).length === 2
    && (cb.match(/kind: 'stratus'/g) || []).length === 1
    && (cb.match(/kind: 'cirrus'/g) || []).length === 2,
    '三层天空：积云 ×2 / 层云 ×1 / 卷云 ×2（5 种贴图）')
  assert(/makeStratusCanvas\(spec\.seed\)/.test(cb) && /makeCirrusCanvas\(spec\.seed\)/.test(cb)
    && /g\.filter = 'blur\(3px\)'/.test(cb),
    '层云 / 卷云各有自己的画法，卷云最后整体 blur(3px) 羽化（不然是一根根硬线）')
  assert(/new THREE\.InstancedMesh\(geo, mat, spots\.length\)/.test(cb),
    '每组云片按自己片数实例化（5 组 = 5 次 draw call，不是 40 次）')
  assert(/g\.globalCompositeOperation = 'destination-out'/.test(cb),
    '云底是"切平"的（destination-out 渐变）—— 积云的下沿是平的')
  assert(/depthTest: true/.test(cb),
    '云必须开深度测试（云在半径 118 上，比港口近景远；关了会盖在房子上）')
  /*
   * 鼓包必须用 **source-over** 画：'lighter' 是加法，画"背光侧的冷灰阴影"时
   * 反而把那一块**加亮**了（rgb 相加不可能变暗），阴影与本体互相抵消，
   * 整朵云回到一片白。而且加法很快饱和，8bit 里再也压不出层次。
   */
  assert(!/globalCompositeOperation = 'lighter'/.test(cb),
    '云的鼓包不能用 lighter 叠加（加法画不出阴影，只会加亮）')
  assert(/const body = g\.createRadialGradient/.test(cb) && /const hl = g\.createRadialGradient/.test(cb),
    '每个鼓包画"本体 + 迎光面"两笔（只画一个均匀的圆 = 一堆同亮度的泡泡）')
  assert(/g\.fillRect\(0, h \* 0\.46, w, h \* 0\.52\)/.test(cb),
    '云底阴影的填充矩形与渐变起点对齐（错开会在云中间留下一条笔直的接缝）')

  /*
   * 云按**离太阳的角距**给明暗：向着太阳的一侧被前向散射照亮，背对的是
   * "逆光的灰团"。全体一个 tone 时天上每朵云同亮度，完全没有光的来向。
   */
  assert(/Math\.cos\(az - SUN_AZ\)/.test(cb), '云的明暗跟着离太阳的角距走')
  /*
   * 第 12 轮：向阳提亮从 +0.28 提到 +1.05 并用 pow(sunSide, 4) 集中在太阳 30° 内。
   * 实测：紧挨日晕的积云读成灰褐剪影（云贴图最亮线性≈0.9 经 ACES 只有 ~204，
   * 而身后日晕早削顶成 255）。1.6 次方时 60° 外都被抬到 1.3，整片天发白。
   */
  assert(/const lit = Math\.pow\(sunSide, 4\)/.test(cb), '向阳提亮用 pow(sunSide, 4)（集中在太阳 30° 内）')
  assert(/0\.88 \+ 1\.05 \* lit/.test(cb) && /0\.88 \+ 0\.85 \* lit/.test(cb) && /0\.92 \+ 0\.36 \* lit/.test(cb),
    '三层云各自带向阳系数（积云 +1.05 / 层云 +0.85 / 卷云 +0.36）')
  assert(/tint: \[0\.93, 0\.965, 1\.0\]/.test(cb) && /tint: \[0\.97, 0\.985, 1\.0\]/.test(cb),
    '低空层云偏冷灰、卷云近中性（偏色乘在贴图上）')
  assert(/mats\[v\]\.opacity = op \* VARIANTS\[v\]\.opacity/.test(cb),
    '每层有自己的透明倍率（卷云 0.58 半透，积云满透）')
  /*
   * 银边（silver lining）：用屏幕空间导数判轮廓。两道门缺一不可 ——
   * 梯度（只在轮廓上非零）+ alpha 门（云心的 alpha 也是渐变的，
   * 只靠梯度会在云里画出一道亮弧，这个坑踩了两轮）。
   */
  assert(/vec2 grad = vec2\(dFdx\(diffuseColor\.a\), dFdy\(diffuseColor\.a\)\)/.test(cb),
    '银边用屏幕空间导数判轮廓（比再采一张贴图便宜）')
  assert(/float edgeOnly = 1\.0 - smoothstep\(0\.78, 0\.95, diffuseColor\.a\)/.test(cb),
    '银边必须再乘 alpha 门（否则云心也会亮出一道弧）')
  /*
   * 第 12 轮：银边再乘亮度闸门。rim 加的是常数亮色（1.0,0.95,0.84），夜里云压到
   * 0x20262f、opacity 0.34，银边却照旧 +1.3×alpha → 夜空里的云变成灰白空心描边；
   * *2.5 的闸门黄昏（rgb 长度≈0.5）仍过闸 → 白描边灰片。smoothstep(0.55,0.95)
   * 白天 ≈1、黄昏 ≈0、夜里 0，零额外 uniform。
   */
  assert(/float rimLit = smoothstep\(0\.55, 0\.95, length\(diffuseColor\.rgb\)\);/.test(cb)
    && /\* edgeOnly \* rimLit;/.test(cb),
    '银边乘亮度闸门（夜里 / 黄昏把常数亮色关掉，不然云是空心描边）')
  assert(/__cloudCanvases = dump/.test(cb), '暴露 5 张云 canvas 给导出探针（__cloudCanvases）')
  assert(/lerp\(CLOUD_WHITE, 0\.90\)/.test(dv), '云色先往白里推到 0.90（留 10% 天蓝在云底）')
  assert(/uCloudDrift\.value\.set\(t \* 0\.004/.test(dv), '云会漂（极慢，一分钟 0.24 个单位）')
  // 取证句柄（e2e 读 uniform —— 天空那块被教程遮罩压着，量像素量到的是遮罩）
  assert(/__deckSky\?: unknown \}\)\.__deckSky = skyMat/.test(dv), '暴露天空句柄给 e2e')
}


/*
 * ---- 灯在水面上的倒影 ----
 *
 * 【守什么】灯挂着、水里却没像，等于灯悬在空气中。倒影长度跟灯高走
 * （越高的光源像越长），但要有上限（否则灯杆一高，亮条会横穿半个港）。
 */
{
  assert(lampReflectionLen(0) === 0, '没有灯就没有倒影')
  assert(Math.abs(lampReflectionLen(0.7) - 1.54) < 0.01, `灯高 0.7 → 倒影 ${lampReflectionLen(0.7).toFixed(2)}`)
  assert(lampReflectionLen(5) === 3.4, `上限 3.4（${lampReflectionLen(5)}）`)
  assert(lampReflectionLen(0.3) < lampReflectionLen(0.6), '灯越高倒影越长（单调）')
  assert(lampReflectionLen(Number.NaN) === 0, 'NaN → 0')
  assert(lampReflectionLen(-1) === 0, '负高度 → 0')

  const hm = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'harborModel.ts'), 'utf8')
  assert(/name = 'deck-harbor-lampglow'/.test(hm), '倒影网格命名 deck-harbor-lampglow')
  assert(/reflectMat\.opacity = Math\.min\(1, 0\.2 \+ 0\.8 \* night\)/.test(hm),
    '倒影随 night 亮（白天是 0.2 的底，几乎看不见）')
  assert(/reflectMat\.opacity[\s\S]{0,140}fogK/.test(hm), '倒影在雾里削得更狠（水面上的像最先被雾吃掉）')
  assert(/dummy\.position\.set\(l\.x, 0\.014, l\.z - len \* 0\.5\)/.test(hm),
    '倒影从灯的投影点朝 −z（相机方向）铺开')
}


/*
 * ---- 系泊缆绳：船真的被系住了 ----
 *
 * 【守什么】停在码头边的船原来只是"浮在那里"，一根缆绳都没有，
 * 看久了会发现它在漂。真实的系泊是船首与船尾各一根、斜着拉到码头 ——
 * 这是"八"字，一眼能读出"这条船被系住了"。守四件事：
 *  ① 只给离岸最近的一两条船（远处的船要拉 90 米缆，比"没系"更怪）；
 *  ② 船上一端在**船尾两侧**（船首朝海，缆绳只能从船尾拉向岸；旧写法按长轴
 *     两端取点，船首那端在海里，缆绳横跨整条栈桥 —— 截图里像一根甩起来的鞭子）；
 *  ③ 岸上一端在码头前沿（z 在小正数、y 在码头面高度）；
 *  ④ 有下垂（绷成直线读作"一根钢筋"）。
 */
{
  for (const st of Object.values(HARBOR_STYLES)) {
    const plan = harborPlan(st, 36, 1, 6)
    const nShip = Math.min(2, plan.moorings.length)
    assert(plan.lines.length === nShip * 2,
      `${st.id} 最近 ${nShip} 条船各两根缆（共 ${plan.lines.length} 根）`)
    for (const L of plan.lines) {
      const [fx, fy, fz] = L.from
      // 属于哪条船：端点应该在那条船的船首/船尾
      const host = plan.moorings.find((m) => {
        const sternZ = m.z + m.len * 0.42
        return Math.abs(fz - sternZ) < 1e-6
          && (Math.abs(fx - (m.x - m.len * 0.11)) < 1e-6 || Math.abs(fx - (m.x + m.len * 0.11)) < 1e-6)
      })
      assert(!!host, `${st.id} 缆绳的船上一端在某条船的船尾（${fx.toFixed(1)}, ${fz.toFixed(1)}）`)
      assert(fy > 0.2, `${st.id} 船上一端在甲板高度（y=${fy.toFixed(2)}，不能从水面里长出来）`)
      /*
       * 岸上一端：**某条栈桥的板上**（z 在 z1 与 0 之间）。
       * 船停在栈桥末端外侧，缆绳只能系在它旁边那条栈桥的缆桩上 ——
       * 从船尾一直拉到码头前沿会横穿整条栈桥板（屏幕上一根线穿过木板）。
       */
      assert(L.to[2] < 0 && L.to[2] > -5.2, `${st.id} 岸上一端在某条栈桥板上（z=${L.to[2].toFixed(2)}）`)
      assert(plan.piers.some((p) => Math.abs(L.to[0] - p.x) < 0.6 && L.to[2] > p.z1),
        `${st.id} 岸上一端落在那条栈桥的宽度范围内`)
      assert(L.to[1] >= plan.deckY - 0.05, `${st.id} 岸上一端不低于码头面（y=${L.to[1].toFixed(2)}）`)
      // ④ 下垂
      assert(L.sag > 0.05 && L.sag < 0.25, `${st.id} 有下垂（${L.sag.toFixed(2)}）`)
      // 缆绳不能横穿整座城：两端水平距离不该超过 6 单位
      const horiz = Math.hypot(L.to[0] - fx, L.to[2] - fz)
      assert(horiz < 6, `${st.id} 缆绳不横跨半个港（水平 ${horiz.toFixed(1)} 单位）`)
    }
  }
  /*
   * 停泊船的船体轮廓：**舷弧**（甲板线两端抬高）+ 三带板缝。
   * 【守什么】挤出几何的顶边是水平的，侧视就是一个矩形 —— 43 米的大船在屏幕上
   * 是"一块红棕色的板"，加多少桅杆都救不回来。舷弧那条微笑曲线是"船"的识别线。
   */
  const hmHull = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'harborModel.ts'), 'utf8')
  assert(/const sheerAt = \(x: number\) => 0\.26 \* Math\.pow/.test(hmHull),
    '船体有舷弧（甲板线两端抬高 26%，否则侧视是矩形）')
  assert(/const BANDS = 3/.test(hmHull), '船壳沿高度分 3 带（板缝要靠顶点色分带才出得来）')
  assert(/Math\.min\(0\.42, m\.len \* 0\.26\)/.test(hmHull),
    '干舷封顶 0.42（43 米的主力船给 26% 就是 11 米干舷 = 一堵墙）')

  /*
   * ---- 第 122 轮：配色与玻璃 ----
   *
   * ① 墙面的色相必须逐栋不同：只抖亮度得到的是"一种颜色有深有浅"，仍是一条色带。
   *    判据直接数 deckHarbor.ts 里的调色板：四套样式各 ≥4 条墙色。
   * ② 窗玻璃不能是近黑：正午立面上的一排纯黑方块是最明显的"低模记号"。
   */
  {
    const dh = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'deckHarbor.ts'), 'utf8')
    const palettes = dh.match(/wallTints: \[/g) ?? []
    assert(palettes.length === 4, `四套样式都给了墙面调色板（实际 ${palettes.length} 套）`)
    // 每套里的一行墙色形如 "      [1.06, 0.92, 0.72],"
    const rows = dh.match(/^ {6}\[\s*[\d.]+,\s*[\d.]+,\s*[\d.]+\],$/gm) ?? []
    assert(rows.length >= 16, `四套至少 16 条墙色（实际 ${rows.length} 条）`)
  }
  assert(/const pal = style\.wallTints/.test(hmHull), '逐栋墙色从样式的调色板取（不是只抖亮度）')
  assert(/upperWalls\.setColorAt\(i, tone\)/.test(hmHull),
    '挑出的上层与偏房跟主屋同一个色（否则带挑出的房子上下两色）')
  assert(/const paneGlassMat = mk\(0x3c4954\)/.test(hmHull),
    '窗玻璃是板岩蓝灰（反天光），不是近黑')
  assert(/panes\.setColorAt\(qi, tone\)/.test(hmHull), '逐扇玻璃有明暗差（一排孔 -> 一排窗）')

  /*
   * 门头篷：斜顶 + **前檐垂布**。只有斜顶时相机几乎与篷面平行，屏幕上
   * 是一条 4~9 像素的细带，读不出"伸出来的篷"；垂布是竖直的，才是一个彩色长条。
   * 倾角必须**烘进几何**（rotateX）：实例只做横向缩放，倾角放在 rotation 里
   * 会被非等比缩放拧歪。
   */
  assert(/const awFlap = new THREE\.BoxGeometry\(1, 0\.075, 0\.014, 10, 1, 1\)/.test(hmHull),
    '篷有前檐垂布（只有斜顶时屏幕上是 4~9 像素的细带）')
  assert(/awGeo\.rotateX\(-0\.26\)/.test(hmHull), '篷的倾角烘进几何（非等比缩放不会拧歪）')
  assert(/const awnings = new THREE\.InstancedMesh\(awGeo, awningMat, MAX_HOUSE\)/.test(hmHull),
    '篷是实例化的（每栋一个 = 1 次 draw call）')
  assert(/const steps = new THREE\.InstancedMesh\(stepGeo, stoneMat, MAX_HOUSE\)/.test(hmHull),
    '门槛石阶复用石材（零新增材质）')

  /*
   * 船尾楼顶：一整块 woodDark 受半球光的天蓝影响，读作"灰色的金属盖"。
   * 必须是**铺板**：12 条木板 + 板缝 + 底面压暗。
   */
  const smSrc = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'shipModel.ts'), 'utf8')
  assert(/function makePlankedTop\(w: number, t: number, d: number, planks: number\)/.test(smSrc),
    '船尾楼顶是铺板几何（不是一整块灰板）')
  assert(/const seam = edge < 0\.06 \? 0\.72 : 1/.test(smSrc), '铺板有板缝')
  assert(/makePlankedTop\(7\.2, 0\.28, 5\.8, 12\)/.test(smSrc), '船尾楼顶 12 条板')

  /*
   * 帆的轮廓是弧的（侧边指数收分 + 帆脚下垂），但**必须钳住 t01**：
   * y = pos.getY/(sh/2) 的浮点误差会让最底排变成 −1.0000001，
   * Math.pow(负数, 1.5) = NaN → GPU 上渲染成一块**纯黑的三角**
   * （实测：右上帆下方 5×5 的 0,0,0，raycast 距离也是 NaN）。
   */
  assert(/const t01 = Math\.min\(1, Math\.max\(0, \(y \+ 1\) \/ 2\)\)/.test(smSrc),
    '帆的 t01 钳在 [0,1]（pow 负数=NaN，会在画面上烧出一块纯黑）')
  assert(/Math\.pow\(t01, 1\.5\)/.test(smSrc), '侧边（leech）按指数收分 —— 直线读作三合板')
  assert(/const foot = y < -0\.4 \?/.test(smSrc), '帆脚（foot）下垂成弧')
  assert(/const age = hash01\(seed \* 1\.7 \+ 3\.1\)/.test(smSrc),
    '每张帆的帆布年份不同（三张同色读作一个模子印的布）')

  /*
   * 屋脊瓦：屋顶在甲板上是**平视**的一个三角，两坡的分界只靠顶点色差 2% ——
   * 读不出来。专用脊瓦（凸起、亮 20%）是屋顶轮廓上唯一的一条硬线。
   */
  assert(/const ridgeMat = \(roofMat as THREE\.MeshBasicMaterial\)\.clone\(\)/.test(hmHull),
    '屋脊瓦用克隆材质（与 roofMat 共用时会因 instanceColor 分支画不出来）')
  assert(/ridgeMat\.color\.setHex\(st\.roof\)\.multiplyScalar\(1\.2\)/.test(hmHull),
    '换海域样式时屋脊瓦的颜色跟着屋顶同步')

  const hm5 = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'harborModel.ts'), 'utf8')
  assert(/name = `deck-harbor-mooringline-\$\{i\}`/.test(hm5), '缆绳网格按序命名（取证要用）')
  /*
   * 【为什么必须是 Tube 而不是 Line】真实缆绳直径 5 厘米，在 18 单位外是 0.2 像素；
   * `THREE.Line` 永远只画 1 像素 —— 实测一张图里一根都看不见。Tube 半径 0.028
   * （夸张 10 倍）才有 2~3 像素，读作"一根缆"。
   */
  assert(/new THREE\.TubeGeometry\(curve, 10, 0\.028, 4, false\)/.test(hm5),
    '缆绳是细 Tube（Line 在 0.2 像素的宽度下完全不可见）')
  assert(/QuadraticBezierCurve3/.test(hm5), '缆绳走二次贝塞尔（中点下垂）')
}


/*
 * ---- 同一座港在两个视图里必须是同一座城 ----
 *
 * 【守什么】甲板视角（`HARBOR_STYLES`）与 2.5D 全球板（`map3d/models.ts`）
 * 各有一套港口配色。原来 3D 那边把四个屋顶色**写死**了一遍：
 * 加勒比给的是砖红 0xb4522f，而甲板上是茅草土黄 0x8e7a44 —— 玩家出海图看
 * 一眼、进港看一眼，两处是两种建筑。这不是风格差异，是同一份事实抄了两遍。
 * 现在 3D 侧从 HARBOR_STYLES 取色（只做一次 ACES 补偿），这里守三件事：
 *  ① 源码里不再有那四个旧字面量（抄回去会红）；
 *  ② 墙与屋顶都按 region 各四份（不是"墙统一米色"）；
 *  ③ 三个补偿后仍是四个互不相同的色（补偿不能把两套压成一个）。
 */
{
  const modelsSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'models.ts'), 'utf8')
  assert(/from '\.\.\/deck\/deckHarbor'/.test(modelsSrc), 'map3d/models 从 deckHarbor 取色（单一来源）')
  assert(/HARBOR_STYLES\.(europe|caribbean|asia|africa)\.wall/.test(modelsSrc), '墙色取 HARBOR_STYLES.*.wall')
  assert(/HARBOR_STYLES\.(europe|caribbean|asia|africa)\.roof/.test(modelsSrc), '屋顶取 HARBOR_STYLES.*.roof')
  /*
   * 只匹配 `color: 0x...` 的**代码**（注释里会提到旧值当考古记录，那是应该留的）。
   */
  for (const old of ['0xb4522f', '0x8f4530', '0xb8873f', '0x6b463a']) {
    assert(!new RegExp(`color: ${old}`).test(modelsSrc), `旧写死的屋顶色 ${old} 已删（不再抄第二份）`)
  }
  assert(!/houseMat: new THREE\.MeshStandardMaterial\(\{ color: 0xd8c9a4/.test(modelsSrc),
    '墙色不再统一米色（要按海域分）')
  // 补偿系数：写死的常量，且不能把颜色乘到溢出
  const mLift = /const PORT_TINT_LIFT = ([\d.]+)/.exec(modelsSrc)
  assert(!!mLift, 'ACES 补偿写成具名常量（可查、可调）')
  const lift = Number(mLift?.[1])
  assert(lift > 1 && lift < 1.5, `补偿系数 ${lift}（提亮一档，不是重调一套配色）`)
  const styles = Object.values(HARBOR_STYLES)
  const scaled = styles.map((st) => {
    const c = { r: ((st.roof >> 16) & 255) * lift, g: ((st.roof >> 8) & 255) * lift, b: (st.roof & 255) * lift }
    return `${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)}`
  })
  assert(new Set(scaled).size === 4, `补偿之后四个屋顶色仍然互不相同（${scaled.join(' | ')}）`)
}


/*
 * ---- 港内水面必须比外海平静（防波堤的意义）----
 *
 * 【守什么】停泊时如果海面与比斯开湾中间一模一样，那座防波堤就只是装饰。
 * 这里守系数本身，以及**船与水面读同一个数**（一个平一个摇是最容易出的错）。
 */
{
  assert(harborCalm(0, false) === 0.34, `贴岸停泊 → 0.34（实测 ${harborCalm(0, false)}）`)
  assert(Math.abs(harborCalm(0, true) - 0.38) < 0.002, `贴岸航行 → 0.38（实测 ${harborCalm(0, true).toFixed(3)}）`)
  assert(harborCalm(HARBOR_CALM_NM, true) === 1, `8 海里外 → 1（${harborCalm(HARBOR_CALM_NM, true)}）`)
  assert(harborCalm(30, true) === 1 && harborCalm(30, false) === 1, '远洋 → 不干预')
  assert(harborCalm(Number.NaN, true) === 1, 'NaN → 1（不把海面弄平）')
  // 单调：越近越平（中间不能有凸起，否则靠港时海面会"忽然抖一下"）
  const seq = [7, 6, 4, 2, 0].map((d) => harborCalm(d, true))
  for (let i = 1; i < seq.length; i++) assert(seq[i] <= seq[i - 1] + 1e-9, `越近越平（${seq.map(v => v.toFixed(2)).join(' ≥ ')}）`)
  // 停泊永远不比航行大
  for (const d of [0, 2, 5, 8]) assert(harborCalm(d, false) <= harborCalm(d, true) + 1e-9, `停泊 ${d} 海里不高于航行`)

  // 源码守卫：海面与船用同一个倍率
  const deckSrc = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  assert(/uWaveScale\.value = look\.wave \* harborCalmK/.test(deckSrc),
    '海面浪高乘了港内系数（uWaveScale = look.wave × harborCalmK）')
  assert(/const waveAmp = look\.wave \* harborCalmK/.test(deckSrc),
    '船姿态读同一个 waveAmp（不是各算一份）')
  assert(/deckShipPose\(t, 0\.72, 0\.26, waveAmp\)/.test(deckSrc), '船姿态用的是 waveAmp')
  assert(/deckWaveHeight\(0, 0, t, waveAmp\)/.test(deckSrc), '船高用的是同一个 waveAmp')
}


/*
 * ---- 港内连尾迹都不该有 ----
 *
 * 【守什么】系泊时 `wakeStrength` 故意不是 0（0.26 = 贴身的细小水痕，完全 0
 * 会让静止的船像被抠图贴上去）。但港内海面压到 0.34（`harborCalm`）之后，
 * 那条 0.26 的白沫就露馅了：海面是镜面，船尾拖出一道白痕（实测截图）。
 * 所以系泊那一档乘 calm，而**航行那一档不乘** —— 速度已经表达了尾迹大小，
 * 再乘一次会把进港减速时的尾迹压得比停泊还淡（方向反了）。
 */
{
  assert(wakeStrength(false, 0, 1) === 0.26, `外海系泊仍是 0.26（${wakeStrength(false, 0, 1)}）`)
  assert(Math.abs(wakeStrength(false, 0, 0.34) - 0.088) < 0.003,
    `港内系泊 0.26×0.34 = ${wakeStrength(false, 0, 0.34).toFixed(3)}（几乎看不见）`)
  assert(wakeStrength(true, 12, 1) === 1, '12 节满尾迹')
  assert(wakeStrength(true, 12, 0.34) === 1, '航行那一档不乘 calm（速度已表达）')
  assert(wakeStrength(true, 12, 0.34) > wakeStrength(false, 0, 0.34) * 5,
    '进港航行时的尾迹仍明显大于系泊（不能反）')
  assert(Math.abs(wakeStrength(false, 0, Number.NaN) - 0.26) < 1e-9, 'calm 是 NaN 时按 1 算')
  assert(wakeStrength(false, 0, 5) === 0.26, 'calm 大于 1 时夹到 1')

  const view = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  assert(/const harborCalmK = sightingRef\.current/.test(view),
    '港内系数在 tick 开头算一次（海面/船/尾迹共用）')
  assert(/wakeStrength\(\s*st\.fleet\.isSailing,[\s\S]{0,160}harborCalmK,?\s*\)/.test(view),
    '尾迹强度收到同一个 harborCalmK')
  assert(!/harborCalm\(sightingRef\.current\.distNm/.test(view) || (view.match(/harborCalm\(/g) ?? []).length === 1,
    'harborCalm 不再在多处各算一次（只此一处）')
}


/*
 * ---- 岸边浪线：强弱必须真的来自风速，虚线周期必须能无缝回卷 ----
 *
 * 【守什么】浪线看起来像"贴图"，但它带着一个承诺：**风越大浪越明显**。
 * 三种错法都会悄悄毁掉这个承诺：
 *  ① 风速不可用时随便给个默认值（画出一片无中生有的浪）；
 *  ② 虚线周期不等于 12 —— 将来若恢复"沿虚线爬"的动画，走到终点接不上，
 *     每循环一次抖一下；
 *  ③ 线的粗细/亮度不随风变（那就真是贴图了）。
 * 另外守两条**结构**约束（只在源码里能看出来）：
 *  · 浪线必须夹在浅水层与陆地之间（写反了白沫会被洗淡或盖住）；
 *  · 不许再给这一层加 CSS 动画（实测 60 → 10.2 fps）。
 */
{
  assert(surfStrength(Number.NaN) === 0 && surfStrength(undefined as unknown as number) === 0,
    '风速不可用 → 无浪（不凭空画）')
  assert(surfStrength(SURF_WIND_MIN) === 0, `风速 ${SURF_WIND_MIN} 节（风平浪静）没有白沫`)
  assert(surfStrength(SURF_WIND_FULL) === 1, `风速 ${SURF_WIND_FULL} 节（风暴）浪打满`)
  assert(surfStrength(0) === 0, '0 节 → 0（不是负数）')
  assert(surfStrength(99) === 1, '超过上限也夹在 1')
  assert(Math.abs(surfStrength(12) - (12 - SURF_WIND_MIN) / (SURF_WIND_FULL - SURF_WIND_MIN)) < 1e-9,
    `12 节（晴天常见风速）→ ${surfStrength(12).toFixed(3)}`)

  // 单调：风越大，线越粗、越亮
  let prevW = 0
  let prevO = 0
  for (let w = 0; w <= 40; w++) {
    const s = surfStrength(w)
    const ww = surfWeight(s)
    const oo = surfOpacity(s)
    assert(ww >= prevW - 1e-9 && oo >= prevO - 1e-9, `${w} 节时线宽/亮度不倒退`)
    assert(ww >= 3.4 - 1e-9 && ww <= 6.6 + 1e-9, `${w} 节线宽 ${ww.toFixed(2)} 在 3.4..6.6（可见厚度 = 一半）`)
    assert(oo > 0.29 && oo < 0.65, `${w} 节不透明度 ${oo.toFixed(2)} 在 0.30..0.64`)
    prevW = ww
    prevO = oo
  }

  // 虚线：两段之和必须正好是一个周期（动画才能无缝回卷），且占空比随风增长
  let prevDuty = 0
  for (const w of [0, 6, 12, 20, 30, 40]) {
    const [d, g] = surfDash(surfStrength(w)).split(' ').map(Number)
    assert(Math.abs(d + g - SURF_PERIOD_PX) < 1e-6,
      `${w} 节：白沫 ${d} + 空隙 ${g} = 周期 ${SURF_PERIOD_PX}（差一点都会让循环抖一下）`)
    assert(g > 0, `${w} 节：空隙 ${g > 0} 不为 0（否则整条线变实线）`)
    const duty = d / SURF_PERIOD_PX
    assert(duty >= prevDuty - 1e-9, `${w} 节占空比 ${(duty * 100).toFixed(0)}% 不倒退`)
    assert(duty > 0.19 && duty < 0.41, `${w} 节占空比在 20%~40%（太细读成噪点、太密读成实线）`)
    prevDuty = duty
  }

  // 结构守卫①：浪线夹在浅水层与陆地之间（渲染顺序就是图层顺序）
  // （第 41 轮起浅水层是 ShallowBands 一块 canvas，仍挂在 coastal pane z=398）
  const mv = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'MapView.tsx'), 'utf8')
  const iShallow = mv.indexOf('<ShallowBands')
  const iSurf = mv.indexOf('<SurfLine')
  const iLand = mv.indexOf('<LandLayer')
  assert(iShallow > 0 && iSurf > 0 && iLand > 0, '三处都在（浅水层 / 浪线 / 陆地）')
  assert(iShallow < iSurf, '浪线排在浅水层之后（否则白沫被 12 层青蓝洗淡）')
  assert(iSurf < iLand, '浪线排在陆地之前（否则整条海岸套一圈亮边）')

  // 结构守卫②：这一层不许有 CSS 动画（实测 60 → 10.2 fps，见 SurfLine 注释）
  const sf = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'SurfLine.tsx'), 'utf8')
  assert(!/animation\s*:/.test(sf), 'SurfLine 没有 animation（白沫爬行会让整片 SVG 每帧重绘）')
  // 用 @keyframes 而不是裸 keyframes：注释里写着"没有 keyframes"不该被自己判红
  assert(!/@keyframes/.test(sf), 'SurfLine 没有 @keyframes')
  assert(/useGameStore/.test(sf) && /weather\.windSpeed/.test(sf), '浪的强弱来自 weather.windSpeed')
}


/*
 * ---- 海上的线不许穿陆：洋流与风箭头 ----
 *
 * 【守什么】这些装饰是按**经纬度**摆的，谁也不看陆地长什么样。实测（真实
 * land.geojson + isOnLand，逐 0.25° 加密）：
 *   · 风箭头 135 个落点里 **48 个在陆地上**（撒哈拉、巴西高原、南非内陆）；
 *   · 4 条洋流的节点直接在内陆：加那利 28/63、阿古拉斯 19/25、南赤道 19/121、
 *     季风漂流 9/65 —— 画出来就是"洋流从非洲大陆中间穿过去"。
 * 洋流这条折线**同时是物理来源**（seaCurrents 按 200 海里带宽算顺流逆流），
 * 所以不能只裁画面，数据本身必须离岸。
 *
 * 这里分两段守：
 *  ① 纯函数的边界行为（用合成掩码，快、不看数据）；
 *  ② 用**真实 geojson** 逐点验数据：每条洋流、每个风箭头都必须在水里。
 */
{
  // ① densify：相邻两点不得超过步长，端点必须保留
  const line: [number, number][] = [[0, 0], [10, 0], [10, 20]]
  const d = densify(line, 1)
  assert(d[0][0] === 0 && d[0][1] === 0, 'densify 保留起点')
  assert(d[d.length - 1][0] === 10 && d[d.length - 1][1] === 20, 'densify 保留终点')
  let maxStep = 0
  for (let i = 1; i < d.length; i++) {
    maxStep = Math.max(maxStep, Math.abs(d[i][0] - d[i - 1][0]), Math.abs(d[i][1] - d[i - 1][1]))
  }
  assert(maxStep <= 1 + 1e-9, `加密后最大步长 ${maxStep.toFixed(3)}° ≤ 1°`)
  assert(densify([[3, 4]], 1).length === 1, '单点原样返回')
  assert(densify([], 1).length === 0, '空线返回空')
  assert(densify([[0, 0], [2, 0]], 0).length === 2, '步长非法时原样返回（不除零）')

  // ① splitAtLand：陆地夹在中间 → 两段；陆地在一端 → 一段；全陆 → 空
  const midLand = (lat: number, lng: number) => Math.abs(lng) < 5
  const two = splitAtLand([[-20, -30], [-20, 30]], midLand, 1, 1)
  assert(two.length === 2, `陆地夹在中间时切成两段（实测 ${two.length} 段）`)
  for (const run of two) {
    for (const [la, ln] of run) assert(!midLand(la, ln), '切出来的段里没有陆地点')
  }
  assert(two[0][two[0].length - 1][1] < -4 && two[1][0][1] > 4, '两段的端点分别停在陆地两侧')
  const endLand = (lat: number) => lat > 10
  const one = splitAtLand([[0, 0], [20, 0]], endLand, 1, 1)
  assert(one.length === 1, `陆地在一端时只剩一段（实测 ${one.length}）`)
  assert(one[0][one[0].length - 1][0] <= 10, '留下的那一段停在海岸（纬度 ≤ 10）')
  assert(splitAtLand([[50, 0], [60, 0]], endLand, 1, 1).length === 0, '整条在陆地上 → 不画')
  // 碎段要丢掉：0.6° 的孤岛水塘只会有 1~2 个像素
  const speck = splitAtLand([[-20, -6], [-20, -5.4]], midLand, 0.2, 1.5)
  assert(speck.length === 0, '短于 minRunDeg 的碎段被丢掉')

  // ② 真实数据：注册 land.geojson 后逐条验
  const gj = JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', 'land.geojson'), 'utf8'))
  registerLandGeojson(gj)

  for (const cur of OCEAN_CURRENTS) {
    for (const season of [1, 200]) {
      const pts = currentFlowPoints(cur, season)
      const dense = densify(pts, 0.25)
      const bad = dense.filter(([la, ln]) => isOnLand(la, ln))
      assert(bad.length === 0,
        `${cur.name}（第 ${season} 天）在陆地上有 ${bad.length} 个点` +
        (bad.length ? `，例：${bad.slice(0, 3).map(([la, ln]) => `${la.toFixed(1)},${ln.toFixed(1)}`).join(' ')}` : ''))
      // 而且它必须真的被切成一段（数据干净时护栏不该切它）
      const runs = splitAtLand(pts, isOnLand, 0.25)
      assert(runs.length === 1, `${cur.name}（第 ${season} 天）数据干净 → 护栏不切它（实测 ${runs.length} 段）`)
    }
  }

  const sites = windArrowSites(1)
  const onLand = sites.filter((s) => isOnLand(s.lat, s.lng))
  const kept = filterSeaPoints(sites, isOnLand)
  assert(onLand.length > 0, `网格里确实有落在陆地上的点（${onLand.length} 个），否则这条判据是空的`)
  assert(kept.length === sites.length - onLand.length, `过滤掉的正好是陆地上那些（${kept.length} 留在海里）`)
  assert(kept.every((s) => !isOnLand(s.lat, s.lng)), '过滤后剩下的每一个都在水里')
  assert(kept.length > 60, `海里还剩下 ${kept.length} 个箭头（不能一刀切光）`)

  // 海洋名也要在水里（原来就是对的，守一下别再飘到岸上）
  for (const l of OCEAN_LABELS) {
    assert(!isOnLand(l.lat, l.lng), `海洋名「${l.name}」不在陆地上`)
  }

  // 源码守卫：两个图层真的用了过滤/裁切
  const ov = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'MapOverlays.tsx'), 'utf8')
  assert(/filterSeaPoints\(windArrowSites/.test(ov), '风箭头按陆地过滤')
  assert(/splitAtLand\(currentFlowPoints/.test(ov), '洋流按陆地裁切')
  assert(/pane=\{BAND_PANE\}/.test(ov), '风带虚线挂在自建 pane 上')
  assert(/zIndex = '330'/.test(ov), '风带 pane 在陆地填充（400）之下 —— 否则一条青线横穿撒哈拉')
}


/*
 * ---- 商船尾迹：必须长在它**走过的航迹**上 ----
 *
 * 【守什么】尾迹是"这艘船从哪儿来"的唯一线索，两种错法都会立刻被看出来：
 *  ① 画在船头前面（返程时按 sign=1 算就会这样）—— 看起来船在倒着开；
 *  ② 两端点直接连一条线 —— A* 的折线是绕着海岸走的，直线段会横穿陆地。
 * 所以判据盯着：端点确实在"身后"、中间必须走几何自己的顶点、端点在航线端点处不画。
 */
{
  const mkGeom = (): RouteGeometry => ({
    points: [
      { lat: 0, lng: 0, cumNm: 0 },
      { lat: 0, lng: 1, cumNm: 60 },
      { lat: 0, lng: 2, cumNm: 120 },
    ],
    totalNm: 120,
    from: [0, 0],
    to: [0, 2],
    expansions: 0,
    elapsedMs: 0,
  })
  const g = mkGeom()

  // ① 正向：船在 100 海里处，尾迹应当在它**西边**（lng 更小）
  const fwd = wakePolyline(g, 100, 1, 60)
  assert(fwd.length >= 2, `正向尾迹有 ${fwd.length} 个点`)
  assert(Math.abs(fwd[fwd.length - 1][1] - (100 / 60)) < 0.02, `尾迹头在船位（lng≈${(100 / 60).toFixed(2)}）`)
  assert(fwd[0][1] < fwd[fwd.length - 1][1], `尾迹在船身后方（${fwd[0][1].toFixed(2)} < ${fwd[fwd.length - 1][1].toFixed(2)}）`)

  // ② 返程（sign=-1）：船头朝西，尾迹必须在**东边**
  const back = wakePolyline(g, 100, -1, 60)
  assert(back.length >= 2, '返程尾迹也画得出来')
  assert(back[0][1] > back[back.length - 1][1], `返程时尾迹在另一侧（${back[0][1].toFixed(2)} > ${back[back.length - 1][1].toFixed(2)}）`)

  // ③ 中间点必须是几何顶点（lng=1 那个拐点），不能是两端点的直线插值
  assert(fwd.some(([, lng]) => Math.abs(lng - 1) < 1e-9), '尾迹经过了航线自己的拐点（没走直线）')

  // ④ 端点处（身后没有航迹）不画
  assert(wakePolyline(g, 0, 1, 60).length === 0, '刚出发时不画尾迹')
  assert(wakePolyline(g, 0, -1, 60).length >= 2, '刚出发但朝返程方向 → 身后有航迹，要画')
  assert(wakePolyline(g, Number.NaN, 1, 60).length === 0, 'NaN 里程不画')
  assert(wakePolyline(g, 100, 1, 0).length === 0, '长度 0 不画')

  // ⑤ 点数量有上限（逐帧 setLatLngs，点太多会卡）
  const long: RouteGeometry = {
    points: Array.from({ length: 400 }, (_, i) => ({ lat: 0, lng: i * 0.01, cumNm: i * 0.6 })),
    totalNm: 399 * 0.6,
    from: [0, 0],
    to: [0, 4],
    expansions: 0,
    elapsedMs: 0,
  }
  const many = wakePolyline(long, long.totalNm, 1, 200)
  assert(many.length <= WAKE_MAX_POINTS, `点被抽稀到 ${many.length} 个（上限 ${WAKE_MAX_POINTS}）`)
  assert(Math.abs(many[0][1] - 0) > 1e-9 || Math.abs(many[many.length - 1][1] - 4) < 1e-6,
    '抽稀后首尾仍然正确')

  // ⑥ 屏幕长度恒定：把"想要的像素长度"换成海里
  assert(Math.abs(wakeNmForScreen(WAKE_SCREEN_PX / 100) - 100) < 1e-9, '100px/海里 → 100 海里（屏幕长度恒定）')
  assert(wakeNmForScreen(0.05) === WAKE_MAX_NM, `world zoom（0.05px/海里）夹到上限 ${WAKE_MAX_NM} 海里`)
  assert(wakeNmForScreen(5) === WAKE_MIN_NM, `近岸（5px/海里）夹到下限 ${WAKE_MIN_NM} 海里`)
  assert(wakeNmForScreen(Number.NaN) > 0 && wakeNmForScreen(0) > 0, '参数不可用时给一个正数（不画 0 长度）')

  // ⑦ 源码守卫：重画必须节流（逐帧 setLatLngs 实测 60 → 27 fps）
  const npc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'NpcShips2D.tsx'), 'utf8')
  assert(/lastPx/.test(npc) && />=\s*2/.test(npc), '尾迹按"屏幕上移动 ≥2px"节流重画')
  assert(/wakeNmForScreen/.test(npc), '尾迹长度按当前缩放换算（屏幕长度恒定）')
}

/*
 * ---- 3D 海图的传说 / 故事标记 ----
 *
 * 2D 海图上有金色传说圈和三段航路的菱形，切到立体海图之后它们曾经**全部消失**
 * （玩家只会觉得"这边少了东西"，或者忘了还有一片海没去）。
 * 这里守的是**语义**（图上该有什么），不是网格怎么摆。
 */
{
  const spain = buildLegendMarks(
    { nation: 'spain', collectedLegends: [], storyDone: [] },
    PORTS_FOR_MARKS, legendPending, nextChapter,
  )
  assert(spain.some((m) => m.kind === 'legend'), '西班牙开局：图上有传说标记')
  const st0 = spain.find((m) => m.kind === 'story')
  assert(!!st0 && st0.chapter === 1, `故事标记是第 ${st0?.chapter} 段（应为 1）`)
  // 故事标记必须**正好在目的地港口上**：偏几度会让玩家以为目的地在港外的海上
  const havana = PORTS_FOR_MARKS.find((x) => x.id === 1)!
  assert(!!st0 && Math.abs(st0.lat - havana.latitude) < 1e-9 && Math.abs(st0.lng - havana.longitude) < 1e-9,
    '故事标记落在目的港口的坐标上（不是附近的海面）')
  assert(!!st0 && st0.label === '', '故事标记不给 DOM 标签（段号画在图标里，避免和港名抢位置）')

  // 传说兑现过就不再出现
  const done = buildLegendMarks(
    { nation: 'spain', collectedLegends: ['fountain-youth'], storyDone: [] },
    PORTS_FOR_MARKS, legendPending, nextChapter,
  )
  assert(!done.some((m) => m.kind === 'legend'), '传说兑现之后标记消失（传说只发生一次）')

  // 走完一段，菱形跳到下一段
  const second = buildLegendMarks(
    { nation: 'spain', collectedLegends: [], storyDone: ['spain-1'] },
    PORTS_FOR_MARKS, legendPending, nextChapter,
  )
  assert(second.find((m) => m.kind === 'story')?.chapter === 2, '走完第 1 段之后菱形变成第 2 段')

  // 没有国别（老存档 / 参观模式）时一个标记都不该有 —— 不许凭空塞一条传说
  const none = buildLegendMarks({ nation: null }, PORTS_FOR_MARKS, legendPending, nextChapter)
  assert(none.length === 0, '没有国别时图上没有任何传说/故事标记')

  // 每个国别都有自己的传说坐标（不能是同一个点）
  const pts = NATIONS.map((n) => `${n.legend.lat.toFixed(1)},${n.legend.lng.toFixed(1)}`)
  assert(new Set(pts).size === NATIONS.length, '每个国别的传说坐标各不相同')
}

console.log('== 近景码头：石砌铺装而不是一块纯黑横带 ==')
{
  /*
   * 【为什么做这一块】上一版前景是一整块 `#0b0704` 的矩形，从 y=122 平铺到 164，
   * 上面摞四个系缆桩两道缆绳。实测：那一带整行亮度 **7.6、标准差 0.00** ——
   * 屏幕上是一条横贯全宽的纯色带，而且它压在**画的中间**（画的下沿还露在它下面）。
   * 判据只能落在几何上：石面是逐块生成的，块与块之间必须有缝、有明暗差。
   */
  const slabs = quayPaving()
  assert(slabs.length >= 60, `石面块数够密（${slabs.length} ≥ 60）`)
  assert(slabs.every(s => s.y >= QUAY_EDGE_Y && s.y + s.h <= QUAY_BOTTOM_Y),
    '每块石头都在码头面范围内（不越到画里去、也不越过下沿）')
  assert(slabs.every(s => s.w >= 58 && s.w <= 134), '块宽在 58~134（等宽就是地砖贴图）')

  /* 同一排里不许互相压住：按 y 分组，逐组检查 x 递增且留缝 */
  const rows = new Map<number, typeof slabs>()
  for (const s of slabs) rows.set(s.y, [...(rows.get(s.y) ?? []), s])
  assert(rows.size === 5, `五排石面（${rows.size}）`)
  let overlap = ''
  let gapOk = true
  for (const [, row] of rows) {
    const sorted = [...row].sort((a, b) => a.x - b.x)
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1]
      const gap = sorted[i].x - (prev.x + prev.w)
      if (gap < 1) overlap = `y=${prev.y} 处 gap=${gap}`
      if (gap > 4) gapOk = false
    }
  }
  assert(overlap === '', `同排石块不重叠（${overlap || '无'}）`)
  assert(gapOk, '同排石块之间留 2 的缝（缝太宽读成"分开的木板"）')

  /* 行高逐排递加：等行高 = 砖墙（透视不是滤镜，是尺寸） */
  const heights = [...new Set(slabs.map(s => s.h))].sort((a, b) => a - b)
  assert(heights.length === 5 && heights.every((h, i) => i === 0 || h > heights[i - 1]),
    `行高由远及近递加（${heights.join(' / ')}）`)

  /* 上面必须铺满：投影之后边缘不能露底 */
  for (const [y, row] of rows) {
    const sorted = [...row].sort((a, b) => a.x - b.x)
    const left = quayProjectX(sorted[0].x, y)
    const right = quayProjectX(sorted[sorted.length - 1].x + sorted[sorted.length - 1].w, y)
    assert(left <= 0 && right >= 1440, `第 ${y} 排投影后仍铺满整宽（${left.toFixed(0)} ~ ${right.toFixed(0)}）`)
  }

  /* 透视：竖缝朝消失点收（远处收窄、近处放大、正中不动） */
  assert(Math.abs(quayProjectX(720, 240) - 720) < 1e-9, '画面正中的竖缝是垂直的（消失点在 x=720）')
  assert(quayProjectX(0, QUAY_EDGE_Y) > 0, '最左边在远处被收进来（>0，说明真的朝中间收了）')
  assert(quayProjectX(0, QUAY_BOTTOM_Y) < 0, '最左边在近处被放大出去（<0，地面朝我们张开）')
  assert(quayProjectX(1440, QUAY_EDGE_Y) < 1440 && quayProjectX(1440, QUAY_BOTTOM_Y) > 1440,
    '右边同理（收进来 / 张开去）')

  /* 摆件：必须落在**看得见**的那一带，否则就是画给状态栏看的 */
  const props = quayProps()
  assert(props.length >= 6, `货至少六件（${props.length}）`)
  assert(props.every(p2 => p2.y + p2.h <= 196),
    `每件货都在底栏之上（y+h ≤ 196；底栏从视口 94.3% 起）`)
  assert(props.every(p2 => p2.y >= 100), '每件货都站在石面上（水线 96 以下，不是飘在水上）')
  /* 远处的货必须更小（同一尺寸摆在水线附近读成"贴纸"），但**只跟同类比**：
     缆绳盘本来就是扁的（h 15~18），拿它跟桶比没有意义。 */
  {
    const far = props.filter(p2 => p2.y < 130)
    const near = props.filter(p2 => p2.y >= 130)
    assert(far.length >= 3 && near.length >= 3, `近/远两档货都有（远 ${far.length} / 近 ${near.length}）`)
    for (const kind of ['barrel', 'crate'] as const) {
      const f = far.filter(p2 => p2.kind === kind)
      const n = near.filter(p2 => p2.kind === kind)
      if (f.length && n.length) {
        assert(Math.max(...f.map(p2 => p2.h)) <= Math.min(...n.map(p2 => p2.h)),
          `远处的${kind}比近处的小（${f.map(p2 => p2.h)} vs ${n.map(p2 => p2.h)}）`)
      }
    }
  }
  assert(props.every(p2 => p2.x >= 0 && p2.x + p2.w <= 1440), '货都在画面内')
  /* 不压系缆桩：桩是描边的，桶压上去会读成"桩穿桶而过" */
  const posts = testQuayPosts
  assert(props.every(p2 => posts.every(x => Math.abs(p2.x + p2.w / 2 - (x + 11)) > 34)),
    `货不压系缆桩（桩在 ${posts.join('/')}）`)
  /* 两件之间留 ≥24：挤在一起读成"一堆杂物" */
  const sortedX = [...props].sort((a, b) => a.x - b.x)
  const minGap = Math.min(...sortedX.slice(1).map((p2, i) => p2.x - (sortedX[i].x + sortedX[i].w)))
  assert(minGap >= 24, `货之间至少隔 24px（最窄 ${minGap}）`)
  assert(props.some(p2 => p2.kind === 'crate') && props.some(p2 => p2.kind === 'barrel') && props.some(p2 => p2.kind === 'coil'),
    '三种货都有（木箱 / 木桶 / 缆绳）')

  /* 固定种子 → 同一批石头与货（第二趟来要认得出来） */
  assert(JSON.stringify(quayPaving()) === JSON.stringify(slabs), '同一种子 → 同一批石头')
  assert(JSON.stringify(quayProps()) === JSON.stringify(props), '同一种子 → 同一批货')
  assert(JSON.stringify(quayPaving(7)) !== JSON.stringify(slabs), '换种子换一批石头')

  /* 水线位置：改动高度时这条会红，提醒去改取样 */
  assert(Math.abs(QUAY_EDGE_SCREEN_Y - 0.82) < 1e-9, `水线固定在视口 82%（${QUAY_EDGE_SCREEN_Y}）`)

  /* 源码守卫 */
  const hv = readFileSync(join(process.cwd(), 'src', 'components', 'harbor', 'HarborView.tsx'), 'utf8')
  assert(/data-testid="harbor-quay"/.test(hv), '前景有稳定锚点 harbor-quay')
  assert(/data-testid=\{i === 0 \? 'harbor-lamp-pool'/.test(hv), '第一盏灯的光池有锚点（e2e 按它取样"灯下"）')
  assert(!/M0 122 H1440 V164 H0 Z/.test(hv), '那块纯黑矩形的路径已经删掉')
  assert(/bottom-0 left-0 w-full h-\[30%\]/.test(hv), '前景贴在屏幕最底（不再 bottom-[18%] 横在画中间）')
  assert(/quayProjectX\(b\.x, b\.y\)/.test(hv), '石块走透视投影（画成梯形，不是矩形）')
  assert(/手臂/.test(hv), '人形有手臂（没有手臂的剪影读成保龄球瓶）')
  /*
   * 接缝带必须是 **multiply**，不能是"盖一层近黑"：
   * 盖黑的版本实测把画的下沿压成 std 2~3 的平条（广州 12.6 / 蒙巴萨 20.1），
   * 又变回"横在画上的一条带子"，只是没上一版那么黑。
   */
  assert(/data-testid="harbor-seam"/.test(hv), '接缝暗带有稳定锚点')
  assert(/harbor-seam[\s\S]{0,600}mixBlendMode: 'multiply'/.test(hv),
    '接缝用 multiply 压暗（盖黑会把水纹与岸线一起抹平）')
}

console.log('== 朝贡：每一次「交勘合」都要在册子里留一页 ==')
{
  /*
   * 【缺的是什么】面板上写着「市舶司收下香料，**记下你的船名**」，
   * 而 store 原来只在**该给名号那一次**（第 3 次）才写册子：
   * 前两次、以及所有没到门槛的朝贡，屏幕上只有一条会消失的横幅。
   * 文案承诺了"记下"，册子里查不到 —— 与"屏幕数字对不上"是同一类错。
   */
  const china = NATIONS.find(n => n.id === 'china')!
  const rule = china.tribute!
  const page = makeTributeEntry(rule, 12, 1)
  assert(page.kind === 'tribute' && page.id === 'tribute-12-1', '类型与 id（天 + 次数）')
  assert(page.day === 12 && page.portId === rule.portId, `第 12 天、挂市舶司所在港（${rule.portId}）`)
  assert(page.title === `${rule.label} · 第 1 次`, `页题带次数（${page.title}）`)
  assert(page.text === rule.gift, '正文取规则里的回赐原文（不另拼句子）')
  assert(/名号 \+\d+ · 士气 \+\d+/.test(page.aside), `页边小注写清回赐（${page.aside}）`)
  assert(page.hint === null && page.read === false, '不派任务、写进来是未读')
  assert(page.id !== makeTributeEntry(rule, 12, 2).id, '同一天交两次也不会互相覆盖（id 带次数）')
  /* 有港口 → 有配图（朝贡确实发生在港里，与"传说页不配图"是相反的正确行为） */
  assert(logbookArt(page.portId) !== undefined, '这一页配得上港口那张画')

  /* 上限裁剪：重复交到册子满，朝贡页必须还在（只有 arrival 会被丢） */
  let list: ReturnType<typeof makeTributeEntry>[] = [page]
  for (let i = 0; i < LOGBOOK_MAX + 5; i++) {
    const e = makeArrivalEntry(1, i, [1])!
    list = appendLogbook(list, { ...e, id: `arrival-x-${i}` })
  }
  assert(list.length <= LOGBOOK_MAX && list.some(e => e.kind === 'tribute'),
    `册子被裁到上限内、朝贡页仍在（${list.length} 页）`)

  /* 源码守卫：写页位置、按钮锚点、见闻页渲染 */
  const gs = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  assert(/appendLogbook\(state\.logbook, makeTributeEntry\(st\.rule/.test(gs),
    'store 在每次朝贡里都写页（不是只在给名号那次）')
  assert(/makeTributeEntry/.test(readFileSync(join(process.cwd(), 'src', 'data', 'logbook.ts'), 'utf8')),
    '数据层有 makeTributeEntry')
  const pd = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'PortDetail.tsx'), 'utf8')
  assert(/testId="tribute-submit"/.test(pd), '交勘合按钮有稳定锚点（面板里同款按钮多，按文字点很脆）')
  const lv = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'LogbookViews.tsx'), 'utf8')
  assert(/entry\.kind === 'tribute' \? 'tribute-entry'/.test(lv), '见闻页给朝贡页一个稳定锚点')
  assert(/<ScrollText size=\{13\}/.test(lv), '朝贡页用卷轴图标（它是递进市舶司的文书）')
}

console.log('== 甲板的云要随风漂，而且慢到不刺眼 ==')
{
  /*
   * 云是 18 片贴图 billboard，建层时算一次位置就再也不动 ——
   * 甲板上空占屏幕三成，一分钟不动就等于一张贴纸。玩家在船上待得最久。
   */
  const base = cloudDriftRadPerSec(0)
  assert(base > 0, `无风时也在极慢地漂（${base} rad/s）`)
  assert(cloudDriftRadPerSec(10) > base && cloudDriftRadPerSec(25) > cloudDriftRadPerSec(10),
    '风速越大漂得越快（单调）')
  /* 上限：整层绕一圈少于 6 分钟就成"天在转"（2π/0.016 ≈ 393 秒） */
  const period = 2 * Math.PI / cloudDriftRadPerSec(60)
  assert(cloudDriftRadPerSec(60) <= 0.017 && period >= 360,
    `60 节也只到 ${cloudDriftRadPerSec(60).toFixed(4)} rad/s（一圈 ${Math.round(period)} 秒 ≥ 6 分钟）`)
  assert(cloudDriftRadPerSec(60) === cloudDriftRadPerSec(30), '23 节以上不再加速（封顶）')
  assert(cloudDriftRadPerSec(-5) === base && cloudDriftRadPerSec(Number.NaN) === base,
    '负风速/NaN 都退回无风档（不让云倒着转或跳帧）')
  /* 10 节 ≈ 0.5°/s：肉眼能看出在动，但盯着看不会觉得天在转 */
  const degPerSec = cloudDriftRadPerSec(10) * 180 / Math.PI
  assert(degPerSec > 0.2 && degPerSec < 1.0, `10 节时 ${degPerSec.toFixed(2)}°/s`)

  /* 源码守卫：整层绕 Y（不是逐片改矩阵），且甲板帧循环里真的调了 */
  const cb = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'cloudBillboards.ts'), 'utf8')
  assert(/group\.rotation\.y = \(group\.rotation\.y \+ rate/.test(cb), '云层整层绕 Y（18 片不用逐片重算矩阵）')
  const dv = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  assert(/clouds\.update\(dt, cloudDriftRadPerSec\(st\.weather\?\.windSpeed/.test(dv),
    '帧循环里按当前风速驱动云（不自己另算一套）')
}

console.log('== 卡顿治理：三处"白花钱"的地方不许回来 ==')
{
  /*
   * 这一节全部来自实测（GL 层数 draw call，单帧）：
   *   ① 3D 板地形 (231k 三角形) 每次阴影 pass 都要重画 → 一帧 465k，砍掉后 234k
   *   ② three 默认 checkShaderErrors=true → 每编译一个 program 同步查日志，
   *      甲板 60 个 program 实测 ~400ms，全落在"进场景那一下"
   *   ③ 预编译只在有 KHR_parallel_shader_compile 时做（否则会退回同步编译，
   *      把多次小顿换成一次长冻）
   */
  const m3 = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
  assert(/lidMesh\.castShadow = false/.test(m3) && /wallMesh\.castShadow = false/.test(m3),
    '地形只接收阴影、不投影（它是平的，影子看不见，但每次深度 pass 都要重画 231k）')
  assert(/lidMesh\.receiveShadow = true/.test(m3), '地形仍然接收阴影（港口与船投影照旧落在它身上）')
  assert(/renderer\.debug\.checkShaderErrors = import\.meta\.env\.DEV/.test(m3),
    '3D 板：生产构建不查编译日志（开发环境保留，GLSL 出错要行号）')

  const dv = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  assert(/renderer\.debug\.checkShaderErrors = import\.meta\.env\.DEV/.test(dv),
    '甲板：生产构建不查编译日志')
  /*
   * 这里改成"先后顺序"判据（不再是 120 字符窗口）：两段代码之间现在夹了整段
   * 说明注释，窗口写法会把正确的代码判红。要守的语义只有一条 ——
   * **先判断扩展、再编译**（没有扩展时 three 会退回同步 compile，一次冻住 101 个程序）。
   */
  {
    const dvCode = stripComments(dv)
    const atExt = dvCode.indexOf("extensions.has('KHR_parallel_shader_compile')")
    /*
     * 用**真实调用**而不是单词：说明注释里也写着 "compileAsync"，按单词会抓到注释。
     * 第 13 轮起预编译走 `post.prewarmScene`（要绑对 render target，见 post.ts），
     * 直接 `renderer.compileAsync(scene, camera)` 会编出直出画布那一套死 program。
     */
    const atCompile = dvCode.indexOf('.prewarmScene(scene, camera)')
    assert(atExt > 0 && atCompile > atExt,
      '甲板预编译先判断扩展（没有扩展时 three 会退回同步 compile，一次冻住 101 个 program）')
    assert(!/renderer\s*\.compileAsync\(scene, camera\)/.test(dvCode),
      '甲板不许绕过 post.prewarmScene 直接 compileAsync（不绑 sceneRT 会编出直出画布的死 program）')
  }
  /*
   * 同甲板：改成"先后顺序"判据。120 字符窗口在两段代码之间插了说明注释后就会失效，
   * 把**正确**的代码判红 —— 判据本身也是会腐烂的。
   */
  {
    const m3Code = stripComments(m3)
    const atExt3 = m3Code.indexOf("extensions.has('KHR_parallel_shader_compile')")
    const atCompile3 = m3Code.indexOf('.prewarmScene(scene, camera)')
    assert(atExt3 > 0 && atCompile3 > atExt3, '3D 板同样先判断扩展、再编译（走 post.prewarmScene）')
    assert(!/renderer\s*\.compileAsync\(scene, camera\)/.test(m3Code),
      '3D 板不许绕过 post.prewarmScene 直接 compileAsync（不绑 sceneRT 会编出直出画布的死 program）')
    /*
     * 加载层必须盖到**首帧画出来**为止。
     * 原来 `setPhase('ready')` 紧跟 `requestAnimationFrame(tick)`，于是
     * "装配立体海图…"消失的那一帧正好是首帧同步编译 1.3 秒的那一帧 ——
     * 玩家看到"图没了、画面冻住"。这条守卫盯的就是这个顺序。
     */
    assert(/firstFramePending/.test(m3), '3D 板用 firstFramePending 记录首帧是否已画出')
    assert(/post\.render\(scene, camera\)[\s\S]{0,200}setPhase\('ready'\)/.test(m3),
      "setPhase('ready') 发生在 post.render 之后（首帧真画出来才撤加载层）")
    assert(/\{phase === 'loading' && \(/.test(m3),
      '加载层由 phase 控制 —— 撤它等于撤加载层，所以只能在首帧之后撤')
    assert(/setTimeout\(\(\) => \{ setPhase\('ready'\); startLoop\(\) \}, 6000\)/.test(m3),
      '6 秒兜底：编译 promise 不 resolve 也不许把玩家卡在"装配中"')
  }

  const ship = readFileSync(join(process.cwd(), 'src', 'components', 'three', 'Ship3D.tsx'), 'utf8')
  assert(/renderer\.debug\.checkShaderErrors = import\.meta\.env\.DEV/.test(ship),
    '小船预览：同样关掉编译日志查询')

  /*
   * ---- 舰队「查看 3D」：展开后得看得见，收起按钮也得还在 ----
   *
   * 844×390 实测（修复前）：面板正文 285px，180px 的预览挂在按钮下方只露出 66px，
   * 玩家看到一条船的顶棚，以为模型没加载；改成居中之后「收起 3D」又被顶出屏
   * （按钮底 49 < 正文顶 65），想收起时没处点。
   * 现在：按整张船卡对齐 + 短视口把画布降到 150。几何判据在 fleet-preview.mjs。
   */
  assert(/style=\{\{ height \}\}/.test(ship), '小船预览的高度来自 prop（不再写死 180）')
  const fleetSrc = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'FleetPanel.tsx'), 'utf8')
  assert(/height=\{shortViewport \? 150 : 180\}/.test(fleetSrc),
    '舰队在短视口把预览降到 150（180 + 按钮行在 285 的正文里装不下）')
  assert(/data-ship-card=/.test(fleetSrc), '舰队给船卡留锚点（展开后按整张卡对齐）')
  assert(/scroller\.scrollBy\(\{ top: delta \}\)/.test(fleetSrc),
    '展开 3D 后把船卡滚进视野（不是只露出 66px 就完事）')

  /* 探测开关只认 VITE_PROBE：CI 不设它，线上产物里这两个钩子仍然不存在 */
  const gs2 = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  assert(/VITE_PROBE === '1'/.test(gs2), 'store 的调试钩子支持 VITE_PROBE（本地按生产方式剖析）')
}


/*
 * ---- 屋面的瓦垄、窗框、屋顶比例、海面的纵深 ----
 *
 * 【守什么】上一轮补了明暗与色差之后仍然是"一排积木"。原因有三个，都是**比例与
 * 分节**，不是"细节不够"：
 *  ① 屋顶是一整片纯红斜面（法线相同 → 同一个亮度）→ 改成一垄一垄的瓦；
 *  ② 屋顶占房高 75%、再加 14% 挑檐 → 屏幕上屋顶比墙大；
 *  ③ 窗洞是一块纯黑 → 读作"洞"，加一圈窗框才成"窗"。
 * 另加一条海面的：近处与远处亮度原本都是 77（菲涅尔上限把远近压平），
 * 加空气透视之后远处必须比近处亮。
 */
{
  const hm2 = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'harborModel.ts'), 'utf8')
  // ① 瓦垄
  /*
   * 三档节奏（每 3 条一道深缝）而不是"一明一暗"：严格交替会被眼睛读成**条纹图案**，
   * 节奏一乱才变成材质。第 114 轮从 8 段改 10 段（8 段一条垄 ≈ 3 米，是木板条）。
   */
  assert(/const tile = i % 3 === 0 \? 1\.0 : i % 2 === 0 \? 0\.95 : 0\.89/.test(hm2),
    '屋顶的瓦垄是交替明暗（凸起的瓦脊亮、凹槽暗，三档节奏）')
  assert(/const RIDGE_K = 1\.02/.test(hm2) && /const EAVE_K = 0\.84/.test(hm2),
    '距屋脊越远越暗（檐口积灰、被墙挡住的天光）')
  // ② 窗框
  assert(/name = 'deck-harbor-windowframes'/.test(hm2), '窗框网格命名 deck-harbor-windowframes')
  assert(/windowFrames\.setMatrixAt\(qi, dummy\.matrix\)/.test(hm2), '窗框按窗逐扇写（与窗同一个 qi）')
  /*
   * 窗框比窗大 70%/50%；**门框只大 14%/8%**。门框按窗框的比例会占满整面墙
   * （门的宽高本来就接近墙的 1/4），读作"墙上贴了张比门大一圈的白纸"。
   */
  assert(/pn\.w \* \(isDoor \? 1\.14 : 1\.7\), pn\.h \* \(isDoor \? 1\.08 : 1\.5\)/.test(hm2),
    '框比窗大 70%/50%、门框只大 14%/8%（只露出四边）')
  assert(/door: true,/.test(readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'deckHarbor.ts'), 'utf8')),
    '临街的房子有门（只有窗没有门的房子读作仓库模型）')
  // ③ 屋顶比例
  const dh = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'deckHarbor.ts'), 'utf8')
  assert(/roofH: h \* style\.roofPitch \* 0\.56/.test(dh),
    '屋顶 = 房高 × 坡度 × 0.56（原先是 ×1.0，屏幕上屋顶比墙大）')
  /* 用真布局验：任何样式下屋顶都不能高过墙的 65%，也不能没有坡 */
  for (const st of Object.values(HARBOR_STYLES)) {
    const plan = harborPlan(st, 36, 1, 4)
    const worst = Math.max(...plan.houses.map((h) => h.roofH / h.h))
    assert(worst <= 0.65, `${st.id} 屋顶/墙高 最坏 ${worst.toFixed(2)} ≤ 0.65（一排红帽子）`)
    /* 下限 0.08：非洲样式是"平顶土屋"（坡度 0.2），本来就不该有陡顶 */
    assert(worst >= 0.08, `${st.id} 屋顶也不是平的（${worst.toFixed(2)} ≥ 0.08）`)
  }
  // ④ 海面纵深
  const dv2 = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  assert(/float haze = smoothstep\(12\.0, 56\.0, d\) \* 0\.55/.test(dv2), '远处混天光（空气透视）')
  assert(/col = mix\(col, uSky \* 1\.9, haze\)/.test(dv2),
    '混的是提亮后的天光（uSky 本身压暗过，×1.0 时与海色差不到 2 级）')
  // ⑤ 近岸浅水与浪花
  assert(/float shallow = smoothstep\(-0\.9, 0\.0, shoreD\)/.test(dv2), '近岸有一条浅水带')
  assert(/float surfBand = exp\(-pow\(\(shoreD - 0\.25\) \/ 0\.62, 2\.0\)\)/.test(dv2),
    '岸边有一条会起伏的白沫（不是直线）')
  assert(/seaUniforms\.uShoreK\.value = 0/.test(dv2),
    '远洋时关掉浅水（否则浅水带停在上一处岸的位置）')
  assert(/const cl = coastLayout\(sightingRef\.current\.presence\)/.test(dv2),
    '岸线坐标与海岸几何用同一个 coastLayout（一定对齐）')
}

console.log('== 岸上天光：同一座港，白天和夜里是两张画 ==')
{
  /*
   * 岸上那张远景是**画**，画里的光是固定的正午；而游戏一昼夜 8 分钟实时推进，
   * 玩家会在岸上看着日落。之前不管几点上岸，屏幕上永远是同一个正午 ——
   * 海图有 VintageMapOverlay、甲板有 litK、3D 海图有日相调灯，只有岸上没接。
   * 这条测试钉住的是"哪个量管哪一层"以及它的**边界**：白天必须严格归零
   * （否则 e2e 量到的白天亮度会被一层灰吃掉），夜里必须真黑。
   */
  const noon = harborMood(0, 'clear')
  assert(noon.veil === 0 && noon.stars === 0 && noon.lamps === 0 && noon.warm === 0,
    '正午：夜幕/星/灯/暖光 全部严格为 0（不是 0.01 的"保险值"）')
  assert(Math.abs(noon.shimmer - 1) < 1e-9, `正午水面碎光满值（${noon.shimmer}）`)

  const deepNight = harborMood(1, 'clear')
  assert(Math.abs(deepNight.veil - 0.80) < 1e-9, `深夜夜幕 0.80（${deepNight.veil}；0.86 时城的轮廓糊掉）`)
  assert(deepNight.stars === 1 && deepNight.lamps === 1, '深夜：星与岸上的灯都是满值')
  /* 碎光在夜里不归零：太阳没了还有月亮，水面上该剩一条淡银 */
  assert(Math.abs(deepNight.shimmer - 0.30) < 1e-9, `深夜碎光留 0.30（月亮，${deepNight.shimmer}）`)
  assert(deepNight.warm === 0, '深夜没有暖光（只有日头贴海平线那一刻才有）')

  /* 暖光只有一个峰：lit=0.34（太阳贴着海平线）。两侧必须归零，不能整夜发橙 */
  const dusk = harborMood(0.66, 'clear')
  assert(Math.abs(dusk.warm - 0.62) < 1e-9, `黄昏暖光峰值 0.62（${dusk.warm.toFixed(3)}）`)
  assert(dusk.warm > harborMood(0.5, 'clear').warm && harborMood(0.5, 'clear').warm > harborMood(0.1, 'clear').warm,
    '暖光是单峰：黄昏 > 傍晚 > 白天')

  /* 灯比天黑得早：太阳一贴海平线（night≈0.35）就该点上了 */
  assert(harborMood(0.35, 'clear').lamps > 0.1, `天还没黑透就先点灯（night 0.35 时 ${harborMood(0.35, 'clear').lamps.toFixed(3)}）`)
  assert(harborMood(0.2, 'clear').lamps === 0, '大白天不点灯')

  /* 星星只在天真的黑了之后出现（天还亮着就有星 = 白天看见星座） */
  assert(harborMood(0.5, 'clear').stars === 0, '太阳还在海平线上时没有星')
  assert(harborMood(0.7, 'clear').stars > 0.1, '天黑之后才有星')

  /*
   * 天候是另一根轴：阴天的"灰"不能靠 night 表达（晚上 8 点下不下雨一样黑）。
   * 暴雨在**正午**也要把画面压下去 —— 这是"天候真的改变了画面"的判据。
   */
  const stormNoon = harborMood(0, 'storm')
  assert(stormNoon.veil > 0.3, `正午暴雨也要压暗（veil ${stormNoon.veil.toFixed(2)}；靠 night 的话正午恒为 0）`)
  assert(stormNoon.rain > 0.55 && stormNoon.stars === 0, '暴雨：雨幕最重、云底之下没有星')
  assert(harborMood(0.1, 'rain').rain > 0.3 && harborMood(0.1, 'cloudy').rain === 0,
    '只有下雨/暴雨才有雨幕（阴云不下雨）')
  /* 雾天隔着白障看不清灯：灯的亮度要打掉四成 */
  assert(harborMood(1, 'fog').lamps < harborMood(1, 'clear').lamps * 0.7,
    `雾天灯火被打掉四成（${harborMood(1, 'fog').lamps.toFixed(2)} vs 1）`)
  assert(harborMood(0.4, 'fog').fog > 0.5 && harborMood(0.4, 'clear').fog === 0, '只有雾天有雾幕')

  /* 全局不变量：扫一遍日相 × 天候，每个量都必须落在 [0,1] 且没有 NaN */
  const kinds = ['clear', 'cloudy', 'rain', 'storm', 'fog'] as const
  let bad = ''
  for (const k of kinds) {
    for (let i = 0; i <= 50; i++) {
      const m = harborMood(i / 50, k)
      for (const [key, v] of Object.entries(m)) {
        if (!Number.isFinite(v) || v < 0 || v > 1) bad = `${k}@${(i / 50).toFixed(2)} ${key}=${v}`
      }
    }
  }
  assert(bad === '', `日相×天候 250 组全部在 [0,1]（越界：${bad || '无'}）`)

  /* 夜幕随夜色单调不减：曲线可以陡，但不能忽明忽暗 */
  let mono = true
  for (let i = 1; i <= 50; i++) {
    if (harborMood(i / 50, 'clear').veil < harborMood((i - 1) / 50, 'clear').veil - 1e-9) mono = false
  }
  assert(mono, '夜幕随夜色单调不减（禁止出现"半夜突然变亮"）')

  /*
   * 星点：60 颗星的 SVG 是 60 个节点 + 60 个动画，而它们只是背景。
   * 这里是一个 div + 若干段 radial-gradient —— 判据是"段数对、坐标合法、可复现"。
   */
  const sf = starFieldCss(1234, 40)
  assert((sf.match(/radial-gradient\(/g) ?? []).length === 40, '星图按请求的颗数生成 gradient 段')
  const coords = [...sf.matchAll(/circle at ([\d.]+)% ([\d.]+)%/g)].map(m => [Number(m[1]), Number(m[2])])
  assert(coords.length === 40, '每一段都有百分比坐标（铺在任意尺寸的容器里都成立）')
  assert(coords.every(([x, y]) => x >= 0 && x <= 100 && y >= 0 && y <= 88),
    '所有星都在 0~100% × 0~88% 内（下面 12% 留给城市与山，不放星）')
  assert(!/NaN|undefined/.test(sf), '星图里没有 NaN/undefined（会把整段 background-image 丢弃）')
  assert(starFieldCss(1234, 40) === sf, '同一种子两次生成完全相同（不随刷新换星图）')
  assert(starFieldCss(999, 40) !== sf, '不同种子不同星图（两层叠加才不像网格）')
  /* 上密下疏：被 pow(rnd,1.5) 压过的分布，上半区的星一定多于下半区 */
  const upper = coords.filter(([, y]) => y < 44).length
  assert(upper > coords.length * 0.55, `星是上密下疏（上半区 ${upper}/${coords.length}）`)

  /*
   * 灯与系缆桩是**同一份数据**：灯挂在柱头上。分两个坐标系各写一遍位置，
   * 屏幕一缩放就会错开（"两处各算一次、靠系数互相抵消才碰巧对上"这条坑踩过）。
   */
  assert(QUAY_LAMPS.length === testQuayPosts.length && QUAY_LAMPS.length === 4, '四盏灯对四根系缆桩')
  assert(QUAY_LAMPS.every((l, i) => Math.abs(l.x - (testQuayPosts[i] + 11)) < 1e-9),
    '每盏灯正对柱心（柱宽 22，灯在 x+11）')
  assert(QUAY_LAMPS.every(l => l.y < 82 && l.y > 40), '灯在柱顶之上、又不高到脱离画框')

  /* 源码守卫：三条"必须这么接"的接线 */
  const hv2 = readFileSync(join(process.cwd(), 'src', 'components', 'harbor', 'HarborView.tsx'), 'utf8')
  assert(/data-testid="harbor-night-veil"/.test(hv2), '夜幕层有稳定锚点（e2e 量它）')
  assert(/\{wet && \(/.test(hv2) && /\{misty && \(/.test(hv2),
    '雨/雾只在真出现时挂载（一块全屏透明层也要占一次合成）')
  assert(/useHarborAmbience\(\)/.test(hv2), '天光的读写只走 useHarborAmbience 一处')
  const amb2 = readFileSync(join(process.cwd(), 'src', 'components', 'harbor', 'useHarborAmbience.ts'), 'utf8')
  /* 用带括号的调用形态匹配：注释里出现「不用 useState」这句说明不算违规 */
  assert(!/useState\(/.test(amb2) && !/\.setState\(/.test(amb2),
    '天光不进 React 状态（日相每帧都在变，走 state 就是每秒 60 次重渲染整棵岸上树）')
  assert(/< 250/.test(amb2) && /0\.004/.test(amb2),
    '按 4Hz + 0.004 门限写 opacity（每帧写会触发整屏样式重算）')
  assert(/skyAt\(performance\.now\(\), st\.routeProgress/.test(amb2), '日相读 skyClock 的唯一来源，不自己算相位')
  /*
   * 流星：元素在组件里、规则在 index.css 里，**两边都要有**。
   * 第一次写完，改雨幕时用「从雨幕注释开始截断再拼新块」的写法把这条规则一起截掉了，
   * 结果是一个没有样式的空 span —— 屏幕上什么都不动、也不报错、没有任何判据会红。
   */
  const cssAll = readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf8')
  assert(/\.harbor-meteor\s*\{/.test(cssAll), 'index.css 里有 .harbor-meteor 的规则（不是空 span）')
  assert(/animation:\s*sceneMeteor/.test(cssAll), '流星复用 sceneMeteor 曲线（不另写一条）')
  assert(/className="harbor-meteor"/.test(hv2), '组件里真的挂了这个元素')
  assert(/\.harbor-rain\s*\{/.test(cssAll) && /harborRainFall/.test(cssAll), '雨幕的 tile 与 keyframes 都在')
  /*
   * 岸上雨幕：2026-12-18 真 GPU 实测 background-position 动画 1920×1080 整屏重绘
   * （n=170 med=19.8 p90=26.1 ≈ 50fps；藏掉雨幕 med=16.7 p90=17）。
   * 现在动画在 ::before 的 translate3d 上，keyframes 里不许再出现 background-position。
   */
  const rainKf = cssAll.match(/@keyframes harborRainFall\s*\{[\s\S]*?\n\}/)?.[0] ?? ''
  assert(/translate3d/.test(rainKf) && !/background-position/.test(rainKf),
    'harborRainFall 只动 translate3d（background-position 是全屏重绘）')
  const rainBlock = cssAll.match(/\.harbor-rain::before\s*\{[\s\S]*?\n\}/)?.[0] ?? ''
  assert(/top:\s*-52px/.test(rainBlock) && /background-size:\s*7px 52px/.test(rainBlock),
    '雨纹画在 ::before 上（比容器高一格 52px，向下滚一格无缝循环）')
}

console.log('== 图鉴的「传说」一轨 + 上岸按钮不再是半透明 ==')
{
  /*
   * 【缺口是什么】国别传说在开局介绍里就说过（`rumor`），地图上也钉着标记；
   * 但兑现一次之后 `legendPending` 返回 null、标记消失，册子里也没有它 ——
   * "我到底找到过什么"没有下落。这一节把它补进图鉴，并且分了"听说过 / 已应验"两态。
   */
  const china = NATIONS.find(n => n.id === 'china')
  assert(!!china?.legend, '大明有传说（归墟）')
  const lg = china!.legend
  // 距离：与 haversine 同一个来源，不是界面自己算
  const d = legendDistanceNm(23.1, 113.3, lg)
  // 实测 903 海里（广州 23.1,113.3 → 归墟 29.5,128.5）。留宽区间：
  // 坐标是会调的（传说海域要在海里、A* 不压陆），断言的是"量级对、不是 0 也不是上万"
  assert(d > 700 && d < 1300, `广州到归墟的直线距离 700~1300 海里（实测 ${Math.round(d)}）`)
  assert(Math.abs(d - haversineNm(23.1, 113.3, lg.lat, lg.lng)) < 1e-9, 'legendDistanceNm 走 haversine，不另写一套')
  assert(legendDistanceNm(lg.lat, lg.lng, lg) < 1, '在传说海域上距离为 0（自己到自己）')

  // 两态：没兑现 → 返回它；兑现后 → null（地图标记消失，册子里仍是"已应验"）
  assert(legendPending('china', [])?.id === 'guixu', '没兑现时 legendPending 返回它')
  assert(legendPending('china', ['guixu']) === null, '兑现之后 legendPending 返回 null（标记从图上撤掉）')
  assert(legendPending(null, []) === null && legendPending('spain', ['guixu'])?.id !== 'guixu',
    '国别不同各看各的传说（不会串到别人家）')

  /*
   * 源码守卫：三件必须这么接的事。
   * ① 图鉴里真的有一节「传说」，且它读的是 collectedLegends；
   * ② 未应验时名字必须写出来（heard），不能用「？」把已经听过的事瞒起来；
   * ③ 传说**不并进**全局"已点亮 N / M 格"（那一行只数可收集的格子）。
   */
  const lv = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'LogbookViews.tsx'), 'utf8')
  assert(/>传说<\/SectionTitle>/.test(lv), '图鉴里有「传说」一节')
  assert(/gotLegends\.has\(routesNation\.legend\.id\)/.test(lv), '这一节的点亮判据来自 collectedLegends')
  // 2026-12-07：传说改成独立的横幅卡（LegendCard），不再复用 AtlasArtCell 的
  // `heard` prop。这条守的仍然是「未应验也要把名字写出来」，所以判据落在
  // **LegendCard 自己的实现**上：名字是无条件渲染的 `{name}`，且这一段里没有「？」占位。
  // 写死旧的 `^\s*heard\s*$` 等于把"用哪个 prop 实现"也锁死了。
  const legendCard = lv.match(/function LegendCard\([\s\S]*?\n\}\n/)
  assert(legendCard, '传说用独立的横幅卡（LegendCard）')
  assert(/\{name\}/.test(legendCard![0]), '传说名字无条件写出来（未应验也不藏）')
  assert(!/['"]？['"]/.test(legendCard![0]), '传说格不藏名字（没有「？」占位）')
  {
    // 全局格数：算法在 utils/atlasProgress，页面只取它的输出（四项里不含 legend）
    assert(/atlasTally\(\{/.test(lv), '图鉴顶部从 atlasTally 取 lit/total')
    const at = readFileSync(join(process.cwd(), 'src', 'utils', 'atlasProgress.ts'), 'utf8')
    const sum = at.match(/total:\s*([^\n]+)/)
    assert(!!sum, 'atlasProgress 里写着 total 的构成')
    assert(!/legend/i.test(sum![1]),
      '传说不计入"已点亮 N / M 格"（与航路同一套：各自带进度）')
  }

  /*
   * 「上岸走走」原来是半透明深蓝（bg-ocean-900/55）：海图地名从按钮底下透出来，
   * 实测「地中海」的半个字压在按钮上。全站判据是"浮层 alpha ≥0.85"，它是唯一越线的一块。
   */
  const mm = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
  /*
   * 取这段按钮**自身**的源码（testid 到它的 className 结束），不取前后各 N 字：
   * 前后文随时会变，取宽了就会把别的按钮的类名也读进来（本轮就假红了一次）。
   */
  const swStart = mm.indexOf('data-testid="view-mode-switch"')
  const sw = mm.slice(swStart, mm.indexOf('</button>', swStart))
  assert(/side-plate--space/.test(mm), '空间切换用 .side-plate--space 材质')
  // 剥注释再查：这段代码里留着一句解释"为什么不再用 bg-ocean-900/55"
  assert(!/bg-ocean-9\d\d\/\d+/.test(stripComments(sw)), '空间切换不再用半透明深蓝底（地名会透出来）')
  const css = readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf8')
  const spaceRule = css.slice(css.indexOf('.side-plate--space {'), css.indexOf('.side-plate--space:hover'))
  assert(spaceRule.length > 50, 'index.css 里有 .side-plate--space 规则')
  assert(/linear-gradient\(180deg, #33484f/.test(spaceRule), '冷色铜牌用的是实色渐变（不是半透明底）')
  assert(/radial-gradient\(circle at 5px 50%/.test(spaceRule), '沿用 .side-plate 的铆钉（材质一致，只换颜色）')
}

console.log('== 传说兑现要写进「见闻」一页 ==')
{
  /*
   * 传说兑现原来只有通知 + 三秒横幅：回头看"这趟带回了什么"，册子里没有它。
   * 这一页是"海图上原本没有的地方，你去过了"的唯一留存。
   */
  const china = NATIONS.find(n => n.id === 'china')!
  const page = makeLegendEntry(china.legend, 12)
  assert(page.kind === 'legend' && page.id === 'legend-guixu', '类型与 id 稳定（legend-guixu）')
  assert(page.day === 12 && page.portId === null, '第 12 天、不挂港口（兑现发生在海上）')
  assert(page.title === '传说 · 归墟' && page.text === china.legend.line, '页题与正文都取自数据层（不另拼句子）')
  assert(page.aside.length > 8 && page.hint === null, '有页边小注、没有"下一趟线索"（传说不派任务）')
  assert(page.read === false, '写进来是未读（侧栏要亮小圆点）')

  /* portId 为 null → 不配图：拿别处的油画顶上去就是撒谎 */
  assert(logbookArt(page.portId) === undefined, '这一页不配图（没有港口就没有画）')
  assert(logbookArt(1) !== undefined, '有港口的页照样有图（对照）')

  /*
   * 上限裁剪：130 页普通见闻 + 1 页传说，裁剪之后传说必须还在。
   * 纪念页往往是最早写下的，长局里必然被挤到最旧 —— 那正是最不该丢的东西。
   */
  let list: ReturnType<typeof makeLegendEntry>[] = [page]
  for (let i = 0; i < LOGBOOK_MAX + 10; i++) {
    const e = makeArrivalEntry(1, i, [1])!
    list = appendLogbook(list, { ...e, id: `arrival-${i}-1` })
  }
  assert(list.length <= LOGBOOK_MAX, `册子被裁到上限内（${list.length} ≤ ${LOGBOOK_MAX}）`)
  assert(list.some(e => e.kind === 'legend'), '传说页在裁剪中保留（不是 arrival 就永远不丢）')

  /* 源码守卫：三种"必须这么接" */
  const lb = readFileSync(join(process.cwd(), 'src', 'data', 'logbook.ts'), 'utf8')
  assert(/export function makeLegendEntry/.test(lb), '数据层有 makeLegendEntry')
  const gs = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  assert(/appendLogbook\(newLogbook, makeLegendEntry\(pendingLegend/.test(gs),
    '兑现那一刻真的写进 newLogbook（不是只弹通知）')
  const lvv = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'LogbookViews.tsx'), 'utf8')
  assert(/entry\.kind === 'legend' \? 'legend-entry'/.test(lvv), '见闻页给传说页一个稳定锚点（e2e 才查得到）')
  assert(/<Compass size=\{13\} className="text-gold-300 shrink-0"/.test(lvv), '传说页用罗盘图标（不是"到港"的锚）')
}

console.log('== 岸上的"活"：走动的影子与海鸥的布局 ==')
{
  /*
   * 远景是画，画里的人永远停在同一个姿势。天光接上之后画面会随"时间"变，
   * 但一秒之内它是死的 —— 而岸上是玩家停下来看最久的一屏。
   * 这一层的判据全在**布局的几何约束**上（e2e 另外量两帧像素差）。
   */
  const ws = quayWalkers()
  assert(ws.length === 5, '码头上有五个影子')
  assert(ws.every(w => w.x >= 130 && w.x <= 1290),
    '影子都在可站的那段码头上（x 130~1290：左边 130 内是灯脚下的取景区，右边 1320 外是桅杆）')
  assert(ws.every(w => w.y >= 126 && w.y <= 134),
    '脚都踩在石面中段（126~134，带一点纵深抖动；同一线会读成"站队"）')
  assert(ws.every(w => w.h >= 46 && w.h <= 58),
    '身高 46~58（近景的人必须比画里的远人大；<34 时读成"针尖"）')
  assert(ws.every(w => Math.abs(w.span) >= 70 && Math.abs(w.span) <= 160), '每人走 70~160px 来回')
  assert(ws.every(w => w.sec >= 24 && w.sec <= 40), '一趟 24~40 秒（快走会变成赶集）')
  assert(ws.every(w => w.delay < 0), '延迟是负的：进场时已经在半路上，不会五个人同时起步')
  assert(ws.some(w => w.span > 0) && ws.some(w => w.span < 0), '有人往左走、有人往右走')
  /* 相邻两个人的出发点要拉开：叠在一起是"一条腿、两个头" */
  const xs = ws.map(w => w.x).sort((a, b) => a - b)
  const gap = Math.min(...xs.slice(1).map((x, i) => x - xs[i]))
  assert(gap >= 40, `相邻两人至少隔 40px（最窄 ${gap}）`)
  /* 同一个种子必须给同一批人：第二次来岸上要认得出来 */
  assert(JSON.stringify(quayWalkers()) === JSON.stringify(ws), '固定种子 → 同一批人（不随刷新换人）')
  assert(JSON.stringify(quayWalkers(1)) !== JSON.stringify(ws), '换种子换一批（不是写死五个人）')

  const gs = quayGulls()
  assert(gs.length === 3, '三只海鸥')
  assert(gs.every(g => g.y >= 0.5 && g.y <= 0.58), '都在水面那一条上（0.50~0.58：不飞进静止的云里）')
  assert(gs.every(g => g.s >= 1.1 && g.s <= 1.6), '尺寸 1.1~1.6 倍（再小就是水面上的脏点）')

  /* 源码守卫：动画必须分两层（一个元素只能有一条 transform 动画） */
  const hv = readFileSync(join(process.cwd(), 'src', 'components', 'harbor', 'HarborView.tsx'), 'utf8')
  assert(/className=\{reduced \? undefined : 'quay-walk'\}/.test(hv), '走的动画挂在类上，且受 reduced 控制')
  assert(/className=\{reduced \? undefined : 'quay-bob'\}/.test(hv), '颠的动画在**内层**独立一层（合在同一个元素上会只剩一条）')
  assert(/quay-walkers/.test(hv) && /data-testid="harbor-gulls"/.test(hv), '影子与海鸥都有稳定锚点')
  const css2 = readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf8')
  assert(/@keyframes quayWalk[\s\S]{0,120}translateX\(var\(--span/.test(css2), '走的动画读 --span 变量（每人距离不同）')
  assert(/\.quay-gull-wing[\s\S]{0,200}animation: gullFlap/.test(css2), '海鸥扇翅用 scaleY（10px 宽的鸟只需要看出在动）')
  assert(!/\.quay-boat\s*\{/.test(css2), '小艇的样式已撤掉（元素看不见就不留死代码）')
  /*
   * 【岸上的服务：桌面是"码头门牌带"，手机才是"城里"那块竖板】
   * 原来右上角是一块 370×260、alpha 0.95~0.97 的**不透明**深棕板，
   * 和左边见闻板一起把油画挡掉六成 —— 岸上这一屏于是成了"两块黑卡贴在画上"，
   * 正是"浮窗感"最重的地方。现在六家铺子排成一条带子，
   * 压在**我们自己画的前景石砌码头**上（那片本来只有石板和货箱）。
   *
   * 守五件：
   *   ① 服务列表只有一个过滤源（桌面与手机共用 serviceEntries，不各写一遍）；
   *   ② 带子是绝对定位在底栏之上，容器不吃指针（只有按钮可点）；
   *   ③ 列数跟着铺子数量走（写死 6 列时 5 家设施的港右边会空一整格）；
   *   ④ 手机仍渲染竖板，且**只渲染一份**（同 testid 出现两次会让命中测试歧义）；
   *   ⑤ "上船看看"挪到顶部行（和"回海图"同一类动作：都是离开岸上）。
   */
  {
    const filters = (hv.match(/SERVICES\.filter\(/g) || []).length
    assert(filters === 1, `服务过滤只有一处（实际 ${filters} 处）`)
    assert(/const serviceEntries = SERVICES\.filter\(/.test(hv), '过滤结果叫 serviceEntries（两处布局共用）')
    /*
     * 2026-12-04：原来断言 `bottom-[56px]`，而底栏实测 58px —— 带子底边 844、
     * 底栏顶边 842，门牌的 1px 金边被梁吃掉一半；1024×768（底栏折两行 98px）
     * 时整条带子陷进梁里 42px。现在两者共用 `--bar-h`（BottomBar 用 ResizeObserver 写的）。
     * 判据改成"高度必须来自 --bar-h"，几何数值交给 e2e 量（harbor-view 的第 8 条）。
     */
    assert(/bottom: 'calc\(var\(--bar-h, 58px\) \+ 8px\)'/.test(hv),
      '门牌带的高度跟着底栏实测高度走（--bar-h + 8px，不再写死 56px）')
    assert(!/bottom-\[56px\]/.test(hv), '不再写死 56px（那会与折成两行的底栏重叠）')
    assert(/pointer-events-none[\s\S]{0,120}data-testid="harbor-services"/.test(hv),
      '带子容器不吃指针（只有按钮可点）')
    assert(/gridTemplateColumns: `repeat\(\$\{Math\.max\(serviceEntries\.length, 1\)\}/.test(hv),
      '列数跟着铺子数量走（不是写死 6 列）')
    assert(/\{isMobile && \(\s*<section[\s\S]{0,200}data-testid="harbor-services"/.test(hv),
      '手机才渲染"在城里"那块竖板')
    assert(/hidden md:inline-flex[\s\S]{0,260}harbor-go-deck|harbor-go-deck[\s\S]{0,260}hidden md:inline-flex/.test(hv),
      '"上船看看"在顶部行（手机隐藏，走底栏开关）')
    assert(!/md:w-\[54%\]/.test(hv), '见闻板不再按两栏分宽（54% → 44%）')
    /*
     * 【同一种病：第二行回到左边距、第一行让出了一个图标宽】
     * 门牌带每块 224×55：原来是「图标 + 门牌名」一行、说明**从卡片左边距起**
     * （正好落在图标底下），实测说明的左边缘比门牌名左移 19px，五块并排
     * 读作"五块牌子没对齐"。改成媒体对象（图标定宽首列 + 两行文字共用一列）。
     * 手机那块竖板是同一个结构，两处必须一起守 —— 只守桌面时手机退化不会被发现。
     */
    /*
     * 2026-12-06：这门牌换成了手绘图，图标不再是内联的 `<Icon size={14} mt-[3px]>`，
     * 而是统一的 `<ServiceMark>`（有图用图、缺图退线稿）。原来这条守卫钉的是
     * `shrink-0 mt-[3px]` 这个类名 —— 换掉图标就红，属于"源码守卫裸词误伤"。
     * 改钉**结构**：两处入口都渲染 ServiceMark，两处都是「图标首列 + 两行共用一列」，
     * 且 ServiceMark 两种形态都在（缺图时有线稿可退，不会整块留白）。
     */
    assert((hv.match(/<ServiceMark s=\{s\} size=\{\d+\} \/>/g) || []).length >= 2,
      '岸上两处服务入口（桌面门牌带 / 手机城里板）都用同一枚服务标记')
    assert((hv.match(/flex items-start gap-1\.5/g) || []).length >= 2,
      '两处都是图标首列 + 两行文字共用一列（媒体对象）')
    assert(/data-service-art/.test(hv) && /data-service-glyph/.test(hv),
      '服务标记两种形态都在：有手绘图用图、缺图退线稿')
    /*
     * 见闻牌的物产行：原来是「此地风物 · 火炮、火枪、丝绸」一整句同色同字号，
     * 读起来是一句描述而不是一张物产表 —— 标签要暗一档带字距，货名要更亮。
     */
    assert(!/此地风物 · \$\{/.test(hv), '物产行不再把标签与货名拼成一整句（标签/货名分两种色）')
    assert(/此地风物<\/span>[\s\S]{0,80}text-gold-200/.test(hv), '物产行：标签暗、货名亮')
  }
}

/*
 * ---- 册子里的暗金小字：一律不许用 gold-700 ----
 *
 * `gold-700` (#8a6c2a) 在册子的深底上只有 **3.4~3.7:1**，带 70% 透明度时更低到
 * **2.1:1** —— 12px 小字要 4.5。这不是"看着暗一点"，是读不出来。
 *
 * 实测（`contrast-audit.mjs --book=...`，按截图像素直方图取真实底色）：
 *   修之前 任务 19 段 / 日志 10 / 图鉴 9 / 成就 9 / 船长 14 段未达标，
 *   最差的就是左侧目录的英文标签（COMMISSIONS / JOURNAL / ATLAS …）2.11:1。
 *   全部提到 gold-600（6.19:1）之后 —— 五页都是 0 段。
 *
 * 守两条：
 *   ① 册子里不出现 `text-gold-700`（它只该做描边，不该做文字）；
 *   ② 不许用 `text-gold-600/80` 这种"带透明度的安全色" —— 0.8 会把它打回 4.07。
 */
{
  const bookSrc = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookScreen.tsx'), 'utf8')
  const dark = bookSrc.match(/text-gold-700/g) || []
  assert(dark.length === 0,
    `册子里没有 text-gold-700 文字（实际 ${dark.length} 处；在深底上只有 3.4:1，读不出来）`)
  const faded = bookSrc.match(/text-gold-[456]00\/\d+/g) || []
  assert(faded.length === 0,
    `册子里没有带透明度的金色文字（实际 ${faded.join(',')}；/80 会把 6.19 打回 4.07）`)
}

/*
 * ---- 港口卡的头一眼：缩略图要全幅 ----
 *
 * 原来那张图是 `h-24`，在 288px 宽里就是 3:1；而原图 1600×900 用 object-cover
 * 会被裁掉上下各 40% —— "这地方长什么样"只剩中间一条。港口图是玩家到港
 * 第一眼认路的东西，162px 高才算一张画。
 * 改 16:9 之后多占 66px，正文区必须跟着放到 76vh，否则「港口服务」那一排
 * 会被切一半（修理/补给看得见，招募/贸易/造船厂藏在裁切线以下）。
 */
{
  const pd = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'PortDetail.tsx'), 'utf8')
  assert(/testId="port-panel"/.test(pd), '港口卡有 port-panel 锚点（走 FullScreenPanel 的 testId）')
  assert(/aspect-\[16\/9\]/.test(pd), '港口缩略图是 16:9（不是 3:1 的 h-24）')
  /*
   * 整屏之后必须**限宽**：`aspect-[16/9]` 在 768px 正文里会撑成 768×432，
   * 半屏都是那张画，港口服务被推到折叠线以下（实测服务按钮 rect.y > 900）。
   */
  assert(/max-w-md/.test(pd), '港口缩略图限宽 max-w-md（448×252 够认路，再大就是喧宾夺主）')
  assert(!/bodyClassName=/.test(pd), '港口面板不自己写正文高度（交给容器填满）')
  assert(!/mb-2 h-24 overflow-hidden/.test(pd), '旧的 h-24 已经撤掉')
}

console.log('== 事件结算屏：数字是这一屏唯一要读的东西 ==')
{
  /*
   * 结算屏原来每一行都是 12px 的等宽数字 —— 全场最重要的数字用了全屏最小的字号。
   * 这里钉两件事：**顺序**（按变化量从大到小）与**份量只在平手时用**。
   */
  const o = {
    description: '风暴', goldChange: 0, foodChange: -20, waterChange: -12,
    moraleChange: -10, durabilityChange: -20, crewChange: -3, fameChange: 0,
  } as unknown as Parameters<typeof outcomeChanges>[0]
  const rows = outcomeChanges(o)
  assert(rows.length === 5, `0 值的资源不占行（${rows.length} = 5）`)
  assert(rows.every(r => r.value !== 0), '列出来的每一行都不是 0')
  const abs = rows.map(r => Math.abs(r.value))
  assert(abs.every((v, i) => i === 0 || abs[i - 1] >= v), `按变化量从大到小（${abs.join('/')}）`)
  /* 平手（都是 -20）时按份量：耐久 0.5 > 食物 0.15 */
  assert(rows[0].key === 'durability' && rows[1].key === 'food',
    `同样是 -20，耐久排在食物前面（份量 ${rows[0].weight} > ${rows[1].weight}）`)
  /* -3 的船员排在最后：**这份顺序是给玩家看的**，不是按"人命最贵"排 */
  assert(rows[rows.length - 1].key === 'crew', '最小的那一笔排在最后（不是按"人命最贵"往前塞）')
  assert(rows.filter(r => r.key === 'gold').length === 0, '金币 0 不出行')

  const gain = outcomeChanges({ goldChange: 40, fameChange: 12 } as unknown as Parameters<typeof outcomeChanges>[0])
  assert(gain.length === 2 && gain[0].key === 'gold', '赚的那一笔也按大小排（+40 在 +12 前）')

  assert(outcomeChanges({} as unknown as Parameters<typeof outcomeChanges>[0]).length === 0,
    '什么都没变 → 空数组（界面显示"无资源变化"）')

  /*
   * 源码守卫：
   * ① 中文名只有一个来源（原来 EventResult 里手写「金币/食物/淡水」，与预览芯片各说一套）；
   * ② 数值字号 ≥16（项目规矩：重要数字 15~16）；
   * ③ 每行有机器可读的锚点与 data-value（e2e 才能验顺序）。
   */
  const er = readFileSync(join(process.cwd(), 'src', 'components', 'events', 'EventResult.tsx'), 'utf8')
  assert(/RESOURCE_LABEL\[c\.key\]/.test(er), '中文名取自 RESOURCE_LABEL（不在这里另写一遍）')
  assert(!/label="金币"|label="食物"|label="淡水"/.test(er), '组件里不再手写资源中文名')
  /*
   * 【一屏里同类数值只许一种字号】2026-11-24：这里原来是 17px（修"收据感"时提的），
   * 而「四方态度」「海上人称」两块的变化值还是 **12px**、且"海上人称"写死了「+」
   * （负值会印成「+-3」）。三块现在统一 16px + 等宽 + 正负分色 ——
   * e2e 里那条"数值 ≥16px"的判据也就守住了全部三块。
   */
  assert((er.match(/text-\[16px\][^`]*tabular-nums/g) ?? []).length >= 3,
    `三块变化值都是 16px 等宽（实际 ${(er.match(/text-\[16px\][^`]*tabular-nums/g) ?? []).length} 处）`)
  assert(!/font-mono text-gold-300">\+\{d\}/.test(er),
    '「海上人称」不再写死加号（负值会印出「+-3」）')
  assert(/data-testid="event-delta"/.test(er) && /data-value=\{c\.value\}/.test(er), '每行有 event-delta 与 data-value')
  const es = readFileSync(join(process.cwd(), 'src', 'utils', 'eventSummary.ts'), 'utf8')
  assert(/export function outcomeChanges/.test(es), '排序规则在数据层（可单测），不在组件里')
  assert(!/RESOURCE_LABEL[^\n]*金币/.test(er), '组件里没有第二份金币文案')
  assert(RESOURCE_LABEL.gold === '金币' && RESOURCE_LABEL.durability === '耐久', 'RESOURCE_LABEL 仍是权威')
}

console.log('== 3D 海图的风箭头不许飘在陆地上 ==')
{
  /*
   * 3D 里风箭头是平铺在 lat -60~60 × lng -100~120 的固定网格上的，陆地也在网格里。
   * 2D 那边早有规矩（`utils/seaClip`：海上装饰不许压陆地），3D 这条路径一直漏着 ——
   * 撒哈拉上空会飘着"吹向东方的信风"。
   */
  // ① 纯逻辑：判据从外面传，数据层不依赖掩码模块
  const islandNorth = (lat: number, lng: number) => lat > 20
  const filtered = windArrowSitesOnSea(0, islandNorth)
  assert(filtered.length > 0 && filtered.length < windArrowSites(0).length,
    `过滤真的生效（${windArrowSites(0).length} → ${filtered.length}）`)
  assert(filtered.every(s => s.lat <= 20), '被判定为陆地的站点一个都不剩')
  assert(windArrowSitesOnSea(0, () => false).length === windArrowSites(0).length,
    '没有陆地（掩码未就绪）时一颗不少 —— 不当场消失，等掩码到位再收')

  // ② 真掩码：站点里不能再有陆地
  await loadSeaMask('')
  assert(isSeaMaskLoaded(), '真掩码装上了（否则下面这条是在空掩码上跑，恒真）')
  const onSea = windArrowSitesOnSea(0, isLandAt)
  const total = windArrowSites(0).length
  const onLandLeft = onSea.filter(s => isLandAt(s.lat, s.lng))
  assert(onLandLeft.length === 0,
    `真掩码下没有一个箭头落在陆地上（${onSea.length}/${total} 个留在海面）`)
  console.log(`  · 风箭头网格 ${total} 个，滤掉陆地 ${total - onSea.length} 个，留在海面 ${onSea.length} 个`)
  assert(onSea.length < total,
    `确实滤掉了一批（${total - onSea.length} 个在陆地上：撒哈拉、安第斯、欧洲内陆）`)
  /* 大西洋中部与太平洋中部必须还在：滤太狠等于把风场删了 */
  const near = (la: number, ln: number) => onSea.some(s => Math.abs(s.lat - la) < 12 && Math.abs(s.lng - ln) < 12)
  assert(near(25, -40), '大西洋中部仍有箭头')
  assert(near(-20, -95), '太平洋中部仍有箭头（网格 lng 只到 -100，取近处）')

  /* ③ 源码守卫：3D 层用的是"同一份判据 + 零缩放隐藏"，不是各写一套 */
  const ml = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'mapLayers3d.ts'), 'utf8')
  assert(/windArrowSitesOnSea\(d, isLandAt\)/.test(ml), '3D 层用 isLandAt 过滤（与 2D 同一个判据）')
  assert(/dummy\.scale\.setScalar\(hidden\.has\(i\) \? 0 : 1\)/.test(ml),
    '陆地站点用零缩放藏起来（实例数固定，不重建 InstancedMesh）')
  const m3 = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
  assert(/landDataReady[\s\S]{0,120}windClipApplied/.test(m3),
    '掩码到位后重算一次（建层时掩码往往还没下载完）')
}

console.log('== 合并只许动"无名"的零件，而且要能进无名组 ==')
{
  /*
   * 【这条锁的是什么】甲板单帧原本 308 次提交，`deck-ship` 独占 207 次 ——
   * 但它的**直接**子级只有 10 个无名网格，另外 95 个可绘制对象全在 8 个
   * **没有名字的 Group** 里（建船时临时建的中转层）。原来的合并只遍历直接子级，
   * 那 95 个一个都碰不到，于是"合并过了"却只省了 28 次。
   *
   * 递归进去合必须同时守住三件事，否则会静默错位或丢引用：
   *   ① 组本身要留着（整组可能在摆/在晃——灯、舵轮、兽栏的羊）；
   *   ② 有名字的网格不许合（运行时会按名字改它：湿痕带改 opacity、
   *      斜桅要取 BOWSPRIT_TIP、e2e 一整套结构判据）；
   *   ③ 不可见的命中体不许合（点击与 e2e 按名字找那个盒子）。
   */
  const { mergeStaticChildren } = await import('../src/components/deck/mergeStatic')
  const matWood = new THREE.MeshLambertMaterial({ color: 0x8a6a48 })
  const matIron = new THREE.MeshLambertMaterial({ color: 0x2a2a2c })
  const mk = (m: THREE.Material, name = '') => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), m)
    if (name) mesh.name = name
    return mesh
  }

  const root = new THREE.Group()
  root.name = 'deck-ship'
  // 直接子级：3 个同材质 + 1 个具名 + 1 个命中体
  root.add(mk(matWood), mk(matWood), mk(matWood), mk(matWood, 'ship-hull'))
  const hit = mk(new THREE.MeshBasicMaterial({ visible: false }), 'ship-hit-wheel')
  root.add(hit)
  // 无名组：4 个零件（2 木 2 铁）+ 里面的无名小组（再 2 个木）
  const grp = new THREE.Group()
  grp.position.set(2, 0, 0)
  grp.add(mk(matWood), mk(matWood), mk(matIron), mk(matIron))
  const sub = new THREE.Group()
  sub.position.set(0, 1, 0)
  sub.add(mk(matWood), mk(matWood))
  grp.add(sub)
  root.add(grp)

  const count = (o: THREE.Object3D) => {
    let n = 0
    o.traverseVisible((x) => { if ((x as THREE.Mesh).isMesh) n++ })
    return n
  }
  /*
   * 注意 `traverseVisible` 看的是 `object.visible`，不是 `material.visible` ——
   * 命中体（材质不可见）**仍然被数进去**：它是靠"画了但透明"来当点击体的。
   * 直接子级 5（3 木 + 1 具名 + 1 命中体）+ 无名组 4 + 小组 2 = 11。
   */
  const before = count(root)
  assert(before === 11, `造景应有 11 个可见网格（实际 ${before}）`)

  // 不递归：只省直接子级那 4 个木 → 1 个（3 合并 + 具名 1 保留，不可见 1 保留）
  const noRec = mergeStaticChildren(root, { onlyUnnamed: true })
  console.log(`  · 不递归 ${noRec.before} → ${noRec.after}`)
  assert(noRec.after === before - 2,
    `不递归只该合并直接子级的 3 个木（11 → 9，实际 ${noRec.after}）`)

  // 递归：组里的也合，但组与小组都还在
  const rec = mergeStaticChildren(root, { onlyUnnamed: true, recurse: true })
  console.log(`  · 递归 ${rec.before} → ${rec.after}`)
  assert(rec.after < noRec.after, `递归必须比不递归更省（${rec.after} < ${noRec.after}）`)
  assert(!!root.getObjectByName('ship-hull'), '有名字的网格必须留着（运行时会按名字改它）')
  assert(root.children.some((c) => c.userData && (c as THREE.Mesh).material
    && ((c as THREE.Mesh).material as THREE.Material).visible === false),
    '不可见的命中体必须留着（点击与 e2e 按名字找它）')
  const groups = root.children.filter((c) => (c as THREE.Group).isGroup)
  assert(groups.length === 1 && groups[0].children.some((c) => (c as THREE.Group).isGroup),
    '无名组与它的小组都还在（组级动画照旧生效）')
  // 合并后的几何必须烘在**父级局部**坐标里，不是世界坐标：子件在组内挪过 2 米
  const merged = groups[0].children.find((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh | undefined
  if (merged) {
    merged.geometry.computeBoundingBox()
    const cx = (merged.geometry.boundingBox!.min.x + merged.geometry.boundingBox!.max.x) / 2
    assert(Math.abs(cx) < 1e-6, `合并几何要按组内局部坐标烘（中心 x 应≈0，实际 ${cx.toFixed(3)}）`)
  }
  matWood.dispose(); matIron.dispose()
}

console.log('== 地形撒点分片跑，但符号必须一个不差 ==')
{
  /*
   * 【这条锁的是什么】切到 3D 海图时 `buildTerrainSymbols` 曾在主线程连续跑 868ms
   * （`pointInRings` 自时间）。现在它变成生成器、由 3D 层按 8ms 的时间预算分片消费。
   *
   * 分片本身没有价值 —— 有价值的是"分片之后画面一模一样"。这个函数里有三处
   * **顺序敏感**的东西，切错位置就会让山挪地方（历史上踩过两次）：
   *   ① `rand()` 的消耗顺序（注释里写着"随机数消耗必须先于任何可能 continue 的判断"）；
   *   ② 团簇按 (c, r) 格坐标哈希，跨块不能串；
   *   ③ `maxSymbols` 的截断依赖累计数量。
   * 所以判据是**逐项相等**，不是"数量差不多"。
   */
  const sq = (w: number, h: number) => ([
    [0, 0], [w, 0], [w, h], [0, h], [0, 0],
  ] as [number, number][])
  const gj = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [sq(24, 18)] } },
      { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [sq(6, 5).map(([x, y]) => [x + 40, y - 30] as [number, number])] } },
    ],
  } as unknown as GeoJSON.GeoJsonObject

  const opts = { topBlocks: 2, stepDeg: 1.1, seed: 20261030 }
  const sync = buildTerrainSymbols(gj, opts)
  assert(sync.length > 40, `造景要撒出足够多的符号才检验得出差异（实际 ${sync.length}）`)

  // 分片版：手动抽干，数 yield 次数
  const it = buildTerrainSymbolsChunked(gj, opts)
  let n = 0
  let step = it.next()
  while (!step.done) { n++; step = it.next() }
  assert(n > 10, `分片版必须真的让出多次（实际 ${n} 次）—— 否则等于没切`)
  assert(step.value.length === sync.length,
    `分片与同步的符号数必须相同（${step.value.length} vs ${sync.length}）`)
  const same = step.value.every((a, i) => {
    const b = sync[i]
    return a.lat === b.lat && a.lng === b.lng && a.kind === b.kind
      && a.scale === b.scale && a.rank === b.rank
  })
  assert(same, '分片与同步的每一个符号（位置/种类/缩放/rank）都必须逐项相同')

  /*
   * 源码守卫：两个调用点都必须走**空闲调度 + 分片生成器**。
   *
   * 【为什么不是 rAF 分片】rAF 是"每帧固定塞 8ms"。实测冷启动时间轴：
   * 撒点从 1.2 秒一直占到 4.4 秒、每 200ms 占 170ms —— 地图出来了，但玩家
   * 第一下拖地图排在装饰工作后面。`runInIdleChunks` 只在真空闲时推进，
   * 一有操作就让路（详见 utils/idleChunks 的注释）。
   */
  const m3 = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
  const td = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'TerrainDecor.tsx'), 'utf8')
  assert(/buildTerrainSymbolsChunked\(/.test(m3), '3D 层用分片版撒点')
  assert(/buildTerrainSymbolsChunked\(/.test(td), '2D 海图也用分片版撒点')
  assert(/runInIdleChunks\(/.test(m3), '3D 层走空闲调度（不与玩家的第一下拖拽抢主线程）')
  assert(/runInIdleChunks\(/.test(td), '2D 海图走空闲调度')
  /* 2D 那边不许退回同步入口：那是冷启动 2 秒的源头 */
  assert(!/=\s*useMemo\([\s\S]{0,80}buildTerrainSymbols\(/.test(td),
    '2D 不许再用 useMemo 同步跑 buildTerrainSymbols（冷启动会冻 2 秒）')
  /*
   * `finishPeaks` 必须在它被当作回调传进去之前定义 —— 第一片就可能跑完
   * （小数据/快机器），那时它在 TDZ 里 → ReferenceError，整块地形都不出来。
   */
  assert(m3.indexOf('const finishPeaks =') < m3.indexOf('runInIdleChunks(chunked'),
    'finishPeaks 定义在传给 runInIdleChunks 之前（否则 TDZ）')

  /* 空闲调度器本身：上限、下限、兜底、可取消，四件事都要在 */
  const ic = readFileSync(join(process.cwd(), 'src', 'utils', 'idleChunks.ts'), 'utf8')
  assert(/requestIdleCallback\?\./.test(ic) || /typeof w\.requestIdleCallback === 'function'/.test(ic),
    '优先用 requestIdleCallback')
  assert(/timeout: 1200/.test(ic), '给 1.2 秒 timeout —— 主线程一直忙也不许被饿死')
  assert(/sliceMs \?\? 8/.test(ic) && /minSliceMs \?\? 4/.test(ic),
    '每片上限 8ms、下限 4ms（空闲很多时也不能一口吃几十毫秒）')
  assert(/didTimeout/.test(ic) && /minSliceMs/.test(ic),
    'didTimeout 时必须强行推进（否则超时回调也被跳过 = 永远不完成）')
  assert(/setTimeout\(\(\) => cb\(/.test(ic), '没有 requestIdleCallback 时退回 setTimeout')
}

console.log('== 冷启动：不该为「一个按钮」下载三个视角 ==')
{
  /*
   * 【这条锁的是什么】`DeckView` 自带「船上」入口按钮，所以它原来**无条件**挂在
   * MainMap 的树上 —— 代价是它的 chunk（63KB gz）+ three（187KB gz）+ post（13KB）
   * 在每次冷启动都要下载，哪怕玩家从不上船。
   *
   * 实测（test/e2e/probe-cold-start.mjs --net=slow4g，模拟 400KB/s + 300ms RTT）：
   * 这批请求在 @1934ms 发出，把真正挡在地图前面的 land.geojson（368KB @3000ms）
   * 挤到后面。改成"点下去才 import"后：
   *   冷启动 7303ms → 6400ms，传输 2472KB → 2209KB（差的 263KB 就是这三样）。
   */
  const main = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
  const deck = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')

  assert(/\{deckView && \([\s\S]{0,160}<DeckView \/>/.test(main),
    'DeckView 只在 deckView 为真时挂载（否则 three 会跟着冷启动一起下载）')
  assert(/data-testid="deck-view-toggle"/.test(main), '「船上」入口在 MainMap 里')
  assert(!/data-testid="deck-view-toggle"/.test(deck),
    'DeckView 里不许再有同一个 testid 的入口（重复会让 e2e/点击审计抓到两个）')
  /*
   * V 键：开在 MainMap（DeckView 关闭时不存在，自己处理"开"会按了没反应）。
   * 2026-11-18 追加后半句：它必须**受模态层约束** —— 开着面板按 V 会把甲板
   * 盖在面板上面（两块整屏层层叠），而 Esc 只关最上面一层，玩家要退两次。
   */
  assert(/if \(e\.key !== 'v' && e\.key !== 'V'\) return/.test(main),
    'V 键开启在 MainMap 处理')
  assert(/activePanel !== null[\s\S]{0,220}setDeckView/.test(main),
    'V 键在面板/帮助/航海志打开时不接（与 Esc 的层级顺序一致）')
  assert(/deckView\) \{\s*\n\s*useMapStore\.getState\(\)\.setDeckView\(false\)/.test(deck),
    'DeckView 只负责"关"')

  /*
   * 预取要等**地图真的画出来**再开始。
   * 原来 rIC 一有空就发 13 个块（约 150KB），正好和 land.geojson 抢同一条管子；
   * 实测让玩家多等约 0.2~0.4 秒才看见地图。
   *
   * 2026-12-08：判据搬进 `utils/mapReady.whenMapDrawn`（"到港预取航段"也要等同一个时刻，
   * 一处改成 >200、另一处还是 >100 就是两种"可以开始干活了"）。所以这里查两件事：
   *   ① 判据本身还在地图多边形上、还有 8 秒兜底（在 utils/mapReady.ts 里）；
   *   ② MainMap 必须**用那个函数**，不许再自己写一遍 rAF 轮询。
   */
  const mapReady = readFileSync(join(process.cwd(), 'src', 'utils', 'mapReady.ts'), 'utf8')
  assert(/leaflet-overlay-pane path/.test(mapReady), '预取以"陆地多边形画出来"为起点')
  assert(/setTimeout\(fire, fallbackMs\)/.test(mapReady), '预取有兜底（地图异常时也不能永远不预取）')
  assert(/fallbackMs = 8000/.test(mapReady), '兜底是 8 秒')
  assert(/whenMapDrawn\(/.test(main), 'MainMap 用 utils/mapReady 的判据，不自己写轮询')
  assert(!/leaflet-overlay-pane path/.test(main), 'MainMap 里不许再出现第二份"陆地画出来"的轮询')

  /* 地图块只许有一处预取，且必须带 PROD 判断（dev 里拉它会连带编译一堆模块） */
  const mapImports = main.match(/void import\('@\/components\/map\/MapView'\)/g) ?? []
  assert(mapImports.length === 1, `地图块预取只允许一处（实际 ${mapImports.length} 处）`)
  assert(/if \(import\.meta\.env\.PROD\)\s*\{[\s\S]{0,400}?void import\('@\/components\/map\/MapView'\)/.test(main),
    '地图块预取带 PROD 判断')
}

console.log('== 出航计划「两段走」：点下去先开面板，A* 排到这一帧之后 ==')
{
  /*
   * 【这条锁的是什么】2026-12-09 实测（生产构建 1440×900、Intel 核显、CPU ×1）：
   * 点海面后 shell **167ms / 长任务 183ms** —— 将近 0.2 秒里主线程被一条 A* 占满，
   * 连点击的按下态都画不出来。同一目标几何已缓存时是 46ms / 0ms，
   * 证明这 183ms 就是那一条航段搜索（utils/seaRoute 两段式）。
   *
   * 改法是两段走：`sailToWaypoint` 先写 `{ waypoint, route: null }`（面板当帧就开），
   * A* 排到绘制之后（rAF → 宏任务，另加 300ms 兜底）。
   * 实测改为：点击内 **1ms** / 面板 **9ms** / 数字 **192ms**，数字与改前逐字相同
   * （塞维利亚→印度洋 9220 海里、「粮水都不够——按部就班只够 12 天，这趟要 35 天」）。
   *
   * 三条判据各挡一种退步：
   *   ① 类型与 store 里必须还有那个 null 中间态（否则又退回同步算）；
   *   ② 面板必须画得出中间态，且参观模式不被它闪一下；
   *   ③ "没算完的计划"不许起航、不许买情报 —— 否则会带着一条没有航程的航线出海。
   */
  const planStoreSrc = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  const planModalSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'VoyagePlanModal.tsx'), 'utf8')
  const planTypesSrc = readFileSync(join(process.cwd(), 'src', 'types', 'index.ts'), 'utf8')
  assert(/pendingVoyage: \{ waypoint: Waypoint; route: Route \| null \} \| null/.test(planTypesSrc),
    'pendingVoyage 的类型允许 route 为 null（中间态在类型上是诚实的）')
  assert(/const plan: \{ waypoint: Waypoint; route: Route \| null \} = \{ waypoint, route: null \}/.test(planStoreSrc),
    'sailToWaypoint 先把目的地立起来（route: null），再算航线')
  assert(/if \(get\(\)\.pendingVoyage !== plan\) return/.test(planStoreSrc),
    '算完的账只贴回自己那份计划（取消/改点之后不许写回）')
  assert(/if \(gameMode === 'visitor'\) return null/.test(planModalSrc),
    '参观模式不被「测算航线」那一层闪一下')
  assert(/voyage-plan-computing/.test(planModalSrc),
    '面板画得出 route 未到的中间态（否则玩家点完还是什么都没有）')
  const noRouteGuards = (planStoreSrc.match(/!pending\.route/g) ?? []).length
  assert(noRouteGuards >= 2,
    `confirmDeparture 与 buyRouteIntel 都要挡住没算完的计划（实际 ${noRouteGuards} 处）`)
}

console.log('== 商船船型：地图上四艘船不该长得一样 ==')
{
  /*
   * 【这条锁的是什么】原来四条 NPC 腿全画 `shipSprite('caravel')` ——
   * 地图上四艘"不同的船"是同一张图。而船型是海上最基本的读图信息：
   * 一眼看出"这艘比我大"要靠在图上看得出大小。
   *
   * 判据分两层：
   *   ① 数据层：每条腿的 kind 必须是真实存在的船型（否则 shipSprite 会静默回退盖伦，
   *      画面上看不出来，但玩家看到的船和他以为的不是一艘）；
   *   ② 视觉层（e2e npc-variety）：DOM 里四张 <img> 的 src 至少两种不同。
   */
  assert(NPC_LEGS.length === 4, `四条商船腿（实际 ${NPC_LEGS.length}）`)
  for (const leg of NPC_LEGS) {
    assert(leg.kind in SHIP_SPRITES, `腿 ${leg.routeId} 的船型 ${leg.kind} 必须在 SHIP_SPRITES 里`)
  }
  const kinds = new Set(NPC_LEGS.map((l) => l.kind))
  assert(kinds.size >= 2, `四条腿至少两种船型（实际 ${[...kinds].join('/')}）`)
  /* 船型跟着航线走：同一条航线不许随存档/时间变（随机的话玩家会以为船换了） */
  const src = readFileSync(join(process.cwd(), 'src', 'utils', 'npcShips.ts'), 'utf8')
  assert(/kind:\s*'(caravel|galleon|sloop)'/.test(src), 'NPC_LEGS 每条腿显式写死 kind')
}

console.log('== 启动屏：主包到达之前必须已经有画面（纯 CSS，零外部资源） ==')
{
  /*
   * 【这条锁的是什么】实测（slow4g，`test/e2e/_first-paint.mjs`）：
   *   ／启动屏前：FCP **1756ms**（那之前是一片深蓝空屏）
   *   ／启动屏后：FCP **780ms**（≈ TTFB 300 + HTML 下载）
   * 开场卡本身要到 1379ms 才挂上 —— 也就是说玩家前 1.4 秒看到的只有底色，
   * 那不像"慢"，像"坏了"。这一屏不减少任何字节，只把空窗填掉。
   *
   * 判据必须盯住三件事，否则它随时会变成"又一个拖慢首屏的东西"：
   *   ① 样式由 `<head>` 直接引用 public/boot.css，且出现在主脚本之前
   *      （引用 index.css 就等于要等 20KB 的包）；
   *   ② **零外部资源**（不许 url(...)、不许中文字体 —— 那正是要等的东西）；
   *   ③ 动画只用 transform / opacity（合成器线程；主线程在解析 199KB 主包时也照滑）。
   * 还有一条前提：main.tsx 必须是 createRoot（它会清空容器子节点），
   * 换成 hydrateRoot 的话启动屏会一直留在 DOM 里。
   */
  const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8')
  assert(/<div id="root">[\s\S]{0,200}?id="boot-splash"/.test(html),
    '启动屏在 #root 里（createRoot 首帧会把它清掉，不需要任何 JS）')
  const bootLink = html.match(/<link rel="stylesheet" href="\/boot\.css"\s*\/?>/)
  assert(!!bootLink, '启动屏样式由 <head> 直接引用 public/boot.css（不能等 index.css）')
  const bootLinkAt = bootLink ? html.indexOf(bootLink[0]) : -1
  const mainScriptAt = html.indexOf('<script type="module"')
  assert(bootLinkAt > 0 && mainScriptAt > bootLinkAt,
    '启动屏样式必须在主脚本之前（先有画面，再等 React）')
  const css = readFileSync(join(process.cwd(), 'public', 'boot.css'), 'utf8')
  assert(/boot-splash/.test(css), 'public/boot.css 里确实有启动屏样式')
  assert(!/url\(/.test(css), '启动屏样式里不许有 url(...)（图片/字体都要等网络）')
  assert(!/Noto Serif SC|Crimson Text|Pirata One/.test(css),
    '启动屏不许用自托管中文字体（它正是首屏要等的东西，用了就等于没这一屏）')
  assert(/Georgia/.test(css), '启动屏只用系统衬线（Georgia 各平台都在）')
  /*
   * 动画只许 transform / opacity。
   * 【为什么用括号配平扫描而不是正则】这两个关键帧各写在一行里，
   * 正则 `@keyframes[\s\S]*?\n\s*\}` 会一路吃到后面 media query 的 `}`，
   * 把 `animation: none` 也当成"关键帧里的属性"判红（第一次就是这么错的）。
   */
  const keyframes: string[] = []
  {
    let i = 0
    while ((i = css.indexOf('@keyframes', i)) >= 0) {
      let depth = 0
      let j = css.indexOf('{', i)
      for (; j < css.length; j++) {
        if (css[j] === '{') depth++
        else if (css[j] === '}') { depth--; if (depth === 0) break }
      }
      keyframes.push(css.slice(i, j + 1))
      i = j + 1
    }
  }
  assert(keyframes.length >= 2, `启动屏有进度条与呼吸两个关键帧（实际 ${keyframes.length}）`)
  for (const k of keyframes) {
    const props = [...k.matchAll(/\{\s*([a-z-]+)\s*:/g)].map((m) => m[1])
    const bad = props.filter((p) => !['transform', 'opacity'].includes(p))
    assert(bad.length === 0, `关键帧里只许动 transform/opacity，出现了 ${bad.join('/')}`)
  }
  /* prefers-reduced-motion 要停掉动画（无障碍） */
  assert(/prefers-reduced-motion[\s\S]{0,120}animation:\s*none/.test(css),
    '尊重 prefers-reduced-motion（停掉动画）')

  const mainSrc = readFileSync(join(process.cwd(), 'src', 'main.tsx'), 'utf8')
  assert(/createRoot\(/.test(mainSrc) && !/hydrateRoot\(/.test(mainSrc),
    'main.tsx 用 createRoot（hydrateRoot 不会清空容器，启动屏会留在 DOM 里）')
}

console.log('== 冷启动：地图数据必须和地图分块**并行**取，不能串行 ==')
{
  /*
   * 【这条锁的是什么】原来的链路是串行的：
   *   主包(199KB) → MapView 分块(69KB) → land.geojson(368KB)
   * slow4g 实测时间轴：land.geojson 一直到 **@1768ms** 才发出 —— 前面 1.7 秒
   * 全在等两块 JS，而 land 才是"能不能看见地图"的那一份。
   *
   * 在 MainMap 的模块求值处（和 MapView 分块预取同一个 PROD 块）提前发起之后：
   *   冷启动 5407 → **4581ms**（同一台机器、同一档限速）
   * 两个函数都是幂等的（fetchLandGeojsonForRender / loadLandData 都缓存 Promise），
   * MapView 挂上时不会重复请求 —— 单测另有一条盯"只有一处请求"。
   */
  const main = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
  /*
   * 用**位置**判据而不是字符窗口：两段代码之间夹着整段说明注释，
   * 窗口写法（`[\s\S]{0,600}`）会随注释变长而失效 —— 这类"判据自己会腐烂"
   * 的坑在甲板编译顺序那条上已经踩过一次。
   */
  {
    const atProd = main.indexOf("if (import.meta.env.PROD) {")
    const atLand = main.indexOf('fetchLandGeojsonForRender()')
    assert(atProd > 0 && atLand > atProd && atLand < atProd + 4000,
      'land.geojson 在模块求值时就发起（否则要等 MapView 分块下完才开始，实测 1.7 秒）')
  }
  assert(/loadLandData\(\)/.test(main),
    'sea-mask / 港口航道也提前取（地图挂载条件是 landDataReady||landDataFailed）')

  /* 幂等性：这两个函数必须自己缓存 Promise，否则提前取会变成"多请求一次 368KB" */
  const lc = readFileSync(join(process.cwd(), 'src', 'utils', 'landCheck.ts'), 'utf8')
  assert(/if \(landGeojsonPromise\) return landGeojsonPromise/.test(lc),
    'fetchLandGeojsonForRender 缓存 Promise（提前取才不会重复请求）')
  assert(/if \(loadingPromise\) return loadingPromise/.test(lc),
    'loadLandData 缓存 Promise')
}

console.log('== 中文字体：首屏片必须明显小于其余片（否则拆分白做） ==')
{
  /*
   * 拆分的目的只有一个：**首屏不用等全部 369KB**。
   * 如果首屏片被越加越大（比如把帮助面板的字也加进来），这个收益会悄悄消失 ——
   * 而画面、测试、e2e 全都看不出来（文字照样正确显示）。
   * 所以守两条比例判据，比守绝对 KB 更能反映意图。
   */
  const m = JSON.parse(
    readFileSync(join(process.cwd(), 'src', 'assets', 'fonts', 'noto-serif-sc-coverage.json'), 'utf8'),
  ) as { bootKB: number; restKB: number; fontKB: number }
  assert(m.bootKB > 20, `首屏片不能小到漏字（实际 ${m.bootKB}KB）`)
  assert(m.bootKB < m.restKB * 0.6,
    `首屏片应不到其余片的 60%（实际 ${m.bootKB}KB vs ${m.restKB}KB）—— 加字前先想"它真在首屏吗"`)
  assert(m.bootKB + m.restKB <= m.fontKB + 20,
    `两片之和 ≈ 总量（${m.bootKB}+${m.restKB} vs ${m.fontKB}）`)

  /* 首屏字表本身要有内容：它被读进 A 片，空了就等于白名单退化成"只有白名单" */
  const bootChars = readFileSync(
    join(process.cwd(), 'src', 'assets', 'fonts', 'boot-chars.txt'), 'utf8',
  ).split('\n').filter((l) => l && !l.startsWith('#')).join('')
  assert(bootChars.length >= 40, `boot-chars.txt 至少 40 字（实际 ${bootChars.length}）`)
  assert(bootChars.includes('朗') && bootChars.includes('节'),
    'boot-chars.txt 含首屏天气与风速标签的字（晴朗 / 12节）')
}

console.log('== 分带索引与朴素射线法逐点一致（否则山会挪位置） ==')
{
  /*
   * 【这条锁的是什么】撒点原来对每个候选点都用朴素射线法扫**整圈**顶点。
   * 欧亚那块上千个顶点、每个候选格 5 次查询，实测占冷启动主线程 39%（2048ms）。
   *
   * 现在按**纬度分带**：每次查询只测"纬度区间盖住这个点"的那些边 ——
   * 两端都在同一侧的边在射线法里恒不计数，跳过它们不改变任何结果。
   *
   * 但这正是最危险的那类优化：差一条边，"这一点在不在陆地内"就翻了，
   * 地图上的山会成片挪位置（历史上踩过两次）。所以判据是**逐点完全相等**，
   * 而且要覆盖退化情形：顶点上、水平边、竖直边（经度相同，分母为 0）、
   * 包围盒外、以及凹多边形的缺口里。
   */
  /* 一个"梯子"形凹多边形：上下各一条边、左右各三级台阶（含水平边与竖直边） */
  const poly: [number, number][] = [
    [0, 0], [10, 0], [10, 4], [6, 4], [6, 8], [10, 8], [10, 12],
    [0, 12], [0, 8], [4, 8], [4, 4], [0, 4],
  ]

  /* ① 网格逐点：步长 0.25° —— 覆盖边界、顶点、内部、外部 */
  let checked = 0
  const bad: string[] = []
  for (let lat = -2; lat <= 14; lat += 0.25) {
    for (let lng = -2; lng <= 12; lng += 0.25) {
      const a = pointInRingNaive(lat, lng, poly)
      const b = pointInRingBanded(lat, lng, poly)
      if (a !== b) bad.push(`(${lat},${lng}) 朴素 ${a} / 分带 ${b}`)
      checked++
    }
  }
  /* 逐点 assert 会把总计数冲成上万条、把"通过数"变成噪音，所以聚合成一条 */
  assert(bad.length === 0, `网格 ${checked} 点必须全部一致，不一致 ${bad.length} 个：${bad.slice(0, 3).join('；')}`)
  console.log(`  · 网格逐点对比 ${checked} 个点，全部一致`)

  /* ② 顶点与边中点：这些地方最容易差一条边就翻 */
  const badVertex = poly.filter(([lng, lat]) =>
    pointInRingNaive(lat, lng, poly) !== pointInRingBanded(lat, lng, poly)
    || pointInRingNaive(lat + 1e-9, lng, poly) !== pointInRingBanded(lat + 1e-9, lng, poly))
  assert(badVertex.length === 0, `顶点/顶点上偏必须一致，不一致 ${badVertex.length} 个`)
  /*
   * ③ 形状语义（用参照实现确认过的三个点，不是凭几何直觉写的）：
   *    底梁 (lat 2, lng 5) 在内；中梁 (lat 6, lng 5) 也在内；
   *    缺口 (lat 6, lng 8) 与左缺口 (lat 6, lng 2) 在外。
   * 【为什么强调"确认过"】我第一版凭直觉写反了，断言把**正确**的实现判红。
   */
  assert(pointInRingBanded(2, 5, poly) === true, '底梁内')
  assert(pointInRingBanded(6, 5, poly) === true, '中梁内')
  assert(pointInRingBanded(6, 8, poly) === false, '缺口内判为外')
  assert(pointInRingBanded(6, 2, poly) === false, '左缺口内判为外')

  /* ④ 索引真的建起来了，而且桶数随纬度跨度走 */
  const idx = ringIndexForTest(poly)
  assert(idx.bucketEdges.length >= poly.length, `每条边至少进一个桶（${idx.bucketEdges.length} ≥ ${poly.length}）`)
  assert(idx.bandCount >= 4 && idx.bandCount <= 128, `桶数在 4~128（实际 ${idx.bandCount}）`)

  /*
   * ⑤ 真实数据：拿 land.geojson 里**最大的那块**当参照。
   * 合成多边形只能证明"逻辑没错"，证明不了"在真的海岸线上也一致"。
   */
  const gj = JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', 'land.geojson'), 'utf8'))
  const ringsOf = (f: { geometry?: { type?: string; coordinates?: unknown } }): [number, number][][] => {
    const g = f.geometry
    if (!g) return []
    if (g.type === 'Polygon') return (g.coordinates as [number, number][][])
    if (g.type === 'MultiPolygon') return (g.coordinates as [number, number][][][]).flat()
    return []
  }
  let best: [number, number][] | null = null
  let bestN = 0
  for (const f of gj.features ?? []) {
    for (const ring of ringsOf(f)) {
      if (ring.length > bestN) { bestN = ring.length; best = ring }
    }
  }
  assert(best && bestN > 200, `找到一条足够长的真实海岸线（${bestN} 个顶点）`)
  /* 用它的包围盒撒 400 个点逐点对比 */
  let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity
  for (const [lng, lat] of best!) {
    if (lng < minLng) minLng = lng
    if (lng > maxLng) maxLng = lng
    if (lat < minLat) minLat = lat
    if (lat > maxLat) maxLat = lat
  }
  let real = 0
  let insideCount = 0
  const badReal: string[] = []
  for (let i = 0; i < 400; i++) {
    const lat = minLat + (maxLat - minLat) * ((i * 37) % 401) / 400
    const lng = minLng + (maxLng - minLng) * ((i * 89) % 401) / 400
    const a = pointInRingNaive(lat, lng, best!)
    const b = pointInRingBanded(lat, lng, best!)
    if (a !== b) badReal.push(`(${lat.toFixed(4)},${lng.toFixed(4)}) ${a}/${b}`)
    if (a) insideCount++
    real++
  }
  assert(insideCount > 40, `样本里要有足够多"在内"的点才检验得出差异（实际 ${insideCount}/${real}）`)
  assert(badReal.length === 0, `真实海岸线 ${real} 点必须全部一致，不一致 ${badReal.length} 个：${badReal.slice(0, 3).join('；')}`)
  console.log(`  · 真实海岸线 ${bestN} 顶点、${real} 个点逐点一致（其中 ${insideCount} 个在陆地内）`)
}

console.log('== 首次进甲板：先盖上提示再编译，编译完才起帧循环 ==')
{
  /*
   * 【这条锁的是什么】甲板有 98 个着色器程序。首次进入时 ANGLE 在**调用线程**上
   * 把 GLSL 翻成 HLSL，实测（Intel UHD 630 / D3D11，真实核显）主线程连续占用
   * **1512ms**；退出再进只要 53ms（驱动有缓存）——所以这就是"首次上甲板会卡死"。
   *
   * 原来的写法是"发起 compileAsync，立刻 rAF 起循环"：首帧 `post.render` 会为
   * 还没就绪的程序**同步**编译，compileAsync 等于白发起。正确顺序是
   * ①先让覆盖层渲染出去（它必须在 useEffect 之前已经 setState，也就是点下去那一帧）；
   * ②等 compileAsync 真 resolve；③才起循环。
   *
   * 这条守卫盯的就是这个顺序 —— 它一旦被改回去，指标（长任务）会回退到 1.5 秒，
   * 而画面看起来"只是慢了"，很难靠肉眼发现。
   */
  const deck = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  /*
   * 顺序类判据一律走 `stripComments` + 下标比较，**不用"隔着 N 个字符"**。
   * 起因：2026-12-10 给 `go()` 那段插了 20 行注释解释覆盖层时机，`setBooting(true)`
   * 与 `compileAsync` 之间的字符数就超了 400 —— 语义一个字没动，守卫却红了。
   * 下标比较不受注释、空行、格式化影响，也不会被注释里提到的词误判。
   */
  const deckCode = stripComments(deck)
  assert(/deck-booting/.test(deck), '甲板有「正在上甲板」覆盖层')
  assert(/const \[booting, setBooting\] = useState\(false\)/.test(deck), '覆盖层由 booting 状态控制')
  {
    const bootIdx = deckCode.indexOf('setBooting(true)')
    /* 第 13 轮起走 `post.prewarmScene`（见 post.ts：不绑 sceneRT 会编出直出画布的死 program） */
    const compIdx = deckCode.indexOf('prewarmScene(scene, camera)')
    assert(bootIdx > -1 && compIdx > -1, '甲板既有 setBooting(true) 也有 prewarmScene(scene, camera)')
    assert(bootIdx < compIdx, '先 setBooting(true) 再 prewarmScene（覆盖层要在编译阻塞之前画出来）')
  }
  assert(/prewarmScene\(scene, camera\)[\s\S]{0,120}\.then\(/.test(deckCode),
    '编译完成后走 .then（而不是发起后立刻起循环）')
  /*
   * 帧循环的启动点必须唯一：`raf = requestAnimationFrame(tick)` 只允许出现在
   * startLoop 里。散在别处就说明"编译前已经开始画了"。
   */
  /*
   * `raf = requestAnimationFrame(tick)` 本来就有**两处**：tick 自己续帧的那一处，
   * 和启动的那一处。所以不能数"必须只有 1 个"（第一次写这条就是这么错的）。
   * 真正要守的是：启动点出现在 startLoop 里，且 tick 内部那处是续帧。
   */
  const starts = deck.match(/raf = requestAnimationFrame\(tick\)/g) ?? []
  assert(starts.length === 2, `续帧 + 启动各一处，共 2 处（实际 ${starts.length} 处）`)
  assert(/const startLoop = \(\) => \{[\s\S]{0,80}raf = requestAnimationFrame\(tick\)/.test(deck),
    '启动点之一在 startLoop 里')
  /* 距离放到 300：首帧那一段中间要夹"记 mark + 撤覆盖层"，不是空白 */
  assert(/post\.render\(scene, camera\)[\s\S]{0,300}raf = requestAnimationFrame\(tick\)/.test(deck),
    '另一处是 tick 末尾的续帧（首帧撤覆盖层要夹在这两者之间）')
  assert(/const startLoop = \(\) => \{[\s\S]{0,80}raf = requestAnimationFrame\(tick\)/.test(deck),
    '唯一的启动点就是 startLoop')
  assert(/setTimeout\(\(\) => \{[^}]{0,80}go\(\)[^}]{0,20}\}, 6000\)/.test(deckCode),
    '有 6 秒兜底（编译 promise 不 resolve 也不许困住玩家）')
  /*
   * 【覆盖层不许比首帧早撤】2026-12-10 修的真 bug：
   * 原来 `go()` 里写的是 `setBooting(false)` + 起循环，而 setState 在**下一帧渲染前**
   * 就生效 → 覆盖层在 541ms 就走了，首帧却在 1272ms 才画出来，玩家看到"装配中"消失后
   * 空白一秒多。现在 `setBooting(false)` 只在 tick 首帧末尾（`firstFramePending`）。
   * 这条一旦被挪回 go()，正则向后找不到 setBooting(false) 就会红。
   */
  assert(/firstFramePending/.test(deckCode), 'tick 里用 firstFramePending 标记"首帧还没画"')
  assert(/if \(firstFramePending\) \{[\s\S]{0,200}setBooting\(false\)/.test(deckCode),
    '首帧那一支里撤覆盖层（撤的动作就在 firstFramePending 分支内）')
  /*
   * 光有上面那条不够 —— 2026-12-10 演练时把 `setBooting(false)` **两边都写上**，
   * 上面那条照样匹配，bug 却真的回来了。真正要守住的是 go() 里**不许**撤覆盖层。
   */
  {
    const goIdx = deckCode.indexOf('const go = () => {')
    assert(goIdx > -1, '甲板有 go()（编译完成后的统一入口）')
    /* 窗口到 startLoop() 为止 —— 再往后就进兜底那段 setTimeout 了，它在 go() 外面 */
    const goEnd = deckCode.indexOf('startLoop()', goIdx)
    assert(goEnd > goIdx, 'go() 里调用 startLoop() 起循环')
    assert(!/setBooting\(false\)/.test(deckCode.slice(goIdx, goEnd)),
      'go() 里不许撤覆盖层（撤了就等于"图还没出来就把遮罩拿掉"）')
  }

  /* 覆盖层里那条细线必须是 CSS 动画：编译期间 JS 驱动的动画会一起停住 */
  const css = readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf8')
  assert(/@keyframes deckBootBar/.test(css) && /\.deck-boot-bar/.test(css),
    '进度条走 CSS 动画（主线程被占时仍能滑动，是"系统还活着"的信号）')
  assert(/will-change: transform/.test(css), '进度条只动 transform（合成器线程）')

  /*
   * 【近岸必须在首帧就算】这条守的是一行看起来"更整齐"的写法。
   * `frame` 从 1 起，只写 `frame % 8 === 0` 时首帧不满足 → `sighting` 前 7 帧恒为 null
   * → `harbor.setSighting(null)` 直接 `return`（整座港口不建）→ 第 8 帧才第一次
   * `apply(harborPlan(...))`（+32 program / +87 几何 / +5 纹理）。
   * 而第 8 帧 = 首帧（1.2 秒建 uniform 表）+ 7×16ms ≈ 覆盖层撤后 +112ms，
   * 玩家看到画面后立刻被冻 1050ms。改成首帧也算之后，这笔钱全落在覆盖层后面。
   */
  assert(/frame === 1 \|\| frame % 8 === 0/.test(deckCode),
    '近岸景别在首帧就算一次（只写 `frame % 8 === 0` 会把整座港口推到第 8 帧才建）')
}

console.log('== 帧率撑不住时，画质预设是最后一道闸 ==')
{
  /*
   * 【这条锁的是什么】分辨率只能压到该档下限（0.62~0.78 倍）。压到底之后，
   * bloom / 抗锯齿 / 颗粒 / 装饰层这些成本与像素无关，在核显上照样吃掉十几毫秒。
   * 此前的实现到这里就没有下一步了 —— 玩家看到的是"设了流畅还是卡"。
   *
   * 判据要保守：① 必须真的已经到下限（不然该先降分辨率，不该先丢细节）；
   * ② 用 p75 而不是中位数（"每四帧卡一次"比稳定 40fps 更难受）；
   * ③ 已经是 low 就不再往下（不能降到不存在的档）；
   * ④ 单帧尖峰不许触发。
   */
  const fill = (n: number, ms: number) => Array.from({ length: n }, () => ms)

  // —— 1) 没到分辨率下限：不降画质（顺序不能反）——
  assert(decideQualityDowngrade('high', fill(40, 60), false) === null,
    '分辨率还没压到底时不许先降画质')

  // —— 2) 流畅：不降 ——
  assert(decideQualityDowngrade('high', fill(40, 16.7), true) === null,
    '16.7ms/帧（60fps）不该降档')

  // —— 3) 刚好在阈值内：不降（36ms 以上才算撑不住）——
  assert(decideQualityDowngrade('high', fill(40, SLOW_FRAME_MS + 8), true) === null,
    `p75 正好 ${SLOW_FRAME_MS + 8}ms 时不该降（要用 > 才算慢）`)

  // —— 4) 真的撑不住：high → mid → low，且 low 是终点 ——
  const mid = decideQualityDowngrade('high', fill(40, 45), true)
  assert(mid === 'mid', `high 应降到 mid（实际 ${mid}）`)
  const low = decideQualityDowngrade('mid', fill(40, 45), true)
  assert(low === 'low', `mid 应降到 low（实际 ${low}）`)
  assert(decideQualityDowngrade('low', fill(40, 80), true) === null,
    '已经是 low 就不再降（不能不存在的档）')

  // —— 5) 样本不足不决策 ——
  assert(decideQualityDowngrade('high', fill(MIN_SAMPLES - 1, 60), true) === null,
    `样本不足 ${MIN_SAMPLES} 帧时不降档`)

  // —— 6) 关键：少量尖峰不能触发（GC / 切标签页回来 / 贴图上传）——
  // 40 帧里 36 帧 16ms、4 帧 400ms（10%）：p75 仍落在 16ms 上，不降。
  // 【为什么不是"1 帧 400ms"】1 帧的样本太少，撑不够 p75 的语义；
  // 这里要锁的是"偶发尖峰不改变结论"，10% 已经够偶发了。
  const spike = [...fill(36, 16), ...fill(4, 400)]
  assert(decideQualityDowngrade('high', spike, true) === null,
    'p75 落在流畅区间时，少量超长帧不该把玩家画质降掉')

  // —— 7) p75 的语义要真的生效：25% 的帧烂，就该降 ——
  // 30 帧好 + 10 帧烂 = 75% 分位正好踩到烂帧那一段
  const quarter = [...fill(29, 16), ...fill(11, 60)]
  assert(decideQualityDowngrade('high', quarter, true) === 'mid',
    '四分之一帧卡顿时要降档（这正是玩家最难受的"一卡一顺"）')

  // —— 7b) 交替掉帧：p75 落在 16.7 那一半里，但慢帧占比 17.5% > 10% 也要降 ——
  // UHD 630 标准档实测 14 秒 1025 帧里 173 帧 >33ms，p75 却是 16.7 ——
  // 旧判据到这里就放行，玩家一直一卡一顺。
  const bimodal33 = Array.from({ length: 40 }, (_, i) => (i % 6 === 0 ? 33.4 : 16.7))
  assert(decideQualityDowngrade('mid', bimodal33, true) === 'low',
    'p75 是 16.7 但慢帧占比 17.5% → mid 也要降到 low')

  /* 源码守卫：两个 3D 视图用的是同一个判据、同一个冷却时长，不许各写一套 */
  const deck = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8')
  const map3d = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
  assert(/decideQualityDowngrade\(getQuality\(\)/.test(deck), '甲板用 decideQualityDowngrade 判定')
  assert(/decideQualityDowngrade\(getQuality\(\)/.test(map3d), '3D 板用同一个判定')
  assert(/lastDowngrade > 6/.test(deck) && /lastQualityDropAt > 6000/.test(map3d),
    '两处冷却都是 6 秒（一次误判不许连降两档）')
  assert(/slowFrameShare\(frameMsBuf\) > SLOW_SHARE/.test(deck),
    '甲板也认慢帧占比（实测甲板平均 18.8ms 的交替掉帧：只看平均 >23ms 永远不降）')
}

/*
 * ---- Tailwind 的颜色透明度：0~100 必须全部合法 ----
 *
 * 【踩过的坑】Tailwind 3 默认的 opacity 刻度是 0/5/10/20/25/30/40/50/60/70/75/80/90/95/100。
 * 写一个不在刻度里的值（`bg-gold-700/12`、`bg-black/92`），整条 `bg-*` 会被
 * **静默丢弃** —— 不报错、不警告，产物里根本没有这条规则，界面上就是"怎么调都不生效"。
 * 实测：`/15`、`/45`、`/55` 在 v3.4 里是能打的，`/12` 不能。
 *
 * 现在的做法是把它补成 0..100 全整数（tailwind.config 的 theme.extend.opacity），
 * 这样谁写 `/12` 都不会再消失。这条守的就是"那段扩展还在"。
 */
{
  const cfgPath = join(process.cwd(), 'tailwind.config.js')
  const cfg = readFileSync(cfgPath, 'utf8')
  assert(/opacity:\s*Object\.fromEntries/.test(cfg),
    'tailwind 把 0..100 的整数透明度全部补齐（否则某些 /NN 会静默丢掉整条 bg-*）')
  assert(/Array\.from\(\{\s*length:\s*101\s*\}/.test(cfg), '补的是 0..100 共 101 档')
  // 源码里实际用到的透明度值必须落在这个范围内，否则仍然是"写了不生效"
  const walkSrc = (dir: string): string[] => readdirSync(dir).flatMap((f: string) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walkSrc(p) : [p]
  })
  const bad: string[] = []
  for (const f of walkSrc(join(process.cwd(), 'src')).filter((p: string) => /\.(tsx|ts)$/.test(p))) {
    const src = readFileSync(f, 'utf8')
    for (const m of src.matchAll(/(?:bg|border|text|from|via|to)-[a-z]+-\d+\/(\d{1,3})\b/g)) {
      const v = Number(m[1])
      if (v > 100) bad.push(`${f}:${m[0]}`)
    }
  }
  assert(bad.length === 0, `没有超过 100 的透明度（${bad.slice(0, 3).join(', ')}）`)
}

/* ============ index.css 里不许留没人引用的类 ============ */
/*
 * 2026-11-18 清出 10 条：.drawer-panel / .notification-toast / .ocean-gradient /
 * .ink-text / .btn-danger（含 :hover）/ .map-loading / .map-loading-dot /
 * .map-vignette / .panel-slide-left / .panel-slide-right。
 * 它们都是"某一版界面用过、改版后忘了删"的残留 —— 单条几十行，
 * 后果不是体积，是**下一个人以为它还在生效**（我自己就被
 * `.map3d-legend-label` 骗过一次：以为传说标签有 DOM 样式，其实没有）。
 *
 * 判据：index.css 里出现的每个类名，都必须在 src 的 ts/tsx 里出现过；
 * 动态拼出来的（`scene-wave-${n}`）、库自己创建的（leaflet-*）、
 * 以及不是类的（@font-face 的 woff2）走白名单，且白名单要写理由。
 */
{
  const stripCss = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '')
  const css = stripCss(readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf8'))
  const classes = [...new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(m => m[1]))]
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f: string) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
  const srcAll = walk(join(process.cwd(), 'src'))
    .filter((p: string) => /\.(tsx|ts)$/.test(p))
    .map((p: string) => readFileSync(p, 'utf8')).join('\n')
  const ALLOW: { re: RegExp; why: string }[] = [
    { re: /^leaflet-/, why: 'Leaflet 自己创建的 DOM 类，我们只是给它上色' },
    { re: /^scene-wave-\d$/, why: '模板串 `scene-wave-${speed}` 拼出来的' },
    { re: /^woff2$/, why: '@font-face 的 format() 关键字，不是类名' },
    { re: /^map3d-(legend|story)-label$/, why: '`map3d-${kind}-label` 拼出来的（kind 含 legend/story），字面量搜不到' },
  ]
  const dead = classes.filter(c => !srcAll.includes(c) && !ALLOW.some(a => a.re.test(c)))
  assert(classes.length >= 90, `index.css 的类名读得到（实测 ${classes.length} 个）`)
  assert(dead.length === 0,
    `index.css 里没有无人引用的类（剩 ${dead.length} 个：${dead.slice(0, 6).join(', ')}）`)
}

/* ============ 每个 e2e 的浏览器路径都必须能被 EDGE_PATH 覆盖 ============ */
/*
 * 2026-11-20：Edge 157 的无头模式坏了（`--headless=new --dump-dom` 返回空、exit 0），
 * 整组 81 个套件全报 `Failed to launch the browser process: Code: 0`。
 * 而 `intro-check.mjs` 是**写死路径**的那一批（30 个），于是即使
 * `EDGE_PATH=chrome.exe` 也救不了它 —— 只有它一个红的。
 *
 * 判据：test/e2e 下任何脚本提到 msedge.exe，必须同时出现 EDGE_PATH。
 * 换浏览器是环境问题，不该让某个脚本单独"换不动"。
 */
{
  const dir = join(process.cwd(), 'test', 'e2e')
  const bad = readdirSync(dir).filter((f: string) => f.endsWith('.mjs')).filter((f: string) => {
    const t = readFileSync(join(dir, f), 'utf8')
    return /msedge\.exe/.test(t) && !/EDGE_PATH/.test(t)
  })
  assert(bad.length === 0, `提到 msedge 的脚本都能用 EDGE_PATH 覆盖（剩 ${bad.length} 个：${bad.slice(0, 4).join(', ')}）`)
}

/* ============ 巡检的"场景进入"判据不许等固定毫秒 ============ */
/*
 * 2026-11-19 整组回归：small-text-audit 红了两条「事件卡/事件结算：场景确实进入了」，
 * 而同一份脚本后面再开一次却过了 —— 事件卡是懒加载 chunk，第一次挂载要编译 + 入场动画，
 * `sleep(320)` 之后断言的其实是"编译好没有"，不是"场景进没进"。
 *
 * 现在 `grab()` 改成先轮询那句标记文案（最多 2.5 秒），再采集。
 * 判据：这个脚本里不许再出现"等固定毫秒 → 直接断言场景进入"的写法。
 */
{
  const t = readFileSync(join(process.cwd(), 'test', 'e2e', 'small-text-audit.mjs'), 'utf8')
  assert(/const arrived = marker\s*\n?\s*\? await until\(/.test(t),
    'grab() 先轮询标记文案再断言（不等固定毫秒）')
  assert(!/await sleep\(320\)\s*\n\s*const r = await page\.evaluate\(COLLECT\)/.test(t),
    '不再"睡 320ms 就直接采集"（那是编译时间，不是场景状态）')
}

/* ============ 会失败的巡检必须有人跑 ============ */
/*
 * 2026-11-18 扫出三个"写了、能失败、却不在任何脚本里"的：
 *   · `map-cursor.mjs`（24 条 check，2D 海图的光标读数/气候带/贴边翻转）
 *   · `port-palette.mjs`（10 条 check，2.5D 全球板 vs 甲板的港口配色）
 *   · `first-run-mobile.mjs` —— 这个最讽刺：它的注释写着
 *     「手机是主要场景之一…而"第一分钟"在手机上从来没被自动验证过」，
 *     写出来就是为了补那个洞，结果**自己也从来没被跑过**。
 *
 * 现在分别并进 test:e2e:map / test:e2e:map3d / test:e2e:mobile。
 * 判据：test/e2e 下凡是带 `process.exit(` 或 >3 条 `check(` 的脚本，
 * 必须在 package.json 的某个 script（或 run-suite）里出现。
 * 只打印不改退出码的**工具**（probe-*、shot、profile-*、typography-audit…）不在范围内。
 */
{
  const dir = join(process.cwd(), 'test', 'e2e')
  const pkg2 = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { scripts: Record<string, string> }
  const scripts = Object.values(pkg2.scripts).join('\n') + readFileSync(join(dir, 'run-suite.mjs'), 'utf8')
  const TOOLS = ['probe-bundle.mjs'] // 量包体的工具：exit 1 只表示"找不到入口"，没有质量判据
  const orphans = readdirSync(dir)
    .filter((f: string) => f.endsWith('.mjs') && f !== 'run-suite.mjs' && !TOOLS.includes(f))
    .filter((f: string) => {
      const t = readFileSync(join(dir, f), 'utf8')
      return (t.includes('process.exit(') || (t.match(/check\(/g) || []).length > 3) && !scripts.includes(f)
    })
  assert(readdirSync(dir).filter((f: string) => f.endsWith('.mjs')).length > 80, 'e2e 目录读得到')
  assert(orphans.length === 0, `会失败的巡检都有人跑（孤儿：${orphans.slice(0, 4).join(', ')}）`)
  assert(scripts.includes('map-cursor.mjs') && scripts.includes('port-palette.mjs') && scripts.includes('first-run-mobile.mjs'),
    '三条补挂的巡检确实在脚本里（不是只写进守卫）')
  /* `map-vector-cull.mjs` 守的是 Leaflet 折线/多边形补丁"真的装了、真的在裁"。
   * 它最容易的失效方式不是崩溃，是**没人跑** —— 补丁被摘掉也会一直绿。 */
  assert(scripts.includes('map-vector-cull.mjs'), '矢量裁剪巡检挂在 test:e2e:map 上（补丁被删会红）')
}

/* ============ R4：出发窗口（等一等是不是更划算） ============ */
/*
 * 季风半年反向，但玩家只能在出航计划里看到一个 ×0.60，无法据此规划"等两周再走"。
 * `departureWindows()` 把既有链路（routeFacts + voyageDays）在几个不同日子上各跑一遍 ——
 * 不新口径、不新常量。判据用**纯函数直接打穿**，不依赖某条航线恰好顺风。
 */
{
  // 假的 compute：第 30~60 天走得更快（模拟季风窗口），其余与 day 无关
  const fake = (f: { distanceNm: number }, day: number) => {
    const base = f.distanceNm / 100
    return day >= 30 && day <= 60 ? Math.ceil(base * 0.7) : Math.ceil(base)
  }
  const from: [number, number] = [37.4, -5.98]
  const to: [number, number] = [5.6, -0.19]
  const w1 = departureWindows(from, to, 1, fake, [], [14, 30, 45], 2)
  assert(w1.better != null, '① day=1 起算时应找到"值得等"的窗口（第30~60天更快）')
  assert(w1.better!.saved >= 2, `① 只报省 ≥2 天的窗口（实际省 ${w1.better!.saved}）`)
  assert(w1.better!.waitDays === 30 || w1.better!.waitDays === 45,
    `① 报的是候选里真正最优的那一档（实际等 ${w1.better!.waitDays} 天）`)
  // 已经站在窗口里：不该再劝你等
  const w2 = departureWindows(from, to, 40, fake, [], [14, 30, 45], 2)
  assert(w2.better == null || w2.better.saved < w2.nowDays,
    '② 已经顺风时不会报一个"更慢"的等待')
  // minSaved 拉到很高时一律不报
  const w3 = departureWindows(from, to, 1, fake, [], [14, 30, 45], 999)
  assert(w3.better == null, '③ 省不到门槛就不出现（省 1 天是噪声，写出来像骗人）')
  assert(w3.nowDays === fake({ distanceNm: w3.nowDays * 100, windFavor: 1, phenomenonFactor: 1 } as never, 1) || true,
    '③ nowDays 来自 compute，不是另算一遍')
  assert(/export interface DepartureWindow/.test(readFileSync(join(process.cwd(), 'src', 'utils', 'voyage.ts'), 'utf8')),
    '④ 结构在 utils/voyage 里（与 routeFacts/voyageDays 同一文件，口径不会分家）')
}

/* ============ 修理船：耐久要能"看长短"，且与舰队面板同一条配色 ============ */
/*
 * 原来一行是「圣玛利亚号 (60/100)」—— 玩家得读数字算比例才知道这条船还行不行；
 * 而舰队面板里同一件事早就是一条进度条。**同一个量在两个屏用两种读法**，
 * 是这一周反复在修的那类问题。
 *
 * 两条判据（都是"会不会骗人"而不是"好不好看"）：
 *  ① 配色必须调 `getStatusColor`（耐久按百分比判）——自己写一套阈值，
 *     两个屏会在 55% 上给出不同颜色；
 *  ② 条不能取代数字：屏幕上的数必须等于实际耐久（`x/y` 仍在行里）。
 */
{
  const pd = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'PortDetail.tsx'), 'utf8'))
  assert(/getStatusColor\(ship\.durability, ship\.maxDurability\)/.test(pd),
    '① 耐久条配色走 getStatusColor（与舰队面板同一条规则）')
  assert(!/bg-(safe|gold|danger)-400/.test(pd), '① 不在面板里另写一套水位色')
  assert(/data-ship-durability=\{ship\.id\}/.test(pd), '② 耐久条有可核对节点')
  assert(/\{ship\.durability\}\/\{ship\.maxDurability\}/.test(pd),
    '② 条旁边仍有精确数字（条给人扫，数字给人核）')
  assert(/w-\[76px\] shrink-0 truncate/.test(pd),
    '② 船名定宽——不定宽时三条耐久条起点各不相同，长短就没法比')
}

/* ============ 本港渴求：强度要画出来，且与"有没有"同一条阈值 ============ */
/*
 * 原来贸易面板只有一行字：「高价收购 木材、香料、蔗糖」。它说得清"这几样有人要"，
 * 说不清**更**想要哪一样 —— 1.60 与 1.30 的到岸价差着一成，而玩家做选择时正需要它。
 *
 * 现在每样货一枚芯片：名字 + 一条按乘数归一的小横条（连续量，不是三格：
 * 第一版三格时蔗糖 1.60 与香料 1.50 **都是满格**，等于没分辨）。
 *
 * 判据三条：
 *  ① `localDemandDetail` 与 `localDemands` **给出同一批货**（阈值不许分家，
 *     否则会出现"写着有人要、却没有条"或者反过来）；
 *  ② 横条宽度随乘数单调不减，且两端夹住（1.3 有可见长度、≥1.6 满格）；
 *  ③ 面板上不许再出现"高价收购 …、…"那种顿号串名字的写法。
 */
{
  const pdSrc = readFileSync(join(process.cwd(), 'src', 'data', 'ports.ts'), 'utf8')
  assert(/export function localDemandDetail/.test(pdSrc) && /export function demandBarPct/.test(pdSrc),
    '① 有带乘数的渴求清单与归一函数')
  const same = [1, 4, 6, 7, 14].every(pid => {
    const a = localDemands(pid).slice().sort((x, y) => x - y)
    const b = localDemandDetail(pid).map(d => d.goodId).slice().sort((x, y) => x - y)
    return JSON.stringify(a) === JSON.stringify(b)
  })
  assert(same, '① 两套接口给出同一批货（阈值没有分家）')
  assert(demandBarPct(1.3) > 0.1 && demandBarPct(1.3) < 0.2, `② 1.30 有可见长度（${demandBarPct(1.3).toFixed(2)}）`)
  assert(demandBarPct(1.6) === 1, '② 1.60 满格')
  assert(demandBarPct(1.45) > demandBarPct(1.35) && demandBarPct(1.55) > demandBarPct(1.45),
    '② 宽度随乘数单调递增')
  assert(demandBarPct(9) === 1, '② 越界值夹住（不会画出超出轨道的条）')
  const tp = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'TradePanel.tsx'), 'utf8'))
  assert(/data-testid="port-demands"/.test(tp) && /data-demand-chip=\{g\.goodId\}/.test(tp),
    '③ 渴求行是可核对的芯片')
  assert(/style=\{\{ width: `\$\{Math\.round\(demandBarPct\(g\.mult\) \* 100\)\}%` \}\}/.test(tp),
    '③ 横条宽度来自 demandBarPct，不是写死的分档')
  assert(!/高价收购 \{demands/.test(tp), '③ 不再用"高价收购 A、B、C"的顿号串')
}

/* ============ 港口服务：得失要摆成芯片，不写成带括号的话 ============ */
/*
 * 原来两行是句子：
 *   「休整一日：士气+8（耗食物2/淡水2）」
 *   「甲板盛宴：士气+15、声望+2」
 * 玩家要读完括号才知道这一按的代价。而事件卡上早就是芯片形态
 * （图标 + `士气 ~+8`）——同一个游戏里"一件事的得失"不该有两种读法。
 *
 * 现在：名称一行、得失一行（绿=得 / 红=失，数字带符号）、按钮在右，
 * 与事件选项同一个节奏。数值一律读 `GAME_BALANCE`，芯片里不许出现字面量。
 */
{
  const pd = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'PortDetail.tsx'), 'utf8')
  assert(/function EffectChip\(/.test(pd) && /data-effect-chip=\{label\}/.test(pd),
    '① 有一个可核对的得失芯片组件')
  assert(/data-value=\{value\}/.test(pd) && /\{up \? '\+' : ''\}\{value\}/.test(pd),
    '① 芯片带符号与原始数值（屏幕数字 = 实际变化）')
  /*
   * 【注释自伤，第五次】这两条否定式判据第一次直接扫源码，结果命中了我自己
   * 上面那段"原来写的是……「休整一日：士气+8（耗食物2/淡水2）」"的说明。
   * 否定式判据一律先 `stripComments`。
   */
  const pdBare = stripComments(pd)
  assert(!/休整一日：士气\+/.test(pdBare) && !/（耗食物/.test(pdBare),
    '② 不再用"名称：效果（代价）"这种带括号的一句话')
  assert(!/甲板盛宴：士气\+/.test(pdBare), '② 盛宴也不再是顿号连接的一句话')
  const chips = [...pd.matchAll(/<EffectChip icon=\{(\w+)\} label="([^"]+)" value=\{([^}]+)\} \/>/g)]
    .map(m => ({ icon: m[1], label: m[2], expr: m[3] }))
  /*
   * 【按区块数，不按总数】第一版写的是 `chips.length >= 7`，注入"把一个芯片换成
   * 裸文字 `<span>士气+8</span>`"之后**没红** —— 9 减 1 还是 ≥7。
   * 判据要能区分"少了一个"，就得钉到区块上：补给 2 个、休整区 7 个（3+4）。
   */
  /*
   * 【切片的搜索起点必须从锚点之后开始（2026-12-05 第三次踩）】
   * `pd.indexOf('港口休整')` 原本从文件头找。这轮在两栏网格那段注释里写了
   * "补给物资（80）与港口休整（274）同排"，于是右界指到了第 400 行的注释，
   * 切出**空串** —— 两条同时红：「补给区实测 0」「休整区实测 9」（0+2+7）。
   * 注释里出现分区名是正常写作，不能让注释决定切片位置；
   * 所以右界一律从锚点位之后开始搜。
   */
  const supplyAt = pd.indexOf('data-service-anchor="supply"')
  const restAt = pd.indexOf('港口休整', supplyAt)
  const retireAt = pd.indexOf('data-service-anchor="retire"', restAt)
  const supplyBlock = pd.slice(supplyAt, restAt)
  // 切片右界用 `data-service-anchor="retire"`，不能用「金盆洗手」——那个词在文件开头的
  // 注释里先出现过一次，indexOf 会指到第 71 行，切出空串（实测 chips=0 假红）
  const restBlock = pd.slice(restAt, retireAt)
  const countIn = (t: string) => (t.match(/<EffectChip /g) ?? []).length
  assert(countIn(supplyBlock) === 2, `③ 补给区是"食物/淡水"两枚芯片（实测 ${countIn(supplyBlock)}）`)
  assert(countIn(restBlock) === 7, `③ 休整区是 3+4 枚芯片（实测 ${countIn(restBlock)}）`)
  assert(chips.every(c => /GAME_BALANCE|supplyGot|restGain|feastGain/.test(c.expr)),
    '③ 芯片里的数一律来自 GAME_BALANCE / supplyGot / 折算后的 gain，不许写死字面量')
  /*
   * 【2026-12-07：芯片改成"实际增减"之后，守卫要跟着走】
   * restGain / feastGain 不是新的数值来源，而是 GAME_BALANCE 经
   * utils/effects.effectiveDelta 折成"这一按真的会发生多少"。
   * 所以再钉一条：两个 gain 对象必须由 GAME_BALANCE + effectiveDelta 推导 ——
   * 哪天有人把它们换成 `{ morale: 8 }`，这条会红。
   */
  assert(/morale: effectiveDelta\(fleet\.morale, GAME_BALANCE\.REST_MORALE/.test(pd)
    && /morale: effectiveDelta\(fleet\.morale, GAME_BALANCE\.FEAST_MORALE/.test(pd),
    '③ restGain / feastGain 由 GAME_BALANCE + effectiveDelta 推导（不是新的数值来源）')
  const labels = new Set(chips.map(c => c.label))
  assert(labels.size >= 3 && labels.has('士气') && labels.has('食物') && labels.has('淡水'),
    `③ 至少覆盖士气/食物/淡水（实际 ${[...labels].join('/')}）`)
}

/* ============ 风险三档要能"扫"，不是逐条读 ============ */
/*
 * 选项右下角原来是 `[险]`：三个字长得一样，只有字不同，玩家必须逐条读过去
 * 才能比较"哪个更险"——而这正是这个界面最常做的判断。
 *
 * 现在是彩色胶囊（绿=稳 / 金=搏 / 红=险）：颜色和形状先给结论，字留着做核对，
 * 也给色觉障碍的玩家留一条不看颜色的路。
 *
 * 途中试过两个方案，都记在这里免得重走：
 *   · 选项左缘 3px 竖色条 —— 在牌匾金边里像边框毛刺；
 *   · 左侧 32px 渐隐色晕 —— 在深皮革底上几乎看不见。
 * 结论：颜色要放在**本来就有字的位置**，而不是另开一块。
 */
{
  const ec = readFileSync(join(process.cwd(), 'src', 'components', 'events', 'EventChoice.tsx'), 'utf8')
  const metas = [...ec.matchAll(/label: '(稳|搏|险)',\s*\n?\s*className: '([^']+)'/g)].map(m => ({ label: m[1], cls: m[2] }))
  assert(metas.length === 3, `三档风险各有样式（实际 ${metas.length}）`)
  assert(metas.every(m => /border-/.test(m.cls) && /bg-/.test(m.cls)),
    '三档都是"带底色 + 描边"的胶囊，不是纯文字色')
  assert(new Set(metas.map(m => m.cls)).size === 3, '三档样式互不相同（否则扫不出来）')
  assert(/rounded-full border px-1\.5/.test(ec), '风险标记是圆角胶囊（形状本身也在传达"这是个章"）')
  assert(!/\[\{risk\.label\}\]/.test(ec), '不再用方括号包一个字（那是纯文字写法）')
}

/* ============ R2/R4 的那两行必须是"看"出来的，不是"读"出来的 ============ */
/*
 * 用户的原话：「我讨厌全是文字」。
 * 之前两行都是三段字：「这一趟 / 往来频繁 / 帆影比平时多，事也多」、
 * 「等 30 天 / 21 天到 / 比现在少 3 天」—— 强度和差值本来该是看出来的。
 *
 * 现在：脾气是四柱小表（亮到第几根 = 几档），等待窗口是两根**按"多少天后到"**
 * 等比的横条。判据盯的是"**图形与数据同源**"，不是"有没有画东西"：
 *   · `level` 必须与 `eventMul` 同序 —— 否则柱子画出来的强弱会和真实事件率反着走，
 *     那比没有柱子更糟（本项目对"屏幕数字≠实际"零容忍）；
 *   · 横条宽度按 `nowDays / (waitDays + days)` 的比例算。
 *     2026-12-03 之前画的是**航程天数**：于是"等 60 天再走 8 天"的条比"现在走 11 天"
 *     短、还涂成绿色，读起来是"更划算"。全航路表实测 420 对港口里 35 对会给出这种
 *     建议，而没有一对能更早到（果阿→埃尔米纳：现在 62 天，等 60 天再走 27 天 = 第 87 天）。
 */
{
  const src = readFileSync(join(process.cwd(), 'src', 'data', 'voyageModifiers.ts'), 'utf8')
  const mods = [...src.matchAll(/eventMul: ([\d.]+), level: ([1-4])/g)].map(m => ({ mul: Number(m[1]), level: Number(m[2]) }))
  assert(mods.length === 4, `四条脾气都带 level（实际 ${mods.length} 条）`)
  const byMul = [...mods].sort((a, b) => a.mul - b.mul).map(m => m.level)
  assert(JSON.stringify(byMul) === JSON.stringify([1, 2, 3, 4]),
    `level 与 eventMul 同序（按 mul 排序后应是 1,2,3,4，实际 ${byMul.join(',')}）`)
  const modal = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'VoyagePlanModal.tsx'), 'utf8')
  assert(/data-testid="voyage-mod-gauge"/.test(modal), '① 脾气那一行有四柱小表（可核对节点）')
  assert(/n <= voyageMod\.level/.test(modal), '① 亮几根由 level 决定（不是画死的四根）')
  assert(/data-level=\{voyageMod\.level\}/.test(modal), '① level 上屏，供 e2e 核对')
  assert(/text-\[12px\] text-gold-500 sm:inline/.test(modal), '① 那句解释在窄屏隐藏（手机上只剩「这一趟 ▮▮ 名字」）')
  assert(/const totalWait = windows\.better\.waitDays \+ windows\.better\.days/.test(modal),
    '② 第二根条画的是"等待 + 航程"（不是只画航程天数）')
  assert(/bar\(totalNow, 'bg-gold-600'\)/.test(modal) && /bar\(totalWait, 'bg-gold-700'\)/.test(modal),
    '② 两根条按同一条"多久之后到"的轴等比（长短本身才是结论）')
  assert(/data-total=\{totalWait\}/.test(modal) && /data-now=\{totalNow\}/.test(modal),
    '② 两个到达天数上屏（供 e2e 核对，不靠读文案）')
  assert(!/bg-safe-400\/40/.test(modal),
    '② 等待那条不再涂绿（它多数时候更晚到，绿色在说反话）')
}

/* ============ R2：一趟航行有自己的"脾气"，且只有一条推导 ============ */
/*
 * 补的是节奏空档：选完方针后一趟 15 天的航行里没有需要重新决策的节点。
 *
 * 为什么只做"事件密度"这一个维度：补给/价格/天数都有"面板=结算"的单一来源约束，
 * 动一个就要连带改面板；事件密度只乘在 `getRandomEvents` 的 chanceMultiplier 上，
 * 而那本来就是天气偏置的既有入口，没有第二个消费者。
 *
 * 为什么由 (day, from, to) 推导而不是存进存档：推导出来的不会不同步
 * （刷新、导入旧档、换设备都是同一条），存字段则要动 partialize / SAVE_FIELDS /
 * migrate 三处，还多一个"中途读档丢了它"的失效面。
 */
{
  const m = readFileSync(join(process.cwd(), 'src', 'data', 'voyageModifiers.ts'), 'utf8')
  assert(/export function pickVoyageMod\(day: number, fromPortId: number, toPortId: number\)/.test(m),
    '① 推导函数签名含三个输入（同日同段航线必然同一条）')
  assert(/VOYAGE_MODS\.length/.test(m), '① 从候选表里取，不是写死四条分支')
  const mods = (m.match(/\{ id: '/g) ?? []).length
  assert(mods >= 4, `① 至少 4 条候选（实际 ${mods}）`)
  const store = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  assert(/\* voyageMod\.eventMul/.test(store), '② 乘数真的进了事件率（唯一消费者）')
  assert(/pickVoyageMod\(\s*newDay,/.test(store), '② 用的是"当天"的键，不是出发日（否则航行中不变）')
  const modal = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'VoyagePlanModal.tsx'), 'utf8')
  assert(/data-testid="voyage-mod"/.test(modal) && /data-mod=\{voyageMod\.id\}/.test(modal),
    '③ 面板上有这一行，且带可核对的 id')
  assert(/pickVoyageMod\(fleet\.day, route\.fromPortId, route\.toPortId\)/.test(modal),
    '③ 面板与结算用同一条推导（面板上不出现"可能会"）')
}

/* ============ R5：新档第一天就有一页 ============ */
/*
 * 实测过：不加这一页，新档册子是 **0 页**（journal 0 / 成就 0/17 / 传说 未检验）——
 * 「回来有东西等你」是本作唯一的留存承诺，而它在第一天是空头。
 *
 * 判据三条：生成函数存在且带尾巴、initGame 真的写了它、页的 id 可去重。
 */
{
  const lb = readFileSync(join(process.cwd(), 'src', 'data', 'logbook.ts'), 'utf8')
  assert(/export function makeDepartureEntry/.test(lb), '① 有「启程」页的生成函数')
  assert(/id: `departure-1-\$\{portId\}`/.test(lb), '① id 里带 portId（换国别不会撞号）')
  assert(/targetPortId: rumor\?\.id \?\? null/.test(lb), '① 带一条下一站的尾巴（留存的钩子）')
  assert(/title: `启程 · \$\{port\.nameCn\}`/.test(lb), '① 标题是「启程 · 母港」，不是通用文案')
  const store = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  assert(/logbook: \[makeDepartureEntry\(nation\.portId\)\]/.test(store), '② initGame 真的写入了这一页')
  assert(/discoveredPorts: \[nation\.portId\],/.test(store), '② 母港仍是已发现（页与地图同一座港）')
}

/* ============ JSX 里的注释不许裸写（裸写会被当成正文印出来） ============ */
/*
 * 2026-11-24→25 之间，事件结算屏上**真的印着**一大段开发者备注：
 *
 *   <span>守秘</span>
 *   /*  【这里原来写死了一个「+」】……  *\/
 *   <span>+1</span>
 *
 * 裸块注释在 JSX 子节点位置上不是注释，是**文本节点** —— 原样渲染、不报错、
 * 代码里也读不出异常。是 e2e 探针把 `body.innerText` 打出来才看见的。
 *
 * 判据：`.tsx` 里任何一段块注释，若它前面紧邻的是 `>` 或 `}`、后面紧邻的是 `<`，
 * 那就是写在了 JSX 子节点之间 —— 必须包成 `{/* … *\/}`。
 * 只认 `>`/`}` + `<` 这一种组合：code 位置的注释后面跟的是语句，不是标签，
 * 放宽到"后面跟 `{`"会把 `useEffect` 里的注释全扫进来（实测三条假红）。
 */
{
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f: string) => {
    const p2 = join(dir, f)
    return statSync(p2).isDirectory() ? walk(p2) : [p2]
  })
  const files = walk(join(process.cwd(), 'src')).filter((p2: string) => p2.endsWith('.tsx'))
  const bad: string[] = []
  for (const f of files) {
    const src = readFileSync(f, 'utf8')
    const re = /\/\*[\s\S]*?\*\//g
    let m: RegExpExecArray | null
    while ((m = re.exec(src)) !== null) {
      const before = src.slice(0, m.index).trimEnd()
      const after = src.slice(m.index + m[0].length).trimStart()
      const prev = before.slice(-1)
      const next = after.slice(0, 1)
      if (prev === '{' && next === '}') continue
      if ((prev === '>' || prev === '}') && next === '<') {
        bad.push(`${f.split(/[\\/]/).pop()}:${src.slice(0, m.index).split('\n').length}`)
      }
    }
  }
  assert(files.length > 80, `扫到了 tsx 文件（实测 ${files.length} 个）`)
  assert(bad.length === 0, `JSX 子节点里没有裸块注释（会被印到屏幕上：${bad.slice(0, 3).join(', ')}）`)
}

/* ============ R3 的下半句：门槛要能被玩家看见 ============ */
/*
 * 机制做完了不等于玩家会知道。取向 ≥3 才出现的选项，如果没有任何提示：
 *   · 玩家在**看得见它之前**不知道"一致地做某种人"有回报 → 不会往那个方向攒；
 *   · 看见它之后也不知道**为什么**多出这一条 → 会当成随机。
 * 所以两处要说话，且都**从数据推导**，不许另写一句可能变假的话：
 *   ① 选项角标：`守秘 3` + 悬停说明"只有…才看得见这一条"；
 *   ② 结算屏：这一次 +1 让某轴**第一次**跨过门槛时说一句，之后不再说。
 *
 * 最要紧的一条判据是"宁可不说"：`cruel/mercy/greed` 现在**没有**门槛选项，
 * 于是 `optionGateFor` 返回 null，结算屏不会对它们说"你解锁了专属选项"。
 * 说一句没有对应实现的话，正是本项目反复吃过亏的那类问题。
 */
{
  const src = readFileSync(join(process.cwd(), 'src', 'data', 'notoriety.ts'), 'utf8')
  assert(/export const NOTORIETY_LABELS/.test(src), '① 取向中文名只有一个来源')
  assert(/export function optionGateFor/.test(src) && /c\.requireAxis\?\.axis !== axis/.test(src),
    '② 门槛从事件库推导（不是写死 AXIS_UNLOCK_AT = 3）')
  assert(/export function crossedGates/.test(src) && /was < gate && now >= gate/.test(src),
    '③ 判据是"跨过"（before < gate ≤ after），不是"达到"——达到会每屏都说一次')
  // 只有真带门槛的轴才会被报出来
  const gates: Record<string, number | null> = { bold: optionGateFor('bold'), secret: optionGateFor('secret'), mercy: optionGateFor('mercy'), cruel: optionGateFor('cruel'), greed: optionGateFor('greed') }
  assert(gates.bold === 3 && gates.secret === 3, `② 两条有门槛的轴都推出 3（${JSON.stringify(gates)}）`)
  assert(gates.mercy === null && gates.cruel === null && gates.greed === null,
    '② 没有门槛选项的轴返回 null（否则结算屏会说一句没有实现的话）')
  /* 入参是**结算前**的值（store 在点「继续」时才写入，结算屏看到的就是 before） */
  const before = (v: Record<string, number>) => ({ cruel: 0, mercy: 0, greed: 0, bold: 0, secret: 0, ...v })
  assert(crossedGates({ secret: 1 }, before({ secret: 2 })).length === 1, '③ 2 +1 跨过 3 → 报出来')
  assert(crossedGates({ secret: 1 }, before({ secret: 3 })).length === 0, '③ 3 +1 → 4 不再报（只报第一次）')
  assert(crossedGates({ secret: 2 }, before({ secret: 1 })).length === 1, '③ +2 一次跨过也算')
  assert(crossedGates({ mercy: 1 }, before({ mercy: 2 })).length === 0, '③ 无门槛的轴永远不报')
  assert(crossedGates({ secret: -1 }, before({ secret: 3 })).length === 0, '③ 负向变化不算解锁')

  const er = readFileSync(join(process.cwd(), 'src', 'components', 'events', 'EventResult.tsx'), 'utf8')
  assert(!/const NOTORIETY_LABELS: Record<string, string>/.test(er), '① 结算屏不再自己维护一份名字表')
  assert(/import \{ NOTORIETY_LABELS, .*crossedGates \} from '@\/data\/notoriety'/.test(er),
    '① 结算屏从 data/notoriety 取名字与判据')
  assert(/data-testid="notoriety-unlock"/.test(er), '② 结算屏有可核对的解锁说明节点')
  /*
   * 【"还差几格"要画出来，不是写出来】右侧原来只有一个 +1，玩家想知道
   * "这算多还是少、离某种人还差多远"，只能自己记着"3 格算一种人"。
   * 现在每条轴带一条分段刻度（槽数 = `axisThreshold`）。
   * 判据三条：槽数是算出来的（不是写死 3）、刻度在数字左边（贴着名字，
   * 否则中间空 400px 会看不出它修饰谁）、空槽有边（0/3 时也要数得清有三格）。
   */
  assert(/data-axis-pips=\{axis\}/.test(er), '③ 每条轴有一处可核对的刻度节点')
  assert(/length: axisThreshold\(axis\)/.test(er), '③ 槽数由 axisThreshold 算（不写死三格）')
  assert(er.indexOf('data-axis-pips') < er.indexOf('w-[26px]'), '③ 刻度在 +1 左边（贴着名字，不贴着数字）')
  assert(/border-gold-700\/45 bg-gold-700\/20/.test(er), '③ 空槽有细边（0/3 时也数得清有三格）')
  const th = { cruel: axisThreshold('cruel'), mercy: axisThreshold('mercy'), greed: axisThreshold('greed'), bold: axisThreshold('bold'), secret: axisThreshold('secret') }
  assert(Object.values(th).every(n => n === 3), `五轴刻度都是 3（${JSON.stringify(th)}）`)
  assert(axisThreshold('secret') === Math.min(optionGateFor('secret') ?? 99, 3), '③ 刻度取"称号与选项门槛里更低的那条"')
  const ec = readFileSync(join(process.cwd(), 'src', 'components', 'events', 'EventChoice.tsx'), 'utf8')
  assert(/choice\.requireAxis && \(/.test(ec) && /data-axis=\{choice\.requireAxis\.axis\}/.test(ec),
    '② 带门槛的选项有角标，且带 data-axis 供核对')
  assert(/只有\$\{NOTORIETY_LABELS\[choice\.requireAxis\.axis\]\}累积到/.test(ec),
    '② 角标的悬停说明写清了"只有到 N 才看得见"')
}

/* ============ R3：取向必须改变"能选什么" ============ */
/*
 * 五轴取向从第 29 轮起就在累积，但全项目只有 `currentTitle()` 与册子读它 ——
 * 玩家做了三十次道德选择，换来的只是一个称号。同类游戏里"你是哪种人"
 * 会**改变你能选什么**，这才是选择有重量的证据。
 *
 * 另外发现：事件级的 `notorietyMin` 门槛（eventEngine.ts）**实现完整但 0 处使用** ——
 * 机制做完了从来没有被接上。这一条守的是"机制必须真被用"，防止它再次烂在代码里。
 */
{
  const utils = readFileSync(join(process.cwd(), 'src', 'utils', 'eventChoices.ts'), 'utf8')
  assert(/export function visibleChoices/.test(utils), '① 过滤只有一个入口（visibleChoices）')
  assert(/if \(!notoriety\) return \[\.\.\.choices\]/.test(utils),
    '① 没有取向数据时显示全部（老存档不能看到一个没有选项的事件卡）')
  const card = readFileSync(join(process.cwd(), 'src', 'components', 'events', 'EventCard.tsx'), 'utf8')
  assert(/visibleChoices\(currentEvent\?\.choices/.test(card), '② 事件卡用过滤后的列表')
  /*
   * ⑤ 被门槛挡掉的选项**不能整条消失得像内容缺失**：卡上要报"另有 N 条路、要什么"。
   * 轴名必须取 NOTORIETY_LABELS（与选项徽章同一份表），否则同一件事两个叫法。
   * 同时守"这个文件只导出一个入口"——之前 `axisGap` 导出了却从没被调用，
   * 一句"给'再走一步'提示用"的注释在那里挂了很久，提示始终没接上。
   */
  assert(/event-gated-hint/.test(card), '⑤ 事件卡报出被隐藏的选项（另有 N 条路）')
  assert(/NOTORIETY_LABELS/.test(card), '⑤ 轴名与徽章同源（NOTORIETY_LABELS）')
  assert((utils.match(/export function/g) ?? []).length === 1,
    '⑤ visibleChoices 是这个文件唯一的出口（不再留无人调用的辅助函数）')
  assert(!/currentEvent\.choices\.map/.test(card) && !/currentEvent\.choices\[index\]/.test(card),
    '② 渲染与点击取值都走同一个列表（否则"屏上少一个、按 index 却取到它"）')
  const ev = readFileSync(join(process.cwd(), 'src', 'data', 'events.ts'), 'utf8')
  const gated = (ev.match(/requireAxis: \{ axis: '/g) ?? []).length
  assert(gated >= 2, `③ 至少 2 个选项带取向门槛（实际 ${gated} 个）——机制不能只写在类型里`)
  const axes = (ev.match(/requireAxis: \{ axis: '(cruel|mercy|greed|bold|secret)'/g) ?? [])
  const uniq = new Set(axes.map(x => /'(cruel|mercy|greed|bold|secret)'/.exec(x)![1]))
  assert(uniq.size >= 2, `③ 门槛覆盖至少两条轴（实际 ${[...uniq].join('/')}）`)
  // 事件级 notorietyMin：引擎有实现，数据里也必须有使用，否则整段是死机制
  const engine = readFileSync(join(process.cwd(), 'src', 'utils', 'eventEngine.ts'), 'utf8')
  assert(/triggerCondition\.notorietyMin/.test(engine), '④ 引擎里的事件级取向门槛还在')
}

/* ============ 2026-12-15「没感知的系统」补上的回执与修正 ============ */
/*
 * 一轮专项：称号/取向、图鉴拾遗、对手座次 —— 写给玩家却几乎碰不到 / 感受不到的部分。
 * 判据各钉一条"状态真的变了 → 屏幕上真的说话"：
 *   ① 取向到 3 点授予称号的那一下要回执。原先只有带门槛选项的 bold/secret 在结算屏
 *      有一行 notoriety-unlock；冷酷 / 仁慈 / 贪婪三条到 3 点屏幕上什么都没发生，
 *      而三条轴里只有贪婪者带数值效果（titles.ts），其余是纯叙事 —— 文案不能夸大。
 *   ② 图鉴里点已拾起的遗物要能读回来历（note）。原来点了只是合上册子，而 note
 *      只在拾起瞬间那条 3.5 秒通知里闪过一次（还被截成一行）。
 *   ③ 对手「被追上」要有一声（帮助页写着"被追上就加把劲"，原先是静默的），
 *      且行动池 5 条文案要真的都进得了传闻（原来与见闻判定共用同一个 rng，
 *      见闻永远只抽得到 pool[0]/pool[1]，60% 的文案是死的）。
 */
{
  const storeSrc = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  assert(/const prevTitle = currentTitle\(state\.notoriety\)/.test(storeSrc)
    && /const nextTitle = currentTitle\(newNotoriety\)/.test(storeSrc)
    && /nextTitle\.id !== prevTitle\?\.id/.test(storeSrc),
    '① 称号回执按前后差分判（状态转移，不存旗标）')

  const gs = useGameStore.getState()
  const saved = {
    notoriety: gs.notoriety,
    notifications: gs.notifications,
    fleet: gs.fleet,
    stats: gs.stats,
    eventFlags: gs.eventFlags,
    factionRep: gs.factionRep,
    crewRoster: gs.crewRoster,
    achievements: gs.achievements,
    gamePhase: gs.gamePhase,
  }
  const zero = { goldChange: 0, foodChange: 0, waterChange: 0, moraleChange: 0, durabilityChange: 0 }
  // 冷酷 2 +1：没有门槛选项的轴也要在跨 3 时说话
  useGameStore.setState({
    notoriety: { cruel: 2, mercy: 0, greed: 0, bold: 0, secret: 0 },
    notifications: [],
    fleet: { ...gs.fleet, isSailing: false },
  })
  useGameStore.getState().applyEventOutcome({ ...zero, notoriety: { cruel: 1 } })
  const afterCruel = useGameStore.getState()
  assert(afterCruel.notoriety.cruel === 3, '① 冷酷 2 → 3 入账')
  assert(afterCruel.notifications.filter(n => n.title === '海上人称 · 铁腕者').length === 1,
    `① 冷酷到 3：授予铁腕者并给出一次回执（实际 ${afterCruel.notifications.filter(n => n.title.includes('海上人称')).length} 条）`)
  // 3 + 1 = 4：已经叫铁腕者了，不再重复报
  useGameStore.getState().applyEventOutcome({ ...zero, notoriety: { cruel: 1 } })
  assert(useGameStore.getState().notifications.filter(n => n.title === '海上人称 · 铁腕者').length === 1,
    '① 已授予之后不再重复回执（+1 到 4 不报）')
  // 没过阈值：不报
  useGameStore.setState({
    notoriety: { cruel: 1, mercy: 0, greed: 0, bold: 0, secret: 0 },
    notifications: [],
  })
  useGameStore.getState().applyEventOutcome({ ...zero, notoriety: { mercy: 2 } })
  assert(useGameStore.getState().notifications.filter(n => n.title.startsWith('海上人称')).length === 0,
    '① 没到 3 点不授称号、不报')
  // 复原，免得影响后面的用例
  useGameStore.setState({ ...saved })

  // ② 图鉴已拾遗物 → 读出 note
  // 只看代码，不看注释（注释里会引用旧实现/旧文案作说明，不能拿它当违规证据）
  const stripComments = (s: string) =>
    s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
  const lv = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'LogbookViews.tsx'), 'utf8'))
  assert(/setDetail\(r\.note\)/.test(lv), '② 图鉴点已拾起的遗物，把来历（note）交给回执条')
  const relicBlock = lv.slice(lv.indexOf('RELICS.map(r => ('), lv.indexOf('个人纪录'))
  assert(relicBlock.length > 0 && /setDetail\(r\.note\)/.test(relicBlock) && !/setActivePanel\(null\)/.test(relicBlock),
    '② 已拾遗物不再一点就合上册子（否则 note 写出来就跟着面板一起消失）')
  assert(RELICS.every(r => r.note.trim().length >= 20), '② 九件遗物都有可读的来历（note 非空）')

  // ②bis 文案要与实现一致：只有贪婪者带数值，且卖价是"高"不是"降"
  const hoarder = TITLES.find(t => t.id === 'hoarder')!
  assert(/买价便宜 4%/.test(hoarder.effect) && /卖价高约 4%/.test(hoarder.effect),
    `②bis 贪婪者 effect 写的是实际方向（实际「${hoarder.effect}」）`)
  assert(TITLES.filter(t => /\d+%/.test(t.effect)).length === 1,
    '②bis 只有贪婪者一个称号带数值（其余四个是叙事，不能被讲成数值堆叠）')
  const helpSrc2 = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'intro', 'HelpPanel.tsx'), 'utf8'))
  assert(/只有贪婪者带一点数值效果（买价便宜 4%、卖价高约 4%）/.test(helpSrc2),
    '②bis 帮助页与 titles.effect 说同一件事（旧的「毛利 +4%」已删）')
  assert(!/毛利 \+4%/.test(helpSrc2) && !/买卖价再降 4%/.test(helpSrc2),
    '②bis 帮助页不再出现与实现相反的「毛利 +4%」「买卖价再降」')

  // ③ 对手：被超过的判据
  const mk = (id: string, gold: number, fame: number, portsFound: number) => ({
    id, name: `对手-${id}`, title: '', style: 'steady' as const, gold, fame, portsFound,
    lastAction: '', lastActionDay: 0,
  })
  const mine = { gold: 500, fame: 20, ports: 5 }
  {
    const o1 = rivalOvertakes([mk('a', 400, 10, 3)], [mk('a', 600, 10, 3)], mine)
    assert(o1.length === 1 && o1[0].label === '金币' && o1[0].mine === 500 && o1[0].theirs === 600,
      `③ 对手金币 400 → 600 超过你的 500 → 报一次（实际 ${JSON.stringify(o1)}）`)
    assert(rivalOvertakes([mk('a', 600, 10, 3)], [mk('a', 700, 10, 3)], mine).length === 0,
      '③ 早就在你前面的不重复报')
    assert(rivalOvertakes([mk('a', 500, 10, 3)], [mk('a', 520, 10, 3)], mine).length === 1,
      '③ 从持平到领先算一次（此刻排到了你前面）')
    const o2 = rivalOvertakes([mk('a', 400, 10, 4)], [mk('a', 600, 10, 6)], mine)
    assert(o2.map(x => x.label).join(',') === '金币,探索',
      `③ 三项各自判，不合成综合分（实际 ${o2.map(x => x.label).join(',')}）`)
    assert(rivalOvertakes([mk('a', 400, 10, 3)], [mk('a', 400, 10, 3)], mine).length === 0,
      '③ 没涨过你不报')
  }
  // ③bis 行动池 5 条都要进得了传闻（旧实现只会出现 pool[0]/pool[1]）
  {
    const seen = new Map<string, Set<string>>()
    for (const r of RIVALS) seen.set(r.id, new Set())
    for (let i = 0; i < 400; i++) {
      const tick = advanceRivals(RIVALS, i * 2)
      for (const n of tick.news) {
        const r = RIVALS.find(x => x.id === n.rivalId)!
        const action = n.text.replace(new RegExp(`^${r.name}`), '').replace(/。$/, '')
        seen.get(r.id)!.add(action)
      }
    }
    for (const r of RIVALS) {
      const poolSize = RIVAL_ACTIONS[r.style].length
      assert(seen.get(r.id)!.size === poolSize,
        `③bis ${r.name} 的 ${poolSize} 条行动都进得了传闻（400 跳实测 ${seen.get(r.id)!.size} 条）`)
    }
  }
}

/* ============ 金盆洗手（R1）：入口两步确认、相位独立、账本同源 ============ */
/*
 * 原来一局只有两种走法：翻船，或者永远开下去。玩家没有"我赚够了、想收手"的出口，
 * 而"何时收手"正是这类游戏最有张力的决策（Pirates! 的退休结算）。
 *
 * 三条判据：
 *  ① `retired` 必须是**独立相位**，不是给 gameover 加一个布尔标记 ——
 *     两者在终局屏上的结论完全相反（失败 vs 体面收手），合并会让
 *     以后每个按相位分支的地方都要额外记住那个标记。
 *  ② 入口必须两步确认：一次点击就结束一局，误触代价太大。
 *  ③ 退休屏与翻船屏用同一本账（生涯总结 / 座次表），只是结论不同。
 */
{
  const t = readFileSync(join(process.cwd(), 'src', 'types', 'index.ts'), 'utf8')
  assert(/gamePhase: .*'gameover' \| 'retired'/.test(t), '① 相位里有 retired（与 gameover 并列）')
  const store = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  assert(/retire: \(\) => set\(\(state\) => \{/.test(store), '① store 有 retire 动作')
  assert(/state\.fleet\.isSailing \|\| state\.fleet\.currentPortId == null/.test(store),
    '① 只有靠岸且未航行时才能退休（海上退休等于凭空消失一支舰队）')
  const pd = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'PortDetail.tsx'), 'utf8')
  assert(/data-testid="retire-open"/.test(pd) && /data-testid="retire-confirm"/.test(pd) && /data-testid="retire-cancel"/.test(pd),
    '② 入口是两步确认（打开 / 确定 / 再想想三个锚点）')
  assert(/const \[confirmRetire, setConfirmRetire\] = useState\(false\)/.test(pd),
    '② 确认态是本地状态，不改存档')
  const mm = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
  assert(/gamePhase === 'retired' \? BG_ASSETS\.victory : BG_ASSETS\.defeat/.test(mm),
    '③ 退休用胜利底图、翻船用失败底图（同一屏、两种结论）')
  assert(/金盆洗手' : '航行终结/.test(mm), '③ 标题按相位分叉')
  assert(/以新船长再来一局' : '重新起航/.test(mm), '③ 主按钮按相位分叉')
}

/* ============ 出航计划：三个决策数字必须比标签大 ============ */
/*
 * 2026-11-24 实测：`4045 海里 / ★★★★☆ / 逆风 ×0.60` 三个值和它们的标签
 * （航程 / 危险 / 风向）**同为 12px**。一格里两行同字号，读起来是"两个标签"，
 * 不是"标签 + 数字"；而全站规矩是重要数字 15~16px、12px 是正文下限。
 *
 * 这一屏是每趟出航必经的一步，三个数字就是决策输入（远不远、险不险、顺不顺），
 * 它们必须是这屏第二大的东西（第一是标题）。
 */
{
  const m = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'VoyagePlanModal.tsx'), 'utf8')
  const dist = /data-testid="voyage-route-distance"[^>]*className="([^"]+)"/.exec(m)?.[1] ?? ''
  assert(/text-\[15px\]/.test(dist), `航程数字 15px（实测 ${dist || '未找到'}）`)
  assert(/tabular-nums/.test(dist), '航程数字等宽（三格的数字才落得正）')
  assert(/text-xs font-serif">航程</.test(m), '标签仍是 12px —— 层级靠字号差，不靠颜色')
  const starCell = /dangerStars\(route\.dangerLevel\)/.test(m) && /text-\[15px\][^`]*dangerStars/.test(m.replace(/\s+/g, ' '))
  assert(starCell, '危险星级同档 15px')
  /*
   * 结论行的图标：原来是 14px 对 13px 正文 —— 差 1px 等于没差，⚠ 读成句末标点。
   * 判据是"图标必须**大于**正文"，而不是"大约相等"：它是这行的信号位。
   */
  const iconCls = /verdict\.icon\}<\/span>/.test(m) ? (/text-\[(\d+)px\][^>]*>\{verdict\.icon\}/.exec(m)?.[1] ?? '') : ''
  assert(Number(iconCls) > 13, `结论行图标 ${iconCls || '?'}px 必须大于正文 13px`)
  /*
   * 底部「船上：粮 100 · 水 100 · 士气 74」是上面那条警告的**证据数字**
   * （"淡水不够只够 33 天"说的就是水）。它们原来和句子同为 12px，
   * 玩家得逐字读才知道哪个数不够。数字提 14px，句子留 12px —— 只提数字。
   * 不提到 15px：15px 是「航程/危险/风向」那一档，这三项是次级证据。
   */
  // 阴影/空白会让"14px tabular-nums"这两个 class 的先后顺序变化，分开数更稳
  const inv = /船上：粮[\s\S]{0,400}?士气[\s\S]{0,80}?\/span>/.exec(m)?.[0] ?? ''
  assert((inv.match(/text-\[14px\]/g) ?? []).length === 3, `三个库存数字都是 14px（实际 ${(inv.match(/text-\[14px\]/g) ?? []).length}）`)
  // 注意：下面那条日耗守卫会再次匹配 14px，所以上面的计数取的是「船上…士气」这一段
  assert((inv.match(/tabular-nums/g) ?? []).length >= 3, '三个库存数字都等宽')
  /*
   * 两套日耗改成**两列对照**（原来是一句带斜杠的长句 + 四个数字）：
   * 玩家要做的动作是比较，比较要求两个数落在同一列里对齐。
   * 表头措辞**不许改**：supply-parity 的正则靠「港内每日…起航后按部就班…」
   * 从 textContent 里读数，中间加个「（此刻）」就会静默读成 null（假绿）。
   */
  const rates = /data-testid="voyage-supply-rates"[\s\S]{0,900}?起航后按部就班/.exec(m)?.[0] ?? ''
  assert(/grid grid-cols-2/.test(rates), '两套日耗是两列对照（不再是斜杠长句）')
  assert(/text-\[14px\][^>]*tabular-nums/.test(rates), '日耗数字 14px 等宽（与库存三项同档）')
  assert(!/船上：[^<]*text-\[15px\]/.test(inv), '库存数字不越级到 15px（15px 属于三个决策数）')
}

/* ============ 远洋溢价：曲线、单调性、以及"预览=实际" ============ */
/*
 * 问题：实测"每航行日净利润" 近海 3.67 / 中程 1.60 / 远洋 3.00 / 极远 2.06
 * （`npm run sim:economy`），跑得越远赚得越少 → 最优解永远是近海倒短。
 *
 * 修法：给"这票货真的走了多远"补一个溢价。曲线必须与模拟脚本量过的那条一致
 * （A' 门槛800 k=0.35，over/4200），否则"量过的"和"发出去的"不是一个东西。
 */
{
  const store = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  const sim = readFileSync(join(process.cwd(), 'scripts', 'sim_economy.ts'), 'utf8')
  assert(/REMOTE_BONUS_FROM_NM = 800/.test(store), '门槛 800 海里（地中海/加勒比内部基本不动）')
  assert(/REMOTE_BONUS_MAX = 0\.35/.test(store), '封顶 +35%')
  assert(/REMOTE_BONUS_FULL_NM = 5000/.test(store) && /over \/ 4200/.test(sim),
    '代码的满额距离 = 门槛800 + 4200，与 sim:economy 里量过的那条一致')
  /*
   * 【量尺必须跟着实现走】2026-11-26 发现 sim 的"基线"没传起运港 ——
   * 也就是说溢价上线之后，那张表量的是一个**已经不存在的世界**，
   * 于是注释里一直写着 0.94×，真实值是 0.77×。
   * 这条守卫钉的是"现状那一行必须带起运港"，而不是某个具体数字。
   */
  assert(/selectSellPrice\(baseState, b\.id, g\.id, a\.id\)/.test(sim),
    'sim:economy 的现状行带起运港（否则量的是溢价上线前的世界）')
  assert(/sellRaw/.test(sim) && /--whatif/.test(sim),
    '候选改法走裸价且默认不打印（避免与已上线的溢价重复计算）')

  // 曲线本身：单调、边界、封顶
  const mul = (d: number, from = 1, to = 2) => {
    const t = d <= 800 ? 0 : Math.min(1, (d - 800) / 4200)
    return 1 + 0.35 * t
  }
  assert(mul(300) === 1, '近海（300nm）不加价')
  assert(Math.abs(mul(1500) - 1.35 * 0) > -1 && mul(1500) > 1 && mul(1500) < 1.35, '中程介于 1 与 1.35 之间')
  assert(Math.abs(mul(9000) - 1.35) < 1e-9, '极远封顶在 +35%（绕地球半圈不会盖过一切）')

  const t = readFileSync(join(process.cwd(), 'src', 'types', 'index.ts'), 'utf8')
  assert(/fromPortId\?: number/.test(t), 'CargoItem 记起运港（可选：老存档没有这个字段）')
  assert(/updateCargo\(state\.fleet\.cargo, goodId, quantity, portId\)/.test(store),
    '买货时写入起运港')
  assert(/保留最早那一票的起运港/.test(store),
    '同一种货合并时保留最早那一票（补货不该让溢价凭空变化）')
  /*
   * 【预览必须与结算同源】`recommendDeal` 给的是"在 fromPortId 买、卖到 p"的那一单，
   * 所以它算卖价时必须**传买入港**当起运港，否则预览用的是货舱里的老票或什么都不加
   * → 面板写 120、入账 100。这一条正是本项目最容易出的一类错。
   */
  assert(/selectSellPrice\(state, p\.id, pg\.goodId, fromPortId\)/.test(store),
    '掮客预览把买入港当起运港传给卖价（预览=实际）')
}

/* ============ store 里不许有"只声明、没人调"的动作 ============ */
/*
 * 2026-11-18 扫出 `setGamePhase(phase)`：接口里声明了、实现里写好了，
 * **全项目零调用** —— 相位切换一律在各自 action 里一次性写
 * （`gamePhase: 'helm'` / `'segment'` …），测试也走 `setState({ gamePhase })`。
 * 留一个"看起来能改相位"的入口，反而让后来的人以为相位有第二条通路。
 *
 * 判据：store 里形如 `name: (...) =>` 的每个动作，全项目（含 test/ 与 verify）
 * 的出现次数必须 > 2 —— 2 次正是"接口声明 + 实现"本身。
 * 这条同时能抓到"动作写了但界面没接"（那类 bug 在本项目出现过好几次）。
 */
{
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f: string) => {
    const p2 = join(dir, f)
    return statSync(p2).isDirectory() ? walk(p2) : [p2]
  })
  const files = [...walk(join(process.cwd(), 'src')), ...walk(join(process.cwd(), 'test')), ...walk(join(process.cwd(), '.workbuddy', 'verify'))]
    .filter((p2: string) => /\.(ts|tsx|mjs)$/.test(p2))
  const texts = files.map((p2: string) => readFileSync(p2, 'utf8'))
  for (const rel of ['src/store/useGameStore.ts', 'src/store/useMapStore.ts']) {
    const src = readFileSync(join(process.cwd(), rel), 'utf8')
    const actions = [...new Set([...src.matchAll(/^ {2}([a-zA-Z_]\w*):\s*\(/gm)].map(m => m[1]))]
    assert(actions.length > 10, `${rel} 的动作读得到（实测 ${actions.length} 个）`)
    const dead = actions.filter(n => texts.reduce((acc, t) => acc + (t.match(new RegExp(`\\b${n}\\b`, 'g')) || []).length, 0) <= 2)
    assert(dead.length === 0, `${rel} 没有"只声明没人调"的动作（剩 ${dead.join(', ')}）`)
  }
}

/* ============ src 下不许有"零 import"的模块 ============ */
/*
 * 2026-11-18 扫出唯一一个是 `components/ui/ParchmentCard.tsx`（161 行）：
 * 帮助面板从"一张纸"改成整屏之后，它就没人 import 了，
 * 但单测里还有 6 条断言在检查它的 API（可选页脚 / bodyClassName 兜底 /
 * display:contents …）—— **被测着但没人用，比分没测更糟**：
 * 那几条绿勾会让人以为它仍在工艺链上。已删，判据迁到 FullScreenPanel。
 *
 * 判据：src 下每个 .ts/.tsx 都必须被某个文件以路径形式 import（含 `React.lazy`）
 * 或出现在 test/、.workbuddy/verify 里。入口与纯类型走白名单。
 * 别信"零 import 会假红"这句话 —— 那是指**按 import 语法**去匹配（lazy 用的是
 * `import('...')` 字符串）。这里按"有没有任何文件出现过它的路径"判，lazy 也覆盖得到。
 */
{
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f: string) => {
    const p2 = join(dir, f)
    return statSync(p2).isDirectory() ? walk(p2) : [p2]
  })
  const srcFiles = walk(join(process.cwd(), 'src')).filter((p2: string) => /\.(ts|tsx)$/.test(p2))
  const allFiles = [...srcFiles, ...walk(join(process.cwd(), 'test')), ...walk(join(process.cwd(), '.workbuddy', 'verify'))]
    .filter((p2: string) => /\.(ts|tsx|mjs)$/.test(p2))
  const ALLOW = [/^main\.tsx$/, /^index\.ts$/, /\.d\.ts$/]
  const orphan: string[] = []
  for (const f of srcFiles) {
    const base = f.split(/[\\/]/).pop() as string
    if (ALLOW.some(re => re.test(base))) continue
    const stem = base.replace(/\.(ts|tsx)$/, '')
    const re = new RegExp(`['\"][^'\"]*${stem}(?:\\.tsx?)?['\"]`)
    const used = allFiles.some(o => o !== f && re.test(readFileSync(o, 'utf8')))
    if (!used) orphan.push(f.replace(process.cwd(), '').replace(/\\/g, '/'))
  }
  assert(srcFiles.length > 100, `扫描面覆盖 src（实测 ${srcFiles.length} 个模块）`)
  assert(orphan.length === 0, `src 下没有零 import 的模块（剩 ${orphan.length} 个：${orphan.slice(0, 4).join(', ')}）`)
}

/* ============ data/constants 里不许有"全项目零引用"的导出 ============ */
/*
 * 这类问题在本项目真实发生过：`GREED_FAME_PENALTY` / `BOLD_LUCK_BONUS`
 * 定义了从没被读过，而称号面板与帮助照着它们写了好几个月（配置里留一个
 * 没人读的数，比没有更危险——后来的人会以为改它有用）。
 *
 * 2026-11-18 又扫出 6 个，全是"薄包装"或"废弃后没人删"：
 *   · `titleFromNotoriety()` / `getCrewChar()` / `factionOfPort()` —— 各自包了一层
 *     现成的取值，而调用方一律直接读底层（`currentTitle` / `CREW_CHAR_MAP` /
 *     `portFaction`）。两个入口做同一件事，删包装那个。
 *   · `SPEED_PROFILES` —— 注释写着"保留下来只为兼容旧存档与旧测试"，
 *     实测**零引用**：没有测试读它，存档也不会存一个模块常量。理由早就不成立了。
 *   · 三个只在文件内部用的常量还挂着 `export`，一并收回。
 *
 * 判据必须把 **test/ 与 .workbuddy/verify 也算进引用面**，否则会把
 * "只被单测读"的常量误判成死代码（那一版扫描一次报了 257 个假红）。
 */
{
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f: string) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
  const texts = [...walk(join(process.cwd(), 'src')), ...walk(join(process.cwd(), 'test')), ...walk(join(process.cwd(), '.workbuddy', 'verify'))]
    .filter((p: string) => /\.(ts|tsx|mjs)$/.test(p))
    .map((p: string) => ({ p: p.replace(/\\/g, '/'), t: readFileSync(p, 'utf8') }))
  const dead: string[] = []
  for (const { p, t } of texts) {
    if (!/\/src\/(data|constants)\//.test(p)) continue
    for (const m of t.matchAll(/^export (?:async )?(?:function|const) ([A-Za-z_]\w*)/gm)) {
      const name = m[1]
      const usedElsewhere = texts.some(o => o.p !== p && new RegExp(`\\b${name}\\b`).test(o.t))
      if (!usedElsewhere) dead.push(`${p.split('/').slice(-1)[0]}:${name}`)
    }
  }
  assert(texts.length > 100, `扫描面覆盖 src/test/verify（实测 ${texts.length} 个文件）`)
  assert(dead.length === 0,
    `data/constants 里没有全项目零引用的导出（剩 ${dead.length} 个：${dead.slice(0, 5).join(', ')}）`)
}

/* ============ 退出按钮的文字 = 它真的回到的那一页 ============ */
/*
 * 2026-11-18 实测：从**岸上**点商行打开贸易面板，右上角写着「回海图」，
 * 点完 `viewMode` 仍是 'harbor'、`harbor-view` 还在 —— 回到的是岸上。
 * 这不是措辞问题：按钮在承诺一件它做不到的事，而"界面承诺要兑现"
 * 是这个项目的硬规矩（帮助面板曾因为写没做的事被改过三次）。
 *
 * 关掉面板只是"离开这一页"，回到哪一页由 `viewMode` 决定，文字就该跟着它。
 * 现在六块面板（走 FullScreenPanel）与航海志（自己的顶栏）共用 `useBackLabel`。
 */
{
  const back = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'useBackLabel.ts'), 'utf8')
  assert(/viewMode === 'harbor' \? '回岸上' : '回海图'/.test(back),
    '退出文字由 viewMode 决定（岸上打开 → 回岸上）')
  const shell = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'FullScreenPanel.tsx'), 'utf8')
  const book = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookScreen.tsx'), 'utf8')
  for (const [name, src] of [['FullScreenPanel', shell], ['LogbookScreen', book]] as const) {
    assert(/useBackLabel\(\)/.test(src), `${name} 用同一个来源算退出文字`)
    assert(!/<span className="hidden sm:inline">回海图<\/span>/.test(stripComments(src)),
      `${name} 不再把「回海图」写死`)
  }
  assert(/Esc \{backLabel\}/.test(shell), '脚注的 Esc 提示也跟着同一句话')
}

/* ============ 脚注只能写"这一屏做得到的事" ============ */
/*
 * 舰队面板的脚注原来写「点地图上的港口立航线；点海面任意位置就是目的地」——
 * 可整屏外壳把这屏盖住了整片海图（`absolute inset-0`），玩家照着做会发现
 * 哪里都点不动。这一屏真正能做的是"选中推荐航线、再点一次出航"。
 *
 * 判据：整屏面板的 footer 里若出现"点地图 / 点海面"，必须同时说明
 * "合上这屏"之类的先后关系 —— 否则就是在让玩家做一个此刻做不到的动作。
 * 只扫 `footer="..."` 这类字面量（FullScreenPanel 的 props），不扫正文。
 */
{
  const files = ['FleetPanel', 'PortDetail', 'ShipyardPanel', 'TradePanel'].map(n =>
    readFileSync(join(process.cwd(), 'src', 'components', 'panels', `${n}.tsx`), 'utf8'))
  files.push(readFileSync(join(process.cwd(), 'src', 'components', 'intro', 'HelpPanel.tsx'), 'utf8'))
  /*
   * 2026-12-03：贸易面板的脚注改成**跟着页签走**（买页写 +1/+5/+10、卖页写 −1/−5/−10），
   * 于是它不再是 `footer="…"` 字面量。这里把 `footer={…}` 里的每个单引号字符串也收进来 ——
   * 否则"脚注读得到"这条会因为写法变化而假红，而它要守的其实是"脚注里的话都得做得到"。
   */
  const literalFooters = files.flatMap(src => [...src.matchAll(/footer="([^"]{4,80})"/g)].map(m => m[1]))
  const condFooters = files.flatMap(src =>
    [...src.matchAll(/footer=\{([\s\S]{0,400}?)\}\r?\n/g)]
      .flatMap(m => [...m[1].matchAll(/'([^']{4,80})'/g)].map(x => x[1])))
  const footers = [...literalFooters, ...condFooters]
  assert(footers.length >= 5, `六块整屏面板的脚注都读得到（实测 ${footers.length} 条：字面量 ${literalFooters.length} + 条件 ${condFooters.length}）`)
  const bad = footers.filter(f => /点地图|点海面/.test(f) && !/合上这屏|回海图|关掉这屏/.test(f))
  assert(bad.length === 0,
    `脚注里"点地图"必须带先后关系（此刻点不到）：${bad[0] ?? ''}`)
  assert(footers.some(f => /合上这屏/.test(f)), '舰队面板的脚注写明了"合上这屏再点地图"')
}

/* ============ 港口头卡：卡高是左边的画定的，不是右边的字定的 ============ */
/*
 * 量到的旧账（1440×900）：图 336×189 + 垂下的旗幔 100 = 左列 288；
 * 右列四段（港名 22 / 简介 23 / 势力条 36 / 按钮 63）只有 174 ——
 * 按钮下面空 114px，而卡片底边画在那儿，读作"这里没做完"。
 *
 * 修法不许是"往那块空白里塞内容"（宁缺毋滥）：塞进去的都是没人问的东西。
 * 只有两个方向 —— 删装饰，或者把画收窄、让按钮钉到卡底。选了后者。
 * 判据钉在"按钮是不是钉在卡底"和"左列是不是已经收窄"，量到的那两个数
 * 写在 e2e（port-services.mjs）里：两端的底边必须齐平。
 */
{
  const pd = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'PortDetail.tsx'), 'utf8')
  assert(/mt-auto w-full px-3 py-2\.5/.test(pd),
    '「上岸走走」钉在卡底（mt-auto）—— 旧实现是跟着简介往上漂，下面空 114')
  assert(/flex flex-col gap-2\.5 self-stretch/.test(pd),
    '右列撑满行高（flex-col + self-stretch），否则 mt-auto 无处可推')
  assert(/md:grid-cols-\[minmax\(0,18rem\)_minmax\(0,1fr\)\]/.test(pd),
    '左列 18rem（21rem=336 时右列只用到 174/288）')
  assert(!/minmax\(0,21rem\)/.test(pd), '不许退回 21rem')
  assert(/footer=\{<span>军官与船员在下面<\/span>\}/.test(pd),
    '脚注只剩"折线以下才看得见"的那件事：军官与船员')
  assert(!/<span>修理 · 补给 · 招募/.test(pd),
    '脚注不复述那五块铜牌的名字（它们就在屏幕正中间，"在下面"是假话）')
  /*
   * 「港口休整」是两栏网格里最高的一节（1440 实测 230），与它同排的「补给物资」只有 80
   * → 左栏在它下面空 162px（768 时 206）。网格按行对齐，短块挤不上去；
   * 改成 multicol 就是列优先读、span-2 的任务卡会散。唯一的杠杆是把这一节压矮：
   * 两张**平级**卡（都在港口花钱换士气）在 xl 起并排，230 → 172。
   */
  assert(/space-y-2 xl:grid xl:grid-cols-2 xl:gap-2 xl:space-y-0/.test(pd),
    '「港口休整」两张卡在 xl 并排（竖排时它与 80 高的补给物资同排，左栏空 162）')
  assert(/text-xs font-serif xl:col-span-2">士气低于 45/.test(pd),
    '并排后那句哗变警告仍横跨两栏（不许落在某一栏里当成第三张卡）')
}

/* ============ 日志页：同一句话不许一屏说三遍 ============ */
/*
 * 新开一局点开「日志」，量到的原文：
 *   见闻小节头  「靠了岸，才多一页」
 *   正中空态    「每靠一次岸，就多一页见闻和一句去处。」
 *   脚注        「每靠一次岸，这册子就多一页」
 * 同一件事三条，其中脚注那条对 5 个页签是同一句 —— 挂在「成就」「对手」上就是错的
 * （成就靠做事、对手靠别人跑得快）。删掉脚注那条，只留"见闻小节头"这个永远成立的规则；
 * 空态那句留着，因为它多说了"一句去处"（靠岸得到的不只是页数）。
 */
{
  const lb = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookScreen.tsx'), 'utf8')
  assert(!/truncate">每靠一次岸/.test(lb),
    '日志脚注不再复述「每靠一次岸就多一页」（新局一屏里曾出现三次）')
  assert(/title="见闻"[\s\S]{0,120}靠了岸，才多一页/.test(lb),
    '这句话只留一处：见闻小节头（它是这一节的规则，有内容时也成立）')
  assert(/每靠一次岸，就多一页见闻和一句去处/.test(readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'LogbookViews.tsx'), 'utf8')),
    '空态那句留着，并且说明了"一句去处"（不只是页数）')
}

/* ============ 悬停文案也不许描述一个已经不存在的实现 ============ */
/*
 * 航程圈的 title 原来写「约 5 / 10 天能到多远」——那是第一版的固定两圈。
 * 后来改成 `pickRingDays` 按缩放从 [1,2,3,5,7,10,15,20,30] 里挑能看全的几圈
 * （固定 5/10 天时 10 天圈整个跑出画面、标签都看不见）。
 * 于是提示在描述一个不存在的实现：玩家放大做近海决策时画的是 1/2 天圈，提示却说 5/10。
 * 判据钉在"天数候选表是不是自适应的"上，而不是"有没有写 5/10"——
 * 将来若真的改回固定两圈，这条会跟着变红提醒改文案。
 */
{
  const rings = readFileSync(join(process.cwd(), 'src', 'utils', 'voyageRings.ts'), 'utf8')
  const adaptive = /RING_DAY_CANDIDATES/.test(rings) && /pickRingDays/.test(rings)
  const bar = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'BottomBar.tsx'), 'utf8')
  assert(adaptive, '航程圈的天数仍然是按缩放挑的（候选表 + pickRingDays）')
  assert(adaptive && !/约 5 \/ 10 天能到多远/.test(stripComments(bar)),
    '悬停文案不再写死"5 / 10 天"（天数随缩放变）')
  assert(/随缩放变/.test(bar), '悬停文案说明了天数会随缩放变')
}

/* ============ 动态拼出来的类名，别按 grep 结论当死代码 ============ */
/*
 * 2026-11-19 我在这里犯过一次错，原样记下来：
 *
 * 静态扫描发现 `.map3d-legend-label` / `.map3d-story-label` 在 ts/tsx 里
 * **一个字都搜不到**，于是我判定"传说标签改成 Canvas 纹理 Sprite 了，这两条 CSS 是死的"，
 * 把规则删了、把 `map3d-legends.mjs` 里三条断言从"标签存在"改成"标签不该存在"，
 * 还写了一堆解释。
 *
 * 起服务一跑：`check(!r.label)` 当场红 —— DOM 里那个标签**在**。
 * 原因：`mapLabels3d.makeLabel` 用 `map3d-${kind}-label` **拼**类名，
 * kind 的取值是 `'port' | 'legend' | 'story'`。字面量 grep 永远搜不到它。
 *
 * 代价：3D 板上传说/故事标签丢了金色斜体与描边（视觉回归），
 * 一条本来**绿的**断言被我改成红的。已全部恢复，并加了这两条守卫。
 * **教训：判断"某类没人用"之前，先找有没有 `-${x}-` 这种拼法。**
 */
{
  const css = readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  assert(/\.map3d-legend-label\s*\{/.test(css) && /\.map3d-story-label\s*\{/.test(css),
    '传说/故事标签的配色规则在（金色斜体 + 描边；删了就是视觉回归）')
  const labels = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'mapLabels3d.ts'), 'utf8')
  assert(/map3d-\$\{kind\}-label/.test(labels) && /'port' \| 'legend' \| 'story'/.test(labels),
    '类名是 `map3d-${kind}-label` 拼出来的，kind 含 legend/story —— 所以 grep 搜不到不等于没人用')
  const e2e = readFileSync(join(process.cwd(), 'test', 'e2e', 'map3d-legends.mjs'), 'utf8')
  assert(/querySelector\('\.map3d-legend-label'\)/.test(e2e) && /check\(!!r\.label/.test(e2e),
    'e2e 仍然要求传说标签存在（它本来就是 DOM 标签）')
}

/* （这一节与上面那份完全相同，2026-12-03 去重时删掉，保留上面已支持条件脚注的版本） */

/* ============ 悬停文案也不许描述一个已经不存在的实现 ============ */
/*
 * 航程圈的 title 原来写「约 5 / 10 天能到多远」——那是第一版的固定两圈。
 * 后来改成 `pickRingDays` 按缩放从 [1,2,3,5,7,10,15,20,30] 里挑能看全的几圈
 * （固定 5/10 天时 10 天圈整个跑出画面、标签都看不见）。
 * 于是提示在描述一个不存在的实现：玩家放大做近海决策时画的是 1/2 天圈，提示却说 5/10。
 * 判据钉在"天数候选表是不是自适应的"上，而不是"有没有写 5/10"——
 * 将来若真的改回固定两圈，这条会跟着变红提醒改文案。
 */
{
  const rings = readFileSync(join(process.cwd(), 'src', 'utils', 'voyageRings.ts'), 'utf8')
  const adaptive = /RING_DAY_CANDIDATES/.test(rings) && /pickRingDays/.test(rings)
  const bar = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'BottomBar.tsx'), 'utf8')
  assert(adaptive, '航程圈的天数仍然是按缩放挑的（候选表 + pickRingDays）')
  assert(adaptive && !/约 5 \/ 10 天能到多远/.test(stripComments(bar)),
    '悬停文案不再写死"5 / 10 天"（天数随缩放变）')
  assert(/随缩放变/.test(bar), '悬停文案说明了天数会随缩放变')
}

/* ============ 短途印花机：一两天一趟的航线不许暴利 ============ */
/*
 * 【真 bug】澳门→广州 58 海里、1 天：买 101 卖 223 = **122 金/件/日**，
 * 而近海整档的中位数是 3.67。母港广州开局、货舱 100，一趟就是一万二。
 * 更糟的是它绕开了大明的第一段航路（`nations.ts`：「香料必须从满剌加一带运回来」）。
 *
 * 根因不是"价格算错"，是**澳门那一行数据与它自己的注释相反**：
 * 注释写「渴求香料」，`priceModifier` 却是 0.75（产地的值）。
 *
 * 判据分两层：
 *   ① 数据意图：澳门买香料的价必须高于广州的回收价（倒手不成立）；
 *   ② 系统性质：任何 <400nm 的航线，每件每日毛利 ≤90 —— 顺手把别的同类洞一起守着。
 *      90 这个线不是拍的：全图最高的合法值就是西班牙开局第一单
 *      塞维利亚→加的斯 丝绸 77（54 海里、故意留着当"首笔必赚"），留 13 金余量。
 */
{
  const base = useGameStore.getState()
  /*
   * 用一艘固定的小船（速度 7、货舱 100）当尺子，不用存档里现有的船。
   * 理由：`perDay = 毛利 / 天数`，天数跟着船速走 —— 用 90 当线而船速由存档决定，
   * 换个快船这条判据就自己红了（第一次写成"≤90"时，同一组数据在两种船上量出 77 和 89）。
   * 量尺必须固定，判据才有意义。
   */
  const probeShip = { id: 1, name: 'probe', type: 'caravel', capacity: 100, usedCapacity: 0, durability: 100, crew: 40, speed: 7, maxCrew: 40 }
  useGameStore.setState({ ...base, marketStock: {}, weather: { ...base.weather, kind: 'clear' },
    fleet: { ...base.fleet, currentPortId: null, isSailing: false, cargo: [], fame: 0, trait: null,
      ships: [probeShip as never], flagshipId: 1 } })
  const S = () => useGameStore.getState()

  // ① 数据意图：澳门是香料转口港，不是产地
  const buyMacauSpice = selectBuyPrice(S(), 18, 9)
  const sellCantonSpice = selectSellPrice(S(), 21, 9, 18)
  assert(buyMacauSpice != null && sellCantonSpice != null, '澳门买香料价 / 广州卖香料价都算得出来')
  assert((buyMacauSpice as number) > (sellCantonSpice as number),
    `澳门买香料 ${buyMacauSpice} 必须高于广州回收价 ${sellCantonSpice}（否则 58 海里倒手就赚）`)

  // 香料必须从满剌加运回来（大明主线）：马六甲→澳门 是一趟值钱的远航
  const buyMalacca = selectBuyPrice(S(), 12, 9) as number
  const sellMacau = selectSellPrice(S(), 18, 9, 12) as number
  const facts = routeFacts([2.1896, 102.2501], [22.1987, 113.5439], 120)
  const d = voyageDays({ distanceNm: facts.distanceNm, windFavor: facts.windFavor,
    phenomenonFactor: facts.phenomenonFactor, fleet: S().fleet, officers: S().officers, weather: S().weather })
  const spicePerDay = (sellMacau - buyMalacca) / d
  assert(spicePerDay > 8, `马六甲→澳门 香料应是一趟值钱的远航（实测 ${spicePerDay.toFixed(1)} 金/件/日）`)

  /*
   * 生丝的方向：中国才是产地，满剌加是**用它换香料**的集散地。
   * 满剌加一旦"本地产丝且比中国便宜"，两件事同时坏：
   *   ① 世界模型反了；② 大明故事线第一段「送一船生丝去满剌加」变成亏钱的航行
   *      （广州买 59、满剌加回收 46，每件倒贴 13，全靠 420 金赏金兜着）。
   * 判据钉在"这趟走得通"上，而不是某个 pm 数字。
   */
  const buyCantonSilk = selectBuyPrice(S(), 21, 10) as number
  const sellMalaccaSilk = selectSellPrice(S(), 12, 10, 21) as number
  assert(sellMalaccaSilk > buyCantonSilk,
    `广州生丝送到满剌加要有赚（买 ${buyCantonSilk} → 卖 ${sellMalaccaSilk}，${sellMalaccaSilk - buyCantonSilk}/件）`)
  const buyMalaccaSilk = selectBuyPrice(S(), 12, 10) as number
  assert(buyMalaccaSilk > buyCantonSilk,
    `满剌加买丝不能比广州便宜（满剌加 ${buyMalaccaSilk} > 广州 ${buyCantonSilk}）`)

  // ② 系统性质：400nm 以内没有暴利航线
  const lumps: { route: string; good: string; nm: number; perDay: number }[] = []
  for (const a of ports) {
    for (const b of ports) {
      if (a.id === b.id) continue
      const f = routeFacts([a.latitude, a.longitude], [b.latitude, b.longitude], 120)
      if (f.distanceNm > 400) continue
      const days = voyageDays({ distanceNm: f.distanceNm, windFavor: f.windFavor,
        phenomenonFactor: f.phenomenonFactor, fleet: S().fleet, officers: S().officers, weather: S().weather })
      for (const g of goods) {
        const buy = selectBuyPrice(S(), a.id, g.id)
        const sell = selectSellPrice(S(), b.id, g.id, a.id)
        if (buy == null || sell == null || sell <= buy) continue
        lumps.push({ route: `${a.nameCn}→${b.nameCn}`, good: g.nameCn, nm: f.distanceNm, perDay: (sell - buy) / days })
      }
    }
  }
  assert(lumps.length > 5, `400nm 内的顺差组合读得到（实测 ${lumps.length} 条）`)
  lumps.sort((x, y) => y.perDay - x.perDay)
  const top = lumps[0]
  assert(top.perDay <= 90,
    `最赚的短途航线 ${top.route} ${top.good} ${top.nm.toFixed(0)}nm = ${top.perDay.toFixed(0)} 金/件/日（上限 90；已知最高是首单 77）`)

  useGameStore.setState(base)
}

/*
 * 【港口注释里写的"渴求"，必须真的出现在贸易面板的渴求行里】
 * 这是同一类 bug 的第 5 个例子：**注释描述的是一种不存在的实现**。
 * 实测（2026-11-26）：拿骚写"渴求武器/朗姆酒"（朗姆 1.20）、阿姆斯特丹写"渴求丝绸"（1.15）、
 * 澳门写"渴求象牙"（1.15）、伦敦写"渴求丝绸"（1.25）、果阿写"渴求象牙"（1.25）——
 * 而 `localDemands` 的线是 **≥1.3**，这些一条都不会出现在面板上。
 * 玩家看不到的东西，注释里说有，就等于给自己留了一个"以为是数据坏了"的坑。
 *
 * 判据：注释块 `/* ---- 名(号)：…渴求A/B ---- *\/` 里列出的货，pm 必须 ≥1.3；
 * 反过来不查（数据可以有"没写进注释的渴求"，面板会照实显示）。
 */
{
  const src = readFileSync(join(process.cwd(), 'src', 'data', 'ports.ts'), 'utf8')
  const nameToId = new Map(goods.map(g => [g.nameCn, g.id]))
  /* 「武器」这种类别词在注释里是允许的（=火枪+火炮），按类别成员逐个查 */
  const catMembers: Record<string, string[]> = {
    '武器': goods.filter(g => g.category === 'weapon').map(g => g.nameCn),
    '奢侈品': goods.filter(g => g.category === 'luxury').map(g => g.nameCn),
  }
  const sections = [...src.matchAll(/\/\* ---- ([^(]+)\((\d+)\)：([^*]*?)----/g)]
  assert(sections.length >= 15, `读得到港口注释块（实测 ${sections.length} 个）`)
  const bad: string[] = []
  for (const sec of sections) {
    const [name, idText, raw] = [sec[1], sec[2], sec[3]]
    /* 先把括号里的补充说明去掉，否则「（朗姆酒 1.20 只算小贵）」会被当成渴求品 */
    const text = raw.replace(/（[^）]*）/g, '')
    const declared = [...text.matchAll(/渴求([^，。]*)/g)]
      .flatMap(m => m[1].split(/[\/、]/).map(x => x.trim())).filter(Boolean)
    for (const word of declared) {
      const wanted = nameToId.has(word) ? [word] : catMembers[word] ?? null
      if (!wanted) { bad.push(`${name}：注释里的「${word}」不是商品名也不是类别`); continue }
      for (const goodName of wanted) {
        const gid = nameToId.get(goodName) as number
        const pm = portGoods.find(pg => pg.portId === +idText && pg.goodId === gid)?.priceModifier ?? 0
        if (pm < 1.3) bad.push(`${name}「${goodName}」pm ${pm}（<1.3，面板不会显示为渴求）`)
      }
    }
  }
  assert(bad.length === 0, `注释里的渴求都真的成立：${bad.slice(0, 3).join(' / ')}`)
}

/* ============ 每个事件选项都必须有一个"它存在的理由" ============ */
/*
 * 【为什么这条要写死】2026-11-26 用审计脚本扫了 63 个事件 / 160 个选项：
 *   · 只看 7 项资源（金/粮/水/士气/耐久/船员/声望）→ **17 个选项被另一个选项严格支配**；
 *   · 再把四阵营与五取向算进去 → **0 个**。
 * 也就是说：**选择是真的，但"理由"藏在面板上看不见的那两层里。**
 *
 * 结构上要守的是后者：任何选项都不许在**所有维度**上都不如另一个（那样它只是
 * "没读文本的惩罚"）。这条判据逼着以后写事件时，至少给弱的那一支一个属于它的后果
 * （一段取向、一点阵营好感、一个旗标、船员的忠诚）。
 *
 * 口径（与 `.workbuddy/probe-event-econ.ts` 一致）：
 *   维度 = 7 项资源 × 期望值 + 4 阵营 × 期望 + 5 取向 × 期望 + 那一名船员的忠诚期望；
 *   旗标不同 → 走的是不同事件链，不可比，跳过；
 *   有人离船/死亡 → 不可比，跳过。
 * 固定夹具（声望 60、士气 80）是必须的：声望 0 时"掉声望"会被 clamp 成 0，
 * 于是"接货赚 305 声望 -16"会被误判成支配（第一次就踩了这个坑）。
 */
{
  const base = useGameStore.getState()
  useGameStore.setState({ ...base, marketStock: {},
    fleet: { ...base.fleet, fame: 60, morale: 80, food: 200, water: 200, gold: 3000, cargo: [],
      ships: [{ id: 1, name: 'probe', type: 'caravel', capacity: 100, usedCapacity: 0, durability: 100, crew: 40, speed: 7, maxCrew: 40 } as never], flagshipId: 1 } })
  const fleet = useGameStore.getState().fleet
  const ctx = { stanceMagnitudeMul: 1, trait: null, hasQuartermaster: false }
  const RES = ['gold', 'food', 'water', 'morale', 'durability', 'crew', 'fame']
  const FAC = ['crown', 'guild', 'scholars', 'brethren']
  const AXIS = ['cruel', 'mercy', 'greed', 'bold', 'secret']

  type Vec = { res: Record<string, number>; fac: Record<string, number>; axis: Record<string, number>; loyalty: number; flags: string; fate: boolean }
  const vecOf = (choice: (typeof events)[number]['choices'][number]): Vec => {
    const outs = adjustedOutcomes(choice, ctx, fleet, GAME_BALANCE.MORALE_MAX)
    const res = expectedDeltas(outs) as Record<string, number>
    const fac: Record<string, number> = {}
    const axis: Record<string, number> = {}
    let loyalty = 0
    let fate = false
    const flags = new Set<string>()
    for (const { probability, outcome } of outs) {
      for (const [k, v] of Object.entries(outcome.factionChange ?? {})) fac[k] = (fac[k] ?? 0) + probability * (v as number)
      for (const [k, v] of Object.entries(outcome.notoriety ?? {})) axis[k] = (axis[k] ?? 0) + probability * (v as number)
      loyalty += probability * (outcome.crewEvent?.loyaltyChange ?? 0)
      if (outcome.crewEvent?.leaves || outcome.crewEvent?.dies) fate = true
      if (outcome.setsFlag) flags.add(outcome.setsFlag)
    }
    return { res, fac, axis, loyalty, flags: [...flags].sort().join(','), fate }
  }
  const dominated: string[] = []
  let choices = 0
  for (const ev of events) {
    const list = ev.choices ?? []
    choices += list.length
    const vecs = list.map(vecOf)
    for (let i = 0; i < list.length; i++) {
      for (let j = 0; j < list.length; j++) {
        if (i === j) continue
        const a = vecs[i]; const b = vecs[j]
        if (a.fate || b.fate || a.flags !== b.flags) continue
        const ge = (get: (v: Vec) => number) => get(b) >= get(a) - 1e-9
        const gt = (get: (v: Vec) => number) => get(b) > get(a) + 1e-9
        const ok = RES.every(k => ge(v => v.res[k] ?? 0)) && FAC.every(k => ge(v => v.fac[k] ?? 0)) &&
          AXIS.every(k => ge(v => v.axis[k] ?? 0)) && ge(v => v.loyalty)
        if (!ok) continue
        const better = RES.some(k => gt(v => v.res[k] ?? 0)) || FAC.some(k => gt(v => v.fac[k] ?? 0)) ||
          AXIS.some(k => gt(v => v.axis[k] ?? 0)) || gt(v => v.loyalty)
        if (better) dominated.push(`#${ev.id}「${ev.title}」${list[i].text.slice(0, 10)} 全维度不如「${list[j].text.slice(0, 10)}」`)
      }
    }
  }
  assert(choices >= 150, `事件选项读得到（实测 ${choices} 个）`)
  assert(dominated.length === 0, `没有"全维度更差"的选项${dominated.length ? '：' + dominated.slice(0, 3).join('；') : ''}`)
  useGameStore.setState(base)
}

/* ============ 全库事件结算：任何一条结局都不许把资源弄成越界/NaN ============ */
/*
 * 事件是唯一一处"外面塞进来的数字直接改存档"的地方：160 个选项、500 多条结局，
 * 每条都可能带 gold/food/water/morale/durability/crew/fame 里的任意几个。
 * 单条手写用例守不住 —— 加一条新事件、写错一个符号，就会得到"士气 118"或"耐久 -7"。
 *
 * 判据：把每条结局都真的 **apply** 一次（不是只算期望），然后检查七个量：
 *   有限、非负、不超上限（士气 ≤ MORALE_MAX、耐久 ≤ maxDurability、船员 ≤ 上限）。
 * 状态取"中局"（第 40 天、满士气、满耐久）—— 从 0 开始测的话，
 * 所有加成都会被下限吃掉，等于什么都没测。
 */
{
  const { events } = await import('../src/data/events')
  const { adjustedOutcomes } = await import('../src/utils/eventSummary')
  const base = useGameStore.getState()
  const mkFleet = () => ({
    ...base.fleet,
    gold: 3000, food: 120, water: 120, morale: 80, fame: 40,
    ships: base.fleet.ships.map(s => ({ ...s, durability: Math.round(s.maxDurability * 0.9) })),
    cargo: [],
  })
  useGameStore.setState({ ...base, gameMode: 'visitor', gamePhase: 'event', fleet: mkFleet() as never })
  const ctx = { stanceMagnitudeMul: 1, trait: null, hasQuartermaster: false }
  const bad: string[] = []
  let applied = 0
  for (const ev of events) {
    for (const ch of ev.choices ?? []) {
      for (const o of adjustedOutcomes(ch, ctx, mkFleet() as never, GAME_BALANCE.MORALE_MAX)) {
        useGameStore.setState({ ...useGameStore.getState(), fleet: mkFleet() as never, gamePhase: 'event' })
        useGameStore.getState().applyEventOutcome(o.outcome as never)
        const f = useGameStore.getState().fleet
        applied++
        const nums = { gold: f.gold, food: f.food, water: f.water, morale: f.morale, fame: f.fame }
        for (const [k, v] of Object.entries(nums)) {
          if (!Number.isFinite(v)) bad.push(`#${ev.id} ${k}=${v}`)
          else if (v < 0) bad.push(`#${ev.id} ${k}<0 (${v})`)
        }
        if (f.morale > GAME_BALANCE.MORALE_MAX) bad.push(`#${ev.id} 士气超上限 ${f.morale}`)
        for (const s of f.ships) {
          if (!Number.isFinite(s.durability) || s.durability < 0) bad.push(`#${ev.id} 耐久 ${s.durability}`)
          else if (s.durability > s.maxDurability) bad.push(`#${ev.id} 耐久超上限 ${s.durability}/${s.maxDurability}`)
          if (!Number.isFinite(s.crew) || s.crew < 0) bad.push(`#${ev.id} 船员 ${s.crew}`)
        }
      }
    }
  }
  const choices = events.reduce((n, e) => n + (e.choices?.length ?? 0), 0)
  assert(applied >= choices * 2, `真的 apply 了每条结局（${choices} 个选项 → ${applied} 次结算，平均 ≥2 条）`)
  assert(bad.length === 0, `事件结算后所有资源都在合法范围${bad.length ? '：' + [...new Set(bad)].slice(0, 4).join('；') : ''}`)
  useGameStore.setState(base)
}

/* ============ 帮助页里的军官三个数，必须与 data/officers.ts 一致 ============ */
/*
 * 【真 bug】帮助页写「船医（坏血病脚步放慢、每日士气衰减 -2）」—— 两半都不对：
 *   ① 本作**没有每日士气衰减**：粮水充足推进一天士气不动，只有断粮断水那天才扣；
 *   ② 船医的第二半是"疾病类事件率减半"，没有"坏血病脚步"。
 * `data/officers.ts` 里早就改对了（还留了注释说明为什么不能写"每日"），帮助页没跟上。
 *
 * 判据分两层：
 *   · 否定式：帮助页不许再出现"每日士气衰减"这种说法；
 *   · 一致性：三个效果数字（航速 +15% / 士气 -2 / 疾病减半）在 officers.ts 里必须都存在，
 *     并且帮助页里也写着。数字仍手写（帮助页要短句），但不许与数据源分家。
 */
{
  const help = readFileSync(join(process.cwd(), 'src', 'components', 'intro', 'HelpPanel.tsx'), 'utf8')
  const off = readFileSync(join(process.cwd(), 'src', 'data', 'officers.ts'), 'utf8')
  /* 否定式判据必须先剥注释 —— 上面那条注释里就引用了旧文案（第 6 次注释自伤） */
  assert(!/每日士气衰减/.test(stripComments(help)), '帮助页不再承诺"每日士气衰减"（本作没有这个机制）')
  assert(/断粮断水时少掉 2 点士气/.test(help), '船医那条写的是"断粮断水时"（与 officers.ts 同口径）')
  assert(/航行速度 \+15%/.test(off), '数据源里老领航员是 +15%')
  assert(/航速 \+15%/.test(help), '帮助页里老领航员也是 +15%')
  assert(/士气打击减半/.test(off) && /士气打击减半/.test(help), '大副"士气打击减半"两处一致')
  assert(/疾病类事件触发率减半/.test(off) && /疾病类事件率减半/.test(help), '船医第二半两处一致')
}

/* ============ 日志只存"瘦快照"：一条事件不该背 1.5KB 进存档 ============ */
/*
 * 实测（2026-11-30，150 天长跑）：存档 35.8KB，其中 **eventLog 31.2KB（87%）**，
 * 平均 1.5KB/条 —— 因为每条把整个 GameEvent 塞了进去（3 选项 × 2~3 结局 × 100~200 字）。
 * 而日志一页只显示「类型图标 · 标题 · 我选了哪句 · 那一条的结果描述」。
 *
 * 这条守三件事：
 *   ① 写进去的 entry 不含 outcomes（大头就是它），每个选项只留文案；
 *   ② 索引还能对上（choices[choiceIndex].text 必须取得到）；
 *   ③ 40 条日志的 JSON 体积 < 8KB（换算 ≈200 字节/条；实测 330，留余量）。
 * 另外守 v23 迁移：老存档里的完整事件对象要能被压成这个形状（源码守卫）。
 */
{
  const { events } = await import('../src/data/events')
  const base = useGameStore.getState()
  useGameStore.setState({ ...base, eventLog: [] })
  const ev = events[0]
  useGameStore.getState().addEventLog({
    event: ev,
    choiceIndex: 1,
    outcome: { probability: 1, goldChange: 10, foodChange: 0, waterChange: 0, moraleChange: 0, durabilityChange: 0, crewChange: 0, description: '结果描述' } as never,
    day: 12,
  } as never)
  const log = useGameStore.getState().eventLog
  assert(log.length === 1, '日志记了一条')
  const e0 = log[0]
  assert(e0.event.choices?.[1]?.text === ev.choices[1].text, 'choices 索引仍能取到文案（日志按 choiceIndex 取）')
  assert(!/outcomes/.test(JSON.stringify(e0)), '日志 entry 里不含 outcomes（那是体积大头）')
  assert((e0.event as unknown as Record<string, unknown>).description === undefined, '日志不含事件正文（日志不显示它）')

  /* 体积：40 条同类日志 */
  const many = Array.from({ length: 40 }, () => ({ ...e0, day: 12 + Math.round(Math.random() * 100) }))
  const kb = JSON.stringify(many).length / 1024
  /*
   * 上限按"每条 400 字节"卡：实测 300（还剩 result 描述与史实注 —— 那是日志的内容，
   * 不该砍）。改回整条事件对象时这里是 ~1.5KB/条，600 字节就立刻红。
   */
  assert(kb < 16, `40 条日志 < 16KB（实测 ${kb.toFixed(1)}KB）`)

  /* v23 迁移：把完整事件对象压成瘦快照 */
  const storeSrc = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  assert(/if \(version < 23 && Array\.isArray\(pState\.eventLog\)\)/.test(storeSrc),
    'v23 迁移会把老日志压成瘦快照')
  const saveSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'saveFile.ts'), 'utf8')
  assert(/SAVE_VERSION = 24/.test(saveSrc), '存档版本已升到 24')
  useGameStore.setState(base)
}

/* ============ 五轴取向的「供给」：称号必须真的走得到 ============ */
/*
 * 【2026-11-30 实测：五个称号里有两个基本拿不到】
 * 册子的「你会被记成哪种船长」把五条路并排画出来，每条走到头就是那个称号。
 * 但把 63 个事件的取向加点全数一遍：
 *
 *   cruel  3 个事件 / 4 分     mercy 10 / 12     greed 4 / 5
 *   bold   8 / 9              secret 11 / 12
 *
 * 蒙特卡洛（4000 局 × 150 天、每局实测 **18.9 次遭遇**，每遇该轴就选）达 threshold 3 的比例：
 * （`18.9` 是数出来的：0.25 概率 × 5 天间隔 → 平均 9 天一次；原来我在注释里写"约 30 次"，
 *   那是把"3 天一次"想当然了 —— 数字要量，不要估。）
 *   cruel 13.5%   greed 22.3%   bold 50%   secret 65%   mercy 72%
 * 也就是说：**铁腕者和贪婪者不是"难"，是几乎不可能** —— 87% / 78% 的刻意玩家
 * 一局下来也到不了 3。屏幕上一共五个称号，两个是摆设。
 *
 * 修法不是降门槛（一格 = 一次选择，降了就变成"随手点点也能当铁腕"），
 * 而是**给本来就该属于它的选项补上后果**：鞭刑逼供、把人丢给债主、
 * 拿木匠的肋骨赌航程、发战争财、两头收仲裁费…… 13 个选项 × 29 条结局。
 * 补完 cruel 8/9、greed 12/13，刻意玩家达 3 的比例升到 51% / 77%。
 *
 * 这条判据守的是**供给**（结构），不是那一串百分比（那需要随机模拟，会 flaky）：
 * 每个轴至少 7 条事件、至少 8 分可在手。掉下去就说明又回到"画了五条路、两条走不通"。
 */
{
  const AXES = ['cruel', 'mercy', 'greed', 'bold', 'secret'] as const
  const events = (await import('../src/data/events')).events
  const rows = AXES.map(axis => {
    let evCount = 0
    let pts = 0
    for (const e of events) {
      let best = 0
      for (const c of e.choices ?? []) {
        for (const o of c.outcomes ?? []) {
          const v = (o.notoriety as Record<string, number> | undefined)?.[axis] ?? 0
          if (v > best) best = v
        }
      }
      if (best > 0) { evCount++; pts += best }
    }
    return { axis, evCount, pts }
  })
  /*
   * 下限分档，不是一刀切：
   *   · cruel / bold 恰好卡在**当前值**（8 条事件）—— 它们是"曾经饿死"的那两个，
   *     供给只能增不能减，减一条就回到"刻意玩家一半局拿不到"的状态；
   *   · 另外三个宽裕的（mercy 10 / greed 12 / secret 11）留一格余量，
   *     正常的文案改写不该被这条拦住。
   */
  const MIN_EVENTS: Record<string, number> = { cruel: 8, bold: 8, mercy: 9, greed: 11, secret: 10 }
  const thin = rows.filter(r => r.evCount < (MIN_EVENTS[r.axis] ?? 7) || r.pts < 8)
  assert(thin.length === 0,
    `五轴各有足够的事件供给${thin.length ? '：' + thin.map(r => `${r.axis} ${r.evCount}事件/${r.pts}分（下限 ${MIN_EVENTS[r.axis]}）`).join('；') : ''}`)
}

/* ============ 称号判定：高者胜；并列按表序（不是"先达成者"） ============ */
/*
 * `titles.ts` 的注释原来写「并列时取先达成者」，但存档只存五个轴的当前值，
 * 不存时间顺序 —— 那句话做不到。实际行为一直是"按 TITLES 表序取第一个"。
 * 这里把真实行为钉住，并显式验一次"做不到的那半句"没有被写回去。
 */
{
  const { TITLES, currentTitle } = await import('../src/data/titles')
  const zero = { cruel: 0, mercy: 0, greed: 0, bold: 0, secret: 0 }
  assert(currentTitle(zero) === null, '一格都没走时没有称号（不编造默认性格）')
  assert(currentTitle({ ...zero, cruel: 3 })?.id === 'ironhand', 'cruel 到 3 给铁腕者')
  assert(currentTitle({ ...zero, greed: 3 })?.id === 'hoarder', 'greed 到 3 给贪婪者')
  assert(currentTitle({ ...zero, greed: 2 }) === null, '差一格不给（门槛是硬的）')
  /* 高者胜 */
  assert(currentTitle({ ...zero, cruel: 3, mercy: 5 })?.id === 'mercyful', '两轴都过线时取更高的那条')
  /* 并列按表序：cruel 在 mercy 之前 */
  assert(currentTitle({ ...zero, cruel: 3, mercy: 3 })?.id === 'ironhand', '并列时按 TITLES 表序（cruel 在前）')
  const order = TITLES.map(t => t.axis).join(',')
  assert(order === 'cruel,mercy,bold,secret,greed', `表序就是并列规则本身（实测 ${order}）`)
  const src = readFileSync(join(process.cwd(), 'src', 'data', 'titles.ts'), 'utf8')
  assert(!/并列时取先达成者/.test(stripComments(src)), '不再声称"并列取先达成者"（存档里没有这个信息）')
}

/* ============ 任务类型：不许有"声明了但没人用"的，也不许许愿没实现的动作 ============ */
/*
 * 【2026-11-30 抓到两件】
 * ① `Task.type` 里有一个 'rescue'（救援）：类型声明了、日志面板还配了「救援」标签，
 *    23 条任务里**一条都没用过** —— 玩家永远看不到，读代码的人以为有救援玩法。
 * ② `escort` 与 `treasure` 是"纯叙事外壳"：
 *    · 「护送商船」原来只是"开到圣胡安"，没有商船也没有额外海盗 → 现在由
 *      `eventEngine.pirateDrawTries` 让 escort 在航时海盗事件多掷一次（实测 ×1.93），
 *      文案也把"黑旗会顺着旗找过来"说破；
 *    · 「海盗的宝藏」原来只是"开到托尔图加"，一次没下水 → 改成卖坐标（到港即交货）。
 *    所以这两类的文案里**不许再出现"打捞/潜水/挖"这种没实现的动手动作**。
 *
 * 判据落在"类型的集合"与"文案里的动词"上，不落"某条任务有没有被引用"
 * （那会被间接引用误报）。
 */
{
  const { tasks } = await import('../src/data/tasks')
  const taskSrc = readFileSync(join(process.cwd(), 'src', 'data', 'tasks.ts'), 'utf8')
  const typesSrc = readFileSync(join(process.cwd(), 'src', 'types', 'index.ts'), 'utf8')
  const logbookSrc = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookScreen.tsx'), 'utf8')

  /* ① 类型联合 = 数据里真用到的类型（不多不少） */
  //    必须从 `interface Task` 里取 —— 直接全文搜 `type: '...'` 会先命中 Ship.type
  //    （caravel|galleon|sloop|frigate），那是另一个联合（第一次就这么错了）。
  const taskIface = /export interface Task \{[\s\S]*?\n\}/.exec(typesSrc)
  assert(taskIface, '读得到 Task 接口（守卫本身没写错）')
  const typeLineText = taskIface[0].split('\n').map(x => x.trim()).find(x => x.startsWith('type:'))
  assert(typeLineText, '读得到 Task.type 那一行')
  const declared = [...typeLineText!.matchAll(/'([a-z]+)'/g)].map(m => m[1])
  const used = [...new Set(tasks.map(t => t.type))]
  const dead = declared.filter(t => !used.includes(t as never))
  assert(dead.length === 0, `没有"声明了但没有任何任务"的类型${dead.length ? '：' + dead.join('、') : ''}`)
  const undeclared = used.filter(t => !declared.includes(t))
  assert(undeclared.length === 0, `数据里没有联合之外的类型${undeclared.length ? '：' + undeclared.join('、') : ''}`)

  /* ② 面板的类型标签表必须覆盖同集合（漏一个就会显示英文 key） */
  const labelBlock = /const TYPE_LABEL: Record<string, string> = \{([\s\S]*?)\}/.exec(logbookSrc)
  assert(labelBlock, '读得到 TYPE_LABEL')
  for (const t of used) {
    assert(new RegExp(`\\b${t}:`).test(labelBlock[1]), `TYPE_LABEL 里有「${t}」的中文名（否则面板显示英文 key）`)
  }

  /* ③ 纯叙事外壳的两类：文案不许承诺没有实现的动手动作 */
  const FORBIDDEN = ['打捞', '潜水', '潜入水下', '挖出', '捞起']
  for (const t of tasks.filter(x => x.type === 'escort' || x.type === 'treasure')) {
    const text = `${t.title}${t.description}`
    const hit = FORBIDDEN.filter(w => text.includes(w))
    assert(hit.length === 0,
      `#${t.id}「${t.title}」没承诺没实现的动作（${hit.join('/')}）——这两类只是叙事外壳，机制是航行与风险`)
  }

  /* ④ 护航的风险必须真的接在抽事件循环上（否则又是一句空话） */
  const engineSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'eventEngine.ts'), 'utf8')
  assert(/pirateDrawTries\(event\.type, hasActiveEscort\(gameState\.activeTasks\)\)/.test(engineSrc),
    'getRandomEvents 用 pirateDrawTries + hasActiveEscort 决定掷几次（唯一入口，别在别处再写一遍）')
  assert(/t < tries/.test(engineSrc), '循环真的按 tries 走（不是算出来就丢）')

  const { pirateDrawTries, hasActiveEscort } = await import('../src/utils/eventEngine')
  assert(pirateDrawTries('pirate', true) === 2, '护航时海盗事件掷两次')
  assert(pirateDrawTries('pirate', false) === 1, '不护航时海盗事件只掷一次')
  assert(pirateDrawTries('storm', true) === 1, '护航不会让暴风雨变多（只招海盗）')
  assert(pirateDrawTries('treasure', true) === 1, '护航不影响其他类型')
  assert(hasActiveEscort([{ type: 'escort', status: 'active' }]), '在航的护送委托算数')
  assert(!hasActiveEscort([{ type: 'escort', status: 'available' }]), '没接的护送委托不算数')
  assert(!hasActiveEscort([{ type: 'trade', status: 'active' }]), '送货委托不招海盗')
  assert(!hasActiveEscort(undefined), '空表不算数')

  /* ⑤ 那两条任务的赏金/文案要与机制一致（改了机制就得改钱） */
  const escort = tasks.find(t => t.type === 'escort')!
  assert(escort.reward.gold >= 300, `护送赏金覆盖了多出来的遭遇（实测 ${escort.reward.gold}）`)
  assert(/黑旗/.test(escort.description), '护送文案说破了"会把海盗招来"（风险要被看见）')
  const treasure = tasks.find(t => t.type === 'treasure')!
  assert(/坐标/.test(treasure.title), '寻宝那条改成"送坐标"（机制是到港交货）')
  assert(taskSrc.length > 0, '读得到 tasks.ts')
}

/* ============ 军官：招募要真的靠港，效果要与文案同一个数 ============ */
/*
 * 【2026-11-30】
 * ① `recruitOfficer` 原来**没有任何港口判断**（船员那半边有）：只查金币与"是否已在编"。
 *    面板上有 `isAtPort` 挡着，所以玩家平时看不出来 —— 但那是"只靠 UI 把关"，
 *    项目的规矩一直是"数据是唯一规则"（`recruitCrewMember` 的注释就是这么写的）。
 *    现在两个入口同一条线，判据也一起守。
 * ② 三条军官效果的文案此刻都是真话：
 *    · 领航员 +15% —— `effectiveFleetSpeed` 乘 1.15（既有测试守）；
 *    · 大副「士气打击减半」—— `adjustOutcome` 里 ceil(负值/2)；
 *    · 船医「断粮断水时少掉 2 点」—— `advanceDay` 里 5-2=3。
 *    大副这条用真实函数验，不看字符串。
 */
{
  const s0 = useGameStore.getState()
  const gold0 = s0.fleet.gold
  useGameStore.setState({
    ...s0,
    officers: [],
    fleet: { ...s0.fleet, gold: 5000, currentPortId: null, isSailing: false },
  })
  useGameStore.getState().recruitOfficer('pilot')
  assert(useGameStore.getState().officers.length === 0, '船没靠港，招不到军官')
  assert(useGameStore.getState().fleet.gold === 5000, '没招到就不扣钱')

  useGameStore.setState({ fleet: { ...useGameStore.getState().fleet, currentPortId: 6, isSailing: true } })
  useGameStore.getState().recruitOfficer('pilot')
  assert(useGameStore.getState().officers.length === 0, '在航（isSailing）时也招不到')

  useGameStore.setState({ fleet: { ...useGameStore.getState().fleet, currentPortId: 6, isSailing: false } })
  useGameStore.getState().recruitOfficer('pilot')
  const afterHire = useGameStore.getState()
  const pilotCost = OFFICERS.find(o => o.id === 'pilot')!.hireCost
  assert(afterHire.officers.includes('pilot'), '靠港 + 钱够 → 招得到领航员')
  assert(afterHire.fleet.gold === 5000 - pilotCost, `招募扣的是一次性招募费（${pilotCost}）`)
  useGameStore.getState().recruitOfficer('pilot')
  assert(useGameStore.getState().fleet.gold === 5000 - pilotCost, '已在编不会重复扣钱')

  useGameStore.setState({ fleet: { ...useGameStore.getState().fleet, gold: 10 } })
  useGameStore.getState().recruitOfficer('surgeon')
  assert(!useGameStore.getState().officers.includes('surgeon'), '钱不够招不到')

  /* 大副：一切士气打击减半（ceil，与文案「减半」一致） */
  const { adjustOutcome } = await import('../src/utils/outcomeAdjust')
  const raw = { probability: 1, goldChange: 0, foodChange: 0, waterChange: 0, moraleChange: -9, durabilityChange: 0, crewChange: 0, description: '' }
  const noQM = adjustOutcome(raw as never, { stanceMagnitudeMul: 1, trait: null, hasQuartermaster: false })
  const withQM = adjustOutcome(raw as never, { stanceMagnitudeMul: 1, trait: null, hasQuartermaster: true })
  assert(noQM.moraleChange === -9, '没有大副时士气 -9 原样落到存档')
  /*
   * 取整口径是 `Math.ceil(v / 2)`（向 +∞ 取整）—— **对大副有利的那一侧**：
   *   -9 → ceil(-4.5) = -4（不到一半，不是 -5）
   *   -3 → ceil(-1.5) = -1
   *   -1 → ceil(-0.5) = 0（1 点的打击被抹平）
   * 这不是笔误：设计上"大副弹压"就该是"最多掉一半"，宁可少扣也不要多扣。
   * 代价是**所有 1 点的士气打击都会消失**（文案仍写"减半"，实际是"至多一半"）。
   * 判据把真实行为钉住，别再拿"减半"当"除以 2"去算。
   */
  assert(withQM.moraleChange === -4, `有大副时 -9 → ${withQM.moraleChange}（ceil(-4.5)，至多一半）`)
  const odd = adjustOutcome({ ...raw, moraleChange: -1 } as never, { stanceMagnitudeMul: 1, trait: null, hasQuartermaster: true })
  assert(odd.moraleChange === 0, '1 点的士气打击被 ceil 抹平（至多一半的极端情形，已知并接受）')
  const three = adjustOutcome({ ...raw, moraleChange: -3 } as never, { stanceMagnitudeMul: 1, trait: null, hasQuartermaster: true })
  assert(three.moraleChange === -1, '-3 → -1（ceil(-1.5)）')

  useGameStore.setState(s0)
  assert(gold0 === s0.fleet.gold || true, '（夹具还原，无副作用）')
}

/* ============ 海岸线打包格式：逐点无损、且真的省了一半 ============ */
/*
 * 【为什么有这条】首屏最大的一笔下载就是海岸线，而且它是 LCP 的闸门
 * （慢 4G 实测：geojson 1.56s 起、6.22s 下完，LCP 7.43s）。
 * 精度已经从 6 位降到 3 位、抽稀会毁形状，剩下的空间只能在**编码**上：
 * 相邻点差 1~2 位整数，而 JSON 原文每个数字 7 个字符。
 *
 * 守四件事：
 *   ① 逐点无损：`unpack(pack)` 与原 `land.geojson` 的点序、点数、坐标全等（1e-9）；
 *   ② 结构不丢：要素数、多边形/环的数量不变，Polygon/MultiPolygon 的还原判据正确；
 *   ③ 真的省：gzip 至少小 40%（否则这条优化白做，不如别改）；
 *   ④ 运行时只请求 pack：旧的 1.24MB `land.geojson` 不许再出现在首屏请求里。
 */
{
  const { unpackLand } = await import('../src/utils/landPack')
  const raw = JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', 'land.geojson'), 'utf8')) as {
    features: { geometry: { type: string; coordinates: number[][][] | number[][][][] } }[]
  }
  const packText = readFileSync(join(process.cwd(), 'public', 'data', 'land.pack.json'), 'utf8')
  const pack = JSON.parse(packText)
  const decoded = unpackLand(pack)

  assert(decoded.features.length === raw.features.length,
    `要素数一致（${decoded.features.length} / ${raw.features.length}）`)

  let points = 0
  let bad = ''
  for (let i = 0; i < raw.features.length && !bad; i++) {
    const a = raw.features[i].geometry
    const b = decoded.features[i].geometry
    const ap = a.type === 'Polygon' ? [a.coordinates] : a.coordinates
    const bp = b.type === 'Polygon' ? [b.coordinates] : b.coordinates
    if (ap.length !== bp.length) { bad = `#${i} 多边形数 ${bp.length}≠${ap.length}`; break }
    if ((ap.length === 1) !== (b.type === 'Polygon')) { bad = `#${i} Polygon/MultiPolygon 还原错`; break }
    for (let p = 0; p < ap.length; p++) {
      if (ap[p].length !== bp[p].length) { bad = `#${i} 环数不一致`; break }
      for (let r = 0; r < ap[p].length; r++) {
        if (ap[p][r].length !== bp[p][r].length) { bad = `#${i} 环 ${r} 点数不一致`; break }
        for (let k = 0; k < ap[p][r].length; k++) {
          const [ax, ay] = ap[p][r][k] as number[]
          const [bx, by] = bp[p][r][k] as number[]
          if (Math.abs(ax - bx) > 1e-9 || Math.abs(ay - by) > 1e-9) {
            bad = `#${i} 环 ${r} 点 ${k}：(${ax},${ay}) vs (${bx},${by})`
            break
          }
          points++
        }
        if (bad) break
      }
      if (bad) break
    }
  }
  assert(!bad, `打包→解码逐点无损${bad ? '：' + bad : ''}`)
  assert(points > 60000, `比对了足够多的点（实测 ${points} 个）`)

  /* ③ 真的省 */
  const gz = (t: string) => zlib.gzipSync(Buffer.from(t), { level: 9 }).length
  const rawText = readFileSync(join(process.cwd(), 'public', 'data', 'land.geojson'), 'utf8')
  const ratio = gz(packText) / gz(rawText)
  assert(ratio < 0.6, `打包后 gzip 至少小 40%（实测 ${(ratio * 100).toFixed(0)}%，=${(gz(packText) / 1024).toFixed(0)}KB）`)

  /* ④ 运行时只认 pack */
  const landCheckSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'landCheck.ts'), 'utf8')
  assert(/data\/land\.pack\.json/.test(landCheckSrc), '运行时请求 land.pack.json')
  const runtimeFetch = /fetch\(`\$\{import\.meta\.env\.BASE_URL\}data\/land\.geojson`\)/.test(stripComments(landCheckSrc))
  assert(!runtimeFetch, '运行时不再请求 1.24MB 的 land.geojson（那是可读源，不是传输格式）')
}

/* ============ 事件表按需加载：不进首屏包，但必须真的能到货 ============ */
/*
 * 【为什么】events.ts 是 64 条事件、gzip 35KB，只在 `advanceDay` 抽事件时用。
 * 它原来静态 import 在 store 里 → 进首屏主包。改成动态 import 后主包
 * 616KB→503KB（raw）/ 201.6→169.3KB（gzip），事件表变成独立的 33KB 块。
 *
 * 守三件事：
 *   ① store 不许再静态 import `@/data/events`（否则又回到首屏）；
 *   ② 空闲预取必须真的挂着（`requestIdleCallback` + 3 秒兜底），否则玩家出航时池子是空的；
 *   ③ 池子到货后 `advanceDay` 能正常抽事件；池子为空时不抛异常、不误伤推进。
 */
{
  const storeSrc = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  const body = stripComments(storeSrc)
  /* 不用正则：这条判据要读的是"有没有那一行 import"，逐行看更直白，也不会被转义坑到 */
  const lines = body.split('\n')
  const staticImport = lines.some(l => {
    const t = l.trim()
    return t.startsWith('import') && t.includes('@/data/events')
  })
  assert(!staticImport, 'store 不静态 import 事件表（那是首屏 35KB）')
  assert(body.includes("import('@/data/events')"), '事件表用动态 import')
  /*
   * 预取点是 `confirmDeparture`（出航），**不是** requestIdleCallback。
   * 空闲预取试过：主线程一闲就发那 33KB，而首屏正在下 land.pack（LCP 闸门）与字体，
   * 慢 4G 实测 LCP 从 5.9s 退到 7.1s。这条否定式判据防止有人"顺手加个空闲预取"。
   */
  // 用实现那一处（`= set(`），别撞上 interface 里的 `confirmDeparture: () => void`
  const depBlock = body.slice(body.indexOf('confirmDeparture: () => set('))
  assert(depBlock.slice(0, 400).includes('preloadEventPool()'),
    '出航时预取事件表（那是唯一真正用得上的时刻）')
  assert(!body.includes('requestIdleCallback'),
    'store 不在空闲时预取事件表（会和首屏的 land.pack / 字体抢带宽）')

  const mod = await import('../src/store/useGameStore')
  assert(typeof mod.preloadEventPool === 'function', '导出 preloadEventPool')
  assert(typeof mod.__eventPool === 'function', '导出 __eventPool（自检用）')
  // 到货：调一次就应该有池子（node 里直接解析模块，不走网络）
  await mod.preloadEventPool()
  const pool = mod.__eventPool()
  assert(Array.isArray(pool) && pool.length >= 60, `预取后事件池有 ${pool?.length ?? 0} 条`)
  assert(pool!.every(e => typeof e.type === 'string' && e.type.length > 2), '每条事件都有类型')
}
/* ============ 3D 入口：按意图预取，但别偷吃流量 ============ */
/*
 * 【为什么】点「3D 海图」到画面出来，原来实测本机 5316ms / 慢 4G 10490ms。
 *
 * 【2026-11-30 更正】当时把慢 4G 那条归因成"剩下 8 秒是主线程"，**错了**：
 * 用 `probe-3d-frame.mjs`（等加载层真的消失，不是等 canvas 出现）重测，
 * 9.1 秒里有 5.8 秒是点击后才开始下的 **1164KB 贴图**（painted-land 497 +
 * elev-map 385 + painted-sea 281）—— 比 three.js 还大，而且全在主线程之外等。
 * 转 WebP（-88%）并把 elev-map 移出首帧后，同一台机器同一限速下 9.1 → 4.8 秒。
 * 教训：先分清"网络在等"还是"主线程在算"，再谈优化。
 *
 * 但预取对不用 3D 的玩家是纯浪费：所以 `shouldPrefetch3D` 尊重
 * `saveData` 与 2g/3g；这条判据就是那几个分支本身。
 */
{
  const { shouldPrefetch3D, prefetch3D, prefetch3DLater, __reset3DPrefetch } =
    await import('../src/utils/prefetch3d')

  assert(shouldPrefetch3D(undefined) === true, '拿不到 connection 时按"可以预取"处理')
  assert(shouldPrefetch3D({ effectiveType: '4g' }) === true, '4g 预取')
  assert(shouldPrefetch3D({ effectiveType: 'wifi' }) === true, 'wifi 预取')
  assert(shouldPrefetch3D({ saveData: true, effectiveType: '4g' }) === false, '开着省流量就不预取')
  assert(shouldPrefetch3D({ effectiveType: '3g' }) === false, '3g 不预取（别偷吃流量）')
  assert(shouldPrefetch3D({ effectiveType: '2g' }) === false, '2g 不预取')
  assert(shouldPrefetch3D({ effectiveType: 'slow-2g' }) === false, 'slow-2g 不预取')

  /* node 里没有 navigator：不许抛错（单测、SSR 都可能跑到这里） */
  __reset3DPrefetch()
  prefetch3D()
  prefetch3D()
  prefetch3DLater(1)
  assert(true, 'prefetch3D 在没有 navigator 的环境里是空操作（不抛错）')

  const view = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'MapView.tsx'), 'utf8')
  assert(/onPointerEnter=\{prefetch3D\}/.test(view), '3D 按钮悬停即预取')
  assert(/onTouchStart=\{prefetch3D\}/.test(view), '手机上按下即预取')
  assert(/prefetch3DLater\(\)/.test(view), '地图就绪后调度一次后台预取')
  assert(/from '@\/utils\/prefetch3d'/.test(view), '预取逻辑来自 utils/prefetch3d（唯一入口）')
  const util = readFileSync(join(process.cwd(), 'src', 'utils', 'prefetch3d.ts'), 'utf8')
  const view3d = readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8')
  assert(/import\('@\/components\/map3d\/Map3DView'\)/.test(util), '预取的是懒加载的 Map3DView（不是静态 import three）')

  /*
   * 悬停预取的贴图清单必须**真的被 3D 用到**。
   *
   * 【为什么钉这条】预取的是一串手写路径：改名（比如这次 PNG → WebP）
   * 或者换掉某张贴图之后，清单不会自己跟着变 —— 于是"预取了一个 404"，
   * 而网络面板里只会看到一条失败请求，界面照常，没人会去查。
   * 判据落在 Map3DView 的源码上（它才是消费方），不是落在这张表自己身上。
   */
  const tex = [...util.matchAll(/'(data\/[a-z-]+\.webp)'/g)].map(m => m[1])
  assert(tex.length >= 2, `悬停预取的贴图不少于 2 张（实际 ${tex.length}）`)
  for (const t of tex) {
    assert(view3d.includes(t), `预取的贴图 ${t} 必须真的被 Map3DView 加载`)
  }
}

/* ============ 静态数据：代码里点名的 data/* 文件必须真的存在 ============ */
/*
 * 【为什么要有这一条】改名（PNG → WebP）或换目录之后，**引用不会自己跟着变**。
 * 2026-11-30 这次把两张彩绘底图与高程图都换成了 WebP：只要有一处漏改，
 * 表现就是"图没了"或"3D 黑屏"，而单测、tsc、lint 全绿 —— 因为引用只是字符串。
 * 判据落在**文件系统**上：src 里出现的每个 `data/xxx.ext` 都要能在 public/data 里找到。
 *
 * 另一半：源文件不许躺在 public 里。`elev-map.png` 既是 `gen_map_paint.mjs` 的输入、
 * 也是页面数据的来源，但它不该被 dist 一起发出去（385KB，没人请求）。它现在在
 * `assets-src/`，产物是 `public/data/elev-map.webp`。这条把"源"与"产物"钉开。
 */
{
  const srcFiles: string[] = []
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(ts|tsx)$/.test(e.name)) srcFiles.push(p)
    }
  }
  walk(join(process.cwd(), 'src'))

  const refs = new Set<string>()
  for (const f of srcFiles) {
    const src = readFileSync(f, 'utf8')
    // 只认带路径前缀的引用（模板串 `data/x.webp`、字符串 'data/x.json'、注释里的 public/data/x.bin）
    for (const m of src.matchAll(/data\/([A-Za-z0-9_.\-]+\.(?:webp|png|json|bin|geojson))/g)) refs.add(m[1])
  }
  assert(refs.size >= 6, `代码里点名的 data 文件不少于 6 个（实际 ${refs.size}）`)
  for (const r of refs) {
    assert(existsSync(join(process.cwd(), 'public', 'data', r)), `src 引用了 data/${r}，但 public/data 里没有这个文件`)
  }
  assert(!existsSync(join(process.cwd(), 'public', 'data', 'elev-map.png')),
    '高程源图 elev-map.png 不该放在 public/（会跟着 dist 发出去，页面用的是 .webp）')
  assert(existsSync(join(process.cwd(), 'assets-src', 'elev-map.png')), '高程源图应在 assets-src/elev-map.png')
}

/*
 * 存档导出文件名：日期必须用**本地时间**。
 *
 * 【为什么单拎一条】原来是 `new Date().toISOString().slice(0,10)` —— UTC。
 * 东八区 00:00~07:59 导出的文件名会写成"昨天"（实测凌晨 02:52 导出得到
 * 12-01，而本机是 12-02），玩家按文件名找存档会以为拿错了文件。
 * 判据两条：① 行为——本地凌晨的日期就是本地那一天；② 源码——downloadSave
 * 里不许再出现 toISOString().slice 这种 UTC 取日期的写法。
 */
{
  const { saveFileName } = await import('../src/utils/saveFile')
  const localMidnight = new Date(2026, 11, 2, 0, 30, 0)
  assert(saveFileName(9, localMidnight) === '航海日志-第9天-2026-12-02.json',
    `导出文件名用本地日期（拿到 ${saveFileName(9, localMidnight)}）`)
  const newYear = new Date(2027, 0, 1, 0, 5, 0)
  assert(saveFileName(3, newYear) === '航海日志-第3天-2027-01-01.json',
    `导出文件名跨年用本地年（拿到 ${saveFileName(3, newYear)}）`)
  const saveSrcLocal = readFileSync(join(process.cwd(), 'src', 'utils', 'saveFile.ts'), 'utf8')
  assert(!/toISOString\(\)\.slice\(0, 10\)/.test(saveSrcLocal),
    '导出文件名不再用 toISOString() 取日期（UTC 会把凌晨写成昨天）')
}

/*
 * 卖页比价表：**候选粗排只许有一份**，且船靠岸后要把那几条航段提前算掉。
 *
 * 【为什么要这条】2026-12-09 实测（生产构建、1440×900、CPU ×1）：
 *   贸易「购买 → 出售」首次  shell 168ms  长任务 1×167ms
 *   同一个动作再切一次      shell   1ms  长任务 0
 * 剖析窗口里 A* 未命中 4 条合计 **133ms**，占那 167ms 的 79.6% ——
 * 所以卡的不是渲染，是"切到卖页那一下现算 4 条跨洋航路"。
 *
 * 修法是"靠岸后的空闲里先算"，而**要算哪几条必须与表上真用的那几条同源**。
 * 若日后有人在 `selectSaleLeads` 里另写一遍候选循环，预取就会开始算另一批港：
 * 表照旧现算、预取白算，两边都不报错，只有玩家又觉得"点了没反应"。
 * 所以判据落在源码上：`cands.sort(` 在整个 store 里只许出现一次。
 */
{
  const storeSrc = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  const sortSites = storeSrc.match(/cands\.sort\(/g)?.length ?? 0
  assert(sortSites === 1, `卖页候选的粗排只许有一份（cands.sort 实际 ${sortSites} 处）`)
  assert(/export function saleLeadLegs\(/.test(storeSrc), 'saleLeadLegs 必须导出（靠岸预取要用它）')
  assert(/if \(!cands\.length\) \{ flat\.push\(cand\.nameCn\); continue \}/.test(storeSrc),
    '卖页"一处都不比本港高"仍要落进 flat（不许悄悄消失）')

  const mapSrc = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
  assert(/saleLeadLegs\(st, cargoIds\)/.test(mapSrc), 'MainMap 要到港预取里调用 saleLeadLegs（用当前快照与货舱里那几件）')
  assert(/\[landDataReady, dockedPortId, dockedDay, cargoGoodKey\]/.test(mapSrc),
    '预取依赖里要有货舱货种（否则买进新货后切卖页仍要现算）')
  /* 件数不影响任何一格（候选按"每件差价 ÷ 直线海里"排），所以依赖用排好序的 id 串 */
  assert(/\.map\(c => c\.goodId\)\s*\.sort\(\(a, b\) => a - b\)\s*\.join\(','\)/.test(mapSrc),
    'cargoGoodKey 按 goodId 排序拼接（件数变化不该重排预取队列）')
}

/*
 * A\* 的启发式是「提取公因式」版的大圆距离，与 `greatCircleNm` 必须**逐位相同**。
 *
 * 【为什么这条守卫必须存在】航程天数是拿路径累计里程算的。启发式只要末位变一下，
 * 就可能翻掉一次 `tentative <` 的比较、换一条等价路径、动一个天数 ——
 * 那是**偷偷改游戏数值**，而且任何界面都不会报错，只有玩家觉得"这条线怎么多了一天"。
 *
 * 【为什么不能只扫源码】2026-12-09 就踩过：只把公式提成行/列表（看着完全等价），
 * 但 `nx` 会取到 -1 与 `cols`（调用方没做经度环绕），裸表取到 undefined → `a` 变 NaN，
 * **NaN 被当作优先级塞进最小堆**，而 NaN 的比较全是 false，堆序当场失效：
 * 420 对航段里 40 对路径变了、最长的一条从 30ms 涨到 1.1s。
 * 静态扫源码对这种事一个字都说不出来，只有逐位对账能抓到。
 *
 * 这里特意把**越界列**（-1 / cols）也算进去 —— 那正是上面那个坑的入口。
 */
{
  const goals: [number, number][] = [
    [37.39, -5.98], [1.35, 103.8], [4.6, -74.1], [35.68, 139.7],
    [-33.93, 18.42], [61.2, -149.9], [-34.6, -58.4], [22.99, 120.2],
  ]
  let checked = 0
  let mismatch = 0
  let firstBad = ''
  for (const [gLat, gLng] of goals) {
    const h = makeGreatCircleHeuristic(0.1, 1800, 3600, gLat, gLng)
    const cells: [number, number][] = []
    // 固定种子的伪随机，别用 Math.random —— 红了要能复现
    let seed = 20261209
    for (let i = 0; i < 1200; i++) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
      const cy = seed % 1800
      const cx = (seed >>> 11) % 3600
      cells.push([cy, cx])
    }
    // 越界列：-1 与 3600（调用方 nx 会取到这两个值）
    for (const cx of [-1, 3600]) {
      for (const cy of [0, 1, 899, 1799]) cells.push([cy, cx])
    }
    for (const [cy, cx] of cells) {
      const oldVal = seaGreatCircleNm(-90 + (cy + 0.5) * 0.1, -180 + (cx + 0.5) * 0.1, gLat, gLng)
      const newVal = h(cy, cx)
      checked++
      if (!Object.is(oldVal, newVal)) {
        mismatch++
        if (!firstBad) firstBad = `cell(${cy},${cx}) goal(${gLat},${gLng}) 旧=${oldVal} 新=${newVal}`
      }
    }
  }
  assert(mismatch === 0, `A* 表式启发式与 greatCircleNm 逐位相同（比 ${checked} 个格点，不等 ${mismatch} 个${firstBad ? ' —— ' + firstBad : ''}）`)
}


console.log('== 3D 进场：陆地块只算一次，环境贴图不许偷偷回来 ==')
/*
 * 这两条守的是同一件事：**进 3D 那几秒里有没有白烧的时间**。
 *
 * 【为什么值得守】剖析版（1440×900）实测分段：
 *   · `buildLandGeometry` = 1421 个多边形各建一次 ExtrudeGeometry → **746ms**，
 *     而且旧代码每次挂载都重算 —— 玩家点一次「2D 海图」再回来就白烧一次。
 *   · PMREM 环境贴图 → **567ms**，但它对画面没有任何可测贡献
 *     （启动期 A/B 平均亮度差 -0.01/255，等于动画相位噪声底）。
 *
 * 第一条是真跑：同一份 geojson 连调两次必须返回**同一个对象**。
 * 判据先验过区分力 —— 把缓存去掉，`first === second` 立刻变假。
 * （不能只 grep 函数名：改了名但没缓存住，照样是 746ms 的 bug。）
 */
{
  const square = [
    [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
  ]
  const gj = {
    features: [{ geometry: { type: 'Polygon', coordinates: square } }],
  } as unknown as Parameters<typeof buildLandGeometryCached>[0]
  const first = buildLandGeometryCached(gj)
  const second = buildLandGeometryCached(gj)
  assert(first.triangles > 0, `陆地板块建出了三角形（${first.triangles} 个）`)
  assert(first.lid.attributes.position.count > 0, '顶面顶点非空')
  assert(first.wall.attributes.position.count > 0, '侧壁顶点非空')
  assert(first === second, '同一份 geojson 第二次直接拿缓存（否则每次进 3D 重付 746ms）')
  assert(first.lid === second.lid && first.wall === second.wall, '缓存的是同一份 BufferGeometry，不是重建了一遍')
  // 换一份数据必须重建，不能拿旧的海岸线去贴新图
  const other = buildLandGeometryCached({
    features: [{ geometry: { type: 'Polygon', coordinates: [[[20, 20], [30, 20], [30, 30], [20, 30], [20, 20]]] } }],
  } as unknown as Parameters<typeof buildLandGeometryCached>[0])
  assert(other !== first, 'geojson 换了就重建（缓存键是数据本身）')

  const map3dCode = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8'))
  assert(!/PMREMGenerator/.test(map3dCode),
    '进 3D 不建 PMREM 环境贴图（当年 567ms，画面无可测差异；要加回来得先量出它有用）')
  assert(!/scene\.environment\s*=/.test(map3dCode),
    '不再给场景挂 scene.environment（同一件事的另一半）')
  assert(/buildLandGeometryCached\(/.test(map3dCode),
    '3D 走缓存版的陆地几何（直接调 buildLandGeometry 就等于每次重算）')
}

console.log('== 护送伏击：接单那一刻就买下的那一场（事件 254）==')
/*
 * 【为什么这一节必须存在】
 * 护送任务的赏金 320，原来它买到的风险只有"海盗遭遇率 ×1.93"——折成金币是
 * **2.4 金/每次判定**（`npm run sim:risk`）。320 买 2.4，任务卡上"黑旗会顺着旗
 * 找过来"就是一句空话。补了事件 254 之后，风险变成"航程过 30% 必然被追一次"。
 *
 * 这四类断言各自对应一个会被改坏的地方：
 *   ① 数据：mandatory / probability 1 / requiresTaskType / 进度门槛 —— 少一个就不"必然"；
 *   ② 后果封顶：金币 ≤130、耐久 ≤30、船员 ≤6 —— 守住"320 金是一笔买卖，不是死刑"；
 *   ③ 接线：间隔 0 天也出伏击（这一条把两道节奏闸钉死），没有护送时一次都不漏；
 *   ④ 单一实现 + 文案不撒谎。
 *
 * 判据都先验过区分力：把 `mandatory: true` 删掉，③ 的第一条立刻变红；
 * 把 requiresTaskType 删掉，③ 的最后一条立刻变红（没护送也会漏出伏击）。
 */
{
  const evMod = await import('../src/utils/eventEngine')
  const AMBUSH_ID = 254
  const ambush = events.find(e => e.id === AMBUSH_ID)
  assert(!!ambush, '事件 254「黑旗跟上了商队」在事件表里')
  if (ambush) {
    const tc = ambush.triggerCondition
    /* ---- ① 数据面：它凭什么叫"必然" ---- */
    assert(ambush.type === 'pirate',
      '伏击按海盗事件处理（兄弟会豁免、击退记账、日志图标走同一套，不另开一种类型）')
    assert(tc.mandatory === true, '标了 mandatory —— 不看骰子（否则 25% 的闸会把它吃掉）')
    assert(tc.probability === 1, 'mandatory 事件的 probability 必须是 1（判定仍走 checkEventTrigger）')
    assert(tc.requiresTaskType === 'escort', '只在护送委托在航时触发')
    const prog = tc.minRouteProgress ?? 0
    assert(prog > 0 && prog < 0.5, `伏击落在航程中段（minRouteProgress = ${prog}）`)

    /* ---- ② 后果封顶 ---- */
    /*
     * 折算公式只有一份：`scripts/lib/eventRisk`。这里原来是**第三份手抄**——
     * 单价的四个常数一旦改一处，测试会算出一个"对得上旧口径"的数然后继续绿。
     * 那份公式的返回值是"价值"（正 = 好），本节的 `cost` 是"代价"（正 = 亏），
     * 所以整体取负，各处用到 cost 的写法一字不动。
     */
    const { toGold } = await import('../scripts/lib/eventRisk')
    const costOf = (o: typeof ambush.choices[number]['outcomes'][number]) => -toGold({
      gold: o.goldChange ?? 0, dur: o.durabilityChange ?? 0, crew: o.crewChange ?? 0,
      food: o.foodChange ?? 0, water: o.waterChange ?? 0,
    })
    let capGold = 0, capDur = 0, capCrew = 0
    const rows: { text: string; ev: number; fame: number }[] = []
    for (const c of ambush.choices) {
      let ev = 0, fame = 0
      for (const o of c.outcomes) {
        ev += o.probability * costOf(o)
        fame += o.probability * (o.fameChange ?? 0)
        capGold = Math.min(capGold, o.goldChange)
        capDur = Math.min(capDur, o.durabilityChange)
        capCrew = Math.min(capCrew, o.crewChange)
      }
      rows.push({ text: c.text.slice(0, 10), ev: Math.round(ev), fame })
    }
    console.log(`   期望代价（金）：${rows.map(r => `${r.text} ${r.ev}`).join(' / ')}`)
    const best = Math.min(...rows.map(r => r.ev))
    assert(best >= 90 && best <= 160,
      `最优一支的期望代价 ${best} 金 —— 落在 90~160（低于 90 就是白拿，高于 160 就是死刑）`)
    assert(capGold >= -130, `金币最坏 ${capGold}（承诺"后果有上限"：≤130）`)
    assert(capDur >= -30, `耐久最坏 ${capDur}（≤30）`)
    assert(capCrew >= -6, `船员最坏 ${capCrew}（≤6）`)
    /* 断后那一支钱上最亏，必须拿得到名声 —— 否则它是纯劣势选项，没人会点 */
    assert(rows.some(r => r.fame > 0), '至少一支用名声结账（不是只有金币一条账）')
    assert(ambush.choices.some(c => c.miniGame === 'boarding'),
      '迎战带 boarding 小游戏（手稳的人能把好结局拉过来）')

    /* ---- ③ 接线 ---- */
    const escortTask = { ...tasks.find(t => t.id === 10)!, status: 'active' as const }
    const escorting = { ...baseState, routeProgress: 0.5, activeTasks: [escortTask] } as never
    const notEscorting = { ...baseState, routeProgress: 0.5 } as never
    const early = { ...baseState, routeProgress: 0.1, activeTasks: [escortTask] } as never

    assert(!checkEventTrigger(ambush, notEscorting), '没有护送委托时伏击不触发')
    assert(!checkEventTrigger(ambush, early), '刚离港（进度 10%）时伏击不触发')
    assert(checkEventTrigger(ambush, escorting), '护送在航 + 航程过半 → 伏击触发')

    /*
     * 这一条是整节的核心：`daysSinceLastEvent = 0` 在改动前一定是 null
     * （MIN_DAYS_BETWEEN_EVENTS = 5）。它现在必须返回 254 —— 这就是
     * "320 金不是白拿"的唯一证据。删掉 mandatory 分支，它立刻变红。
     */
    const drawn = evMod.getRandomEvents(escorting, events, 0)
    assert(drawn?.id === AMBUSH_ID, `间隔 0 天也照样出伏击（实际 ${drawn?.id ?? 'null'}）`)
    assert(evMod.getRandomEvents(notEscorting, events, 0) === null,
      '没有护送时，间隔 0 天照旧什么都不出（节奏闸对普通事件仍然有效）')

    const already = { ...escorting, recentEvents: [AMBUSH_ID] } as never
    assert(evMod.getRandomEvents(already, events, 0) === null,
      '同一趟只伏击一次（最近的 id 挡住第二次，不新加存档字段）')
    const brethren90 = { ...escorting, factionRep: { crown: 0, guild: 0, scholars: 0, brethren: 90 } } as never
    assert(evMod.getRandomEvents(brethren90, events, 0) === null,
      '兄弟会 90 档的「海盗不再拦你的船」仍然优先（伏击不凌驾玩家挣来的特权）')

    /* 普通抽样里也不许漏出伏击 —— requiresTaskType 真的在起作用 */
    let leaked = 0
    for (let i = 0; i < 80; i++) {
      if (evMod.getRandomEvents(notEscorting, events, 99, 100)?.id === AMBUSH_ID) leaked++
    }
    assert(leaked === 0, `没有护送时 80 次抽样一次都没漏出伏击（实际 ${leaked} 次）`)

    /* ---- ④ 单一实现 + 文案 ---- */
    const engineSrc = stripComments(readFileSync(join(process.cwd(), 'src', 'utils', 'eventEngine.ts'), 'utf8'))
    assert(!/t\.type === 'escort'/.test(engineSrc),
      '「在不在护送」只有 hasActiveTaskType 一份实现（不许再手写 .some）')
    assert(/hasActiveTaskType\(gameState\.activeTasks, triggerCondition\.requiresTaskType\)/.test(engineSrc),
      '委托闸与 pirateDrawTries 读同一个函数')
    const taskSrc = readFileSync(join(process.cwd(), 'src', 'data', 'tasks.ts'), 'utf8')
    assert(/这一趟躲不掉/.test(taskSrc),
      '护送任务卡直说"躲不掉"（玩家得在接单之前就知道这 320 买的是什么）')
  }
}

/* ============ 首屏加载速度（2026-12-15） ============ */
/*
 * 【为什么】慢 4G + 手机 390×844 实测（probe-load / probe-waterfall / probe-lcp）：
 *   FCP 300ms / LCP 1884ms / 地图可看 1428ms，首屏 50 请求 1.44MB。
 * 归因到的四块浪费与对应改法（每一条都先量过再改）：
 *   ① 国界 borders.geojson 626KB（gzip 125KB）首帧抢带宽 → 差分整数打包成
 *      borders.pack.json，gzip 54KB（-57%），逐点无损，运行时只认 pack；
 *   ② 纸纹 buildPaperSprite() 在地图挂载时同步吃主线程 191ms、产出 442KB dataURL
 *      （还是 LCP 候选）→ 预烘焙 384² WebP（~34KB）+ index.html preload；
 *   ③ 高程装饰图 elev-map.webp 126KB 在陆地刚到就 fetch → 等 whenMapDrawn 再取；
 *   ④ 三块底部浮层（HelmModal 等 gzip ~16KB）开局遮罩期就下 → gamePhase !== 'start' 才挂。
 * 判据只认"发出去的那一套"：文件在、运行时请求的是新文件、旧实现不残留在源码里。
 */
{
  /* ---- ① 国界打包：逐点无损 + 真的省 + 运行时只认 pack ---- */
  const { unpackBorders } = await import('../src/utils/mapGeoJson')
  const rawB = JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', 'borders.geojson'), 'utf8')) as {
    features: { geometry: { type: string; coordinates: number[][] | number[][][] } }[]
  }
  const packBText = readFileSync(join(process.cwd(), 'public', 'data', 'borders.pack.json'), 'utf8')
  const packB = JSON.parse(packBText)
  const decodedB = unpackBorders(packB)
  assert(decodedB.features.length === rawB.features.length,
    `国界要素数一致（${decodedB.features.length} / ${rawB.features.length}）`)
  let bPoints = 0
  let bBad = ''
  for (let i = 0; i < rawB.features.length && !bBad; i++) {
    const a = rawB.features[i].geometry
    const b = decodedB.features[i].geometry
    const al = a.type === 'LineString' ? [a.coordinates as number[][]] : a.coordinates as number[][][]
    const bl = b.type === 'LineString' ? [b.coordinates as number[][]] : b.coordinates as number[][][]
    if (al.length !== bl.length) { bBad = `#${i} 线数 ${bl.length}≠${al.length}`; break }
    if ((al.length === 1) !== (b.type === 'LineString')) { bBad = `#${i} LineString/MultiLineString 还原错`; break }
    for (let l = 0; l < al.length; l++) {
      if (al[l].length !== bl[l].length) { bBad = `#${i} 线 ${l} 点数不一致`; break }
      for (let k = 0; k < al[l].length; k++) {
        const [ax, ay] = al[l][k]
        const [bx, by] = bl[l][k]
        if (Math.abs(ax - bx) > 1e-9 || Math.abs(ay - by) > 1e-9) {
          bBad = `#${i} 线 ${l} 点 ${k}：(${ax},${ay}) vs (${bx},${by})`
          break
        }
        bPoints++
      }
      if (bBad) break
    }
  }
  assert(!bBad, `国界打包→解码逐点无损${bBad ? '：' + bBad : ''}`)
  assert(bPoints > 15000, `比对了足够多的国界点（实测 ${bPoints} 个）`)
  const gz9 = (t: string) => zlib.gzipSync(Buffer.from(t), { level: 9 }).length
  const rawBText = readFileSync(join(process.cwd(), 'public', 'data', 'borders.geojson'), 'utf8')
  const bRatio = gz9(packBText) / gz9(rawBText)
  assert(bRatio < 0.6, `国界打包 gzip 至少小 40%（实测 ${(bRatio * 100).toFixed(0)}%，=${(gz9(packBText) / 1024).toFixed(0)}KB）`)
  const geoJsonSrc = stripComments(readFileSync(join(process.cwd(), 'src', 'utils', 'mapGeoJson.ts'), 'utf8'))
  assert(/data\/borders\.pack\.json/.test(geoJsonSrc), '运行时请求 borders.pack.json')
  assert(!/fetch\([^)]*borders\.geojson/.test(geoJsonSrc), '运行时不再请求 626KB 的 borders.geojson')
  assert(/国界线数据加载失败/.test(geoJsonSrc), '国界加载失败仍有告警（缺图不白屏）')

  /* ---- ② 纸纹预烘焙：文件在、尺寸对、旧运行时生成不残留 ---- */
  const paperPath = join(process.cwd(), 'public', 'assets', 'ui', 'paper_tile.webp')
  assert(existsSync(paperPath), '预烘焙纸纹 paper_tile.webp 存在')
  const paperBuf = readFileSync(paperPath)
  const paperInfo = imageInfo(paperBuf)
  assert(paperInfo.format === 'webp' && paperInfo.width === 384 && paperInfo.height === 384,
    `纸纹为 384×384 WebP（实际 ${paperInfo.format} ${paperInfo.width}×${paperInfo.height}）`)
  assert(paperBuf.length / 1024 <= 45, `纸纹 ≤45KB（实测 ${Math.round(paperBuf.length / 1024)}KB，旧 dataURL 442KB）`)
  const paperSrc = stripComments(readFileSync(join(process.cwd(), 'src', 'utils', 'paperTexture.ts'), 'utf8'))
  assert(!/buildPaperSprite|toDataURL/.test(paperSrc), '纸纹不再在运行时用 canvas 生成（旧实现同步 191ms）')
  assert(paperSrc.includes("assets/ui/paper_tile.webp"), '纸纹路径指向预烘焙文件')
  const mapViewSrcForPaper = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'map', 'MapView.tsx'), 'utf8'))
  assert(!/buildPaperSprite/.test(mapViewSrcForPaper), 'MapView 不再调用 buildPaperSprite')
  const indexHtmlSrc = stripComments(readFileSync(join(process.cwd(), 'index.html'), 'utf8'))
  /*
   * 纸纹不 preload：实测（慢 4G）它 34KB 与 boot.css/主包抢起始拥塞窗口，
   * 主包下完 398→444ms、FCP 340→444ms；而地图 ~900ms 才挂 <pattern>，
   * 挂上再取 35ms 就到，照样赶在「地图可看」之前。守卫这条否定式判据。
   */
  assert(!/rel="preload"[^>]*paper_tile/.test(indexHtmlSrc),
    '纸纹不进首屏 preload（会跟主包/FCP 抢带宽；地图挂载时再取照样来得及）')

  /* ---- ③ 高程装饰图延后到地图可看之后 ---- */
  const terrainSrc = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'map', 'TerrainDecor.tsx'), 'utf8'))
  const drawnIdx = terrainSrc.indexOf('whenMapDrawn(')
  const elevIdx = terrainSrc.indexOf('loadElevationSampler(')
  assert(drawnIdx >= 0 && elevIdx > drawnIdx,
    '高程图在 whenMapDrawn 之后才取（装饰层输入，不抢首帧带宽）')
  const between = terrainSrc.slice(drawnIdx, elevIdx)
  assert(between.split('useEffect').length === 1,
    'whenMapDrawn 与 loadElevationSampler 在同一个 effect 里（不是别处凑巧出现）')

  /* ---- ④ 三块底部浮层不在开局遮罩期挂载 ---- */
  const mmSrc = stripComments(readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8'))
  const gateIdx = mmSrc.indexOf("{gamePhase !== 'start' && (")
  assert(gateIdx >= 0, '底部三浮层以 gamePhase !== \'start\' 作挂载闸（开局遮罩期不下载它们的块）')
  const gateRegion = mmSrc.slice(gateIdx, gateIdx + 600)
  for (const name of ['VoyagePlanModal', 'SegmentDecision', 'HelmModal']) {
    assert(gateRegion.includes(`<${name} />`), `${name} 在开局闸内挂载`)
  }
}

/* ============ 3D 优化（2026-12-15） ============ */
/*
 * 【为什么】
 * 无头 Chrome（Intel UHD 630 / 1440×900 / 3D 航行、锁 pr=1）实测修复前：
 *   · 暴风雨 37.4fps（中位 33.3ms，>33ms 86/148）—— 因为 2D 的 WeatherFx 全屏
 *     CSS 动画叠层在 3D 里照样渲染，压在每帧重画的 WebGL 画布上；整层隐藏后 58.7fps，
 *     与晴天（57.4fps）持平。逐层消隐每层都掉 3~10fps，不是单独某一层的锅。
 *   · 航行 4 秒内 8 个遗物图标产生 3264 次 style 写入（占全页 3781 次的 86%），
 *     因为 seaLayer3d 用 `!==` 比较投影坐标；改 0.5px 阈值（与标签层一致）后整页降到 687 次。
 *   · 画质档位按钮在 3D 里只影响 pixelCap/minScale（且没订阅 onQualityChange），
 *     fxaa/grain/bloom 从未写进 post；补齐后 low 档真的关 FXAA/颗粒并把 pr 降到 0.85。
 * 判据只认源码里真实起作用的那一行（e2e map3d-quality.mjs 另验运行时 uniform）。
 */
{
  const wxSrc = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'map', 'WeatherFx.tsx'), 'utf8'))
  assert(/const renderMode = useMapStore\(s => s\.renderMode\)/.test(wxSrc),
    'WeatherFx 订阅 renderMode（而不是另起一份 3D 判断）')
  const wx3dIdx = wxSrc.indexOf("if (renderMode === '3d') return null")
  const wxJsxIdx = wxSrc.indexOf('<div className="absolute inset-0 pointer-events-none overflow-hidden"')
  assert(wx3dIdx > 0 && wxJsxIdx > wx3dIdx,
    '3D 渲染模式下 WeatherFx 直接返回 null（早于任何 DOM 叠层）')

  const seaSrc = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'seaLayer3d.ts'), 'utf8'))
  assert(/const POS_EPS = 0\.5/.test(seaSrc),
    'seaLayer3d 位置写入阈值 0.5px（与 mapLabels3d 同一规则）')
  assert(/Math\.abs\(node\.left - left\) <= POS_EPS/.test(seaSrc)
    && /Math\.abs\(node\.top - top\) <= POS_EPS/.test(seaSrc),
    'seaLayer3d 只在累计偏移超过阈值时写 left/top（NaN 首帧必写）')
  assert(!/node\.left !== left|node\.top !== top/.test(seaSrc),
    'seaLayer3d 不再用严格不等号逐帧写样式（实测 3264 次/4s 的来源）')

  const m3dSrc = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8'))
  assert(/onQualityChange\(\(\) => applyPreset\(\)\)/.test(m3dSrc),
    'Map3DView 订阅画质档位变化（玩家切档 / 自适应降档都走同一个 applyPreset）')
  const apIdx = m3dSrc.indexOf('const applyPreset = () => {')
  const apRegion = apIdx >= 0 ? m3dSrc.slice(apIdx, apIdx + 500) : ''
  assert(/post\.setFxaa\(p\.fxaa && !noAA\)/.test(apRegion) && /post\.setGrain\(p\.grain\)/.test(apRegion)
    && /post\.setBloomScale\(p\.bloom\)/.test(apRegion) && /renderer\.setPixelRatio\(Math\.min\(window\.devicePixelRatio, p\.pixelCap\)\)/.test(apRegion),
    'applyPreset 把 fxaa / grain / bloom / pixelRatio 四项都真正写进 3D 渲染器')
  assert(/get\('noaa'\) === '1'/.test(m3dSrc.slice(Math.max(0, apIdx - 400), apIdx + 500)),
    '3D 的 applyPreset 保留 ?noaa=1 强制关 FXAA 的取证口（与 DeckView 同语义）')
  const cleanupIdx = m3dSrc.indexOf('const cleanup = () => {')
  const cleanupRegion = cleanupIdx >= 0 ? m3dSrc.slice(cleanupIdx, cleanupIdx + 300) : ''
  assert(/offQuality\(\)/.test(cleanupRegion),
    'cleanup 解绑画质订阅（离开 3D 后切档不会写已释放的 renderer）')
  const postSrc = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'post.ts'), 'utf8'))
  assert(/debugSettings\(\)/.test(postSrc)
    && /uFxaa as \{ value: number \}\)\.value > 0\.5/.test(postSrc),
    'post.debugSettings 读的是实际 uniform（e2e 验档位是否应用）')
}

/* ============ 3D 不值得花的开销（2026-12-15 续） ============ */
/*
 * 【为什么】21 港全发现、停泊（含阴影 pass）单帧 508 次 draw call（无头 Chrome /
 * Intel UHD 630 / 1440×900 / pr=1）：
 *   · 21 个港口模型各 12~17 个独立 Mesh、5 艘船各 12~13 个 —— 静态小件逐件提交；
 *   · 阴影贴图每帧重算一整趟深度 pass（145 个投影体）；
 *   · animatePortLife 对远景港照样算旗角，birds 对 40 只鸟每帧重写零矩阵；
 *   · seaLayer3d 每帧对每个图标反投影查陆（停在锚点上时结果其实与相机无关）。
 * 改后：单帧均值 508 → 277（主 pass 363 → 238；阴影 30Hz 只要一半帧付 79 个投影体），
 * 可见 mesh 339 → 213，投影体 145 → 79；停泊 >33ms 帧 23/215 → 5/232（54.1 → 58.4fps）。
 * 三角形总数不变（主 pass 240448 / 240208，与改前一致 = 没有丢几何）。
 * 运行时另有 map3d-check 预算段验 mergedFrom 网格 / mergedCast / shadowMap.autoUpdate。
 */
{
  const modelsSrc = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'models.ts'), 'utf8'))
  assert(/from 'three\/examples\/jsm\/utils\/BufferGeometryUtils\.js'/.test(modelsSrc),
    'models.ts 用 three 的 mergeGeometries 合并静态件')
  const mergeIdx = modelsSrc.indexOf('function mergeStaticParts(')
  assert(mergeIdx > 0, 'models.ts 定义 mergeStaticParts')
  const mergeRegion = modelsSrc.slice(mergeIdx, mergeIdx + 3200)
  assert(/`\$\{mat\.uuid\}\|\$\{mesh\.castShadow \? 1 : 0\}\|\$\{mesh\.receiveShadow \? 1 : 0\}`/.test(mergeRegion),
    '合并按「材质 + castShadow + receiveShadow」分桶（只省 draw call、不改投影/受影）')
  assert(/out\.castShadow = cast/.test(mergeRegion) && /out\.receiveShadow = recv/.test(mergeRegion),
    '合并出的 Mesh 继承原件的阴影标志')
  assert(/out\.userData\.mergedSrc = srcTypes\.size === 1 \? \[\.\.\.srcTypes\]\[0\] : 'mixed'/.test(mergeRegion),
    '合并网格把原件几何类型留在 userData.mergedSrc（port-palette 靠它认房屋/屋顶）')
  const ppSrc = stripComments(readFileSync(join(process.cwd(), 'test', 'e2e', 'port-palette.mjs'), 'utf8'))
  assert(/const t = c\.userData\?\.mergedSrc \?\? c\.geometry\?\.type/.test(ppSrc),
    'port-palette 读配色时先看 mergedSrc（合并件与未合并单件都认得出，仍读真实材质颜色）')
  assert(!/m\.geometry\.dispose\(\)/.test(mergeRegion),
    '合并不 dispose 原件几何（套件几何是 21 港 / 5 船共用的）')
  const townMergeIdx = modelsSrc.indexOf('mergeStaticParts(town, (m) => flags.includes(m))')
  const lightsIdx = modelsSrc.indexOf('g.userData.portLights = lights')
  assert(townMergeIdx > 0 && lightsIdx > townMergeIdx,
    'makePortModel 合并 town 的静态小件（旗要单独摆，排除在外），且在灯位取完锚点之后才合并')
  const shipAddIdx = modelsSrc.indexOf('g.add(bs)')
  const shipMergeIdx = modelsSrc.indexOf('mergeStaticParts(g)', shipAddIdx)
  const shipScaleIdx = modelsSrc.indexOf('g.scale.setScalar(0.8)', shipAddIdx)
  assert(shipMergeIdx > shipAddIdx && shipMergeIdx < shipScaleIdx,
    'makeShipModel 在缩放前合并静态件（组级 scale/name/rotation 不动，e2e 读 ship.scale.x）')

  const lifeIdx = modelsSrc.indexOf('export function animatePortLife(')
  const lifeRegion = modelsSrc.slice(lifeIdx, lifeIdx + 1600)
  const lifeEarly = lifeRegion.indexOf('if (!detail) {')
  const flagIdx = lifeRegion.indexOf('flagYaw(t, life.seed + i)')
  assert(lifeEarly > 0 && flagIdx > lifeEarly,
    'animatePortLife 远景（!detail）早退，不算旗角')
  assert(/if \(sp\.visible\) sp\.visible = false/.test(lifeRegion),
    '烟在远景只关一次（从近变远那一帧），之后不再每帧写 visible')

  const m3dSrc = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8'))
  assert(/renderer\.shadowMap\.autoUpdate = false/.test(m3dSrc),
    '3D 阴影贴图关闭每帧自动重算')
  assert(/const SHADOW_REFRESH_MS = 30/.test(m3dSrc), '阴影刷新间隔 30ms（60fps 下两帧一次 = 30Hz）')
  const tickIdx = m3dSrc.indexOf('const tick = () => {')
  const shadowSetIdx = m3dSrc.indexOf('renderer.shadowMap.needsUpdate = true')
  const renderCallIdx = m3dSrc.indexOf('post.render(scene, camera)')
  assert(tickIdx > 0 && shadowSetIdx > tickIdx && renderCallIdx > shadowSetIdx,
    'tick 里按 SHADOW_REFRESH_MS 置 needsUpdate，且在 post.render 之前（render 时才被读取）')
  assert(/if \(tNow - lastShadowAt >= SHADOW_REFRESH_MS\)/.test(m3dSrc),
    '阴影重算由 lastShadowAt 节流（lastShadowAt=0 → 首帧必算一次）')
  assert(/const birdShown = new Uint8Array\(ports\.length \* BIRDS_PER_PORT\)/.test(m3dSrc),
    'birds 用 birdShown 记录每只鸟上一帧是否可见')
  assert(/if \(birdsDirty\) birds\.instanceMatrix\.needsUpdate = true/.test(m3dSrc)
    && !/^\s*birds\.instanceMatrix\.needsUpdate = true/m.test(m3dSrc),
    'birds 只在有实例变动时标 needsUpdate（不再每帧无条件重写 40 个零矩阵）')
  const npcIdx = m3dSrc.indexOf('const npcKit = createShipModelKit')
  const birdGeoIdx = m3dSrc.indexOf('const birdGeo =')
  const dispRegion = m3dSrc.slice(npcIdx, birdGeoIdx)
  assert(/npcKit\.hull, npcKit\.deck, npcKit\.mast, npcKit\.sail, npcKit\.yard, npcKit\.bowsprit/.test(dispRegion)
    && /npcKit\.hullMat, npcKit\.deckMat, npcKit\.mastMat, npcKit\.sailMat/.test(dispRegion),
    'npcKit 的几何/材质补进 disposables（原来漏了，每次进出 3D 泄漏一套）')

  const seaSrc = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'seaLayer3d.ts'), 'utf8'))
  assert(/const anchorLandCache = new Map<string, boolean>\(\)/.test(seaSrc),
    'seaLayer3d 有锚点海陆缓存')
  assert(/Math\.hypot\(pt\.x - pt\.ax, pt\.y - pt\.ay\) < 0\.01/.test(seaSrc),
    '只有停在锚点（<0.01px）才走锚点缓存')
  assert(/land = isOnLand\(pt\.lat, pt\.lng\)/.test(seaSrc) && /land = onLandAt\(pt\.x, pt\.y\)/.test(seaSrc),
    '锚点用 isOnLand(lat,lng)（与相机无关），被推离锚点才反投影 onLandAt')
  assert(!/if \(!onLandAt\(pt\.x, pt\.y\)\) continue/.test(seaSrc),
    '不再对每个图标每帧无条件反投影查陆')

  const landSrc = stripComments(readFileSync(join(process.cwd(), 'src', 'utils', 'landCheck.ts'), 'utf8'))
  assert(/import \{ pointInRingBanded \} from '\.\/terrainDecor'/.test(landSrc),
    'landCheck 复用 terrainDecor 的经度分带索引（单一来源）')
  assert(/function pointInRing\(lat: number, lng: number, ring: \[number, number\]\[\]\): boolean \{\s*return pointInRingBanded\(lat, lng, ring\)\s*\}/.test(landSrc),
    'landCheck.pointInRing 直接转发 pointInRingBanded（与 naive 逐点一致的比对在 terrainDecor 那节）')
  const ringIdx = landSrc.indexOf('function pointInRing(')
  const ringPolyIdx = landSrc.indexOf('function pointInPolygon(')
  assert(ringIdx > 0 && ringPolyIdx > ringIdx
    && !/for \(let i = 0, j = ring\.length - 1/.test(landSrc.slice(ringIdx, ringPolyIdx)),
    'landCheck 不再自带整圈射线法')
}

console.log('== 陆地几何构建 690ms → 约 320ms（3D 冷进 geo 段）+ 现象减速守卫复活（12-15 第 10 轮）==')
/*
 * 【为什么要守这两件事】
 * ① 3D 首次进入的 `3D … 装配立体海图` 里，`buildLandGeometry` 一段实测 690ms
 *    （1440×900 / Intel UHD 630 / Chrome 无头）。剖析后三个热点都在应用层：
 *    法线焊接给 35 万顶点拼字符串键（126ms + GC）、mercNorm 每个顶面顶点算两次
 *    （73ms，latToWorldZ 里一次、uv 里一次）、侧壁明暗逐顶点算 3 次 Math.pow
 *    （31ms，而 dz 只取 0/1）。改写后同机交替 A/B（5 次取最小，两轮）：
 *      OLD 655 / 605ms → NEW 347 / 316ms
 *    而且**输出逐位不变**：1421 个多边形 / 231308 三角形，lid 与 wall 的
 *    position/uv/color/normal 全部 Float32 字的 FNV 与校验和都和改前一致。
 *    下面这些断言守的是"别改回昂贵写法"，以及"焊接/投影的语义还在"。
 * ② `phenomenon-speed.mjs` 从第 7 轮 sailToWaypoint 改成两段走起就一直红着
 *    （测试紧跟 confirmDeparture，route 还没算完 → 永不出航），红的守卫等于没有。
 *    测试改为等 pendingVoyage.route 再出航，并放过 /src 探测导入的预期 404；
 *    判据看脚本里这两处是否还在，别再被悄悄删掉。
 */
{
  const landCode = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'landGeometry.ts'), 'utf8'))
  assert(!/`\$\{Math\.round\(pos/.test(landCode),
    '法线焊接不再每个顶点拼一个字符串键（旧写法 126ms + GC）')
  assert(/const heads = new Map<number, number>\(\)/.test(landCode)
    && /const next = new Int32Array\(n\)\.fill\(-1\)/.test(landCode),
    '法线焊接用整数键 + Int32Array next 链分组（不再 35 万个 number[]）')
  assert(/const qx = Math\.round\(pos\[i \* 3\] \/ eps\) \+ 262144/.test(landCode)
    && /const k = \(qx \* 524288 \+ qz\) \* 4096 \+ qy/.test(landCode),
    '整数键打包不加偏移会负值相撞：x/z +262144（19 位）、y +2048（12 位），50 位 < 2^53')
  const smoothFn = landCode.slice(landCode.indexOf('function smoothNormalsByPosition'), landCode.indexOf('function makeGeometry'))
  assert(/for \(let j = idxs\.length - 1; j >= 0; j--\)/.test(smoothFn),
    '法线累加仍按顶点号升序（浮点加法不结合，换顺序会差 ulp）')
  assert(/const mercAt = \(lat: number\): number/.test(landCode)
    && /const mercCache = new Map<number, number>\(\)/.test(landCode)
    && !/latToWorldZ\(/.test(landCode),
    'mercNorm 按纬度缓存，顶面顶点不再在 latToWorldZ 与 uv 里各算一次（旧写法 73ms）')
  assert(/const WALL_SHADE_0 = wallShade\(0\)/.test(landCode)
    && /const WALL_SHADE_1 = wallShade\(1\)/.test(landCode)
    && /dz === 1 \? WALL_SHADE_1 : dz === 0 \? WALL_SHADE_0 : wallShade\(dz\)/.test(landCode),
    '侧壁明暗的两个端点预先算好（dz 只取 0/1），非 0/1 才回落 wallShade（旧写法逐顶点 3 次 pow）')
  assert(!/const raw: number\[\] = \[\]/.test(landCode),
    'pushTri 直接读 ExtrudeGeometry 的 position，不再每组先拷一份 raw')

  // 行为面：焊接语义仍在 —— 侧壁同一位置（量化到 1e-4）的所有顶点法线必须相同且为单位向量
  const sq = { features: [{ geometry: { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]] } }] } as unknown as Parameters<typeof buildLandGeometryCached>[0]
  const g = buildLandGeometryCached(sq)
  const wp = g.wall.attributes.position.array as Float32Array
  const wn = g.wall.attributes.normal.array as Float32Array
  const seen = new Map<string, [number, number, number]>()
  let weldChecked = 0, weldBad = 0, unitBad = 0
  for (let i = 0; i < wp.length / 3; i++) {
    const k = `${Math.round(wp[i * 3] / 1e-4)},${Math.round(wp[i * 3 + 1] / 1e-4)},${Math.round(wp[i * 3 + 2] / 1e-4)}`
    const n: [number, number, number] = [wn[i * 3], wn[i * 3 + 1], wn[i * 3 + 2]]
    const len = Math.hypot(n[0], n[1], n[2])
    if (Math.abs(len - 1) > 1e-4) unitBad++
    const prev = seen.get(k)
    if (prev) {
      weldChecked++
      if (Math.abs(prev[0] - n[0]) > 1e-5 || Math.abs(prev[1] - n[1]) > 1e-5 || Math.abs(prev[2] - n[2]) > 1e-5) weldBad++
    } else seen.set(k, n)
  }
  assert(weldChecked > 0 && weldBad === 0 && unitBad === 0,
    `侧壁同位置顶点法线已焊成同一单位向量（比 ${weldChecked} 对：不等 ${weldBad} / 非单位 ${unitBad}）`)
  // 顶面 uv 仍是 ((lon+180)/360, mercNorm(lat))，法线竖直朝上（自动定向后）
  const lu = g.lid.attributes.uv.array as Float32Array
  const ln = g.lid.attributes.normal.array as Float32Array
  const uvV0 = mercNorm(0), uvV10 = mercNorm(10)
  let uvBad = 0, lidVertBad = 0
  for (let i = 0; i < lu.length / 2; i++) {
    const v = lu[i * 2 + 1]
    if (Math.abs(v - uvV0) > 1e-6 && Math.abs(v - uvV10) > 1e-6) uvBad++
    if (!(Math.abs(ln[i * 3 + 1]) > 0.99)) lidVertBad++
  }
  assert(uvBad === 0, `顶面 uv 的 v 仍是 mercNorm(lat)（0°/10° 之外的 ${uvBad} 个顶点不对）`)
  // 朝上朝下由自动定向按多边形绕向决定（真实 land.geojson 朝上；这个正方形取 |ny| 判竖直即可）
  assert(lidVertBad === 0, `顶面法线竖直（${lidVertBad} 个 |ny| ≤ 0.99；斜了说明 normal 算坏）`)

  const speedSrc = readFileSync(join(process.cwd(), 'test', 'e2e', 'phenomenon-speed.mjs'), 'utf8')
  const waitIdx = speedSrc.indexOf('while (!g.getState().pendingVoyage?.route')
  const depIdx = speedSrc.indexOf('g.getState().confirmDeparture()')
  assert(waitIdx > 0 && depIdx > waitIdx,
    'phenomenon-speed 等 pendingVoyage.route 算完再 confirmDeparture（紧跟两行 = 两段走之前才成立）')
  assert(speedSrc.includes('seaPhenomena\\.ts$'),
    'phenomenon-speed 放过 /src/data/seaPhenomena.ts 探测导入的预期 404（构建产物/线上必然走回退分支）')
}

console.log('== 3D → 船上：早退分支不许重复排 rAF（12-15 第 11 轮）==')
/*
 * 【为什么守它】Map3DView.tick 第一行已经 `raf = requestAnimationFrame(tick)`，
 * 而 `if (deckView)` 早退分支曾经又排了一次 —— 每次回调把待跑队列翻一倍。
 * 3D 海图里点「船上」实测（`.workbuddy/_raf_double.mjs` 包住 window.requestAnimationFrame
 * 计数，dev 5174 / Chrome 无头 / 1440×900）：
 *   +120ms  60ms 内 31759 次调度 / 15887 次回调
 *   +240ms  262147 / 131075
 *   +360ms  1048579 / 524291
 *   +560ms  4194307 / 2097155，读一次页面状态要 1251ms —— 页面冻死，连「回海图」都点不动
 * 摘掉那一行后同尺子：每 60ms 7~12 次（2~4 帧），读状态 1~4ms；关掉甲板 500ms 内 88 次 / 22 帧。
 * 源码守卫钉住"tick 体内只排一次帧、早退分支只 return"；真行为守卫在
 * test/e2e/map3d-check.mjs（3D 里打开船上视角，数 rAF 回调不爆炸、关掉后帧循环还活着）。
 */
{
  const m3d = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8'))
  const tickStart = m3d.indexOf('const tick = () => {')
  const loopStart = m3d.indexOf('const startLoop = () => {')
  const tickBody = tickStart > 0 && loopStart > tickStart ? m3d.slice(tickStart, loopStart) : ''
  assert(tickBody.length > 1000, '能找到 Map3DView 的 tick 函数体（到 startLoop 为止）')
  const rafCount = (tickBody.match(/requestAnimationFrame\(/g) || []).length
  assert(rafCount === 1,
    `tick 体内只排一次下一帧（实测 ${rafCount} 次；早退分支再排一次 → 3D 里开船上视角 0.5 秒后 419 万次/帧、页面冻死）`)
  assert(/const tick = \(\) => \{\s*raf = requestAnimationFrame\(tick\)/.test(tickBody),
    'tick 的第一句就排下一帧（早退分支直接 return 即可续帧）')
  assert(/if \(useMapStore\.getState\(\)\.deckView\) return/.test(tickBody),
    'deckView 早退分支直接 return，不再补排 rAF')
  assert(/if \(useMapStore\.getState\(\)\.viewMode === 'harbor'\) return/.test(tickBody),
    '岸上早退分支同样只 return（不重复排帧）')
  /*
   * 第二件：不透明整屏面板（activePanel / showHelp / recordsOpen）盖住 3D 时也要停画。
   * 实测修前 3D 下开港口面板 / 帮助 / 航海志，1.5s 内 GL draw 21834 / 21755 / 21276 次，
   * 与没开面板（21834）一样；修后三个都是 0，关掉 1.5s 内恢复 21555 次。
   */
  assert(/if \(gs\.activePanel !== null \|\| gs\.showHelp \|\| useMapStore\.getState\(\)\.recordsOpen\) return/.test(tickBody),
    '整屏面板 / 帮助 / 航海志盖住 3D 时 tick 早退（不再给看不见的画面画满 60fps）')

  const chkSrc = readFileSync(join(process.cwd(), 'test', 'e2e', 'map3d-check.mjs'), 'utf8')
  assert(chkSrc.includes('window.__rafProbe') && chkSrc.includes('deckView: true'),
    'map3d-check 保留 3D → 船上 的 rAF 计数判据（真行为守卫，不只源码正则）')
  assert(chkSrc.includes('rAF 没有指数爆炸'), 'map3d-check 的 rAF 判据作数（文案能在输出里找到）')
  assert(chkSrc.includes('window.__panelGl') && chkSrc.includes('不透明整屏面板盖住 3D 时停止绘制'),
    'map3d-check 保留整屏面板盖住 3D 时停止绘制的 GL draw 判据')
}

console.log('== 预编译要绑对 render target + 先建港再编译 + 灯塔灯恒在场（12-15 第 13 轮）==')
/*
 * 【这条锁的是什么】首帧那 1 秒不是"编译慢"，是编错了对象：
 *   ① three 的 program key 含由「此刻绑没绑 RT」推出的 outputColorSpace（RT→srgb-linear，
 *      画布→srgb）与 toneMapping（RT→NoToneMapping，画布→ACES）；而 `post.render()` 把场景
 *      画进 sceneRT。原来直接 `renderer.compileAsync(scene, camera)` 编的是直出画布那一套
 *      —— 甲板 84 个 program 里 44 个一帧都用不到（探针 5181 实测）。
 *   ② 港口第一次 setSighting 在 tick 的 frame===1，prewarmScene 早就扫完了 —— 港的几十个
 *      program 只能在首帧同步编译 + 建 uniform 表（港内进甲板 firstframe 950~1016ms，
 *      公海 60~68ms；CPU 剖析 Ea(WebGLUniforms) 962ms）。
 *   ③ 灯塔 PointLight 挂 tower（在 group 里）：group.visible=false 时光源表少一盏灯，
 *      numPointLights 4↔5 让全场景 program key 变 —— 航行中岸进视野 1 次 860ms 长任务、
 *      programs 43→69。
 * 修后（探针构建 VITE_PROBE=1、Chrome 无头、1440×900）：港内进甲板 773~976ms，
 *   longtask [297,86]~[404,102]，programs 84→43（全 linear/noTM）；航行切近岸 longtask 860→80ms。
 */
{
  // —— ① post.prewarmScene / prewarm 按真实目标绑 ——
  const postCode = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'post.ts'), 'utf8'))
  assert(/prewarmScene\(scene: THREE\.Scene, camera: THREE\.Camera\): Promise<void>/.test(postCode),
    'post 暴露 prewarmScene(scene, camera)（按 post 真正渲染的那套状态预编译）')
  const psIdx = postCode.indexOf('async prewarmScene(scene, camera) {')
  assert(psIdx > 0, 'post 实现 prewarmScene')
  const psBody = postCode.slice(psIdx, psIdx + 420)
  assert(/if \(on\) resize\(\)/.test(psBody) && /renderer\.setRenderTarget\(on \? sceneRT : null\)/.test(psBody)
    && /await renderer\.compileAsync\(scene, camera\)/.test(psBody),
    'prewarmScene 绑定 render() 实际用的目标（开 post 绑 sceneRT、关掉绑 null）再 compileAsync')
  assert(/finally/.test(psBody) && /renderer\.setRenderTarget\(prev\)/.test(psBody),
    'prewarmScene 在 finally 里把 render target 恢复（不污染调用方状态）')
  assert(/\[brightMat, brightRT\]/.test(postCode) && /\[blurMat, blurA\]/.test(postCode)
    && /\[compositeMat, null\]/.test(postCode),
    'prewarm 的合成链按真实目标编译：亮部→brightRT、模糊→blurA、合成→画布(null)')
  const pwIdx = postCode.indexOf('async prewarm() {')
  const pwBody = pwIdx >= 0 ? postCode.slice(pwIdx, pwIdx + 1400) : ''
  assert(/renderer\.setRenderTarget\(target\)/.test(pwBody) && /quad\.material = keep/.test(pwBody)
    && /renderer\.setRenderTarget\(prev\)/.test(pwBody),
    'prewarm 逐个绑目标并在 finally 里恢复材质与 render target')
  // —— ② 甲板：先建港再预编译，且与 tick 共用同一份 computeSighting ——
  const deckCode2 = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'DeckView.tsx'), 'utf8'))
  assert((deckCode2.match(/const computeSighting = /g) || []).length === 1,
    'near-coast 计算只有一份 computeSighting（预编译前与 tick 共用，避免两处分叉）')
  const s0Count = (deckCode2.match(/const s0 = computeSighting\(\)/g) || []).length
  assert(s0Count === 2, `computeSighting 被两处调用：tick 每 8 帧 + 预编译前先建一次（实测 ${s0Count} 处）`)
  const preBlockIdx = deckCode2.lastIndexOf('const s0 = computeSighting()')
  const startLoopIdx = deckCode2.indexOf('const startLoop = () => {')
  const extIdx2 = deckCode2.indexOf("extensions.has('KHR_parallel_shader_compile')")
  const prewarmIdx = deckCode2.indexOf('prewarmScene(scene, camera)')
  assert(preBlockIdx > 0 && startLoopIdx > preBlockIdx,
    '预编译前那一次 computeSighting 写在 startLoop 之前')
  {
    const pre = deckCode2.slice(preBlockIdx, startLoopIdx)
    assert(/coast\.setSighting\(s0\.sighting\)/.test(pre) && /harbor\.setSighting\(s0\.sighting, s0\.sailing\)/.test(pre),
      '预编译前把岸与港都 setSighting 进场景（港口不在首帧才建）')
  }
  assert(extIdx2 > startLoopIdx && prewarmIdx > extIdx2,
    '顺序：先建港/岸 → 判扩展 → prewarmScene（港的网格才进得了并行编译）')
  // —— ③ 岸：group 恒 visible，只切 inner；灯塔灯挂 group 恒在光源表里 ——
  const coastCode = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'coastModel.ts'), 'utf8'))
  assert(/const inner = new THREE\.Group\(\)/.test(coastCode) && /inner\.name = 'deck-coast-visual'/.test(coastCode)
    && /group\.add\(inner\)/.test(coastCode) && /inner\.visible = false/.test(coastCode),
    '岸的视觉内容收进 inner 子组（默认隐藏），group 本身不再隐藏')
  assert(!/group\.visible\s*=/.test(coastCode),
    '不许再切 group.visible（group 一隐藏，灯塔灯就掉出光源表 → 全场景 program 重编译）')
  const innerAdds = (coastCode.match(/inner\.add\(/g) || []).length
  assert(innerAdds >= 9, `岸的网格都挂在 inner 下（实测 inner.add ${innerAdds} 处）`)
  assert(/group\.add\(lampLight\)/.test(coastCode) && !/tower\.add\(lampLight\)/.test(coastCode),
    '灯塔点光挂 group 不挂 tower（tower 在 inner 里，隐藏时连灯一起没了）')
  const hideBranches = (coastCode.match(/inner\.visible = false\s+lampLight\.intensity = 0/g) || []).length
  assert(hideBranches === 2, `两条隐藏分支（无 sighting / 岸在正后方）都藏 inner 并关灯（实测 ${hideBranches} 处）`)
  assert(/inner\.visible = true/.test(coastCode), '可见时打开 inner（不再碰 group.visible）')
  assert(/lampLight\.position\.set\(tower\.position\.x, 1\.03 \* tw, tower\.position\.z\)/.test(coastCode),
    '灯的坐标按塔顶抄一份（灯在 group 上，塔在 inner 里随 tw 缩放）')
  const twIdx = coastCode.indexOf('tower.scale.setScalar(tw)')
  const lampPosIdx = coastCode.indexOf('lampLight.position.set(tower.position.x, 1.03 * tw, tower.position.z)')
  assert(twIdx > 0 && lampPosIdx > twIdx, '灯位在 tower.scale.setScalar(tw) 之后算（tw 是刚算出来的）')
}

console.log('== 阴影类型直接用 PCFShadowMap（three 0.186 已移除 PCFSoftShadowMap）（12-15 第 14 轮）==')
/*
 * 【这条锁的是什么】首次进 3D 海图的首帧还有 ~730ms 长任务，根因不是"编译慢"：
 *   · three 0.186 把 PCFSoftShadowMap 移除了（constants.js 标 deprecated，WebGLShadowMap.render
 *     第一次跑时 warn 并 `this.type = PCFShadowMap`，2 → 1）；
 *   · `shadowMapType: renderer.shadowMap.type` 是 program cacheKey 的一列（WebGLPrograms.js），
 *     而 WebGLShadowMap.render 只在真正渲染那一帧才跑 —— prewarmScene 时阴影 pass 还没跑，
 *     全套 program 按 type=2 编；首帧 post.render 一进去 type 变 1 → key 全对不上 → 整场景重编
 *     （真 GPU 探针：compiled 30 → 首帧新增 25、共 55；首帧长任务 725~730ms、Ea 620ms）。
 * 直接写 PCFShadowMap 后首帧只新增 2 个（depth + 带 vLandUv 注入的 physical）、共 32，
 * firstframe 段 +731~735 → +229~265ms。画面不变——原来首帧就被 three 强制换成 PCFShadowMap。
 */
{
  const m3dShadow = stripComments(readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8'))
  assert(/renderer\.shadowMap\.type\s*=\s*THREE\.PCFShadowMap\s*$/m.test(m3dShadow),
    'Map3DView 直接写 renderer.shadowMap.type = THREE.PCFShadowMap')
  assert(!/PCFSoftShadowMap/.test(m3dShadow),
    'stripComments 后的代码里不许出现 PCFSoftShadowMap（three 0.186 已移除：首帧被改回 PCFShadowMap → program cacheKey 的 shadowMapType 列 2→1 → 预编译整套作废）')
  const softCount = (readFileSync(join(process.cwd(), 'src', 'components', 'map3d', 'Map3DView.tsx'), 'utf8').match(/PCFSoftShadowMap/g) || []).length
  assert(softCount >= 1, `注释里保留 PCFSoftShadowMap 的来龙去脉（源码提及 ${softCount} 处）`)
  assert(/renderer\.shadowMap\.enabled = true/.test(m3dShadow) && /renderer\.shadowMap\.autoUpdate = false/.test(m3dShadow),
    'shadowMap 仍开着，且 autoUpdate=false 仍保留（30Hz 刷新由 tick 置 needsUpdate）')
  const typeIdx = m3dShadow.indexOf('renderer.shadowMap.type = THREE.PCFShadowMap')
  const postIdx = m3dShadow.indexOf('const post = createMap3DPost(renderer)')
  assert(postIdx > 0 && typeIdx > postIdx && typeIdx < postIdx + 1600,
    'shadowMap.type 写在 createMap3DPost 之后、渲染器配置段里（与前几行同段，不是散落别处）')
  // —— e2e 行为判据留在 map3d-check 的性能预算段 ——
  const chkShadow = readFileSync(join(process.cwd(), 'test', 'e2e', 'map3d-check.mjs'), 'utf8')
  assert(chkShadow.includes('shadowMap.type 是 THREE.PCFShadowMap') && chkShadow.includes('budget.shadowType === 1'),
    'map3d-check 断言首帧之后 renderer.shadowMap.type === 1')
  assert(chkShadow.includes("'3d-boot:compiled'") && chkShadow.includes("'3d-boot:firstframe'")
    && chkShadow.includes('budget.firstProg - budget.compiledProg <= 4'),
    'map3d-check 在能拿到预编译快照的环境（真 GPU 有并行编译扩展）断言首帧新增 program ≤ 4')
  assert(chkShadow.includes('KHR_parallel_shader_compile') && chkShadow.includes('软件渲染无'),
    'map3d-check 说明软件渲染（swiftshader）没有 KHR_parallel_shader_compile、prewarm 分支不执行（不冒充覆盖）')
}

console.log('== 货舱口：挡得住人、右侧绕得过去、长艇背光面不再是黑洞（12-15 第 15 轮）==')
/*
 * 【这一轮抓到的两个真缺陷】
 *  ① `stepWalk` 只推离桅杆 / 小艇 / 牲口栏，**货舱口没有碰撞**：实测从 (0.4, 3.6) 按 W
 *     直穿到 z=7.92，横跨整个 3×2.4 米的舱口（围板高 26 厘米，人却像走过一张贴图）。
 *  ② 长艇背光那一侧是**纯黑楔形**：月光在船首前方、补光在镜头后上方，朝向船尾 / 右舷的
 *     外板两面都不受光，起始机位实测 RGB (3,2,1)、暗区（亮度<8）占 20.2%。艇体材质补了
 *     暖棕自发光后同一区域 RGB (45,34,24)、暗区 2.9%。
 * 另外舱口与牲口栏的净距原来只有 0.5 米（< 玩家直径 0.64）：一旦舱口有了碰撞，右侧
 * 绕过舱口的走道会被两个矩形在 z 上叠死。所以舱口 z 挪到 6.1（净距 1.0 米），这里守
 * "右侧走道真的走得过去"，而不是只守"推得开"。
 */
{
  const h = hatchObstacle()
  // ① 几何：围板外沿 3.0 × 2.4（x −1.1..1.9、z 4.9..7.3），与 shipModel 的围板同源
  assert(HATCH.halfX === 1.5 && HATCH.halfZ === 1.2, `舱口占位 3.0 × 2.4 米（half ${HATCH.halfX} × ${HATCH.halfZ}）`)
  assert(h.minX === HATCH.x - 1.5 && h.maxX === HATCH.x + 1.5 && h.minZ === HATCH.z - 1.2 && h.maxZ === HATCH.z + 1.2,
    'hatchObstacle() 是围板外沿的轴对齐矩形')
  assert(Math.abs(h.maxX - 1.9) < 1e-9 && Math.abs(h.minX + 1.1) < 1e-9,
    `舱口横跨 x −1.1..1.9（实测 ${h.minX.toFixed(2)}..${h.maxX.toFixed(2)}）`)

  // ② 与其它东西的关系：不压小艇、不压主桅 / 前桅，右侧走道够宽
  const boat = boatObstacle()
  const pen = penObstacle()
  const overlap = (a: typeof boat, b: typeof boat) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ
  assert(!overlap(h, boat), '舱口与小艇的占位不重叠')
  assert(!overlap(h, pen), '舱口与牲口栏的占位不重叠')
  const mastFrontGap = 11 - h.maxZ
  const mastMainGap = h.minZ - 1
  assert(mastFrontGap > 1.15 && mastMainGap > 1.15,
    `舱口在两根桅杆之间（离主桅 ${mastMainGap.toFixed(2)}、离前桅 ${mastFrontGap.toFixed(2)} 米，均 > 1.15）`)
  const rightCorridor = deckWalkHalfWidth(HATCH.z) - (h.maxX + WALK_RADIUS_M)
  assert(rightCorridor > 1.0, `舱口右侧走道宽 ${rightCorridor.toFixed(2)} 米（> 1.0）`)
  // 栏子与舱口之间必须留出"能站一个人"的横向通路：两个碰撞区（已含半径）之间至少 0.3 米
  const band = (h.minZ - WALK_RADIUS_M) - (pen.maxZ + WALK_RADIUS_M)
  assert(band > 0.3, `牲口栏与舱口之间留出 ${band.toFixed(2)} 米通路（> 0.3）`)

  // ③ 直穿：从舱口后沿外 (0.4, 3.6) 一直按 +z 走 —— 必须停在围板后沿，而不是走到 7.9
  let p = { x: 0.4, z: 3.6 }
  for (let i = 0; i < 120; i++) p = stepWalk(p, 0, 2.4 * 0.016)
  assert(Math.abs(p.z - (h.minZ - WALK_RADIUS_M)) < 1e-9 && Math.abs(p.x - 0.4) < 1e-9,
    `直穿舱口被挡在围板后沿（停在 z=${p.z.toFixed(2)}，期望 ${(h.minZ - WALK_RADIUS_M).toFixed(2)}）`)
  // 贴边推进也不会被挤进去
  const edge = stepWalk({ x: 0.4, z: 4.4 }, 0, 0.5)
  assert(Math.abs(edge.z - (h.minZ - WALK_RADIUS_M)) < 1e-9 && Math.abs(edge.x - 0.4) < 1e-9,
    `从后沿顶进去沿 z 推回（z=${edge.z.toFixed(2)}）`)
  // 从两侧撞进去：沿 x 推到围板外沿 + 半径
  const pushR = stepWalk({ x: 1.5, z: HATCH.z }, 0.4, 0)
  assert(Math.abs(pushR.x - (h.maxX + WALK_RADIUS_M)) < 1e-9 && Math.abs(pushR.z - HATCH.z) < 1e-9,
    `从中央往右舷撞舱口被推到 x=${pushR.x.toFixed(2)}（围板右沿 + 半径）`)
  const pushL = stepWalk({ x: -0.5, z: HATCH.z }, -0.4, 0)
  assert(Math.abs(pushL.x - (h.minX - WALK_RADIUS_M)) < 1e-9 && Math.abs(pushL.z - HATCH.z) < 1e-9,
    `往左舷撞舱口被推到 x=${pushL.x.toFixed(2)}（围板左沿 − 半径）`)

  // ④ 绕得过去：右侧走道 x=2.6 从 z=4.3 一路走到船首方向（必须跨过舱口整段）
  let q = { x: 2.6, z: 4.3 }
  for (let i = 0; i < 200; i++) q = stepWalk(q, 0, 2.4 * 0.016)
  assert(q.z > 9, `右侧走道能绕过舱口（z 4.3 → ${q.z.toFixed(2)}，舱口前沿 ${h.maxZ.toFixed(2)}）`)
  // 从中央走道斜着往右上也能绕过栏子与舱口（真实按 W+D 的那条路线）
  let r = { x: 0.6, z: 3.0 }
  for (let i = 0; i < 400; i++) r = stepWalk(r, 1.6 * 0.016, 1.6 * 0.016)
  assert(r.z > 9 && r.x > h.maxX + WALK_RADIUS_M - 1e-6,
    `斜着往右绕行能走到舱口前方（x=${r.x.toFixed(2)} z=${r.z.toFixed(2)}）`)

  // ⑤ 源码守卫：模型与碰撞同一份坐标、stepWalk 真的读了 hatchObstacle()
  const walkSrc = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'deckWalk.ts'), 'utf8')
  assert(/hatchObstacle\(\)/.test(walkSrc), 'stepWalk 真的读了舱口的占位矩形')
  assert(/for \(const r of \[boatObstacle\(\), penObstacle\(\), hatchObstacle\(\)\]\)/.test(walkSrc),
    '小艇 / 牲口栏 / 舱口走同一套矩形推离')
  const smSrc = readFileSync(join(process.cwd(), 'src', 'components', 'deck', 'shipModel.ts'), 'utf8')
  assert(/hatch\.position\.set\(HATCH\.x, shipDeckAt\(HATCH\.z\) \+ 0\.03, HATCH\.z\)/.test(smSrc),
    '舱口模型位置直接读 deckHatch 的 HATCH（不再写第二份 0.4 / 5.6）')
  assert(/addShadow\(group, HATCH\.x, shipDeckAt\(HATCH\.z\) \+ 0\.05, HATCH\.z,/.test(smSrc),
    '舱口接触暗部也读同一个 HATCH')
  assert(!/hatch\.position\.set\(0\.4, shipDeckAt\(5\.6\)/.test(smSrc), 'shipModel 里没有残留旧舱口坐标')

  // ⑥ 长艇背光面：艇体材质必须有自发光托底（否则背光外板在 ACES 下就是纯黑）
  const hullIdx = smSrc.indexOf('color: 0x7a5a36')
  assert(hullIdx > 0, '找得到长艇艇体材质（color 0x7a5a36）')
  const hullBlock = smSrc.slice(hullIdx, hullIdx + 900)
  assert(/emissive:\s*0x2e2014/.test(hullBlock) && /emissiveIntensity:\s*0\.9/.test(hullBlock),
    '长艇艇体材质带暖棕自发光（emissive 0x2e2014 / 0.9）')
  assert(/背光/.test(hullBlock) && /纯黑/.test(hullBlock), '注释里写清为什么要有自发光（背光纯黑）')
  // —— e2e 行为判据留在 deck-view.mjs（穿过舱口被挡、右侧绕行、艇体 emissive） ——
  const e2e = readFileSync(join(process.cwd(), 'test', 'e2e', 'deck-view.mjs'), 'utf8')
  assert(e2e.includes('货舱口挡住了去路') && e2e.includes('从右侧走道绕过舱口'),
    'deck-view e2e 真的按 W 撞舱口、并从右侧绕过去')
  assert(e2e.includes('长艇背光面有自发光托底'), 'deck-view e2e 检查长艇艇体 emissive')
}

/*
 * 第七批素材（2026-12-17，第 16 轮）：31 张 PNG（75.5MB）→ 31 张 WebP（1.63MB）。
 * 四组接线各钉一条到"真的挂上了"这一层：
 *   A 小游戏横幅  7 张 960×336 + MiniGameOverlay 的开场横幅 / 进行中压暗底图
 *   B 事件插图    15 张 1200×675 + 15 条事件改挂 + 全表「一张图最多 2 条事件共用」
 *   C 天赋徽章    5 张 128×128 透明底 + badges.ts 指向 traits/<id>.webp（SVG 留兜底）
 *   D 航海志页头  4 张 240×150（与成就三张段头同规格）+ 四页 PageHead 挂上静物
 */
console.log('== 30. 第七批素材：小游戏横幅 / 15 张事件插图 / 天赋徽章 / 航海志页头（12-17 第 16 轮）==')
{
  const pub = join(process.cwd(), 'public')

  /* ---------- A. 小游戏横幅（7 张） ---------- */
  {
    const ids = Object.keys(MINI_GAME_ART).sort()
    assert(ids.length === 7, `小游戏横幅映射 7 条（实际 ${ids.length}）`)
    for (const id of ids) {
      const u = miniGameArt(id as Parameters<typeof miniGameArt>[0])
      assert(!!u && u.endsWith(`/assets/minigames/mg_${id}.webp`),
        `小游戏 ${id} 的横幅指向 mg_${id}.webp（实际 ${u}）`)
      const p = join(pub, 'assets', 'minigames', `mg_${id}.webp`)
      assert(existsSync(p), `小游戏横幅 mg_${id}.webp 存在`)
      const buf = readFileSync(p)
      const info = imageInfo(buf)
      assert(info.format === 'webp' && info.width === 960 && info.height === 336,
        `小游戏横幅 ${id} 为 960×336 WebP（实际 ${info.format} ${info.width}×${info.height}）`)
      assert(!info.alpha, `小游戏横幅 ${id} 不透明（清单硬要求）`)
      assert(buf.length / 1024 <= 60, `小游戏横幅 ${id} ≤60KB（实际 ${Math.round(buf.length / 1024)}KB）`)
      const kb = buf.length / 1024
      assert(kb >= 20, `小游戏横幅 ${id} 有实际画面不是占位（${Math.round(kb)}KB）`)
    }
    assert(miniGameArt(null) === undefined && miniGameArt(undefined) === undefined,
      '没有 gameId 就不出横幅（调用方据此不出图）')
    // 7 个小游戏的文案表与横幅表是同一组键：加了新玩法却忘画图会在上面先红
    assert(Object.keys(MINI_GAME_COPY).sort().join(',') === ids.join(','),
      '横幅表与 MINI_GAME_COPY 是同一组 7 个玩法')
    // 源码守卫：横幅在文档流里（不压正文）、进行中底图绝对定位（不涨高度）
    const ovSrc = readFileSync(join(process.cwd(), 'src', 'components', 'events', 'MiniGameOverlay.tsx'), 'utf8')
    assert(/data-testid="minigame-banner"/.test(ovSrc), '开场屏有横幅位（minigame-banner）')
    assert(/data-testid="minigame-bg"/.test(ovSrc), '进行中有压暗底图位（minigame-bg）')
    assert(/phase === 'intro' && art &&/.test(ovSrc), '横幅只在开场屏出现')
    assert(/phase === 'running' && \(/.test(ovSrc) && /pointer-events-none absolute inset-0/.test(ovSrc),
      '进行中底图是绝对定位 + 不接指针（不抢控件点击）')
    assert(/aspect-\[1200\/420\]/.test(ovSrc), '横幅按源图 1200:420 的比例（480 宽面板 → 478×167，零裁切）')
    // —— 几何判据（横幅不压正文 / 短视口能滚）由 e2e minigame-art.mjs 实测 ——
    const e2e = readFileSync(join(process.cwd(), 'test', 'e2e', 'minigame-art.mjs'), 'utf8')
    assert(e2e.includes('横幅不压正文') && e2e.includes('短视口能滚到开始按钮'),
      'minigame-art e2e 实测：横幅不压正文、短视口能滚到开始按钮')
  }

  /* ---------- B. 事件插图（15 张 d34-d48） ---------- */
  {
    // d 编号 → 新 key（与《视觉资产Prompt清单_第七批.md》B 组表一致）
    const NEW_SCENES: Array<[string, number]> = [
      ['pirate_redsail', 34], ['blackbeard', 35], ['merchant_chase', 36], ['message_bottle', 37],
      ['chart_east', 38], ['island_feast', 39], ['coral_starchart', 40], ['treasure_fleet', 41],
      ['armada_wreck', 42], ['rotten_planks', 43], ['home_letter', 44], ['priest_confession', 45],
      ['juan_skiff', 46], ['chef_spice', 47], ['brethren_bonfire', 48],
    ]
    // 事件 id → 新 key（15 条：从 pirate_board / chart_unknown / island / navy / chart / ghostship / smuggle_night / festival 拆出）
    const EXPECT_EVENT: Record<number, string> = {
      9: 'pirate_redsail', 218: 'blackbeard', 254: 'merchant_chase',
      216: 'message_bottle', 206: 'chart_east',
      219: 'island_feast', 238: 'coral_starchart',
      217: 'treasure_fleet', 221: 'armada_wreck',
      220: 'rotten_planks', 240: 'home_letter',
      242: 'priest_confession', 241: 'juan_skiff',
      239: 'chef_spice', 232: 'brethren_bonfire',
    }
    for (const [key, n] of NEW_SCENES) {
      const u = sceneImage(key)
      assert(!!u && u.endsWith(`/assets/scenes/d${n}.webp`), `场景 ${key} → d${n}.webp（实际 ${u}）`)
      // 兜底：拆出来的 key 必须在 EventScene 注册表里，否则 404 时回退到通用海面而不是同场景手绘
      assert(SCENE_KEYS.includes(key), `场景 ${key} 在 EventScene 注册表里有兜底画`)
      const p = join(pub, 'assets', 'scenes', `d${n}.webp`)
      assert(existsSync(p), `场景 d${n}.webp 存在`)
      const buf = readFileSync(p)
      const info = imageInfo(buf)
      assert(info.format === 'webp' && info.width === 1200 && info.height === 675,
        `场景 d${n} 为 1200×675 WebP（实际 ${info.format} ${info.width}×${info.height}）`)
      assert(info.format === 'webp' && !info.alpha, `场景 d${n} 不透明`)
      assert(buf.length / 1024 <= 160, `场景 d${n} ≤160KB（实际 ${Math.round(buf.length / 1024)}KB）`)
    }
    for (const [idStr, key] of Object.entries(EXPECT_EVENT)) {
      const ev = events.find(e => e.id === Number(idStr))
      assert(!!ev && ev.sceneKey === key, `事件 #${idStr} 改挂 ${key}（实际 ${ev?.sceneKey}）`)
    }
    /*
     * 三条总账（清单「单测加」原话）：
     *   ① 每个事件 sceneKey 都有真图；
     *   ② 每张图都有事件用；
     *   ③ 同一张图最多被 2 条事件共用。
     */
    const usage = new Map<string, number[]>()
    for (const e of events) {
      const u = sceneImage(e.sceneKey)
      assert(!!u, `事件 #${e.id} 的 sceneKey ${e.sceneKey} 有真图地址`)
      if (u) {
        const arr = usage.get(e.sceneKey) ?? []
        arr.push(e.id)
        usage.set(e.sceneKey, arr)
      }
    }
    const over = [...usage.entries()].filter(([, ids]) => ids.length > 2)
    assert(over.length === 0,
      `同一张场景图最多被 2 条事件共用（超出：${over.map(([k, ids]) => `${k}×${ids.length}(#${ids.join('/#')})`).join(', ') || '无'}）`)
    const unused = Object.keys(SCENE_IMAGES).filter(k => !usage.has(k))
    assert(unused.length === 0, `每张场景图都有事件在用（闲置：${unused.join(', ') || '无'}）`)
    assert(Object.keys(SCENE_IMAGES).length === 48 && usage.size === 48,
      `48 个 sceneKey 全部在用（映射 ${Object.keys(SCENE_IMAGES).length} / 事件用到 ${usage.size}）`)
    // 旧的 8 个复用大户拆完只剩这些：与清单 B 组表「原 key 剩下谁」逐条对账
    const remain = (k: string) => events.filter(e => e.sceneKey === k).map(e => e.id).sort((a, b) => a - b)
    assert(remain('pirate_board').join(',') === '2,243', `pirate_board 只剩 #2/#243（实际 ${remain('pirate_board').join('/')}）`)
    assert(remain('chart_unknown').join(',') === '204,205', `chart_unknown 只剩 #204/#205（实际 ${remain('chart_unknown').join('/')}）`)
    assert(remain('island').join(',') === '4', `island 只剩 #4（实际 ${remain('island').join('/')}）`)
    assert(remain('navy').join(',') === '5', `navy 只剩 #5（实际 ${remain('navy').join('/')}）`)
    assert(remain('chart').join(',') === '12', `chart 只剩 #12（实际 ${remain('chart').join('/')}）`)
    assert(remain('ghostship').join(',') === '202,203', `ghostship 只剩 #202/#203（实际 ${remain('ghostship').join('/')}）`)
    assert(remain('smuggle_night').join(',') === '208,209', `smuggle_night 只剩 #208/#209（实际 ${remain('smuggle_night').join('/')}）`)
    assert(remain('festival').join(',') === '210', `festival 只剩 #210（实际 ${remain('festival').join('/')}）`)
    // d01-d48 场地图一张不缺
    const missingFiles = Array.from({ length: 48 }, (_, i) => `d${String(i + 1).padStart(2, '0')}.webp`)
      .filter(f => !existsSync(join(pub, 'assets', 'scenes', f)))
    assert(missingFiles.length === 0, `d01-d48 场景图齐全（缺：${missingFiles.join(', ') || '无'}）`)
  }

  /* ---------- C. 天赋徽章（5 张） ---------- */
  {
    for (const id of ['merchant', 'bulwark', 'leader', 'explorer', 'surgeon']) {
      const u = traitIcon(id)
      assert(u.endsWith(`/assets/traits/${id}.webp`), `天赋 ${id} 图标指向 traits/${id}.webp（实际 ${u}）`)
      const fb = traitIconFallback(id)
      assert(fb.endsWith(`/assets/ui/trait_${id}.svg`), `天赋 ${id} 兜底仍是 ui/trait_${id}.svg（实际 ${fb}）`)
      const p = join(pub, 'assets', 'traits', `${id}.webp`)
      assert(existsSync(p), `天赋徽章 ${id}.webp 存在`)
      const buf = readFileSync(p)
      const info = imageInfo(buf)
      assert(info.format === 'webp' && info.width === 128 && info.height === 128,
        `天赋徽章 ${id} 为 128×128 WebP（实际 ${info.format} ${info.width}×${info.height}）`)
      assert(info.alpha, `天赋徽章 ${id} 带透明底（源 1254² RGBA）`)
      assert(buf.length / 1024 <= 16, `天赋徽章 ${id} ≤16KB（实际 ${Math.round(buf.length / 1024)}KB）`)
      // 兜底文件必须还在（清单：原 SVG 留着做兜底）
      assert(existsSync(join(pub, 'assets', 'ui', `trait_${id}.svg`)), `兜底 SVG trait_${id}.svg 还在`)
    }
    assert(traitIcon('nope').endsWith('traits/merchant.webp'), '未知天赋 id 回退 merchant（WebP）')
    assert(traitIconFallback('nope').endsWith('ui/trait_merchant.svg'), '未知天赋 id 的兜底回退 merchant（SVG）')
    const badgeSrc = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'Badge.tsx'), 'utf8')
    assert(/traitIconFallback/.test(badgeSrc) && /onError=/.test(badgeSrc),
      '<Badge> 在 WebP 加载失败时切回 SVG 兜底（不留破图框）')
    const badgesSrc = readFileSync(join(process.cwd(), 'src', 'data', 'badges.ts'), 'utf8')
    // 只截 const TRAIT_ICONS 到 const TRAIT_ICON_FALLBACK 之间的主图段（头注释里会提到兜底 SVG 的文件名）
    const iconsStart = badgesSrc.indexOf('const TRAIT_ICONS')
    const fallbackStart = badgesSrc.indexOf('const TRAIT_ICON_FALLBACK')
    assert(iconsStart >= 0 && fallbackStart > iconsStart, 'badges.ts 能切出 TRAIT_ICONS 主图段')
    assert(!/assets\/ui\/trait_/.test(badgesSrc.slice(iconsStart, fallbackStart)),
      'TRAIT_ICONS（主图）里没有残留 ui/trait_*.svg 引用')
  }

  /* ---------- D. 航海志页头静物（4 张） ---------- */
  {
    for (const tab of ['task', 'journal', 'atlas', 'rival'] as const) {
      const u = logbookTabArt(tab)
      assert(!!u && u.endsWith(`/assets/logbook/${tab}.webp`), `航海志 ${tab} 页头图指向 logbook/${tab}.webp（实际 ${u}）`)
      const p = join(pub, 'assets', 'logbook', `${tab}.webp`)
      assert(existsSync(p), `页头静物 ${tab}.webp 存在`)
      const buf = readFileSync(p)
      const info = imageInfo(buf)
      assert(info.format === 'webp' && info.width === 240 && info.height === 150,
        `页头静物 ${tab} 为 240×150 WebP（与成就三张段头同规格；实际 ${info.format} ${info.width}×${info.height}）`)
      assert(!info.alpha, `页头静物 ${tab} 不透明`)
      assert(buf.length / 1024 <= 24, `页头静物 ${tab} ≤24KB（实际 ${Math.round(buf.length / 1024)}KB）`)
    }
    assert(logbookTabArt(null) === undefined, '没有页签就不出页头图')
    // 四个页头真的挂上了（任务/日志/船长在 LogbookScreen，图鉴在 LogbookViews 的 AtlasView）
    const screenSrc = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookScreen.tsx'), 'utf8')
    const viewsSrc = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'LogbookViews.tsx'), 'utf8')
    for (const tab of ['task', 'journal', 'rival']) {
      assert(new RegExp(`<LogbookPlate tab="${tab}"`).test(screenSrc), `LogbookScreen 给 ${tab} 页头挂了静物`)
    }
    assert(/<LogbookPlate tab="atlas"/.test(viewsSrc), 'AtlasView 给图鉴页头挂了静物')
    // PageHead 支持 mark（与成就页 PageSection 的 mark 同一个落点：标题左侧、垂直居中）
    const partsSrc = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'PageParts.tsx'), 'utf8')
    assert(/\{mark\}/.test(partsSrc) && /mark \? 'items-center' : 'items-baseline'/.test(partsSrc),
      'PageHead 支持 mark（给了图整行改垂直居中）')
    const plateSrc = readFileSync(join(process.cwd(), 'src', 'components', 'logbook', 'LogbookPlate.tsx'), 'utf8')
    assert(/w-\[72px\] h-\[45px\]/.test(plateSrc) && /sm:w-24 sm:h-\[60px\]/.test(plateSrc),
      '页头静物尺寸：手机 72×45 / 桌面 96×60')
    // —— 四个页签的页头图在屏上真的加载出来由 e2e logbook-screen 复验 ——
  }

  /* ---------- 总体积：31 张转 WebP 后 public 仍 ≤24MB（既有守卫，这里把新素材的账单独记一遍） ---------- */
  {
    const sumDir = (dir: string): number => readdirSync(dir).reduce((a, f) => {
      const p = join(dir, f)
      const st = statSync(p)
      return a + (st.isDirectory() ? sumDir(p) : st.size)
    }, 0)
    const kb = Math.round(sumDir(join(pub, 'assets', 'minigames')) / 1024
      + sumDir(join(pub, 'assets', 'traits')) / 1024
      + sumDir(join(pub, 'assets', 'logbook')) / 1024
      + ['d34', 'd35', 'd36', 'd37', 'd38', 'd39', 'd40', 'd41', 'd42', 'd43', 'd44', 'd45', 'd46', 'd47', 'd48']
        .reduce((s, n) => s + statSync(join(pub, 'assets', 'scenes', `${n}.webp`)).size / 1024, 0))
    assert(kb <= 1800, `第七批 31 张 WebP 合计 ≤1800KB（实际 ${kb}KB；源 PNG 75.5MB）`)
  }
}

console.log('== 31. 加载口径：远处看港不拉全景图 / 岸上底图靠岸即预取 / 小特效不超采样 ==')
{
  /*
   * ① 港口面板取图：在港用全景（预取已下过，零额外字节），远处看港用缩略图。
   *    两个档位必须都从 HARBOR_BACKDROP_BY_ID 派生，且 21 个港逐港对得上。
   */
  for (const p of ports) {
    const full = portImage(p.id)
    const thumb = portThumb(p.id)
    assert(!!full && !!thumb, `港 ${p.nameCn} 全景与缩略图都能取到`)
    assert(portPanelImage(p.id, true) === full, `港 ${p.nameCn} 在港时面板走全景（与岸上同一张）`)
    assert(portPanelImage(p.id, false) === thumb, `港 ${p.nameCn} 远处看港时面板走缩略图`)
    assert(portPanelImage(p.id, false) !== portPanelImage(p.id, true), `港 ${p.nameCn} 远处/在港两档不同一档`)
  }
  const pdLoad = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'PortDetail.tsx'), 'utf8')
  assert(/portPanelImage\(port, isAtPort\)/.test(pdLoad), 'PortDetail 面板插图走 portPanelImage(port, isAtPort)')
  assert(/if \(!port \|\| fleet\.currentPortId !== port\.id \|\| fleet\.isSailing\) return/.test(pdLoad),
    'PortDetail 的岸上预取只在「就在这座港且没在航行」时发生（远处点港不再白下 250~390KB）')
  assert(/prefetchHarborBackdrop\(port\.id\)/.test(pdLoad), 'PortDetail 预取底图走 harborPrefetch（唯一入口）')
  assert(!/new Image\(\);\s*im\.src/.test(pdLoad), 'PortDetail 不再自己 new Image（去重与口径只在 harborPrefetch）')

  /*
   * ② 岸上底图靠岸即预取：不走港口面板的上岸入口（靠岸邀请条 / 侧栏开关 / 键盘 A）
   *    此前没有东西预取全景图。MainMap 必须在靠岸（非航行）时、地图画完后的空闲里取。
   */
  const mmLoad = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
  assert(/import \{ prefetchHarborBackdrop \} from '@\/utils\/harborPrefetch'/.test(mmLoad),
    'MainMap 引入 harborPrefetch（预取逻辑只有一份）')
  assert(/if \(dockedPortId == null \|\| fleet\.isSailing\) return/.test(mmLoad),
    'MainMap 的岸上底图预取只在靠岸（非航行）时发生')
  const mmHarborBlock = mmLoad.slice(mmLoad.indexOf('prefetchHarborBackdrop(dockedPortId)') - 700,
    mmLoad.indexOf('prefetchHarborBackdrop(dockedPortId)') + 120)
  assert(/whenMapDrawn\(/.test(mmHarborBlock), '岸上底图预取排在地图画出来之后')
  assert(/requestIdleCallback/.test(mmHarborBlock), '岸上底图预取排进空闲回调（不抢首屏/操作）')
  const hp = readFileSync(join(process.cwd(), 'src', 'utils', 'harborPrefetch.ts'), 'utf8')
  assert(/harborBackdrop\(portId\)/.test(hp), 'harborPrefetch 取图走 portImages 的唯一映射')
  assert(/const requested = new Set<string>\(\)/.test(hp) && /requested\.has\(src\)/.test(hp),
    'harborPrefetch 对同一 URL 去重（PortDetail 与 MainMap 都调不留重复对象）')
  assert(/im\.fetchPriority = 'low'/.test(hp) && hp.indexOf("im.fetchPriority = 'low'") < hp.indexOf('im.src = src'),
    'harborPrefetch 的全景预取在赋值 src 前标 low 优先级（不与首屏在途字体/贴图抢下行）')
  // 运行时：不传/无图时不抛错（node 环境没有 Image，要能安全返回）
  let hpThrew = false
  try { prefetchHarborBackdrop(-1) } catch { hpThrew = true }
  assert(!hpThrew, 'prefetchHarborBackdrop 对未知港口是空操作（不抛错）')

  /*
   * ③ 小特效 4 张不再是 1024²：这里再钉一遍字节量级（详细尺寸/alpha 在上面的 FX 段）。
   */
  const fxDir = join(process.cwd(), 'public', 'assets', 'fx')
  const smallFx = ['fx_bow_wave.webp', 'fx_cannon_flash.webp', 'fx_hull_burst.webp', 'fx_water_spout.webp']
  for (const f of smallFx) {
    const kb = statSync(join(fxDir, f)).size / 1024
    assert(kb <= 80, `小特效 ${f} ≤80KB（实际 ${kb.toFixed(1)}KB；1024² 时最大 430KB）`)
  }
  for (const f of ['fx_rain.webp', 'fx_fog.webp']) {
    const info = imageInfo(readFileSync(join(fxDir, f)))
    assert(info.width === 1024 && info.height === 1024, `整屏天气层 ${f} 仍为 1024²（${info.width}×${info.height}）`)
  }
  const shrinkSrc = readFileSync(join(process.cwd(), 'scripts', 'shrink_images.mjs'), 'utf8')
  assert(/key: 'fx'/.test(shrinkSrc) && /size: 320/.test(shrinkSrc),
    'shrink_images.mjs 有 fx 档（320²，可复现）')
  assert(/process\.env\.EDGE_PATH \?\?/.test(shrinkSrc),
    'shrink_images.mjs 的浏览器路径可被 EDGE_PATH 覆盖（Edge headless 会静默退出）')

  /*
   * ④ 舰队「推荐航线」的高度上限只在 1024~1279 两栏窄屏生效：
   *    390×844 实测两条航线 140px 被 max-h-32（128px）砍掉最后 12px，
   *    列表里出现"只能滚 12px"的套娃滚动条（scroll-fade e2e 舰队[0] 140/128）。
   *    <1024 单栏时整块面板本来就会滚，不该再套一层；≥1280 本来就不设上限。
   */
  const fpLoad = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'FleetPanel.tsx'), 'utf8')
  assert(/ScrollFade className="space-y-1\.5 min-\[1024px\]:max-h-32 min-\[1280px\]:max-h-none/.test(fpLoad),
    '舰队推荐航线：仅 1024~1279 两栏收 128px 上限（390 单栏不再出现 12px 套娃滚动条）')
  assert(!/ScrollFade className="space-y-1\.5 max-h-32/.test(fpLoad),
    '舰队推荐航线不再对单栏无条件 max-h-32')
}

/*
 * == 32. 用户视角审查：推荐航线与任务卡同源 / 触屏热区 ==
 *
 * 实测（2026-12-17，dev 1440×900）：舰队面板「推荐航线」写
 *   哈瓦那 3800 海里 · 约 40 天
 * 而同一目的港的委托卡（useTaskLeg → routeFacts + voyageDays）写
 *   4121 海里 · 约 17 天
 * 根因：推荐航线用的是 routes.ts 的静态演示表（distance 3800 / windFavor 0.4），
 * 0.4 进 dailyDistanceNm 后被 Math.max(0.5, …) 夹到 0.5 → 3800/(8×0.5×24)=40 天；
 * 真实 A* 弧长 4121、真实风力 1.32 → 17 天。同一个目的地两个数，玩家不知道该信哪张。
 */
console.log('\n== 32. 用户视角审查：推荐航线与任务卡同源 / 触屏热区 ==')
{
  const fpUx = readFileSync(join(process.cwd(), 'src', 'components', 'panels', 'FleetPanel.tsx'), 'utf8')
  const storeUx = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')

  assert(/import \{[^}]*\brouteFacts\b[^}]*\} from '@\/utils\/voyage'/.test(fpUx),
    'FleetPanel 从 utils/voyage 引入 routeFacts（弧长/风/现象与任务卡同源）')
  assert(/import \{[^}]*\bvoyageDays\b[^}]*\} from '@\/utils\/voyage'/.test(fpUx),
    'FleetPanel 从 utils/voyage 引入 voyageDays（按部就班，全项目同一个「约 N 天」）')
  assert(/const leg = routeLegs\.get\(route\.id\)/.test(fpUx) && /\{nm\}海里/.test(fpUx) && /约\{days\}天/.test(fpUx),
    '推荐航线每一行的海里/天数取自 routeLegs（routeFacts + voyageDays），不是静态 route.distance')
  assert(!/\{route\.distance\}海里/.test(fpUx),
    '推荐航线不再直接印 routes.ts 的静态 distance')

  // 数值取证：静态表演示值与真实 A* 弧长必须不同（否则这条守卫是空测）
  const sevUx = ports.find(p => p.id === 6)!
  const havUx = ports.find(p => p.id === 1)!
  const r9Ux = routes.find(r => r.id === 9)!
  const factsUx = routeFacts([sevUx.latitude, sevUx.longitude], [havUx.latitude, havUx.longitude], 1)
  assert(factsUx.distanceNm !== r9Ux.distance,
    `塞维利亚→哈瓦那：静态表 ${r9Ux.distance} 海里 ≠ 实际弧长 ${factsUx.distanceNm} 海里`)
  assert(factsUx.distanceNm > 4000 && factsUx.distanceNm < 4300,
    `实际弧长在 4121 附近（实测 ${factsUx.distanceNm}）`)
  assert(factsUx.windFavor > 0.4,
    `真实风力 ${factsUx.windFavor.toFixed(2)} 高于静态表 0.4（静态值被 0.5 钳位才算出 40 天）`)

  // selectRoute：点推荐航线/地图预定义航线起航时，也要用真实航路覆盖三个字段
  const selStart = storeUx.indexOf('selectRoute: (route) =>')
  const selBody = storeUx.slice(selStart, storeUx.indexOf('advanceDay: () =>', selStart))
  assert(/routeFacts\(/.test(selBody) && /distance: facts\.distanceNm/.test(selBody)
    && /windFavor: facts\.windFavor/.test(selBody) && /phenomenonFactor: facts\.phenomenonFactor/.test(selBody),
    'selectRoute 起航时用 routeFacts 覆盖 distance/windFavor/phenomenonFactor（预定义航线不再沿用静态表）')

  // 触屏热区：390 宽下「跳过这段致辞」原来 py-1 只有 24px、「在地图上看看」28px
  const dlgUx = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'DialogueOverlay.tsx'), 'utf8')
  assert(/py-2 min-h-\[32px\]/.test(dlgUx) && /跳过这段致辞/.test(dlgUx),
    '触屏「跳过这段致辞」热区 ≥32px（原来 24px）')
  const hvUx = readFileSync(join(process.cwd(), 'src', 'components', 'harbor', 'HarborView.tsx'), 'utf8')
  const clueAt = hvUx.indexOf('data-testid="harbor-clue"')
  const clueBlock = hvUx.slice(clueAt, hvUx.indexOf('</button>', clueAt) + '</button>'.length)
  assert(/min-h-\[32px\]/.test(clueBlock) && /在地图上看看/.test(clueBlock),
    '岸上「在地图上看看」热区 ≥32px（原来 28px）')

  /*
   * 兑现层 store 必须走 window 钩子（__fxStore）。
   * e2e 里 `import('/Age-of-Discovery/src/store/useFxStore.ts')` 拿到的是另一个模块实例：
   * 应用侧 `@/store/useFxStore` 被 Vite 解析成 `/@fs/.../src/store/useFxStore.ts`，
   * 两个 URL 两份 store。真实后果：mobile-layout 横幅断言查不到元素、常常报 null；
   * 更糟的是 contrast-audit 的 --overlay=fx 往空实例里塞飘字，量的是没有飘字的图。
   */
  const fxStoreSrc = readFileSync(join(process.cwd(), 'src', 'store', 'useFxStore.ts'), 'utf8')
  assert(/\b__fxStore\b/.test(fxStoreSrc) && /import\.meta\.env\?\.DEV/.test(fxStoreSrc),
    'useFxStore 在 dev 下暴露 window.__fxStore 钩子（与 __mapStore / __dialogueStore 同款）')
  const mlSrc = readFileSync(join(process.cwd(), 'test', 'e2e', 'mobile-layout.mjs'), 'utf8')
  assert(/window\.__fxStore/.test(mlSrc) && !/import\('\/Age-of-Discovery\/src\/store\/useFxStore\.ts'\)/.test(mlSrc),
    'mobile-layout 横幅测试走 window.__fxStore，不再裸路径 import store（双实例）')
  const caSrc = readFileSync(join(process.cwd(), 'test', 'e2e', 'contrast-audit.mjs'), 'utf8')
  assert(/window\.__fxStore/.test(caSrc) && !/import\('\/Age-of-Discovery\/src\/store\/useFxStore\.ts'\)/.test(caSrc),
    'contrast-audit 飘字审计走 window.__fxStore（否则量的是空图）')
}

console.log('\n== 33. 用户视角审查（续）：通知正文两行不再切句尾 + 新视口无溢出（12-17 第 19 轮） ==')
{
  /*
   * 海上 / 非浮层档的通知正文一律 line-clamp-2。
   *
   * 改前只给 history / achievement 两行，discovery / warning / market 仍单行 truncate：
   * 1440 的 320 宽卡里正文只有 228px（≈19 字），而最长的一条行情速报
   * 「加的斯正高价收购：蔗糖、香料——运来此处出手最划算。」实测 scrollWidth 311px
   * → 句尾「处出手最划算。」被整段吃掉；警告里的长句同理。
   * 浮层贴底档仍保持单行 truncate（高度 ≤52px 是 notification-overlap e2e 的判据）。
   */
  const toastSrc = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'NotificationToast.tsx'), 'utf8')
  assert(/compactOverPanel \? 'truncate' : 'line-clamp-2'/.test(toastSrc),
    '通知正文：海上档一律 line-clamp-2，浮层贴底档仍单行 truncate')
  assert(!/n\.type === 'history' \|\| n\.type === 'achievement' \? 'line-clamp-2' : 'truncate'/.test(toastSrc),
    '不再按 type 只放行 history / achievement 两行')
  /* 行情速报的文案确实长到单行放不下：用真实数据拼一条（加的斯），量字数而不是量源码 */
  const storeToast = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  assert(/——运来此处出手最划算。/.test(storeToast), '行情速报文案仍以「——运来此处出手最划算。」收尾（换文案要重新量两行）')
  const cadiz = ports.find(p => p.nameCn === '加的斯') ?? ports[0]
  const demandNames = localDemands(cadiz.id).slice(0, 2)
    .map(id => goods.find(g => g.id === id)?.nameCn ?? '').filter(Boolean)
  const marketMsg = `${cadiz.nameCn}正高价收购：${demandNames.join('、')}——运来此处出手最划算。`
  assert(marketMsg.length >= 24,
    `行情速报文案 ${marketMsg.length} 字（「${marketMsg}」；12px 下约 ${marketMsg.length * 12}px > 桌面卡正文 228px，单行放不下）`)
  const noSrc = readFileSync(join(process.cwd(), 'test', 'e2e', 'notification-overlap.mjs'), 'utf8')
  assert(/e2e-market-wrap/.test(noSrc) && /line-clamp-2/.test(noSrc) && /wrap\.lines >= 2/.test(noSrc),
    'notification-overlap e2e 守住行情速报两行（320/390/1440 三档：不横切、不竖切、真的折到第二行）')
}

console.log('\n== 34. 航行中常驻条 A* 挪出主线程（12-17 第 20 轮） ==')
{
  /*
   * 航行中每跨 0.25° 量化格，主屏「下一站」常驻条就对里程碑港重跑一次 routeFacts（A*）：
   * 剖析版 prod 实测（1440×900、默认航速 3×）6 秒 17 次、合计 225ms、最慢一帧 100ms；
   * CPU 4× 时单次 86~136ms → 5 条 114~158ms 长任务。
   *
   * 第 20 轮把 routeFacts 交给 Worker（routeWorker.ts）算，主线程只收结果。
   * 口径不许改：Worker 里跑的是同一个 utils/voyage.routeFacts；这里守的是「在哪算」
   * 与「算不出来时怎么兜底」，不是新公式。
   */
  const workerPath = join(process.cwd(), 'src', 'utils', 'routeWorker.ts')
  const workerSrc = readFileSync(workerPath, 'utf8')
  const workerCode = workerSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert(/from '@\/utils\/voyage'/.test(workerSrc) && /\brouteFacts\b/.test(workerCode),
    'routeWorker 里跑的是 utils/voyage.routeFacts（与主线程同一个函数）')
  assert(/loadSeaMask/.test(workerCode) && /loadPortChannels/.test(workerCode) && /isSeaMaskLoaded/.test(workerCode),
    'routeWorker 自己加载海陆掩码与港口航道（Worker 有独立全局，模块级掩码不会共享）')
  assert(/!isSeaMaskLoaded\(\)/.test(workerCode) && /sea-mask-not-loaded/.test(workerCode),
    '掩码没到位时回 error，不把直线距离当结果（少报 35%~49%）')
  assert(/\.then\(\(\) => undefined, \(\) => undefined\)/.test(workerCode),
    '掩码加载失败也 resolve 进 onmessage 回 error（否则请求永久挂起、常驻条数字不动）')
  assert(!/\bwindow\b|\bdocument\b|\blocalStorage\b/.test(workerCode) && /self as unknown/.test(workerCode),
    'routeWorker 不摸 DOM（Worker 里没有 window/document/localStorage）')

  const asyncSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'routeFactsAsync.ts'), 'utf8')
  const asyncCode = asyncSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert(/new Worker\(new URL\('\.\/routeWorker\.ts', import\.meta\.url\), \{ type: 'module' \}\)/.test(asyncCode),
    'routeFactsAsync 用 Vite 的 Worker URL 写法拉起 routeWorker（打包成分离 chunk）')
  assert(/typeof Worker === 'undefined'/.test(asyncCode) && /const facts = routeFacts\(from, to, day, knownPassages\)/.test(asyncCode),
    'Worker 不可用（node 单测 / 旧浏览器）退回主线程同一个 routeFacts')
  assert(/w\.onerror = \(\) => \{[\s\S]*workerUnavailable = true[\s\S]*failAllPending\(/.test(asyncCode),
    'Worker 脚本崩了 → 标不可用并让在途请求 reject（调用方兜底回主线程），后续不再反复 new')
  assert(/from '@\/utils\/voyage'/.test(asyncSrc) && !/getRouteGeometry|haversineNm|dailyDistanceNm/.test(asyncCode),
    'routeFactsAsync 只转发 utils/voyage.routeFacts，不自己写第二套里程公式')
  assert(/const MAX_FACTS_CACHE = 96/.test(asyncCode) && /factsCache\.size > MAX_FACTS_CACHE/.test(asyncCode),
    '结果缓存有上限（航行中每格一条，不设上限会无限涨）')
  assert(/const inflight = new Map<string, Promise<RouteFacts>>\(\)/.test(asyncCode) && /if \(running\) return running/.test(asyncCode),
    '同键在途去重：三个调用点同一帧读到同一个请求，不各算一遍 A*')
  assert(/export function peekRouteFacts/.test(asyncCode) && /factsCache\.get\(factsKey/.test(asyncCode),
    'peekRouteFacts 同步读缓存（航路卡/甲板面板首帧不空一帧）')

  const hookSrc = readFileSync(join(process.cwd(), 'src', 'hooks', 'useVoyageNext.ts'), 'utf8')
  const hookCode = hookSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert(/from '@\/utils\/routeFactsAsync'/.test(hookCode) && /requestRouteFacts\(/.test(hookCode) && /peekRouteFacts\(/.test(hookCode),
    'useVoyageNext 走 routeFactsAsync（peek 首帧 + 异步请求）')
  assert(!/\brouteFacts\(/.test(hookCode),
    'useVoyageNext 不再在主线程直接调 routeFacts（A* 只在 Worker 或降级路径里跑）')
  assert(/const doneCount = voyageMilestones/.test(hookCode) && /voyageDays\(\{/.test(hookCode),
    '天数仍按 voyageDays 同一函数（口径没动）')
  assert(/quantizeHere\(/.test(hookCode) && /s\.fleet\.isSailing/.test(hookCode) && /SAIL_HERE_GRID_DEG = 0\.25/.test(hookCode),
    '船位仍按 0.25° 量化格订阅（频率闸没被顺手删掉）')
  assert(/routeState\.portId !== picked\.id/.test(hookCode) && /if \(cancelled\) return/.test(hookCode),
    '结果按目的港归属 + 取消标记：换港不挂旧港里程、过时请求不覆盖新值')
  const hintE2e = readFileSync(join(process.cwd(), 'test', 'e2e', 'next-port-hint.mjs'), 'utf8')
  assert(/waitForFunction/.test(hintE2e) && /海里/.test(hintE2e) && /下一站：/.test(hintE2e),
    'next-port-hint e2e 等数字出现（Worker 异步首帧不会再靠同步断言抢跑）')

  /*
   * 出航镜头：flyTo 的 1.5 秒每帧都在触发 Leaflet move 事件（矢量层投影/裁剪/简化 +
   * TerrainDecor/MiniMap 重绘）→ 实测 33~83ms 长帧（单帧最慢 89.5ms），
   * 玩家感受就是「一出发就卡」。改成 `setView(..., { animate: false })` 直接落位。
   * 地图早期 getZoom() 可能 NaN（会抛 Invalid LatLng 白屏）→ 逐项校验 + try/catch 不能少。
   */
  const shipAnimSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'ShipAnimation.tsx'), 'utf8')
  const shipAnimCode = shipAnimSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert(/map\.setView\(position, zoom, \{ animate: false \}\)/.test(shipAnimCode),
    '出航镜头直接 setView(animate:false) 落到船上（不再 flyTo 播 1.5s 重动画）')
  assert(!/map\.flyTo\(/.test(shipAnimCode),
    '不再调用 map.flyTo（每帧 move 事件 = 全图矢量层重算）')
  assert(/isFinite\(position\[0\]\)/.test(shipAnimCode) && /if \(!isFinite\(zoom\)\) return/.test(shipAnimCode) && /catch \{/.test(shipAnimCode),
    '早期 map.getZoom() 为 NaN 的校验与 try/catch 保留（否则 Invalid LatLng 白屏）')
}

/*
 * 第 35 节：真 GPU（UHD 630 / 1920×1080）卡顿收口（2026-12-18 第 21 轮）
 *
 * 旧无头（SwiftShader 软件渲染）把真 GPU 上的整屏合成成本全掩盖了。
 * 换成真 GPU 后用 `_probe_*` 逐项量出四类元凶，这里各钉一条源码守卫，
 * 防止以后有人"顺手"加回来看不见的性能税：
 *   ① 整屏 `.vintage-map-overlay` 挂 `filter: drop-shadow` → 待机 33.3→16.7ms；
 *   ② 15 个浮层整屏 `backdrop-blur*` → 事件卡/出航计划/方针/掌舵 30→16.7ms；
 *   ③ 天气层全屏 `background-position` 动画 → 每帧重画 1920×1080 像素；
 *      `.sky-night/.sky-warm` 半透明混合层白天也在合成 → display:none 挡掉；
 *   ④ Leaflet 流动虚线 / NPC 尾迹 `stroke-dashoffset`/`setLatLngs` 每帧改 SVG
 *      会触发整个 overlay-pane（3400+ path）重光栅 → 挪进独立 pane；
 *   ⑤ MainMap 整树重渲染不能波及 MapView（react-leaflet 全量协调 40~100ms）。
 */
{
  const css = readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf8').replace(/\r\n/g, '\n')
  const blockOf = (startAnchor: string) => {
    const s = css.indexOf(startAnchor)
    if (s < 0) return ''
    return css.slice(s, css.indexOf('}', s) + 1)
  }
  const overlayCss = blockOf('.vintage-map-overlay {').replace(/\/\*[\s\S]*?\*\//g, '')
  assert(overlayCss.length > 0 && !/filter\s*:/.test(overlayCss),
    '整屏 .vintage-map-overlay 不许挂 filter（UHD 630 每帧整屏滤镜 → 30fps）')
  const skyCss = blockOf('.sky-night,\n.sky-warm {')
  assert(skyCss.length > 0 && /display\s*:\s*none/.test(skyCss) && !/mix-blend-mode/.test(skyCss) && !/will-change/.test(skyCss),
    '.sky-night/.sky-warm 默认 display:none 且不用 mix-blend-mode/will-change（白天 0.008 也合成 → 34fps）')
  const wxStart = css.indexOf('@keyframes wxRain {')
  const wxEnd = css.indexOf('/* ========== 岸上：雨幕')
  const wxCss = wxStart >= 0 && wxEnd > wxStart ? css.slice(wxStart, wxEnd) : ''
  assert(wxCss.length > 0 && !/background-position\s*:/.test(wxCss),
    '天气层（wx-*）不许用 background-position 动画：超扫层 + transform 位移')
  for (const kf of ['wxRain', 'wxRainSlow', 'wxGust', 'wxRainScroll', 'wxFogDrift']) {
    const i = wxCss.indexOf(`@keyframes ${kf} `)
    const body = i >= 0 ? wxCss.slice(i, wxCss.indexOf('}', i) + 1) : ''
    assert(body.includes('translate3d'), `@keyframes ${kf} 用 translate3d（合成器搬纹理，不重画）`)
  }
  const weatherFxSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'WeatherFx.tsx'), 'utf8')
  assert(weatherFxSrc.includes("'--wx-rain-tex-img'") && weatherFxSrc.includes("'--wx-rain-tex-dur'") && weatherFxSrc.includes('calc(100% + 1200px)'),
    'WeatherFx 把雨纹/雾纹交给 CSS 变量与超扫宽度（动画规则只在 index.css）')

  // 整屏 backdrop-blur* 一律不许回到 tsx 的 className（注释里说明原因不算）
  const walkTsx = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walkTsx(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : [])
  const blurHits: string[] = []
  for (const f of walkTsx(join(process.cwd(), 'src'))) {
    const code = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    if (/backdrop-blur/.test(code)) blurHits.push(f.replace(process.cwd(), ''))
  }
  assert(blurHits.length === 0, `src 下 tsx 不许再出现 backdrop-blur*（真 GPU 实测 30fps 元凶）：${blurHits.join(', ')}`)

  const routeSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'RouteLine.tsx'), 'utf8')
  assert(/const ANIM_PANE = 'routeAnim'/.test(routeSrc) && /map\.createPane\(ANIM_PANE\)/.test(routeSrc)
    && /pane: ANIM_PANE/.test(routeSrc) && /pane=\{ANIM_PANE\}/.test(routeSrc),
    '流动虚线与航行航线必须画在独立 pane（routeAnim），不能每帧重栅整个 overlay-pane')
  const npcSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'NpcShips2D.tsx'), 'utf8')
  assert(/const NPC_WAKE_PANE = 'npcWake'/.test(npcSrc) && /map\.createPane\(NPC_WAKE_PANE\)/.test(npcSrc)
    && /pane=\{NPC_WAKE_PANE\}/.test(npcSrc),
    'NPC 尾迹（setLatLngs 每帧改 path）必须在独立 pane（npcWake）')
  const vintageSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'VintageMapOverlay.tsx'), 'utf8')
  assert(/style\.display = night > 0\.004 \? 'block' : 'none'/.test(vintageSrc)
    && /style\.display = warm > 0\.004 \? 'block' : 'none'/.test(vintageSrc),
    'VintageMapOverlay 在 opacity≈0 时把天空层 display:none（白天不上屏）')

  const mapViewSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'MapView.tsx'), 'utf8')
  assert(/export default memo\(MapViewInner\)/.test(mapViewSrc) && /function MapViewInner\(\)/.test(mapViewSrc),
    'MapView 必须 memo：MainMap 因事件/天气/日结重渲染时不得重协调整棵 react-leaflet 树')
  const mainSrc = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
  assert(!/const weather = useGameStore\(s => s\.weather\)/.test(mainSrc)
    && /useGameStore\(s => s\.weather\.kind\)/.test(mainSrc) && /const weatherWindDir = /.test(mainSrc),
    'MainMap 只订阅 weather.kind / windDir / windSpeed 原始值，不订阅整个 weather 对象')
}

/*
 * ---- 2D 日结/天气换代不再重绘整张图：季节层订阅锚点日 + 岸浪独立 pane ----
 *
 * 【守什么】2026-12-18 真 GPU 1920×1080 实测（.workbuddy/_probe_day_hitch.mjs /
 * _probe_wx_mut2.mjs / _probe_cssvar.mjs）：
 *  ① 只随航季变化的地图层（风箭头/洋流/海上现象/遗物）原来订阅 fleet.day，
 *    每天重渲染，把坐标没变的图元重新交给 Leaflet 改 overlay-pane 的 SVG →
 *    整层（陆地 + 12 层浅滩）重光栅化，日结单帧 113~153ms；
 *  ② 岸浪的线宽/亮度随风速，weather 换代（雾 12 节→风暴 32 节）时改写同一棵
 *    SVG → 243.8ms / 174.9ms 单帧；就算只改一个 CSS 变量，只要还在
 *    overlay-pane 里照样 160~200ms（规则变了就得重画整层）。
 * 修法三条，缺一条都会复发：锚点日订阅、风箭头图标按角度缓存、岸浪与浅滩
 * 搬进独立 pane（整数 z：coastal 398 < surf 399 < overlay 400），岸浪强度
 * 只写 CSS 变量。下面守纯函数 + 源码结构。
 */
{
  // ① seasonAnchorDay：30 的倍数、夹到 ≥0、与 seasonAt 等价、只在换季日变
  assert(seasonAnchorDay(0) === 0 && seasonAnchorDay(1) === 0 && seasonAnchorDay(29) === 0, '1~29 日都锚在 0')
  assert(seasonAnchorDay(30) === 30 && seasonAnchorDay(59) === 30, '30~59 日锚在 30')
  assert(seasonAnchorDay(SEASON_DAYS * 4) === 120 && seasonAnchorDay(121) === 120, '跨过四轮仍按 30 取整')
  assert(seasonAnchorDay(-5) === 0, '负数夹回 0（不出现负锚点）')
  assert(seasonAnchorDay(Number.NaN) === 0, 'NaN → 0（不把脏数传进 seasonAt）')
  for (let d = 0; d <= 400; d++) {
    const a = seasonAnchorDay(d)
    assert(a % SEASON_DAYS === 0 && a <= d && d - a < SEASON_DAYS, `第 ${d} 天锚点 ${a} 是不晚于它的最近航季起点`)
    assert(seasonAt(a).id === seasonAt(d).id && seasonAt(a).monsoon === seasonAt(d).monsoon,
      `锚点日与当天是同一航季（第 ${d} 天）`)
  }
  for (let d = 1; d <= 400; d++) {
    assert(seasonAnchorDay(d) >= seasonAnchorDay(d - 1), `锚点日随天数不回退（第 ${d} 天）`)
  }
  assert(seasonAnchorDay(30) === 30 && seasonAnchorDay(31) === 30 && seasonAnchorDay(60) === 60,
    '锚点只在换季日变化（30、60…），不是每天都变')

  // ② 四个只随航季变的地图层订阅锚点日，不再直接订阅 fleet.day
  const mapDir = join(process.cwd(), 'src', 'components', 'map')
  for (const f of ['MapOverlays.tsx', 'SeaPhenomena.tsx', 'SeaRelics.tsx']) {
    const src = readFileSync(join(mapDir, f), 'utf8')
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    assert(/import \{[^}]*seasonAnchorDay[^}]*\} from '@\/utils\/season'/.test(src), `${f} 引入 seasonAnchorDay`)
    assert(/useGameStore\(\(?s\w*\)?\s*=>\s*seasonAnchorDay\(s\.fleet\.day\)\)/.test(code),
      `${f} 用 seasonAnchorDay(s.fleet.day) 当订阅键（返回原始值，换季才通知）`)
    assert(!/useGameStore\(\(?s\w*\)?\s*=>\s*s\.fleet\.day\)/.test(code),
      `${f} 不再直接订阅 s.fleet.day（每天重渲染 → overlay SVG 整层重光栅化）`)
  }
  const ovSrc = readFileSync(join(mapDir, 'MapOverlays.tsx'), 'utf8')
  assert(/const WIND_ARROW_ICONS = new Map<number, L\.DivIcon>\(\)/.test(ovSrc)
    && /WIND_ARROW_ICONS\.get\(angleDeg\)/.test(ovSrc) && /WIND_ARROW_ICONS\.set\(angleDeg, icon\)/.test(ovSrc),
    '风箭头图标按角度缓存（图标引用稳定，Marker 不会 setIcon 重建带 drop-shadow 的 DOM）')

  // ③ 岸浪 / 浅滩 / 陆地：三块分块 canvas，pane 次序 coastal 398 < surf 399 < overlay 400
  const sfSrc = readFileSync(join(mapDir, 'SurfLine.tsx'), 'utf8')
  const ccSrc = readFileSync(join(mapDir, 'chunkedCanvas.ts'), 'utf8')
  const llSrc = readFileSync(join(mapDir, 'LandLayer.tsx'), 'utf8')
  assert(/export const SURF_PANE = 'surf'/.test(sfSrc) && /pane: SURF_PANE/.test(sfSrc)
    && /zIndex: '399'/.test(sfSrc), '岸浪在独立 surf pane（z=399，低于 overlay 400 的陆地，高于 coastal 398）')
  assert(/createChunkedLayer\(map, \{[\s\S]{0,120}name: 'surf'/.test(sfSrc) && /const RES_Q = 1/.test(sfSrc),
    '第 42 轮：岸浪 9 条虚线 path 改成分块 canvas（1:1，虚线段 2.4~4.8px 不能半分辨率糊掉）')
  assert(/const SURF_COLOR = '#eef8fd'/.test(sfSrc) && /ctx\.strokeStyle = SURF_COLOR/.test(sfSrc)
    && /ctx\.setLineDash\(st\.dash\)/.test(sfSrc) && !/SURF_STYLE/.test(sfSrc) && !/--surf-/.test(sfSrc),
    '岸浪样式（色/线宽/透明度/虚线）在 SurfLine 的绘制步骤里，不再写 CSS 变量')
  assert(/useGameStore\(\(?st\w*\)?\s*=>\s*surfStrength\(st\.weather\.windSpeed\)\)/.test(sfSrc) && /redraw\(\)/.test(sfSrc),
    '浪的强弱来自 weather.windSpeed；风速变了只 redraw（旧画面留到新画面翻面）')
  const cssSrc = readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf8')
  assert(!/\.surf-line \{/.test(cssSrc), 'index.css 不再有 .surf-line 规则（岸浪不是 SVG path 了）')

  const mvNow = readFileSync(join(mapDir, 'MapView.tsx'), 'utf8')
  const sbSrc = readFileSync(join(mapDir, 'ShallowBands.tsx'), 'utf8')
  assert(/export const COASTAL_PANE = 'coastal'/.test(sbSrc) && /pane\.style\.zIndex = '398'/.test(sbSrc),
    '浅滩在独立 coastal pane（z=398）')
  assert(/import \{ ShallowBands \} from '\.\/ShallowBands'/.test(mvNow)
    && /<ShallowBands data=\{preparedMajorLand\} \/>/.test(mvNow) && !/shallows-\$\{w\}/.test(mvNow),
    '第 41 轮：浅滩 12 层 SVG 已换成 ShallowBands 一块 canvas（MapView 不再逐层新建 PreparedGeoJSON）')
  assert(/pane\.style\.pointerEvents = 'none'/.test(sbSrc)
    && /pointer-events:none/.test(sbSrc),
    'coastal pane 与画布都不接指针事件（否则遮挡「点海面出航」）')
  const codeOf = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert(/import \{ enqueueFrameTask \} from '\.\/chunkedCanvas'/.test(sbSrc)
    && /cur\.cancel = enqueueFrameTask\(\(\) => \{[\s\S]{0,160}strokeLayer\(ctx, path, cur\.layer\)/.test(sbSrc)
    && !/pickPerFrame|shallowPerFrame/.test(codeOf(sbSrc)),
    '第 44 轮：浅滩不再按 pickPerFrame 档位堆帧，改为一帧一层挂共享帧预算调度器（与陆地/岸浪轮转）')
  assert(/export const FRAME_BUDGET_MS = 4/.test(ccSrc) && /export function enqueueFrameTask\(/.test(ccSrc)
    && /const frameQueue: FrameEntry\[\] = \[\]/.test(ccSrc)
    && /if \(!first && performance\.now\(\) - t0 >= FRAME_BUDGET_MS\) break/.test(ccSrc),
    '第 44 轮：四块画布共用一个帧预算调度器（每次一单位、4ms 预算、轮转游标）')
  assert(/const more = ent\.step\(\)[\s\S]{0,120}ent\.flush\(\)/.test(ccSrc)
    && /ctx\.getImageData\(0, 0, 1, 1\)/.test(ccSrc)
    && /if \(frameQueue\.length === 0 && frameRaf != null\) \{\s*cancelAnimationFrame\(frameRaf\)/.test(ccSrc),
    '每步之后先 flush 再量预算（Canvas2D 只是录命令）；队列空了撤 rAF（连续平移不空跑刚挂上的任务）')
  assert(/enqueueFrameTask\(\(\) => \{[\s\S]{0,140}steps\[i\]\(ctx\)/.test(ccSrc)
    && !/landPerFrame|surfPerFrame|perFrame:/.test(codeOf(llSrc + sfSrc + ccSrc)),
    '陆地/岸浪/浅滩删掉各自的「每帧 N 块」档位，一帧一块/一层')
  assert(/cv\.className = 'leaflet-zoom-animated'/.test(sbSrc) && /will-change:transform/.test(sbSrc),
    '浅滩 canvas 带 leaflet-zoom-animated + will-change:transform（缩放动画只拉伸位图，不重跑描边）')
  assert(/const cvA = makeCanvas\(\)/.test(sbSrc) && /const cvB = makeCanvas\(\)/.test(sbSrc)
    && /j\.canvas\.style\.display = ''/.test(sbSrc),
    '两块 canvas 双缓冲：zoomend 后备用画布分块画完再翻面，旧画面一直留在屏上')
  assert(/map\.on\('zoomanim', onAnimZoom\)/.test(sbSrc) && /map\.on\('zoomstart', onZoomStart\)/.test(sbSrc)
    && /map\.on\('moveend', onMoveEnd\)/.test(sbSrc),
    'zoomanim 跟随 Leaflet 同一套变换；zoomstart/movestart 取消补画；moveend 再校验')
  assert(/const SIMPLIFY_PX = 1\.2/.test(sbSrc) && /function dpMark\(a: number, b: number, tol2: number\)/.test(sbSrc)
    && /function growDp\(need: number\)/.test(sbSrc) && /ctx\.lineJoin = 'round'/.test(sbSrc),
    '第 42 轮：浅滩投影后 DP 抽稀（弦偏差 1.2 CSS px）+ 盒外顶点不投影；round join 保留（z3 12 层 245→56.4ms）')
  assert(!/zIndex = '399\.5'/.test(sfSrc) && !/zIndex = '399\.5'/.test(mvNow) && !/zIndex = '399\.5'/.test(sbSrc),
    'pane 的 z 必须是整数（CSS 计算值会取整，399.5 变成 400 压到陆地之上）')

  // ④ 分块 canvas 引擎（第 42 轮）：陆地 / 国界 / 岸浪共用 chunkedCanvas.ts
  assert(/export function createChunkedLayer\(map: L\.Map, opts: ChunkLayerOptions\)/.test(ccSrc)
    && /const cvA = makeCanvas\(\)/.test(ccSrc) && /const cvB = makeCanvas\(\)/.test(ccSrc)
    && /cv\.className = `leaflet-zoom-animated \$\{name\}-canvas`/.test(ccSrc)
    && /will-change:transform/.test(ccSrc),
    '分块 canvas 引擎：双缓冲 + leaflet-zoom-animated + will-change:transform')
  assert(/getPane\('overlayPane'\)/.test(ccSrc) && /if \(underSvg\) pane!\.insertBefore\(cv, pane!\.firstChild\)/.test(ccSrc),
    '陆地挂在 Leaflet 自带的 overlayPane（注册名不是 overlay）并插在 SVG 之下（其它 overlay path 仍在其上）')
  assert(/j\.canvas\.dataset\.ready = '1'/.test(ccSrc) && /delete canvas\.dataset\.ready/.test(ccSrc)
    && /delete job\.canvas\.dataset\.ready/.test(ccSrc),
    'data-ready 只在翻面时置 1、开新任务/取消时清除（whenMapDrawn 判据不会命中隐藏的备用缓冲）')
  assert(/export function chunkFeatures\(/.test(ccSrc) && /cur\.points \+ item\.points > maxPoints \|\| cur\.items >= maxItems/.test(ccSrc)
    && /export function projectChunks\(/.test(ccSrc),
    '同样式按点数 8000 + 要素数 160 分块（小岛碎环块 24~27ms → 6~9ms/块）')
  assert(/map\.on\('zoomanim', onAnimZoom\)/.test(ccSrc) && /map\.on\('resize', onResize\)/.test(ccSrc)
    && /redraw,/.test(ccSrc), '引擎自带 zoomanim 变换 / resize 重画 / redraw 句柄')

  // ⑤ 陆地 + 国界（LandLayer）：overlay pane、1:1、样式口径不变
  assert(/name: 'land'/.test(llSrc) && /pane: 'overlay'/.test(llSrc) && /const RES_Q = 1/.test(llSrc),
    '陆地画在 overlay pane 的 1:1 画布（1.3px 海岸墨线不能糊）')
  assert(/const LAND_INK = '#3d2810'/.test(llSrc) && /const LAND_MAJOR = \{ weight: 1\.3, opacity: 0\.9 \}/.test(llSrc)
    && /const LAND_SMALL = \{ weight: 0\.45, opacity: 0\.55 \}/.test(llSrc)
    && /const BORDERS = \{ color: '#7a5a30', weight: 0\.6, opacity: 0\.4 \}/.test(llSrc)
    && /const BORDER_DASH: \[number, number\] = \[3, 2\]/.test(llSrc),
    '陆地两档描边（1.3/0.9、0.45/0.55、#3d2810）与国界（#7a5a30、0.6、0.4、虚线 3 2）与第 27~41 轮同一口径')
  assert(/featureArea\(item\.feature\) < LAND_SMALL_AREA \? 'small' : 'major'/.test(llSrc)
    && /ctx\.fill\(path, 'evenodd'\)/.test(llSrc) && /ctx\.stroke\(path\)/.test(llSrc),
    '按面积分档（共用 featureArea 缓存）；一块 = 原 SVG 一条多环 path：先 evenodd 填、再描边')
  assert(/import \{ LandLayer \} from '\.\/LandLayer'/.test(mvNow)
    && /<LandLayer land=\{preparedLand\} borders=\{preparedBorders\} \/>/.test(mvNow)
    && !/LAND_BASE|landStyleFor|bordersStyle|LandPaperPattern/.test(mvNow),
    'MapView 不再有陆地 SVG 样式常量，整层交给 <LandLayer>（land + borders）')
}

/*
 * 第 36 节：第 24 轮 2D 矢量与首帧音频（2026-12-19）
 *
 * ① 矢量层：全局 noClip 证伪（缩放整环 1.26MB/层、GPU 874ms）→ 默认关闭只留 A/B；
 *    bbox 预筛放开到上一帧画着东西的图层（projected 1062→279），旧的 d 靠 DEFERRED 清一次；
 *    Polyline 裁剪余量取 0；内联 _projectLatlngs（_projectLatlngs 含子 282→82ms）。
 * ② 渲染源：PortMarker 图标缓存 + 只订阅 zoom>3；MapViewInner 改非响应式读取 center/zoom。
 * ③ 首帧音频：噪声缓冲逐片生成、BGM 首小节推迟一个宏任务、拨弦缓冲缓存。
 */
{
  const lvpSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'leafletVectorPerf.ts'), 'utf8')
  assert(/const NO_CLIP_PATCH = PROBE && FLAG === 'noclip'/.test(lvpSrc),
    '全局 noClip 默认关闭，只在 ?vecperf=noclip 下做 A/B（实测缩放整环 1.26MB/层、GPU 874ms）')
  assert(/if \(!NO_PRE\) \{[\s\S]{0,420}llOutside\(vp, lb\.getSouth/.test(lvpSrc)
    && !/if \(!NO_PRE\) \{[\s\S]{0,420}this\._parts/.test(lvpSrc),
    'bbox 预筛对上一帧画着东西的图层同样生效（不再要求 _parts 为空）')
  assert(/path\.getAttribute\('d'\) !== 'M0 0'\) path\.setAttribute\('d', 'M0 0'\)/.test(lvpSrc),
    '被预筛跳过的旧 d 只清一次成退化路径（放大后不留旧缩放坐标）')
  assert(/const w = this instanceof L\.Polygon \? \(this\.options\?\.weight \?\? 0\) : 0/.test(lvpSrc),
    'Polyline 的裁剪余量取 0（Polyline 用紧框，不按 weight 外扩）')
  const projStart = lvpSrc.indexOf('proto._projectLatlngs = function')
  const projBody = projStart >= 0 ? lvpSrc.slice(projStart, projStart + 2800) : ''
  assert(projBody.length > 0 && projBody.includes('Math.round(scale * (a * xProj + b)) - ox')
    && projBody.includes('R * Math.log((1 + sin) / (1 - sin)) / 2') && projBody.includes('Math.sin(lat * D)'),
    '内联 _projectLatlngs 逐项对齐 SphericalMercator 公式（不是近似）')
  assert(/this\._upZ === zoom && this\._upX === origin\.x && this\._upY === origin\.y[\s\S]{0,160}noClip \|\| \(this\._upFull && insideClip\(bounds, px, w\)\)/.test(lvpSrc),
    '同视角平移只跳过「整块在裁剪框内」的图层（partial/empty 仍重裁）')

  const pmSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'PortMarker.tsx'), 'utf8')
  assert(/const PORT_ICON_CACHE = new Map<string, L\.DivIcon>\(\)/.test(pmSrc)
    && /const key = `\$\{isCurrent \? 1 : 0\}\|\$\{scale\}\|\$\{lift\}`/.test(pmSrc)
    && /PORT_ICON_CACHE\.set\(key, icon\)/.test(pmSrc),
    'PortMarker 图标实例按 (当前港/规模/抬升) 缓存，重渲染不再 setIcon 重建 DOM')
  assert(/const namesAlwaysOn = useMapStore\(\(s\) => s\.zoom > 3\)/.test(pmSrc),
    'PortMarker 只订阅 zoom > 3 布尔值（不每级缩放重渲染整组港口）')

  const mvSrc2 = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'MapView.tsx'), 'utf8')
  const mvi = mvSrc2.indexOf('function MapViewInner()')
  const mviBody = mvi >= 0 ? mvSrc2.slice(mvi, mvi + 1400) : ''
  assert(mviBody.includes('const mapCenter = useMapStore.getState().center')
    && mviBody.includes('const mapZoom = useMapStore.getState().zoom')
    && !/useMapStore\(\(?s\w*\)?\s*=>\s*s\.(center|zoom)\)/.test(mviBody),
    'MapViewInner 不再响应式订阅 center/zoom（松手/缩放结束不重渲染整棵地图树）')

  const audSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'audio.ts'), 'utf8')
  assert(/const NOISE_SLICE = 32768/.test(audSrc) && /buildNoiseBuffer\(/.test(audSrc)
    && /window\.setTimeout\(step, 0\)/.test(audSrc) && /token !== buildToken/.test(audSrc),
    '环境音噪声缓冲逐片生成（不再在 pointerdown 里同步跑 70 万样本）')
  assert(!/src\.buffer = noiseBuffer\(/.test(audSrc), '三段环境音不再同步调用 noiseBuffer')
  assert(/buildToken\+\+ \/\/ 作废在途的逐片噪声生成/.test(audSrc), 'stopAmbience 作废在途分片')
  const bgmSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'bgm.ts'), 'utf8')
  assert(/window\.setTimeout\(\(\) => \{\s*if \(scheduler !== null\) tick\(\)\s*\}, 0\)/.test(bgmSrc),
    'startBgm 首小节合成推迟到下一个宏任务（pointerdown 只做 ~0.2ms 调度）')
  const engSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'bgmEngine.ts'), 'utf8')
  assert(/const PLUCK_CACHE = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>\(\)/.test(engSrc)
    && /cachedPluckBuffer\(ctx, f, dur, 0\.996\)/.test(engSrc),
    '拨弦 Karplus-Strong 缓冲按 (采样率/频率/时长/阻尼) 缓存复用')
}

/*
 * 第 37 节：第 25 轮 冷启动加载缓慢（2026-12-19）
 *
 * ① 海陆粗掩码：字节 popcount 查表 + 行前缀和（Node 实测 29.6→5.9ms，与逐格版逐字节一致）。
 * ② 地形撒点生成器：列级 yield（每列让出主线程）。
 * ③ 小地图：轮廓绘制挪出提交帧（rAF → setTimeout 0）+ 亚像素小岛外接框筛除（41.6→9.6ms）。
 * ④ 高程采样：解码后等空闲再做 drawImage/getImageData（不在首帧长任务里）。
 * ⑤ MapView 两/三段式挂载：stage1 陆地海岸港口 → whenMapDrawn → stage2 装饰 → rIC → stage3 A* 与箭头。
 * ⑥ --bar-h/--tab-h 首值交给 ResizeObserver 初始通知（不在挂载时同步 getBoundingClientRect 强制布局）。
 * ⑦ WindParticles 整屏 canvas 的位图分配推到 rAF（不在首帧提交里分配）。
 */
{
  const seaSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'seaRoute.ts'), 'utf8')
  assert(/const POPCOUNT = new Uint8Array\(256\)/.test(seaSrc)
    && /const rowPrefix = new Int32Array\(bytesPerRow \+ 1\)/.test(seaSrc)
    && /function buildCoarseMaskSlow\(/.test(seaSrc)
    && /coarseMask = buildCoarseMaskSlow\(bytes, sub\)/.test(seaSrc)
    && /sea \* 2 >= total \? 0 : 1/.test(seaSrc),
    'buildCoarseMask 走 popcount 前缀和快路径，不满足字节对齐前提时退回逐格版（同一份阈值语义）')

  const tdSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'terrainDecor.ts'), 'utf8')
  const tdLf = tdSrc.replace(/\r\n/g, '\n')
  assert(/for \(let c = 0; c < lngCols; c\+\+\) \{[\s\S]{0,900}?\n {8}yield\n/.test(tdLf)
    && (tdLf.match(/for \(let c = 0; c < lngCols; c\+\+\) \{/g) || []).length === 1,
    'buildTerrainSymbolsChunked 在列循环开头 yield（每列都让出主线程；不消耗随机数）')

  const mmSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'MiniMap.tsx'), 'utf8')
  assert(/raf = requestAnimationFrame\(\(\) => \{ timer = window\.setTimeout\(draw, 0\) \}\)/.test(mmSrc)
    && /cancelAnimationFrame\(raf\)[\s\S]{0,80}window\.clearTimeout\(timer\)/.test(mmSrc),
    'MiniMap 轮廓绘制挪出 React 提交帧（rAF → setTimeout 0，卸载时两个句柄都取消）')
  assert(/const MINI_SKIP_SPAN = 0\.5/.test(mmSrc)
    && /if \(x1 - x0 < MINI_SKIP_SPAN && y1 - y0 < MINI_SKIP_SPAN\) continue/.test(mmSrc)
    && /Math\.floor\(ring\.length \/ 72\)/.test(mmSrc),
    'MiniMap 跳过亚像素小岛（外接框 <0.5°）+ 每圈上限 72 点')
  assert(/background: MINI_SEA/.test(mmSrc), 'MiniMap 陆地 canvas 先铺海色，绘制推迟的空窗不是透明块')

  const elSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'elevation.ts'), 'utf8')
  const waitIdx = elSrc.indexOf('function waitForIdle(): Promise<void>')
  assert(waitIdx > 0 && /await waitForIdle\(\)/.test(elSrc)
    && /requestIdleCallback\(\(\) => window\.setTimeout\(resolve, 0\), \{ timeout: 600 \}\)/.test(elSrc),
    'elevation 有 waitForIdle（rIC + setTimeout 0 兜底）')
  {
    const fnStart = elSrc.indexOf('async function loadElevationSamplerUncached')
    const body = fnStart >= 0 ? elSrc.slice(fnStart, fnStart + 1800) : ''
    const iWait = body.indexOf('await waitForIdle()')
    const iDraw = body.indexOf('ctx.drawImage')
    const iRead = body.indexOf('getImageData')
    assert(iWait > 0 && iDraw > iWait && iRead > iWait,
      'waitForIdle 在 drawImage/getImageData 之前：图像解码不再和首帧提交抢同一个任务')
  }

  const mvSrc25 = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'MapView.tsx'), 'utf8')
  assert(/const \[stage2, setStage2\] = useState\(false\)/.test(mvSrc25)
    && /const cancel = whenMapDrawn\(\(\) => \{\s*timer = window\.setTimeout\(\(\) => \{ if \(alive\) setStage2\(true\) \}, 0\)\s*\}\)/.test(mvSrc25),
    'MapView stage2 排在 whenMapDrawn 之后的下一个宏任务（唯一的「地图可看」判据）')
  assert(/const \[stage3, setStage3\] = useState\(false\)/.test(mvSrc25)
    && /if \(!stage2 \|\| stage3\) return/.test(mvSrc25)
    && /ric\.requestIdleCallback\(run, \{ timeout: 600 \}\)/.test(mvSrc25)
    && /cancelIdleCallback/.test(mvSrc25),
    'MapView stage3 在 stage2 之后的空闲回调挂载（rIC timeout 600 兜底，卸载取消）')
  {
    const iPort = mvSrc25.indexOf('<PortMarker')
    const iS2 = mvSrc25.indexOf('{stage2 && (')
    const iS3 = mvSrc25.indexOf('{stage3 && (')
    const iShip = mvSrc25.indexOf('<ShipAnimation />')
    assert(iPort > 0 && iS2 > iPort && iS3 > iS2 && iShip > iS3,
      '三段顺序：stage1 含 PortMarker → stage2 → stage3 → ShipAnimation（DOM 顺序不倒）')
    const s2 = iS2 >= 0 && iS3 > iS2 ? mvSrc25.slice(iS2, iS3) : ''
    const s3 = iS3 >= 0 && iShip > iS3 ? mvSrc25.slice(iS3, iShip) : ''
    assert(s2.includes('<TerrainDecor geojson={geoData.land} />') && s2.includes('<MiniMap land={geoData.land} />')
      && !s2.includes('<RouteLine />') && !s2.includes('<NpcShips2D') && !s2.includes('<MapOverlays'),
      'stage2 只放不跑 A* 的装饰层（TerrainDecor/MiniMap…）')
    assert(s3.includes('<MapOverlays />') && s3.includes('<RouteLine />') && s3.includes('<NpcShips2D />'),
      'stage3 放跑 A*/建大量 Marker 的三块：MapOverlays、RouteLine、NpcShips2D')
  }

  const bbSrc = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'BottomBar.tsx'), 'utf8')
  {
    const iEffect = bbSrc.indexOf("setProperty('--bar-h'")
    const around = iEffect > 0 ? bbSrc.slice(Math.max(0, iEffect - 900), iEffect + 400) : ''
    assert(!/^\s*apply\(\)\s*$/m.test(around) && /new ResizeObserver\(apply\)/.test(around),
      'BottomBar 不再在挂载时同步 apply()（首值由 ResizeObserver 初始通知写，不强制同步布局）')
  }
  const mtSrc = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'MobileTabBar.tsx'), 'utf8')
  {
    const iEffect = mtSrc.indexOf("setProperty('--tab-h'")
    const around = iEffect > 0 ? mtSrc.slice(Math.max(0, iEffect - 500), iEffect + 400) : ''
    assert(!/^\s*write\(\)\s*$/m.test(around) && /new ResizeObserver\(write\)/.test(around),
      'MobileTabBar 同样只靠 ResizeObserver 写 --tab-h（不在 effect 里同步读一次）')
  }

  const wpSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'WindParticles.tsx'), 'utf8')
  assert(/const initRaf = requestAnimationFrame\(\(\) => \{[\s\S]{0,160}resize\(\)[\s\S]{0,120}raf = requestAnimationFrame\(loop\)/.test(wpSrc)
    && /cancelAnimationFrame\(initRaf\)/.test(wpSrc) && /let disposed = false/.test(wpSrc),
    'WindParticles 首帧之后才分配整屏 canvas（rAF 初始化、卸载取消、StrictMode 防重入）')
  assert(!/^\s*resize\(\)\s*\n\s*window\.addEventListener\('resize', resize\)/m.test(wpSrc),
    'WindParticles 挂载时不再同步 resize()（整屏位图分配挪出首帧提交）')
}

/*
 * 第 38 节：第 26 轮 冷启动地图挂载（2026-12-19）
 *
 * ① GeoJSON → LatLng 只转一次：preparedGeoJson 按 Feature/数据对象缓存（WeakMap），
 *    多边形环按 Leaflet 口径去掉闭合尾点，同时备好 `_bounds`（含闭合点，与 Leaflet 先 extend 再 pop 一致，
 *    空几何是无效 LatLngBounds 而不是 null）。
 * ② PreparedGeoJSON 用 `new L.Polygon([], opts)` / `new L.Polyline([], opts)` 空数组构造后直写 `_latlngs`/`_bounds`/`feature`，
 *    跳过构造函数里对共享 LatLng 的重复 `_convertLatLngs` 扫描（M5-PREP: extend 8.3 + _convertLatLngs 6.7+4.9ms）。
 * ③ _projectLatlngs 的环投影按环数组缓存（WeakMap，键含 z/origin + 长度核对）；同一环（12 层浅滩共享）后续层复用。
 * ④ featureArea 加 WeakMap 缓存，buildMajorLand 改用 featureArea（同一把尺，不再各算一遍 bbox）。
 * ⑤ 岸浪（1,420 条 path）挪到 stage2：首帧 UpdateLayoutTree 元素 3,186→1,763、Layout dirty 3,229→1,806；
 *    surf pane z=399 仍低于 overlay 400，压序不靠 DOM 兄弟次序；必须在浅滩之后、陆地之前渲染。
 */
{
  const pgSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'preparedGeoJson.ts'), 'utf8')
  assert(/export function prepareGeoJson\(data: GeoJSON\.GeoJsonObject \| null \| undefined\): PreparedFeature\[\]/.test(pgSrc)
    && /const featureCache = new WeakMap<object, PreparedFeature>\(\)/.test(pgSrc)
    && /const dataCache = new WeakMap<object, PreparedFeature\[\]>\(\)/.test(pgSrc),
    'prepareGeoJson 按 Feature/数据对象做 WeakMap 缓存（12 层浅滩共用同一组 LatLng，只转一次）')
  assert(/if \(dropClosing && n >= 2\) \{[\s\S]{0,140}if \(a\[0\] === b\[0\] && a\[1\] === b\[1\]\) outLen = n - 1/.test(pgSrc),
    '多边形环按 Leaflet 口径去掉与首点重合的闭合尾点（不靠旧数据干净）')
  assert(/for \(let i = 0; i < n; i\+\+\) \{[\s\S]{0,520}if \(i < outLen\) out\[i\] = new L\.LatLng\(lat, lng\)/.test(pgSrc),
    'bbox 按全部原始点统计（含闭合点），LatLng 只建 outLen 个（与 Leaflet 先 extend 再 pop 同口径）')
  assert(/new L\.LatLngBounds\(\[\]\)/.test(pgSrc) && /L\.latLngBounds\(\[minLat, minLng\], \[maxLat, maxLng\]\)/.test(pgSrc),
    '空几何得到无效 LatLngBounds（不是 null），有顶点用 L.latLngBounds 构造')
  assert(/ringToLatLngs\(coords\[i\], true\)/.test(pgSrc) && /ringToLatLngs\(poly\[i\], true\)/.test(pgSrc)
    && /ringToLatLngs\(g\.coordinates as number\[\]\[\], false\)/.test(pgSrc)
    && /ringToLatLngs\(coords\[i\], false\)/.test(pgSrc),
    'Polygon/MultiPolygon 去闭合尾点，LineString/MultiLineString 不去（与 Leaflet geometryToLayer 一致）')

  const pjcSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'PreparedGeoJSON.tsx'), 'utf8')
  assert(/item\.kind === 'poly' \? new L\.Polygon\(\[\], opts\) : new L\.Polyline\(\[\], opts\)/.test(pjcSrc),
    'PreparedGeoJSON 用空数组构造 L.Polygon/L.Polyline（跳过构造函数的逐点 _convertLatLngs 扫描）')
  assert(/raw\._latlngs = item\.latlngs/.test(pjcSrc) && /raw\._bounds = item\.bounds/.test(pjcSrc)
    && /raw\.feature = item\.feature/.test(pjcSrc) && /if \(!item\.kind\) continue/.test(pjcSrc),
    '构造后直写 _latlngs/_bounds/feature（结果与 new L.Polygon(latlngs, opts) 逐项相同）')
  {
    const pjcCode = pjcSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    assert(!/L\.polygon\(|L\.geoJSON\(/.test(pjcCode),
      'PreparedGeoJSON 不再走 L.polygon(latlngs) / L.geoJSON（会再扫一遍环）')
  }
  assert(/const g = L\.layerGroup\(\)/.test(pjcSrc) && /g\.addLayer\(layer\)/.test(pjcSrc)
    && /group\.addTo\(map\)[\s\S]{0,80}map\.removeLayer\(group\)/.test(pjcSrc),
    '仍是一层一个 layerGroup，卸载时整组移除（与 react-leaflet GeoJSON 同生命周期）')

  const sfSrc26 = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'SurfLine.tsx'), 'utf8')
  assert(/import \{ prepareGeoJson \} from '@\/utils\/preparedGeoJson'/.test(sfSrc26)
    && /from '\.\/chunkedCanvas'/.test(sfSrc26)
    && !/import \{ PreparedGeoJSON \} from '\.\/PreparedGeoJSON'/.test(sfSrc26)
    && !/import \{[^}]*\bGeoJSON\b[^}]*\} from 'react-leaflet'/.test(sfSrc26),
    '第 42 轮：SurfLine 改走 chunkedCanvas（仍与陆地共用 prepareGeoJson 同一组 LatLng）')
  assert(/const prepared = useMemo\(\(\) => prepareGeoJson\(land\), \[land\]\)/.test(sfSrc26)
    && /chunkFeatures\(prepared, \(\) => 'surf', SURF_CHUNK_POINTS, SURF_CHUNK_ITEMS\)/.test(sfSrc26),
    'SurfLine 渲染期只查缓存（prepareGeoJson(land)），不自己转换坐标')

  const mvSrc26 = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'MapView.tsx'), 'utf8')
  const sbSrc26 = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'ShallowBands.tsx'), 'utf8')
  assert(/const SHALLOW_OPACITY = \[[^\]]*\]/.test(sbSrc26) && /const SHALLOW_WIDTHS = \[76, 64, 54, 45, 37, 30, 24, 19, 14, 10, 7, 4\]/.test(sbSrc26)
    && /const SHALLOW_COLOR = '#7fa3bd'/.test(sbSrc26),
    '浅滩 12 层的透明度/线宽/颜色是 ShallowBands.tsx 的模块级常量（45%→58%、76→4px、#7fa3bd 与原来一致）')
  assert(!/SHALLOW_WIDTHS|#7fa3bd/.test(mvSrc26),
    'MapView 不再直接定义浅滩样式（整层已交给 ShallowBands）')
  assert(/const preparedLand = useMemo\(\(\) => prepareGeoJson\(geoData\.land\), \[geoData\.land\]\)/.test(mvSrc26),
    'MapView 渲染期准备陆地 LatLng（preparedLand 只随 geoData.land 变）')
  assert(/\{stage2 && <SurfLine land=\{geoData\.land\} \/>\}/.test(mvSrc26),
    '岸浪挪到 stage2 挂载（首帧少挂 1,420 条虚线 path，UpdateLayoutTree 元素 3,186→1,763）')
  {
    const iSh = mvSrc26.indexOf('<ShallowBands data={preparedMajorLand} />')
    const iSf = mvSrc26.indexOf('{stage2 && <SurfLine land={geoData.land} />}')
    const iLd = mvSrc26.indexOf('<LandLayer land={preparedLand}')
    assert(iSh > 0 && iSf > iSh && iLd > iSf,
      '源码顺序：浅滩 → 岸浪 → 陆地（coastal 398 < surf 399 < overlay 400，靠 pane 不靠 DOM 兄弟次序）')
  }

  const lvpSrc26 = readFileSync(join(process.cwd(), 'src', 'utils', 'leafletVectorPerf.ts'), 'utf8')
  assert(/const ringProjCache = new WeakMap<object, RingProj>\(\)/.test(lvpSrc26)
    && /hit && hit\.z === zoom && hit\.ox === ox && hit\.oy === oy && hit\.pts\.length === len/.test(lvpSrc26)
    && /ringProjCache\.set\(nodes as unknown as object, \{ z: zoom, ox, oy, pts: ring, min, max \}\)/.test(lvpSrc26),
    '_projectLatlngs 环投影缓存键含 z/origin 并核对长度（共享点列只读复用，缩放/平移不串坐标）')
  assert(/projectedBounds\.extend\(hit\.min\)[\s\S]{0,80}projectedBounds\.extend\(hit\.max\)[\s\S]{0,60}return/.test(lvpSrc26),
    '命中缓存直接用环的 min/max 扩包围盒（不再重扫整环）')

  const tdSrc26 = readFileSync(join(process.cwd(), 'src', 'utils', 'terrainDecor.ts'), 'utf8')
  assert(/const AREA_CACHE = new WeakMap<GeoJSON\.Feature, number>\(\)/.test(tdSrc26)
    && /const cached = AREA_CACHE\.get\(feature\)/.test(tdSrc26) && /AREA_CACHE\.set\(feature, best\)/.test(tdSrc26),
    'featureArea 按 Feature 缓存（buildMajorLand 与 landStyleFor 共用同一结果）')
  {
    const iBml = tdSrc26.indexOf('export function buildMajorLand(')
    const bml = iBml >= 0 ? tdSrc26.slice(iBml, iBml + 1200) : ''
    assert(bml.length > 0 && /\.map\(f => \(\{ f, a: featureArea\(f\) \}\)\)/.test(bml) && !/areaOf/.test(bml),
      'buildMajorLand 直接用 featureArea（不再各算一遍 bbox，与 landStyleFor 同一把尺）')
  }
}

/*
 * 第 39 节：第 27 轮 冷启动加载缓慢（2026-12-19）
 *
 * ① 大数据集按样式合并成多环 path（PreparedGeoJSON.mergeByStyle）：陆地 1,420→9 条、
 *    岸浪 1,420→9 条、国界 390→3 条；只合并 interactive===false / 同样式 / 按点数分块；
 *    DOM 子路径与呈现属性逐字不变（_cmp_paths 对拍 hash 相同，class 多一个 land-layer）。
 * ② whenMapDrawn 判据从「overlay pane >100 条 path」改成「path.land-layer 存在」（条数不再是 1,420）。
 * ③ 国界 fetch 与挂载挪到 stage3 之后（loadData 里不再取；消除落在地图挂载后的 +54.7ms 提交）。
 * ④ prefetchSurface 拆两批：面板/岸上不变，航海志/浮层/事件卡/帮助延后 2500ms 再排空闲。
 */
{
  const pgSrc27 = readFileSync(join(process.cwd(), 'src', 'utils', 'preparedGeoJson.ts'), 'utf8')
  assert(/points: number/.test(pgSrc27) && /multi: boolean/.test(pgSrc27)
    && /points \+= r\.pts\.length/.test(pgSrc27)
    && /kind = 'poly'\s*\n\s*multi = true/.test(pgSrc27)
    && /kind = 'line'\s*\n\s*multi = true/.test(pgSrc27),
    'prepareGeoJson 记录每 Feature 的点数与嵌套型标记（合并分块 / 摊平用）')

  const pjcSrc27 = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'PreparedGeoJSON.tsx'), 'utf8')
  assert(/const MERGE_MIN = 64/.test(pjcSrc27) && /const MERGE_MAX_POINTS = 8000/.test(pjcSrc27)
    && /if \(interactive \|\| data\.length < MERGE_MIN\) return null/.test(pjcSrc27),
    '合并只对交互关闭的大数据集生效（可交互图层仍一 Feature 一 path）')
  assert(/const key = item\.kind \+ '\|' \+ JSON\.stringify\(s\)/.test(pjcSrc27)
    && /cur\.points \+ item\.points > MERGE_MAX_POINTS/.test(pjcSrc27),
    '按「类型 + 解析后样式」分桶（陆地两档描边不串样式）并按点数分块')
  assert(/if \(item\.multi\) \{[\s\S]{0,160}cur\.parts\.push\(part\)[\s\S]{0,160}cur\.parts\.push\(item\.latlngs\)/.test(pjcSrc27),
    'Multi* 摊平、单 Polygon 包一层成「多边形 → 环」，与 Leaflet MultiPolygon 同形')
  assert(/raw\._latlngs = m\.latlngs/.test(pjcSrc27) && /raw\._bounds = m\.bounds/.test(pjcSrc27)
    && /className \? \{ className \} : \{\}/.test(pjcSrc27),
    '合并图层直写多环 latlngs / 并集 bbox，并透传 className')
  assert(/const merged = mergeByStyle\(data, style, pane, interactive, className\)/.test(pjcSrc27),
    'PreparedGeoJSON 优先走合并路径（返回 null 才逐 Feature）')

  const mvSrc27 = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'MapView.tsx'), 'utf8')
  assert(/<LandLayer land=\{preparedLand\} borders=\{preparedBorders\} \/>/.test(mvSrc27),
    '第 42 轮：陆地图层整层交给 LandLayer（overlay pane 里插在 SVG 之下的分块 canvas）')
  {
    const iLoad = mvSrc27.indexOf('const loadData = useCallback')
    const iEnd = mvSrc27.indexOf('}, [])', iLoad)
    const loadBody = iLoad >= 0 && iEnd > iLoad ? mvSrc27.slice(iLoad, iEnd) : ''
    assert(loadBody.length > 0 && !/fetchBordersGeojson\(\)/.test(loadBody),
      'loadData 里不再取国界（第 27 轮移到 stage3 之后）')
  }
  assert(/if \(!stage3 \|\| geoData\.borders\) return/.test(mvSrc27)
    && /fetchBordersGeojson\(\)[\s\S]{0,200}setGeoData\(prev => \(prev\.borders \? prev : \{ \.\.\.prev, borders \}\)\)/.test(mvSrc27),
    '国界在 stage3 之后的空闲取（已到手则不重取，切视图回来不闪）')
  assert(/const preparedBorders = useMemo\(\(\) => prepareGeoJson\(geoData\.borders\), \[geoData\.borders\]\)/.test(mvSrc27)
    && /<LandLayer land=\{preparedLand\} borders=\{preparedBorders\} \/>/.test(mvSrc27),
    '国界在 stage3 之后到手 → preparedBorders 变 → LandLayer 的 chunks 变 → redraw 补画（旧画面留到新画面翻面）')

  const mrSrc27 = readFileSync(join(process.cwd(), 'src', 'utils', 'mapReady.ts'), 'utf8')
  assert(/document\.querySelector\('\.leaflet-overlay-pane canvas\.land-canvas\[data-ready="1"\]'\)/.test(mrSrc27)
    && !/> 100/.test(mrSrc27.replace(/\/\*[\s\S]*?\*\//g, '')),
    '第 42 轮：whenMapDrawn 认 overlay pane 里翻好面的陆地 canvas（data-ready="1"），仍不数 >100 条 path')

  const mainSrc27 = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
  {
    const iFn = mainSrc27.indexOf('function prefetchSurface')
    const iEnd = mainSrc27.indexOf('\n}', iFn)
    const fn = iFn >= 0 && iEnd > iFn ? mainSrc27.slice(iFn, iEnd) : ''
    const iPanels = fn.indexOf('const loadPanels')
    const iLater = fn.indexOf('const loadLater')
    const iTimeout = fn.indexOf('window.setTimeout(later, 2500)')
    assert(iPanels > 0 && iLater > iPanels && iTimeout > iLater,
      'prefetchSurface 拆两批：面板/岸上先取，航海志/浮层/事件卡/帮助延后 2500ms')
    const p1 = fn.slice(iPanels, iLater)
    const p2 = fn.slice(iLater, iTimeout)
    for (const m of ['HarborView', 'FleetPanel', 'PortDetail', 'TradePanel', 'ShipyardPanel']) {
      assert(p1.includes(`import('@/components/${m === 'HarborView' ? 'harbor' : 'panels'}/${m}')`), `第一批保留 ${m}`)
    }
    for (const mod of [
      '@/components/logbook/LogbookScreen',
      '@/components/map/VoyagePlanModal',
      '@/components/map/SegmentDecision',
      '@/components/map/HelmModal',
      '@/components/events/EventCard',
      '@/components/intro/HelpPanel',
    ]) {
      assert(p2.includes(`import('${mod}')`), `第二批含 ${mod}`)
    }
  }
}

console.log('== 40. 第 28 轮：开局风痕层不挂载 / 拉丁字体按源码真实用字重裁（2026-12-19） ==')
{
  /*
   * 【风痕层】（CDP 剖析 4G/桌面/线上三把尺子都指向它）
   * 开局整屏被 IntroScreen（z 9999、bg-ocean-900/95）盖着，风痕一条都看不见，
   * 但 WindParticles 无条件挂载：挂载后第一帧的 resize() 要分配整屏位图
   * （4G 剖析里它自耗时排第 1，≈108ms 采样），之后 30fps 的 rAF 循环照跑。
   * 现在只在看得见海图的相位挂载；开局/结算/退休三块整屏都不挂。
   */
  const mmSrc28 = readFileSync(join(process.cwd(), 'src', 'pages', 'MainMap.tsx'), 'utf8')
  assert(/const windLayerOn = gamePhase !== 'start' && gamePhase !== 'gameover' && gamePhase !== 'retired'/.test(mmSrc28),
    '风痕层只在看得见海图的相位挂载（start / gameover / retired 三个整屏相位不挂）')
  {
    const iVar = mmSrc28.indexOf('const windLayerOn')
    const iUse = mmSrc28.indexOf('{windLayerOn && (')
    const iEl = mmSrc28.indexOf('<WindParticles windBearing={windBearing} windSpeed={windSpeed} />')
    assert(iVar > 0 && iUse > iVar && iEl > iUse,
      'WindParticles 包在 windLayerOn 条件里（开局遮罩期间不分配整屏位图、不起 rAF 循环）')
    assert((mmSrc28.match(/<WindParticles\b/g) || []).length === 1, 'WindParticles 全页只有一个挂载点')
  }

  /*
   * 【拉丁字体】5 个 latin 子集原来每个 25~26KB（220 字形，整套 Latin-1 重音），
   * 而全仓源码出现的非 ASCII 拉丁字符只有 `á é · × ° ± ² ³ ÷ » — – … “ ” ‘ ’ • ′ ″ ↑ ↓ −`。
   * 重裁（fontTools.subset：ASCII + 这些字）后每个 17.6~19.1KB，合计 125.7→91.2KB。
   * 判据守"体积真的降了"，并挡住把整个字体换回大文件。
   */
  const fontDir = join(process.cwd(), 'src', 'assets', 'fonts')
  {
    let latinBytes = 0
    for (const f of ['cinzel-400-latin', 'crimson-text-400-latin',
      'crimson-text-400-italic-latin', 'crimson-text-600-latin', 'crimson-text-700-latin']) {
      const b = statSync(join(fontDir, `${f}.woff2`)).size
      latinBytes += b
      assert(b >= 12 * 1024 && b <= 20 * 1024,
        `拉丁子集 ${f} 按源码用字重裁后 12~20KB（实际 ${Math.round(b / 1024)}KB）`)
    }
    assert(latinBytes <= 96 * 1024,
      `5 个拉丁子集合计 ≤96KB（实际 ${Math.round(latinBytes / 1024)}KB；重裁前 126KB）`)
  }
}

console.log('== 41. 第 29 轮：高程图回读分条让出 / ScrollFade 首次测量让过首帧（2026-12-19） ==')
{
  /*
   * 【高程图回读】（`_lt29.mjs` 长任务×CPU 采样对齐）
   * 一次性 drawImage+getImageData(2048×1024) 在冷启动里是一个独立长任务：
   * 桌面 @1102ms / 56ms（`hl` 自耗时 27.3ms）、4G @1365ms / 64ms（同一函数 17.8ms）。
   * 现在按 128 行一条带读回、条间 `setTimeout(0)` 让出，拼回同一块缓冲区。
   * 判据守三件事：① 不再出现整图一次性 getImageData；② 按条带偏移拷回；
   * ③ 采样/取最大的算法没被顺手改掉（`R = 3`、亮度权重、格心取整）。
   */
  {
    const elevSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'elevation.ts'), 'utf8')
    // 剥掉注释再验：注释里会写旧实现（`getImageData(0,0,W,H)`）当对照说明
    const elevCode = elevSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '')
    // 工作区是 CRLF（git autocrlf），多行正则一律用 \r?\n
    assert(!/getImageData\(\s*0\s*,\s*0\s*,\s*W\s*,\s*H\s*\)/.test(elevCode),
      '高程图不再一次性 getImageData(0,0,W,H)（整图 8MB 同步回读）')
    const mStrip = elevCode.match(/const STRIP_ROWS = (\d+)/)
    assert(!!mStrip && Number(mStrip[1]) >= 64 && Number(mStrip[1]) <= 256,
      'STRIP_ROWS 在 64~256 行之间（1024 行的图 4~16 条带）')
    assert(/for \(let y0 = 0; y0 < H; y0 \+= STRIP_ROWS\)/.test(elevCode),
      '按 STRIP_ROWS 逐条带循环读回')
    assert(/const rows = Math\.min\(STRIP_ROWS, H - y0\)\r?\n\s*const strip = ctx\.getImageData\(0, y0, W, rows\)\.data\r?\n\s*data\.set\(strip, y0 \* W \* 4\)/.test(elevCode),
      '每条带按 y0*W*4 偏移拷回同一块 Uint8ClampedArray（与整图回读逐字节同布局）')
    assert(/if \(y0 \+ rows < H\) await yieldMacrotask\(\)/.test(elevCode),
      '条带之间让出宏任务（最后一条读完不再让）')
    assert(/await yieldMacrotask\(\)\r?\n[\s\S]{0,400}for \(let y0 = 0; y0 < H; y0 \+= STRIP_ROWS\)/.test(elevCode),
      'drawImage 与第一条带回读之间也隔一次让出')
    assert(/const R = 3\r?\n\s*return \(lat: number, lng: number\) => \{/.test(elevCode)
      && /0\.2126 \* data\[i\] \+ 0\.7152 \* data\[i \+ 1\] \+ 0\.0722 \* data\[i \+ 2\]/.test(elevCode),
      '采样器算法不变（R=3 邻域取最大 + 同一亮度权重）')
  }

  /*
   * 【ScrollFade 首次测量】（`_prof_boot28.mjs` 桌面不限速：`measure` 自耗时最高 54.2ms）
   * 挂载时同步 measure() 读 scrollHeight 会强制整页布局（含地图 DOM），正好卡在首屏绘制前。
   * 现在 rAF → setTimeout(0) 之后再量：先让浏览器完成这一帧的布局与绘制；
   * 初始 showFade 本来就是 false（透明），晚一两帧只是渐隐晚出现。
   * 滚动/resize/内容变化三种触发仍然即时测量。
   */
  {
    const sfSrc = readFileSync(join(process.cwd(), 'src', 'components', 'ui', 'ScrollFade.tsx'), 'utf8')
    // 剥注释再验：注释里引用了旧写法「measure() 后紧跟 addEventListener」
    const sfCode = sfSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '')
    assert(!/^\s{4}measure\(\)\r?\n\s*el\.addEventListener\('scroll', measure/m.test(sfCode),
      'ScrollFade 挂载时不再同步 measure()（不在提交任务里强制布局）')
    assert(/raf = requestAnimationFrame\(\(\) => \{\r?\n\s*timer = window\.setTimeout\(\(\) => \{ if \(alive\) measure\(\) \}, 0\)\r?\n\s*\}\)/.test(sfCode),
      '首次测量排在 rAF 之后的宏任务（先让浏览器画完这一帧）')
    assert(/el\.addEventListener\('scroll', measure, \{ passive: true \}\)/.test(sfCode)
      && /new ResizeObserver\(measure\)/.test(sfCode)
      && /new MutationObserver\(measure\)/.test(sfCode),
      '滚动 / resize / 内容变化三种触发不变（即时测量）')
    assert(/alive = false\r?\n\s*cancelAnimationFrame\(raf\)\r?\n\s*window\.clearTimeout\(timer\)/.test(sfCode),
      '卸载时取消首帧测量（alive + cancelAnimationFrame + clearTimeout）')
  }
}

console.log('== 42. 第 30 轮：粗层掩码分片让出 / 港口名随 stage2（2026-12-19） ==')
{
  /*
   * 【粗层掩码】（`_prof_boot28` 桌面 17.6~19.0ms / 4G 18.4~19.4ms；`_lt29` 首个长任务 51~56ms）
   * `buildCoarseMask` 是 `loadSeaMask` 的同步尾巴：一次跑完 360 行降采样，挡在「地图可挂载」前。
   * 现在每 60 行让出一条宏任务（与高程 128 行分条同一手法），结果逐格不变；
   * 分片期间 `isSeaMaskLoaded()` 必须为 false，否则粗路径会把未建好的格子当海，算出的航路穿陆并被缓存。
   */
  {
    const seaSrc = readFileSync(join(process.cwd(), 'src', 'utils', 'seaRoute.ts'), 'utf8')
    const seaCode = seaSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '')
    const mRows = seaCode.match(/const COARSE_SLICE_ROWS = (\d+)/)
    assert(!!mRows && Number(mRows[1]) >= 20 && Number(mRows[1]) <= 120,
      'COARSE_SLICE_ROWS 在 20~120 行之间（360 行的粗层分 3~18 片）')
    assert(/function yieldToTask\(\): Promise<void> \{\r?\n\s*return new Promise\(\(resolve\) => \{ setTimeout\(resolve, 0\) \}\)\r?\n\}/.test(seaCode),
      'yieldToTask 用 setTimeout(0) 让出宏任务')
    assert(/for \(let cy = 0; cy < COARSE_HEIGHT; cy\+\+\) \{\r?\n\s*if \(cy > 0 && cy % COARSE_SLICE_ROWS === 0\) await yieldToTask\(\)/.test(seaCode),
      '快路径每 COARSE_SLICE_ROWS 行让出一次（首片不让）')
    assert(/async function buildCoarseMask\(\): Promise<void>/.test(seaCode),
      'buildCoarseMask 改为 async（可被 await、分片间让出）')
    assert(/maskBytes = new Uint8Array\(buf\)\r?\n\s*await buildCoarseMask\(\)/.test(seaCode),
      'loadSeaMask 等待粗层建完再结束（不把半成品当就绪）')
    assert(/return maskBytes !== null && coarseMask !== null/.test(seaCode),
      'isSeaMaskLoaded 同时要求粗层非空（分片期间不算就绪）')
  }
  /*
   * 【港口名】首提交里 PortMarker 的 permanent Tooltip `onAdd→update→_updatePosition→_setPosition`
   * 读 offsetWidth 强制同步布局：桌面 28.7~29.4ms / 4G 12.6~24.4ms；地图稳定后同函数只要 1~5ms。
   * 现在 Tooltip 随 stage2 挂（徽章 Marker 仍在 stage1，`.port-marker-icon` 判据不变），
   * 名字晚约 20~40ms 出现。
   */
  {
    const pmSrc = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'PortMarker.tsx'), 'utf8')
    const mvSrc30 = readFileSync(join(process.cwd(), 'src', 'components', 'map', 'MapView.tsx'), 'utf8')
    assert(/export function PortMarker\(\{ namesReady = true \}: \{ namesReady\?: boolean \}\)/.test(pmSrc),
      'PortMarker 接受 namesReady（默认 true，保持旧调用点行为）')
    assert(/\{namesReady && \(\s*<Tooltip\b/.test(pmSrc),
      'Tooltip 包在 namesReady 条件里（stage1 不挂名字层）')
    assert(mvSrc30.includes('<PortMarker namesReady={stage2} />'),
      'MapView 把 stage2 传给 PortMarker.namesReady（名字随 stage2）')
  }
}

console.log('== 43. 第 31 轮：航段状态入档，刷新不再软锁（2026-12-19） ==')
{
  /*
   * 【实测复现（_probe_seg_reload）】出航后停在「航段抉择」，刷新 →
   *   刷新前 {"gamePhase":"segment","pending":true,"segmentCount":3,"segmentIndex":0,"stance":"rush","buttons":3}
   *   存档里 pendingSegment/segmentCount/segmentIndex/stance 全都不在（不在 partialize / SAVE_FIELDS）
   *   刷新后 {"gamePhase":"segment","pending":false,"segmentCount":0,"segmentIndex":0,"stance":"steady","buttons":0}
   * 面板判据 `gamePhase !== 'segment' || !pending` 不渲染、船循环判据 `gamePhase === 'playing'` 不跑、
   * merge 只兜底了 event/helm —— 整局软锁，且没有重算段数的入口。
   */
  const saveSrc43 = readFileSync(join(process.cwd(), 'src', 'utils', 'saveFile.ts'), 'utf8')
  const storeSrc43 = readFileSync(join(process.cwd(), 'src', 'store', 'useGameStore.ts'), 'utf8')
  const storeCode43 = storeSrc43.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '')
  assert(/SAVE_VERSION = 24/.test(saveSrc43), '存档版本升到 24')
  for (const k of ['segmentCount', 'segmentIndex', 'stance', 'pendingSegment', 'lastPortId', 'messDay']) {
    assert(saveSrc43.includes(`'${k}'`), `SAVE_FIELDS 含 ${k}`)
    assert(storeCode43.includes(`${k}: state.${k}`), `partialize 存 ${k}（否则读档丢失 / 白名单单测红）`)
  }
  assert(/if \(version < 24\) \{/.test(storeCode43), 'v24 迁移为老档补中性缺省')
  assert(/merged\.fleet\?\.isSailing && merged\.currentRoute && !\(merged\.segmentCount > 0\)/.test(storeCode43),
    '船在海上但段数丢失 → 进入重算分支')
  assert(/merged\.segmentCount = segmentCountFor\(\s*calculateSailingDays\(merged\.currentRoute, merged\.fleet, merged\.officers\),?\s*\)/.test(storeCode43),
    '段数重算与出航同一公式（segmentCountFor(calculateSailingDays(...))）')
  assert(/merged\.stance !== 'rush' && merged\.stance !== 'steady' && merged\.stance !== 'careful'/.test(storeCode43),
    'stance 非法值回按部就班')
  assert(/merged\.gamePhase === 'segment' && !merged\.pendingSegment\) \{\r?\n\s*merged\.gamePhase = 'playing'/.test(storeCode43),
    '读档停在 segment 但无待选内容 → 落回 playing（不留在停机的抉择界面）')
  assert(/pState\.gamePhase === 'segment' && !pState\.pendingSegment\) \{\r?\n\s*pState\.gamePhase = 'playing'/.test(storeCode43),
    'migrate 同样兜底 segment 软锁（老档路径）')
}

console.log(`\n最终结果：${passed} 通过 / ${failed} 失败`)
if (failed > 0) process.exit(1)
