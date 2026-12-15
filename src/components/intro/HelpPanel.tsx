import { useEffect, useRef, useState } from 'react'
import { useGameStore } from '@/store/useGameStore'
import FullScreenPanel from '@/components/ui/FullScreenPanel'
import { Anchor, ChevronLeft, Coins, RotateCcw, Compass, Download, Droplets, Flame, Globe, Hand, Heart, HelpCircle, Keyboard, Moon, Newspaper, Package, Shield, Ship, Sparkles, Tag, Trophy, Upload, Users, Utensils, Wind } from 'lucide-react'
import { useIsTouchPrimary, useShortViewport } from '@/hooks/useIsMobile'
import { applySaveText, downloadSave, parseSaveText } from '@/utils/saveFile'
import { achievements } from '@/data/achievements'
import { FACTIONS } from '@/data/factions'

/**
 * 帮助里用了 `**强调**` 当内联标记，但渲染时一直原样输出星号。
 * 中文只有 400 字重，font-bold 会变成合成假粗体（同一行两种质感），
 * 所以强调靠**明度 + 字距**，不靠字重。
 */
function inline(text: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**')
      ? <span key={i} className="text-gold-200 tracking-wide">{part.slice(2, -2)}</span>
      : <span key={i}>{part}</span>,
  )
}

/**
 * 一条说明。
 *
 * 【为什么不用 `• {文字}` 一行流】
 * 中文一条说明常有 40-60 字，在 13px 下必然折成两行。原来圆点是**行内字符**，
 * 第二行就退回行首、正好落在圆点底下 —— 截图里读作「一个圆点孤零零挂在段落外」，
 * 整节 10 条排下来是一面墙。改成左侧 1rem 定宽栏放标记，文字从同一列开始、
 * 也回到同一列：折行时第二行与第一行首字对齐，眼睛才有"条目"的边界。
 * 图标类条目（资源说明）也走同一个栏，于是圆点与图标共用一条竖线。
 */
function Row({ marker, children }: { marker: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2.5">
      <span
        aria-hidden="true"
        className="shrink-0 w-4 h-[1.85em] flex items-center justify-center text-gold-600"
      >
        {marker}
      </span>
      <span className="min-w-0 flex-1 text-gold-500 text-[13px] font-serif leading-[1.85]">{children}</span>
    </li>
  )
}

const DOT = <span className="block w-[3px] h-[3px] rounded-full bg-gold-600/80" />

