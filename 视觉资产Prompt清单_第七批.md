# 视觉资产 Prompt 清单 · 第七批（31 张）

> 2026-12-15 · 第六批（36 张）全部交付并接入之后的新盘点。
>
> 这一批不补「已经有的再画一遍」，只补两件事：
> ① **现在屏幕上一张图都没有**的地方（7 个小游戏、4 个航海志页头）；
> ② **同一张画被反复用**的地方（15 条事件插图；拆完以后 64 条事件里同一张画最多出现 2 次）；
> 外加 5 枚天赋徽章：它现在是手绘 SVG，和第六批的 17 枚勋章 / 5 枚称号不是同一套材质。
>
> 每条 prompt 自带画风句与反面约束，**整块复制过去就是一次独立请求**，不用再补上下文。
> 统一：**PNG、不要文字 / 字母 / 数字、不要边框、不要水印**。画完丢文件夹里，格式、裁切、WebP 转换、接线都归我。

---

## 0. 先看：还缺什么（2026-12-15 盘点，不是凭感觉）

### 0.1 已经齐全的 —— 别再重复投入

| 类别 | 现有 | 状态 |
|---|---|---|
| 港口全景 | 21 张（一港一图） | 齐（但 18 张是 1672×941 候选稿，见 §E） |
| 港口缩略 | 21 张 400×225 | 齐 |
| 事件插图 | 33 张，覆盖全部 64 条事件 | **有复用，本批 B 组拆** |
| 人物立绘 | 24 张（15 船员 + 3 军官 + 3 对手 + 领航员 3 张表情） | 齐 |
| 舰船精灵 | 6 张（4 船型 + 海盗 + 战舰） | 齐 |
| 标题/结局背景 | 3 张（标题 / 胜利 / 失败） | 齐 |
| 海面贴图 | 2 张（常规 / 暴风，512² WebP） | 齐 |
| 战斗与天气特效 | 6 张（雨 / 雾 / 首波 / 炮口焰 / 水柱 / 中弹） | 齐 |
| 货品图标 | 10 张（十种货全齐） | 齐 |
| 成就勋章 | 17 枚 | 齐 |
| 国徽 / 遗物 / 漂流物 / 称号 / 传说 | 5 / 9 / 4 / 5 / 5 | 齐 |
| UI 装饰 | 羊皮纸、九宫格金框、船徽、贝壳、罗盘玫瑰、横幅、旗串、奖章、纸纹 | 齐 |
| 岸上门牌 | 5 张（商行 / 港务 / 造船厂 / 酒馆 / 航海日志） | 齐 |
| 派系旗 | 4 张 SVG | 齐 |

### 0.2 真缺的 / 还薄的 —— 本批要画的

| 缺口 | 现在的样子 | 本批补 | 玩家多久撞见一次 |
|---|---|---|---|
| **7 个小游戏没有一张图** | 全屏深褐面板 + 一枚线性图标，纯 DOM 控件 | A 组 7 张 | 每条带小游戏的事件 / 每几趟 |
| **事件插图复用重** | `pirate_board` 被 5 条事件共用、`chart_unknown` 4 条、另有 6 个 key 各 3 条 | B 组 15 张 | 同一局里能看到同一张画两次以上 |
| **天赋徽章是手绘 SVG** | 5 枚（钱袋+金币 / 盾+剑 / 舵轮 / 罗盘 / 柳叶刀+橙子），与勋章/称号的油画黄铜不是一套材质 | C 组 5 张 | 开局第一屏（5 选 1，44px） |
| **航海志只有成就页有版面** | 5 个页签（任务 / 日志 / 图鉴 / 成就 / 船长）里，只有成就页有三张段头静物；其余四页页头只有一行标题字 + 线稿页签图标 | D 组 4 张 | 每次翻册子 |

合计 **7 + 15 + 5 + 4 = 31 张**。

### 0.3 故意不做 / 不是缺口的（别在这上面花额度）

