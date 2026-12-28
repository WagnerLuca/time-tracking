<script lang="ts">
	import UnfoldLine from '$lib/components/UnfoldLine.svelte';
	/**
	 * Admin panel for the organization's terminals (e.g. an RFID scanner): API keys (the
	 * plaintext key is shown once, right after creation; the key's name is the terminal name),
	 * whether the terminal is online, card setup mode, unknown scanned cards to assign, and the punch protocol. A key can only punch members
	 * in/out by card via POST /api/v1/terminal/punch (docs/TERMINAL.md).
	 */
	import type { Snippet } from 'svelte';
	import { apiKeysApi } from '$lib/apiClient';
	import { t } from '$lib/i18n';
	import { extractErrorMessage } from '$lib/utils/errorHandler';
	import { formatTimeAgo } from '$lib/utils/formatters';
	import { confirmDialog } from '$lib/stores/confirm.svelte';
	import { toast } from '$lib/stores/toast.svelte';
	import type { ApiKeyResponse, OrganizationMemberResponse } from '$lib/api';
	import Modal from './Modal.svelte';
	import CardSetup from './terminal/CardSetup.svelte';
	import TerminalInfo from './terminal/TerminalInfo.svelte';
	import WifiIcon from './terminal/WifiIcon.svelte';
	import UnknownCards from './terminal/UnknownCards.svelte';
	import PunchLog from './terminal/PunchLog.svelte';

	/** `children`: more lines at the end */
	let { orgSlug, members = [], children }: { orgSlug: string; members?: OrganizationMemberResponse[]; children?: Snippet } = $props();

	let keys = $state<ApiKeyResponse[]>([]);
	let loading = $state(true);
	let error = $state('');
	let newName = $state('');
	let creating = $state(false);
	let createdKey = $state<string | null>(null);
	let revokingId = $state<number | null>(null);
	let renamingId = $state<number | null>(null);
	let renameValue = $state('');
	let renameSaving = $state(false);
	let punchLog = $state<ReturnType<typeof PunchLog>>();
	let unknownCards = $state<ReturnType<typeof UnknownCards>>();
	let setupId = $state<number | null>(null);
	/** The terminal whose popup (device information and settings) is open */
	let infoId = $state<number | null>(null);
	const infoKey = $derived(keys.find((k) => k.id === infoId));
	let startingId = $state<number | null>(null);
	const setupKey = $derived(keys.find((k) => k.id === setupId));
	const fieldId = $props.id();

	$effect(() => {
		if (!orgSlug) return;
		setupId = null;
		// A setup that is still running opens again after a reload
		load().then(() => (setupId ??= keys.find((k) => k.cardSetupActive)?.id ?? null));
		const timer = setInterval(() => {
			if (document.visibilityState === 'visible') refresh();
		}, 15_000);
		return () => clearInterval(timer);
	});

	/** Online state and running setups, without a spinner; a failure shows on the next real load. */
	async function refresh() {
		const slug = orgSlug;
		try {
			const { data } = await apiKeysApi.apiV1OrganizationsSlugApiKeysGet(slug);
			if (slug === orgSlug) keys = data;
		} catch {
			// next time
		}
	}

	async function startSetup(key: ApiKeyResponse) {
		if (!key.id) return;
		if (!key.cardSetupActive) {
			startingId = key.id;
			try {
				await apiKeysApi.apiV1OrganizationsSlugApiKeysKeyIdCardSetupPost(orgSlug, key.id);
			} catch (err) {
				toast.error(err, t('orgSettings.cardSetup.startFailed'));
				return;
			} finally {
				startingId = null;
			}
			refresh();
		}
		setupId = key.id;
	}

	function setupChanged() {
		refresh();
		unknownCards?.load();
		punchLog?.load();
	}

	async function load() {
		loading = true;
		error = '';
		try {
			const { data } = await apiKeysApi.apiV1OrganizationsSlugApiKeysGet(orgSlug);
			keys = data;
		} catch (err) {
			error = extractErrorMessage(err, t('orgSettings.apiKeys.loadFailed'));
		} finally {
			loading = false;
		}
	}

	async function create(e: SubmitEvent) {
		e.preventDefault();
		if (!newName.trim()) return;
		creating = true;
		error = '';
		try {
			const { data } = await apiKeysApi.apiV1OrganizationsSlugApiKeysPost(orgSlug, { name: newName.trim() });
			createdKey = data.key ?? null;
			newName = '';
			toast.success(t('orgSettings.apiKeys.created'));
			await load();
		} catch (err) {
			error = extractErrorMessage(err, t('orgSettings.apiKeys.createFailed'));
		} finally {
			creating = false;
		}
	}

	async function revoke(key: ApiKeyResponse) {
		if (!key.id) return;
		const ok = await confirmDialog({
			title: t('orgSettings.apiKeys.revokeTitle', { name: key.name ?? '' }),
			message: t('orgSettings.apiKeys.revokeMessage'),
			confirmLabel: t('orgSettings.apiKeys.revoke'),
			danger: true
		});
		if (!ok) return;
		revokingId = key.id;
		try {
			await apiKeysApi.apiV1OrganizationsSlugApiKeysKeyIdDelete(orgSlug, key.id);
			toast.success(t('orgSettings.apiKeys.revoked'));
			await load();
		} catch (err) {
			toast.error(err, t('orgSettings.apiKeys.revokeFailed'));
		} finally {
			revokingId = null;
		}
	}

	function startRename(key: ApiKeyResponse) {
		renamingId = key.id ?? null;
		renameValue = key.name ?? '';
	}

	async function saveRename(e: SubmitEvent) {
		e.preventDefault();
		if (renamingId == null || !renameValue.trim()) return;
		renameSaving = true;
		try {
			await apiKeysApi.apiV1OrganizationsSlugApiKeysKeyIdPut(orgSlug, renamingId, { name: renameValue.trim() });
			toast.success(t('orgSettings.apiKeys.renamed'));
			renamingId = null;
			await load();
			punchLog?.load();
		} catch (err) {
			toast.error(err, t('orgSettings.apiKeys.renameFailed'));
		} finally {
			renameSaving = false;
		}
	}

	async function copyKey() {
		try {
			await navigator.clipboard.writeText(createdKey ?? '');
			toast.success(t('common.copied'));
		} catch {
			// Clipboard API missing or denied (e.g. plain http): the key stays visible and selectable
			toast.error(t('orgSettings.apiKeys.copyFailed'));
		}
	}
