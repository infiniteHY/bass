/**
 * 关卡生成引擎
 *
 * 核心玩法：按照音名顺序（如 E→F→G→A→B→C→D…），
 * 在贝斯指板上逐个找到对应音名的位置并按下。
 *
 * 每关指定：
 *   - 音阶类型（决定要按的音名序列）
 *   - 起始音名与方向（升序/降序/往返）
 *   - 弦范围与品位范围（限制搜索区域）
 *   - 遍历模式（单弦横走 / 逐弦下移 / 全指板就近 / Z字形）
 *
 * 玩家必须严格按顺序逐个触发每个音符，按错则记误。
 */

import { STRINGS, FRET_COUNT, SCALES, NOTE_NAMES, midiAt, noteName, fullNoteName } from './music.js'

/** 白键自然音名（不含任何升降号），用于"只用自然音、不要升降音"模式 */
const WHITE_KEYS = new Set(['C', 'D', 'E', 'F', 'G', 'A', 'B'])

// ======================== 指板音位图谱 ========================
// 预计算整个 4弦×12品 指板上每个位置的 (stringIdx, fret) → midi → noteName
// 用于快速查找"某个音名在哪些位置出现"

/** 指板完整音位表：每项 { stringIdx, fret, midi, noteName(无八度), fullName(含八度) } */
const FRETBOARD_MAP = []

;(() => {
  for (let s = 0; s < STRINGS.length; s += 1) {
    for (let f = 0; f <= FRET_COUNT; f += 1) {
      const midi = midiAt(s, f)
      FRETBOARD_MAP.push({
        stringIdx: s,
        fret: f,
        midi,
        note: noteName(midi),
        fullName: fullNoteName(midi),
      })
    }
  }
})()

/**
 * 按音名查找指板上所有匹配位置，可限制弦范围与品位范围。
 * @param {string} targetNote 目标音名，如 "E", "F#", "B"
 * @param {{minString?:number, maxString?:number, minFret?:number, maxFret?:number}} range
 * @returns {Array<{stringIdx:number, fret:number, midi:number, note:string}>}
 */
function findPositions(targetNote, range = {}) {
  const {
    minString = 0,
    maxString = STRINGS.length - 1,
    minFret = 0,
    maxFret = FRET_COUNT,
  } = range
  return FRETBOARD_MAP.filter(
    (p) =>
      p.note === targetNote &&
      p.stringIdx >= minString &&
      p.stringIdx <= maxString &&
      p.fret >= minFret &&
      p.fret <= maxFret,
  )
}

// ======================== 音名序列生成 ========================

/**
 * 从起始音名开始，沿半音阶升序/降序排列，只保留属于目标音阶的音名。
 *
 * 为保证能"走满四根弦"，当 fullSweep 为 true 时，会尽量生成足够长的序列：
 * 升序/降序直接生成覆盖完整八度（一个八度即可支撑两弦三音）并视需要重复；
 * roundtrip 则生成 上行至八度顶 + 下行返回起点 的完整闭环。
 *
 * @param {string} startNote 起始音名，如 "E"
 * @param {string} scaleId 音阶 id，如 "major"
 * @param {'asc'|'desc'|'roundtrip'} direction 方向
 * @param {boolean} fullSweep 是否走满四弦（决定序列长度是否足够）
 * @param {boolean} whiteKeysOnly 是否只保留白键自然音（排除任何升降号）
 * @returns {string[]} 音名字符串数组（已按方向排好，不截断）
 */
function buildNoteSequence(startNote, scaleId, direction = 'asc', fullSweep = false, whiteKeysOnly = false) {
  const scale = SCALES[scaleId]
  if (!scale) return []

  const startIdx = NOTE_NAMES.indexOf(startNote)
  if (startIdx === -1) return []

  const scaleSet = new Set(scale.intervals.map((i) => NOTE_NAMES[i]))

  // 判断一个音名是否可纳入：属于音阶且（若开启白键模式）不是升降音
  const accept = (n) => scaleSet.has(n) && (!whiteKeysOnly || WHITE_KEYS.has(n))

  // 沿半音阶取属于音阶的音名，组成一个八度
  const octaveNotes = []
  for (let step = 0; step < 12; step += 1) {
    const idx = (startIdx + step) % 12
    const n = NOTE_NAMES[idx]
    if (accept(n)) octaveNotes.push(n)
  }

  if (direction === 'desc') {
    // 降序：从起始音向下取一个八度
    const desc = []
    for (let step = 0; step < 12; step += 1) {
      const idx = (startIdx - step + 12) % 12
      const n = NOTE_NAMES[idx]
      if (accept(n)) desc.push(n)
    }
    // 若需走满四弦，再补一个八度下行（重复整段，保证衔接处不丢音）
    if (fullSweep) {
      desc.push(...desc)
    }
    return desc
  }

  if (direction === 'roundtrip') {
    // 上行近两个八度（重复整段八度，保证衔接处不丢音），再反向下行返回起点
    const longUp = [...octaveNotes, ...octaveNotes]
    const back = longUp.slice(1, -1).slice().reverse()
    return [...longUp, ...back]
  }

  // asc：若需走满四弦，把八度序列拉长到近两个八度（重复整段，衔接处不丢音）
  if (fullSweep) {
    return [...octaveNotes, ...octaveNotes]
  }
  return octaveNotes
}

