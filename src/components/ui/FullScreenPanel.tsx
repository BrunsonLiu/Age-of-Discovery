import type { ReactNode } from 'react'
import type { PanelType } from '@/types'
import { useGameStore } from '@/store/useGameStore'
import { useBackLabel } from './useBackLabel'
import { useModalFocus } from '@/hooks/useModalFocus'
import ScrollFade from '@/components/ui/ScrollFade'
import PanelCloseButton from '@/components/ui/PanelCloseButton'
import { useIsTouchPrimary } from '@/hooks/useIsMobile'

interface FullScreenPanelProps {
  /** 顶部大标题，如「商品交易」 */
  title: string
  /** 标题旁的小字（如「塞维利亚 · 第 63 天」） */
  subtitle?: string
  children: ReactNode
  /** 不随正文滚动的常驻页脚；缺省时渲染默认的键盘提示 */
  footer?: ReactNode
  onClose: () => void
  /** e2e 锚点，如 `trade-screen` */
  testId: string
  /**
   * 正文的宽度档位（三档，按"这一屏是什么形状"选，不是按屏幕大小）：
   * - `'md'`（默认）768：一段一段往下读的页面 —— 造船、帮助。
   * - `'wide'` 896：卡片/仪表条为主、要一眼扫完的 —— 舰队、港口。
   * - `'lg'` 1152：本身就是账本的面板 —— 贸易（六列数字要共用列线）。
   *
   * 【1024 是写错的】这三档落实成 `max-w-3xl / 4xl / 6xl` = **768 / 896 / 1152**，
   * 而这一行上一版写的是 1024。1440 实测贸易正文列就是 1152（左右各留 144）。
   * 改注释而不是改类：1152 是量过的（六列数字 + 「+1/+5/+10」刚好共用一条列线），
   * 1024 会让价格列和按钮列挤在一起。
   *
   * 【这张表曾经和代码不符】上一版注释写的是"md：舰队、造船；lg：贸易、港口"，
   * 而实际代码是 舰队/港口 = wide、贸易 = lg、造船 = md —— 三分之二对不上。
   * 注释写错比不写更糟：下一个人照着它调宽度，会把已经量过的面板改坏。
   *
   * 【现在（2026-12-05）三个面板都是 lg，wide 暂时没人用】港口从 wide 提到 lg：
   * 896 下两栏各 394，一行只放 26 个汉字，五个服务铜牌还退成 4+1；
   * 1152 下两栏各 522（35 字/行），铜牌回到一行，两侧留白 272 → 144。
   * 同一局港口整屏 1011 → 977px。wide 这一档留着是因为 768~1023 的窄屏
   * 仍需要"比 md 宽一点、但不到 lg"的中间态，只是当前没有面板落在上面。
   */
  width?: 'md' | 'wide' | 'lg'
  /**
   * 顶部页签（靠岸那四块彼此之间可以直接切，不必先回海图再点侧栏）。
   * 传了就渲染，不传就没有 —— 舰队在海上也能开，页签对它是可选的。
   */
  tabs?: { key: PanelType; label: string }[]
  /** 当前页签对应的 key（与 tabs 里的 key 比对） */
  activeTab?: PanelType
  onTab?: (key: PanelType) => void
  /**
   * 正文底部的渐隐高度（px）。**默认 16，而六个面板没有一个显式传它** ——
   * 也就是说这道雾现在对所有整屏面板都生效，而不是下面那段理由里说的"只给正文型"。
   *
   * 【为什么必须按面板选，不能一刀切】先把它做成所有面板都有，实测 844×390：
   * 贸易面板把它正下方的商品行（蔗糖 36 金 + 「+1/+5/+10」）整行压暗、
   * 港口把「修理·补给·招募·贸易·造船厂」五个铜牌压暗、舰队把金币/船只统计压暗 ——
   * 玩家读成"这些按钮是禁用的"。账本类面板每一行都是可点的数，渐变一律伤到它。
   * 只有**正文型**面板（帮助/说明）的溢出才适合用雾来提示，所以这里本该由调用方显式开启。
   *
   * 【16 盖不住半行字，量过了】2026-12-11，1440×900：
   *   · 港口面板：滚动区 958/795，底部把「退役」那块（97px 高）切成只露 23px，
   *     而雾只有 16px —— 切口上方 7px 完全没有被压暗，读出来就是半行字；
   *   · 航海志（自己那份 ScrollFade，28px）：被切的行 39px，露出 23px。
   * 想把切口完全盖住，雾的高度得 ≥ 被切高度，而且渐变要在那段里降到 0 ——
   * 两头都要，就等于把这一行整行压暗，正好撞上上面那条"按钮被读成禁用"。
   * 这是一对真冲突，不是没调好：**宁可留半行字，也不把可点的行压暗**。
   * 所以这个值没往上调，记在这里是为了下次不要再试一遍。
   */
  bodyFadeHeight?: number
}

