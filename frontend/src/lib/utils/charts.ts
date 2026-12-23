/** Pure helpers of `TrendChart.svelte`. */

/** Round axis values from 0 to at least `max` (about `count` steps); whole numbers unless `max` is below 1. */
export function axisTicks(max: number, count = 4): number[] {
	if (!(max > 0)) return [0, 1];
	const rough = max / count;
	const power = 10 ** Math.floor(Math.log10(rough));
	let step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough * 0.999)!;
	if (max >= 1 && step < 1) step = 1;
	else if (step === 2.5) step = 5;
	const ticks = [0];
	while (ticks[ticks.length - 1] < max * 0.999) ticks.push(Number((ticks.length * step).toPrecision(6)));
	return ticks;
}

/** The indexes whose label fits below the plot: evenly spaced, always including the last point. */
export function labelIndexes(points: number, width: number, labelWidth: number): number[] {
	if (points === 0) return [];
	const step = Math.max(1, Math.ceil(points / Math.max(1, Math.floor(width / labelWidth))));
	const out: number[] = [];
	for (let i = points - 1; i >= 0; i -= step) out.unshift(i);
	return out;
}

/** Line segments between gaps: a point without a value interrupts the line instead of drawing a zero. */
export function lineSegments(values: (number | null)[]): number[][] {
	const segments: number[][] = [];
	values.forEach((v, i) => {
		if (v == null) return;
		if (i > 0 && values[i - 1] != null) segments[segments.length - 1].push(i);
		else segments.push([i]);
	});
	return segments;
}
