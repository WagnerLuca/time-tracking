<script lang="ts">
	import { t, tp } from '$lib/i18n';

	/** The one filter above the charts of a page: how far to look back. */
	let { periods, value, onselect }: { periods: readonly number[]; value: number; onselect: (days: number) => void } = $props();
</script>

<div class="join" role="group" aria-label={t('operations.period.label')}>
	{#each periods as days (days)}
		<button type="button" class="join-item btn btn-sm {value === days ? 'btn-neutral' : ''}" aria-pressed={value === days} onclick={() => onselect(days)}>
			{days === 1 ? t('operations.period.day') : tp('operations.period.days', days)}
		</button>
	{/each}
</div>