</script>

<section>
	{#if error}
		<div class="alert alert-error mb-3 text-sm" role="alert">{error}</div>
	{/if}
	{#if createdKey}
		<div class="alert alert-success mb-3 flex-col items-start gap-2 text-sm">
			<span class="font-semibold">{t('orgSettings.apiKeys.copyNow')}</span>
			<code class="w-full break-all select-all rounded bg-base-100 px-2 py-1 font-mono text-base-content">{createdKey}</code>
			<div class="flex gap-2">
				<button class="btn btn-xs" onclick={copyKey}>{t('common.copy')}</button>
				<button class="btn btn-ghost btn-xs" onclick={() => (createdKey = null)}>{t('common.done')}</button>
			</div>
		</div>
	{/if}

			{#if loading}
				<span class="loading loading-spinner loading-sm" aria-label={t('common.loading')}></span>
			{:else if keys.length === 0}
				<p class="text-sm text-base-content/70">{t('orgSettings.apiKeys.empty')}</p>
			{:else}
				<ul class="plain-list">
					{#each keys as key (key.id)}
						<li class="flex items-center justify-between gap-x-3 gap-y-1 py-3 flex-wrap" data-testid="terminal-row">
							<div class="min-w-[12rem] flex-1">
								{#if renamingId === key.id}
									<form class="flex gap-2 flex-wrap" onsubmit={saveRename}>
										<label for="{fieldId}-rename-{key.id}" class="sr-only">{t('orgSettings.apiKeys.keyName')}</label>
										<input id="{fieldId}-rename-{key.id}" class="input input-xs flex-1 min-w-[10rem]" maxlength="100" bind:value={renameValue} disabled={renameSaving} />
										<button type="submit" class="btn btn-primary btn-xs" disabled={renameSaving || !renameValue.trim()}>{renameSaving ? t('common.saving') : t('common.save')}</button>
										<button type="button" class="btn btn-ghost btn-sm" onclick={() => (renamingId = null)} disabled={renameSaving}>{t('common.cancel')}</button>
									</form>
								{:else}
									<div class="flex flex-wrap items-center gap-x-2 font-semibold">
										<span class="min-w-0 break-words">{key.name}</span>
										<span class="font-normal {key.isOnline ? 'text-success' : 'text-base-content/70'}">{key.isOnline ? t('orgSettings.cardSetup.online') : t('orgSettings.cardSetup.offline')}</span>
										{#if key.isOnline && key.info?.wifiSignal != null}<WifiIcon dbm={key.info.wifiSignal} />{/if}
										{#if key.info || key.lastSeenAt}
											<button
												type="button"
												class="btn btn-ghost btn-sm btn-circle"
												aria-label={t('orgSettings.terminalInfo.details')}
												title={t('orgSettings.terminalInfo.details')}
												aria-haspopup="dialog"
												onclick={() => (infoId = key.id ?? null)}
											>
												<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
													<circle cx="12" cy="12" r="9" />
													<path d="M12 11v5M12 7.75v.01" />
												</svg>
											</button>
										{/if}
									</div>
								{/if}
								<div class="text-sm text-base-content/70">
																		{key.lastUsedAt ? t('orgSettings.apiKeys.lastUsed', { time: formatTimeAgo(key.lastUsedAt) }) : t('orgSettings.apiKeys.neverUsed')}
									{#if !key.isOnline && key.lastSeenAt}· {t('orgSettings.cardSetup.lastSeen', { time: formatTimeAgo(key.lastSeenAt) })}{/if}
								</div>
							</div>
							<div class="flex flex-wrap gap-1">
								{#if key.id !== setupId || !setupKey}
									<button
										class="btn btn-sm shrink-0"
										disabled={startingId != null || (!key.isOnline && !key.cardSetupActive)}
										title={key.isOnline || key.cardSetupActive ? undefined : t('orgSettings.cardSetup.needsOnline')}
										onclick={() => startSetup(key)}>{key.cardSetupActive ? t('orgSettings.cardSetup.open') : t('orgSettings.cardSetup.start')}</button
									>
								{/if}
								{#if renamingId !== key.id}
									<button class="btn btn-ghost btn-sm shrink-0" onclick={() => startRename(key)}>{t('orgSettings.apiKeys.rename')}</button>
								{/if}
								<button class="btn btn-ghost btn-sm text-error shrink-0" disabled={revokingId === key.id} onclick={() => revoke(key)}>{revokingId === key.id ? t('orgSettings.apiKeys.revoking') : t('orgSettings.apiKeys.revoke')}</button>
							</div>
							{#if key.info?.readerOk === false}
								<p class="m-0 w-full text-sm text-error">{t('orgSettings.terminalInfo.readerFailed')}</p>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
	<Modal open={!!infoKey} onclose={() => (infoId = null)} title={infoKey?.name ?? ''} maxWidth="32rem">
		{#if infoKey}
			<TerminalInfo {orgSlug} terminal={infoKey} onsaved={refresh} onclose={() => (infoId = null)} />
		{/if}
	</Modal>
	{#if setupKey}
		{#key setupKey.id}
			<CardSetup {orgSlug} terminal={setupKey} {members} onassigned={() => unknownCards?.load()} onchanged={setupChanged} onclose={() => (setupId = null)} />
		{/key}
	{/if}

	<UnknownCards bind:this={unknownCards} {orgSlug} {members} onassigned={() => punchLog?.load()} />

	<div class="line-group wide">
		<UnfoldLine id="new-terminal" title={t('orgSettings.apiKeys.newTerminal')} value={t('orgSettings.apiKeys.newValue')}>
			<p class="line-hint">{t('orgSettings.apiKeys.intro')}</p>
			<form onsubmit={create} class="flex gap-2 flex-wrap">
				<label for="{fieldId}-name" class="sr-only">{t('orgSettings.apiKeys.keyName')}</label>
				<input id="{fieldId}-name" class="input flex-1 min-w-[12rem]" placeholder={t('orgSettings.apiKeys.namePlaceholder')} maxlength="100" bind:value={newName} disabled={creating} />
				<button type="submit" class="btn btn-primary" disabled={creating || !newName.trim()}>{creating ? t('common.creating') : t('orgSettings.apiKeys.create')}</button>
			</form>

			<p class="mt-4 mb-0 flex flex-wrap gap-x-4 gap-y-1 text-sm text-base-content/70">
				<span>{t('orgSettings.apiKeys.endpoint')}: <code class="break-all">POST /api/v1/terminal/punch</code></span>
				<span>{t('orgSettings.apiKeys.header')}: <code>X-Api-Key</code></span>
				<span>{t('orgSettings.apiKeys.field')}: <code>badgeId</code></span>
			</p>
		</UnfoldLine>
		<UnfoldLine id="punches" title={t('orgSettings.terminal.punchesTitle')} value={t('orgSettings.terminal.punchesValue')}>
			<PunchLog bind:this={punchLog} {orgSlug} />
		</UnfoldLine>
		{@render children?.()}
	</div>
</section>
