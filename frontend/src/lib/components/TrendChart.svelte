<script module lang="ts">
	export interface TrendSeries {
		name: string;
		/** null = no value: a gap, never a zero. */
		values: (number | null)[];
		/** The main series wears the accent colour, a context series a neutral grey. */
		context?: boolean;
	}
</script>

<script lang="ts">
	import { axisTicks, labelIndexes, lineSegments } from '$lib/utils/charts';
	import { t } from '$lib/i18n';

	/**
	 * A small trend chart with one axis from 0: columns, or lines (up to two series). Hover, touch or the arrow keys
	 * read out a point; "Als Tabelle" holds every value, so nothing depends on the pointer or on colour.
	 */
	interface Props {
		title: string;
		kind: 'columns' | 'lines';
		/** Long label per point (readout and table). */
		labels: string[];
		/** Short label per point (axis). */
		shortLabels: string[];
		series: TrendSeries[];
		format: (value: number) => string;
		/** What a missing value means at this point. */
		missing?: (index: number) => string;
		testid?: string;
	}
	let { title, kind, labels, shortLabels, series, format, missing = () => '–', testid }: Props = $props();

	const HEIGHT = 180;
	const TOP = 10;
	const BOTTOM = 22;
	const LEFT = 52;
	const uid = $props.id();

	let width = $state(600);
	let active = $state<number | null>(null);

	const right = $derived(series.length > 1 ? 40 : 18);
	const plot = $derived(Math.max(40, width - LEFT - right));
	const ticks = $derived(axisTicks(Math.max(0, ...series.flatMap((s) => s.values.map((v) => v ?? 0)))));
	const band = $derived(plot / Math.max(1, labels.length));
	const x = (i: number) => LEFT + band * (i + 0.5);
	const y = (v: number) => TOP + (HEIGHT - TOP - BOTTOM) * (1 - v / ticks[ticks.length - 1]);
	const axisLabels = $derived(labelIndexes(labels.length, plot, 52));
	const column = $derived(Math.max(1, Math.min(24, band - 2)));

	/** 4 px rounded top, square on the baseline. */
	function columnPath(i: number, v: number) {
		const left = x(i) - column / 2;
		const top = y(v);
		const base = y(0);
		const r = Math.min(4, column / 2, base - top);
		return `M${left},${base}V${top + r}Q${left},${top} ${left + r},${top}H${left + column - r}Q${left + column},${top} ${left + column},${top + r}V${base}Z`;
	}

	const colour = (s: TrendSeries) => (s.context ? 'text-base-content/55' : 'text-primary');

	/** The names at the line ends, only while they are far enough apart to read. */
	const endLabels = $derived.by(() => {
		if (kind !== 'lines' || series.length < 2) return [];
		const ends = series.map((s) => {
			const i = s.values.findLastIndex((v) => v != null);
			return { name: s.name, i, y: i < 0 ? 0 : y(s.values[i]!) };
		});
		return ends.every((e) => e.i === labels.length - 1) && Math.abs(ends[0].y - ends[1].y) >= 14 ? ends : [];
	});

	function valueText(s: TrendSeries, i: number) {
		const v = s.values[i];
		return v == null ? missing(i) : format(v);
	}

	function point(e: PointerEvent & { currentTarget: SVGSVGElement }) {
		const i = Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - LEFT) / band);
		active = Math.min(labels.length - 1, Math.max(0, i));
	}

	function key(e: KeyboardEvent) {
		const last = labels.length - 1;
		const from = active ?? last;
		const next = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: last }[e.key];
		if (next === undefined) return;
		e.preventDefault();
		active = Math.min(last, Math.max(0, next));
	}
</script>

