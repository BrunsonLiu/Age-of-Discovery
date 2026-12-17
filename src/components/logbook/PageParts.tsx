import type { ReactNode } from 'react'

/**
 * 航海志的两级标题。**全册只有这两个组件**，五个页面都用它们。
 *
 * 【为什么必须收成一个】
 * 2026-11-18 实测（DOM，不是看截图）：同一本册子里，「段落」这一级出现了四种写法 ——
 *
 * | 页   | 标题 | 字号 | 线             | 计数 |
 * |------|------|------|----------------|------|
 * | 任务 | 眼下能接 | 18px | 后面的填充线 25% | 标题右侧 |
 * | 图鉴 | 航路 | 13px | **没有线** | 右端 |
 * | 成就 | 商路 COMMERCE | 13px | 底部线 30% | 右端 |
 * | 船长 | 座次 | 15px | 底部线 30% | 右端 |
 *
 * 同一个东西（"这一页里的第几段"）在四页里长四个样，玩家每翻一页都要重新认一遍
 * 哪一行是标题、哪一行是内容。这不是"风格差异"，是**规则缺失**。
 *
 * 现在两级各一个规范：
 *   · 页头 `PageHead` 18px：一页只有一个（记事 / 已点亮 / 已得 / 座次…）
 *   · 段头 `PageSection` 13px + 字距：一页可以有好几个（航路 / 传说 / 港口…）
 *
 * 两条都遵守同三条：**文字在左、计数在右、底下一道 30% 金线**。
 * 线是统一的：它把"标题"和"下面那一堆"括在一起，比任何字号都更能说明分组。
 *
 * 唯一的例外是带 `mark` 的标题（版面/徽记）：它在**文字左侧**。段头的 mark
 * 只有成就页用（三张桌上一景）；页头的 mark 是第七批 D 组给任务/日志/图鉴/船长
 * 四页挂的静物（2026-12-17）。徽记/版面不吃计数的位置——计数仍然钉在最右端，
 * 并且仍然只属于这一段。
 */

/**
 * 页头：一页只有一个。右侧放计数，note 放一句口径说明。
 *
 * `mark` 是页头左侧的版面（第七批 D 组，2026-12-17 加）：四页各配一张
 * 「桌上一景」静物（96×60 / 手机 72×45），与成就页三张段头是同一套语言；
 * 翻页时四页的页头不再是一行一模一样的标题字。图没有基线，给了它整行改垂直居中
 * （与 `PageSection` 的 `mark` 同一条规则）。
 */
export function PageHead({ title, note, right, mark, testId }: {
  title: ReactNode
  /** 这一页在数什么（"生涯里程碑，判定都落在你做过的事上"） */
  note?: ReactNode
  /** 右侧计数。**必须与段头的计数同一个落点**（右端同一像素） */
  right?: ReactNode
  /** 页头左侧的版面（第七批 D 组：桌上一景静物） */
  mark?: ReactNode
  testId?: string
}) {
  return (
    <div
      data-testid={testId}
      className={`flex gap-3 mb-3 pb-2 border-b border-gold-700/30 ${mark ? 'items-center' : 'items-baseline'}`}
    >
      {mark}
      <h2 className="shrink-0 font-serif text-[18px] leading-none text-gold-300">{title}</h2>
      {/*
        手机不截断：320 下「已得 12/48」之后只剩 ~139px，
        「生涯里程碑，判定都在你做过的事上」会被切掉后半句。
        这是口径说明，不是装饰——宁可折成两行，也不留半句话。
        桌面宽度足够时仍走单行 truncate。
      */}
      {/* balance：折两行时别把最后一个字甩到第二行（320 实测「同分并 / 列」） */}
      {note && <span className="min-w-0 t-caption font-serif leading-snug text-gold-600 sm:truncate"
        style={{ textWrap: 'balance' }}>{note}</span>}
      {right && (
        /* 计数绝不许折行：320 实测「4 位船长」被拆成「4 位船 / 长」 */
        <span className="ml-auto shrink-0 whitespace-nowrap t-caption font-serif tabular-nums text-gold-500">{right}</span>
      )}
    </div>
  )
}

/**
 * 段头。
 *
 * `en` 只在有英文原名的地方给（商路 COMMERCE），`hint` 是"这一段在说什么"，
 * 两者都不占计数的位置 —— 计数永远在最右端，**不跟着文字飘**。
 *
 * `mark` 是段头左侧的版面（2026-12-06 加）。只有成就页用：三面墙各配一块
 * 「桌上一景」，因为那三组**只靠两个汉字分组**（商路 / 航迹 / 见闻），
 * 扫读时三行标题是同一个字重、同一个颜色、同一条线 —— 形状上完全没有区别，
 * 必须逐字读才知道换组了。给了 `mark` 之后三行的**明暗分布**就不同了
 * （实测 96×60 下三张两两亮度差 12.7 / 14.0 / 13.5，满量程 255）。
 */
export function PageSection({ title, en, hint, right, mark, testId }: {
  title: ReactNode
  en?: string
  hint?: ReactNode
  right?: ReactNode
  /** 段头左侧的徽记／版面。**图没有基线**，给了它整行改垂直居中 */
  mark?: ReactNode
  testId?: string
}) {
  return (
    <div
      data-testid={testId}
      className={`flex gap-2 pb-1 border-b border-gold-700/30 ${mark ? 'items-center' : 'items-baseline'}`}
    >
      {mark}
      <h3 className="shrink-0 font-serif t-body tracking-[0.12em] text-gold-300">{title}</h3>
      {en && <span className="shrink-0 t-caption tracking-[0.18em] text-gold-600">{en}</span>}
      {/* hint 同页头 note：手机折行、桌面单行截断（320 实测「按金币排…同分并列」被切） */}
      {hint && <span className="min-w-0 t-caption font-serif leading-snug text-gold-600 sm:truncate"
        style={{ textWrap: 'balance' }}>{hint}</span>}
      {right && (
        /* 同页头：右侧计数是表头的一部分，折行就变成另一个字 */
        <span className="ml-auto shrink-0 whitespace-nowrap t-caption font-serif tabular-nums text-gold-500">{right}</span>
      )}
    </div>
  )
}
