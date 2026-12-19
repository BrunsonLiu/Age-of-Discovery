/**
 * 存档的导出 / 导入（纯前端，零服务端）。
 *
 * 【为什么必须先有这个】
 * 存档只落在 localStorage：清缓存、换设备、无痕模式 = 全丢。
 * 一旦游戏开始承诺「日志会一页页变厚」，那就是在承诺一份**累积资产**，
 * 而资产随时可能消失就是句假话。Flash 时代 4399 那批小游戏靠手动拷 .sol
 * 事后补救，我们可以从一开始就给一个能带走的 JSON 文件。
 *
 * 【为什么不重新序列化 state】
 * 导出的就是 localStorage 里 persist 写下的**原文**（{state, version}）。
 * 重新组装一份等于引入第二套口径，任何漏字段、类型漂移都只有玩家会撞上；
 * 原文交给同一份 migrate / merge 读回去，和刷新页面走的是完全同一条路径。
 *
 * 【为什么导入要按白名单过滤】
 * persist 的 merge 是 `{...current, ...persisted}`。恶意或误编辑的文件里
 * 若写了 `setActivePanel: 123`，会把 store 的 action 函数覆盖掉，整个界面崩。
 * 只放行 partialize 认可的字段，函数永远留在 current 里。
 */

import type { PersistStorage, StorageValue } from 'zustand/middleware'

export const SAVE_KEY = 'age-of-discovery-save'
/** 与 useGameStore.ts 的 persist version 保持一致；升版本时两处一起改 */
export const SAVE_VERSION = 24

/**
 * 持久化用的 key-value 后端（浏览器里就是 localStorage）。
 *
 * 抽成接口是为了两件事：① 单测能塞一个"写就抛"的假后端；
 * ② 存档读写的**失败路径**必须由一个地方兜住（见 createSafeStorage）。
 */
