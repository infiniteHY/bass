/**
 * 贝斯指板视图
 *
 * 视觉布局遵循真实 4 弦贝斯：
 * - 最上方为最细的 1 弦（G），最下方为最粗的 4 弦（E），与演奏者低头俯视的视角一致；
 * - 弦的粗细随音高递减而递增；
 * - 品格宽度自左向右递减，模拟真实指板的等比分品；
 * - 3/5/7/9 品单点标记，12 品双点标记。
 */

import { STRINGS, FRET_COUNT, MARKER_FRETS, DOUBLE_MARKER_FRETS } from '../../core/music.js'
import './fretboard.css'

/**
 * 计算各品格的相对宽度。
 * 真实指板依 12 平均律，每品长度按 2^(-n/12) 递减；
 * 此处做适度压缩，避免高把位在小屏上过窄难以点按。
 */
function fretWidths() {
  const raw = []
  for (let f = 1; f <= FRET_COUNT; f += 1) {
    raw.push(Math.pow(2, -(f - 1) / 24))
  }
  return raw
}

const WIDTHS = fretWidths()
const NUT_W = 0.55 // 空弦区相对宽度

export default function Fretboard({
  playedSet,    // 用户已正确完成位置的 key 集合
  wrongAt,      // 刚点错的位置 { stringIdx, fret }（仅提示，不剧透答案）
  startPos,     // 起始键位置 { stringIdx, fret }（仅提示第一个键）
  onPress,      // 点按回调 (stringIdx, fret)
  disabled,
}) {
  const totalW = NUT_W + WIDTHS.reduce((a, b) => a + b, 0)

  return (
    <div className="fb-wrap">
      <div className="fb" style={{ '--total': totalW }}>
        {/* 品位序号 */}
        <div className="fb-nums">
          <div className="fb-num" style={{ flexGrow: NUT_W }}>
            0
          </div>
          {WIDTHS.map((w, i) => (
            <div className="fb-num" key={i} style={{ flexGrow: w }}>
              {i + 1}
            </div>
          ))}
        </div>

        {/* 指板主体 */}
        <div className="fb-board">
          {/* 品格背景与圆点标记 */}
          <div className="fb-cells">
            <div className="fb-cell nut-cell" style={{ flexGrow: NUT_W }} />
            {WIDTHS.map((w, i) => {
              const fret = i + 1
              return (
                <div className="fb-cell" key={fret} style={{ flexGrow: w }}>
                  {MARKER_FRETS.includes(fret) && <i className="marker" />}
                  {DOUBLE_MARKER_FRETS.includes(fret) && (
                    <>
                      <i className="marker double up" />
                      <i className="marker double down" />
                    </>
                  )}
                </div>
              )
            })}
          </div>

          {/* 琴弦与可点按音位。倒序渲染使 1 弦在上、4 弦在下 */}
          {[...STRINGS].map((s, idx) => idx).reverse().map((sIdx) => {
            const s = STRINGS[sIdx]
            return (
              <div className="fb-string-row" key={s.index}>
                {/* 弦越低越粗：sIdx 0 为最粗的 4 弦 E */}
                <div
                  className="fb-string-line"
                  style={{ height: 1.4 + (STRINGS.length - 1 - sIdx) * 1.15 }}
                />
                <div className="fb-frets">
                  {Array.from({ length: FRET_COUNT + 1 }).map((_, fret) => {
                    const key = `${sIdx}:${fret}`
                    const isDone = playedSet?.has(key)
                    const isWrong =
                      wrongAt && wrongAt.stringIdx === sIdx && wrongAt.fret === fret
                    const isStart =
                      startPos && startPos.stringIdx === sIdx && startPos.fret === fret
                    return (
                      <button
                        key={fret}
                        disabled={disabled}
                        className={[
                          'fb-dot',
                          fret === 0 ? 'open' : '',
                          isDone ? 'done' : '',
                          isWrong ? 'wrong' : '',
                          isStart ? 'start' : '',
                        ].join(' ')}
                        style={{ flexGrow: fret === 0 ? NUT_W : WIDTHS[fret - 1] }}
                        onPointerDown={(e) => {
                          e.preventDefault()
                          if (!disabled) onPress?.(sIdx, fret)
                        }}
                        aria-label={`${s.label} 第 ${fret} 品`}
                      >
                        <span className="hit" />
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>

        {/* 弦名（左侧） */}
        <div className="fb-strings-label">
          {[...STRINGS].reverse().map((s) => (
            <div key={s.index} className="fb-slabel">
              <b>{s.name}</b>
              <span>{s.index}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
