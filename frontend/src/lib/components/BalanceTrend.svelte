<script lang="ts">
	import { untrack } from 'svelte';
	import { reportsApi } from '$lib/apiClient';
	import { trendGeometry, trendIndex } from '$lib/utils/balanceTrend';
	import { formatDate, formatHmSigned } from '$lib/utils/formatters';
	import { t } from '$lib/i18n';

	/**
	 * The overtime balance like a bank account: how it got where it is, the last twelve weeks up to yesterday. No
	 * forecast. Hover, touch or the arrow keys read out a day. Renders nothing where the balance is not visible.
	 */
	let { orgSlug, userId, version = 0 }: { orgSlug: string; userId: number; /** Changes when the balance may have changed. */ version?: unknown } = $props();

	const HEIGHT = 150;
	const uid = $props.id();
	let points = $state<{ date: string; minutes: number }[]>([]);
	let width = $state(600);
	let active = $state<number | null>(null);

	$effect(() => {
		void version;
		const [slug, id] = [orgSlug, userId];
		untrack(() => load(slug, id));
	});

	async function load(slug: string, id: number) {
		try {
			const { data } = await reportsApi.apiV1OrganizationsSlugMembersMemberIdBalanceHistoryGet(slug, id);
			if (slug === orgSlug && id === userId) points = data.map((p) => ({ date: p.date!, minutes: Math.round((p.balanceHours ?? 0) * 60) }));
		} catch {
			points = []; // 403: not visible to the caller; the calendar stands on its own
		}
	}

	const last = $derived(points.length - 1);
	const shown = $derived(points[active ?? last]);
	const g = $derived(trendGeometry(points.map((p) => p.minutes), width, HEIGHT));
	const at = $derived(g.points[active ?? last]);
	const day = (date: string) => formatDate(date, { day: 'numeric', month: 'short' });
	/** One value per week for screen readers. */
	const weekly = $derived(points.filter((_, i) => (last - i) % 7 === 0));

	function point(e: PointerEvent & { currentTarget: SVGSVGElement }) {
		active = trendIndex(e.clientX - e.currentTarget.getBoundingClientRect().left, points.length, width);
	}

	function key(e: KeyboardEvent) {
		const from = active ?? last;
		const next = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: last }[e.key];
		if (next === undefined) return;
		e.preventDefault();
		active = Math.min(last, Math.max(0, next));
	}
</script>

{#if points.length > 1}
	<section class="mt-11" aria-labelledby="{uid}-title" data-testid="balance-trend">
		<div class="mb-2 flex items-start justify-between gap-4">
			<h2 id="{uid}-title" class="m-0 text-2xl font-semibold">{t('calendar.trend.title')}</h2>
			<p class="m-0 text-right" id="{uid}-read" aria-live={active === null ? 'off' : 'polite'}>
				<span class="font-display block text-2xl font-semibold leading-tight {shown.minutes < 0 ? 'text-error' : ''}" data-testid="balance-value">{formatHmSigned(shown.minutes)}</span>
				<span class="text-sm text-base-content/70">{active === null || active === last ? t('calendar.trend.yesterday') : formatDate(shown.date, { weekday: 'short', day: 'numeric', month: 'long' })}</span>
			</p>
		</div>
		<div bind:clientWidth={width}>
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (arrow keys read out the days; the live figure above speaks them) -->
			<svg
				{width} height={HEIGHT} viewBox="0 0 {width} {HEIGHT}" class="block touch-pan-y rounded-field text-primary focus-visible:outline-2 focus-visible:outline-primary"
				role="img" aria-label={t('calendar.trend.label', { value: formatHmSigned(points[last].minutes) })} aria-describedby="{uid}-list" tabindex="0"
				onpointermove={point} onpointerdown={point} onpointerleave={() => (active = null)} onblur={() => (active = null)} onkeydown={key}
			>
				<path d={g.area} fill="currentColor" opacity="0.13" />
				<line x1="0" x2={width} y1={g.zero} y2={g.zero} class="stroke-base-content/35" stroke-width="1" />
				<path d={g.line} fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />
				{#if active !== null}<line x1={at.x} x2={at.x} y1="0" y2={HEIGHT} class="stroke-base-content/35" stroke-width="1" />{/if}
				<circle cx={at.x} cy={at.y} r="5.5" fill="currentColor" stroke="var(--color-bg)" stroke-width="2" />
			</svg>
		</div>
		<div class="mt-1 flex justify-between text-sm text-base-content/70" aria-hidden="true">
			<span>{day(points[0].date)}</span>
			{#if points.length > 20}<span>{day(points[Math.floor(last / 2)].date)}</span>{/if}
			<span>{t('calendar.trend.end')}</span>
		</div>
		<ul id="{uid}-list" class="sr-only">
			{#each weekly as p (p.date)}<li>{day(p.date)}: {formatHmSigned(p.minutes)}</li>{/each}
		</ul>
	</section>
{/if}
