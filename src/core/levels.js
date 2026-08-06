/**
 * C 大调三音一弦关卡生成器。
 *
 * 每关先用 4 根弦、每弦 3 个音完成 12 音上行，再从最高音重新点击并沿
 * 原指型反向弹回起点，共 24 个音。完成一关后，整套指型沿 C 大调音阶
 * 向高把位移动一个音级：
 * E → F → G → A → B → C。
 * 12 品指板内能完整容纳这 6 套；再从 D 起会用到 13 品，因此不生成残缺关卡。
 */

import { FRET_COUNT, STRINGS, fullNoteName, midiAt, noteName } from './music.js'

export const C_MAJOR_NOTES = Object.freeze(['C', 'D', 'E', 'F', 'G', 'A', 'B'])

const C_MAJOR_SET = new Set(C_MAJOR_NOTES)
const NOTES_PER_STRING = 3
const PATTERN_STARTS = ['E', 'F', 'G', 'A', 'B', 'C']

export const ASCENDING_NOTE_COUNT = STRINGS.length * NOTES_PER_STRING

function isCMajorMidi(midi) {
  return C_MAJOR_SET.has(noteName(midi))
}

/**
 * 返回某根弦从第 degreeShift 个 C 大调音开始的 3 个连续音阶音。
 */
function notesOnString(stringIdx, degreeShift) {
  const scalePositions = []

  for (let fret = 0; fret <= FRET_COUNT; fret += 1) {
    const midi = midiAt(stringIdx, fret)
    if (!isCMajorMidi(midi)) continue
    scalePositions.push({
      stringIdx,
      fret,
      midi,
      note: noteName(midi),
      fullName: fullNoteName(midi),
    })
  }

  return scalePositions.slice(degreeShift, degreeShift + NOTES_PER_STRING)
}

/**
 * 生成一套 C 大调三音一弦指型。
 * @param {{degreeShift?: number}} config 从各弦空弦音起上移的音级数
 */
export function buildLevelPath({ degreeShift = 0 } = {}) {
  if (!Number.isInteger(degreeShift) || degreeShift < 0) return []

  const ascendingPath = []
  for (let stringIdx = 0; stringIdx < STRINGS.length; stringIdx += 1) {
    const row = notesOnString(stringIdx, degreeShift)
    if (row.length !== NOTES_PER_STRING) return []
    ascendingPath.push(...row)
  }

  // 换弦后也必须继续上行；一旦规则或调弦改变，宁可拒绝生成残缺关卡。
  if (ascendingPath.some(
    (position, index) => index > 0 && position.midi <= ascendingPath[index - 1].midi,
  )) {
    return []
  }

  // 进入回程后从最高音重新弹一次，再原路返回到起点。
  const path = [...ascendingPath, ...ascendingPath.slice().reverse()]
  return path.map((position, index) => ({
    ...position,
    id: `${index}-${position.stringIdx}-${position.fret}`,
  }))
}

/**
 * 返回当前阶段已经弹对、需要显示为绿色的音位。
 * 切入回程时清空全部上行轨迹；最高音也必须在回程中重新点击，
 * 点击正确后才重新显示为绿色。
 */
export function getPlayedPositionKeys(
  path,
  cursor,
  isReturning = cursor >= ASCENDING_NOTE_COUNT,
) {
  const phaseStart = isReturning ? ASCENDING_NOTE_COUNT : 0
  const played = new Set()

  for (let index = phaseStart; index < cursor && index < path.length; index += 1) {
    const position = path[index]
    played.add(`${position.stringIdx}:${position.fret}`)
  }
  return played
}

const LEVEL_DEFS = PATTERN_STARTS.map((startNote, degreeShift) => ({
  name: `C 大调 · ${startNote} 起`,
  desc: `4 弦从 ${startNote} 开始，每根弦连续弹 3 个 C 大调音；上行到 1 弦后原路反向弹回起点才通关。下一关整套下移到下一个音。`,
  startNote,
  degreeShift,
  direction: 'asc',
  strategy: 'perString3',
}))

/** 完整关卡列表。 */
export const LEVELS = LEVEL_DEFS.map((def, index) => {
  const path = buildLevelPath({ degreeShift: def.degreeShift })
  const expectedLength = ASCENDING_NOTE_COUNT * 2
  if (path.length !== expectedLength) {
    throw new Error(`无法在 0-${FRET_COUNT} 品内生成完整关卡：${def.name}`)
  }

  const frets = path.map((position) => position.fret)
  return {
    id: index + 1,
    index,
    ...def,
    scale: 'cMajor',
    scaleName: 'C 大调',
    stringRange: [0, STRINGS.length - 1],
    fretRange: [Math.min(...frets), Math.max(...frets)],
    path,
    total: path.length,
    noteSequence: path.map((position) => position.note).join(' → '),
  }
})

export function getLevel(id) {
  return LEVELS.find((level) => level.id === id) ?? LEVELS[0]
}

export function directionLabel(direction) {
  return direction === 'asc' ? '上行' : direction
}

export function strategyLabel(strategy) {
  return strategy === 'perString3' ? '每弦 3 音' : strategy
}
