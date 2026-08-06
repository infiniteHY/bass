/**
 * 乐理核心模块
 * 负责音名、音高频率、贝斯指板音位映射与音阶公式的计算。
 */

/** 十二平均律半音名（升号体系） */
export const NOTE_NAMES = [
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B',
]

/**
 * 4 弦贝斯标准调弦（由第 4 弦到第 1 弦）。
 * 第 4 弦为最粗最低的 E 弦，第 1 弦为最细最高的 G 弦。
 * midi 为该弦空弦音的 MIDI 音高编号。
 */
export const STRINGS = [
  { index: 4, name: 'E', midi: 28, label: '4 弦' },
  { index: 3, name: 'A', midi: 33, label: '3 弦' },
  { index: 2, name: 'D', midi: 38, label: '2 弦' },
  { index: 1, name: 'G', midi: 43, label: '1 弦' },
]

/** 指板可见品位数（0 品即空弦，故实际渲染 0..FRET_COUNT） */
export const FRET_COUNT = 12

/** 贝斯指板上带有圆点标记的品位 */
export const MARKER_FRETS = [3, 5, 7, 9]
/** 双圆点标记品位（八度位置） */
export const DOUBLE_MARKER_FRETS = [12]

/**
 * 由 STRINGS 数组下标与品位计算 MIDI 音高。
 * @param {number} stringIdx STRINGS 数组下标（0 = 第4弦 E）
 * @param {number} fret 品位，0 表示空弦
 */
export function midiAt(stringIdx, fret) {
  return STRINGS[stringIdx].midi + fret
}

/** 由 MIDI 编号取得不含八度的音名，如 "A#" */
export function noteName(midi) {
  return NOTE_NAMES[midi % 12]
}

/** 由 MIDI 编号取得含八度的完整音名，如 "A#1" */
export function fullNoteName(midi) {
  return `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`
}

/**
 * 由 MIDI 编号换算为频率（Hz），以 A4 = 440Hz 为基准。
 */
export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

/**
 * 音阶公式：以根音为 0，列出一个八度内各音级相对根音的半音数。
 */
export const SCALES = {
  major: {
    id: 'major',
    name: '自然大调',
    intervals: [0, 2, 4, 5, 7, 9, 11],
  },
  naturalMinor: {
    id: 'naturalMinor',
    name: '自然小调',
    intervals: [0, 2, 3, 5, 7, 8, 10],
  },
  majorPentatonic: {
    id: 'majorPentatonic',
    name: '大调五声',
    intervals: [0, 2, 4, 7, 9],
  },
  minorPentatonic: {
    id: 'minorPentatonic',
    name: '小调五声',
    intervals: [0, 3, 5, 7, 10],
  },
  blues: {
    id: 'blues',
    name: '布鲁斯音阶',
    intervals: [0, 3, 5, 6, 7, 10],
  },
  chromatic: {
    id: 'chromatic',
    name: '半音阶',
    intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  },
}

/**
 * 判断某个 MIDI 音高是否属于指定调式音阶。
 * @param {number} midi 待判定音高
 * @param {number} rootPitchClass 根音的音级（0-11）
 * @param {string} scaleId 音阶 id
 */
export function isInScale(midi, rootPitchClass, scaleId) {
  const scale = SCALES[scaleId]
  if (!scale) return true
  const interval = ((midi - rootPitchClass) % 12 + 12) % 12
  return scale.intervals.includes(interval)
}