- **2D 海图的异闻剪影（海怪 / 幽灵 / 塞壬 / 流星）**：墨色矢量剪影是设计选择（要融进手绘海图、零加载字节），不是缺图。
- **海岸线、地形符号（山丘/树丛）、经纬网、罗盘纹、航线**：程序化绘制，换成位图在缩放时会糊。
- **界面按钮 / 页签 / 标题前的小图标**：统一 lucide 线性图标 + 少量手绘 SVG 徽章，是现在的图标系统。
- **3D 甲板远景城镇**：是建模与视距问题（`visual-audit-2026-12-04` 已证伪「调色」路线），贴图补不上。
- **停用的 4 艘特殊船精灵**（幽灵船 / 运金盖伦 / 皇家盖伦 / 战列舰）：源图在 `assets-src/ships-parked/`，当前没有显示去处，不补新图。

---

## 0.5 五条硬规则（决定会不会白做）

1. **一次只出一张，先出 1 张验构图。** 第一张发我看，构图过了再批量。构图错等于额度白花。
2. **尺寸要模型能给的最大版，不写超大的数字。** 本批横图写 1200×420 / 1200×675 / 1024×640，是**显示尺寸**；GPT 出 1536×1024 或 1792×1024 都行，我会缩，**不要**让它写 2560×1440（那是假像素）。
3. **三条硬禁止（每条 prompt 末尾已内嵌）**：任何文字 / 字母 / 数字 / 招牌 / 落款 / 印章；现代建筑与现代船只；纯白天空或纯黑阴影。
4. **文件名逐字一致**（每条标题后的 id 就是文件名）。我按同名落盘接线，改名要改代码。
5. **不用自己裁切、不用自己转格式、不用加水印/边框。** 透明底就真透明（PNG RGBA），不透明就走全幅。

---

## A. 小游戏场景图 · 7 张

**现在**：7 个小游戏（风暴收帆 / 拦跳板 / 逃脱 / 瞭望 / 对赌 / 议价 / 舷炮）共用一套深褐面板 + 一枚线性图标，**没有一张画**。事件卡翻开还有油画（33 张插图），点进小游戏就只剩控件。
**落点**：`public/assets/minigames/mg_<id>.webp`，显示在开场屏横幅（约 480×168）与进行中的压暗底图。
**硬要求**：`1200×420`（2.857:1 超宽横幅，与事件插图第三批同宽高比）、**不透明**、**底部 15% 不放重要主体**（结算文字会压在那里）、画面里**不出现刻度/数字/文字**（游戏在图上叠 UI）。

> 统一画风句（下面每张的 prompt 末尾都已带）：
> Cinematic painterly oil illustration in the style of 16th–17th century maritime painting, warm lantern light against deep umber shadow, rich but muted palette, visible brushwork, atmospheric perspective, 2.857:1 ultra-wide banner composition, keep the bottom 15% free of important detail, no text, no lettering, no numbers, no modern elements, no photographic realism, no 3D render, no watermark, no frame.

### A1 · 收帆 `mg_storm`
`1200×420 · 不透明 · 超宽横幅`

> A merchant ship heeling hard in a gale at dusk: a knot of sailors hauling down a torn mainsail on a steep deck, canvas cracking in the wind, one man cutting a fouled rope with a knife, a storm lantern swinging from the rigging, a huge dark wave crest rising behind the rail, rain slanting across the frame. Cinematic painterly oil illustration in the style of 16th–17th century maritime painting, cold storm grey-green sea with one warm lantern glow, visible brushwork, 2.857:1 ultra-wide banner composition with the action in the middle band, keep the bottom 15% free of important detail, no text, no lettering, no numbers, no modern elements, no photographic realism, no 3D render, no watermark, no frame.

### A2 · 拦跳板 `mg_boarding`
`1200×420 · 不透明 · 超宽横幅`

> A merchant ship's rail at dusk during a boarding attempt: three wooden boarding planks spanning the gap to a pirate hull at the left edge, pirates climbing each plank in silhouette, a defender in the center thrusting a boat hook to shove one plank back, cutlasses and spray, torn smoke drifting, rigging criss-crossing the sky. Cinematic painterly oil illustration in the style of 16th–17th century maritime painting, warm torchlight from the merchant deck against cold blue sea, visible brushwork, 2.857:1 ultra-wide banner composition with the rail and planks across the middle band, keep the bottom 15% free of important detail, no faces visible, no gore, no text, no lettering, no numbers, no modern elements, no photographic realism, no 3D render, no watermark, no frame.

