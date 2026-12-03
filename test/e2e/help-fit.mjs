/**
 * 帮助面板（航海指南）在「短视口 + 宽屏」这一档的守卫。
 *
 * 【为什么单列一套】844×390 / 1024×500 是混合档：宽度过了 md（两栏、单列目录），
 * 高度却只有 285~395。实测 844×390：
 *   · 19 节目录在 md 下是**单列 682px**，而正文只有 285 —— 要滚 2.4 屏才够到底；
 *   · 更糟的是**滚到下面再点开一节，节头留在屏外**（y=-387），
 *     9 条一条都看不见，屏上只剩「舵」半个字和存档框 —— 点了却看不到内容变了。
 * 现在短视口改回手机那套主从式（目录 3 列、点开就收目录、带「目录」返回），
 * 并且换节时把正文滚回顶部。本套件盯这四件事：
 *   ① 目录在一屏内排得完（19 节全可见）；
 *   ② 点开一节：节头在正文可视区内、目录收起、返回按钮可见且 ≥32px；
 *   ③ 换节后正文从顶部开始（不继承上一节的滚动位置）；
 *   ④ 「下面还有」的渐隐：可滚时出现、滚到底消失；装得下的视口不出现。
 *
 * 运行：node test/e2e/help-fit.mjs（BASE / EDGE_PATH 可覆盖，默认 dev 5174 + 本机 Edge）
 */
import puppeteer from 'puppeteer-core'

const BASE = process.env.BASE ?? 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = '.workbuddy/shots'
const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

let pass = 0
let fail = 0
const check = (ok, label) => {
  if (ok) { pass += 1; console.log(`  ✓ ${label}`) } else { fail += 1; console.log(`  ✗ ${label}`) }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })

const VIEWPORTS = [
  { width: 844, height: 390, name: '844x390', touch: false, cols: 3 },
  { width: 1024, height: 500, name: '1024x500', touch: false, cols: 3 },
  { width: 320, height: 720, name: '320x720', touch: true, cols: 2 },
  { width: 1440, height: 900, name: '1440x900', touch: false, cols: 1 },
]

