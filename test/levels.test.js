import test from 'node:test'
import assert from 'node:assert/strict'

import {
  ASCENDING_NOTE_COUNT,
  C_MAJOR_NOTES,
  LEVELS,
  buildLevelPath,
  getLevel,
  getPlayedPositionKeys,
} from '../src/core/levels.js'
import { FRET_COUNT, STRINGS } from '../src/core/music.js'

const EXPECTED_STARTS = [
  { note: 'E', fret: 0 },
  { note: 'F', fret: 1 },
  { note: 'G', fret: 3 },
  { note: 'A', fret: 5 },
  { note: 'B', fret: 7 },
  { note: 'C', fret: 8 },
]

test('每关上行都是 4 根弦、每弦 3 个 C 大调音', () => {
  const cMajor = new Set(C_MAJOR_NOTES)

  for (const level of LEVELS) {
    const ascendingPath = level.path.slice(0, STRINGS.length * 3)
    assert.equal(level.path.length, STRINGS.length * 3 * 2)

    for (let stringIdx = 0; stringIdx < STRINGS.length; stringIdx += 1) {
      const row = ascendingPath.slice(stringIdx * 3, stringIdx * 3 + 3)
      assert.equal(row.length, 3)
      assert.ok(row.every((position) => position.stringIdx === stringIdx))
      assert.ok(row.every((position) => cMajor.has(position.note)))
    }
  }
})

test('所有关卡的前半程严格上行且全程留在 0-12 品', () => {
  for (const level of LEVELS) {
    assert.ok(level.path.every((position) => position.fret >= 0 && position.fret <= FRET_COUNT))
    const ascendingPath = level.path.slice(0, STRINGS.length * 3)
    for (let index = 1; index < ascendingPath.length; index += 1) {
      assert.ok(ascendingPath[index].midi > ascendingPath[index - 1].midi)
    }
  }
})

test('上行结束后从最高音重新点击，并沿原路径反向弹回起点', () => {
  for (const level of LEVELS) {
    const ascendingPath = level.path.slice(0, STRINGS.length * 3)
    const expectedReturn = ascendingPath.slice().reverse()
    const actualReturn = level.path.slice(STRINGS.length * 3)
    assert.deepEqual(
      actualReturn.map(({ stringIdx, fret }) => ({ stringIdx, fret })),
      expectedReturn.map(({ stringIdx, fret }) => ({ stringIdx, fret })),
    )
    assert.deepEqual(level.path.at(-1).fret, level.path[0].fret)
    assert.deepEqual(level.path.at(-1).stringIdx, level.path[0].stringIdx)
  }
})

test('进入回程时清空颜色，最高音重新点击后才再次出现', () => {
  const path = LEVELS[0].path
  assert.equal(getPlayedPositionKeys(path, ASCENDING_NOTE_COUNT - 1).size, 11)
  const duringTurnaroundPause = getPlayedPositionKeys(path, ASCENDING_NOTE_COUNT, false)
  assert.equal(duringTurnaroundPause.size, ASCENDING_NOTE_COUNT)

  const atReturnStart = getPlayedPositionKeys(path, ASCENDING_NOTE_COUNT, true)
  assert.equal(atReturnStart.size, 0)

  const afterFirstReturnNote = getPlayedPositionKeys(path, ASCENDING_NOTE_COUNT + 1, true)
  assert.deepEqual([...afterFirstReturnNote], [
    `${path[ASCENDING_NOTE_COUNT].stringIdx}:${path[ASCENDING_NOTE_COUNT].fret}`,
  ])
})

test('每一关把起点下移到 C 大调的下一个音', () => {
  assert.equal(LEVELS.length, EXPECTED_STARTS.length)
  assert.deepEqual(
    LEVELS.map((level) => ({ note: level.path[0].note, fret: level.path[0].fret })),
    EXPECTED_STARTS,
  )
})

test('生成器拒绝会超出 12 品的残缺指型', () => {
  assert.deepEqual(buildLevelPath({ degreeShift: 6 }), [])
  assert.deepEqual(buildLevelPath({ degreeShift: -1 }), [])
  assert.equal(getLevel(999), LEVELS[0])
})
