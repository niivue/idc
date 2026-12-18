import type { ColorMap } from '@niivue/niivue'

export type Segment = {
  LabelValue: number
  SegmentLabel: string
  RGB?: [number, number, number] // absent when the SEG states no RecommendedDisplayCIELabValue
}

// Golden-angle hues: distinct colours for segments without a recommended display colour.
const fallbackRGB = (i: number): [number, number, number] => {
  const h = (i * 137.508) % 360
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    return Math.round(255 * (0.55 - 0.45 * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  }
  return [f(0), f(8), f(4)]
}

/** Label colormap keeping the SEG's own names and colours. */
export function segColormap(segs: Segment[]): ColorMap {
  const rgb = segs.map((s, i) => s.RGB ?? fallbackRGB(i))
  return {
    R: [0, ...rgb.map((c) => c[0])],
    G: [0, ...rgb.map((c) => c[1])],
    B: [0, ...rgb.map((c) => c[2])],
    A: [0, ...segs.map(() => 255)],
    I: [0, ...segs.map((s) => s.LabelValue)],
    labels: ['', ...segs.map((s) => s.SegmentLabel)],
  }
}
