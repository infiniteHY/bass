/**
 * 模块一：贝斯指板闯关教学
 *
 * 负责关卡选择、闯关流程控制、实时判定与成绩统计。
 * 闯关界面强制横屏，以获得完整的 12 品指板视野。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Fretboard from './Fretboard.jsx'
import LandscapeGate from './LandscapeGate.jsx'
import { LEVELS, getLevel, directionLabel, strategyLabel } from '../../core/levels.js'
import { STRINGS, midiAt, midiToFreq } from '../../core/music.js'
import { playBassNote, unlockAudio } from '../../core/audio.js'
import { useApp } from '../../store/AppContext.jsx'
import './game.css'

/** 毫秒格式化为 m:ss */
function fmtTime(ms) {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** 触发设备振动（不支持时静默忽略） */
function vibrate(pattern) {
  try {
    navigator.vibrate?.(pattern)
  } catch {
    /* 忽略 */
  }
}

export default function FretboardPage() {
  const { records, addRecord, stats, clearRecords } = useApp()

  const [levelId, setLevelId] = useState(1)
  const [playing, setPlaying] = useState(false)
  const [cursor, setCursor] = useState(0)
  const [wrongAt, setWrongAt] = useState(null)
  const [blink, setBlink] = useState(false)
  const [showNotes, setShowNotes] = useState(false)
  const [hits, setHits] = useState(0)
  const [misses, setMisses] = useState(0)
  const [startAt, setStartAt] = useState(0)
  const [now, setNow] = useState(0)
  const [finished, setFinished] = useState(null)
  const wrongTimer = useRef(null)

  const level = useMemo(() => getLevel(levelId), [levelId])
  const path = level.path
  // 当前目标（内部判定用，不在指板上显示，保持盲弹）
  const target = playing && cursor < path.length ? path[cursor] : null

  // 起始键提示：仅从第 2 关起、且在第一个音尚未弹对时，显示第一个要弹的位置；
  // 弹对后蓝标消失、由绿色 done 反馈替代，视觉与进度完全一致
  const startPos = path[0]
  const showStartHint = playing && level.id !== 1 && !!startPos && cursor === 0

  // 已正确完成的位置集合（仅显示绿色轨迹，不剧透下一步）
  const playedSet = useMemo(() => {
    const s = new Set()
    for (let i = 0; i < cursor && i < path.length; i += 1) {
      s.add(`${path[i].stringIdx}:${path[i].fret}`)
    }
    return s
  }, [cursor, path])

  // 计时器
  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(t)
  }, [playing])

  useEffect(() => () => clearTimeout(wrongTimer.current), [])

  const elapsed = playing ? now - startAt : 0
  const total = path.length
  const accuracy = hits + misses === 0 ? 100 : Math.round((hits / (hits + misses)) * 100)

  const start = useCallback(async () => {
    await unlockAudio()
    setPlaying(true)
    setFinished(null)
    setCursor(0)
    setHits(0)
    setMisses(0)
    setWrongAt(null)
    setShowNotes(false)
    const t = Date.now()
    setStartAt(t)
    setNow(t)
  }, [])

  const quit = useCallback(() => {
    setPlaying(false)
    setFinished(null)
    setCursor(0)
  }, [])

  /** 指板点按：每弹一个立即验证 */
  const handlePress = useCallback(
    (stringIdx, fret) => {
      if (!playing || !target) return

      if (stringIdx === target.stringIdx && fret === target.fret) {
        // 正确：播放该音高，立即验证通过并前进
        playBassNote(midiToFreq(midiAt(stringIdx, fret)))
        setHits((h) => h + 1)
        setWrongAt(null)

        const next = cursor + 1
        if (next >= path.length) {
          const duration = Date.now() - startAt
          const acc = Math.round(((hits + 1) / (hits + 1 + misses)) * 100)
          setPlaying(false)
          setCursor(next)
          setFinished({ duration, accuracy: acc, notes: path.length, wrongIdx: [], hit: hits + 1 })
          addRecord({
            levelId: level.id,
            levelName: level.name,
            accuracy: acc,
            duration,
            notes: path.length,
            completed: true,
          })
          vibrate([18, 60, 18, 60, 40])
        } else {
          setCursor(next)
        }
      } else {
        // 错误：红闪提示点错的位置（不剧透答案），需重弹正确位置
        setMisses((m) => m + 1)
        setWrongAt({ stringIdx, fret })
        setBlink(true)
        vibrate(55)
        clearTimeout(wrongTimer.current)
        wrongTimer.current = setTimeout(() => {
          setWrongAt(null)
          setBlink(false)
        }, 460)
      }
    },
    [playing, target, cursor, path, hits, misses, startAt, level, addRecord],
  )

  const levelRecords = records.filter((r) => r.levelId === level.id)
  const best = levelRecords.length ? Math.max(...levelRecords.map((r) => r.accuracy)) : null

  /* ================= 闯关中：横屏全屏界面 ================= */
  if (playing || finished) {
    return (
      <LandscapeGate>
        <div className="game">
          <div className="game-hud">
            <button className="btn ghost hud-quit" onClick={quit}>
              ← 退出
            </button>
            <div className="hud-stats">
              <span>
                <b>{Math.min(cursor, total)}</b>/{total}
              </span>
              <span>
                准确率 <b>{accuracy}%</b>
              </span>
              <span>
                <b>{fmtTime(elapsed)}</b>
              </span>
            </div>
          </div>

          <div className="progress game-progress">
            <i style={{ width: `${(Math.min(cursor, total) / total) * 100}%` }} />
          </div>

          <p className="self-tip">凭记忆自己弹，每弹一个立即验证（弹错会提示，需重弹正确位置）</p>

          {showStartHint && (
            <div className="start-hint">
              起始键：<b>{STRINGS[startPos.stringIdx].label}</b>{' '}
              {startPos.fret === 0 ? '空弦' : `第 ${startPos.fret} 品`}
              <span className="start-note">（{startPos.note}）</span>
            </div>
          )}

          <div className={blink ? 'fb-blink' : ''}>
            <Fretboard
              playedSet={playedSet}
              wrongAt={wrongAt}
              startPos={showStartHint ? startPos : null}
              onPress={handlePress}
              disabled={!playing}
              interactive={playing}
            />
          </div>

          {/* 通关结算 */}
          {finished && (
            <div className="result-mask">
              <div className="result">
                <h3>{finished.wrongIdx.length === 0 ? '全部正确' : '验证结果'}</h3>
                <p className="result-lv">{level.name}</p>
                <div className="stat-row">
                  <div className="stat">
                    <div className="v">{finished.accuracy}%</div>
                    <div className="k">准确率</div>
                  </div>
                  <div className="stat">
                    <div className="v">{fmtTime(finished.duration)}</div>
                    <div className="k">用时</div>
                  </div>
                  <div className="stat">
                    <div className="v">{finished.hit}/{finished.notes}</div>
                    <div className="k">对/总</div>
                  </div>
                </div>
                {/* 通关后揭示完整音阶（闯关过程中不剧透） */}
                <div className="result-scale">
                  <span className="seq-label">本关音阶：</span>
                  <span className="seq-notes">{path.map((p) => p.note).join(' → ')}</span>
                </div>
                {finished.wrongIdx.length > 0 && (
                  <div className="result-scale wrong">
                    <span className="seq-label">错在第 {finished.wrongIdx.map((i) => i + 1).join('、')} 个音</span>
                  </div>
                )}
                <div className="result-btns">
                  <button className="btn" onClick={quit}>
                    返回
                  </button>
                  <button className="btn primary" onClick={start}>
                    再来一次
                  </button>
                  {level.index < LEVELS.length - 1 && (
                    <button
                      className="btn primary"
                      onClick={() => {
                        setLevelId(level.id + 1)
                        setFinished(null)
                        setPlaying(false)
                        setCursor(0)
                      }}
                    >
                      下一关
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </LandscapeGate>
    )
  }

  /* ================= 关卡选择界面（竖屏） ================= */
  return (
    <div className="page">
      {/* 总体统计 */}
      <div className="card">
        <h3 className="card-title">总体进度</h3>
        <div className="stat-row">
          <div className="stat">
            <div className="v">
              {stats.levelsCleared}/{LEVELS.length}
            </div>
            <div className="k">已通关</div>
          </div>
          <div className="stat">
            <div className="v">{stats.avgAccuracy}%</div>
            <div className="k">平均准确率</div>
          </div>
          <div className="stat">
            <div className="v">{fmtTime(stats.totalTime)}</div>
            <div className="k">累计练习</div>
          </div>
        </div>
        <div className="progress" style={{ marginTop: 12 }}>
          <i style={{ width: `${(stats.levelsCleared / LEVELS.length) * 100}%` }} />
        </div>
      </div>

      {/* 当前关卡详情 */}
      <div className="card">
        <h3 className="card-title">
          第 {level.id} 关 · {level.name}
          {best !== null && <span className="best">最佳 {best}%</span>}
        </h3>
        <div className="lv-meta">
          <span>{level.scaleName}</span>
          <span>{directionLabel(level.direction)}</span>
          <span>{strategyLabel(level.strategy)}</span>
          <span>{level.total} 个音</span>
        </div>
        <p className="lv-desc">{level.desc}</p>
        <button className="btn primary block" onClick={start} style={{ marginTop: 14 }}>
          开始闯关（横屏）
        </button>
      </div>

      {/* 关卡列表 */}
      <div className="card">
        <h3 className="card-title">选择关卡</h3>
        <div className="lv-list">
          {LEVELS.map((l) => {
            const done = records.some((r) => r.levelId === l.id && r.completed)
            return (
              <button
                key={l.id}
                className={`lv-item ${l.id === levelId ? 'active' : ''}`}
                onClick={() => setLevelId(l.id)}
              >
                <span className="lv-no">{l.id}</span>
                <span className="lv-info">
                  <b>{l.name}</b>
                  <i>
                    {l.scaleName} · {directionLabel(l.direction)} · {l.total}音
                  </i>
                </span>
                {done && <span className="lv-done">✓</span>}
              </button>
            )
          })}
        </div>
      </div>

      {/* 历史成绩 */}
      <div className="card">
        <h3 className="card-title">
          历史成绩
          {records.length > 0 && (
            <button className="btn ghost danger sm" onClick={clearRecords}>
              清空
            </button>
          )}
        </h3>
        {records.length === 0 ? (
          <p className="empty">还没有记录，完成一关后这里会显示成绩</p>
        ) : (
          <div className="rec-list">
            {records.slice(0, 10).map((r, i) => (
              <div className="rec" key={i}>
                <span className="rec-name">{r.levelName}</span>
                <span className="rec-acc">{r.accuracy}%</span>
                <span className="rec-time">{fmtTime(r.duration)}</span>
                <span className="rec-date">
                  {new Date(r.at).toLocaleDateString('zh-CN', {
                    month: 'numeric',
                    day: 'numeric',
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
