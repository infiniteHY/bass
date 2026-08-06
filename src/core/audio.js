/**
 * Web Audio 音频引擎。
 *
 * - 贝斯：使用 Karplus–Strong 物理拨弦模型，按实际频率生成弦振动；
 * - 节拍器：低频冲击叠加中高频瞬态，确保手机扬声器也清晰可听；
 * - 移动端：在用户手势内恢复并用静音缓冲解锁 AudioContext。
 */

let ctx = null
let masterOutput = null
let clickNoiseBuffer = null
let audioPrimed = false
let pluckCounter = 0

function createContext() {
  if (typeof window === 'undefined') return null
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return null
  try {
    return new AC({ latencyHint: 'interactive' })
  } catch {
    return new AC()
  }
}

/** 取得（并在必要时创建）全局 AudioContext。 */
export function getContext() {
  if (!ctx || ctx.state === 'closed') {
    ctx = createContext()
    masterOutput = null
    clickNoiseBuffer = null
    audioPrimed = false
  }
  return ctx
}

function getMasterOutput(c) {
  if (masterOutput) return masterOutput

  const compressor = c.createDynamicsCompressor()
  compressor.threshold.value = -14
  compressor.knee.value = 16
  compressor.ratio.value = 4
  compressor.attack.value = 0.003
  compressor.release.value = 0.18

  masterOutput = c.createGain()
  masterOutput.gain.value = 0.9
  masterOutput.connect(compressor).connect(c.destination)
  return masterOutput
}

function primeAudio(c) {
  if (audioPrimed) return
  const buffer = c.createBuffer(1, 1, c.sampleRate)
  const source = c.createBufferSource()
  source.buffer = buffer
  source.connect(getMasterOutput(c))
  source.start()
  audioPrimed = true
}

/**
 * 解锁音频上下文。iOS 等移动浏览器除了 resume，还需要在用户手势内
 * 真正启动一个缓冲源，后续定时调度的节拍声才能可靠发出。
 */
export async function unlockAudio() {
  const c = getContext()
  if (!c || c.state === 'closed') return false

  if (c.state !== 'running') {
    try {
      await c.resume()
    } catch {
      return false
    }
  }

  if (c.state === 'running') primeAudio(c)
  return c.state === 'running'
}