### A3 · 逃脱 `mg_escape`
`1200×420 · 不透明 · 超宽横幅`

> A lone sailor on a cluttered open deck at night, crouched in a defensive stance with a belaying pin, lantern light pooling on the planks around him, four shadowy attackers closing in from the left, right, fore and aft edges of the frame, rigging and a mast looming behind, spray on the rail. Cinematic painterly oil illustration in the style of 16th–17th century maritime painting, warm lantern circle against cold moonlit night, visible brushwork, 2.857:1 ultra-wide banner composition with the sailor centered and the four directions readable, keep the bottom 15% free of important detail, no faces visible, no gore, no text, no lettering, no numbers, no modern elements, no photographic realism, no 3D render, no watermark, no frame.

### A4 · 瞭望 `mg_lookout`
`1200×420 · 不透明 · 超宽横幅`

> A lookout in the crow's nest at the masthead at dawn: one hand on the rigging, a brass spyglass raised toward a hazy horizon, billowing sails and a web of shrouds below, the deck far down with tiny crew figures, a faint sail on the far line of the sea, pink-gold morning haze. Cinematic painterly oil illustration in the style of 16th–17th century maritime painting, luminous warm dawn sky with cool blue shadow, visible brushwork, 2.857:1 ultra-wide banner composition with the lookout left of center and open horizon to the right, keep the bottom 15% free of important detail, no text, no lettering, no numbers, no modern elements, no photographic realism, no 3D render, no watermark, no frame.

### A5 · 对赌 `mg_gamble`
`1200×420 · 不透明 · 超宽横幅`

> A ship's crew quarters dice game by lantern light: a barrel top at the center with two bone dice and a leather cup, a sailor's rough hands cupped beside them, wooden bowls of rum ration and a scatter of brass tokens around, three onlookers in shadow in the background, a hammock and ship's beams behind. Cinematic painterly oil illustration in the style of 16th–17th century maritime painting, single warm lantern pool in a dark wooden interior, visible brushwork, 2.857:1 ultra-wide banner composition centered on the dice and hands, keep the bottom 15% free of important detail, no faces visible, no pips with numbers, no text, no lettering, no numbers, no modern elements, no photographic realism, no 3D render, no watermark, no frame.

### A6 · 议价 `mg_haggle`
`1200×420 · 不透明 · 超宽横幅`

> A port warehouse table between two merchants: open sample chests of spices and folded cloth, a brass balance scale, a rolled ledger, coins being counted on a dark cloth, one weathered hand from the left and one ringed hand from the right meeting over the goods, faces out of frame, warm afternoon light shafts through a high shutter. Cinematic painterly oil illustration in the style of 16th–17th century maritime painting, warm ochre and amber palette, visible brushwork, 2.857:1 ultra-wide banner composition with goods across the middle band, keep the bottom 15% free of important detail, no faces, no readable script, no text, no lettering, no numbers, no modern elements, no photographic realism, no 3D render, no watermark, no frame.

### A7 · 舷炮 `mg_cannon`
`1200×420 · 不透明 · 超宽横幅`

> A warship's gun deck in action: a row of bronze cannons firing through open ports, a great tongue of muzzle flame and rolling powder smoke bursting out toward the right, gun crews in silhouette hauling breeching ropes, an enemy hull looming in the smoke across the water, splinters and spray. Cinematic painterly oil illustration in the style of 16th–17th century maritime painting, fire-orange flash against slate-blue smoke and sea, visible brushwork, 2.857:1 ultra-wide banner composition with the gun line across the middle band, keep the bottom 15% free of important detail, no text, no lettering, no numbers, no modern elements, no photographic realism, no 3D render, no watermark, no frame.

---

## B. 事件场景补充 · 15 张（d34–d48）

