/**
 * 音频引擎
 *
 * 基于 Web Audio API 合成两类声音：
 * 1. 贝斯音符 —— 用于闯关时弹奏正确音的回放；
 * 2. 节拍器咔哒声 —— 提供多种音色，默认突出低频。
 *
 * 采用单例 AudioContext，避免移动端重复创建导致的资源耗尽。
 */

let ctx = null

/** 取得（并在必要时创建）全局 AudioContext */
export function getContext() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return null
    ctx = new AC()
  }
  return ctx
}

/**
 * 解锁音频上下文。
 * 移动端浏览器要求首次播放必须由用户手势触发。
 */
export async function unlockAudio() {
  const c = getContext()
  if (!c) return false
  if (c.state === 'suspended') {
    try {
      await c.resume()
    } catch {
      return false
    }
  }
  return c.state === 'running'
}

/**
 * 合成一个贝斯音。
 * 使用基频正弦 + 二次谐波三角波叠加，配合快速起音与指数衰减包络，
 * 模拟出接近拨弦贝斯的厚实音色。
 *
 * @param {number} freq 基频（Hz）
 * @param {number} when 播放时刻（AudioContext 时间轴），省略则立即播放
 * @param {number} duration 持续时长（秒）
 */
export function playBassNote(freq, when, duration = 0.75) {
  const c = getContext()
  if (!c) return
  const t = when ?? c.currentTime

  const out = c.createGain()
  out.connect(c.destination)

  // 整体音量包络：极短起音 + 指数衰减
  out.gain.setValueAtTime(0.0001, t)
  out.gain.exponentialRampToValueAtTime(0.85, t + 0.012)
  out.gain.exponentialRampToValueAtTime(0.0001, t + duration)

  // 低通滤波，滚降高频让音色更接近贝斯
  const filter = c.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(Math.max(700, freq * 7), t)
  filter.frequency.exponentialRampToValueAtTime(Math.max(300, freq * 2.5), t + duration)
  filter.Q.value = 2
  filter.connect(out)

  // 基频
  const osc = c.createOscillator()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(freq, t)
  const g1 = c.createGain()
  g1.gain.value = 1
  osc.connect(g1).connect(filter)

  // 二次谐波，增加拨弦颗粒感
  const osc2 = c.createOscillator()
  osc2.type = 'triangle'
  osc2.frequency.setValueAtTime(freq * 2, t)
  const g2 = c.createGain()
  g2.gain.setValueAtTime(0.32, t)
  g2.gain.exponentialRampToValueAtTime(0.0001, t + duration * 0.55)
  osc2.connect(g2).connect(filter)

  osc.start(t)
  osc2.start(t)
  osc.stop(t + duration + 0.05)
  osc2.stop(t + duration + 0.05)
}

/**
 * 节拍器音色定义。
 * 每种音色给出重音与弱音的频率、时长与波形。
 */
export const CLICK_TIMBRES = {
  bass: {
    id: 'bass',
    name: '低频厚重',
    desc: '默认 · 适配贝斯',
    accent: { freq: 110, decay: 0.16, type: 'sine', gain: 0.95 },
    weak: { freq: 72, decay: 0.10, type: 'sine', gain: 0.5 },
    thump: true,
  },
  click: {
    id: 'click',
    name: '经典咔哒',
    desc: '清脆木鱼声',
    accent: { freq: 1600, decay: 0.045, type: 'square', gain: 0.5 },
    weak: { freq: 1050, decay: 0.032, type: 'square', gain: 0.3 },
  },
  wood: {
    id: 'wood',
    name: '木块',
    desc: '温和中频',
    accent: { freq: 880, decay: 0.07, type: 'triangle', gain: 0.7 },
    weak: { freq: 620, decay: 0.05, type: 'triangle', gain: 0.42 },
  },
  digital: {
    id: 'digital',
    name: '电子音',
    desc: '穿透力强',
    accent: { freq: 2000, decay: 0.06, type: 'sawtooth', gain: 0.4 },
    weak: { freq: 1400, decay: 0.04, type: 'sawtooth', gain: 0.24 },
  },
}

/**
 * 播放一次节拍器点击声。
 * @param {number} when 播放时刻（AudioContext 时间轴）
 * @param {boolean} isAccent 是否为重音
 * @param {string} timbreId 音色 id
 * @param {number} volume 主音量 0..1
 */
export function playClick(when, isAccent, timbreId = 'bass', volume = 1) {
  const c = getContext()
  if (!c) return
  const timbre = CLICK_TIMBRES[timbreId] ?? CLICK_TIMBRES.bass
  const spec = isAccent ? timbre.accent : timbre.weak
  const t = when ?? c.currentTime

  const out = c.createGain()
  out.gain.setValueAtTime(0.0001, t)
  out.gain.exponentialRampToValueAtTime(Math.max(0.0002, spec.gain * volume), t + 0.002)
  out.gain.exponentialRampToValueAtTime(0.0001, t + spec.decay)
  out.connect(c.destination)

  const osc = c.createOscillator()
  osc.type = spec.type
  osc.frequency.setValueAtTime(spec.freq, t)
  // 低频音色加入轻微下滑，营造「咚」的敲击感
  if (timbre.thump) {
    osc.frequency.exponentialRampToValueAtTime(spec.freq * 0.6, t + spec.decay)
  }
  osc.connect(out)

  osc.start(t)
  osc.stop(t + spec.decay + 0.02)
}