// ======================== 位置选择策略 ========================

/**
 * 为序列中的每个音名选择一个最佳指板位置。
 *
 * 策略说明：
 * - 'perString3'：每根弦连续弹 3 个音（同弦横向品位递增），弹完一根弦后
 *                 下一根弦的第一个音接续上一根最后一个音的音高，形成连贯音阶走句。
 *                 这是经典贝斯"一弦三音"音阶练习模式。
 * - 'nearest'   ：就近原则，优先同弦相邻品位，其次最近的其他弦
 * - 'stringWalk'：尽量在同一根弦上横向移动，直到该弦没有下一个音再换弦
 * - 'zPattern'  ：Z 字形遍历，先填满一根弦再换下一根
 *
 * @param {string[]} noteSeq 音名序列
 * @param {object} range 弦与品位范围约束
 * @param {string} strategy 位置选择策略
 * @returns {Array<{stringIdx:number, fret:number, midi:number, note:string}>}
 */
function selectPositions(noteSeq, range, strategy = 'perString3', fullSweep = false) {
  if (noteSeq.length === 0) return []

  switch (strategy) {
    case 'perString3':
      return selectPerString3(noteSeq, range, fullSweep)
    case 'nearest':
      return selectNearest(noteSeq, range)
    case 'stringWalk':
      return selectStringWalk(noteSeq, range)
    case 'zPattern':
      return selectZPattern(noteSeq, range)
    default:
      return selectPerString3(noteSeq, range, fullSweep)
  }
}

/**
 * 每弦三音连续音阶模式（核心玩法）：
 *
 * 强制遍历四根弦，每根弦上取横向连续（品位递增/减）且属于音阶的 3 个音；
 * 下一根弦的第一个音接续上一根弦最后一个音的音高，形成连贯音阶走句。
 *
 * fullSweep（走满四弦）规则：
 *  - 若音名序列用完但还有弦没弹，循环复用音名序列（从开头重新取）；
 *  - 若四弦都弹完但音名序列还有剩余，继续在四弦上循环取音（每弦仍尽量 3 个）。
 * 这样无论音阶长短，都能保证「四根弦都弹完才结束」。
 *
 * @param {string[]} noteSeq 音名序列（已按方向排好）
 * @param {object} range 弦与品位范围
 * @param {boolean} fullSweep 是否必须走满四弦
 * @returns {Array} 指板位置数组
 */