**现在**：33 个 sceneKey 撑 64 条事件，其中 `pirate_board` 被 **5** 条共用、`chart_unknown` **4** 条、`island / navy / chart / ghostship / smuggle_night / festival` 各 **3** 条。同一个画面在一局里出现两三次，是这套插图现在最容易被看穿的地方。
**落点**：`public/assets/scenes/d34.webp` … `d48.webp`（我改 `sceneImages.ts` 映射与 `events.ts` 的 `sceneKey`）。
**硬要求**：`1200×675`（16:9，与 d01–d14 / d26–d33 同规格）、与现有插图同画风（电影感油画、单侧暖光、深阴影）、**底部 15% 不放重要主体**（事件卡下沿会压字）、**不画清晰人脸**、**不写文字**。

**拆完后的分配**（原有 key 保留给各自最贴的那一条，其余换新 key）：

| 新文件 | 新 key | 给哪条事件 | 原 key 剩下谁 |
|---|---|---|---|
| `d34` | `pirate_redsail` | #9 东方海域的海盗 | `pirate_board`：留 #2 黑旗飘扬、#243 俘虏的处置 |
| `d35` | `blackbeard` | #218 黑胡子的传说 | |
| `d36` | `merchant_chase` | #254 黑旗跟上了商队 | |
| `d37` | `message_bottle` | #216 漂流瓶的密信 | `chart_unknown`：留 204/205 两块残片 |
| `d38` | `chart_east` | #206 海图残片·东方 | |
| `d39` | `island_feast` | #219 岛民的宴席 | `island`：只留 #4 未知岛屿 |
| `d40` | `coral_starchart` | #238 伊莲的求证 | |
| `d41` | `treasure_fleet` | #217 宝船队的影子 | `navy`：只留 #5 西班牙珍宝船队 |
| `d42` | `armada_wreck` | #221 无敌舰队的余晖 | |
| `d43` | `rotten_planks` | #220 腐朽的船板 | `chart`：只留 #12 达伽马的航迹 |
| `d44` | `home_letter` | #240 少爷的家信 | |
| `d45` | `priest_confession` | #242 神甫的告解 | `ghostship`：留 #202 幽灵船、#203 幽灵船的谢礼 |
| `d46` | `juan_skiff` | #241 胡安的老关系 | `smuggle_night`：留 #208 午夜走私者、#209 走私者的老朋友 |
| `d47` | `chef_spice` | #239 胖厨子班的配方 | `festival`：只留 #210 甲板狂欢 |
| `d48` | `brethren_bonfire` | #232 兄弟会的请柬 | |

> 剩下各用 2 条事件的 key（storm / fog / meteor / disease / reef / doldrums / cape / treasure / chart_night / pirate / tavern / market_stall）属于偶发撞图，不再拆。

### B1 · `pirate_redsail`（d34）→「东方海域的海盗」
> A dark red-painted Malay pirate proa with a huge lateen sail and long oars bursting out from behind a jungle-covered island in a narrow strait, lateen rig tilted in a turn, reef-water spray at the bow, a merchant ship's stern corner in the near foreground just entering the channel, tropical haze and monsoon clouds. Cinematic painterly oil illustration, warm gold light through tropical haze against deep teal sea, 16:9, keep the bottom 15% free of important detail, no visible faces, no text, no lettering.

### B2 · `blackbeard`（d35）→「黑胡子的传说」
> The stern of a pirate ship seen from a low angle at dusk: a broad-shouldered captain in silhouette standing at the quarterdeck rail, tricorn hat, a thick black beard, smoldering slow-match fuses tucked under his hat trailing thin ribbons of smoke, a heavy cutlass resting point-down on the deck, lantern glow rimming his shoulders from behind, his ship blocking the narrow channel ahead. Cinematic painterly oil illustration, cold indigo evening sea with warm lantern rim light, 16:9, keep the bottom 15% free of important detail, face in complete shadow, no text, no lettering.

