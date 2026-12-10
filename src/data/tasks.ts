import { Task } from '@/types'

/**
 * 冒险任务线。
 * - main     主线：远洋探索，推动玩家驶出欧洲
 * - trade    送货合约：在接任务的港口买下便宜货，运到目标港交货领赏
 *             （requiredGoods 会在交货时扣除，赏金叠加在贸易利润之上）
 * - treasure 寻宝
 * - escort   护送
 * minDay 让任务随航行天数逐步浮现，避免一次性铺满列表。
 */
export const tasks: Task[] = [
  /* ============ 主线 ============ */
  {
    id: 1,
    title: '驶向新世界',
    description: '从塞维利亚出发，前往加勒比海的哈瓦那。哥伦布已经证明那里有一片新大陆，去看看吧。',
    type: 'main',
    status: 'available',
    reward: { gold: 200, fame: 10 },
    portId: 6,
    targetPortId: 1,
  },
  {
    id: 2,
    title: '东方的诱惑',
    description: '传说东方遍地黄金和香料。若你有勇气绕过好望角，可到开普敦补给后前往果阿——葡萄牙在印度的据点。',
    type: 'main',
    status: 'available',
    reward: { gold: 500, fame: 20 },
    portId: 6,
    targetPortId: 11,
    minDay: 10,
  },
  {
    id: 3,
    title: '环球之梦',
    description: '麦哲伦证明了这个星球可以绕着走一圈。从塞维利亚启程，抵达遥远的澳门，把东西方连成一线。',
    type: 'main',
    status: 'available',
    reward: { gold: 1200, fame: 40 },
    portId: 6,
    targetPortId: 18,
    minDay: 25,
  },

  /* ============ 送货合约（贸易） ============ */
  {
    id: 4,
    title: '蔗糖订单',
    description: '哈瓦那的蔗糖庄园主委托你把一批优质蔗糖运回塞维利亚。当地糖价便宜，交货还有赏金。',
    type: 'trade',
    status: 'available',
    reward: { gold: 960, fame: 12 },
    portId: 1,
    targetPortId: 6,
    requiredGoods: [{ goodId: 5, quantity: 6 }],
  },
  {
    id: 5,
    title: '朗姆酒贸易',
    description: '皇家港的酒商需要把上等朗姆酒运往伦敦。海盗港的酒便宜得惊人，伦敦人却愿意出高价。',
    type: 'trade',
    status: 'available',
    reward: { gold: 350, fame: 14 },
    portId: 2,
    targetPortId: 8,
    requiredGoods: [{ goodId: 1, quantity: 8 }],
  },
  {
    id: 6,
    title: '象牙委托',
    description: '伦敦的商行委托你从黄金海岸的埃尔米纳采买象牙。西非的象牙比欧洲便宜太多，是一本万利的买卖。',
    type: 'trade',
    status: 'available',
    reward: { gold: 450, fame: 16 },
    portId: 9,
    targetPortId: 8,
    requiredGoods: [{ goodId: 2, quantity: 6 }],
    minDay: 15,
  },
  {
    id: 7,
    title: '香料合约',
    description: '里斯本的王室采购官急需一批东方香料。果阿是香料之都，运回欧洲转手就是数倍利润。',
    type: 'trade',
    status: 'available',
    reward: { gold: 2100, fame: 22 },
    portId: 11,
    targetPortId: 7,
    requiredGoods: [{ goodId: 9, quantity: 5 }],
    minDay: 28,
  },
  {
    id: 8,
    title: '丝路余晖',
    description: '阿姆斯特丹的东印度公司想要中国的上等丝绸。澳门的丝价冠绝全球，一趟远航可抵数年积蓄。',
    type: 'trade',
    status: 'available',
    reward: { gold: 1000, fame: 28 },
    portId: 18,
    targetPortId: 15,
    requiredGoods: [{ goodId: 10, quantity: 5 }],
    minDay: 35,
  },

  /* ============ 寻宝 / 护送 ============ */
  {
    id: 9,
    title: '沉船的坐标',
    /*
     * 【2026-11-30】原来叫「海盗的宝藏」，文案写"在托尔图加附近能找到线索"，
     * 机制却是"开到托尔图加就结算 800 金"——玩家一次没下水、一眼没看见沉船。
     * 按本作的方向（卖的是航路与见闻，不是账本），把它改成**卖坐标**：
     * 老海盗知道在哪、不肯再下海，你替他把这条情报送到买家手里。
     * 800 金是"一条别人拿不到的航路"的价钱，对半分也说得通。
     */
    description: '拿骚的老海盗知道那艘西班牙沉船在哪，可他这辈子不肯再下海。替他把坐标送到托尔图加——买家出的钱，你们对半分。',
    type: 'treasure',
    status: 'available',
    reward: { gold: 800, fame: 30 },
    portId: 3,
    targetPortId: 4,
  },
  {
    id: 10,
    title: '护送商船',
    /*
     * 【2026-11-30】这一单原来是一句空话：文案写"护送他们的商船前往圣胡安"，
     * 机制上只是"开到圣胡安"——没有商船、没有额外海盗、什么都不用护。
     * 现在 `eventEngine.pirateDrawTries` 让 escort 在航时**海盗事件多掷一次**
     * （实测海盗遭遇率 ×1.93），文案也把这件事说破：你护的是货，招来的是黑旗。
     * 赏金 250 → 320 是对"多出来的那几次遭遇"的补偿（4 天航程里约 +4 个百分点）。
     *
     * 【2026-12-10】上面那个补偿算下来只有 **2.4 金/每次判定**（`npm run sim:risk`：
     * 海盗多出的 2.68 个百分点 × 一场遭遇 91 金的期望代价）——320 金买 2.4 金的风险
     * 等于白拿，卡片上"黑旗会顺着旗找过来"是句空话。所以补了事件 id 254
     * 「黑旗跟上了商队」：航程过 30% 之后**必然**被追一次，不看骰子（`mandatory`）。
     * 三支选项的期望代价 131 / 171 / 117 金（最优一支 117），与「黑旗飘扬」的 79
     * 同一量级 —— 海盗事件之间不能差一个数量级。
     * 文案因此可以直说"躲不掉"——它现在是真的。
     */
    description: '卡塔赫纳的商团怕海盗，花重金请一条有炮的船跟着他们走一趟圣胡安。商船挂你的旗、走你的航线——走到半路黑旗一准顺着旗找上来，这一趟躲不掉。',
    type: 'escort',
    status: 'available',
    reward: { gold: 320, fame: 12 },
    portId: 13,
    targetPortId: 5,
    minDay: 12,
  },

  /* ============ 各地商行的委托 ============
   * 【为什么补这一批】20 个港口里原本只有 8 个能接委托（而且塞维利亚一港占了 3 条主线），
   * 其余 12 个港口打开任务面板永远是空的 —— 玩家跑了半个世界，到港没东西可接。
   *
   * 每条委托的三条硬约束（都是可检验的，不是拍脑袋）：
   *   ① requiredGoods 必须**在 portId 这个港口有售**，否则接了就买不到货；
   *   ② 赏金按航程梯度给，不低于同级已有委托；不做"远港给短途钱"的亏本单；
   *   ③ minDay 让远程委托随天数的推进浮现，开局不会铺满整张列表。
   * 数量一律 ≤10，不超过初始货舱容量，保证第一次到港就能接下。
   *
   * 【2026-12-07 补第 ④ 条：赏金要对得上玩家的两条路】
   * 同一批货送去交差，玩家**只有一条路能拿到钱**：货被收走，只结算赏金。
   * 所以只有两条可比的账（航程一样的，只比钱）：
   *   A. 接单：−进货 +赏金
   *   B. 不接：−进货 +到岸卖价
   * 于是 ④ 赏金 > 进货成本，且 赏金 ≥ 到岸卖价（判据在 test/logic.test.ts，写死守着）。
   * 当日实测 18 条贸易委托里 12 条不满足：接了比不接还穷，最惨的 #18 净亏 1128。
   * 那次修法是**把赏金抬到"这批货自己运到目的港能卖的钱"**，不是凭空加钱：
   * 同一批货、同一条航线，玩家自己卖掉本来就拿得到这个数，赏金只是换了个买主
   * （#21 香料×8 在阿姆斯特丹值 3272，所以赏金 1600 → 3400）。
   * 换句话说：这轮改动对全局金币供给是中性的，改掉的是"照着卡片做反而少赚"。
   * 只有 #18 换了货（香料 → 火枪），因为那条航线的香料溢价只有 4%，
   * 赏金抬到 1480 也还是"把本钱还给你"，跑一趟只赚 92 —— 那是假的热闹。
   */
  {
    id: 11,
    title: '要塞的火炮',
    description: '托尔图加的私掠船长手里有一批缴获的火炮，想脱手给卡塔赫纳的守军——不问来路的生意，两边都乐意。',
    type: 'trade',
    status: 'available',
    reward: { gold: 620, fame: 16 },
    portId: 4,
    targetPortId: 13,
    requiredGoods: [{ goodId: 4, quantity: 4 }],
    minDay: 8,
  },
  {
    id: 12,
    title: '蔗糖北上',
    description: '圣胡安的糖厂想把新榨的蔗糖运回塞维利亚。西班牙本土对加勒比蔗糖的需求永远填不满。',
    type: 'trade',
    status: 'available',
    reward: { gold: 1250, fame: 12 },
    portId: 5,
    targetPortId: 6,
    requiredGoods: [{ goodId: 5, quantity: 8 }],
    minDay: 5,
  },
  {
    id: 13,
    title: '几内亚的火炮',
    /*
     * 【这一单原来是「香料的对手」：里斯本买香料 4 箱 1452，卖到阿姆斯特丹只值 1232，
     * 赏金 260 → 净赚 40，白跑 8 天。根因不是赏金少，是**让你在最贵的地方进货**
     * （里斯本是香料的需求方 1.45，全图最贵的香料市场之一）。
     * 改接单港会丢掉「每个港口都要有单」的不变量（里斯本本就只有这一单），
     * 所以按里斯本真正的特产重写：**它产火炮/火枪**（0.8），而埃尔米纳（黄金海岸的
     * 葡萄牙商站）渴求武器 —— 青铜炮换黄金与象牙，这是 16 世纪西非海岸的日常。
     */
    description: '里斯本的军械商要把四门青铜炮送去埃尔米纳的商站——黄金海岸的堡垒，靠它们才守得住葡萄牙人的金矿贸易。',
    type: 'trade',
    status: 'available',
    reward: { gold: 620, fame: 10 },
    portId: 7,
    targetPortId: 9,
    requiredGoods: [{ goodId: 4, quantity: 4 }],
    minDay: 10,
  },
  {
    id: 14,
    title: '造船的木材',
    description: '阿姆斯特丹的船厂等一批橡木龙骨等得发慌。伦敦的木料便宜，一趟短途就能赚个差价加赏金。',
    type: 'trade',
    status: 'available',
    reward: { gold: 140, fame: 6 },
    portId: 8,
    targetPortId: 15,
    requiredGoods: [{ goodId: 6, quantity: 8 }],
    minDay: 8,
  },
  {
    id: 15,
    title: '给养换班',
    description: '开普敦的补给站要为东印度的驻军备一批朗姆酒。绕过好望角的人都知道这里是最好的中转。',
    type: 'trade',
    status: 'available',
    reward: { gold: 700, fame: 24 },
    portId: 10,
    targetPortId: 19,
    requiredGoods: [{ goodId: 1, quantity: 10 }],
    minDay: 30,
  },
  {
    id: 16,
    title: '海峡转口',
    description: '马六甲的商馆想把一批香料送到澳门。海峡是咽喉，谁控制了这里，谁就控制了东西方的货流。',
    type: 'trade',
    status: 'available',
    reward: { gold: 1280, fame: 14 },
    portId: 12,
    targetPortId: 18,
    requiredGoods: [{ goodId: 9, quantity: 5 }],
    minDay: 32,
  },
  {
    id: 17,
    title: '新大陆的烟叶',
    description: '韦拉克鲁斯港的庄园主说，伦敦的绅士们已经离不开新大陆的烟草了。一船烟叶，换一船金币。',
    type: 'trade',
    status: 'available',
    reward: { gold: 740, fame: 22 },
    portId: 14,
    targetPortId: 8,
    requiredGoods: [{ goodId: 3, quantity: 8 }],
    minDay: 18,
  },
  {
    id: 18,
    title: '王室的采办',
    /*
     * 【这一单原来是「香料 ×4」：阿姆斯特丹是全图第二贵的香料市场（买 357/箱），
     * 加的斯只高一点点（卖 370/箱）。赏金 300 → 玩家接单净亏 1128，不接反而 +52。
     * 根因和 #13 是同一类：**让人在最贵的地方进货，而目的地给的溢价薄得可以忽略**。
     * 换成阿姆斯特丹真正的外销货：**火枪**（它卖 50，加的斯收 60）。16 世纪荷兰的
     * 军械行商把枪卖给正在跟自己打仗的西班牙 —— 这是史实，也是这一单的笑点。
     * 赏金 420 对得上「这批货自己拉到加的斯能卖 360」，多出来的 60 才是跑腿的钱。
     */
    description: '阿姆斯特丹的军械行商接了西班牙王室的订单：一批火枪送去加的斯。尼德兰正跟西班牙打仗，枪却是从他们手里买的——生意归生意。',
    type: 'trade',
    status: 'available',
    reward: { gold: 420, fame: 12 },
    portId: 15,
    targetPortId: 20,
    requiredGoods: [{ goodId: 7, quantity: 6 }],
    minDay: 20,
  },
  {
    id: 19,
    title: '象牙南下',
    description: '蒙巴萨的斯瓦希里商人要把象牙运到果阿。印度的王公愿意为东非的象牙付出好价钱。',
    type: 'trade',
    status: 'available',
    reward: { gold: 480, fame: 18 },
    portId: 16,
    targetPortId: 11,
    requiredGoods: [{ goodId: 2, quantity: 6 }],
    minDay: 25,
  },
  {
    id: 20,
    title: '香岛的信物',
    description: '桑给巴尔的苏丹要送一份厚礼给澳门的葡萄牙总督：整箱的象牙。远航的报酬从不吝啬。',
    type: 'trade',
    status: 'available',
    reward: { gold: 700, fame: 24 },
    portId: 17,
    targetPortId: 18,
    requiredGoods: [{ goodId: 2, quantity: 5 }],
    minDay: 30,
  },
  {
    id: 21,
    title: '东印度的账本',
    description: '巴达维亚的总督要把这一季的香料送回阿姆斯特丹。跨过整个印度洋和大西洋，这是东印度公司最要紧的一趟。',
    type: 'trade',
    status: 'available',
    reward: { gold: 3400, fame: 45 },
    portId: 19,
    targetPortId: 15,
    requiredGoods: [{ goodId: 9, quantity: 8 }],
    minDay: 40,
  },
  {
    id: 22,
    title: '增援加勒比',
    description: '加的斯的军械官要往哈瓦那送一批火枪。珍宝舰队每年都走这条路，护航的活儿总得有人干。',
    type: 'trade',
    status: 'available',
    reward: { gold: 950, fame: 16 },
    portId: 20,
    targetPortId: 1,
    requiredGoods: [{ goodId: 7, quantity: 6 }],
    minDay: 6,
  },
  /*
   * 第 21 个港（广州）的委托：接单港必须真的卖这种货（测试守着）。
   * 广州的丝绸 84 / 0.7 是**亚洲装货最方便**的一档（澳门 55 / 0.45 更便宜，但澳门是
   * 转口港，大明开局在广州市舶司，出门就能装货），所以让它"送生丝去满剌加"——
   * 这一趟走的就是大明故事线的第一段（满剌加），玩家接单即顺路。
   */
  {
    id: 23,
    title: '送一船生丝去满剌加',
    description: '市舶司的批文明年才下来，先把货送到满剌加的官厂。到了那边，自然有人接。',
    type: 'trade',
    status: 'available',
    reward: { gold: 900, fame: 14 },
    portId: 21,
    targetPortId: 12,
    requiredGoods: [{ goodId: 10, quantity: 8 }],
    minDay: 3,
  },
]