function seededRandom(seed) {
  let state = seed >>> 0 || 1
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

/**
 * 生成物理拨弦波形，导出便于验证音频衰减与边界。
 * @returns {Float32Array}
 */
export function generatePluckedBassSamples(
  freq,
  sampleRate,
  duration = 1.35,
  seed = 1,
) {
  if (
    !Number.isFinite(freq) ||
    !Number.isFinite(sampleRate) ||
    !Number.isFinite(duration) ||
    freq <= 0 ||
    sampleRate < 8000 ||
    duration <= 0
  ) {
    return new Float32Array()
  }

  const length = Math.max(1, Math.ceil(sampleRate * duration))
  const delayLength = Math.max(2, Math.round(sampleRate / freq))
  const ring = new Float32Array(delayLength)
  const samples = new Float32Array(length)
  const random = seededRandom(seed)

  // 拨弦初始位移：轻微平滑的宽带噪声，比单纯振荡器更接近真实弦起音。
  let previousNoise = 0
  for (let index = 0; index < delayLength; index += 1) {
    const noise = random() * 2 - 1
    previousNoise = noise * 0.72 + previousNoise * 0.28
    ring[index] = previousNoise
  }

  let ringIndex = 0
  const attackSamples = Math.max(1, Math.round(sampleRate * 0.003))
  const releaseSamples = Math.max(1, Math.round(sampleRate * 0.12))
  const damping = 0.996

  for (let index = 0; index < length; index += 1) {
    const nextIndex = (ringIndex + 1) % delayLength
    const current = ring[ringIndex]
    ring[ringIndex] = (current + ring[nextIndex]) * 0.5 * damping
    ringIndex = nextIndex

    const attack = Math.min(1, index / attackSamples)
    const remaining = length - index
    const release = Math.min(1, remaining / releaseSamples)
    samples[index] = Math.max(-1, Math.min(1, current * 0.72 * attack * release))
  }

  return samples
}

function scheduleBassNote(c, freq, when, duration) {
  if (!Number.isFinite(freq) || freq <= 0) return false
  const safeDuration = Math.min(3, Math.max(0.35, duration))
  const t = Math.max(c.currentTime, when ?? c.currentTime)
  const samples = generatePluckedBassSamples(
    freq,
    c.sampleRate,
    safeDuration,
    Math.round(freq * 1000) + pluckCounter++,
  )
  if (!samples.length) return false

  const buffer = c.createBuffer(1, samples.length, c.sampleRate)
  buffer.getChannelData(0).set(samples)

  const source = c.createBufferSource()
  source.buffer = buffer

  // 模拟琴体与拾音器：起音较亮，随后快速收敛为温暖低频。
  const filter = c.createBiquadFilter()
  filter.type = 'lowpass'
  filter.Q.value = 1.15
  filter.frequency.setValueAtTime(Math.max(1500, freq * 18), t)
  filter.frequency.exponentialRampToValueAtTime(Math.max(520, freq * 7), t + 0.55)

  const body = c.createBiquadFilter()
  body.type = 'peaking'
  body.frequency.value = Math.max(90, freq * 2)
  body.Q.value = 0.9
  body.gain.value = 3.5

  const out = c.createGain()
  out.gain.setValueAtTime(0.0001, t)
  out.gain.exponentialRampToValueAtTime(0.95, t + 0.006)
  out.gain.exponentialRampToValueAtTime(0.0001, t + safeDuration)

  source.connect(filter).connect(body).connect(out).connect(getMasterOutput(c))
  source.start(t)
  source.stop(t + safeDuration + 0.02)
  return true
}

/** 播放与所按品位实际音高一致的贝斯拨弦声。 */
export function playBassNote(freq, when, duration = 1.35) {
  const c = getContext()
  if (!c) return false
  if (c.state !== 'running') {
    c.resume()
      .then(() => {
        if (c.state === 'running') {
          primeAudio(c)
          scheduleBassNote(c, freq, when, duration)
        }
      })
      .catch(() => {})
    return false
  }
  return scheduleBassNote(c, freq, when, duration)
}

/** 节拍器音色定义。 */
export const CLICK_TIMBRES = {
  bass: {
    id: 'bass',
    name: '低频厚重',
    desc: '低频 + 清晰瞬态',
    accent: { freq: 165, decay: 0.14, type: 'sine', gain: 0.9, noiseFreq: 1900, noiseGain: 0.36 },
    weak: { freq: 112, decay: 0.095, type: 'sine', gain: 0.62, noiseFreq: 1250, noiseGain: 0.22 },
    thump: true,
  },
  click: {
    id: 'click',
    name: '经典咔哒',
    desc: '清脆木鱼声',
    accent: { freq: 1700, decay: 0.05, type: 'square', gain: 0.48, noiseFreq: 2400, noiseGain: 0.22 },
    weak: { freq: 1100, decay: 0.038, type: 'square', gain: 0.32, noiseFreq: 1800, noiseGain: 0.14 },
  },
  wood: {
    id: 'wood',
    name: '木块',
    desc: '温和中频',
    accent: { freq: 900, decay: 0.075, type: 'triangle', gain: 0.72, noiseFreq: 1500, noiseGain: 0.2 },
    weak: { freq: 640, decay: 0.055, type: 'triangle', gain: 0.46, noiseFreq: 1100, noiseGain: 0.12 },
  },
  digital: {
    id: 'digital',
    name: '电子音',
    desc: '穿透力强',
    accent: { freq: 2100, decay: 0.065, type: 'sawtooth', gain: 0.42, noiseFreq: 2800, noiseGain: 0.12 },
    weak: { freq: 1450, decay: 0.045, type: 'sawtooth', gain: 0.27, noiseFreq: 2200, noiseGain: 0.08 },
  },
}

function getClickNoiseBuffer(c) {
  if (clickNoiseBuffer) return clickNoiseBuffer
  const length = Math.max(1, Math.round(c.sampleRate * 0.04))
  clickNoiseBuffer = c.createBuffer(1, length, c.sampleRate)
  const channel = clickNoiseBuffer.getChannelData(0)
  for (let index = 0; index < length; index += 1) {
    channel[index] = (Math.random() * 2 - 1) * (1 - index / length)
  }
  return clickNoiseBuffer
}

/** 播放一次节拍器点击声。 */
export function playClick(when, isAccent, timbreId = 'bass', volume = 1) {
  const c = getContext()
  if (!c || c.state !== 'running' || volume <= 0) return false
  const timbre = CLICK_TIMBRES[timbreId] ?? CLICK_TIMBRES.bass
  const spec = isAccent ? timbre.accent : timbre.weak
  const t = Math.max(c.currentTime, when ?? c.currentTime)

  const out = c.createGain()
  out.gain.setValueAtTime(0.0001, t)
  out.gain.exponentialRampToValueAtTime(Math.max(0.0002, spec.gain * volume), t + 0.002)
  out.gain.exponentialRampToValueAtTime(0.0001, t + spec.decay)
  out.connect(getMasterOutput(c))

  const osc = c.createOscillator()
  osc.type = spec.type
  osc.frequency.setValueAtTime(spec.freq, t)
  if (timbre.thump) {
    osc.frequency.exponentialRampToValueAtTime(spec.freq * 0.62, t + spec.decay)
  }
  osc.connect(out)
  osc.start(t)
  osc.stop(t + spec.decay + 0.02)

  // 中高频瞬态让默认低频拍点在手机小扬声器上也能听见。
  const noise = c.createBufferSource()
  noise.buffer = getClickNoiseBuffer(c)
  const band = c.createBiquadFilter()
  band.type = 'bandpass'
  band.frequency.value = spec.noiseFreq
  band.Q.value = 0.8
  const noiseGain = c.createGain()
  noiseGain.gain.setValueAtTime(spec.noiseGain * volume, t)
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, t + Math.min(0.045, spec.decay))
  noise.connect(band).connect(noiseGain).connect(getMasterOutput(c))
  noise.start(t)
  noise.stop(t + Math.min(0.05, spec.decay + 0.01))
  return true
}
