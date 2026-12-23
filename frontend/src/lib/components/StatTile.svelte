<script lang="ts">
	/** One figure with its name and an optional explanation. */
	let { label, value, hint }: { label: string; value: string; hint?: string } = $props();
</script>

<div class="card border border-base-300 bg-base-100">
	<div class="card-body gap-0.5 p-4">
		<span class="text-sm text-base-content/70">{label}</span>
		<strong class="text-2xl font-semibold">{value}</strong>
		{#if hint}<span class="text-xs text-base-content/70">{hint}</span>{/if}
	</div>
</div>