/**
 * 全屏操作面板的外壳（港口 / 贸易 / 造船 / 舰队共用）。
 *
 * 【为什么要从「侧边浮窗」改成整屏】
 * 侧栏五个按钮里，任务/日志/图鉴/成就/船长点开的是**整屏航海志**，
 * 而舰队与港口/贸易/造船点开的还是 320~416px 的窄浮窗 ——
 * 同一列按钮，一半进整屏、一半弹小窗，玩家读起来就是"有些按钮只弹个窗"。
 *
 * 【为什么复用航海志的骨架，而不是自己再包一层】
 * 航海志（`LogbookScreen`）已经解决了一整套问题：深底不是纯色（有一层极淡羊皮纸底纹）、
 * 顶栏左侧标题 + 右侧「回海图」、主体 `flex-1 min-h-0` 自己滚、
 * 移动端与桌面同一套。四块面板照抄这套骨架，玩家不会有"这是另一个应用"的感觉。
 *
 * 【2026-11-17 第二版：整屏不能只是"变宽了的侧板"】
 * 第一版直接把侧板内容塞进 768px 的居中栏，1440 下实测的后果是：
 * 内容挤在上半屏、下面半屏死黑（贸易面板尤其明显 —— 六行商品之后全是空），
 * 而顶栏右侧又空出 1000px。两侧加起来 700px 的空白，读起来像"页面没做完"。
 * 这一版补三件事：
 *   · **顶栏升到 h-14/h-16**，标题与副标题用一道竖线分开 —— 不再是"两个小字并排"；
 *   · **底部常驻脚注条**（左：这一屏能做什么；右：键盘提示），把下半屏收口；
 *   · **正文宽度分档**：账本类面板给 1024，读文类给 768。
 * 空白本身不是问题，问题是"空白没有边界"—— 现在底边有脚注、顶边有标题带，
 * 中间那点余白才是留白，而不是漏做。
 */
