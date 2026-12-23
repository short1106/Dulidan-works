import { describe, expect, it } from 'vitest'
import {
  addShape,
  alignShapes,
  arrange,
  boundsOf,
  createShape,
  duplicateShapes,
  newDrawing,
  parseFile,
  pathFromPoints,
  PAGE_SIZES,
  removeShapes,
  serializeFile,
  simplify,
  updateShapes,
  type Drawing
} from '../src/main/drawing'
import { drawingToSvg, pathData, polygonPoints, shapeNode } from '../src/main/svg'

function sample(): Drawing {
  let d = newDrawing(PAGE_SIZES.find((p) => p.id === 'logo'))
  d = addShape(d, createShape(d, 'rect', { x: 10, y: 20, w: 100, h: 50 }, { radius: 8 }))
  d = addShape(d, createShape(d, 'ellipse', { x: 200, y: 200, w: 80, h: 80 }))
  d = addShape(d, createShape(d, 'text', { x: 50, y: 300, w: 300, h: 120 }, { text: 'Hallo <Welt>\nZeile 2', align: 'center' }))
  return d
}

describe('drawing', () => {
  it('names new shapes with numbers', () => {
    let d = newDrawing()
    d = addShape(d, createShape(d, 'rect', { x: 0, y: 0, w: 1, h: 1 }))
    expect(createShape(d, 'rect', { x: 0, y: 0, w: 1, h: 1 }).name).toBe('Rechteck 2')
    expect(Math.round(d.width)).toBe(794) // A4 at 96 dpi
  })

  it('saves and opens .vertex files without losses', () => {
    const d = sample()
    expect(parseFile(serializeFile(d))).toEqual(d)
    expect(() => parseFile('{"format":"x"}')).toThrow(/keine Vertex/)
    expect(() => parseFile('{"format":"dulidan-vertex","version":9}')).toThrow(/neueren/)
  })

  it('refuses pictures from the internet and broken shapes', () => {
    const text = JSON.stringify({
      format: 'dulidan-vertex',
      version: 1,
      width: 100,
      height: 100,
      background: 'red',
      shapes: [
        { kind: 'image', src: 'https://example.com/a.png' },
        { kind: 'image', src: 'data:image/png;base64,iVBORw0KGgo=' },
        { kind: 'virus' },
        { kind: 'rect', x: 'a', fill: 'url(#x)' }
      ]
    })
    const d = parseFile(text)
    expect(d.background).toBe('#ffffff')
    expect(d.shapes.map((s) => s.kind)).toEqual(['image', 'rect'])
    expect(d.shapes[1]!.x).toBe(0)
    expect(d.shapes[1]!.fill).toBeNull()
  })

  it('duplicates, removes and arranges', () => {
    const d = sample()
    const [rect, ellipse, text] = d.shapes.map((s) => s.id)
    const dup = duplicateShapes(d, [rect!])
    expect(dup.drawing.shapes).toHaveLength(4)
    expect(dup.drawing.shapes[3]!.x).toBe(30)
    expect(removeShapes(d, [ellipse!]).shapes).toHaveLength(2)
    expect(arrange(d, [rect!], 'front').shapes.map((s) => s.id)).toEqual([ellipse, text, rect])
    expect(arrange(d, [text!], 'back').shapes.map((s) => s.id)).toEqual([text, rect, ellipse])
    expect(arrange(d, [rect!], 'forward').shapes.map((s) => s.id)).toEqual([ellipse, rect, text])
    expect(arrange(d, [text!], 'backward').shapes.map((s) => s.id)).toEqual([rect, text, ellipse])
  })

  it('aligns one shape on the page and several with each other', () => {
    const d = sample()
    const [rect, ellipse] = d.shapes.map((s) => s.id)
    const centered = alignShapes(d, [rect!], 'center')
    expect(centered.shapes[0]!.x).toBe((512 - 100) / 2)
    const both = alignShapes(d, [rect!, ellipse!], 'right')
    expect(both.shapes[0]!.x + 100).toBe(280)
    expect(both.shapes[1]!.x + 80).toBe(280)
    const locked = updateShapes(d, [rect!], () => ({ locked: true }))
    expect(alignShapes(locked, [rect!], 'left').shapes[0]!.x).toBe(10)
  })

  it('makes freehand lines small and relative to their box', () => {
    const straight: Array<[number, number]> = Array.from({ length: 50 }, (_, i) => [i, i * 2])
    expect(simplify(straight, 1)).toEqual([[0, 0], [49, 98]])
    const d = newDrawing()
    const path = pathFromPoints(d, [[10, 10], [20, 30], [40, 10], [60, 30]])!
    expect(path).toMatchObject({ x: 10, y: 10, w: 50, h: 20 })
    expect(path.points![0]).toEqual([0, 0])
    expect(path.points![3]).toEqual([1, 1])
    expect(pathData(path)).toMatch(/^M10 10 Q20 30 30 20 Q40 10 50 20 L60 30$/)
    expect(boundsOf(d.shapes)).toBeNull()
  })
})

describe('SVG', () => {
  it('writes a valid SVG file with escaped text', () => {
    const svg = drawingToSvg(sample())
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"')
    expect(svg).toContain('<rect x="0" y="0" width="512" height="512" fill="#ffffff"/>')
    expect(svg).toContain('rx="8"')
    expect(svg).toContain('Hallo &lt;Welt&gt;')
    expect(svg).toContain('text-anchor="middle"')
    expect(svg).toContain('<tspan x="200" dy="1.2em">Zeile 2</tspan>')
  })

  it('draws rotation, opacity, stars and arrows', () => {
    const d = newDrawing()
    const star = createShape(d, 'star', { x: 0, y: 0, w: 100, h: 100 }, { rotation: 45, opacity: 0.5 })
    const node = shapeNode(star)!
    expect(node.tag).toBe('g')
    expect(node.attrs).toEqual({ opacity: 0.5, transform: 'rotate(45 50 50)' })
    expect(polygonPoints(star)).toHaveLength(10)
    expect(polygonPoints(star)[0]).toEqual([50, 0])
    const arrow = shapeNode(createShape(d, 'line', { x: 0, y: 0, w: 100, h: 0 }, { arrow: true }))!
    expect(arrow.children?.map((c) => (typeof c === 'string' ? c : c.tag))).toEqual(['line', 'polygon'])
    expect(shapeNode({ ...star, hidden: true })).toBeNull()
  })
})
