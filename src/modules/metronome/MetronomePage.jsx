/**
 * 模块二：贝斯专用节拍器
 *
 * 所有控制均直接作用于全局引擎单例，因此离开本页面后节拍器仍持续工作。
 */

import { useEffect, useRef, useState } from 'react'
import { useApp } from '../../store/AppContext.jsx'
import {
  TIME_SIGNATURES,
  BPM_MIN,
  BPM_MAX,
  getTimeSignature,
} from '../../core/metronome.js'
import { CLICK_TIMBRES } from '../../core/audio.js'
import './metronome.css'

/** BPM 速度术语 */
function tempoTerm(bpm) {
  if (bpm < 40) return 'Grave 庄板'
  if (bpm < 60) return 'Largo 广板'
  if (bpm < 76) return 'Adagio 柔板'
  if (bpm < 108) return 'Andante 行板'
  if (bpm < 120) return 'Moderato 中板'
  if (bpm < 156) return 'Allegro 快板'
  if (bpm < 200) return 'Vivace 活板'
  return 'Presto 急板'
}

export default function MetronomePage() {
  const { metroState, metronome } = useApp()
  const { bpm, signature, accents, timbre, volume, isRunning, currentBeat } = metroState
  const sig = getTimeSignature(signature)

  // 点击测速
  const tapsRef = useRef([])
  const [tapHint, setTapHint] = useState('')
  const [audioHint, setAudioHint] = useState('')

  const handleToggle = async () => {
    setAudioHint('')
    const success = await metronome.toggle()
    if (!success) setAudioHint('浏览器未允许声音，请再次点击开始')
  }

  const handleTap = () => {
    const now = performance.now()
    const taps = tapsRef.current.filter((t) => now - t < 2500)
    taps.push(now)
    tapsRef.current = taps
    if (taps.length >= 2) {
      const spans = []
      for (let i = 1; i < taps.length; i += 1) spans.push(taps[i] - taps[i - 1])
      const avg = spans.reduce((a, b) => a + b, 0) / spans.length
      metronome.setBpm(60000 / avg)
      setTapHint(`已采样 ${taps.length} 次`)
    } else {
      setTapHint('继续点击…')
    }
  }

  // 停止敲击一段时间后清除提示
  useEffect(() => {
    if (!tapHint) return
    const t = setTimeout(() => setTapHint(''), 2200)
    return () => clearTimeout(t)
  }, [tapHint])

  const nudge = (d) => metronome.setBpm(bpm + d)

  return (
    <div className="page metro">
      {/* BPM 主显示 */}
      <div className="card metro-main">
        <div className="bpm-display">
          <button className="bpm-nudge" onClick={() => nudge(-1)} aria-label="减速">
            −
          </button>
          <div className="bpm-center">
            <div className="bpm-value">{bpm}</div>
            <div className="bpm-unit">BPM</div>
            <div className="bpm-term">{tempoTerm(bpm)}</div>
          </div>
          <button className="bpm-nudge" onClick={() => nudge(1)} aria-label="加速">
            +
          </button>
        </div>

        <input
          type="range"
          min={BPM_MIN}
          max={BPM_MAX}
          value={bpm}
          onChange={(e) => metronome.setBpm(Number(e.target.value))}
          aria-label="BPM 调节"
        />
        <div className="range-scale">
          <span>{BPM_MIN}</span>
          <span>{BPM_MAX}</span>
        </div>

        {/* 拍点指示灯 */}
        <div className="beats" style={{ '--n': sig.beats }}>
          {Array.from({ length: sig.beats }).map((_, i) => {
            const active = isRunning && currentBeat === i
            return (
              <button
                key={i}
                className={[
                  'beat',
                  accents[i] ? 'accent' : '',
                  active ? 'on' : '',
                ].join(' ')}
                onClick={() => metronome.toggleAccent(i)}
                aria-pressed={!!accents[i]}
                aria-label={`第 ${i + 1} 拍${accents[i] ? '，重拍' : '，弱拍'}`}
                title="点按设为重拍 / 弱拍"
              >
                <span>{i + 1}</span>
              </button>
            )
          })}
        </div>
        <p className="hint">点按数字可自定义重拍位置</p>
        {audioHint && <p className="audio-hint" role="alert">{audioHint}</p>}

        <div className="metro-actions">
          <button className="btn" onClick={handleTap}>
            {tapHint || 'TAP 测速'}
          </button>
          <button
            className={`btn primary play-btn ${isRunning ? 'running' : ''}`}
            onClick={handleToggle}
          >
            {isRunning ? '停止' : '开始'}
          </button>
        </div>
      </div>

      {/* 拍号 */}
      <div className="card">
        <h3 className="card-title">拍号</h3>
        <div className="segmented">
          {TIME_SIGNATURES.map((t) => (
            <button
              key={t.id}
              className={`seg-item ${signature === t.id ? 'active' : ''}`}
              onClick={() => metronome.setSignature(t.id)}
            >
              {t.label}
              <span className="sub">{t.desc}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 音色 */}
      <div className="card">
        <h3 className="card-title">音色</h3>
        <div className="segmented">
          {Object.values(CLICK_TIMBRES).map((t) => (
            <button
              key={t.id}
              className={`seg-item ${timbre === t.id ? 'active' : ''}`}
              onClick={() => metronome.setTimbre(t.id)}
            >
              {t.name}
              <span className="sub">{t.desc}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 音量 */}
      <div className="card">
        <h3 className="card-title">
          音量<span className="vol-num">{Math.round(volume * 100)}%</span>
        </h3>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(volume * 100)}
          onChange={(e) => metronome.setVolume(Number(e.target.value) / 100)}
          aria-label="音量调节"
        />
      </div>

      <p className="bg-note">
        切换到「指板闯关」后，节拍器将保持后台运行
      </p>
    </div>
  )
}
