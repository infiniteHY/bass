/**
 * 横屏强制组件
 *
 * 策略分两层：
 * 1. 优先调用 Screen Orientation API 真正锁定横屏（需先进入全屏，
 *    这是移动端浏览器的硬性要求）；
 * 2. 若设备/浏览器不支持锁定，则退化为提示层，引导用户手动旋转，
 *    并提供「强制横屏」开关，用 CSS 旋转 90° 模拟横屏布局。
 */

import { useEffect, useState, useCallback } from 'react'
import './landscape.css'

function isLandscape() {
  if (typeof window === 'undefined') return true
  return window.innerWidth > window.innerHeight
}

function isFullscreen() {
  if (typeof document === 'undefined') return false
  return !!(document.fullscreenElement || document.webkitFullscreenElement)
}

async function enterFullscreen() {
  if (typeof document === 'undefined' || isFullscreen()) return isFullscreen()
  const el = document.documentElement
  const request = el.requestFullscreen || el.webkitRequestFullscreen
  if (!request) return false

  try {
    await request.call(el, { navigationUI: 'hide' })
  } catch {
    try {
      await request.call(el)
    } catch {
      return false
    }
  }
  return isFullscreen()
}

/**
 * 必须在用户点按事件内立即调用，浏览器才会允许进入全屏并锁定横屏。
 * 返回调用后的真实朝向；不支持锁定时由组件显示手动旋转提示。
 */
export async function requestLandscapeMode() {
  if (typeof document === 'undefined' || typeof screen === 'undefined') {
    return { landscape: isLandscape(), fullscreen: false }
  }
  try {
    await enterFullscreen()
    if (screen.orientation?.lock) await screen.orientation.lock('landscape')
  } catch {
    /* 不支持或权限不足时交由提示层处理 */
  }
  return { landscape: isLandscape(), fullscreen: isFullscreen() }
}

export default function LandscapeGate({ children }) {
  const [landscape, setLandscape] = useState(isLandscape)
  const [fullscreen, setFullscreen] = useState(isFullscreen)
  const [forceRotate, setForceRotate] = useState(false)

  // 监听尺寸/朝向变化
  useEffect(() => {
    const onResize = () => setLandscape(isLandscape())
    const onFullscreen = () => setFullscreen(isFullscreen())
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)
    document.addEventListener('fullscreenchange', onFullscreen)
    document.addEventListener('webkitfullscreenchange', onFullscreen)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', onResize)
      document.removeEventListener('fullscreenchange', onFullscreen)
      document.removeEventListener('webkitfullscreenchange', onFullscreen)
    }
  }, [])

  // 进入时尝试真实锁定横屏
  useEffect(() => {
    let cancelled = false
    const lock = async () => {
      const mode = await requestLandscapeMode()
      if (!cancelled) {
        setLandscape(mode.landscape)
        setFullscreen(mode.fullscreen)
      }
    }
    lock()
    return () => {
      cancelled = true
      try {
        screen.orientation?.unlock?.()
        if (isFullscreen()) {
          const exit = document.exitFullscreen || document.webkitExitFullscreen
          exit?.call(document)
        }
      } catch {
        /* 忽略 */
      }
    }
  }, [])

  const handleForce = useCallback(async () => {
    const mode = await requestLandscapeMode()
    setFullscreen(mode.fullscreen)
    setForceRotate(true)
  }, [])

  const handleFullscreen = useCallback(async () => {
    const mode = await requestLandscapeMode()
    setLandscape(mode.landscape)
    setFullscreen(mode.fullscreen)
  }, [])

  if (!landscape && !forceRotate) {
    return (
      <div className="rotate-tip">
        <div className="phone-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
            <rect x="6" y="2" width="12" height="20" rx="2.5" />
            <path d="M11 18.5h2" />
          </svg>
          <svg className="arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M4 12a8 8 0 0 1 13.7-5.6" strokeLinecap="round" />
            <path d="M18 3v4h-4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <h3>请横屏使用</h3>
        <p>指板闯关需要横屏才能完整显示 12 个品位</p>
        <button className="btn primary" onClick={handleForce}>
          进入全屏横屏
        </button>
      </div>
    )
  }

  // forceRotate 时用 CSS 旋转画布模拟横屏
  return (
    <div className={forceRotate && !landscape ? 'force-landscape' : 'natural-landscape'}>
      {children}
      {!fullscreen && (
        <button className="fullscreen-button" onClick={handleFullscreen} aria-label="进入全屏">
          全屏
        </button>
      )}
    </div>
  )
}