### B3 · `merchant_chase`（d36）→「黑旗跟上了商队」
> A convoy of merchant sail on a bright open sea seen from behind, a commodore's signal flags fluttering from the lead ship (plain colored shapes, no letters), and in the near left corner two dark-hulled ships with bare masts and no flags driving hard from the south-east with white bow waves, the gap closing. Cinematic painterly oil illustration, hard afternoon sunlight on white canvas against dark green-blue swells, 16:9, keep the bottom 15% free of important detail, no faces, no text, no lettering, no numbers.

### B4 · `message_bottle`（d37）→「漂流瓶的密信」
> A dark green glass bottle lying on wet ship's planks at the rail, sealed with a thick blob of amber wax, the cork partly pulled and a tight roll of parchment half drawn out, a few drops of seawater and a coil of frayed twine beside it, open sea beyond the rail, early morning light. Cinematic painterly oil illustration, warm sunlight catching the green glass against cool shadow, 16:9, keep the bottom 15% free of important detail, no readable writing, no text, no lettering, no numbers.

### B5 · `chart_east`（d38）→「海图残片·东方」
> A torn fragment of an old sea chart on a dark wooden table, showing a cluster of East Indian islands and straits in faded ink with red-ochre outlines, ragged torn edges, burned corner, a brass divider resting across it, a single candle at the side, the missing half of the chart an empty dark table. Cinematic painterly oil illustration, warm candlelight and deep umber shadow, 16:9, keep the bottom 15% free of important detail, no readable place names, no text, no lettering, no numbers.

### B6 · `island_feast`（d39）→「岛民的宴席」
> A beach at dusk where islanders have brought a feast: woven mats on the sand with roasted fish on banana leaves, tropical fruit and clay jars, an islander's hands offering a roasted fish toward a ship's iron cook pot set on the sand, a drum resting nearby, a circle of figures in silhouette seated and crouching, torches and a low fire, palms behind. Cinematic painterly oil illustration, warm firelight against violet dusk sky, 16:9, keep the bottom 15% free of important detail, no faces visible, no text, no lettering.

### B7 · `coral_starchart`（d40）→「伊莲的求证」
> A ship's cabin table at night seen from a high angle: a large hand-drawn star chart weighted down with brass dividers and a small hourglass, a ring of coral islands marked on it (simple ink rings, no words), a woman scholar's hand in a plain cuff pointing at an unnamed island, a candle and inkpot at the edge of the lamplight. Cinematic painterly oil illustration, warm candlelight in a dark cabin, 16:9, keep the bottom 15% free of important detail, no faces, no readable script, no text, no lettering, no numbers.

### B8 · `treasure_fleet`（d41）→「宝船队的影子」
> A vast Chinese treasure fleet sailing out of dawn mist in the Indian Ocean: several huge nine-masted treasure ships with red-brown battened sails, dragon-head prows and tiered stern castles, smaller horse and supply ships clustered around them, long banners streaming (blank cloth, no characters), the nearest ship seen from a low quarter angle, mist swallowing the far hulls. Cinematic painterly oil illustration, pale gold sunrise haze and deep teal water, East Asian shipbuilding detail, 16:9, keep the bottom 15% free of important detail, no text, no Chinese characters, no lettering.

### B9 · `armada_wreck`（d42）→「无敌舰队的余晖」
> The aftermath of a great sea battle in the English Channel: broken masts and splintered planks floating on grey-green swells, a half-sunk galleon listing with shredded sails at the middle distance, another crippled ship further off, storm clouds breaking to a low band of warm sunset light on the horizon, no living figures visible, only wreckage and birds. Cinematic painterly oil illustration, damp grey sea with amber horizon glow, 16:9, keep the bottom 15% free of important detail, no bodies, no gore, no text, no lettering.

### B10 · `rotten_planks`（d43）→「腐朽的船板」
> Inside a ship's dark hold: a ship's carpenter's raised hand holding a lantern close to a broken oak rib timber, the wood honeycombed with wormholes and crumbling at the edge, fine sawdust and rust flakes on the nearby ballast stones, curled paint and salt stains on the hull planks behind. Cinematic painterly oil illustration, single warm lantern pool in deep shadow, 16:9, keep the bottom 15% free of important detail, no faces, no text, no lettering, no numbers.

