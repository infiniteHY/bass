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

/**
 * 必须在用户点按事件内立即调用，浏览器才会允许进入全屏并锁定横屏。
 * 返回调用后的真实朝向；不支持锁定时由组件显示手动旋转提示。
 */
export async function requestLandscapeMode() {
  if (typeof document === 'undefined' || typeof screen === 'undefined') return isLandscape()
  try {
    const el = document.documentElement
    if (el.requestFullscreen && !document.fullscreenElement) {
      await el.requestFullscreen({ navigationUI: 'hide' })
    }
    if (screen.orientation?.lock) await screen.orientation.lock('landscape')
  } catch {
    /* 不支持或权限不足时交由提示层处理 */
  }
  return isLandscape()
}

export default function LandscapeGate({ children }) {
  const [landscape, setLandscape] = useState(isLandscape)
  const [forceRotate, setForceRotate] = useState(false)

  // 监听尺寸/朝向变化
  useEffect(() => {
    const onResize = () => setLandscape(isLandscape())
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', onResize)
    }
  }, [])

  // 进入时尝试真实锁定横屏
  useEffect(() => {
    let cancelled = false
    const lock = async () => {
      const actualLandscape = await requestLandscapeMode()
      if (!cancelled) setLandscape(actualLandscape)
    }
    lock()
    return () => {
      cancelled = true
      try {
        screen.orientation?.unlock?.()
        if (document.fullscreenElement) document.exitFullscreen?.()
      } catch {
        /* 忽略 */
      }
    }
  }, [])

  const handleForce = useCallback(() => setForceRotate(true), [])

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
          仍以横屏布局继续
        </button>
      </div>
    )
  }

  // forceRotate 时用 CSS 旋转画布模拟横屏
  return (
    <div className={forceRotate && !landscape ? 'force-landscape' : 'natural-landscape'}>
      {children}
    </div>
  )
}
