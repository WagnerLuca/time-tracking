<script lang="ts">
	import { absenceDayApi } from '$lib/apiClient';
	import type { AbsenceCreditMode, AbsenceTypeDefinitionResponse } from '$lib/api';
	import { confirmDialog } from '$lib/stores/confirm.svelte';
	import { toast } from '$lib/stores/toast.svelte';
	import { DEFAULT_GROUP_COLOR, GROUP_COLOR_PRESETS, safeColor } from '$lib/utils/colors';
	import { extractErrorMessage } from '$lib/utils/errorHandler';
	import { t } from '$lib/i18n';

	/** The organization's own kinds of absence and what each does to the day's hours (admins; Firma and the rules page). */
	interface Props {
		orgSlug: string;
		types: AbsenceTypeDefinitionResponse[];
		error: string;
		reload: () => Promise<void>;
	}
	let { orgSlug, types, error, reload }: Props = $props();

	let showAddType = $state(false);
	let newTypeName = $state('');
	let newTypeColor = $state(DEFAULT_GROUP_COLOR);
	let newTypeCreditMode = $state(1);
	let newTypeCountsAsVacation = $state(false);
	let newTypeSubmitted = $state(false);
	let addTypeError = $state('');
	let typeSaving = $state(false);
	let creditModeOptions = $derived([
		{ value: 0, label: t('orgSettings.absenceTypes.credit.none.label'), hint: t('orgSettings.absenceTypes.credit.none.hint') },
		{ value: 1, label: t('orgSettings.absenceTypes.credit.fill.label'), hint: t('orgSettings.absenceTypes.credit.fill.hint') },
		{ value: 2, label: t('orgSettings.absenceTypes.credit.full.label'), hint: t('orgSettings.absenceTypes.credit.full.hint') }
	]);

	function toggleAddType() {
		showAddType = !showAddType;
		newTypeSubmitted = false;
		addTypeError = '';
	}

	async function addAbsenceType(e: Event) {
		e.preventDefault();
		newTypeSubmitted = true;
		if (!newTypeName.trim()) return;
		typeSaving = true;
		addTypeError = '';
		try {
			await absenceDayApi.apiV1OrganizationsSlugAbsenceTypesPost(orgSlug, {
				name: newTypeName.trim(),
				color: newTypeColor,
				creditMode: newTypeCreditMode as AbsenceCreditMode,
				countsAsVacation: newTypeCountsAsVacation
			});
			toast.success(t('orgSettings.absenceTypes.added'));
			newTypeName = '';
			newTypeColor = DEFAULT_GROUP_COLOR;
			newTypeCountsAsVacation = false;
			newTypeSubmitted = false;
			showAddType = false;
			await reload();
		} catch (err) {
			addTypeError = extractErrorMessage(err, t('orgSettings.absenceTypes.addFailed'));
		} finally {
			typeSaving = false;
		}
	}

	async function updateAbsenceType(at: AbsenceTypeDefinitionResponse, patch: Partial<{ creditMode: number; countsAsVacation: boolean }>) {
		typeSaving = true;
		try {
			await absenceDayApi.apiV1OrganizationsSlugAbsenceTypesTypeIdPut(orgSlug, at.id!, {
				name: at.name!,
				color: at.color ?? undefined,
				creditMode: (patch.creditMode ?? parseCreditMode(at.creditMode)) as AbsenceCreditMode,
				countsAsVacation: patch.countsAsVacation ?? at.countsAsVacation ?? false
			});
			toast.success(t('orgSettings.absenceTypes.saved'));
		} catch (err) {
			toast.error(err, t('orgSettings.absenceTypes.saveFailed'));
		} finally {
			// Reload either way so the controls show the stored values again after an error
			await reload();
			typeSaving = false;
		}
	}

	async function deleteAbsenceType(at: AbsenceTypeDefinitionResponse) {
		const ok = await confirmDialog({
			title: t('orgSettings.absenceTypes.deactivateTitle', { name: at.name ?? '' }),
			message: t('orgSettings.absenceTypes.deactivateMessage'),
			confirmLabel: t('orgSettings.absenceTypes.deactivate'),
			danger: true
		});
		if (!ok) return;
		typeSaving = true;
		try {
			await absenceDayApi.apiV1OrganizationsSlugAbsenceTypesTypeIdDelete(orgSlug, at.id!);
			toast.success(t('orgSettings.absenceTypes.deactivated'));
			await reload();
		} catch (err) {
			toast.error(err, t('orgSettings.absenceTypes.deactivateFailed'));
		} finally {
			typeSaving = false;
		}
	}

	function parseCreditMode(mode: string | null | undefined): number {
		if (mode === 'None') return 0;
		if (mode === 'FillToTarget') return 1;
		return 2;
	}
</script>