### B11 · `home_letter`（d44）→「少爷的家信」
> A candlelit cabin table with an opened letter: a cracked red wax seal, a folded envelope, a sheet of cream paper covered in fine brown ink lines (illegible, no readable words), a quill and inkwell, and beneath it the corner of a sea chart showing a small unnamed headland. Cinematic painterly oil illustration, warm candle glow, deep shadow around, 16:9, keep the bottom 15% free of important detail, no readable writing, no text, no lettering, no numbers.

### B12 · `priest_confession`（d45）→「神甫的告解」
> A ship's priest in a dark plain cassock standing at the rail on a grey misty dawn, hands folded, facing the sea where a pale fog bank swallows the horizon, a few sailors in shadow behind him near an open hatch, lantern still burning faintly on the deck, the mood quietly heavy. Cinematic painterly oil illustration, cold grey morning mist with a single warm lantern accent, 16:9, keep the bottom 15% free of important detail, no visible faces, no ghostly figures, no text, no lettering.

### B13 · `juan_skiff`（d46）→「胡安的老关系」
> A foggy night: a small rowing skiff bumping against a tall ship's hull, a single oarsman in a wide straw hat looking up from the boat, one lantern shielded low under a cloth in the skiff, a coil of rope hanging from the ship's rail, fog swallowing the stern and the lantern's glow on the water. Cinematic painterly oil illustration, warm shielded lantern against blue-black fog, 16:9, keep the bottom 15% free of important detail, face in shadow, no text, no lettering.

### B14 · `chef_spice`（d47）→「胖厨子班的配方」
> The doorway of a ship's galley: a stout cook in a stained apron holding up two small linen spice bags, a pinch of golden saffron threads and a bundle of cinnamon quills spilling from them, copper pots and a ladle hanging on the bulkhead, firelight from the brick stove behind him, a wooden bowl of fish stew on the sill. Cinematic painterly oil illustration, warm firelight and deep brown shadow, 16:9, keep the bottom 15% free of important detail, face turned away or in shadow, no text, no lettering, no labels.

### B15 · `brethren_bonfire`（d48）→「兄弟会的请柬」
> A beach bonfire at night outside a harbor: a ring of pirates in silhouette around a tall blaze, one-eyed and ragged, lifting wooden bowls of rum in a toast, sparks rising into the dark, a rowboat dragged up on the sand, masts and lanterns of the town faint in the background. Cinematic painterly oil illustration, orange firelight against deep blue night, 16:9, keep the bottom 15% free of important detail, no faces visible, no text, no lettering.

---

## C. 天赋徽章 · 5 张

**现在**：开局「选择你的天赋」五张卡上的徽章是手绘 SVG（钱袋+金币 / 盾+剑 / 舵轮 / 罗盘 / 柳叶刀+橙子），在 44px 上还行，但材质和第六批的 17 枚成就勋章、5 枚称号徽记（**黄铜浮雕圆章**）不是同一套，换到同一屏对比就露馅。
**落点**：`public/assets/traits/<id>.webp`，显示 **44px**（原 SVG 留着做兜底，我改 `src/data/badges.ts` 的映射）。
**硬要求**：与称号同一套「圆形黄铜浮雕、厚倒角边、左上单光源、无绶带」；**保留原来的母题**（玩家已经认得它们），只是换成雕出来的黄铜。

### C1 · `merchant` 商界血脉
`512×512 · 透明底`

> A circular brass medallion with a thick beveled rim, engraved relief of a plump tied money pouch leaning against a short stack of coins, one coin rolled loose at the rim, deep shadow in the engraving, polished gold wear on the high points, dark patina in the recesses. Polished brass badge, 3D relief, single soft light from upper left, centered, isolated on transparent background, no ribbon, no text, no lettering, no numbers on the coins.

### C2 · `bulwark` 铁壁舰长
`512×512 · 透明底`

> A circular brass medallion with a thick beveled rim, engraved relief of a round riveted sea shield with a short broad cutlass laid diagonally behind it, blade point up, deep shadow in the engraving, polished gold wear on the shield boss and blade edge. Polished brass badge, 3D relief, single soft light from upper left, centered, isolated on transparent background, no ribbon, no text, no lettering.

