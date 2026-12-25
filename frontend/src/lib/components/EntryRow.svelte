<script lang="ts">
	import type { TimeEntryResponse } from '$lib/api';
	import type { EntryEditor } from '$lib/utils/entryEditor.svelte';
	import { timer } from '$lib/stores/timer.svelte';
	import { formatTime, formatHm } from '$lib/utils/formatters';
	import EntryEditForm from './EntryEditForm.svelte';
	import EntryHistory from './EntryHistory.svelte';
	import { entrySourceBadge } from '$lib/utils/terminal';
	import { t } from '$lib/i18n';

	/** One entry of a day in a line: from–to, pause, note, hours. Selecting it opens the form in its place. */
	interface Props {
		entry: TimeEntryResponse;
		/** Enables editing; omit for read-only rows (closed months, somebody else's entries). */
		editor?: EntryEditor;
	}
	let { entry, editor }: Props = $props();

	const editing = $derived(!!editor && editor.entryId === entry.id);
	const canOpen = $derived(!!editor && !entry.isRunning && (editor.timesMode !== 'none' || editor.pauseMode !== 'none'));
	const pause = $derived(entry.pauseDurationMinutes ?? 0);
	const source = $derived(entrySourceBadge(entry));
	const net = $derived(entry.isRunning ? (timer.current?.id === entry.id ? timer.elapsedMinutes : null) : entry.isFailure ? null : (entry.netDurationMinutes ?? entry.durationMinutes ?? 0));
	const details = $derived([
		pause > 0 ? t('entries.pauseOf', { minutes: pause }) : '',
		entry.isRunning ? t('entries.running') : '',
		entry.description ?? '',
		source?.label ?? ''
	].filter(Boolean).join(' · '));
</script>

{#snippet line()}
	<span class="min-w-0 flex-1">
		<span class="block font-medium">{formatTime(entry.startTime!)} – {entry.endTime && !entry.isFailure ? formatTime(entry.endTime) : '…'}</span>
		{#if entry.isFailure}<span class="block text-sm text-error">{t('entries.endMissing')}</span>{/if}
		{#if details}<span class="block text-sm text-base-content/70 break-words" title={source?.title}>{details}</span>{/if}
	</span>
	<span class="font-medium">{net == null ? '–' : formatHm(net)}</span>
{/snippet}

<li class="border-b border-base-300 last:border-b-0" data-testid="entry-row">
	{#if editing && editor}
		<div class="py-3">
			<EntryEditForm {editor} oncancel={editor.cancel} />
			<EntryHistory entryId={entry.id!} />
		</div>
	{:else}
		<div class="flex items-center gap-2">
			{#if canOpen}
				<button type="button" class="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 text-left hover:text-primary" aria-label="{t('entries.editEntry')}: {formatTime(entry.startTime!)}" onclick={() => editor!.startEdit(entry)}>{@render line()}</button>
			{:else}
				<div class="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2">{@render line()}</div>
			{/if}
			{#if editor && !entry.isRunning}
				<button type="button" class="btn btn-ghost btn-square text-base-content/70" title={t('entries.deleteEntry')} aria-label={t('entries.deleteEntry')} onclick={() => editor!.remove(entry.id!)}>✕</button>
			{/if}
		</div>
	{/if}
</li>