export default function FullScreenPanel({
  title, subtitle, children, footer, onClose, testId, width = 'md',
  tabs, activeTab, onTab, bodyFadeHeight = 16,
}: FullScreenPanelProps) {
  /*
   * 船在海上时打开面板 = 主循环停了（见 SailingController 的 uiOpen 注释）。
   * 但**屏幕上没有任何地方说这件事** —— 玩家合上面板才发现船没走，
   * 或者反过来，以为打开面板的这几分钟船还在跑。
   * 脚注这一行是全站唯一能挂这句话的地方：它常驻、不滚、每个面板都有。
   */
  const sailing = useGameStore(s => s.fleet.isSailing)
  /*
   * 【键盘提示按输入方式判，不按宽度】原来是 `hidden md:flex`：844×390 的手机横屏
   * 宽度过了 md，脚注就写着「1–8 换面板 · Esc 回海图」—— 这台设备上两个键都没有。
   * 航海志底栏是同一个坑（已修），这是第二处；判据在 panel-audit。
   */
  const isTouch = useIsTouchPrimary()
  /*
   * ---- 焦点：整屏面板一开，键盘焦点必须跟着进去 ----
   *
   * 【为什么】全站没有一处 focus 管理（grep 不到 .focus()）。键盘玩家按 7 打开
   * 「贸易」，焦点还留在被面板盖住的海图上，按 Tab 走的是**面板背后**的侧栏按钮
   * —— 看得见的控件一个也到不了。而帮助里那整节「键盘操作」承诺的正是"能不用鼠标"。
   *
   * 做法是标准的：打开时把焦点放到面板根节点（tabIndex=-1，不画焦点环），
   * 关掉时还给原来的元素。`preventScroll` 必须给：焦点一落，浏览器会尝试把
   * 元素滚进视口，而整屏面板本来就在视口里，滚一下反而让标题带抖半帧。
   */
  const rootRef = useModalFocus<HTMLDivElement>()
  // 关掉面板回到哪一页由 viewMode 决定：从岸上打开时要写「回岸上」，不是「回海图」
  const backLabel = useBackLabel()
  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      className="absolute inset-0 flex flex-col outline-none"
      data-testid={testId}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{ backgroundColor: 'var(--panel-bg)' }}
    >
      {/* 极淡的羊皮纸底纹：和航海志同款，让整屏不是一块死色 */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none opacity-[0.07]"
        style={{
          backgroundImage:
            'radial-gradient(circle at 30% 20%, #e8d5a8 0%, transparent 55%), radial-gradient(circle at 75% 80%, #c9a96e 0%, transparent 60%)',
        }}
      />
      {/*
        顶部渐晕：标题带下方压一层从黑到透明的过渡。
        【为什么】整屏底色 #0d1116 与顶栏的 #0b0e11 几乎同色，标题带只有一条
        0.3 透明度的金线分隔，滚动时正文会从标题底下"渗出来"。
        一层 64px 的渐晕让标题带自带厚度，深色面板才不会读成一块平面。
      */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-24 pointer-events-none"
        style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0.5) 0%, rgba(0,0,0,0) 100%)' }}
      />

      {/*
        【顶栏的三件事按关系分组，不按顺序排】
        标题 / 副标题 / 页签 / 退出 —— 这是四样东西，但只有三组关系：
          · 「我在哪、这是什么」= 标题 + 副标题
          · 「还能去哪」= 页签（同一层的横向通路，与标题同级）
          · 「离开」= 回海图（唯一的出口，永远在最右）
        上一版把页签放在回海图左边，两者相距 16px、都靠右，读起来
        "页签是回海图的附属" —— 而它们一个是导航、一个是退出，关系相反。
        现在页签紧跟标题（同属"这一层"），中间留空，退出单独顶到最右。
      */}
      <header className="relative shrink-0 px-4 py-2 md:h-16 md:flex md:items-center md:justify-between md:gap-4 md:px-10 md:py-0">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 pr-12 md:flex-1 md:flex-nowrap md:gap-4 md:pr-0">
          <h1 className="pirate-title text-xl md:text-[26px] text-gold-300 leading-none truncate">{title}</h1>
          {subtitle && (
            <>
              <span aria-hidden="true" className="hidden sm:block h-4 w-px bg-gold-700/55 shrink-0" />
              <span className="hidden sm:block t-body font-serif text-gold-500 truncate">{subtitle}</span>
            </>
          )}
          {tabs && tabs.length > 1 && (
            <span aria-hidden="true" className="hidden md:block w-px h-4 bg-gold-700/30 shrink-0" />
          )}
          {/*
            【面板页签】整屏面板会把侧栏卸载掉，所以「从贸易切到港口」原本是
            Esc → 回海图 → 点港口 三步。这四块在玩家心里是同一件事
            （"我要处理这个港"），页签把三步压成一次点击。
            手机独占第二行：标题与退出保持第一行，四个页签不再和标题抢宽度。
          */}
          {tabs && tabs.length > 1 && (
            <nav aria-label="面板切换" className="flex basis-full items-end gap-0.5 md:basis-auto md:gap-1" data-testid="dock-tabs">
              {tabs.map(t => {
                const on = t.key === activeTab
                return (
                  <button
                    key={String(t.key)}
                    type="button"
                    onClick={() => onTab?.(t.key)}
                    aria-current={on ? 'page' : undefined}
                    data-testid={`dock-tab-${t.key}`}
                    className={`relative min-h-[32px] flex-1 px-2 pb-2 pt-3 font-serif t-body leading-none transition-colors md:flex-none md:px-3 ${
                      on ? 'text-gold-200' : 'text-gold-600 hover:text-gold-300'
                    }`}
                  >
                    {t.label}
                    <span
                      aria-hidden="true"
                      className={`absolute inset-x-2 -bottom-px h-[2px] rounded-full transition-colors ${
                        on ? 'bg-gold-400' : 'bg-transparent'
                      }`}
                    />
                  </button>
                )
              })}
            </nav>
          )}
        </div>
        <PanelCloseButton
          onClick={onClose}
          testId={`${testId}-close`}
          label={backLabel}
          title={`${backLabel}（Esc）`}
          className="absolute right-4 top-2 md:static"
        />
      </header>
      {/*
        【分隔线改成渐变】原来是一条 `border-b` 通栏 1px 金线 —— 两端齐头齐尾，
        在 1440 下就是"网页的头部分割线"。现在两端渐隐，只在中间 70% 可见：
        它读作"桌面上一道划痕"，而不是"表格的第一条边框"。
        用独立 div 而不是 border：border 没法做渐变。
      */}
      <div
        aria-hidden="true"
        className="relative shrink-0 h-px"
        style={{
          background:
            'linear-gradient(90deg, transparent 0%, rgba(201,169,110,0.42) 12%, rgba(201,169,110,0.42) 88%, transparent 100%)',
        }}
      />

      {/*
       * 正文自己滚。`flex-1 min-h-0` 缺一不可：没有 min-h-0 时 flex 子项
       * 的最小高度是内容高度，滚动区会被内容撑开、整块溢出。
       */}
      {/*
        【正文溢出时要有"下面还有"的暗示】这一层原来是裸的滚动容器：内容比视口高时
        正文在脚注那条金线上**硬切**，没有任何提示（滚动条在 Windows 的 overlay
        策略下默认隐藏）。1440 上六块面板大多装得下，所以一直没暴露；844×390 实测
        帮助「键盘操作」9 条只露出 4 条，切在「A：停泊时…」中间，读起来像"这节就这些"。
        **只有正文型面板开这个**（调用方传 bodyFadeHeight）：账本类面板每一行都是
        可点的数，雾会把它压暗成"禁用"，实测见 props 注释。
        渐隐色取 --panel-bg(#14100b) 的字面值：ScrollFade 会把颜色与透明度拼进
        `linear-gradient`，传 `var(--panel-bg)` 会拼成非法的 `var(...)b3`。
        wrapper 必须是 flex 列、内层当 flex 子项 —— 内层写 `h-full` 在
        "被 flex-1 卡住高度"的父级里算不出确定值（同一坑在出航计划踩过）。
      */}
      <ScrollFade
        wrapperClassName="relative flex flex-col flex-1 min-h-0"
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain scroll-parchment"
        fadeColor="#14100b"
        fadeHeight={bodyFadeHeight}
      >
        {/*
          【为什么这里不是 min-h-full + flex-col】
          试过让账页撑满整屏（贸易只有六行，剩下 300px 底色读作"没渲染完"）。
          失败点很具体：`min-height: 100%` **不产生确定高度**，flex 子项的
          `flex-1` 拿不到剩余空间（basis 百分比解析要父级 height）——
          表格纹丝不动，而行又被 flex 压缩，最后一行贴着边框。
          要真撑满得给内层 `height: 100%`，但那样内容超出面板时会被裁。
          结论：空白留在账页下面，比裁字好。
        */}
        <div
          className={`mx-auto w-full px-5 md:px-10 py-5 md:py-7 ${
            width === 'lg' ? 'max-w-6xl' : width === 'wide' ? 'max-w-4xl' : 'max-w-3xl'
          }`}
        >
          {children}
        </div>
      </ScrollFade>

      {/*
        脚注条：不滚、不挡内容。
        左侧是这一屏的"能做什么"，右侧是键盘提示 —— 这一条同时解决两件事：
        下半屏有了边界（不再是纯黑），以及玩家不必记住 1-8 / Esc。
      */}
      <div className="relative shrink-0 min-h-[36px] md:min-h-[40px] flex items-center justify-between gap-3 px-5 md:px-10 py-1 md:py-0 border-t border-gold-700/25 bg-black/25">
        {/*
          【暂停徽标，不覆盖脚注】
          第一版把脚注整句换成了"海面已暂停"，结果面板自己的说明被顶掉了 ——
          玩家既想知道"船停没停"，也想知道"这一屏能做什么"，两句话都留着，
          用一个小徽标分隔，各占 5 个字的位置。
        */}
        <span className="flex items-center gap-2 min-w-0 t-caption font-serif text-gold-600">
          {/*
            【状态不等于海】
            这块徽标上一版是海蓝底 + 蓝边 —— 蓝色在这个项目里的语义是"海/航行中"
            （底栏的「→ 目的地」就是蓝的）。用它来表示"停住了"，颜色在说反话。
            状态提示归"中性/金"这一族：它不属于任何一块海域，它属于界面本身。
            材质也不凸起（它不可点）：一道虚线边 + 平面底。
          */}
          {sailing && (
            <span
              className="shrink-0 inline-flex items-center gap-1 rounded-sm
                border border-dashed border-gold-600/45 bg-black/25 px-1.5 py-0.5
                text-gold-400 leading-none"
              title="打开面板时主循环暂停"
            >
              ⏸ 海面暂停
            </span>
          )}
          {/* 手机页脚允许换两行；桌面空间足够时才单行截断。 */}
          <span className="min-w-0 t-caption leading-snug md:truncate" data-testid={`${testId}-footer`}>{footer}</span>
        </span>
        <span className={`${isTouch ? 'hidden' : 'hidden md:flex'} items-center gap-3 t-caption font-serif text-gold-600 tabular-nums shrink-0`}>
          <span>1–8 换面板</span>
          <span className="text-gold-600">·</span>
          <span>Esc {backLabel}</span>
        </span>
      </div>
    </div>
  )
}