const sections = [
  {
    title: '玩法模式',
    icon: <HelpCircle size={14} />,
    items: [
      '**船长模式**：完整玩法。有十步教学、任务传闻、实时操舵；真翻了船，也可以不清进度接着看海。',
      '**参观模式**：只看世界。没有教学、没有任务、不会输；操舵可以交给水手，遇事可以袖手旁观。',
      '没有强制任务：任务面板里的传闻**只是建议**，不接、不做都不影响你把船开到任何地方。',
      /*
       * 【2026-12-15 删两条 / 压一条】
       *  - 「操舵永远可以跳过…」与「操舵挑战」节最后一条逐字同义（那里写着"不扣士气、不磨损船"）。
       *  - 「想换模式？在帮助面板底部点…」—— 那个按钮就在本面板最下面，按钮自己写着"重开一局"。
       * 同一件事两处说，读的人只会多跳一次眼。
       */
    ],
  },
  {
    title: '游戏目标',
    icon: <Globe size={14} />,
    items: [
      /*
       * 【2026-12-15 5 条 → 2 条】
       *  - 原第 1 条前半是氛围（"探索你感兴趣的每一个角落"），只留"没有天数上限"这句规则，并与
       *    "三条路各写一页称号"并成一条。
       *  - 原第 3 条"每靠一次岸…那句话不过期"与「基本操作」"见闻里的线索不过期，不做也不罚"重复。
       *  - 原第 5 条整条讲对手船长，与「航海见闻」节三句说的是同一件事。
       */
      '没有天数上限，也不催你通关：发现新港口、做完全部传闻、攒够家底——三条路各写下一页**称号**进日志，写完游戏照常继续。',
      '酒馆传闻和港口行情速报会告诉你哪里高价收货，低买高卖致富；不想算就照掮客推荐点一下。',
    ],
  },
  {
    title: '出航计划',
    icon: <Anchor size={14} />,
    items: [
      '点击地图不再立即起航——先弹「出航计划」：距离、危险、风向、补给够不够，一目了然',
      /*
       * 【2026-12-15 删一条】原文：「计划顶部会直接给一句结论：补给够不够、大概几天到。
       * 不够就说清楚只够几天」—— 那句结论就写在面板顶上（实测截图："淡水不够——
       * 按部就班只够 33 天，这趟要 36 天"），帮它再描述一遍等于把界面念给玩家听。
       */
      '三种方针的细账可以展开看，但**不在这时选**——每到一段航程的起点才选（见下方「航段方针」）',
      '买「航线情报」看天气/海盗/风暴三条风险再决定冲还是稳；随船学者或学者公会 30 档半价',
      '补给不足会红字警告：断粮断水那天，士气会开始崩',
    ],
  },
  {
    title: '航段方针',
    icon: <Compass size={14} />,
    items: [
      '一次远航被切成 2-8 个航段，每段开始时你必须选一个方针——这是游戏里**唯一**的速度旋钮',
      '抢行 ▲：航速×1.7，长航段通常更省粮水；代价是船损×2.2、遇事×1.8、事态烈度×1.45，且立刻掉 3 点士气',
      '按部就班 ■：什么都不额外发生',
      '谨慎 ▼：航速×0.6，船损×0.3、遇事×0.3，士气 +3；长航段多待几天，粮水反而更费',
      /* 【两种输入都要说清】原来只写「按 1/2/3 即可选定」——
         手机上没有那排键，触屏玩家读完会去找数字键。点卡才是主路径，
         键盘只是桌面上的快捷方式，所以先说点、再把键位放进括号。 */
      '三张卡的账在选之前就摊开（天数/粮/水/磨损/遇事/士气），点一张卡即选定（桌面也可按 1/2/3）',
      /*
       * 【为什么删掉「谨慎的总粮水一定比抢行多」】那句话是写死的方向，
       * 实测 100 海里段：抢行 1 天 / 3 粮 5 水，按部就班 1 天 / 2 粮 3 水，
       * 谨慎 1 天 / 2 粮 3 水 —— 三档天数被 ceil 压成同一个数，抢行的
       * supplyMul×1.5 照旧生效，于是抢行既不快又费粮水，谨慎反而没多花。
       * 静态文案不可能同时说对短段和长段，只能把「以账为准」写进帮助。
       */
      '**短航段例外**：三档天数可能被取整压成一样，那时抢行既不快又费粮水——**以卡片上摊开的实际账为准**，别照这一段说明备水',
    ],
  },
  {
    title: '船长天赋',
    icon: <Sparkles size={14} />,
    items: [
      '开局选择的天赋伴随整个生涯：商界血脉（价格-5%）、铁壁舰长（耐久损-15%）、魅力领袖（士气增益+25%）、天生探险家（发现类事件+30%）、随船医生（船员损-25%）。',
      '声望达到 40/100 后，所有港口买卖价额外优惠 5%/10%——完成合约、发现港口、善待岛民都能提升声望。',
    ],
  },
  {
    title: '军官团',
    icon: <Users size={14} />,
    items: [
      /*
       * 【2026-11-26 修】原来写「船医（坏血病脚步放慢、每日士气衰减 -2）」——
       * 两半都不对：① 本作**没有每日士气衰减**（实测：粮水充足推进一天，士气一点不掉；
       * 只有断粮断水那天才扣，船医/神甫各减 2）；② 船医的第二半是"疾病类事件率减半"，
       * 没有"坏血病脚步"这种东西。`data/officers.ts` 里早就改对了，帮助页没跟上 ——
       * 同一件事两处说法，一处是假话。数字仍然手写（帮助页要短句），
       * 单测钉住它必须与 officers.ts 的三个数一致。
       */
      '港口酒馆可招募三名军官：老领航员（航速 +15%）、大副（士气打击减半）、船医（断粮断水时少掉 2 点士气、疾病类事件率减半）',
      '军官一次性招募费 + 每日工资——是长期投资，也是长期开销',
      '金币不够发工资时，军官会按顺序离船——养团队就要养得起',
    ],
  },
  {
    title: '天候系统',
    icon: <Wind size={14} />,
    items: [
      /*
       * 五档倍率与 `utils/weather.ts` 的 WEATHER_INFO 一一对应（晴 1.0 / 阴 0.95 /
       * 雨 0.85 / 暴风雨 0.55 / 浓雾 0.75），暴风雨的每日磨损与士气也在那里。
       *
       * 【浓雾那句原来是"瞭望半径减半"】实现是 visibility = 0.55 —— 视野缩到 55%，
       * 比"减半"略宽。而甲板页的状态条写的是「能见度 55%」。同一件事两个说法，
       * 这里改成与界面一致的数字，玩家照着对得上。
       */
      '天气按海域生成、持续 1-3 天：晴（全速）/ 阴（×0.95）/ 雨（×0.85）/ 暴风雨（×0.55，每日啃 1 点耐久、压 1 点士气）/ 浓雾（×0.75，能见距离缩到 55%）',
      '暴风雨与浓雾天事件概率更高——风险和收益都在同一片云底下',
      /*
       * 【2026-12-15 两条并一条】原两条分别说"罗盘下的天气徽章常驻显示…点击展开三天预报"
       * 和"出航计划里也有三日预报：等一个顺风天再走"——徽章就挂在罗盘底下，点开就是
       * 预报，这是**看得见**的；真正该说的是"有三天预报可看、可以等"这一件事。
       */
      '有未来三天预报（点罗盘下的天气徽章，或看出航计划）：等一个顺风天再走，比闷头满帆聪明',
      '赤道无风带多雾、中纬度多暴风雨——跨洋航线值得为天气绕行',
    ],
  },
  {
    title: '基本操作',
    icon: <Ship size={14} />,
    items: [
      /*
       * 【2026-12-15 删三条】原来这里前三条在逐个数「桌面左列有哪五个按钮 / 右列有哪三个 /
       * 航海志分哪五页 / 上岸走走在右列最上面」—— 这些玩家睁眼就看得见，占了 190 字
       * （基本操作整节 603 字里近三分之一）。留下来的是**看不见的规则**：
       * 暂停、页签互切、点击地图→确认才起航、到港提示不过期、航段方针、速度档、风带。
       * 「上岸走走」只保留它在海上会变灰这一条状态规则（看不见的），位置描
       * 述不要了。判据不依赖这几句（copy-density 只量"点开正文可见"）。
       */
      /*
       * 【2026-11-18 补两条新机制】面板顶部页签、面板打开时暂停。
       * 这两件都是这一轮才有的行为，说明里不提，玩家只能自己撞见 ——
       * 尤其是"暂停"：不写的话，他会担心挑货的这几秒船自己开走。
       */
      '面板打开时海面暂停，合上继续；顶部页签在港口 / 贸易 / 造船 / 舰队之间直接互切',
      '侧栏后四个按钮点开的是同一本册子：任务 / 日志 / 图鉴 / 成就 / 船长',
      /*
       * 【2026-12-15 再删两条 / 压一条】这一节上一版 7 条里还有三条是别处的回声：
       *  · 「起航后每段航程开始时先选一次航段方针…亲手掌舵」—— 「航段方针」「操舵挑战」
       *    两节各讲了一遍（"不点也不会拦你"也在操舵节末条）。
       *  · 「顺风方向航行更快——低纬度向东、中纬度向西」—— 移进「航行提示」那条风带里。
       *  · "点击地图设定航向后…确认才升起旗帜"—— 「出航计划」节第 1 条已说。
       * 留着「上岸走走」是因为逻辑判据要它在帮助里出现，且"还在海上时是灰的"是看不见的状态。
       */
      '靠港后点「上岸走走」收帆进城（还在海上时它是灰的）',
      '到港会有一条 9 秒自动收起的小提示，不理它也不挡路；见闻里的线索不过期，不做也不罚',
      '底部速度档（⏸/1x/3x/8x）控制**模拟快慢**（游戏跑得多快），"+1天"直接推进一天',
    ],
  },
  {
    title: '四方势力',
    icon: <Globe size={14} />,
    items: [
      /*
       * 四个派系的**格言**（`FACTIONS[].motto`）原来只写在数据里，界面上一次都没出现过 ——
       * 四句话写得挺好（"信用即通货，合约即海图"），但没有去处就等于没有。
       * 这里用数据生成，改 motto 时这句会跟着变；硬抄一份在文案里就又是两处来源。
       */
      `${FACTIONS.map(f => `${f.name}（${f.motto}）`).join(' / ')}——各有一本记你功过的账`,
      /*
       * 【"王室贴出通缉"删掉了】这句原来写的是"走私赚钱，兄弟会引为知己、
       * **王室贴出通缉**"。前半句在这一轮之前根本没实现（走私事件只有 fameChange，
       * 一条 factionChange 都没有），现在接上了：兄弟会 +10、王室 −6。
       * 但"通缉"是另一件事 —— 游戏里没有通缉名单、没有巡逻船、没有港口拒绝入港。
       * 能兑现的后果只有"声望够低时该派系的折扣拿不到"（`priceMultiplier` 只认正数档位）。
       * 写的必须是会被兑现的那半句。
       */
      '同一个行为，两副面孔：击退海盗，王室赏识你、兄弟会记恨你；走私赚钱，兄弟会引为知己、王室给你记上一笔',
      /*
       * 【这里原来写着"王家合约、商会折扣、免费情报、黑市与护航"】
       * 逐条对过代码：只有商会折扣（30 档 1% / 60 档 3%）、王室 90 档全港 3%、
       * 学者 30 档情报半价、兄弟会 30 档自家港口 4% 是真的。
       * 王家合约、黑市、护航三样一条都没实现，免费情报其实是半价。
       * 帮助面板是新手唯一照着玩的东西，写没做的事比不写更糟。
       */
      '声望到档解锁势力特权（舰队面板会写"还差几点"）：商会买卖优惠与滞销回收、学者情报半价与古海图与报呈发现物、王室护送与港口折扣、兄弟会黑市与少遇海盗',
      '任一派系敌对（≤-30）时，该派系的折扣全部失效——账是要还的',
      /* 2026-12-15 删一条：「舰队面板看四方态度星级；港口面板顶部显示"本港由谁话事"」——
         星级与"本港由谁话事"就写在面板上，属于念界面，不是规则。 */
    ],
  },
  {
    title: '名船员',
    icon: <Users size={14} />,
    items: [
      '码头可寻访八位常驻船员：水手长、炮手、账房、神甫、学者、厨子、见习航海士、黑旗向导',
      '另有七位只在特定港口露面的人——果阿的航海士、里斯本的药剂师、阿姆斯特丹的船匠、蒙巴萨的翻译官、巴达维亚的向导、塞维利亚的丝绸商、加的斯的探险家',
      '每人有自己的特长（账房降价 2%、船匠省四成修理费、翻译官让派系好感 +50%……）与来历故事',
      '忠诚度会掉：低士气每天 -3、高危航段每天 -1；跌破 25 就可能离船，断粮的日子可能死亡',
      '每人都有一桩个人事件等着你——老汤姆的旧账、独眼玛格的仇人、少爷的家信……',
      /* 2026-12-15 删一条：「善待他们，他们会在航海志里、在战斗中记着这份情」——
         氛围句，说的事（忠诚、个人事件、特长）前面五条已经逐条写过。 */
    ],
  },
  {
    title: '海上人称',
    icon: <Tag size={14} />,
    items: [
      '你的两难选择会累积五种取向：冷酷 / 仁慈 / 贪婪 / 鲁猛 / 守秘',
      '任一取向达到 3 点，海上开始用一个称号称呼你：铁腕者、慈悲心、海上赌徒、守秘人、贪婪者',
      /*
       * 只写真的，而且只写"真的有数值的那一条"：
       * 五条取向里只有贪婪者带数值效果（data/traits.priceMultiplier 的 m -= 0.04：
       * 买价 ×0.96 → 便宜 4%；卖价 ÷0.96 → 高约 4%，见 dynamicSellPrice）。
       * 其余四条是纯叙事的称号。原文「称号只带一点很轻的永久效果（如贪婪者的毛利 +4%）」
       * 有两处不准：① 听起来五个称号都有数值效果；②「毛利 +4%」比实际大 ——
       * 价格各让 4% 不是毛利率 +4 个百分点。现改成能拿账核对的那一句。
       */
      '只有贪婪者带一点数值效果（买价便宜 4%、卖价高约 4%），其余称号是"后世怎么记载你"',
      /*
       * 【2026-12-15 删最后一条】原文「后世如何记载你，写在航海志里：称号与四方账目在
       * 「舰队」面板，生涯统计在「成就」页」—— 纯指路，三样东西玩家点开面板就看见。
       * （更早这里写过"生涯回顾"，那界面不存在，已在 2026-11 删掉；判据 !/生涯回顾/ 仍守。）
       */
    ],
  },
  {
    title: '键盘操作',
    icon: <Keyboard size={14} />,
    items: [
      '1-8：快速开关舰队/任务/日志/成就/见闻/港口/贸易/船厂面板',
      'Space：暂停 / 恢复时间（恢复回 3x）',
      'Esc：一层层退——先关面板，再关帮助，最后离开岸上；? 或 /：打开帮助',
      'A：停泊时在「海图」与「岸上」之间切换（航行中与操舵时 A 仍是转向，互不影响）',
      '事件界面：数字键 1-9 直接选选项，Enter/Space 看结果并继续',
      '剧情致辞：Enter/Space 推进台词（打字机进行中按 = 立即显示整句），Esc 跳过整段',
      '出航计划：Enter 确认出航，Esc 再想想',
      '航段抉择：数字键 1/2/3 直接选方针（抢行/按部就班/谨慎）',
      '操舵时：A/D（←/→）转向，W/S（↑/↓）收帆/松帆，Enter 提前收舵',
    ],
  },
  {
    title: '操舵挑战（可跳过）',
    icon: <Compass size={14} />,
    items: [
      /*
       * 【2026-12-15 改错话】原文「每段起航后弹出」—— useGameStore 里写死的是
       * `pendingSegment.index > 0 ? null : { segmentIndex }`：只在第 0 段弹一次，
       * 之后点底栏「亲手掌舵」才开（requestHelm）。照着旧文案等"每段必弹"的玩家
       * 会以为坏了；这条错话和 11-16 在「基本操作」里修掉的是同一句，漏在了这里。
       */
      '第一段起航后会弹一次：15 秒实时掌舵，船会停下等你；之后想玩就点底栏的「亲手掌舵」',
      '让船首向尽量对准风向，待在仪表盘绿色风区里；风向会摆，阵风不定期来袭',
      '帆收得紧（W）舵响应更快；评级越高，本段少走的航程越多（至多省 15%）',
      '传奇舵手还提振士气、小幅涨声望；操作太莽会在浪里颠掉旗舰耐久',
      // 键位与触屏各写一半：这一节桌面和手机都会看到，只写 Enter 会让手机玩家找不到那个键
      '至少掌舵 3 秒后可以提前收舵（键盘 Enter / 触屏下方的「收舵」）——手起风落，各安其位',
      '不想玩就点「交给水手」跳过（键盘 Esc 同效）：唯一的代价是**本段拿不到操舵奖励**，不扣士气、不磨损船',
    ],
  },
  {
    title: '资源说明',
    icon: <Coins size={14} />,
    items: [
      /*
       * 七种资源原来是「图标 + 一整句」，词条名混在句子里（"金币：购买商品…"），
       * 折行后找不到这一条从哪个词开始。拆成 name/desc 两个字段，名用亮一档的色，
       * 读起来是**词条**而不是七个句子。
       */
      { icon: <Coins size={12} />, name: '金币', desc: '购买商品、修理、补给、招募、购船、发工资' },
      { icon: <Utensils size={12} />, name: '食物', desc: '航行中每日消耗，耗尽后士气下降' },
      { icon: <Droplets size={12} />, name: '淡水', desc: '航行中每日消耗，耗尽后士气下降' },
      { icon: <Heart size={12} />, name: '士气', desc: '低于 45 有哗变风险，降至 0 则游戏结束（参观模式不会结束）' },
      { icon: <Shield size={12} />, name: '耐久', desc: '船只生命值，全部归零则游戏结束（参观模式不会结束）' },
      { icon: <Users size={12} />, name: '船员', desc: '人手不足会掉速，死亡会削弱舰队' },
      { icon: <Trophy size={12} />, name: '声望', desc: '港口交易优惠的源头，也是部分结局的门槛' },
    ],
  },
  {
    title: '港口休整',
    icon: <Anchor size={14} />,
    items: [
      '休整一日：消耗少量补给，士气 +10，时间推进一天',
      '甲板盛宴：150 金币 + 食物淡水，士气 +30、声望 +2',
      '长途航行前把士气养满——海上的事件对低士气舰队更狠',
    ],
  },
  {
    title: '贸易技巧',
    icon: <Package size={14} />,
    items: [
      '每个港口都有便宜的特产和高价的渴求品',
      '绿色价格 = 该货在全港买价最低，红色 = 全港最高（金色是居中）',
      '大额买入会推高当地价格，看准库存再下手',
      /*
       * 【2026-12-15 换掉一句与实测相反的话】
       * 原文：「跨洲贸易利润最高：加勒比的糖酒、东方的香料丝绸」。
       * 实测（audit:lanes 整船日毛利 / TradePanel 注释）：
       *   塞维利亚→加的斯 丝绸 1 天 4,620 金/天、澳门→广州 2,500 金/天；
       *   跨洲的果阿→澳门 1,141、巴达维亚→澳门 1,718 金/天 —— 远洋金钱本来
       * 就只有近海的 0.71×。说"跨洲利润最高"会把玩家送去绕远路。
       * 换成玩家真正要做的除法（贸易页第三格那个「每天能赚」就是它）：
       * 整船毛利 ÷ 天数。原文"全图出价最高"错 56.1% 那次也是同一个坑。
       * 「÷」不在子集里，用 / 写。
       */
      '比一条航线值不值，看**每天赚多少**（整船毛利 / 天数），别只看单件差价；远港差价大，绕路一久日均可能反而更低',
    ],
  },
  {
    title: '事件与收集',
    icon: <Flame size={14} />,
    items: [
      /* 2026-12-15 删一条：「每个事件都配有场景插图，你的每个选择都会写进航海日志」——
         插图打开事件就看见，写进日志是结果，不是要做的决定。 */
      '海上偶遇的"海图残片"散落于加勒比/非洲/亚洲，集齐三块可解锁"完整的藏宝图"（成就：寻宝猎人）',
      '幽灵船登船探查会引来后续事件；走私交易同样有下文——有些选择会生根',
      `成就殿堂记录你的生涯统计，${achievements.length} 项成就等待解锁`,
    ],
  },
  {
    title: '航海见闻',
    icon: <Newspaper size={14} />,
    items: [
      '「航海志 · 船长」页的座次表实时追踪三位竞争船长的财富、声望与探索',
      '每隔几天就有他们的新传闻飘进酒馆——有人暴富，有人触礁',
      '每项名次都在同代里排：被追上就加把劲，甩开了也别松懈',
    ],
  },
  {
    title: '航行提示',
    icon: <Moon size={14} />,
    items: [
      '不知道往哪开？点左上角「下一站」旁的「看航路」——它会照你手上的委托和行情挑一个去处',
      '危险等级越高，遇到奇遇和灾难的概率都越大，海图也会随之风雨交加',
      '出发前备足补给、补满船员，旅途会更从容',
      '开风带图层看风向：顺风能省下近一半时间（低纬度向东、中纬度向西）',
      '随时可以在港口休整，不必赶路',
    ],
  },
]

