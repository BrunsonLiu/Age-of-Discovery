/*
 * 在 node 里把**真的**海陆掩码喂进 A*，让 sim 脚本量到玩家真走的那条路。
 *
 * 【为什么必须做这件事】
 * `routePath` 找不到海路时会退化成**大圆直线**（"宁可穿陆也不要卡死玩家"）。
 * 浏览器里掩码是异步加载的，页面能等；node 里不装掩码，`getRouteGeometry`
 * 永远是直线，于是 sim 报的"海里"比玩家实走的短 —— 天数跟着短、金/天跟着虚高。
 *
 * 实测（2026-12-11，装掩码前后逐条比）：
 *   卡塔赫纳→圣胡安   751 → 771 海里（+2.7%）
 *   里斯本→埃尔米纳  2157 → 2903 海里（+35%）
 * 所以旧口径下「埃尔米纳线 32 金/天」是假的，真值约 24 金/天。
 *
 * 【写法抄谁】抄 `test/logic.test.ts` 里那条守遗物可达性的写法：
 * 把 `public/data/sea-mask.bin` 塞进一个假的 fetch，再 `loadSeaMask('')`。
 * 港口航道 `port-channels.json` 一起装 —— 塞维利亚这类河口港没有它就出不了港，
 * A* 会给出一条"从上游硬穿陆地"的路，比不装掩码更离谱。
 *
 * 【为什么装完要把 fetch 换回去】sim 脚本后面还要跑别的逻辑，
 * 留一个改了全局 fetch 的副作用在进程里，等于给后来人埋雷。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isSeaMaskLoaded, loadPortChannels, loadSeaMask } from '../../src/utils/seaRoute'

const readFromPublic = (rel: string): Buffer => readFileSync(join(process.cwd(), 'public', rel))

/**
 * 装上真掩码（+ 港口航道）。重复调用是安全的：装过一次就直接返回。
 *
 * @returns 真的装上了没有。写日志时把它打出来 —— 静默失败会让整份报告退回旧口径。
 */
export async function installNodeSeaMask(): Promise<boolean> {
  if (isSeaMaskLoaded()) return true
  const origFetch = globalThis.fetch
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input)
    if (url.includes('sea-mask.bin')) {
      const buf = readFromPublic('data/sea-mask.bin')
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
      return { ok: true, status: 200, arrayBuffer: async () => ab } as unknown as Response
    }
    if (url.includes('port-channels.json')) {
      const txt = readFromPublic('data/port-channels.json').toString('utf8')
      return { ok: true, status: 200, json: async () => JSON.parse(txt) } as unknown as Response
    }
    return origFetch(input as RequestInfo)
  }) as typeof fetch
  try {
    await loadSeaMask('')
    await loadPortChannels('')
  } finally {
    globalThis.fetch = origFetch
  }
  return isSeaMaskLoaded()
}
