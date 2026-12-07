import type { CrewCharId, EventOutcome, Fleet, FactionId } from '@/types'
import { applyTraitToOutcome, getTrait } from '@/data/traits'
import { scaleOutcomeMagnitude } from './segment'
import { INTERPRETER_FACTION_MUL, PATHFINDER_DISCOVERY_MUL } from './crewPerks'
import { factionShiftForOutcome } from './eventEngine'

/**
 * 事件结果的最终调整。
 *
 * 这个模块存在的唯一理由：**屏幕上显示的数字必须等于实际发生的变化**。
 *
 * 之前的问题是调整发生在结算时刻（store.applyEventOutcome），
 * 而结算屏读的是未调整的原始数据——玩家看到「-10 食物」，
 * 实际扣了 15（抢行姿态 ×1.45）。这在别的游戏里也许能接受，
 * 但这游戏的卖点之一就是「因果可预测」，显示与实际不符会直接摧毁它。
 *
 * 所以调整被提取成一条流水线，三步按固定顺序执行：
 *   掷出 raw → adjustOutcome（姿态/特质/大副）→ clampOutcomeToFleet（资源不足时按实际可扣量显示）
 * 结果对象一路带到结算屏，也一路带到 applyEventOutcome —— 同一个对象，不再二次加工。
 */

export interface OutcomeAdjustContext {
  /** 姿态的事件强度倍率（抢行 ×1.45 / 按部就班 ×1.0 / 谨慎 ×0.5） */
  stanceMagnitudeMul: number
  /** 船长特质（铁壁/魅力/医生…） */
  trait: string | null | undefined
  /** 是否有大副在船（士气打击减半） */
  hasQuartermaster: boolean
  /**
   * 在船船员 id —— 只用来结算他们的**特长**。
   *
   * 【为什么需要这个字段】`crewChars.ts` 里 8 个船员每条都写了 perk
   * （"船员流失减半"、"缴获 +50%"…），但实测**只有 cook 和 purser 真的生效**，
   * 其余 6 条是纯文本承诺。玩家花 200~400 金雇人，买到的是一个说法。
   * 这里把船员的特长也接进结算流水线，和姿态/特质/大副同一处生效，
   * 保证"预览的数字 = 结算的数字 = 描述的效果"三者是同一个来源。
   */
  crewIds?: readonly CrewCharId[]
  /**
   * 事件类型（GameEvent.type）。炮手的「击退海盗时的缴获 +50%」只对 pirate 生效，
   * 靠这个字段区分；不传时按"不适用"处理，不会误伤其他事件。
   */
  eventType?: string
  /**
   * 这个选项挂的是哪个小游戏（`EventChoice.miniGame`）。
   *
   * 【为什么 eventType 不够】「击退海盗」和「掉头跑掉」都是 pirate 事件，
   * 靠 type 分不出赢没赢；`isPirateRepelled` 要的是 `choiceMiniGame === 'boarding'`。
   * 少了这个字段，海盗那条派系规则一次都不会命中。
   */
  choiceMiniGame?: string
}

/**
 * 把「这个行为让谁记了你一笔」并进结果。
 *
 * 【为什么必须在这里做】这条规则原来写在 store 的 `addEventLog` 里 ——
 * 一个「写日志」的函数在偷偷改声望。而结算屏读的是 `outcome.factionChange`，
 * 击退海盗 / 走私赚钱这两条的增减**从来没进过这个字段**：
 * **屏上「四方态度」整块不出现，账上王室 −6、兄弟会 +10。**
 * 「数字在骗我」里最狠的一种不是数字错，是根本没有数字。
 *
 * 规则本身仍只在 `eventEngine.factionShiftForOutcome` 一处，这里只做合并，
 * 让**预览芯片 / 结算屏 / 实际结算**拿到的是同一个对象。
 *
 * 姿态倍率不缩放它（`scaleOutcomeMagnitude` 只动六个资源字段）：
 * 「抢行会不会让王室更记恨你」不是幅度问题——记恨就是记恨。
 */
