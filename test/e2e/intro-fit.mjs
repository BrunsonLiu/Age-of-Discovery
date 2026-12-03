// 开局四屏（翻开日志 / 国别 / 怎么玩 / 天赋 / 启航）在 320 / 390 / 844×390 下，
// 那个「继续」按钮必须在首屏内 —— 这是每位新玩家的第一道门，看不到就等于进不来。
// 判据：每屏的主按钮完整可见且 ≥32px；卡片不横向溢出；中文不裁切；≥12px。
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = process.env.SHOTS_DIR ?? '.workbuddy/shots'
const sleep = ms => new Promise(r => setTimeout(r, ms))
let pass = 0, fail = 0
const check = (ok, label) => {
  if (ok) { pass++; console.log('  ✓', label) }
  else { fail++; console.log('  ✗ FAIL:', label) }
}

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))

const VIEWPORTS = [
  { width: 320, height: 640, name: '320x640', mobile: true },
  { width: 390, height: 844, name: '390x844', mobile: true },
  { width: 844, height: 390, name: '844x390', mobile: true },
  { width: 1440, height: 900, name: '1440x900', mobile: false },
]

for (const vp of VIEWPORTS) {
  console.log(`\n===== ${vp.name} =====`)
  await page.setViewport({
    width: vp.width, height: vp.height,
    isMobile: vp.mobile, hasTouch: vp.mobile, deviceScaleFactor: 1,
  })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
  await page.waitForSelector('[data-testid="intro-screen"]', { visible: true, timeout: 30000 })
  await sleep(900)

  for (let step = 0; step < 4; step++) {
    const info = await page.evaluate(() => {
      const root = document.querySelector('[data-testid="intro-screen"]')
      const card = root.querySelector(':scope > div')
      const btn = [...card.querySelectorAll('button')].find(b => /翻开日志|继续|启航/.test((b.innerText || '').trim()))
      const br = btn?.getBoundingClientRect()
      const cr = card.getBoundingClientRect()
      const clips = []
      const small = []
      for (const el of card.querySelectorAll('*')) {
        const cs = getComputedStyle(el)
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) continue
        const text = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()
        if (!text || !/[\u3400-\u9fff]/.test(text)) continue
        const r = el.getBoundingClientRect()
        if (r.width < 1 || r.height < 1) continue
        if (el.scrollWidth > el.clientWidth + 1 && /hidden|clip/.test(cs.overflowX + cs.overflow)) {
          clips.push(`「${text.slice(0, 14)}」${el.scrollWidth}>${el.clientWidth}`)
        }
        if (parseFloat(cs.fontSize) < 12) small.push(`${cs.fontSize}「${text.slice(0, 10)}」`)
      }
      // 页面主滚动容器是否得滚才能看到按钮
      const scroller = root
      // 正文滚动区：能滚时，顶部内容必须在 scrollTop=0 时就够得着（不是被 justify-center 顶出可视区）
      const bodyEl = root.querySelector('.scroll-parchment')
      const br2 = bodyEl?.getBoundingClientRect()
      /* 量的是 my-auto 那一层，不是它的第一个子元素：
         首屏主视觉是一张 animate-ship-sway 的罗盘（带 transform 摆动），
         动画某帧会把它自己的 rect 顶上去几个像素，量子元素会偶发假红。 */
      const first = bodyEl?.firstElementChild
      const fRect = first?.getBoundingClientRect()
      const canScroll = !!bodyEl && bodyEl.scrollHeight > bodyEl.clientHeight + 2
      const fadeEl = bodyEl?.parentElement?.lastElementChild
      return {
        W: innerWidth, H: innerHeight,
        docWidth: document.documentElement.scrollWidth,
        label: (btn?.innerText || '').trim(),
        btn: br ? { top: Math.round(br.top), bottom: Math.round(br.bottom), w: Math.round(br.width), h: Math.round(br.height) } : null,
        card: { top: Math.round(cr.top), bottom: Math.round(cr.bottom), h: Math.round(cr.height), w: Math.round(cr.width) },
        scrollH: scroller.scrollHeight, clientH: scroller.clientHeight,
        body: br2 ? { top: Math.round(br2.top), bottom: Math.round(br2.bottom), sh: bodyEl.scrollHeight, ch: bodyEl.clientHeight } : null,
        canScroll,
        topReachable: fRect && br2 ? fRect.top >= br2.top - 1 : true,
        fadeOpacity: fadeEl ? Number(getComputedStyle(fadeEl).opacity) : -1,
        clips: [...new Set(clips)].slice(0, 4), small: [...new Set(small)].slice(0, 4),
        /*
         * 选项卡必须整块落在正文可视区内。2026-12-03 实测 844×390：
         * 国别页只看得见 3 面旗（荷/明 掉到折叠线下）、天赋页只看得见 4 项
         * （随船医生被裁）—— 五选一变成三选一/四选一，而「继续/启航」还在屏上，
         * 玩家完全可能没意识到下面还有选项。
         */
        cardsOut: (() => {
          const bodyRect = bodyEl?.getBoundingClientRect()
          const grid = bodyEl?.querySelector('.grid')
          if (!bodyRect || !grid) return 0
          return [...grid.children]
            .map(c => c.getBoundingClientRect())
            .filter(r => r.bottom > bodyRect.bottom + 1 || r.top < bodyRect.top - 1)
            .length
        })(),
      }
    })

    check(!!info.btn, `${vp.name} · 第${step + 1}屏：找到主按钮`)
    check(!!info.btn && info.btn.top >= -1 && info.btn.bottom <= info.H + 1,
      `${vp.name} · 第${step + 1}屏（${info.label}）：按钮在首屏内（${info.btn?.top}~${info.btn?.bottom}/${info.H}）`)
    check(!!info.btn && info.btn.h >= 32, `${vp.name} · 第${step + 1}屏：按钮 ≥32px（${info.btn?.w}×${info.btn?.h}）`)
    check(info.clips.length === 0, `${vp.name} · 第${step + 1}屏：中文未被裁切${info.clips.length ? ' → ' + info.clips.join('、') : ''}`)
    check(info.small.length === 0, `${vp.name} · 第${step + 1}屏：中文均 ≥12px${info.small.length ? ' → ' + info.small.join('、') : ''}`)
    check(info.docWidth <= info.W + 1, `${vp.name} · 第${step + 1}屏：无横向溢出（${info.docWidth}/${info.W}）`)
    check(info.card.h <= info.scrollH + 1, `${vp.name} · 第${step + 1}屏：卡片没被外层裁掉（卡 ${info.card.h} / 可滚 ${info.scrollH}）`)
    check(info.topReachable, `${vp.name} · 第${step + 1}屏：正文顶部够得着（不被居中顶出可视区）`)
    check(info.body ? (info.canScroll ? info.fadeOpacity >= 0.9 : info.fadeOpacity <= 0.05) : false,
      `${vp.name} · 第${step + 1}屏：能滚时才给渐隐（${info.canScroll ? `可滚 ${info.body?.sh}>${info.body?.ch}` : '无需滚动'}，opacity=${info.fadeOpacity}）`)
    /*
     * 只对**横屏（<520 高）**要求"选项卡全在折叠线以上"：
     * 这个尺寸下正文区只有 232px、而「继续/启航」紧贴在下面 —— 被裁掉的选项
     * 没有任何"下面还有"的提示。竖屏小屏（320×640）是另一回事：五张卡 ×90px
     * 天然装不进 492px，滚动条与渐隐都在，属于列表正常用法。
     */
    if (vp.height < 520) {
      check(info.cardsOut === 0,
        `${vp.name} · 第${step + 1}屏（${info.label}）：选项卡全在折叠线以上（屏外 ${info.cardsOut} 张）`)
    }
    /*
     * 天赋页（第 4 屏）的**决策文字**必须读得到：2026-12-03 实测 320×640，
     * 开篇那段 4 行说明把第 5 张卡的效果压到折叠线下 ——
     * 屏上是「事件中船员损失降低 25%（整…」半句。窄屏已把那段落藏掉。
     */
    if (step === 3) {
      const last = await page.evaluate(() => {
        const body = document.querySelector('[data-testid="intro-screen"] .scroll-parchment')
        const grid = body?.querySelector('.grid')
        const card = grid?.lastElementChild
        const effect = card?.querySelector('p')
        if (!body || !effect) return null
        const bb = body.getBoundingClientRect()
        const eb = effect.getBoundingClientRect()
        return { bottom: Math.round(eb.bottom), limit: Math.round(bb.bottom), text: effect.textContent.trim().slice(0, 18) }
      })
      check(!!last && last.bottom <= last.limit + 1,
        `${vp.name} · 第4屏：最后一项天赋的效果整行可读（${last?.bottom} ≤ ${last?.limit}「${last?.text}」）`)
    }

    /*
     * 首屏（标题页）**不许需要滚动**。2026-12-03 实测 844×390：
     * 内容 274 > 滚动区 232 —— 补上的「21 座港口…」正好掉到折叠线下，
     * 先被裁一半、再被「翻开日志」按钮压住（elementFromPoint 在它中心命中按钮）。
     * 这条与"能滚时才给渐隐"不同：那种是允许别的页滚，标题页本身不该滚。
     */
    if (step === 0) {
      const firstScreen = await page.evaluate(() => {
        const root = document.querySelector('[data-testid="intro-screen"]')
        const bodyEl = root.querySelector('.scroll-parchment')
        const stats = [...root.querySelectorAll('p')].find(p => /座港口/.test(p.textContent || ''))
        if (!stats) return { missing: true }
        const b = stats.getBoundingClientRect()
        const hit = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2)
        return {
          text: stats.textContent.replace(/\s+/g, ' ').trim(),
          fits: !!bodyEl && bodyEl.scrollHeight <= bodyEl.clientHeight + 2,
          sh: bodyEl?.scrollHeight, ch: bodyEl?.clientHeight,
          visible: b.top >= 0 && b.bottom <= innerHeight + 1,
          hitSelf: !!hit && (hit === stats || stats.contains(hit)),
        }
      })
      check(!!firstScreen && firstScreen.fits,
        `${vp.name} · 首屏：标题页装得下、不需要滚动（${firstScreen?.sh}/${firstScreen?.ch}）`)
      check(!!firstScreen && firstScreen.visible && firstScreen.hitSelf,
        `${vp.name} · 首屏：规模行完整可见、没被按钮压住（「${firstScreen?.text}」）`)
    }
    console.log(`   · 第${step + 1}屏 ${info.label}：卡 ${info.card.w}×${info.card.h} @${info.card.top}~${info.card.bottom}，按钮 ${info.btn?.w}×${info.btn?.h} @${info.btn?.top}`)
    if (vp.mobile) await page.screenshot({ path: `${SHOTS}/intro-${vp.name}-p${step + 1}.png` })

    if (step < 3) {
      await page.evaluate(() => {
        const root = document.querySelector('[data-testid="intro-screen"]')
        const card = root.querySelector(':scope > div')
        const b = [...card.querySelectorAll('button')].find(x => /翻开日志|继续/.test((x.innerText || '').trim()))
        b?.click()
      })
      await sleep(400)
      // 等渐隐的 200ms 过渡收尾（断言里比的是终态，不是中间态）
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid="intro-screen"] .scroll-parchment')
        if (!el) return true
        const fade = el.parentElement?.lastElementChild
        if (!fade) return true
        const canScroll = el.scrollHeight > el.clientHeight + 2
        const op = Number(getComputedStyle(fade).opacity)
        return canScroll ? op > 0.99 : op < 0.01
      }, { timeout: 3000 }).catch(() => {})
      await sleep(120)
    }
  }
  // 收尾：回首页重来（不真的开局）
  await page.evaluate(() => { localStorage.clear() })
}

check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''}`)
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
if (fail) process.exit(1)