for (const vp of VIEWPORTS) {
  console.log(`\n=== ${vp.name} ===`)
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.setViewport({ width: vp.width, height: vp.height, isMobile: vp.touch, hasTouch: vp.touch, deviceScaleFactor: 1 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
  await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000 })
  await page.addStyleTag({ content: '[aria-label$="的致辞"]{display:none!important}' })
  await page.evaluate(() => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      gamePhase: 'playing', tutorialStep: -1, showHelp: true, activePanel: null,
      fleet: { ...s.fleet, gold: 500, currentPortId: 1, isSailing: false, day: 40 },
    })
  })
  await page.waitForSelector('[data-testid="help-panel"]', { visible: true, timeout: 20000 })
  await sleep(600)

  const geo = () => page.evaluate(() => {
    const panel = document.querySelector('[data-testid="help-panel"]')
    const body = panel.querySelector('.overflow-y-auto')
    const nav = panel.querySelector('nav[aria-label="目录"]')
    const btns = [...nav.querySelectorAll('button')]
    const br = body.getBoundingClientRect()
    const cols = getComputedStyle(nav.firstElementChild).gridTemplateColumns.split(' ').filter(Boolean).length
    const last = btns[btns.length - 1].getBoundingClientRect()
    const fade = body.parentElement.lastElementChild
    const fcs = getComputedStyle(fade)
    const fr = fade.getBoundingClientRect()
    return {
      cols, navCount: btns.length,
      navH: Math.round(nav.getBoundingClientRect().height),
      body: { top: Math.round(br.top), bottom: Math.round(br.bottom), h: Math.round(br.height) },
      bodyScrollable: body.scrollHeight > body.clientHeight + 2,
      scrollTop: Math.round(body.scrollTop),
      lastNavBottom: Math.round(last.bottom),
      navFits: last.bottom <= br.bottom + 1,
      clippedNav: btns.filter(b => { const sp = b.querySelector('span:last-child'); return sp && sp.scrollWidth > sp.clientWidth + 1 }).length,
      fade: { opacity: Number(fcs.opacity), height: Math.round(fr.height), atBodyBottom: Math.abs(fr.bottom - br.bottom) <= 1 },
      docWidth: document.documentElement.scrollWidth, W: innerWidth,
    }
  })

  // ① 目录
  const toc = await geo()
  check(toc.navCount === 19, `${vp.name}：目录 19 节（${toc.navCount}）`)
  check(toc.cols === vp.cols, `${vp.name}：目录 ${vp.cols} 列（${toc.cols}）`)
  check(toc.clippedNav === 0, `${vp.name}：目录项文字没被截断（${toc.clippedNav} 项）`)
  if (vp.height <= 520) {
    /* 短视口必须一屏排完：单列 682px 要滚 2.4 屏才够到底，而那正是"点了看不到"的来源 */
    check(toc.navFits, `${vp.name}：19 节目录在一屏内排完（末项 ${toc.lastNavBottom} ≤ ${toc.body.bottom}）`)
    check(toc.navH <= toc.body.h, `${vp.name}：目录高 ${toc.navH} ≤ 正文可视 ${toc.body.h}`)
  }
  check(toc.docWidth <= toc.W + 1, `${vp.name}：无横向溢出（${toc.docWidth}/${toc.W}）`)

  /*
   * 帮助是第三块整屏浮层：地图那套浮层（侧栏 / 下一站 / 掮客 / 船上入口）
   * 与册子一样要**卸下来**，不是盖住。实测（修复前）320 用 elementsFromPoint
   * 四个点全命中帮助面板，肉眼看不出——但任何地图按钮把 z 提到 66 以上就是事故。
   */
  const mapGone = await page.evaluate(() => ({
    sidebar: !!document.querySelector('button[aria-label="舰队"]:not([data-testid="mobile-tab-bar"] *)'),
    hint: !!document.querySelector('[data-testid="next-port-hint"]'),
    viewSwitch: !!document.querySelector('[data-testid="view-mode-switch"]'),
  }))
  /* 只判桌面档（宽度过 1024 且不是"宽度到 md、高度是手机"的混合档）：
     1024×500 走的是手机那套底部标签栏，标签栏本身常挂（帮助也从它打开），
     它里面的「上岸」按钮同样带 view-mode-switch 这个 testid。 */
  if (vp.width >= 1024 && vp.height >= 520) {
    check(!mapGone.sidebar && !mapGone.hint && !mapGone.viewSwitch,
      `${vp.name}：帮助打开时地图浮层不挂（侧栏 ${mapGone.sidebar} / 下一站 ${mapGone.hint} / 空间切换 ${mapGone.viewSwitch}）`)
  }

  // ④ 渐隐：可滚→出现，装得下→不出现
  check(toc.bodyScrollable ? toc.fade.opacity >= 0.9 : toc.fade.opacity <= 0.05,
    `${vp.name}：渐隐与"能不能滚"一致（可滚 ${toc.bodyScrollable} / opacity ${toc.fade.opacity}）`)
  check(toc.fade.atBodyBottom, `${vp.name}：渐隐贴在正文底边（不压脚注）`)

  // ② 先滚到下面（真实用户为了点到靠后的节必须滚），再点开最长一节
  await page.evaluate(() => {
    const body = document.querySelector('[data-testid="help-panel"] .overflow-y-auto')
    body.scrollTop = body.scrollHeight
  })
  await sleep(250)
  const target = vp.touch ? '触摸操作' : '键盘操作'
  await page.evaluate((t) => document.querySelector(`[data-testid="help-section-${t}"]`)?.click(), target)
  await sleep(700)

  const opened = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="help-panel"]')
    const body = panel.querySelector('.overflow-y-auto')
    const br = body.getBoundingClientRect()
    const sec = document.querySelector('[data-testid="help-section-body"]')
    const head = sec?.querySelector('h3')
    const hr = head?.getBoundingClientRect()
    const items = [...(sec?.querySelectorAll('li') || [])]
    const nav = panel.querySelector('nav[aria-label="目录"]')
    const back = document.querySelector('[data-testid="help-back-to-index"]')
    const bcs = back ? getComputedStyle(back) : null
    const brr = back?.getBoundingClientRect()
    return {
      headTop: hr ? Math.round(hr.top) : null,
      headVisible: !!hr && hr.top >= br.top - 1 && hr.bottom <= br.bottom + 1,
      items: items.length,
      firstItemTop: items[0] ? Math.round(items[0].getBoundingClientRect().top) : null,
      textClipped: items.filter(el => el.scrollWidth > el.clientWidth + 1).length,
      smallText: [...(sec?.querySelectorAll('span, p') || [])]
        .filter(el => el.children.length === 0 && (el.textContent || '').trim() && parseFloat(getComputedStyle(el).fontSize) < 12)
        .length,
      navVisible: !!nav && nav.getBoundingClientRect().height > 0,
      backDisplay: bcs?.display ?? 'none',
      backH: brr ? Math.round(brr.height) : 0,
      scrollTop: Math.round(body.scrollTop),
    }
  })
  check(opened.headVisible, `${vp.name}：点开一节后节头在可视区内（top ${opened.headTop}，正文顶 ${toc.body.top}）`)
  check(opened.scrollTop === 0, `${vp.name}：换节后正文从顶部开始（scrollTop ${opened.scrollTop}）`)
  check(opened.textClipped === 0, `${vp.name}：${target} 条目文字没被横切（${opened.textClipped} 条）`)
  check(opened.smallText === 0, `${vp.name}：正文中文 ≥12px（${opened.smallText} 处更小）`)
  if (vp.width < 1024 || vp.height <= 520) {
    /* 手机与短视口：主从式，目录收起、给「目录」返回键 */
    check(!opened.navVisible, `${vp.name}：展开后目录收起（不与正文抢高度）`)
    check(opened.backDisplay !== 'none' && opened.backH >= 32,
      `${vp.name}：「目录」返回键可见且 ≥32px（${opened.backDisplay} / ${opened.backH}px）`)
  } else {
    check(opened.navVisible, `${vp.name}：桌面两栏，目录仍在（可以直接换节）`)
    check(opened.backDisplay === 'none', `${vp.name}：桌面不显示「目录」返回键（目录本来就在）`)
  }

  await page.screenshot({ path: `${SHOTS}/help-${vp.name}.png` })

  // ③ 再换一节：仍从顶部开始（不继承上一节的滚动位置）
  await page.evaluate(() => {
    const body = document.querySelector('[data-testid="help-panel"] .overflow-y-auto')
    body.scrollTop = body.scrollHeight
  })
  await sleep(200)
  if (!opened.navVisible) {
    await page.evaluate(() => document.querySelector('[data-testid="help-back-to-index"]')?.click())
    await sleep(400)
  }
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('[data-testid^="help-section-"]')].find(x => /天候系统|事件与收集/.test(x.textContent || ''))
    b?.click()
  })
  await sleep(600)
  const second = await page.evaluate(() => {
    const body = document.querySelector('[data-testid="help-panel"] .overflow-y-auto')
    return { scrollTop: Math.round(body.scrollTop), title: document.querySelector('[data-testid="help-section-body"] h3')?.innerText.replace(/\s+/g, ' ').trim() }
  })
  check(second.scrollTop === 0, `${vp.name}：第二次换节也从顶部开始（「${second.title}」scrollTop ${second.scrollTop}）`)

  check(errors.length === 0, `${vp.name}：无页面错误${errors.length ? ' → ' + errors[0] : ''}`)
  await page.close()
}

await browser.close()
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)