export interface SaveKV {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/**
 * 把任意 KV 包成"永不抛错"的 KV。
 *
 * 【为什么必须包】zustand 5 的 persist 直接调用 `storage.setItem(...)`，
 * **没有任何 try/catch**（见 node_modules/zustand/middleware.js 的 setItem）。
 * 于是只要 localStorage 抛一次 —— 存储被策略禁用、配额满、某些无痕模式 ——
 * 异常就会顺着 `set()` 冒到触发它的那个动作里（推进一天、买一件货），
 * 而 React 事件里抛出去的异常等于**整个界面白屏**，玩家连"为什么"都看不到。
 *
 * 代价是这一局不再落盘。那也比整局崩掉强：读不回来还能重开，
 * 白屏之后玩家只会以为这游戏坏了。
 *
 * @param kv 真后端；传 null（SSR / 隐私设置直接不给对象）时全部走空实现
 * @param onError 第一次失败时回调一次（用于给玩家一句话），之后不再打扰
 */
export function createSafeStorage(
  kv: SaveKV | null,
  onError?: (op: 'get' | 'set' | 'remove', err: unknown) => void,
): SaveKV {
  let reported = false
  const report = (op: 'get' | 'set' | 'remove', err: unknown) => {
    if (reported) return
    reported = true
    try { onError?.(op, err) } catch { /* 回调自己炸了也不能再抛回去 */ }
  }
  return {
    getItem(key) {
      if (!kv) return null
      try { return kv.getItem(key) } catch (e) { report('get', e); return null }
    },
    setItem(key, value) {
      if (!kv) return
      try { kv.setItem(key, value) } catch (e) { report('set', e) }
    },
    removeItem(key) {
      if (!kv) return
      try { kv.removeItem(key) } catch (e) { report('remove', e) }
    },
  }
}

/** 所有活动中的合并存储的「外部改写 → 丢弃待写缓存」回调（见 applySaveText） */
const coalescedResetters = new Set<() => void>()

/**
 * 航行时**每帧都在变**的存档字段。
 *
 * `shipPosition` / `routeProgress` 由 SailingController 的 rAF 循环每帧写入
 * （实测航行中约 113 次/秒），其余字段只在玩家动作、过天、到港时才变。
 * 合并写入只对「除这两项之外全都没变」的 set 生效（见 createCoalescedSaveStorage）。
 */
export const FRAME_VOLATILE_SAVE_FIELDS = ['shipPosition', 'routeProgress'] as const

/** 逐帧字段的合并落盘间隔（毫秒）：最多丢 1 秒的船位，换掉 113 次/秒的整份序列化 */
export const FRAME_SAVE_COALESCE_MS = 1000

/**
 * 把 persist 的存储包一层「逐帧字段合并写入」。
 *
 * 【为什么需要】zustand 的 persist 把**每一次** `set()` / `setState()` 都当成
 * 整份存档变更：`partialize` → `JSON.stringify(整份)` → `localStorage.setItem`。
 * 而 SailingController 的帧循环每帧写两次 state（船位 + 航线进度），实测航行中
 * **113 次/秒** 整份序列化 + 写盘（6 秒 681 次、2.1MB 字符串）。存档晚期的日志 /
 * 事件簿比开局大一个量级，这个数字还会涨。
 *
 * 【判据：除逐帧字段外全都同引用】partialize 是浅拷贝——没变的切片保留原引用，
 * 所以 `Object.is` 逐键比对（跳过 `volatileKeys`）就能区分「只有船在动」和
 * 「存档真的变了」。前者**不序列化**、只记下最新值并在一秒后补写一次；
 * 后者同步写盘——买入、过天、到港、写日志的落盘时机与之前完全一致，
 * 不依赖任何延迟，导出/读档的 e2e 断言不受影响。
 *
 * 【兜底：trailing flush + pagehide】被合并的写一定会调度一次尾写（不会只记不写）；
 * 页面隐藏 / 卸载时立即补写，关闭标签页最多丢 1 秒船位（船位本来也由
 * `routeOrigin + routeProgress` 决定，读档后 SailingController 会按位置反推里程）。
 */
export function createCoalescedSaveStorage<S>(
  inner: PersistStorage<S>,
  options: { delayMs?: number; volatileKeys?: readonly string[] } = {},
): PersistStorage<S> {
  const delayMs = options.delayMs ?? FRAME_SAVE_COALESCE_MS
  const volatile = new Set<string>(options.volatileKeys ?? FRAME_VOLATILE_SAVE_FIELDS)
  let lastWritten: StorageValue<S> | null = null
  let pending: { name: string; value: StorageValue<S> } | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  /**
   * 外部直接改写了存档（目前只有导入 applySaveText：写 localStorage → reload）时，
   * 必须丢掉这边的待写缓存：否则 pagehide 的兜底 flush 会把内存里的旧进度
   * 盖回刚导入的那份档上（e2e 实测：导入 gold=7777，刷新后读回旧值 21000）。
   * 重置后 lastWritten 为空 → 下一次 set 也会同步写，不会继续拿旧值做比较。
   */
  const reset = () => {
    if (timer) { clearTimeout(timer); timer = null }
    pending = null
    lastWritten = null
  }
  coalescedResetters.add(reset)

  const writeNow = (name: string, value: StorageValue<S>) => {
    lastWritten = { state: value.state, version: value.version }
    void inner.setItem(name, value)
  }
  const flush = () => {
    if (timer) { clearTimeout(timer); timer = null }
    const p = pending
    pending = null
    if (p) writeNow(p.name, p.value)
  }
  /** 除逐帧字段外的所有键都还是同一份引用？（版本号不同也算变了） */
  const onlyVolatileChanged = (prev: StorageValue<S> | null, next: StorageValue<S>): boolean => {
    if (!prev) return false
    if (prev.version !== next.version) return false
    const a = (prev.state ?? {}) as Record<string, unknown>
    const b = (next.state ?? {}) as Record<string, unknown>
    for (const k of Object.keys(b)) {
      if (volatile.has(k)) continue
      if (!Object.is(a[k], b[k])) return false
    }
    for (const k of Object.keys(a)) {
      if (volatile.has(k)) continue
      if (!(k in b)) return false
    }
    return true
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', flush)
    window.addEventListener('visibilitychange', () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') flush()
    })
  }

  return {
    getItem(name) {
      const res = inner.getItem(name)
      // 异步存储（Promise）不做合并：原样透传
      if (res && typeof (res as PromiseLike<StorageValue<S> | null>).then === 'function') return res
      lastWritten = (res as StorageValue<S> | null) ?? null
      return res
    },
    setItem(name, value) {
      if (onlyVolatileChanged(lastWritten, value)) {
        pending = { name, value }
        if (!timer) {
          timer = setTimeout(() => {
            timer = null
            const p = pending
            pending = null
            if (p) writeNow(p.name, p.value)
          }, delayMs)
        }
        return
      }
      if (timer) { clearTimeout(timer); timer = null }
      pending = null
      writeNow(name, value)
    },
    removeItem(name) {
      if (timer) { clearTimeout(timer); timer = null }
      pending = null
      lastWritten = null
      return inner.removeItem(name)
    },
  }
}

/**
 * 导入白名单 = persist 的 partialize 字段表。
 * 两份清单由 test/logic.test.ts 的一致性断言守着，改一处忘另一处会直接测试失败。
 */