export function withFactionShift(outcome: EventOutcome, ctx: OutcomeAdjustContext): EventOutcome {
  if (!ctx.eventType) return outcome
  const shift = factionShiftForOutcome({
    eventType: ctx.eventType,
    choiceMiniGame: ctx.choiceMiniGame,
    goldChange: outcome.goldChange,
  })
  if (shift.crown === 0 && shift.brethren === 0) return outcome
  const prev = outcome.factionChange ?? {}
  return {
    ...outcome,
    factionChange: {
      ...prev,
      crown: (prev.crown ?? 0) + shift.crown,
      brethren: (prev.brethren ?? 0) + shift.brethren,
    },
  }
}

/**
 * 把掷出的原始结果调整成最终结果。
 *
 * 顺序有讲究：先按姿态缩放（幅度），再按特质修正（方向性减免），
 * 最后是大副弹压（只砍士气）。每一步都是「乘」或「减半」，
 * 所以顺序不同结果会差 1 点——固定下来，别让后人乱改。
 */
export function adjustOutcome(raw: EventOutcome, ctx: OutcomeAdjustContext): EventOutcome {
  /*
   * 0. 「谁记了你一笔」先并进来。
   *
   * 位置只要在**翻译官那一步之前**就成立（+50% 得作用到它）。
   * 放在最前面是因为它不参与幅度缩放 —— `scaleOutcomeMagnitude` 只动六个资源字段，
   * 抢行不会让王室更记恨你。
   */
  const raw2 = withFactionShift(raw, ctx)

  // 1. 姿态缩放：事件「是什么」由随机数决定，「有多惨」由玩家姿态决定
  const scaled = scaleOutcomeMagnitude(raw2, ctx.stanceMagnitudeMul)

  // 2. 特质修正：铁壁减耐久损、魅力增士气、医生减船员损
  let adjusted = applyTraitToOutcome(scaled, ctx.trait)

  // 3. 大副弹压：一切士气打击减半（哗变、海盗、坏血病都算）
  if (ctx.hasQuartermaster && adjusted.moraleChange < 0) {
    adjusted = { ...adjusted, moraleChange: Math.ceil(adjusted.moraleChange / 2) }
  }

  /*
   * 4. 船员特长。
   *
   * 【为什么放在最后】它和大副弹压是同一类"按人次减伤"，放在特质之后，
   * 才能和"医生减船员损"叠加成 1/4 而不是互相覆盖 —— 两个人都雇了就该叠。
   *
   * 目前只接了水手长（船员流失减半）。他的 perk 原文是
   * 「船员流失减半（战斗/坏血病/绝望离船的 crew 损失打五折）」，
   * 而 crewChange 恰好是这三类事件共用的那一个字段，所以一条规则覆盖三种来源。
   * 用 ceil 而不是 floor：-3/2 取 -1 而不是 -2，和上面大副那条口径一致。
   */
  const crew = ctx.crewIds ?? []
  if (crew.includes('boatswain') && adjusted.crewChange < 0) {
    adjusted = { ...adjusted, crewChange: Math.ceil(adjusted.crewChange / 2) }
  }

  /*
   * 炮手：「击退海盗时的缴获 +50%（战胜结局的金币收益）」。
   * 只对 pirate 事件、且只放大**正**的金币变化 —— 打输了赔钱不该赔更多，
   * 那是把 perk 变成 debuff，是最容易写出来的那种假实现。
   */
  if (crew.includes('gunner') && ctx.eventType === 'pirate' && adjusted.goldChange > 0) {
    adjusted = { ...adjusted, goldChange: Math.round(adjusted.goldChange * 1.5) }
  }

  /*
   * 黑旗向导的后半条：「走私交易收益 +20%」。
   * perk 原文拆成两件事——遭遇率 -15%（在 utils/eventEngine）和走私收益 +20%（这里）。
   * 同样只放大正收益。
   */
  if (crew.includes('corsair') && ctx.eventType === 'smuggle' && adjusted.goldChange > 0) {
    adjusted = { ...adjusted, goldChange: Math.round(adjusted.goldChange * 1.2) }
  }

  /*
   * 探险家：「探索类事件的金币与声望收益 +30%」。
   *
   * 赫罗尼莫学士改的是**从发现里换到多少东西**，不是遇到多少发现
   * （后者是随船学者 scholar 的活，走 eventEngine 的触发率，两件事不重叠）。
   * 金币与声望分开判正负：探索事件也可能是"挖出一座空坟"赔了钱，
   * 那种结局不该被放大。
   */
  if (crew.includes('pathfinder') && ctx.eventType === 'discovery') {
    if (adjusted.goldChange > 0) {
      adjusted = { ...adjusted, goldChange: Math.round(adjusted.goldChange * PATHFINDER_DISCOVERY_MUL) }
    }
    const fame = adjusted.fameChange ?? 0
    if (fame > 0) {
      adjusted = { ...adjusted, fameChange: Math.round(fame * PATHFINDER_DISCOVERY_MUL) }
    }
  }

  /*
   * 5. 翻译官：「事件里的派系好感 +50%」。
   *
   * 【为什么从 store 挪到这里】它原来写在 `applyEventOutcome` 的派系循环里 ——
   * 也就是说**只有账本乘了 1.5，屏上印的还是原值**：
   * 「四方态度」写 +6，实际加了 9。测试一直是绿的，因为那条测试直接调
   * `applyEventOutcome` 读 `factionRep`，量的正是"账本那一侧"，
   * 而玩家看的是另一侧。同一条 perk 必须在预览/结算屏/结算共用的那条流水线里。
   *
   * 只放大**正的**变化。负的变化（走私被王室记账）不动 —— 把惩罚也放大，
   * 这条 perk 就成了 debuff，那是"看起来在加成、其实在扣分"的假实现。
   * 同一课在炮手（缴获 +50%）那儿已经吃过一次了。
   */
  if (crew.includes('interpreter') && adjusted.factionChange) {
    const boosted: Partial<Record<FactionId, number>> = { ...adjusted.factionChange }
    for (const key of Object.keys(boosted) as FactionId[]) {
      const v = boosted[key] ?? 0
      if (v > 0) boosted[key] = Math.round(v * INTERPRETER_FACTION_MUL)
    }
    adjusted = { ...adjusted, factionChange: boosted }
  }

  return adjusted
}