function selectPerString3(noteSeq, range, fullSweep = true) {
  const minS = range.minString ?? 0
  const maxS = range.maxString ?? STRINGS.length - 1
  const stringCount = maxS - minS + 1

  // 预先按弦分组每个音名在该弦上的所有位置（按音高升序）
  const posByString = {}
  for (let s = minS; s <= maxS; s += 1) {
    posByString[s] = {}
    for (const note of noteSeq) {
      const list = findPositions(note, { ...range, minString: s, maxString: s })
      if (list.length > 0) {
        posByString[s][note] = list.slice().sort((a, b) => a.midi - b.midi)
      }
    }
  }

  const path = []
  let noteIdx = 0

  // 第一轮：确保四弦都弹过，每弦尽量 3 音
  for (let s = minS; s <= maxS; s += 1) {
    const usedOnString = new Set()
    let count = 0
    let safety = 0
    while (count < 3 && safety < 24) {
      safety += 1
      if (noteIdx >= noteSeq.length) break // 第一轮不循环，序列用完即停
      const note = noteSeq[noteIdx]
      const candidates = posByString[s][note]
      if (!candidates || candidates.length === 0 || usedOnString.has(note)) {
        noteIdx += 1
        continue
      }
      path.push(candidates[0])
      usedOnString.add(note)
      count += 1
      noteIdx += 1
    }
  }

  // 统计第一轮每弦音数
  const perStringCount = {}
  for (const p of path) {
    perStringCount[p.stringIdx] = (perStringCount[p.stringIdx] || 0) + 1
  }
  const allFull = Object.keys(perStringCount).length >= stringCount &&
    Object.values(perStringCount).every((c) => c >= 3)

  // 第二轮（仅 fullSweep 且第一轮有弦不足 3 音时）：循环复用序列补全
  if (fullSweep && !allFull) {
    for (let s = minS; s <= maxS; s += 1) {
      const usedOnString = new Set(path.filter((p) => p.stringIdx === s).map((p) => p.note))
      let count = perStringCount[s] || 0
      let safety = 0
      while (count < 3 && safety < 24) {
        safety += 1
        if (noteIdx >= noteSeq.length) noteIdx = 0 // 循环复用
        const note = noteSeq[noteIdx]
        const candidates = posByString[s][note]
        if (!candidates || candidates.length === 0 || usedOnString.has(note)) {
          noteIdx += 1
          continue
        }
        path.push(candidates[0])
        usedOnString.add(note)
        count += 1
        noteIdx += 1
      }
    }
  }

  // 合并相邻完全相同的音位（防止同一位置连按两次）
  const dedup = []
  for (const n of path) {
    const prev = dedup[dedup.length - 1]
    if (prev && prev.stringIdx === n.stringIdx && prev.fret === n.fret) continue
    dedup.push(n)
  }
  return dedup
}

/**
 * 就近策略：每次从所有候选位置中选离上一个位置最近的那个。
 * 距离度量 = 弦差 × 品位权重系数 + 品位差（鼓励少换弦、小跨度移动）
 * @param {string[]} noteSeq 音名序列
 * @param {object} range 范围约束
 * @param {number} fromMidi 起始参考音高（用于方向连续性），默认 -1
 */
function selectNearest(noteSeq, range, fromMidi = -1) {
  const path = []
  let prevString = -1
  let prevFret = -1
  let prevM = fromMidi

  for (const note of noteSeq) {
    const candidates = findPositions(note, range)
    if (candidates.length === 0) continue

    if (path.length === 0) {
      // 第一个音：优先低弦低把位（符合贝斯常规手型）
      path.push(candidates[0])
      prevString = candidates[0].stringIdx
      prevFret = candidates[0].fret
      prevM = candidates[0].midi
    } else {
      // 选距离最近的位置（优先同弦、小跨度）
      let best = candidates[0]
      let bestDist = Infinity
      for (const c of candidates) {
        const dist = Math.abs(c.stringIdx - prevString) * 5 + Math.abs(c.fret - prevFret)
        if (dist < bestDist) {
          bestDist = dist
          best = c
        }
      }
      path.push(best)
      prevString = best.stringIdx
      prevFret = best.fret
      prevM = best.midi
    }
  }
  return path
}

/**
 * 单弦横走策略：尽量在同一根弦上连续弹奏，直到该弦上没有下一个音再换弦。
 * 模拟真实贝斯"一把位内横向移动"的练习模式。
 */
function selectStringWalk(noteSeq, range) {
  const path = []
  if (noteSeq.length === 0) return path

  let currentString = range.minString ?? 0
  let idx = 0

  while (idx < noteSeq.length) {
    const note = noteSeq[idx]
    // 在当前弦上找这个音
    const onCurrentString = findPositions(note, {
      ...range,
      minString: currentString,
      maxString: currentString,
    })
    if (onCurrentString.length > 0) {
      path.push(onCurrentString[0])
      idx += 1
    } else {
      // 当前弦找不到，换到下一根弦（如果还有弦的话）
      const nextString = currentString + 1
      const maxS = range.maxString ?? STRINGS.length - 1
      if (nextString > maxS) {
        // 已到最后弦还找不到，回退到第一弦或用就近策略兜底
        const fallback = findPositions(note, range)
        if (fallback.length > 0) {
          path.push(fallback[0])
          currentString = fallback[0].stringIdx
        }
        idx += 1
      } else {
        currentString = nextString
      }
    }
  }
  return path
}

/**
 * Z 字形策略：先在第 4 弦上按顺序找出所有能弹的音，
 * 然后第 3 弦、第 2 弦、第 1 弦，形成"逐行扫描"的效果。
 */
