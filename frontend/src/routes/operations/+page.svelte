<script lang="ts">
	import UnfoldLine from '$lib/components/UnfoldLine.svelte';
	import { untrack } from 'svelte';
	import { operationsApi } from '$lib/apiClient';
	import type { EndpointResponseTimes, ResponseTimesResponse } from '$lib/api';
	import { extractErrorMessage } from '$lib/utils/errorHandler';
	import { formatDate, formatNumber } from '$lib/utils/formatters';
	import { formatMs, formatRate, serverErrorRate, sortEndpoints, RESPONSE_PERIODS, type EndpointSort } from '$lib/utils/operations';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import PeriodPicker from '$lib/components/PeriodPicker.svelte';
	import Skeleton from '$lib/components/Skeleton.svelte';
	import StatTile from '$lib/components/StatTile.svelte';
	import TrendChart from '$lib/components/TrendChart.svelte';
	import { t, tp } from '$lib/i18n';

	/** Response times of the whole server, for the operators listed in the server configuration (docs/ANALYTICS.md). */
	const SORTS: EndpointSort[] = ['p95', 'requests', 'serverErrors', 'sqlPerRequest'];

	let days = $state(1);
	let only = $state<{ method: string; route: string } | null>(null);
	let sort = $state<EndpointSort>('p95');
	let search = $state('');

	let data = $state<ResponseTimesResponse | null>(null);
	let loading = $state(false);
	let error = $state('');
	let request = 0;

	$effect(() => {
		void [days, only];
		untrack(load);
	});

	async function load() {
		const mine = ++request;
		loading = true;
		error = '';
		try {
			const res = await operationsApi.apiV1OperationsResponseTimesGet(days, only?.method, only?.route);
			if (mine === request) data = res.data;
		} catch (err) {
			if (mine === request) error = extractErrorMessage(err, t('operations.loadFailed'));
		} finally {
			if (mine === request) loading = false;
		}
	}

	const hourly = $derived(data?.interval === 'hour');
	const points = $derived(data?.points ?? []);
	const total = $derived(data?.total ?? null);
	// Hours in the reader's own time; days are the server's (Europe/Berlin)
	const labels = $derived(points.map((p) => hourly
		? formatDate(p.start!, { weekday: 'short', hour: '2-digit', minute: '2-digit' })
		: formatDate(p.start!, { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'Europe/Berlin' })));
	const shortLabels = $derived(points.map((p) => hourly
		? formatDate(p.start!, { hour: '2-digit', minute: '2-digit' }).slice(-5)
		: formatDate(p.start!, { day: '2-digit', month: '2-digit', timeZone: 'Europe/Berlin' })));
	const endpoints = $derived(sortEndpoints(data?.endpoints ?? [], sort, search));

	const count = (n: number | undefined) => formatNumber(n ?? 0);
	const name = (e: { method?: string | null; route?: string | null }) => (e.method === '*' ? t('operations.endpoints.unknown') : `${e.method} ${e.route}`);
	const isOnly = (e: EndpointResponseTimes) => only?.method === e.method && only?.route === e.route;

	function toggle(e: EndpointResponseTimes) {
		only = isOnly(e) ? null : { method: e.method!, route: e.route! };
	}

	const slowest = $derived([...(data?.endpoints ?? [])].sort((a, b) => (b.p95 ?? 0) - (a.p95 ?? 0))[0]);
</script>

<svelte:head><title>{t('operations.title')}</title></svelte:head>

<div class="mx-auto max-w-3xl pb-6">
<h1 class="m-0 text-2xl font-bold">{t('operations.title')}</h1>
<p class="mt-1 text-sm text-base-content/70">{t('operations.intro')}</p>

