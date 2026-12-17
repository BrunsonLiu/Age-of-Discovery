import { useState } from 'react'
import { factionBadge, traitIcon, traitIconFallback } from '@/data/badges'

/**
 * 派系徽记 / 特质图标。
 *
 * 统一渲染规则：
 *   · 方形徽章（1:1）用 <img>，object-contain 保证不裁切
 *   · 小尺寸（列表行内）降到 14~16px
 *   · 特质图标第七批（2026-12-17）换成 `assets/traits/<id>.webp`；
 *     WebP 加载失败时切回第二批的手绘 SVG（`traitIconFallback`），不留破图框。
 *   · 找不到徽记时回退到 emoji（数据层仍保留 emoji 字段作为兜底文案）
 */
export default function Badge({
  kind,
  id,
  fallback,
  size = 16,
  className = '',
}: {
  /** 'faction' 用派系徽记，'trait' 用特质图标 */
  kind: 'faction' | 'trait'
  id: string
  /** 数据层里的 emoji，徽记缺失时显示 */
  fallback?: string
  /** 徽章边长（px） */
  size?: number
  className?: string
}) {
  /*
   * 记住「哪一个地址加载失败」而不是布尔值：id 一换（src 变）就自动重试主图，
   * 与 EventScene 的 failedSrc 同一条规则。
   */
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const primary = kind === 'faction' ? factionBadge(id) : traitIcon(id)
  if (!primary) return <span className={className}>{fallback}</span>
  const src = kind === 'trait' && failedSrc === primary ? traitIconFallback(id) : primary
  return (
    <img
      // key 让 id 切换时重建节点，换 src 一定重新解码
      key={`${kind}-${id}-${src}`}
      src={src}
      alt={fallback ?? id}
      title={fallback}
      width={size}
      height={size}
      className={`inline-block object-contain align-middle ${className}`}
      style={{ width: size, height: size }}
      onError={() => { if (src !== traitIconFallback(id)) setFailedSrc(primary) }}
    />
  )
}
