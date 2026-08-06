import test from 'node:test'
import assert from 'node:assert/strict'

import { BPM_MAX, BPM_MIN, defaultAccents, getTimeSignature, metronome } from '../src/core/metronome.js'

test('复合拍按三拍一组设置默认重音', () => {
  assert.deepEqual(defaultAccents('6/8'), [true, false, false, true, false, false])
  assert.deepEqual(defaultAccents('12/8'), [true, false, false, true, false, false, true, false, false, true, false, false])
})

test('节拍器设置会拒绝无效值并限制合法范围', () => {
  metronome.stop()
  metronome.setSignature('4/4')
  metronome.setBpm(90)
  metronome.setVolume(0.9)

  metronome.setBpm(Number.NaN)
  metronome.setVolume(Number.NaN)
  metronome.setSignature('9/9')
  metronome.setTimbre('missing')
  assert.deepEqual(metronome.getState(), {
    bpm: 90,
    signature: '4/4',
    accents: [true, false, false, false],
    timbre: 'bass',
    volume: 0.9,
    isRunning: false,
    currentBeat: 0,
    tick: 0,
  })

  metronome.setBpm(-100)
  assert.equal(metronome.getState().bpm, BPM_MIN)
  metronome.setBpm(999)
  assert.equal(metronome.getState().bpm, BPM_MAX)
  assert.equal(getTimeSignature('missing').id, '4/4')
})