### C3 · `leader` 魅力领袖
`512×512 · 透明底`

> A circular brass medallion with a thick beveled rim, engraved relief of a wooden ship's helm wheel seen face-on, eight spokes and eight handles, the hub raised in high relief, deep shadow in the engraving, polished gold wear on the handle tips. Polished brass badge, 3D relief, single soft light from upper left, centered, isolated on transparent background, no ribbon, no text, no lettering.

### C4 · `explorer` 天生探险家
`512×512 · 透明底`

> A circular brass medallion with a thick beveled rim, engraved relief of an open mariner's compass with a raised eight-pointed wind rose needle and a small hanging ring, lid tilted open behind it, deep shadow in the engraving, polished gold wear on the needle. Polished brass badge, 3D relief, single soft light from upper left, centered, isolated on transparent background, no ribbon, no text, no letters on the compass, no numbers.

### C5 · `surgeon` 随船医生
`512×512 · 透明底`

> A circular brass medallion with a thick beveled rim, engraved relief of a curved surgical lancet resting across a halved orange with two leaves, a few drops beside it, deep shadow in the engraving, polished gold wear on the blade edge and the cut face. Polished brass badge, 3D relief, single soft light from upper left, centered, isolated on transparent background, no ribbon, no text, no lettering.

---

## D. 航海志页头版面 · 4 张

**现在**：航海志五个页签（任务 / 日志 / 图鉴 / 成就 / 船长）里，只有**成就页**的三组段头各有一块「桌上一景」静物（`src/assets/logbook/lore|trade|voyage.webp`，1024×640，暗角 + 单侧暖光）；其余四页页头只有一行标题字 + 一个线稿页签图标，翻页时四页长得一样。
**落点**：`public/assets/logbook/<tab>.webp`（`task` / `journal` / `atlas` / `rival`），显示 **96×60**（手机 72×45），放在页头标题旁，形式同成就页段头。
**硬要求**：`1024×640`（16:10，与现有三张同规格）、**全幅静物油画**（不是图标、不是人物肖像）、四周暗角、单侧暖光、**不画人脸**（手/剪影可以）、**不写文字**。

### D1 · 任务 `task`
`1024×640 · 16:10 · 不透明`

> A wooden desk still life: three rolled commission scrolls sealed with red wax and stamped with a blank signet, a short dagger lying across them as a paperweight, a brass coin scale beside it, a folded chart corner underneath, deep shadow at the corners and a single shaft of warm side light from the left. Painterly 16th-century oil still life, warm ochre and deep umber, heavy vignette, no text, no lettering, no readable writing, no faces.

### D2 · 日志 `journal`
`1024×640 · 16:10 · 不透明`

> A ship's logbook lying open on a dark table, a quill and inkpot beside it, a small brass compass and a stub of candle at the corner, pages blank-edged with soft line texture, the bulkhead in shadow behind, one warm shaft of light from the left catching the page edge. Painterly 16th-century oil still life, warm candle glow and deep umber, heavy vignette, no readable writing, no text, no lettering, no faces.

### D3 · 图鉴 `atlas`
`1024×640 · 16:10 · 不透明`

> An illustrated atlas lying open on a wooden table: pages with painted coastlines, small island outlines and sea creatures in the margins (illegible, no words), a pair of brass dividers resting on the page, two spiral shells and a piece of coral at the corner, warm light from the left, deep shadow around. Painterly 16th-century oil still life, faded blue-green and gold on aged parchment, heavy vignette, no readable script, no text, no lettering, no faces.

### D4 · 船长 `rival`
`1024×640 · 16:10 · 不透明`

> A dark tavern table still life: four different wine cups and wooden bowls pushed to the middle, a cutlass hilt entering from one side, a folded letter sealed in black wax, a pair of dice and a scatter of coins, lantern light from the upper left, the room dissolving into umber shadow. Painterly 16th-century oil still life, warm amber pool of light, tense quiet mood, heavy vignette, no faces, no readable writing, no text, no lettering, no numbers.