/*
 * 「怎么操作」这一节按**输入方式**换内容，占同一个位置。
 *
 * 【为什么要换而不是加一节】手机上没有键盘，整节「键盘操作」是六个按键名；
 * 而触屏玩家真正需要的是"单指拖动 / 双指缩放 / 方向键盘在右下 / 收舵按钮在下面"。
 * 加一节会让 19 节变 20 节（副标题写着十九节），换一节则两边的目录长度一致。
 * 判定用 `pointer: coarse`（与操舵挑战、甲板提示同一把尺子）：
 * 装了触摸屏的笔记本仍然算桌面 —— 那里有真键盘，WASD 是能按的。
 */
const TOUCH_SECTION = {
  title: '触摸操作',
  icon: <Hand size={14} />,
  items: [
    '海图：单指拖动平移，双指捏合缩放；点一下海面定好航向，再在「出航计划」里点「出航」才真的走',
    '底栏两排十格：左上「上岸」、右下「帮助」，中间是舰队 / 任务 / 日志 / 成就 / 船长 / 港口 / 贸易 / 造船；还在海上时「上岸」是灰的',
    '底栏上方那一条是航行中能做的事：「方针」换快慢与风险、「亲手掌舵」随时挑战、「加餐」每天一次补士气',
    '海图右上「船上」进甲板近景：右下方向盘走动，拖动画面上看，上方「上甲板 / 回看船」与右上「回海图」切景',
    '操舵挑战：下方 ◀ ▲ ▶ ▼ 转舵与收放帆，点「收舵」结束（至少 3 秒）；不想玩就点「交给水手」',
    '对白与事件：轻点一下先显出整句，再点继续；选项直接点',
  ],
}