/**
 * 天赋这一次**具体做了什么**（反事实：把天赋摘掉，用同一条流水线再算一遍）。
 *
 * 【为什么必须把它显示出来】五个天赋的效果全都实现了（商界血脉走 priceMultiplier，
 * 铁壁/魅力/医生走 applyTraitToOutcome，探险家走事件触发率），但**没有一处显示**。
 * 玩家在开局花了一次点击选它，此后整局都看不到它起过作用 ——
 * 一次看不见后果的选择，在心理上等于没选。更糟的是他会据此认为
 * "后面那些选择大概也一样"，从而不再认真对待任何一个。
 *
 * 航段姿态已经有一模一样的处理（outcomeAdjustDelta + 横幅"这一段的风险被放大到 1.45 倍"），
 * 天赋照同一套做：**只说它省了什么，不夸大**。
 *
 * @returns null = 这个天赋在本次结算里没有生效（例如铁壁遇到的是加耐久的好事）
 */
export interface TraitEffect {
  traitId: string
  /** 给玩家看的一句话，例如「铁壁舰长 · 少损 4 点耐久」 */
  text: string
  /** 受影响量的绝对值合计，用来判断值不值得显示 */
  magnitude: number
}

export function traitEffect(
  raw: EventOutcome,
  ctx: OutcomeAdjustContext,
): TraitEffect | null {
  if (!ctx.trait) return null
  const withTrait = adjustOutcome(raw, ctx)
  const without = adjustOutcome(raw, { ...ctx, trait: null })

  const dur = (without.durabilityChange ?? 0) - (withTrait.durabilityChange ?? 0)
  const crew = (without.crewChange ?? 0) - (withTrait.crewChange ?? 0)
  const morale = (withTrait.moraleChange ?? 0) - (without.moraleChange ?? 0)
  const magnitude = Math.abs(dur) + Math.abs(crew) + Math.abs(morale)
  if (magnitude === 0) return null

  const name = getTrait(ctx.trait)?.name ?? ctx.trait
  // 只描述**主要**那一项：一次事件里三条同时变化的情况几乎不存在，
  // 而罗列三条会把一行说明变成一张表。
  let detail = ''
  if (Math.abs(dur) >= Math.abs(crew) && Math.abs(dur) >= Math.abs(morale) && dur !== 0) {
    detail = `少损 ${Math.abs(dur)} 点耐久`
  } else if (Math.abs(crew) >= Math.abs(morale) && crew !== 0) {
    detail = `少损 ${Math.abs(crew)} 名船员`
  } else if (morale !== 0) {
    detail = `多得 ${Math.abs(morale)} 点士气`
  }
  if (!detail) return null
  return { traitId: ctx.trait, text: `${name} · ${detail}`, magnitude }
}

