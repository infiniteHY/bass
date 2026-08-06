/**
 * 应用外壳
 *
 * 关键设计：两个模块均保持挂载，仅通过 CSS 控制显隐。
 * 这样切换模块时组件状态（闯关进度、节拍器设置）不会丢失。
 */

import { useApp } from './store/AppContext.jsx'
import FretboardPage from './modules/fretboard/FretboardPage.jsx'
import MetronomePage from './modules/metronome/MetronomePage.jsx'

function IconFret() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <rect x="2.5" y="5" width="19" height="14" rx="2" />
      <path d="M7 5v14M12 5v14M17 5v14" />
      <circle cx="9.5" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="14.5" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  )
}

function IconMetro() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
      <path d="M9.2 3.2h5.6L20 20.8H4L9.2 3.2Z" />
      <path d="M6.6 15.5h10.8" />
      <path d="M15.8 7.4 9 15.2" />
    </svg>
  )
}

export default function App() {
  const { tab, setTab, metroState } = useApp()

  return (
    <div className="app">
      <header className="appbar">
        <div>
          <div className="appbar-title">
            {tab === 'fretboard' ? '指板闯关' : '贝斯节拍器'}
          </div>
          <div className="appbar-sub">
            {tab === 'fretboard' ? '4 弦贝斯 · E A D G · 12 品' : '20 – 300 BPM'}
          </div>
        </div>

        {/* 全局节拍器状态：任意模块下都可见。当前重拍时强调色高亮 */}
        {(() => {
          const isAccent =
            metroState.isRunning && metroState.accents?.[metroState.currentBeat]
          return (
            <div
              className={`metro-pill ${metroState.isRunning ? 'beating' : 'off'} ${isAccent ? 'accent' : ''}`}
            >
              {/* key 随每次发声变化，强制重放脉冲动画 */}
              <i className="dot" key={metroState.tick} />
              {metroState.bpm} BPM · {metroState.signature}
            </div>
          )
        })()}
      </header>

      <main className="app-body">
        <div style={{ display: tab === 'fretboard' ? 'block' : 'none' }}>
          <FretboardPage />
        </div>
        <div style={{ display: tab === 'metronome' ? 'block' : 'none' }}>
          <MetronomePage />
        </div>
      </main>

      <nav className="tabbar">
        <button
          className={tab === 'fretboard' ? 'active' : ''}
          onClick={() => setTab('fretboard')}
          aria-current={tab === 'fretboard' ? 'page' : undefined}
        >
          <IconFret />
          指板闯关
        </button>
        <button
          className={tab === 'metronome' ? 'active' : ''}
          onClick={() => setTab('metronome')}
          aria-current={tab === 'metronome' ? 'page' : undefined}
        >
          <IconMetro />
          节拍器
          {metroState.isRunning && <i className="badge" />}
        </button>
      </nav>
    </div>
  )
}