<figure class="m-0 min-w-0" data-testid={testid}>
	<figcaption class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
		<span class="text-sm font-semibold" id="{uid}-title">{title}</span>
		{#if series.length > 1}
			<span class="flex gap-3 text-xs text-base-content/70">
				{#each series as s (s.name)}
					<span class="inline-flex items-center gap-1.5"><span class="h-0.5 w-4 rounded bg-current {colour(s)}" aria-hidden="true"></span>{s.name}</span>
				{/each}
			</span>
		{/if}
	</figcaption>

	<div class="relative mt-2" bind:clientWidth={width}>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (arrow keys read out the points; the live text below speaks them) -->
		<svg
			{width} height={HEIGHT} viewBox="0 0 {width} {HEIGHT}" class="block touch-pan-y rounded focus-visible:outline-2 focus-visible:outline-primary"
			role="img" aria-labelledby="{uid}-title" aria-describedby="{uid}-read" tabindex="0"
			onpointermove={point} onpointerdown={point} onpointerleave={() => (active = null)}
			onfocus={(e) => { if (e.currentTarget.matches(':focus-visible')) active = labels.length - 1; }} onblur={() => (active = null)} onkeydown={key}
		>
			{#each ticks as tick (tick)}
				<line x1={LEFT} x2={LEFT + plot} y1={y(tick)} y2={y(tick)} class="stroke-base-300" stroke-width="1" />
				<text x={LEFT - 8} y={y(tick)} dy="0.32em" text-anchor="end" class="fill-base-content/70 text-[11px] tabular-nums">{format(tick)}</text>
			{/each}
			{#each axisLabels as i (i)}
				<text x={x(i)} y={HEIGHT - 6} text-anchor="middle" class="fill-base-content/70 text-[11px] tabular-nums">{shortLabels[i]}</text>
			{/each}

			{#if kind === 'columns'}
				{#each series[0].values as v, i (i)}
					{#if v}<path d={columnPath(i, v)} class="fill-primary" opacity={active === null || active === i ? 1 : 0.55} />{/if}
				{/each}
			{:else}
				{#if active !== null}<line x1={x(active)} x2={x(active)} y1={TOP} y2={y(0)} class="stroke-base-content/40" stroke-width="1" />{/if}
				{#each [...series].reverse() as s (s.name)}
					<g class={colour(s)}>
						{#each lineSegments(s.values) as segment (segment[0])}
							{#if segment.length === 1}
								<circle cx={x(segment[0])} cy={y(s.values[segment[0]]!)} r="3" fill="currentColor" />
							{:else}
								<polyline points={segment.map((i) => `${x(i)},${y(s.values[i]!)}`).join(' ')} fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
							{/if}
						{/each}
						{#if active !== null && s.values[active] != null}
							<circle cx={x(active)} cy={y(s.values[active]!)} r="5" fill="currentColor" class="stroke-base-100" stroke-width="2" />
						{/if}
					</g>
				{/each}
				{#each endLabels as end (end.name)}
					<text x={x(end.i) + 8} y={end.y} dy="0.32em" class="fill-base-content/80 text-[11px] font-medium">{end.name}</text>
				{/each}
			{/if}
		</svg>

		{#if active !== null}
			<div
				class="pointer-events-none absolute top-0 z-10 w-max max-w-56 rounded-field border border-base-300 bg-base-100 px-2.5 py-1.5 text-xs shadow-lg"
				style={x(active) > width / 2 ? `right: ${width - x(active) + 12}px` : `left: ${x(active) + 12}px`}
				aria-hidden="true"
			>
				<div class="text-base-content/70">{labels[active]}</div>
				{#each series as s (s.name)}
					<div class="flex items-center gap-1.5">
						{#if series.length > 1}<span class="h-0.5 w-3 rounded bg-current {colour(s)}"></span>{/if}
						<strong class="tabular-nums">{valueText(s, active)}</strong>{#if series.length > 1}<span class="text-base-content/70">{s.name}</span>{/if}
					</div>
				{/each}
			</div>
		{/if}
		<p id="{uid}-read" class="sr-only" aria-live="polite">
			{active === null ? t('operations.chart.hint') : `${labels[active]}: ${series.map((s) => `${s.name} ${valueText(s, active!)}`).join(', ')}`}
		</p>
	</div>

	<details class="mt-1 text-sm">
		<summary class="w-fit cursor-pointer py-3.5 text-xs text-base-content/70 hover:text-base-content">{t('operations.chart.table')}</summary>
		<div class="max-h-72 overflow-auto">
			<table class="table table-sm w-full">
				<thead>
					<tr><th>{t('operations.chart.time')}</th>{#each series as s (s.name)}<th class="text-right">{s.name}</th>{/each}</tr>
				</thead>
				<tbody>
					{#each labels as label, i (i)}
						<tr><td>{label}</td>{#each series as s (s.name)}<td class="text-right tabular-nums">{valueText(s, i)}</td>{/each}</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</details>
</figure>