function selectZPattern(noteSeq, range) {
  const path = []
  const minS = range.minString ?? 0
  const maxS = range.maxString ?? STRINGS.length - 1

  // 按弦分组：记录每个音名应该在哪根弦上取
  const byString = {}
  for (let s = minS; s <= maxS; s += 1) {
    byString[s] = []
  }

  // 分配每个音到它首次出现的最粗弦上（已分配过的音跳过）
  const assigned = new Set()
  for (const note of noteSeq) {
    if (assigned.has(note)) continue
    for (let s = minS; s <= maxS; s += 1) {
      const pos = findPositions(note, { ...range, minString: s, maxString: s })
      if (pos.length > 0) {
        byString[s].push(note)
        assigned.add(note)
        break
      }
    }
    // 如果所有弦都找不到（理论上不应发生），跳过
    if (!assigned.has(note)) assigned.add(note)
  }

  // 按弦序拼接路径
  for (let s = minS; s <= maxS; s += 1) {
    for (const note of byString[s]) {
      const pos = findPositions(note, { ...range, minString: s, maxString: s })
      if (pos.length > 0) path.push(pos[0])
    }
  }
  return path
}

// ======================== 关卡路径构建 ========================

/**
 * 生成一关的完整音符路径。
 * @param {object} config 关卡配置
 * @returns {Array<{stringIdx:number, fret:number, midi:number, note:string, id:string}>}
 */
export function buildLevelPath(config) {
  const {
    startNote,
    scale,
    direction,
    fullSweep,
    whiteKeysOnly,
    stringRange,
    fretRange,
    strategy,
  } = config

  // 1. 生成音名序列（fullSweep=true 时序列足够走满四弦）
  const noteSeq = buildNoteSequence(startNote, scale, direction, fullSweep, whiteKeysOnly)

  // 2. 为每个音名选择指板位置
  const range = {
    minString: stringRange?.[0] ?? 0,
    maxString: stringRange?.[1] ?? 3,
    minFret: fretRange?.[0] ?? 0,
    maxFret: fretRange?.[1] ?? FRET_COUNT,
  }
  const rawPath = selectPositions(noteSeq, range, strategy, fullSweep)

  // 3. 合并相邻完全相同的音位（防止同一位置连按两次）
  const path = []
  for (const n of rawPath) {
    const prev = path[path.length - 1]
    if (prev && prev.stringIdx === n.stringIdx && prev.fret === n.fret) continue
    path.push(n)
  }

  // 4. 附带 id 与完整信息
  return path.map((n, i) => ({
    ...n,
    note: n.note, // 只显示音名不带八度，更简洁
    id: `${i}-${n.stringIdx}-${n.fret}`,
  }))
}

// ======================== 关卡定义 ========================

/**
 * 关卡配置说明：
 *   startNote  : 起始音名
 *   scale      : 音阶 id（对应 SCALES 的 key）
 *   direction  : asc=升序 | desc=降序 | roundtrip=往返
 *   fullSweep  : 是否必须走满四根弦（true=四弦都弹完才结束）
 *   stringRange: [最低弦索引, 最高弦索引]，0=E弦, 3=G弦
 *   fretRange  : [最低品, 最高品]
 *   strategy   : 位置选择策略 perString3|nearest|stringWalk|zPattern
 */

