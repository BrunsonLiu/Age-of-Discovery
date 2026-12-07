/**
 * 名船员的特长公式——**单一来源**。
 *
 * 【为什么要有这个文件】
 * 修理费在代码里出现过三处：港口面板的按钮、面板里每艘船的报价、store 里的结算。
 * 三处各算一遍，就必然出现"按钮写 150、扣 90"这类事故——而这个项目最硬的一条
 * 规矩是**屏幕上的数字必须等于实际发生的变化**。
 *
 * 所以凡是被 UI 和结算共用的特长，公式只写在这里，两边都调它。
 * 每加一条都问一句：这个数字会不会同时出现在两个地方？
 * 会，就进这个文件；不会（只在结算里出现的概率、只在日志里出现的文案），
 * 就地写在 store 里，不必绕一圈。
 */
import { GAME_BALANCE } from '@/data/gameConfig'
import { portFaction } from '@/data/factions'

/** 船匠：靠港修理费六折（自己动手，只算料钱） */
export const CARPENTER_COST_MUL = 0.6
/**
 * 修理某艘船需要多少金。
 *
 * 向上取整：0.6 折之后如果出现半金，宁可多收半金也不能少收——
 * 少收会让"耐久 1 点、金币刚好差 1"的边界反复出现，玩家点不动却看不出去哪了。
 *
 * @param damage 需要修复的耐久点数
 * @param hasCarpenter 船匠（木匠马蒂亚斯）在船
 */
export function repairCost(damage: number, hasCarpenter: boolean, serviceMul = 1): number {
  const raw = damage * GAME_BALANCE.REPAIR_COST_PER_DURABILITY
  return Math.ceil(raw * (hasCarpenter ? CARPENTER_COST_MUL : 1) * serviceMul)
}

/*
 * ── 王室的两条特权 ─────────────────────────────────────────────
 *
 * 【为什么抽成函数、而不是在调用处乘一下】
 * 修理费/补给价在界面与结算各出现一次（港口面板的按钮、store 的扣款）。
 * 只要有一处漏乘，屏幕上就是"按钮写 150、扣 135"——本项目最硬的一条规矩。
 * 所以倍率只能由这里给，调用处只负责把"当前港 + 声望"传进来。
 *
 * 【王室港到底是哪几座】perks 文案原来写"塞维利亚/加的斯/卡塔赫纳"，
 * 而 PORT_FACTION 里归 crown 的其实有 9 座（哈瓦那、圣胡安、塞维利亚、埃尔米纳、
 * 开普敦、果阿、卡塔赫纳、韦拉克鲁斯、加的斯）。按真实归属写，文案改成"王室港"。
 */
export const CROWN_SERVICE_MUL = 0.9
export const CROWN_SERVICE_REP = 60
export const CROWN_ESCORT_MUL = 1.25
export const CROWN_ESCORT_REP = 30

/** 当前港的修理/补给折扣：王室港 + 王室声望 ≥60 → 九折；别处一律 1 */
export function portServiceMul(portId: number | null | undefined, crownRep = 0): number {
  if (portId == null || crownRep < CROWN_SERVICE_REP) return 1
  return portFaction(portId) === 'crown' ? CROWN_SERVICE_MUL : 1
}

/** 护送类委托在王室的赏金倍率：声望 ≥30 时 +25% */
export function escortRewardMul(taskType: string, crownRep = 0): number {
  return taskType === 'escort' && crownRep >= CROWN_ESCORT_REP ? CROWN_ESCORT_MUL : 1
}

/** 商人：委托赏金 +25%（她替你谈价） */
export const MERCHANT_REWARD_MUL = 1.25

/**
 * 航海士：靠港补给半价（60 → 30 金，粮水份量不变）。
 *
 * 【为什么不是"淡水消耗 -20%"】试过，做不到。
 * 起始船队 15 人，淡水基础消耗 `ceil(15×0.15)=3` 份/天，打八折是 2.4，
 * 再取整还是 3 —— **百分比减免在这个量级会被取整直接吃掉**：
 * 面板上写 -20%，实际一份都没省。改到"未取整前乘倍率"也不行，
 * 因为 1.5×0.8=1.2 与 1.5 都向上取整成 2。
 * 所以航海士的加成改成**离散的一次性动作**：补给这件商品他谈得下价。
 * （顺带记一笔：胖厨子的"食物 -20%"在 15 人船队上有同样的问题，
 * 已在《航海图》记忆里记为待修的既有缺陷——那是另一条线，本轮不动。）
 */
export const NAVIGATOR_SUPPLY_COST_MUL = 0.5

/**
 * 完成一条委托实际到手的金币。
 *
 * 委托卡上写着多少，结算就给多少 —— 所以显示处和结算处都必须调这一个函数。
 * 面板上有三处要显示赏金（任务面板的列表、任务面板的浮动提示、港口面板的可接任务），
 * 各抄一遍 `reward.gold` 的话，商人在船时就是"卡片写 480、到账 600"。
 */
export function taskGold(gold: number, hasMerchant: boolean, escortMul = 1): number {
  return Math.round(gold * (hasMerchant ? MERCHANT_REWARD_MUL : 1) * escortMul)
}

/**
 * 一次补给的实际花费。
 *
 * 港口面板的按钮上写着这个数字，store 里扣的也是这个数字——同一个函数。
 * @param hasNavigator 航海士（巴托洛梅乌）在船
 */
export function supplyCost(baseCost: number, hasNavigator: boolean, serviceMul = 1): number {
  return Math.round(baseCost * (hasNavigator ? NAVIGATOR_SUPPLY_COST_MUL : 1) * serviceMul)
}

