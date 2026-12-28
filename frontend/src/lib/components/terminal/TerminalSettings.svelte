<script lang="ts">
	/** What admins set for one terminal from here: display, sound, language, and a restart. It asks every few seconds. */
	import { untrack } from 'svelte';
	import type { ApiKeyResponse } from '$lib/api';
	import { apiKeysApi } from '$lib/apiClient';
	import { t } from '$lib/i18n';
	import { confirmDialog } from '$lib/stores/confirm.svelte';
	import { toast } from '$lib/stores/toast.svelte';
	import { extractErrorMessage } from '$lib/utils/errorHandler';
	import { cardCheckOptions, dimAfterOptions } from '$lib/utils/terminal';

	interface Props {
		orgSlug: string;
		terminal: ApiKeyResponse;
		onsaved: () => void;
		/** Saved or restarting: closes the popup, so the confirmation is seen */
		onclose: () => void;
	}
	let { orgSlug, terminal, onsaved, onclose }: Props = $props();

	// Only the values on opening: the list reloads every few seconds and must not undo what is being changed
	const start = untrack(() => terminal.settings);
	let brightness = $state(start?.brightness ?? 100);
	let dimmed = $state(start?.dimmedBrightness ?? 30);
	let dimAfter = $state(start?.dimAfterSeconds ?? 60);
	let sound = $state(start?.sound ?? true);
	let language = $state(start?.language ?? '');
	let cardCheck = $state(start?.cardCheckMs ?? 250);
	let saving = $state(false);
	let restarting = $state(false);
	/** Shown in the popup: a toast would lie behind it */
	let error = $state('');
	const id = $props.id();

	async function save(e: SubmitEvent) {
		e.preventDefault();
		saving = true;
		error = '';
		try {
			await apiKeysApi.apiV1OrganizationsSlugApiKeysKeyIdTerminalSettingsPut(orgSlug, terminal.id!, {
				brightness,
				dimmedBrightness: dimmed,
				dimAfterSeconds: dimAfter,
				sound,
				language: language || null,
				cardCheckMs: cardCheck
			});
			toast.success(t(terminal.isOnline ? 'orgSettings.terminalSettings.saved' : 'orgSettings.terminalSettings.savedOffline'));
			onsaved();
			onclose();
		} catch (err) {
			error = extractErrorMessage(err, t('orgSettings.terminalSettings.saveFailed'));
		} finally {
			saving = false;
		}
	}

	async function restart() {
		const ok = await confirmDialog({
			title: t('orgSettings.terminalSettings.restartTitle', { name: terminal.name ?? '' }),
			message: t('orgSettings.terminalSettings.restartMessage'),
			confirmLabel: t('orgSettings.terminalSettings.restart')
		});
		if (!ok) return;
		restarting = true;
		error = '';
		try {
			await apiKeysApi.apiV1OrganizationsSlugApiKeysKeyIdRestartPost(orgSlug, terminal.id!);
			toast.success(t('orgSettings.terminalSettings.restartAsked'));
			onclose();
		} catch (err) {
			error = extractErrorMessage(err, t('orgSettings.terminalSettings.restartFailed'));
		} finally {
			restarting = false;
		}
	}
</script>

<form class="flex flex-col gap-4" onsubmit={save} data-testid="terminal-settings">
	<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
		<div>
			<label for="{id}-brightness" class="flex justify-between"><span>{t('orgSettings.terminalSettings.brightness')}</span><span>{brightness} %</span></label>
			<input
				id="{id}-brightness"
				type="range"
				class="w-full min-h-8 accent-primary"
				min="10"
				max="100"
				step="5"
				disabled={saving}
				bind:value={brightness}
				oninput={() => (dimmed = Math.min(dimmed, brightness))}
			/>
		</div>
		<div>
			<label for="{id}-dimmed" class="flex justify-between"
				><span>{t('orgSettings.terminalSettings.dimmed')}</span><span>{dimmed === 0 ? t('orgSettings.terminalSettings.off') : `${dimmed} %`}</span></label
			>
			<input id="{id}-dimmed" type="range" class="w-full min-h-8 accent-primary" min="0" max={brightness} step="5" disabled={saving || dimAfter === 0} bind:value={dimmed} />
		</div>
		<div>
			<label for="{id}-after" class="mb-1 block">{t('orgSettings.terminalSettings.dimAfter')}</label>
			<select id="{id}-after" class="select select-sm w-full" disabled={saving} bind:value={dimAfter}>
				{#each dimAfterOptions(terminal.settings?.dimAfterSeconds) as option (option.value)}
					<option value={option.value}>{option.label}</option>
				{/each}
			</select>
		</div>
		<div>
			<label for="{id}-language" class="mb-1 block">{t('orgSettings.terminalSettings.language')}</label>
			<select id="{id}-language" class="select select-sm w-full" disabled={saving} bind:value={language}>
				<option value="">{t('orgSettings.terminalSettings.languageFree')}</option>
				<option value="de">Deutsch</option>
				<option value="en">English</option>
			</select>
			{#if language}
				<p class="mt-1 mb-0 text-xs text-base-content/70">{t('orgSettings.terminalSettings.languageHint')}</p>
			{/if}
		</div>
		<div>
			<label for="{id}-card" class="mb-1 block">{t('orgSettings.terminalSettings.cardCheck')}</label>
			<select id="{id}-card" class="select select-sm w-full" disabled={saving} bind:value={cardCheck}>
				{#each cardCheckOptions(start?.cardCheckMs) as option (option.value)}
					<option value={option.value}>{option.label}</option>
				{/each}
			</select>
			{#if cardCheck > 500}
				<p class="mt-1 mb-0 text-xs text-base-content/70">{t('orgSettings.terminalSettings.cardCheckHint')}</p>
			{/if}
		</div>
	</div>
	<label class="flex items-center gap-3">
		<input type="checkbox" class="toggle toggle-primary shrink-0" disabled={saving} bind:checked={sound} />
		{t('orgSettings.terminalSettings.sound')}
	</label>
	{#if error}
		<div class="alert alert-error text-sm" role="alert">{error}</div>
	{/if}
	<div class="flex flex-wrap gap-2">
		<button type="submit" class="btn btn-primary btn-sm" disabled={saving}>{saving ? t('common.saving') : t('common.save')}</button>
		<button
			type="button"
			class="btn btn-ghost btn-sm"
			disabled={restarting || !terminal.isOnline}
			title={terminal.isOnline ? undefined : t('orgSettings.cardSetup.needsOnline')}
			onclick={restart}>{t('orgSettings.terminalSettings.restart')}</button
		>
	</div>
</form>
