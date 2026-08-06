/**
 * 节拍器引擎
 *
 * 采用「前瞻调度」（lookahead scheduling）而非 setInterval 直接发声：
 * 定时器只负责把未来一小段时间内的节拍预约到 AudioContext 的采样级时间轴上，
 * 因此即便主线程繁忙或页面切到后台被降频，节拍依然精准不漂移。
 *
 * 这也是节拍器能在切换到指板闯关模块时保持工作的基础 ——
 * 引擎独立于任何 React 组件存在，不随组件卸载而停止。
 */

import { CLICK_TIMBRES, getContext, playClick, unlockAudio } from './audio.js'

/** 调度器每次唤醒的间隔（毫秒） */
const LOOKAHEAD_MS = 25
/** 预约窗口长度（秒）：提前把这段时间内的节拍排好 */
const SCHEDULE_AHEAD = 0.12

/** 支持的拍号 */
export const TIME_SIGNATURES = [
  { id: '4/4', beats: 4, unit: 4, label: '4/4', desc: '最常用' },
  { id: '3/4', beats: 3, unit: 4, label: '3/4', desc: '圆舞曲' },
  { id: '6/8', beats: 6, unit: 8, label: '6/8', desc: '复合拍' },
  { id: '12/8', beats: 12, unit: 8, label: '12/8', desc: '布鲁斯' },
  { id: '2/4', beats: 2, unit: 4, label: '2/4', desc: '进行曲' },
  { id: '5/4', beats: 5, unit: 4, label: '5/4', desc: '异形拍' },
]

export const BPM_MIN = 20
export const BPM_MAX = 300

export function getTimeSignature(id) {
  return TIME_SIGNATURES.find((t) => t.id === id) ?? TIME_SIGNATURES[0]
}

/** 依拍号取得默认重拍位置（通常为第一拍） */
export function defaultAccents(sigId) {
  const sig = getTimeSignature(sigId)
  const accents = new Array(sig.beats).fill(false)
  accents[0] = true
  // 复合拍（x/8）习惯上每三个八分音符为一组，组头给次重音
  if (sig.unit === 8) {
    for (let i = 3; i < sig.beats; i += 3) accents[i] = true
  }
  return accents
}

class MetronomeEngine {
  constructor() {
    this.bpm = 90
    this.signature = '4/4'
    this.accents = defaultAccents('4/4')
    this.timbre = 'bass'
    this.volume = 0.9
    this.isRunning = false

    this._currentBeat = 0
    this._nextNoteTime = 0
    this._timer = null
    this._listeners = new Set()
    /** 已排入音频时间轴但尚未发声的节拍，用于驱动 UI 视觉同步 */
    this._pending = []
    /** 实际发声时刻对应的拍序号 */
    this._visualBeat = 0
    /** 发声计数，每响一次自增 */
    this._tick = 0
  }

  /** 订阅状态变化，返回取消订阅函数 */
  subscribe(fn) {
    this._listeners.add(fn)
    return () => this._listeners.delete(fn)
  }

  _emit() {
    const snapshot = this.getState()
    this._listeners.forEach((fn) => fn(snapshot))
  }

  getState() {
    return {
      bpm: this.bpm,
      signature: this.signature,
      accents: [...this.accents],
      timbre: this.timbre,
      volume: this.volume,
      isRunning: this.isRunning,
      // 以实际发声时刻为准的当前拍，供 UI 高亮使用
      currentBeat: this._visualBeat ?? 0,
      // 每次发声递增，作为触发闪烁动画的重放标记
      tick: this._tick,
    }
  }

  /** 每拍时长（秒）。x/8 拍以八分音符为一拍，故时值减半。 */
  _secondsPerBeat() {
    const sig = getTimeSignature(this.signature)
    const quarter = 60 / this.bpm
    return sig.unit === 8 ? quarter / 2 : quarter
  }

  _advance() {
    const sig = getTimeSignature(this.signature)
    this._nextNoteTime += this._secondsPerBeat()
    this._currentBeat = (this._currentBeat + 1) % sig.beats
  }

  _scheduler = () => {
    const c = getContext()
    if (!c || c.state !== 'running') return

    // 页面从后台恢复时丢弃已经过期的预约，避免瞬间补响一串节拍。
    if (this._nextNoteTime < c.currentTime - SCHEDULE_AHEAD) {
      this._nextNoteTime = c.currentTime + 0.03
      this._pending = []
    }

    while (this._nextNoteTime < c.currentTime + SCHEDULE_AHEAD) {
      const beat = this._currentBeat
      const isAccent = !!this.accents[beat]
      playClick(this._nextNoteTime, isAccent, this.timbre, this.volume)
      this._pending.push({ beat, time: this._nextNoteTime })
      this._advance()
    }

    // 将已到时的节拍同步给 UI，保证视觉与听觉一致
    let fired = null
    while (this._pending.length && this._pending[0].time <= c.currentTime) {
      fired = this._pending.shift()
    }
    if (fired !== null) {
      this._visualBeat = fired.beat
      this._tick += 1
      this._emit()
    }
  }

  async start() {
    if (this.isRunning) return true
    const unlocked = await unlockAudio()
    if (!unlocked) return false
    const c = getContext()
    if (!c || c.state !== 'running') return false

    this._currentBeat = 0
    this._visualBeat = 0
    this._tick = 0
    this._pending = []
    this._nextNoteTime = c.currentTime + 0.06
    this.isRunning = true
    this._timer = setInterval(this._scheduler, LOOKAHEAD_MS)
    // 先排程，让第一拍进入音频时间轴；currentBeat 待声音真正响起时再更新
    this._scheduler()
    this._emit()
    return true
  }

  stop() {
    if (!this.isRunning) return
    this.isRunning = false
    clearInterval(this._timer)
    this._timer = null
    this._pending = []
    this._currentBeat = 0
    this._visualBeat = 0
    this._tick = 0
    this._emit()
  }

  async toggle() {
    if (this.isRunning) {
      this.stop()
      return true
    }
    return this.start()
  }

  setBpm(v) {
    if (!Number.isFinite(v)) return
    const next = Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(v)))
    if (next === this.bpm) return
    this.bpm = next
    this._emit()
  }

  setSignature(id) {
    if (!TIME_SIGNATURES.some((signature) => signature.id === id)) return
    if (id === this.signature) return
    this.signature = id
    this.accents = defaultAccents(id)
    this._currentBeat = 0
    this._visualBeat = 0
    // 丢弃旧拍号尚未触发的视觉事件，避免切换后出现越界高亮。
    this._pending = []
    this._emit()
  }

  /** 切换指定拍的重音状态。accents 数组是声音与视觉的唯一真相源 */
  toggleAccent(i) {
    if (i < 0 || i >= this.accents.length) return
    this.accents[i] = !this.accents[i]
    this._emit()
  }

  setTimbre(id) {
    if (!CLICK_TIMBRES[id]) return
    this.timbre = id
    this._emit()
  }

  setVolume(v) {
    if (!Number.isFinite(v)) return
    this.volume = Math.min(1, Math.max(0, v))
    this._emit()
  }
}

/** 全局单例：独立于组件树，切换模块时保持运行 */
export const metronome = new MetronomeEngine()