export const SAVE_FIELDS = [
  'fleet', 'currentRoute', 'routeProgress', 'routeOrigin', 'waypoint',
  // V24：航段状态、上次来港、当日加餐标记 —— 刷新后不丢段、不丢方针、不软锁
  'segmentCount', 'segmentIndex', 'stance', 'pendingSegment', 'lastPortId', 'messDay',
  'shipPosition', 'simSpeed', 'completedTasks', 'activeTasks', 'eventLog',
  'discoveredPorts', 'gamePhase', 'tutorialStep', 'seenHistoricalEvents',
  'lastEventDay', 'marketStock', 'seenMarketTips', 'victoryDay', 'eventFlags',
  // V21：最近触发过的事件 id（防重复滑动窗口，见 eventEngine.RECENT_EVENT_WINDOW）
  'recentEvents',
  'stats', 'achievements', 'pendingVoyage', 'routeIntel', 'rivals', 'rivalNews',
  'officers', 'factionRep', 'crewRoster', 'notoriety', 'pendingHelm',
  'helmAdvance', 'weather', 'dialogueSeen', 'gameMode',
  'logbook', 'claimedVictories', 'collectedDebris', 'collectedRelics', 'knownPassages',
  // V22：已向学者公会报呈过的遗物（见 utils/donation）
  'donatedRelics',
  // 2026-11-12 开局国别与它那条传说（V17 加的字段；老存档读到 undefined 由 merge 补 null）
  'nation', 'collectedLegends', 'storyDone', 'lastTributeDay', 'tributes',
] as const

export interface SaveFile {
  version: number
  state: Record<string, unknown>
}

export type ParseResult =
  | { ok: true; value: SaveFile }
  | { ok: false; error: string }

/**
 * 校验一份存档文本。
 *
 * 拒绝"来自未来"的版本：旧客户端不认识新字段，硬读会静默丢掉玩家的日志页。
 * 允许更旧的版本：persist 的 migrate 会逐版本补齐，这正是它存在的意义。
 */
export function parseSaveText(text: string): ParseResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: '这不是存档文件：内容无法解析（请选择导出的 .json）' }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: '这不是存档文件：格式不对' }
  }
  const obj = raw as Record<string, unknown>
  if (typeof obj.version !== 'number' || !Number.isFinite(obj.version)) {
    return { ok: false, error: '存档缺少版本号，无法安全读入' }
  }
  if (obj.version > SAVE_VERSION) {
    return { ok: false, error: `这份存档来自更新的版本（v${obj.version}），当前是 v${SAVE_VERSION}，导入会丢东西，已拒绝` }
  }
  const state = obj.state
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    return { ok: false, error: '存档里没有游戏数据' }
  }
  const s = state as Record<string, unknown>
  const fleet = s.fleet
  if (!fleet || typeof fleet !== 'object' || typeof (fleet as Record<string, unknown>).gold !== 'number') {
    return { ok: false, error: '存档不完整：缺少舰队数据' }
  }

  const filtered: Record<string, unknown> = {}
  for (const key of SAVE_FIELDS) {
    if (key in s) filtered[key] = s[key]
  }
  // 新字段在老存档里不存在：交给 migrate 补，这里不擅自编造
  return { ok: true, value: { version: obj.version, state: filtered } }
}

/** localStorage 里的存档原文；没有存档时返回 null（由 UI 提示） */
export function readSaveText(): string | null {
  if (typeof localStorage === 'undefined') return null
  return localStorage.getItem(SAVE_KEY)
}

/** 导出：原样下载 persist 写下的那串 JSON */
/**
 * 导出文件名。
 *
 * 【日期的时区】用**本地日期**，不是 toISOString()。toISOString 是 UTC：
 * 东八区 00:00~07:59 导出时文件名会写成"昨天"，玩家按文件名找存档会以为拿错了。
 * `now` 可注入，单测用固定日期守住这条。
 */
export function saveFileName(day: number, now: Date = new Date()): string {
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  return `航海日志-第${day}天-${stamp}.json`
}

export function downloadSave(): boolean {
  const text = readSaveText()
  if (!text) return false
  const parsed = parseSaveText(text)
  const fleet = parsed.ok ? (parsed.value.state.fleet as Record<string, unknown> | undefined) : undefined
  const day = typeof fleet?.day === 'number' ? fleet.day : 0
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = saveFileName(day)
  document.body.appendChild(a)
  a.click()
  a.remove()
  // 立刻 revoke 在部分浏览器会截断下载；留到下一个宏任务再释放
  setTimeout(() => URL.revokeObjectURL(url), 0)
  return true
}

/**
 * 导入：写回 localStorage，由调用方 reload 触发 rehydrate + migrate。
 * 不在写入后手工 setState —— 那样会绕开版本迁移，等于第二条读档路径。
 */
export function applySaveText(text: string): ParseResult {
  const parsed = parseSaveText(text)
  if (!parsed.ok) return parsed
  if (typeof localStorage === 'undefined') {
    return { ok: false, error: '当前浏览器不允许本地存储，无法导入' }
  }
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(parsed.value))
  } catch {
    return { ok: false, error: '写入本地存储失败（可能是隐私模式或空间不足）' }
  }
  // 刚写的这份才是磁盘上的真相：让 persist 的合并缓存放掉待写旧值，
  // 否则 reload 触发的 pagehide flush 会把旧进度盖回去
  for (const r of coalescedResetters) r()
  return parsed
}
