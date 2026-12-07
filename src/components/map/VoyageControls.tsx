import { useGameStore } from '@/store/useGameStore'
import { STANCES } from '@/utils/segment'
import { Anchor, Gauge, Soup } from 'lucide-react'
import { GAME_BALANCE } from '@/data/gameConfig'
import { effectiveDelta } from '@/utils/effects'

/**
 * 航行中的两个「随时可做的动作」：改方针、亲手掌舵。
 *
 * 【为什么会有这个小条】
 * 原来这两件事都是**自动弹出来的全屏层**：每跨一段弹一次方针、每段起航前弹一次操舵。
 * 实测新玩家第一分钟：到地图后 12 秒内被 7 个全屏层打断，75 秒里一分钱没进账。
 * 4399 那一类游戏从不这样——同一类问题不反复问，但你随时能自己动手。
 *
 * 所以现在：
 *   · 第一段问一次方针、弹一次操舵（保证每个玩家都见过这两个机制）；
 *   · 之后不再自动弹，改成船头这个小条——想改就点，不想改就继续跑。
 * 决策权一点没少，只是从"你必须回答"变成"你想问就看"。
 *
 * 【移动端也必须能改方针】
 * 第一版只在桌面渲染，结果是手机玩家整趟都无法改方针——那是功能缺失，
 * 不是取舍。现在移动端和掮客卡一样并入底栏那个 fixed 容器按文档流往上叠
 * （两者互斥：掮客卡只在停靠时出现，这条只在航行时出现），
 * 避免任何写死的 bottom 在底栏折行时算错。
 */
export default function VoyageControls({ placement = 'float' }: { placement?: 'float' | 'stack' }) {
  const isSailing = useGameStore(s => s.fleet.isSailing)
  const gamePhase = useGameStore(s => s.gamePhase)
  const stance = useGameStore(s => s.stance)
  const pendingSegment = useGameStore(s => s.pendingSegment)
  const pendingHelm = useGameStore(s => s.pendingHelm)
  const openStancePicker = useGameStore(s => s.openStancePicker)
  const requestHelm = useGameStore(s => s.requestHelm)
  const holdMess = useGameStore(s => s.holdMess)
  const messDay = useGameStore(s => s.messDay)
  const fleetFood = useGameStore(s => s.fleet.food)
  const fleetWater = useGameStore(s => s.fleet.water)
  const fleetDay = useGameStore(s => s.fleet.day)
  const fleetMorale = useGameStore(s => s.fleet.morale)

  if (!isSailing || gamePhase !== 'playing' || pendingSegment || pendingHelm) return null

  const profile = STANCES[stance]
  /** 今天已经加过餐了（按"天"判，不是按"这段航程"） */
  const messUsed = (messDay ?? -1) === fleetDay
  /*
   * 【title 上的「士气 +10」必须是实得数】士气封顶时这一按只是白亏 2 粮 1 水，
   * 而按钮上还写着 +10。折算用 utils/effects.effectiveDelta（与 store 结算同一个函数）。
   */
  const messMoraleGain = effectiveDelta(fleetMorale, GAME_BALANCE.MESS_MORALE, { max: GAME_BALANCE.MORALE_MAX })
  const messHaveSupplies = fleetFood >= GAME_BALANCE.MESS_FOOD && fleetWater >= GAME_BALANCE.MESS_WATER
  const messMoraleFull = messHaveSupplies && messMoraleGain <= 0
  const canMess = messHaveSupplies && messMoraleGain > 0

  return (
    <div
      data-testid="voyage-controls"
      className={placement === 'stack' ? 'px-2 pb-1.5' : 'absolute left-3 z-20'}
      style={placement === 'stack' ? undefined : { bottom: 'calc(var(--bar-h, 58px) + 8px)' }}
    >
      <div
        className="mx-auto flex w-fit max-w-full flex-wrap items-center gap-1 rounded-lg px-1.5 py-1"
        style={{
          background: 'linear-gradient(180deg, #3a2b17 0%, #241a0e 100%)',
          border: '1px solid rgba(201,169,110,0.34)',
          boxShadow: 'inset 0 1px 0 rgba(255,225,170,0.12), 0 4px 12px rgba(0,0,0,0.5)',
        }}
      >
        <button
          type="button"
          onClick={openStancePicker}
          title={`当前方针：${profile.name}——${profile.hint}`}
          className="press flex min-h-[32px] items-center gap-1 rounded px-1.5 py-1 font-serif text-xs text-gold-200 hover:bg-gold-700/25"
        >
          <Gauge size={12} aria-hidden="true" />
          <span className="text-gold-400">{profile.icon}</span>
          {profile.name}
        </button>
        <span className="h-3.5 w-px bg-gold-700/40" aria-hidden="true" />
        <button
          type="button"
          onClick={requestHelm}
          title="亲手掌舵：评级决定这一段能少走多少海里"
          className="press flex min-h-[32px] items-center gap-1 rounded px-1.5 py-1 font-serif text-xs text-gold-200 hover:bg-gold-700/25"
        >
          <Anchor size={12} aria-hidden="true" />
          亲手掌舵
        </button>
        {/*
          加餐：航行中唯一的士气操作。
          原来士气在海上只能被动掉（每天 -5），要补只能回港 ——
          长途航线被士气表绑死。这里花 2 粮 1 水换 10 点，每天一次。
          用过之后按钮变灰并写「今日已加餐」，而不是消失：消失会让人以为功能没了。
        */}
        <span className="h-3.5 w-px bg-gold-700/40" aria-hidden="true" />
        <button
          type="button"
          onClick={holdMess}
          disabled={messUsed || !canMess}
          title={messUsed
            ? '今天已经开过小灶了——明天再说'
            : messMoraleFull
              ? `士气已经满了——这 ${GAME_BALANCE.MESS_FOOD} 粮 ${GAME_BALANCE.MESS_WATER} 水换不到士气`
              : canMess
                ? `加餐：粮 ${GAME_BALANCE.MESS_FOOD} + 水 ${GAME_BALANCE.MESS_WATER} → 士气 +${messMoraleGain}（每天一次）`
                : `粮或水不够了（需要粮 ${GAME_BALANCE.MESS_FOOD}、水 ${GAME_BALANCE.MESS_WATER}）`}
          className={`press flex min-h-[32px] items-center gap-1 rounded px-1.5 py-1 font-serif text-xs ${
            messUsed || !canMess
              ? 'text-gold-500/60 cursor-not-allowed'
              : 'text-gold-200 hover:bg-gold-700/25'
          }`}
        >
          <Soup size={12} aria-hidden="true" />
          {messUsed ? '今日已加餐' : '加餐'}
        </button>
      </div>
      {!messUsed && !canMess && (
        <p className="mt-1 text-center font-serif text-[12px] leading-tight text-danger-200">
          {/* 灰按钮要当场说明理由：两种灰法不是同一件事 */}
          {messMoraleFull
            ? '士气已满：这 2 粮 1 水换不到士气'
            : `粮水不足：加餐需粮 ${GAME_BALANCE.MESS_FOOD}、水 ${GAME_BALANCE.MESS_WATER}`}
        </p>
      )}
    </div>
  )
}
