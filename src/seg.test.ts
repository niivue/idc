import { expect, test } from 'bun:test'
import type { ColorMap } from '@niivue/niivue'
import { segColormaps } from './seg'

// Codex round 13: a segment without a type code matched the table's background row ('' code, alpha 0) and vanished in Render.
test('a segment without a type code takes the default material, not the background row', () => {
  const table = { R: [0, 1], G: [0, 1], B: [0, 1], A: [0, 50], I: [0, 1], codes: ['', 'SCT:78961009'] } as ColorMap
  const sct = (v: string) => ({ CodeValue: v, CodingSchemeDesignator: 'SCT' })
  const { cinematic, matched } = segColormaps(
    [
      { LabelValue: 1, SegmentLabel: 'Liver' },
      { LabelValue: 2, SegmentLabel: 'Spleen', SegmentedPropertyTypeCode: sct('78961009') },
    ],
    table,
  )
  expect(matched).toBe(1)
  expect(cinematic.A).toEqual([0, 220, 50])
})
