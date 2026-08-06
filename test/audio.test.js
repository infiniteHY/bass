import test from 'node:test'
import assert from 'node:assert/strict'

import { generatePluckedBassSamples } from '../src/core/audio.js'

function rms(samples) {
  const energy = samples.reduce((sum, value) => sum + value * value, 0)
  return Math.sqrt(energy / samples.length)
}

test('物理拨弦模型按指定采样率和时长生成安全波形', () => {
  const samples = generatePluckedBassSamples(41.2, 48000, 1.35, 42)
  assert.equal(samples.length, Math.ceil(48000 * 1.35))
  assert.ok(samples.every((value) => Number.isFinite(value) && Math.abs(value) <= 1))
})

test('贝斯拨弦波形会自然衰减', () => {
  const samples = generatePluckedBassSamples(55, 48000, 1.35, 7)
  const windowSize = 4800
  assert.ok(rms(samples.slice(-windowSize)) < rms(samples.slice(0, windowSize)) * 0.5)
})

test('无效音频参数不会生成波形', () => {
  assert.equal(generatePluckedBassSamples(0, 48000).length, 0)
  assert.equal(generatePluckedBassSamples(55, 1000).length, 0)
  assert.equal(generatePluckedBassSamples(55, 48000, -1).length, 0)
})