/**
 * 航线情报的实际价格：**显示与结算的唯一来源**。
 *
 * 【为什么必须抽出来】store 里原本写着 `hasScholar ? INTEL_COST / 2 : INTEL_COST`，
 * 而 VoyagePlanModal 的按钮直接印 `GAME_BALANCE.INTEL_COST`。
 * 于是学者伊莲在船时：界面写"买通老船长 · 80 金"，点下去只扣 40；
 * 金币在 40~79 之间时按钮还会被 `disabled` 挡掉 —— 明明买得起。
 * 一个数字出现在两个地方，就一定会分叉。这是本项目最硬的一条规矩的反例。
 *
 * @param hasScholar 学者伊莲在船（半价）
 * @param scholarsRep 学者公会声望。≥30 也是半价，与船员半价**不叠加**（只打一次折）——
 *   两条都写成 50% 时叠成 25% 会变成白送，而阵营面板上两处都写着"半价"。
 */
export const INTEL_HALF_MUL = 0.5
export const SCHOLAR_PERK_REP = 30
export function intelCost(hasScholar: boolean, scholarsRep = 0): number {
  const half = hasScholar || scholarsRep >= SCHOLAR_PERK_REP
  return Math.round(GAME_BALANCE.INTEL_COST * (half ? INTEL_HALF_MUL : 1))
}

/** 厨子：靠港补给的食物多给一半（他认识贩子，也看得出哪一桶咸肉还没坏） */
export const COOK_SUPPLY_FOOD_MUL = 1.5

/**
 * 一次补给到手多少粮、多少水。
 *
 * 【厨子的特长为什么从「食物消耗 -20%」改成这个】
 * 试过按比例减消耗，做不到：
 * 起始船队 15 人，粮 `ceil(15×0.1)=2` 份/天，打八折 = 1.6，**取整还是 2**。
 * 面板上印着"省粮 20%"，实际一份都没省。
 * 换成"每天固定减 1 份"更糟：它把基数从 2 压到 1，
 * **抢行的相对耗粮从 1.5 倍变成 2 倍** —— 长航段上"抢行又省又快"这条设计结论直接被推翻
 * （实测 1200 海里段的账本从"省粮水"翻转成"费粮水"）。
 *
 * 结论：**任何让个位数基数变小的减免，都会扭曲以倍率表达的方针经济。**
 * 所以厨子的收益挪到一个离散动作上：补给时多拿粮。
 * 20 → 30 份是看得见的一次性差额，不参与任何每日速率的计算。
 */
export function supplyAmounts(
  baseAmount: number,
  opts: { hasCook: boolean },
): { food: number; water: number } {
  return {
    food: Math.round(baseAmount * (opts.hasCook ? COOK_SUPPLY_FOOD_MUL : 1)),
    water: baseAmount,
  }
}

/**
 * 一次招募实际招几人、花几金 —— **按钮上写的与 store 扣的唯一定义**。
 *
 * 【为什么必须抽出来】原来按钮写死「+5人 · 50 金」，而 store 里
 * `actualCount = min(5, maxCrew - crew)`：船满员前最后一批**必然不满 5 人**。
 * 开局旗舰 15/20 → 第一批正好 5 人；但被风暴/坏血病打死几个人之后
 * （18/20 只剩 2 个空位）按钮仍写「+5人 · 50 金」：
 *   · 手里 30 金 → 按钮是灰的，明明 2 人只需 20 金，招得起；
 *   · 手里 50 金 → 点下去扣 20 得 2 人，屏幕上写着 50/5。
 * 两个方向都是「屏幕数字 ≠ 实际变化」。
 *
 * 空位为 0 时返回 `{ count: 0, cost: 0 }`（调用方据此写「满员」，不渲染按钮）。
 *
 * @param crew 现有船员
 * @param maxCrew 该船定员
 * @param perPerson 每人价（CREW_COST_PER_PERSON）
 * @param batch 一批想招几人（DEFAULT_RECRUIT_COUNT）
 */
export function recruitOffer(
  crew: number,
  maxCrew: number,
  perPerson: number,
  batch: number,
): { count: number; cost: number } {
  const count = Math.max(0, Math.min(batch, maxCrew - crew))
  return { count, cost: count * perPerson }
}

/**
 * 「船上的人」的展示顺序：**要到危险线的人排最前**，其余保持上船顺序。
 *
 * 【为什么需要】这一栏原来直接用 store 里的数组（= 上船先后）。但忠诚 ≤ 25
 * 的人这趟就可能走，而他可能排在第五个、要滚动才看得到；玩家先看到的是
 * 三个忠诚 80 的老伙计，然后某天发现人少了一个 —— 读起来像 bug。
 * 排序规则一旦看不见，界面就没有可解释性。
 *
 * 只把危险的人提上来、不打乱其余次序：资历仍是一条能读的线
 * （每一行旁边就写着"第 N 天上船"）。
 *
 * @param roster 任意带 loyalty 的列表（CrewMember）
 */
export function sortCrewByRisk<T extends { loyalty: number }>(roster: readonly T[]): T[] {
  const risky: T[] = []
  const rest: T[] = []
  for (const m of roster) (m.loyalty <= GAME_BALANCE.CREW_LOYALTY_RISK ? risky : rest).push(m)
  return risky.length === 0 ? [...roster] : [...risky, ...rest]
}

/** 翻译官：事件里的派系好感 +50% */
export const INTERPRETER_FACTION_MUL = 1.5

/** 探险家：探索类事件的金币与声望收益 +30% */
export const PATHFINDER_DISCOVERY_MUL = 1.3
