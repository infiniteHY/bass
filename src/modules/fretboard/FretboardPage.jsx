/**
 * 模块一：贝斯指板闯关教学
 *
 * 负责关卡选择、闯关流程控制、实时判定与成绩统计。
 * 闯关界面强制横屏，以获得完整的 12 品指板视野。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Fretboard from './Fretboard.jsx'
import LandscapeGate, { requestLandscapeMode } from './LandscapeGate.jsx'
import {
  ASCENDING_NOTE_COUNT,
  LEVELS,
  directionLabel,
  getLevel,
  getPlayedPositionKeys,
  strategyLabel,
} from '../../core/levels.js'
import { STRINGS, midiAt, midiToFreq } from '../../core/music.js'
import { playBassNote, unlockAudio } from '../../core/audio.js'
import { useApp } from '../../store/AppContext.jsx'
import './game.css'

const TURNAROUND_HOLD_MS = 2000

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
  const [hits, setHits] = useState(0)
  const [misses, setMisses] = useState(0)
  const [returning, setReturning] = useState(false)
  const [startAt, setStartAt] = useState(0)
  const [now, setNow] = useState(0)
  const [finished, setFinished] = useState(null)
  const wrongTimer = useRef(null)
  const finishTimer = useRef(null)
  const turnaroundTimer = useRef(null)
  const wrongSteps = useRef(new Set())

  const level = useMemo(() => getLevel(levelId), [levelId])
  const path = level.path
  const isTurnaroundPause = playing && cursor === ASCENDING_NOTE_COUNT && !returning
  // 当前目标（内部判定用，不在指板上显示，保持盲弹）
  const target = playing && !isTurnaroundPause && cursor < path.length ? path[cursor] : null

  // 每关第一个音尚未弹对时显示起点；
  // 弹对后蓝标消失、由绿色 done 反馈替代，视觉与进度完全一致
  const startPos = path[0]
  const showStartHint = playing && !!startPos && cursor === 0

  // 已正确完成的位置集合（仅显示绿色轨迹，不剧透下一步）
  // 回程开始时清空全部上行轨迹，最高音也要重新点击后才再次出现。
  const playedSet = useMemo(
    () => getPlayedPositionKeys(path, cursor, returning),
    [cursor, path, returning],
  )

  // 计时器
  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(t)
  }, [playing])

  // 闯关与结算期间让指板独占整个应用视口，避免全局标题栏和底部导航遮挡。
  useEffect(() => {
    const active = playing || !!finished
    document.body.classList.toggle('practice-active', active)
    return () => document.body.classList.remove('practice-active')
  }, [playing, finished])

  useEffect(
    () => () => {
      clearTimeout(wrongTimer.current)
      clearTimeout(finishTimer.current)
      clearTimeout(turnaroundTimer.current)
    },
    [],
  )

  const elapsed = finished?.duration ?? (playing ? Math.max(0, now - startAt) : 0)
  const total = path.length
  const ascendingCount = ASCENDING_NOTE_COUNT
  const phase = isTurnaroundPause ? '折返' : returning ? '回程' : '上行'
  const accuracy = hits + misses === 0 ? 100 : Math.round((hits / (hits + misses)) * 100)

  const start = useCallback(async () => {
    // 两个受浏览器手势限制的请求都要在点击回调中立即发起。
    const audioRequest = unlockAudio()
    const landscapeRequest = requestLandscapeMode()
    clearTimeout(wrongTimer.current)
    clearTimeout(finishTimer.current)
    clearTimeout(turnaroundTimer.current)
    wrongSteps.current.clear()
    setPlaying(true)
    setFinished(null)
    setCursor(0)
    setHits(0)
    setMisses(0)
    setReturning(false)
    setWrongAt(null)
    setBlink(false)
    const t = Date.now()
    setStartAt(t)
    setNow(t)
    await Promise.allSettled([landscapeRequest, audioRequest])
  }, [])

  const quit = useCallback(() => {
    clearTimeout(wrongTimer.current)
    clearTimeout(finishTimer.current)
    clearTimeout(turnaroundTimer.current)
    setPlaying(false)
    setFinished(null)
    setCursor(0)
    setWrongAt(null)
    setBlink(false)
    setReturning(false)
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
          clearTimeout(wrongTimer.current)
          const duration = Date.now() - startAt
          const acc = Math.round(((hits + 1) / (hits + 1 + misses)) * 100)
          setCursor(next)
          const result = {
            duration,
            accuracy: acc,
            wrongIdx: [...wrongSteps.current].sort((a, b) => a - b),
            misses,
          }
          const record = {
            levelId: level.id,
            levelName: level.name,
            accuracy: acc,
            duration,
            notes: path.length,
            completed: true,
          }

          // 先让最后一个音位显示为绿色，再弹出结算层。
          finishTimer.current = setTimeout(() => {
            setPlaying(false)
            setFinished(result)
            addRecord(record)
            vibrate([18, 60, 18, 60, 40])
          }, 420)
        } else {
          setCursor(next)
          if (next === ASCENDING_NOTE_COUNT) {
            clearTimeout(turnaroundTimer.current)
            turnaroundTimer.current = setTimeout(() => {
              setReturning(true)
            }, TURNAROUND_HOLD_MS)
          }
        }
      } else {
        // 错误：红闪提示点错的位置（不剧透答案），需重弹正确位置
        wrongSteps.current.add(cursor)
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
              <span className={`phase ${phase === '回程' ? 'returning' : ''}`}>{phase}</span>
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
              本关起点：<b>{STRINGS[startPos.stringIdx].label}</b>{' '}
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
              disabled={!playing || !target}
            />
          </div>

          {/* 通关结算 */}
          {finished && (
            <div className="result-mask">
              <div className="result">
                <h3>{finished.misses === 0 ? '全部正确' : '完成练习'}</h3>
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
                    <div className="v">{finished.misses}</div>
                    <div className="k">错音次数</div>
                  </div>
                </div>
                {/* 通关后揭示每弦指型（闯关过程中不剧透） */}
                <div className="result-scale pattern-review">
                  <span className="seq-label">本关指型：</span>
                  <span className="pattern-rows">
                    {STRINGS.map((string, stringIdx) => (
                      <span key={string.index}>
                        <b>{string.label}</b>
                        {path
                          .slice(0, ascendingCount)
                          .filter((position) => position.stringIdx === stringIdx)
                          .map((position) => position.note)
                          .join(' → ')}
                      </span>
                    ))}
                  </span>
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
          <span>把位 {level.fretRange[0]}–{level.fretRange[1]} 品</span>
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