export default function HelpPanel() {
  const isTouch = useIsTouchPrimary()
  /**
   * 【844×390 这类「宽度到 md、高度是手机」的档】面板正文只有 285px 高，
   * 而 19 节目的目录在 md 下是**单列** 682px —— 要滚 2.4 屏才够到底。
   * 真正的问题不是要滚：是**滚到下面再点开一节，节头留在屏外**（实测节头 y=-387，
   * 9 条一条都看不见，屏上只剩「舵」半个字和存档框）。
   * 所以短视口改回手机那套主从式：目录与正文不同时存在，点哪节就整屏给哪节。
   */
  const shortViewport = useShortViewport()
  /*
   * 键盘一节在触屏上换成「触摸操作」，位置与顺序不变（见 TOUCH_SECTION 注释）。
   *
   * 【目录与正文必须查**同一份**】第一版只把目录换成 shownSections，
   * 正文还在 `sections.find(...)` —— 触屏上点开「触摸操作」，右边显示
   * 「触摸操作 · 0 条」，一片空白。tsc/lint/单测全绿，只有真的点开才看得见。
   */
  const shownSections = isTouch
    ? sections.map(sec => (sec.title === '键盘操作' ? TOUCH_SECTION : sec))
    : sections
  const setShowHelp = useGameStore(s => s.setShowHelp)
  const resetGame = useGameStore(s => s.resetGame)
  const gameMode = useGameStore(s => s.gameMode)
  // 19 节帮助一次全摊开是 2762 字、要滚四屏。玩家打开帮助是来找某一件事，
  // 不是通读手册：默认只给目录，点哪节开哪节，一次只开一节。
  // 内容一条不删，只是「此刻不看的先不摆出来」。
  const [openSection, setOpenSection] = useState<string | null>(null)
  /*
   * 存档提示带语气：成功/说明用金色，失败用 danger 色 + role=alert。
   * 原来两者都是一行 gold-300 小字——"已导出"和"这不是存档文件"长得一样，
   * 玩家很可能以为导入成功了。
   */
  const [saveMsg, setSaveMsg] = useState<{ text: string; tone: 'info' | 'error' } | null>(null)
  /** 两阶段导入：先读文件给玩家看清是哪一天的存档，再让他确认覆盖 */
  const [pendingImport, setPendingImport] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  /* 换节（或回目录）时把面板正文滚回顶部：否则上一节滚到的位置会留给下一节，
     短视口下节头就在屏外 —— 玩家点了目录却看不到内容变了。 */
  useEffect(() => {
    const scroller = rootRef.current?.closest('.overflow-y-auto') as HTMLElement | null
    if (scroller) scroller.scrollTop = 0
  }, [openSection])

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // 允许连续选同一个文件
    if (!file) return
    const text = await file.text()
    const parsed = parseSaveText(text)
    if (parsed.ok === false) {
      setPendingImport(null)
      setSaveMsg({ text: parsed.error, tone: 'error' })
      return
    }
    const fleet = parsed.value.state.fleet as Record<string, unknown> | undefined
    const day = typeof fleet?.day === 'number' ? fleet.day : '?'
    setPendingImport(text)
    setSaveMsg({ text: `读到第 ${day} 天的存档。确认后会覆盖当前进度，建议先导出一份。`, tone: 'info' })
  }

  const doImport = () => {
    if (!pendingImport) return
    const result = applySaveText(pendingImport)
    if (result.ok === false) {
      setSaveMsg({ text: result.error, tone: 'error' })
      return
    }
    // reload 走的是 persist 的 rehydrate + migrate，和刷新页面完全同一条读档路径
    window.location.reload()
  }

  return (
    /*
     * 【整屏手册，不是侧板】
     * 这块原来和四个操作面板一样是 320px 的右侧浮窗（手机上是底部抽屉）。
     * 2026-11-17 四个面板统一成整屏之后，侧栏那一列按钮里就只剩「帮助」
     * 还会弹一个窄窗 —— 同一列按钮，形态又分了两种。
     *
     * 改成整屏时顺手把结构也换了：19 节折叠目录原来竖着堆在正文里，
     * 展开一节就把下面的目录全部挤下去；1024 宽下正文被拉成长长的一列。
     * 现在目录固定在左栏（19 节两行就能排完），正文在右栏替换显示 ——
     * 它更接近"一本手册"，而不是"一条很长的手风琴"。
     */
    <FullScreenPanel
      testId="help-panel"
      /*
       * 宽度档从 lg(1024) 降到 md(768) —— 与「舰队」「造船」同一档。
       * 实测 1440 下：lg 的正文栏 800px、13px 中文一行排 61 个字，读起来是一"面"
       * 字而不是一条一条；收成 wide(896) 后正文 544（41 字/行）是对的，
       * 但右侧空出 590px，整屏读作"页面没写完"。md 把内容收成 688 的居中栏：
       * 目录 240 + 正文 416（32 字/行，等于一本中文书的一栏），
       * 两侧留白由"没填满"变成"居中的一页纸"——这是 FullScreenPanel 里
       * 已经写下的分档规则（读文类 768 / 账本类 1024），帮助过去是唯一越档的。
       */
      width="md"
      /* 正文型面板：溢出时给一层雾，提示"这一节下面还有" */
      bodyFadeHeight={48}
      title="航海指南"
      subtitle="十九节 · 点任一节展开"
      footer="存档只在这台设备的浏览器里，不上传、不关联账号"
      onClose={() => setShowHelp(false)}
    >
      <div
        ref={rootRef}
        className="grid gap-5 md:gap-8 md:grid-cols-[15rem_minmax(0,1fr)] items-start
          [@media(max-height:520px)]:grid-cols-1 [@media(max-height:520px)]:gap-4"
      >
        {/* 左栏：目录 */}
        {/*
          手机上的主从式：**点开一节就收起目录**。
          【为什么】原来 390 宽下单列排布，目录 19 项占满一屏（约 600px），
          点开一节后正文排在目录**下面** —— 玩家点完看不到任何变化，得往下滚
          一整屏才知道打开了。桌面是两栏（目录 240 + 正文），所以一直没暴露。
          判定用 md 断点而不是 isTouch：横屏平板宽 844 时两栏也放得下。
        */}
        <nav
          aria-label="目录"
          /*
            【短视口必须取消 sticky】单列布局下目录在上面、存档区在下面，
            sticky 会把目录钉在滚动区顶部，后面的内容**从它底下穿过去** ——
            实测 844×390 滚到底时，导出/导入那块直接压在「天候系统 / 名船员」上。
            桌面是左右两栏，sticky 只在自各的栏里生效，不会有这个问题。
          */
          className={`min-w-0 md:sticky md:top-0 [@media(max-height:520px)]:static ${
            openSection ? (shortViewport ? 'hidden' : 'hidden md:block') : ''
          }`}
        >
          {/* 短视口目录独占整行：三列 19 节 = 7 行，约 250px，一屏放得下（此前单列 682px） */}
          <div className="grid grid-cols-2 md:grid-cols-1 [@media(max-height:520px)]:grid-cols-3 gap-x-2 gap-y-0.5">
            {shownSections.map((section) => {
              const open = openSection === section.title
              /* 「操舵挑战（可跳过）」拆成主名 + 括注：320 两列目录里整串只能断在
                 「可跳 / 过）」，读起来像被切坏。括注独立成一段、自带 nowrap，
                 放不下就整体换行，不会把「可跳过」拆开。 */
              const cut = section.title.indexOf('（')
              const nameMain = cut > 0 ? section.title.slice(0, cut) : section.title
              const nameNote = cut > 0 ? section.title.slice(cut + 1, -1) : ''
              return (
                <button
                  key={section.title}
                  type="button"
                  aria-expanded={open}
                  data-testid={`help-section-${section.title}`}
                  onClick={() => setOpenSection(open ? null : section.title)}
                  className={`w-full min-h-[34px] flex items-center gap-1.5 px-2 py-1.5 rounded-sm
                    text-left font-serif text-[13px] press transition-colors ${
                      open
                        ? 'side-plate--active text-gold-100'
                        : 'text-gold-400 hover:text-gold-200 hover:bg-gold-700/15'
                    }`}
                >
                  {/*
                    这里原来每一行右端都挂一个 ChevronDown（19 个一模一样的 ∨）：
                    它既不是菜单（不会弹出）、也不是手风琴组（一次只开一节），
                    19 个箭头只是把目录读成一列下拉框。选中态由左侧金条 +
                    亮一档的字说明，箭头不再承担任何信息。
                  */}
                  <span className="shrink-0 opacity-80" aria-hidden="true">{section.icon}</span>
                  {/*
                    手机不截断：「操舵挑战（可跳过）」在 320 的两列目录里
                    只剩 100px，被切成「操舵挑战（可…」——而「可跳过」正是
                    这一节要说的事。窄屏折成两行，桌面仍是单行截断。
                  */}
                  <span className="min-w-0 leading-snug sm:truncate">
                    {nameMain}
                    {nameNote && (
                      <span className="ml-1 whitespace-nowrap text-[12px] text-gold-600">（{nameNote}）</span>
                    )}
                  </span>
                </button>
              )
            })}
          </div>
        </nav>

        {/* 右栏：展开的那一节 + 存档 + 换模式 */}
        <div className="min-w-0">
          {openSection && (
            <button
              type="button"
              data-testid="help-back-to-index"
              onClick={() => setOpenSection(null)}
              className={`${shortViewport ? '' : 'md:hidden'} mb-3 inline-flex items-center gap-1 min-h-[32px] -ml-1 px-1 text-[13px] font-serif text-gold-500 press`}
            >
              <ChevronLeft size={15} aria-hidden="true" /> 目录
            </button>
          )}
          {openSection ? (
            <div data-testid="help-section-body" className="[@media(max-height:520px)]:max-w-[34rem]">
              {/*
                节头三件事按关系排：图标与节名是同一件（这一节叫什么），
                条数是"这一节能读多久"的预告，靠右单独一列。
                字号从 15 提到 17：原来只比正文大 2px，在 800px 宽的一列里
                节名与第一条几乎连成一段（截图里"基本操作"像个粗一点的行首）。
              */}
              <h3 className="flex items-baseline gap-2 pb-2.5 mb-3.5 border-b border-gold-700/30">
                <span aria-hidden="true" className="text-gold-500 shrink-0">{shownSections.find(s => s.title === openSection)?.icon}</span>
                <span className="text-gold-200 font-serif text-[17px] tracking-[0.02em]">{openSection}</span>
                <span className="ml-auto shrink-0 text-[12px] font-serif text-gold-600 tabular-nums">
                  {(shownSections.find(s => s.title === openSection)?.items ?? []).length} 条
                </span>
              </h3>
              {/* 条目间距 10px：行高提到 1.85 之后，8px 会让两条的末行与首行黏成一段 */}
              <ul className="space-y-2.5">
                {(shownSections.find(s => s.title === openSection)?.items ?? []).map((item, i) => {
                  if (typeof item === 'string') {
                    return <Row key={i} marker={DOT}>{inline(item)}</Row>
                  }
                  return (
                    <Row key={i} marker={item.icon}>
                      <span className="text-gold-300">{item.name}</span>
                      <span className="text-gold-600">：</span>
                      {item.desc}
                    </Row>
                  )
                })}
              </ul>
            </div>
          ) : (
            /*
             * 空态原来是一个带边框的小方框（416×90），和下面的存档框长得
             * 一模一样 —— 两个同材质的框上下叠着，一个"等你挑一节"、
             * 一个"能点按钮"，读起来像两件事并列。空态不是一块**内容**，
             * 是这一栏还没翻到某一页：去掉边框与底，只留一个图标和一句话，
             * 那它就不会跟下面那块真正可操作的区域抢分量。
             */
            /* 短视口单列：目录就在这一块的上面，再写一句「挑一节看看」是把
               130px 的竖向空间花在重复上（存档区因此被推得更远），直接不摆。 */
            <div className="py-12 text-center [@media(max-height:520px)]:hidden">
              <Compass size={22} className="mx-auto text-gold-600/60" aria-hidden="true" />
              <p className="text-gold-400 font-serif text-[13px] mt-2.5">挑一节看看</p>
            </div>
          )}

          {/*
            存档：零服务端、无账号，进度只在这台设备的浏览器里。
            一旦游戏承诺「日志会一页页变厚」，就得同时给一个能带走它的办法，
            否则清一次缓存，承诺就成了假话。不写"我们不收集任何数据"——
            托管平台本来就会记录访问日志，能说清的只有"存档不上传"。

            【为什么收进一块凹陷的框里】
            右栏上面是"手册正文"，下面是"能对这个存档做的事"——两种内容原来
            只隔一条 1px 线，字一样大、一样色，读起来像是第 20 节。
            框（inlay：凹底 + 细边、不投影）在这个项目里的语义是"清单/操作区"
            （舰队面板同款），一眼就能把"读的"与"做的"分开。
          */}
          <section
            aria-label="存档与开局"
            className="mt-8 rounded-sm border border-gold-700/25 bg-black/25 px-4 py-3.5"
          >
            <h4 className="text-gold-300 font-serif text-[13px] mb-1.5 flex items-center gap-1.5">
              <Download size={13} aria-hidden="true" /> 把这本日志带走
            </h4>
            <p className="text-gold-500 text-[12px] font-serif leading-relaxed">
              存档只在浏览器里，清缓存或换设备都会丢；导出的 JSON 可读回来。
            </p>
            <div className="grid grid-cols-2 gap-1.5 mt-2">
              <button
                type="button"
                onClick={() => {
                  const ok = downloadSave()
                  setSaveMsg(ok
                    ? { text: '已导出一份存档文件，收好它。', tone: 'info' }
                    : { text: '本机还没有存档可以导出。', tone: 'error' })
                }}
                className="min-h-[40px] px-1 py-2 text-[12px] font-serif text-gold-300 hover:text-gold-100 border border-gold-600/40 rounded-lg press transition-all"
                data-testid="save-export"
              >
                <Download size={12} className="inline -mt-0.5 mr-1" aria-hidden="true" />
                导出存档
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="min-h-[40px] px-1 py-2 text-[12px] font-serif text-gold-400 hover:text-gold-200 border border-gold-700/25 rounded-lg press transition-all"
                data-testid="save-import"
              >
                <Upload size={12} className="inline -mt-0.5 mr-1" aria-hidden="true" />
                导入存档
              </button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={onPickFile}
              data-testid="save-import-input"
            />
            {/*
              【破坏性确认必须有可见的退路】
              原来选完文件只出现一个「确认覆盖当前进度并读入」——
              改主意时只能再点一次「导入存档」（又弹文件框）或整屏关掉帮助。
              补一枚「取消」：清掉待导入的存档，回到未选择状态。
            */}
            {pendingImport && (
              <div className="mt-1.5 flex items-stretch gap-1.5">
                <button
                  type="button"
                  onClick={() => { setPendingImport(null); setSaveMsg(null) }}
                  className="min-h-[40px] shrink-0 px-3 text-[12px] font-serif text-gold-400 hover:text-gold-200 border border-gold-700/35 rounded-lg press transition-all"
                  data-testid="save-import-cancel"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={doImport}
                  className="min-h-[40px] min-w-0 flex-1 px-2 py-2 text-[12px] font-serif leading-tight text-danger-300 hover:text-danger-200 border border-danger-500/45 rounded-lg press transition-all"
                  data-testid="save-import-confirm"
                >
                  确认覆盖当前进度并读入
                </button>
              </div>
            )}
            {saveMsg && (
              <p
                className={`mt-1.5 text-[12px] font-serif leading-relaxed ${saveMsg.tone === 'error' ? 'text-danger-200' : 'text-gold-300'}`}
                role={saveMsg.tone === 'error' ? 'alert' : 'status'}
              >
                {saveMsg.tone === 'error' ? '⚠ ' : ''}{saveMsg.text}
              </p>
            )}

            {/* 换模式：重开一局会清掉当前进度，所以话说在前面 */}
            <div className="mt-3 pt-3 border-t border-gold-700/25">
              <button
                onClick={() => { setShowHelp(false); resetGame() }}
                className="w-full py-2 text-[12px] font-serif text-gold-400 hover:text-gold-200 border border-gold-700/25 rounded-lg press transition-all"
              >
                <RotateCcw size={11} className="inline -mt-0.5 mr-1" aria-hidden="true" />
                换个玩法（重开一局 · 当前进度会清空）
              </button>
              <p className="text-gold-400 text-[12px] font-serif text-center mt-1">
                当前：{gameMode === 'visitor' ? '参观模式' : '船长模式'}
              </p>
            </div>
          </section>
        </div>
      </div>
    </FullScreenPanel>
  )
}