/**
 * 单船属性变化的「实际生效量」。
 *
 * 耐久/船员是**逐船**结算的：一条船耐久 5，事件扣 7，实际只扣 5（归零）。
 * 结算屏显示的是所有船的**合计**实际变化，所以这里必须逐船算完再求和，
 * 否则会出现「显示 -14，实际 -15」这种对不上账的情况。
 */
export function effectiveShipDelta(
  ships: Fleet['ships'],
  delta: number,
  kind: 'durability' | 'crew',
): number {
  if (delta === 0) return 0
  let total = 0
  for (const ship of ships) {
    const cur = kind === 'durability' ? ship.durability : ship.crew
    const max = kind === 'durability' ? ship.maxDurability : ship.maxCrew
    const next = Math.max(0, Math.min(max, cur + delta))
    total += next - cur
  }
  return total
}

/**
 * 按当前资源把结果「截断」到实际能发生的幅度。
 *
 * 只剩 3 罐淡水却遇到「-10 淡水」时，实际只会扣 3。
 * 结算屏显示 -3 才是诚实的；显示 -10 再在结算时被悄悄截断，
 * 是玩家最恨的那种「数字在骗我」。
 */
export function clampOutcomeToFleet(
  outcome: EventOutcome,
  fleet: Fleet,
  moraleMax: number,
  /**
   * 当前四方好感。给了就按「离 ±100 还剩多少」截断 ——
   * 王室已经 96 的时候，屏上写 +10 而实际只加 4，是同一类谎话，
   * 只不过要玩很久才撞得到。不给时按"没有上限"处理（老调用点行为不变）。
   */
  factionRep?: Partial<Record<FactionId, number>>,
): EventOutcome {
  const neg = (want: number, have: number) => (want < 0 ? Math.max(want, -have) : want)
  const pos = (want: number, have: number, cap: number) =>
    want > 0 ? Math.min(want, Math.max(0, cap - have)) : want

  /* 阵营：上下限都是 ±100，按当前值截断 */
  let factionChange = outcome.factionChange
  if (factionChange && factionRep) {
    const capped: Partial<Record<FactionId, number>> = {}
    for (const key of Object.keys(factionChange) as FactionId[]) {
      const want = factionChange[key] ?? 0
      const have = factionRep[key] ?? 0
      capped[key] = want < 0 ? Math.max(want, -100 - have) : Math.min(want, 100 - have)
    }
    factionChange = capped
  }

  return {
    ...outcome,
    factionChange,
    goldChange: neg(outcome.goldChange, fleet.gold),
    foodChange: neg(outcome.foodChange, fleet.food),
    waterChange: neg(outcome.waterChange, fleet.water),
    moraleChange: outcome.moraleChange < 0
      ? neg(outcome.moraleChange, fleet.morale)
      : pos(outcome.moraleChange, fleet.morale, moraleMax),
    fameChange: outcome.fameChange === undefined
      ? undefined
      : neg(outcome.fameChange, fleet.fame),
    durabilityChange: effectiveShipDelta(fleet.ships, outcome.durabilityChange, 'durability'),
    crewChange: effectiveShipDelta(fleet.ships, outcome.crewChange, 'crew'),
  }
}

/**
 * 这次调整是否真的改动了数值——用来决定要不要给玩家一个提示。
 * 「抢行让你多赔 5 个金币」值得说；「按部就班，一切照旧」不值得占屏。
 */
export function outcomeAdjustDelta(raw: EventOutcome, adjusted: EventOutcome): {
  changed: boolean
  magnitude: number
} {
  const keys = ['goldChange', 'foodChange', 'waterChange', 'moraleChange', 'durabilityChange', 'crewChange'] as const
  let magnitude = 0
  for (const k of keys) {
    const a = (raw[k] ?? 0) as number
    const b = (adjusted[k] ?? 0) as number
    if (a !== b) magnitude += Math.abs(b - a)
  }
  return { changed: magnitude > 0, magnitude }
}