const LEVEL_DEFS = [
  // ===== 第 1-3 关：基础音阶（每弦3音连续上行，逐弦下移，走满四弦）=====
  {
    name: 'E 大调上行',
    desc: '每弦连续弹 3 个音阶音（仅白键自然音），从 4 弦起逐弦下行，四弦都弹完才通关',
    startNote: 'E',
    scale: 'major',
    direction: 'asc',
    fullSweep: true,
    whiteKeysOnly: true,
    stringRange: [0, 3],
    fretRange: [0, 12],
    strategy: 'perString3',
  },
  {
    name: '白键下行 · 4弦1品起',
    desc: '从 4 弦 1 品（F）起沿白键自然音下行，每弦 3 音逐弦下移，四弦都弹完才通关',
    startNote: 'F',
    scale: 'major',
    direction: 'desc',
    fullSweep: true,
    whiteKeysOnly: true,
    stringRange: [0, 3],
    fretRange: [0, 12],
    strategy: 'perString3',
  },
  {
    name: 'C 大调往返',
    desc: '每弦 3 音（仅白键自然音）上行至 1 弦后逐弦下行返回起点，四弦都弹完才通关',
    startNote: 'C',
    scale: 'major',
    direction: 'roundtrip',
    fullSweep: true,
    whiteKeysOnly: true,
    stringRange: [0, 3],
    fretRange: [0, 12],
    strategy: 'perString3',
  },

  // ===== 第 4-6 关：五声音阶（每弦3音，流畅走句，走满四弦）=====
  {
    name: 'E 大调五声',
    desc: '每弦 3 音大调五声（仅白键自然音），逐弦下移走满四弦',
    startNote: 'E',
    scale: 'majorPentatonic',
    direction: 'asc',
    fullSweep: true,
    whiteKeysOnly: true,
    stringRange: [0, 3],
    fretRange: [0, 12],
    strategy: 'perString3',
  },
  {
    name: 'E 小调五声',
    desc: '每弦 3 音小调五声（仅白键自然音），逐弦下移走满四弦',
    startNote: 'E',
    scale: 'minorPentatonic',
    direction: 'asc',
    fullSweep: true,
    whiteKeysOnly: true,
    stringRange: [0, 3],
    fretRange: [0, 12],
    strategy: 'perString3',
  },
  {
    name: 'A 布鲁斯音阶',
    desc: '每弦 3 音布鲁斯（仅白键自然音），逐弦下移走满四弦',
    startNote: 'A',
    scale: 'blues',
    direction: 'asc',
    fullSweep: true,
    whiteKeysOnly: true,
    stringRange: [0, 3],
    fretRange: [0, 12],
    strategy: 'perString3',
  },

  // ===== 第 7-8 关：高把位每弦3音（扩展把位范围，走满四弦）=====
  {
    name: 'C 大调高把位',
    desc: '5-12 品把位，每弦 3 音 C 大调（仅白键自然音）上行，走满四弦',
    startNote: 'C',
    scale: 'major',
    direction: 'asc',
    fullSweep: true,
    whiteKeysOnly: true,
    stringRange: [0, 3],
    fretRange: [5, 12],
    strategy: 'perString3',
  },
  {
    name: 'A 大调高把位',
    desc: '5-12 品把位，每弦 3 音 A 大调（仅白键自然音）上行，走满四弦',
    startNote: 'A',
    scale: 'major',
    direction: 'asc',
    fullSweep: true,
    whiteKeysOnly: true,
    stringRange: [0, 3],
    fretRange: [5, 12],
    strategy: 'perString3',
  },

  // ===== 第 9-10 关：全指板（走满四弦）=====
  {
    name: 'G 大调五声 · 全指板',
    desc: '每弦 3 音 G 大调五声（仅白键自然音），覆盖整个指板的连贯音阶走句，走满四弦',
    startNote: 'G',
    scale: 'majorPentatonic',
    direction: 'asc',
    fullSweep: true,
    whiteKeysOnly: true,
    stringRange: [0, 3],
    fretRange: [0, 12],
    strategy: 'perString3',
  },
  {
    name: '白键七声 · B 起',
    desc: '每弦 3 音，沿白键 B C D E F G A 连续上行（覆盖 B 起的七个自然音），走满四弦',
    startNote: 'B',
    scale: 'major',
    direction: 'asc',
    fullSweep: true,
    whiteKeysOnly: true,
    stringRange: [0, 3],
    fretRange: [0, 12],
    strategy: 'perString3',
  },
]

/** 完整关卡列表，附带生成好的路径与元信息 */
export const LEVELS = LEVEL_DEFS.map((def, i) => {
  const config = {
    startNote: def.startNote,
    scale: def.scale,
    direction: def.direction,
    fullSweep: def.fullSweep ?? false,
    whiteKeysOnly: def.whiteKeysOnly ?? false,
    stringRange: def.stringRange,
    fretRange: def.fretRange,
    strategy: def.strategy,
  }
  const path = buildLevelPath(config)

  // 提取本关涉及的所有音名（通关后才揭示，选择界面不剧透）
  const noteSet = [...new Set(path.map((p) => p.note))]

  return {
    id: i + 1,
    index: i,
    ...def,
    ...config,
    scaleName: SCALES[def.scale]?.name ?? '',
    path,
    total: path.length,
    // 音序仅在通关后用于复盘，选择界面不暴露
    noteSequence: noteSet.join(' → '),
  }
})

/** 依据 id 取关卡 */
export function getLevel(id) {
  return LEVELS.find((l) => l.id === id) ?? LEVELS[0]
}

/** 方向的中文描述 */
export function directionLabel(dir) {
  switch (dir) {
    case 'asc': return '上行'
    case 'desc': return '下行'
    case 'roundtrip': return '往返'
    default: return dir
  }
}

/** 策略的中文描述 */
export function strategyLabel(strat) {
  switch (strat) {
    case 'perString3': return '每弦3音'
    case 'nearest': return '就近'
    case 'stringWalk': return '横走'
    case 'zPattern': return 'Z字遍历'
    default: return strat
  }
}
