import clsx from 'clsx'
import {
  useEffect,
  useRef,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { useTranslate } from '../i18n/index.js'
import { DEFAULT_SIDER_WIDTH, MIN_SIDER_WIDTH, clampSiderResizeWidth } from '../layout.js'
import { useAppRuntime } from '../RuntimeContext.js'
import styles from './SiderResizer.module.css'

export const SiderResizer = ({
  width,
  resizing,
  embedded = false,
  onResizingWidthChange,
}: {
  width: number
  resizing: boolean
  embedded?: boolean
  onResizingWidthChange: (width: number | null) => void
}) => {
  const t = useTranslate()
  const { layout, rightPanel } = useAppRuntime()
  const dragCleanupRef = useRef<(() => void) | null>(null)
  const releaseFramesRef = useRef<number[]>([])

  const cancelReleaseFrames = () => {
    for (const id of releaseFramesRef.current) {
      cancelAnimationFrame(id)
    }
    releaseFramesRef.current = []
  }

  useEffect(
    () => () => {
      cancelReleaseFrames()
      dragCleanupRef.current?.()
    },
    []
  )

  const getActiveRightPanelWidth = (): number => {
    const activeKind = rightPanel.getActivePanel(rightPanel.useStore.getState().activeSessionId)
    return activeKind ? rightPanel.getPanelWidth(activeKind) : 0
  }

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    cancelReleaseFrames()
    dragCleanupRef.current?.()
    layout.setSiderResizing(true)

    const target = event.currentTarget
    try {
      target.setPointerCapture(event.pointerId)
    } catch {
      // Fallback to window capture listeners if pointer capture is unavailable
    }

    const startX = event.clientX
    const startWidth = embedded
      ? width
      : Math.round(Math.min(width, Math.max(MIN_SIDER_WIDTH, window.innerWidth - 360)))
    let latestWidth = startWidth
    let ended = false
    onResizingWidthChange(startWidth)

    const prevCursor = document.body.style.cursor
    const prevUserSelect = document.body.style.userSelect
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'

    const cleanup = () => {
      if (ended) {
        return
      }
      ended = true
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerup', onEnd, true)
      window.removeEventListener('pointercancel', onEnd, true)
      window.removeEventListener('blur', onEnd)
      try {
        if (target.hasPointerCapture(event.pointerId)) {
          target.releasePointerCapture(event.pointerId)
        }
      } catch {
        // Ignore if capture was already released
      }
      document.body.style.cursor = prevCursor
      document.body.style.userSelect = prevUserSelect
      if (dragCleanupRef.current === forceCancel) {
        dragCleanupRef.current = null
      }
    }

    const forceCancel = () => {
      cleanup()
      onResizingWidthChange(null)
      layout.setSiderResizing(false)
    }

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.buttons === 0) {
        onEnd()
        return
      }
      latestWidth = clampSiderResizeWidth(
        startWidth + (moveEvent.clientX - startX),
        window.innerWidth,
        getActiveRightPanelWidth()
      )
      onResizingWidthChange(latestWidth)
    }

    const onEnd = () => {
      cleanup()
      layout.setSiderWidth(latestWidth)
      onResizingWidthChange(null)
      cancelReleaseFrames()
      const f1 = requestAnimationFrame(() => {
        const f2 = requestAnimationFrame(() => {
          releaseFramesRef.current = []
          if (dragCleanupRef.current === null && layout.useStore.getState().resizing) {
            layout.setSiderResizing(false)
          }
        })
        releaseFramesRef.current = [f2]
      })
      releaseFramesRef.current = [f1]
    }

    dragCleanupRef.current = forceCancel
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', onEnd, true)
    window.addEventListener('pointercancel', onEnd, true)
    window.addEventListener('blur', onEnd)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 64 : 24
    const windowWidth = typeof window !== 'undefined' ? window.innerWidth : 1280
    const rightWidth = getActiveRightPanelWidth()
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      layout.setSiderWidth(clampSiderResizeWidth(width + step, windowWidth, rightWidth))
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      layout.setSiderWidth(clampSiderResizeWidth(width - step, windowWidth, rightWidth))
    } else if (event.key === 'Home') {
      event.preventDefault()
      layout.setSiderWidth(MIN_SIDER_WIDTH)
    } else if (event.key === 'End') {
      event.preventDefault()
      layout.setSiderWidth(clampSiderResizeWidth(windowWidth, windowWidth, rightWidth))
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      layout.setSiderWidth(DEFAULT_SIDER_WIDTH)
    }
  }

  const maxResizerWidth =
    typeof window !== 'undefined'
      ? clampSiderResizeWidth(window.innerWidth, window.innerWidth, getActiveRightPanelWidth())
      : 420

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={t('resizeSidebar')}
      aria-orientation="vertical"
      aria-valuemin={MIN_SIDER_WIDTH}
      aria-valuemax={maxResizerWidth}
      aria-valuenow={width}
      className={clsx(styles.resizer, resizing && styles.resizing)}
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={startResize}
      onKeyDown={handleKeyDown}
      onDoubleClick={() => layout.setSiderWidth(DEFAULT_SIDER_WIDTH)}
    />
  )
}
