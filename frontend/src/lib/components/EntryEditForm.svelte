<script lang="ts">
	import type { EntryEditor } from '$lib/utils/entryEditor.svelte';
	import { atTime, endAfter } from '$lib/utils/workday';
	import { t } from '$lib/i18n';

	/**
	 * Von / Bis / Pause / Notiz of one entry; the day is given, an end before the start is on the next day.
	 * The same form changes an entry, adds one or asks for either — the rules decide (see `entryEditor`).
	 */
	let { editor, oncancel }: { editor: EntryEditor; /** Shows a cancel button (inside a list of entries). */ oncancel?: () => void } = $props();

	const id = $props.id();
	const isNew = $derived(!!editor.creatingDay);
	const showPause = $derived(editor.pauseMode === 'edit' || (!isNew && editor.pauseMode === 'request'));
	const lockTimes = $derived(editor.saving || (!isNew && editor.timesMode === 'none'));
	const overnight = $derived(!!editor.end && editor.end.slice(0, 10) > editor.start.slice(0, 10));
	const same = $derived(!!editor.end && editor.end === editor.start);
	const pauseInvalid = $derived(showPause && editor.pause != null && !(Number(editor.pause) >= 0));
	const valid = $derived(!!editor.start && !!editor.end && !same && !pauseInvalid);

	/** The entry's day stays when the start is cleared while typing. */
	let day = $derived(editor.creatingDay ?? editor.start.slice(0, 10));

	function setStart(time: string) {
		const end = editor.end.slice(11, 16);
		const start = atTime(day, time);
		if (!start) return;
		editor.start = start;
		editor.end = endAfter(start, end);
	}

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (valid && !editor.saving) editor.save();
	}
</script>

<form onsubmit={submit} novalidate aria-label={isNew ? t('entries.newLabel') : t('entries.editEntry')} data-testid="entry-form">
	{#if editor.error}<p role="alert" class="m-0 mb-3 text-sm text-error">{editor.error}</p>{/if}
	<div class="flex flex-wrap items-end gap-3">
		<label class="field">{t('entries.from')}
			<input class="input w-30" type="time" value={editor.start.slice(11, 16)} oninput={(e) => setStart(e.currentTarget.value)} disabled={lockTimes} required />
		</label>
		<label class="field">{t('entries.to')}
			<input class="input w-30 {same ? 'input-error' : ''}" type="time" value={editor.end.slice(11, 16)} oninput={(e) => (editor.end = endAfter(editor.start, e.currentTarget.value))} disabled={lockTimes} required aria-invalid={same} aria-describedby={overnight || same ? `${id}-end` : undefined} />
		</label>
		{#if showPause}
			<label class="field">{t('entries.pauseLabel')}
				<input class="input w-28 {pauseInvalid ? 'input-error' : ''}" type="number" min="0" max="1440" step="1" bind:value={editor.pause} placeholder={t('entries.pauseAuto')} title={editor.pause == null ? t('entries.pauseAutoHint') : undefined} disabled={editor.saving} aria-label={t('entries.pauseMinutes')} aria-invalid={pauseInvalid} />
			</label>
		{/if}
		<label class="field min-w-40 flex-1">{t('entries.note')}
			<input class="input w-full" type="text" maxlength="500" bind:value={editor.description} disabled={lockTimes} />
		</label>
		{#if editor.asks && !isNew}
			<label class="field basis-full">{t('entries.request.message')}
				<input class="input w-full" type="text" maxlength="500" bind:value={editor.message} disabled={editor.saving} />
			</label>
		{/if}
		<span class="ml-auto flex gap-2 max-sm:w-full">
			{#if oncancel}<button type="button" class="btn btn-ghost" onclick={oncancel} disabled={editor.saving}>{t('common.cancel')}</button>{/if}
			<button type="submit" class="btn btn-primary max-sm:flex-1" disabled={editor.saving || !valid}>
				{editor.saving ? t('common.saving') : editor.asks ? t('entries.request.submit') : t('common.save')}
			</button>
		</span>
	</div>
	{#if same}<p id="{id}-end" class="m-0 mt-2 text-sm text-error">{t('entries.endAfterStart')}</p>
	{:else if overnight}<p id="{id}-end" class="m-0 mt-2 text-sm text-base-content/70">{t('entries.nextDay')}</p>{/if}
	{#if editor.asks}<p class="m-0 mt-2 text-sm text-base-content/70">{t('entries.asksHint')}</p>{/if}
</form>
