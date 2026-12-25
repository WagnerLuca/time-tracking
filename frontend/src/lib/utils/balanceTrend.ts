/** Pure geometry of `BalanceTrend.svelte`: a line over time around a zero line (values may be negative). */
export interface TrendGeometry {
	points: { x: number; y: number }[];
	/** y of the zero line. */
	zero: number;
	line: string;
	/** The line closed down (or up) to zero. */
	area: string;
}

const PAD_X = 6;
const PAD_Y = 10;
/** A nearly flat balance is not blown up to the full height: the scale spans at least ±1 h. */
const MIN_SPAN = 60;

export function trendGeometry(values: number[], width: number, height: number): TrendGeometry {
	const max = Math.max(MIN_SPAN, ...values);
	const min = Math.min(-MIN_SPAN, ...values);
	const y = (v: number) => round(PAD_Y + ((max - v) / (max - min)) * (height - 2 * PAD_Y));
	const step = values.length > 1 ? (width - 2 * PAD_X) / (values.length - 1) : 0;
	const points = values.map((v, i) => ({ x: round(PAD_X + i * step), y: y(v) }));
	const zero = y(0);
	const line = points.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join('');
	const area = points.length > 1 ? `${line}L${points[points.length - 1].x},${zero}L${points[0].x},${zero}Z` : '';
	return { points, zero, line, area };
}

const round = (n: number) => Math.round(n * 10) / 10;

/** The point under a pointer at `x` pixels. */
export function trendIndex(x: number, count: number, width: number): number {
	if (count < 2) return 0;
	return Math.min(count - 1, Math.max(0, Math.round(((x - PAD_X) / (width - 2 * PAD_X)) * (count - 1))));
}
