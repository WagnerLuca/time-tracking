<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { operationsApi } from '$lib/apiClient';
	import type { OrganizationUsageResponse } from '$lib/api';
	import { orgContext } from '$lib/stores/orgContext.svelte';
	import { extractErrorMessage } from '$lib/utils/errorHandler';
	import { formatDate, formatNumber } from '$lib/utils/formatters';
	import { averageActive, USAGE_PERIODS } from '$lib/utils/operations';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import PeriodPicker from '$lib/components/PeriodPicker.svelte';
	import Skeleton from '$lib/components/Skeleton.svelte';
	import StatTile from '$lib/components/StatTile.svelte';
	import TrendChart from '$lib/components/TrendChart.svelte';
	import { t } from '$lib/i18n';

	/** "Nutzung" (docs/ANALYTICS.md): counts per day for the owner, never who did what. */
	const slug = $derived(page.params.slug ?? '');
	const membership = $derived(orgContext.organizations.find((o) => o.slug === slug) ?? null);
	const isOwner = $derived(membership?.role === 'Owner');

	let days = $state(30);
	let data = $state<OrganizationUsageResponse | null>(null);
	let loading = $state(false);
	let error = $state('');
	let request = 0;

	$effect(() => {
		const key = { slug, days, isOwner };
		if (key.slug && key.isOwner) untrack(() => load(key.slug, key.days));
	});

	async function load(s: string, d: number) {
		const mine = ++request;
		if (loadedSlug !== s) data = null;
		loadedSlug = s;
		loading = true;
		error = '';
		try {
			const res = await operationsApi.apiV1OrganizationsSlugUsageGet(s, d);
			if (mine === request) data = res.data;
		} catch (err) {
			if (mine === request) error = extractErrorMessage(err, t('operations.usage.loadFailed'));
		} finally {
			if (mine === request) loading = false;
		}
	}
	let loadedSlug = '';

	const list = $derived(data?.days ?? []);
	const min = $derived(data?.minimumPeople ?? 5);
	const labels = $derived(list.map((d) => formatDate(d.day!, { weekday: 'short', day: '2-digit', month: '2-digit' })));
	const shortLabels = $derived(list.map((d) => formatDate(d.day!, { day: '2-digit', month: '2-digit' })));
	const average = $derived(averageActive(list));
	const sources = $derived(data?.entries
		? ([['app', data.entries.app], ['terminal', data.entries.terminal], ['manual', data.entries.manual], ['import', data.entries.import], ['admin', data.entries.admin]] as const)
			.map(([key, n]) => ({ key, count: n ?? 0 }))
		: []);
	const entryTotal = $derived(sources.reduce((sum, s) => sum + s.count, 0));
	const scans = $derived((['accepted', 'repeated', 'refused'] as const).map((key) => ({ key, count: data?.terminalScans?.[key] ?? 0 })));
	const count = (n: number | undefined) => formatNumber(n ?? 0);
</script>

<svelte:head><title>{t('operations.usage.title')}</title></svelte:head>