<p class="line-hint">{t('orgSettings.absenceTypes.intro')}</p>
{#if error}
	<div class="alert alert-error mb-4 text-sm" role="alert">
		<span>{error}</span>
		<button class="btn btn-sm" onclick={reload}>{t('common.retry')}</button>
	</div>
{/if}

{#if showAddType}
	<form onsubmit={addAbsenceType} class="my-3 flex flex-wrap items-end gap-3 rounded-box bg-base-200 p-4" novalidate>
		{#if addTypeError}
			<div class="alert alert-error text-sm w-full" role="alert">{addTypeError}</div>
		{/if}
		<div class="flex flex-col gap-1 w-full sm:w-auto">
			<label for="new-type-name" class="text-xs font-medium text-base-content/70">{t('orgSettings.absenceTypes.name')}</label>
			<input id="new-type-name" type="text" class="input input-sm w-full sm:w-44" class:input-error={newTypeSubmitted && !newTypeName.trim()} placeholder={t('orgSettings.absenceTypes.namePlaceholder')} bind:value={newTypeName} required disabled={typeSaving} />
			{#if newTypeSubmitted && !newTypeName.trim()}<span class="text-xs text-error">{t('common.required')}</span>{/if}
		</div>
		<div class="flex flex-col gap-1 w-full sm:w-auto">
			<label for="new-type-credit" class="text-xs font-medium text-base-content/70">{t('orgSettings.absenceTypes.creditMode')}</label>
			<select id="new-type-credit" class="select select-sm w-full" bind:value={newTypeCreditMode} disabled={typeSaving}>
				{#each creditModeOptions as o (o.value)}
					<option value={o.value}>{o.label}</option>
				{/each}
			</select>
		</div>
		<div class="flex flex-col gap-1">
			<span class="text-xs font-medium text-base-content/70">{t('orgSettings.absenceTypes.color')}</span>
			<div class="flex items-center gap-1.5 flex-wrap min-h-8">
				{#each GROUP_COLOR_PRESETS as c (c)}
					<button
						type="button"
						class="w-6 h-6 rounded-full border-2 transition-transform {newTypeColor.toLowerCase() === c.toLowerCase() ? 'border-base-content scale-110' : 'border-transparent'}"
						style="background-color: {c}"
						aria-label={t('orgSettings.absenceTypes.colorSwatch', { color: c })}
						aria-pressed={newTypeColor.toLowerCase() === c.toLowerCase()}
						disabled={typeSaving}
						onclick={() => (newTypeColor = c)}
					></button>
				{/each}
				<input type="color" class="w-6 h-6 rounded cursor-pointer border-0 p-0" aria-label={t('orgSettings.absenceTypes.customColor')} bind:value={newTypeColor} disabled={typeSaving} />
			</div>
		</div>
		<label class="label cursor-pointer flex items-center gap-2 text-sm pb-1.5">
			<input type="checkbox" class="checkbox checkbox-sm" bind:checked={newTypeCountsAsVacation} disabled={typeSaving} />
			{t('orgSettings.absenceTypes.countsAsVacation')}
		</label>
		<button type="submit" class="btn btn-primary btn-sm" disabled={typeSaving}>
			{typeSaving ? t('common.adding') : t('orgSettings.absenceTypes.addSubmit')}
		</button>
		<p class="text-xs text-base-content/70 w-full m-0">{creditModeOptions.find((o) => o.value === newTypeCreditMode)?.hint}</p>
	</form>
{/if}

{#if types.length === 0}
	{#if !error}
		<p class="text-base-content/70">{t('orgSettings.absenceTypes.empty')}</p>
	{/if}
{:else}
	<ul class="plain-list">
		{#each types as at (at.id)}
			<li class="flex flex-wrap items-center justify-between gap-2 py-2">
				<div class="flex items-center gap-2 min-w-[160px]">
					<span class="w-3 h-3 rounded-full shrink-0" style="background: {safeColor(at.color)}" aria-hidden="true"></span>
					<span class="font-semibold text-sm">{at.name}</span>
					{#if at.countsAsVacation}<span class="badge badge-xs badge-primary badge-outline">{t('orgSettings.absenceTypes.vacationBudget')}</span>{/if}
				</div>
				<div class="flex items-center gap-2 flex-wrap">
					<select
						class="select select-sm w-56"
						value={parseCreditMode(at.creditMode)}
						onchange={(e) => updateAbsenceType(at, { creditMode: parseInt(e.currentTarget.value) })}
						disabled={typeSaving}
						aria-label={t('orgSettings.absenceTypes.creditModeFor', { name: at.name ?? '' })}
						title={creditModeOptions.find((o) => o.value === parseCreditMode(at.creditMode))?.hint}
					>
						{#each creditModeOptions as o (o.value)}
							<option value={o.value}>{o.label}</option>
						{/each}
					</select>
					<label class="flex items-center gap-1 text-xs text-base-content/70 cursor-pointer" title={t('orgSettings.absenceTypes.vacationBudgetTitle')}>
						<input type="checkbox" class="checkbox checkbox-xs" checked={at.countsAsVacation ?? false}
							onchange={(e) => updateAbsenceType(at, { countsAsVacation: e.currentTarget.checked })}
							disabled={typeSaving} />
						{t('orgSettings.absenceTypes.vacationBudgetShort')}
					</label>
					<button class="btn btn-ghost btn-xs text-error" title={t('orgSettings.absenceTypes.deactivateLabel', { name: at.name ?? '' })} aria-label={t('orgSettings.absenceTypes.deactivateLabel', { name: at.name ?? '' })} disabled={typeSaving} onclick={() => deleteAbsenceType(at)}>&times;</button>
				</div>
				<p class="m-0 w-full text-sm text-base-content/70">{creditModeOptions.find((o) => o.value === parseCreditMode(at.creditMode))?.hint}</p>
			</li>
		{/each}
	</ul>
{/if}
<button type="button" class="quiet-link" onclick={toggleAddType} aria-expanded={showAddType}>{showAddType ? t('common.cancel') : t('orgSettings.absenceTypes.addSubmit')}</button>