---

## E. 不列入本批 · 待拍板 / 以后再说

### E1 · 18 港岸上原生大图（**最大的画质缺口，但你说过不让 AI 生成，所以没写**）
- 现状：21 张港口全景里只有 3 张（巴达维亚 / 加的斯 / 桑给巴尔）达到交付单的 **1792×1024**；其余 18 张是第一批 **1672×941** 候选稿，2K 屏要被放大 1.4×，且当时的《港口验收清单.csv》逐港标过问题：年代错位、欧式教堂混入、前景人物过大、底部安全区被压。
- 为什么不在本批：你之前明确说过这批不用 AI 生成。如果改主意要让 GPT 重画，回一句「补港口」，我按《视觉资产交付单_岸上全景.md》的构图规格（天际线 47~62%、主体放左右 8~12% 竖条、底部 15% 留空、上 20% 留天空）逐港写好 18 条——那是单独一批，不和这 31 张混。

### E2 · 角色表情差分（以后有闲再做）
领航员有 3 张表情（calm / serious / hope），其余 23 张立绘各只有 1 张。对话层是彩蛋性质、每人只出现 1~3 句，换表情的边际收益低；真要做，优先给大副、船医、学者、黑帆杰克各加 1 张「严肃 / 欣慰」即可。

### E3 · 不用新画、只需接线的
9 件海上遗物在图鉴里已经有 64px 油画版（`public/assets/relics/*.webp`），但 2D 海图标记仍是 24px 程序化线描（`utils/relicGlyph.ts`）。这是代码侧可复用的改造，不占生图额度。

---

## 落盘

| 组 | 目录 | 张数 | 文件名 | 尺寸 / 底色 |
|---|---|---|---|---|
| A 小游戏 | `public/assets/minigames/` | 7 | `mg_storm.png` `mg_boarding.png` `mg_escape.png` `mg_lookout.png` `mg_gamble.png` `mg_haggle.png` `mg_cannon.png` | 1200×420 · 不透明 |
| B 事件 | `public/assets/scenes/` | 15 | `d34.png` … `d48.png`（顺序见 B 组表） | 1200×675 · 不透明 |
| C 天赋徽章 | `public/assets/traits/` | 5 | `merchant.png` `bulwark.png` `leader.png` `explorer.png` `surgeon.png` | 512×512 · 透明底 |
| D 航海志页头 | `public/assets/logbook/` | 4 | `task.png` `journal.png` `atlas.png` `rival.png` | 1024×640 · 不透明 |

画完把原图丢进文件夹（PNG 即可，不用自己转 WebP、不用裁切、不用缩到表里的数字）。新目录不存在就建一个。

---

## 我拿到图之后会做的接线（你不用管）

- **A**：`MiniGameOverlay` 开场屏加横幅、进行中作压暗底图；补单测（7 张存在且尺寸对）+ e2e（横幅不压正文、短视口可滚）。
- **B**：`sceneImages.ts` 新增 15 个 key → d34…d48，`events.ts` 15 条改 `sceneKey`；单测加「每个事件 sceneKey 都有图 / 每张图都有事件用 / 同一张图最多被 2 条事件共用」。
- **C**：`badges.ts` 的 `TRAIT_ICONS` 指向 `public/assets/traits/<id>.webp`（原 SVG 留作兜底）；单测按数据表逐张查文件存在 + 344/390 页截图目检。
- **D**：`LogbookScreen` 四个页头按成就段头同款（96×60 / 手机 72×45）挂图；`logbook-screen` / `atlas-mobile` / `journal-mobile` e2e 复验。

---

## 如果只挑一部分先画（优先级）

1. **A 组 7 张**：现在完全空白、每次进小游戏都看见。
2. **B 组前 6 张**（d34–d39）：复用最狠的那几组（pirate_board 5 次、chart_unknown 4 次、island 3 次）。
3. **C 组 5 张**：开局第一屏，与勋章同一套材质。
4. **B 组余下 9 张**。
5. **D 组 4 张**：翻册子时的版面节奏。