<div class="mx-auto max-w-5xl py-4 sm:px-6">
	<h1 class="m-0 text-2xl font-bold">{t('operations.usage.title')}</h1>
	<p class="mt-1 text-sm text-base-content/70">{t('operations.usage.intro')}</p>

	{#if !isOwner}
		{#if membership}<div class="alert alert-error mt-4 text-sm" role="alert">{t('operations.usage.ownerOnly')}</div>{/if}
	{:else if data?.withheld}
		<div class="mt-4"><EmptyState text={t('operations.usage.withheld', { min })} /></div>
	{:else}
		<div class="mt-4 flex items-center gap-3">
			<PeriodPicker periods={USAGE_PERIODS} value={days} onselect={(d) => (days = d)} />
			{#if loading && data}<span class="loading loading-spinner loading-sm" aria-label={t('common.loading')}></span>{/if}
		</div>
		{#if error}
			<div class="alert alert-error mt-4 text-sm" role="alert">{error}</div>
		{:else if !data}
			<div class="mt-4"><Skeleton lines={3} /></div>
		{:else}
			<div class="mt-4 flex flex-col gap-4 transition-opacity" class:opacity-60={loading} aria-busy={loading}>
				<div class="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="usage-figures">
					<StatTile label={t('operations.usage.activeAverage')} value={average == null ? '–' : formatNumber(average, { maximumFractionDigits: 1 })} hint={t('operations.usage.activeHint', { count: data.members ?? 0 })} />
					<StatTile label={t('operations.usage.requests')} value={count(data.requests)} />
					<StatTile label={t('operations.usage.exports')} value={count(data.exports)} hint={t('operations.usage.exportsHint')} />
					<StatTile label={t('operations.usage.push')} value={data.pushMembers == null ? (data.recordedSince ? t('operations.usage.tooFewShort', { min }) : '–') : count(data.pushMembers)} hint={t('operations.usage.pushHint')} />
				</div>

				<div class="grid gap-4 lg:grid-cols-2">
					<div class="card min-w-0 border border-base-300 bg-base-100"><div class="card-body p-4">
						<TrendChart title={t('operations.usage.activeAverage')} kind="columns" {labels} {shortLabels} format={count} testid="chart-active"
							missing={(i) => (list[i].recorded ? t('operations.usage.tooFew', { min }) : t('operations.usage.notRecorded'))}
							series={[{ name: t('operations.usage.active'), values: list.map((d) => d.activeMembers ?? null) }]} />
					</div></div>
					<div class="card min-w-0 border border-base-300 bg-base-100"><div class="card-body p-4">
						<TrendChart title={t('operations.usage.entries')} kind="columns" {labels} {shortLabels} format={count} testid="chart-entries"
							missing={() => t('operations.usage.tooFew', { min })}
							series={[{ name: t('operations.usage.entries'), values: list.map((d) => d.entries ?? null) }]} />
					</div></div>
				</div>

				<div class="grid items-start gap-4 lg:grid-cols-2">
					<section class="card min-w-0 border border-base-300 bg-base-100" aria-labelledby="sources-title"><div class="card-body gap-3 p-4">
						<h2 id="sources-title" class="m-0 text-sm font-semibold">{t('operations.usage.sources')}</h2>
						{#if entryTotal === 0}
							<p class="m-0 text-sm text-base-content/70">{t('operations.usage.noEntries')}</p>
						{:else}
							<ul class="m-0 flex list-none flex-col gap-3 p-0 text-sm" data-testid="usage-sources">
								{#each sources as s (s.key)}
									<li>
										<div class="flex justify-between gap-3"><span>{t(`operations.usage.source.${s.key}`)}</span><span class="tabular-nums">{count(s.count)} <span class="text-base-content/70">({formatNumber(s.count / entryTotal, { style: 'percent', maximumFractionDigits: 0 })})</span></span></div>
										<div class="mt-1 h-2" aria-hidden="true"><div class="h-full rounded-r bg-primary" style="width: {(s.count / entryTotal) * 100}%"></div></div>
									</li>
								{/each}
							</ul>
						{/if}
					</div></section>
					<section class="card min-w-0 border border-base-300 bg-base-100" aria-labelledby="scans-title"><div class="card-body gap-3 p-4">
						<h2 id="scans-title" class="m-0 text-sm font-semibold">{t('operations.usage.terminal')}</h2>
						<dl class="m-0 grid grid-cols-3 gap-3 text-sm">
							{#each scans as s (s.key)}
								<div><dt class="text-base-content/70">{t(`operations.usage.scans.${s.key}`)}</dt><dd class="m-0 text-xl font-semibold">{count(s.count)}</dd></div>
							{/each}
						</dl>
					</div></section>
				</div>

				<p class="m-0 text-xs text-base-content/70">
					{t('operations.usage.privacy', { min })}
					{data.recordedSince ? t('operations.usage.since', { date: formatDate(data.recordedSince) }) : t('operations.usage.notYet')}
				</p>
			</div>
		{/if}
	{/if}
</div>