<div class="mt-4 flex flex-wrap items-center gap-3">
	<PeriodPicker periods={RESPONSE_PERIODS} value={days} onselect={(d) => (days = d)} />
	{#if only}
		<span class="flex min-w-0 flex-wrap items-center gap-2 text-sm" data-testid="only-endpoint">
			<span class="min-w-0 [overflow-wrap:anywhere]">{t('operations.endpoints.only', { name: name(only) })}</span>
			<button type="button" class="btn btn-ghost btn-sm" onclick={() => (only = null)}>{t('operations.endpoints.all')}</button>
		</span>
	{/if}
	{#if loading && data}<span class="loading loading-spinner loading-sm" aria-label={t('common.loading')}></span>{/if}
</div>

{#if error}
	<div class="alert alert-error mt-4 text-sm" role="alert">{error}</div>
{:else if !data}
	<div class="mt-4"><Skeleton lines={3} /></div>
{:else}
	{#if !data.recording}<div class="alert alert-warning mt-4 text-sm" role="status">{t('operations.notRecording')}</div>{/if}
	{#if (data.endpoints ?? []).length === 0}
		<div class="mt-4"><EmptyState text={t('operations.empty')} /></div>
	{:else}
		<!-- A reload keeps the last figures, dimmed -->
		<div class="mt-7 flex flex-col gap-10 transition-opacity" class:opacity-60={loading} aria-busy={loading}>
			<div class="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4" data-testid="response-figures">
				<StatTile label={t('operations.figures.requests')} value={count(total?.requests)} hint={t('operations.figures.clientErrors', { count: count(total?.clientErrors) })} />
				<StatTile label={t('operations.figures.errorRate')} value={formatRate(serverErrorRate(total))} hint={tp('operations.figures.errors', total?.serverErrors ?? 0)} />
				<StatTile label={t('operations.figures.p50')} value={formatMs(total?.p50)} hint={t('operations.figures.p50Hint')} />
				<StatTile label={t('operations.figures.p95')} value={formatMs(total?.p95)} hint={t('operations.figures.p95Hint')} />
			</div>

			<div class="grid gap-10">
				<div class="min-w-0"><div>
					<TrendChart title={t('operations.times')} kind="lines" {labels} {shortLabels} format={formatMs} missing={() => t('operations.noRequests')} testid="chart-times"
						series={[{ name: 'p95', values: points.map((p) => p.p95 ?? null) }, { name: 'p50', values: points.map((p) => p.p50 ?? null), context: true }]} />
				</div></div>
				<div class="min-w-0"><div>
					<TrendChart title={t('operations.figures.requests')} kind="columns" {labels} {shortLabels} format={count} testid="chart-requests"
						series={[{ name: t('operations.figures.requests'), values: points.map((p) => p.requests ?? 0) }]} />
				</div></div>
			</div>

			<div class="line-group mt-0!">
				<UnfoldLine id="endpoints" title={t('operations.endpoints.title')} value={slowest ? t('operations.endpoints.slowest', { name: name(slowest), time: formatMs(slowest.p95) }) : ''}>
				<div class="grid gap-3">
					<p class="m-0 text-sm text-base-content/70">{t('operations.endpoints.hint')}</p>
					<div class="flex flex-wrap items-end gap-3">
						<label class="min-w-0 flex-1 basis-48">
							<span class="label text-sm font-medium text-base-content/80">{t('operations.endpoints.search')}</span>
							<input type="search" class="input input-sm w-full" bind:value={search} />
						</label>
						<label>
							<span class="label text-sm font-medium text-base-content/80">{t('operations.endpoints.sort')}</span>
							<select class="select select-sm" bind:value={sort}>
								{#each SORTS.filter((s) => s !== 'sqlPerRequest' || data?.sqlCounted) as s (s)}<option value={s}>{t(`operations.endpoints.sorts.${s}`)}</option>{/each}
							</select>
						</label>
					</div>
					{#if endpoints.length === 0}
						<EmptyState text={t('operations.endpoints.noMatch')} />
					{:else}
						<div class="overflow-x-auto">
							<table class="table table-sm w-full text-sm" data-testid="endpoints">
								<thead>
									<tr>
										<th>{t('operations.endpoints.name')}</th>
										<th class="text-right">{t('operations.endpoints.p95')}</th>
										<th class="text-right">{t('operations.endpoints.p50')}</th>
										<th class="text-right">{t('operations.endpoints.max')}</th>
										<th class="text-right">{t('operations.endpoints.requests')}</th>
										<th class="text-right">{t('operations.endpoints.errors')}</th>
										{#if data.sqlCounted}<th class="text-right">{t('operations.endpoints.sql')}</th>{/if}
									</tr>
								</thead>
								<tbody>
									{#each endpoints as e (`${e.method} ${e.route}`)}
										<tr class:bg-base-200={isOnly(e)}>
											<td class="min-w-48">
												<button type="button" class="min-h-8 text-left [overflow-wrap:anywhere] hover:underline pointer-coarse:min-h-11" aria-pressed={isOnly(e)} onclick={() => toggle(e)}>{name(e)}</button>
											</td>
											<td class="whitespace-nowrap text-right font-medium tabular-nums">{formatMs(e.p95)}</td>
											<td class="whitespace-nowrap text-right tabular-nums">{formatMs(e.p50)}</td>
											<td class="whitespace-nowrap text-right tabular-nums">{formatMs(e.maxMs)}</td>
											<td class="text-right tabular-nums">{count(e.requests)}</td>
											<td class="text-right tabular-nums">{#if e.serverErrors}<span class="badge badge-error badge-sm">{count(e.serverErrors)}</span>{:else}0{/if}</td>
											{#if data.sqlCounted}<td class="text-right tabular-nums">{formatNumber(e.sqlPerRequest ?? 0, { maximumFractionDigits: 1 })}</td>{/if}
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/if}
				</div>
				</UnfoldLine>
			</div>
		</div>
	{/if}
{/if}
</div>
