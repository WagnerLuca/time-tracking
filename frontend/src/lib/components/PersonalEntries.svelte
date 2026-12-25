<script lang="ts">
	import { untrack } from 'svelte';
	import { timeTrackingApi } from '$lib/apiClient';
	import type { TimeEntryResponse } from '$lib/api';
	import { timer } from '$lib/stores/timer.svelte';
	import { addDays, dateKey } from '$lib/utils/dateHelpers';
	import { createEntryEditor } from '$lib/utils/entryEditor.svelte';
	import { extractErrorMessage } from '$lib/utils/errorHandler';
	import { formatDate } from '$lib/utils/formatters';
	import EntryRow from './EntryRow.svelte';
	import { t } from '$lib/i18n';

	/** The last days of somebody without an organization: no targets, no balance, just their entries. */
	let { version = 0 }: { version?: unknown } = $props();

	let entries = $state<TimeEntryResponse[]>([]);
	let error = $state('');
	const editor = createEntryEditor({ getOrgDetail: () => null, getOrgSlug: () => null, onChanged: load });

	$effect(() => {
		void [version, timer.current?.id];
		untrack(load);
	});
	async function load() {
		try {
			const { data } = await timeTrackingApi.apiV1TimeTrackingGet(undefined, addDays(new Date(), -14).toISOString(), undefined, 100);
			entries = data.items ?? [];
			error = '';
		} catch (err) {
			error = extractErrorMessage(err, t('calendar.loadEntriesFailed'));
		}
	}
	const days = $derived([...Map.groupBy(entries.filter((e) => e.startTime), (e) => dateKey(new Date(e.startTime!)))]);
</script>

{#if error}<div role="alert" class="alert alert-error text-sm">{error}</div>{/if}
{#each days as [day, list] (day)}
	<section class="mb-6">
		<h2 class="m-0 text-lg font-semibold">{formatDate(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
		<ul class="m-0 list-none p-0">{#each list as entry (entry.id)}<EntryRow {entry} {editor} />{/each}</ul>
	</section>
{/each}
