import { useMapEvents } from 'react-leaflet'
import { useGameStore } from '@/store/useGameStore'
import { useMapStore } from '@/store/useMapStore'
import { ports } from '@/data/ports'
import { findNearestOceanPoint, isOnLand } from '@/utils/landCheck'
import { useFxStore as useFx } from '@/store/useFxStore'
import type { Waypoint } from '@/types'

export default function MapClickHandler() {
  /*
   * 【点击时再读 store，不做订阅】原先这里订阅了 fleet / shipPosition /
   * discoveredPorts：航行中船位每帧变 → 整个组件每帧重渲染，而它返回 null、
   * 点击回调也用不到那一刻的旧值——玩家点地图时取的应该是**点击当下**的状态。
   * 现在全部走 getState()，组件挂载后不再随船移动重渲染。
   */
  useMapEvents({
    click(e) {
      const { lat, lng } = e.latlng
      const fleet = useGameStore.getState().fleet
      const shipPosition = useGameStore.getState().shipPosition
      const discoveredPorts = useGameStore.getState().discoveredPorts
      const { setWaypoint, sailToWaypoint, changeCourse, setActivePanel, addNotification } = useGameStore.getState()
      const setSelectedPortId = useMapStore.getState().setSelectedPortId

      const nearbyPort = ports.find(p => {
        const dLat = p.latitude - lat
        const dLng = p.longitude - lng
        return Math.sqrt(dLat * dLat + dLng * dLng) < 2
      })

      if (nearbyPort) {
        if (nearbyPort.id === fleet.currentPortId) return

        // 已发现的港口：点击直接开港详情；未发现的：只设定航向，
        // 发现与详情留到真正抵达时——保持"未知海域"的悬念
        const alreadyDiscovered = discoveredPorts.includes(nearbyPort.id)

        const waypoint: Waypoint = {
          latitude: nearbyPort.latitude,
          longitude: nearbyPort.longitude,
          name: alreadyDiscovered ? nearbyPort.nameCn : undefined,
          portId: nearbyPort.id,
        }

        if (fleet.isSailing) {
          changeCourse(waypoint)
        } else {
          setWaypoint(waypoint)
          sailToWaypoint(waypoint)
          useFx.getState().fx({ kind: 'cue', tone: 'plain', text: '' }, 'sail')
        }
        if (alreadyDiscovered) {
          setSelectedPortId(nearbyPort.id)
          setActivePanel('port')
        }
        return
      }

      let targetLat = lat
      let targetLng = lng
      if (isOnLand(lat, lng)) {
        const ocean = findNearestOceanPoint(lat, lng)
        if (!ocean) {
          addNotification({
            id: `no-ocean-${Date.now()}`,
            type: 'warning',
            title: '无法航行',
            message: '这一带是连绵的陆地，附近找不到可以出海的点。',
          })
          return
        }
        targetLat = ocean[0]
        targetLng = ocean[1]
        addNotification({
          id: `coast-snap-${Date.now()}`,
          type: 'discovery',
          title: '航线已贴岸',
          message: '目标点在陆地上，航线自动改道至最近的海岸。',
        })
      }

      const waypoint: Waypoint = { latitude: targetLat, longitude: targetLng }

      if (fleet.isSailing) {
        changeCourse(waypoint)
      } else if (fleet.currentPortId || shipPosition) {
        setWaypoint(waypoint)
        sailToWaypoint(waypoint)
        useFx.getState().fx({ kind: 'cue', tone: 'plain', text: '' }, 'sail')
      }
    },
  })

  return null
}
