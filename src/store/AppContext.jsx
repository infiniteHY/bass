/**
 * 全局状态管理
 *
 * 将节拍器引擎单例桥接进 React，并集中管理闯关历史成绩。
 * 由于引擎本身存在于组件树之外，模块间切换不会中断节拍器运行，
 * 这里只负责把引擎状态同步到 UI。
 */

import { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react'
import { metronome } from '../core/metronome.js'

const AppContext = createContext(null)

// 关卡规则已更新为 C 大调三音一弦；使用新版本键避免旧关卡编号误标为已通关。
const STORAGE_KEY = 'bass-trainer:records:v2'

/** 从 localStorage 读取历史成绩 */
function loadRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (record) =>
        record &&
        Number.isInteger(record.levelId) &&
        Number.isFinite(record.accuracy) &&
        Number.isFinite(record.duration) &&
        Number.isFinite(record.at),
    )
  } catch {
    return []
  }
}

export function AppProvider({ children }) {
  const [tab, setTab] = useState('fretboard')
  const [metroState, setMetroState] = useState(() => metronome.getState())
  const [records, setRecords] = useState(loadRecords)

  // 订阅引擎状态，使任意模块都能实时反映节拍器工作情况
  useEffect(() => {
    setMetroState(metronome.getState())
    return metronome.subscribe(setMetroState)
  }, [])

  // 历史成绩持久化
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(records))
    } catch {
      /* 存储不可用时静默降级 */
    }
  }, [records])

  const addRecord = useCallback((record) => {
    setRecords((prev) => [{ ...record, at: Date.now() }, ...prev].slice(0, 100))
  }, [])

  const clearRecords = useCallback(() => setRecords([]), [])

  /** 整体统计：完成关数、平均准确率、总用时 */
  const stats = useMemo(() => {
    if (!records.length) {
      return { plays: 0, levelsCleared: 0, avgAccuracy: 0, totalTime: 0, bestAccuracy: 0 }
    }
    const cleared = new Set(records.filter((r) => r.completed).map((r) => r.levelId))
    const sumAcc = records.reduce((s, r) => s + r.accuracy, 0)
    return {
      plays: records.length,
      levelsCleared: cleared.size,
      avgAccuracy: Math.round(sumAcc / records.length),
      totalTime: records.reduce((s, r) => s + r.duration, 0),
      bestAccuracy: Math.max(...records.map((r) => r.accuracy)),
    }
  }, [records])

  const value = useMemo(
    () => ({ tab, setTab, metroState, metronome, records, addRecord, clearRecords, stats }),
    [tab, metroState, records, addRecord, clearRecords, stats],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内部使用')
  return ctx
}
