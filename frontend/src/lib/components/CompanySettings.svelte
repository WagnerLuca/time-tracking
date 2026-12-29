<script lang="ts">
	import { absenceDayApi, apiKeysApi, holidayApi, organizationsApi } from '$lib/apiClient';
	import type { AbsenceTypeDefinitionResponse, HolidayPresetResponse, OrganizationDetailResponse, UpdateOrganizationSettingsRequest } from '$lib/api';
	import { confirmDialog } from '$lib/stores/confirm.svelte';
	import { toast } from '$lib/stores/toast.svelte';
	import { formatNumber, holidayRegionLabel } from '$lib/utils/formatters';
	import { parseRuleMode, settingTopics, type SettingKey } from '$lib/utils/orgRules';
	import { leftOverText } from '$lib/utils/vacation';
	import { presetOf, presetRows, VISIBILITY_PRESETS, type VisibilityPreset } from '$lib/utils/visibility';
	import { extractErrorMessage } from '$lib/utils/errorHandler';
	import AbsenceTypeEditor from './AbsenceTypeEditor.svelte';
	import RuleHistory from './RuleHistory.svelte';
	import UnfoldLine from './UnfoldLine.svelte';
	import { t, tp } from '$lib/i18n';

	/** The organization in lines that say what is set (admins). The usual answers are changed right here, rare ones on their page. */
	interface Props {
		org: OrganizationDetailResponse;
		isOwner: boolean;
		/** Reloads the org after a change. */
		onsaved: () => Promise<void>;
	}
	let { org, isOwner, onsaved }: Props = $props();

	const base = $derived(`/organizations/${org.slug}`);
	let saving = $state(false);
	let regions = $state<HolidayPresetResponse[]>([]);
	let terminals = $state<number | null>(null);
	$effect(() => {
		const slug = org.slug!;
		holidayApi.apiV1OrganizationsHolidayPresetsGet().then((r) => (regions = r.data)).catch(() => (regions = []));
		loadTypes(slug);
		apiKeysApi.apiV1OrganizationsSlugApiKeysGet(slug).then((r) => (terminals = r.data.length)).catch(() => (terminals = null));
	});

	let types = $state<AbsenceTypeDefinitionResponse[]>([]);
	let typesError = $state('');
	async function loadTypes(slug: string) {
		typesError = '';
		try {
			types = (await absenceDayApi.apiV1OrganizationsSlugAbsenceTypesGet(slug)).data;
		} catch (err) {
			typesError = extractErrorMessage(err, t('orgSettings.absenceTypes.loadFailed'));
		}
	}

	async function save(patch: UpdateOrganizationSettingsRequest) {
		saving = true;
		try {
			await organizationsApi.apiV1OrganizationsSlugSettingsPut(org.slug!, patch);
			toast.success(t('common.saved'));
		} catch (err) {
			toast.error(err, t('orgSettings.settingFailed'));
		}
		await onsaved(); // also after an error: the controls show what is stored
		saving = false;
	}

	const texts = $derived(new Map(settingTopics().flatMap((topic) => topic.settings).map((s) => [s.key, s.label])));
	const raw = (key: SettingKey) => (org as unknown as Record<string, unknown>)[key];
	const mode = (key: SettingKey) => [t('company.mode.never'), t('company.mode.ask'), t('company.mode.self')][parseRuleMode(raw(key) as string)];

	const preset = $derived(presetOf(org.visibility));
	async function choosePreset(select: HTMLSelectElement) {
		const next = select.value as VisibilityPreset;
		// A matrix set kind by kind cannot be brought back with one click
		if (!preset && !(await confirmDialog({ title: t('company.visibility.replaceTitle'), message: t('company.visibility.replaceText'), confirmLabel: t('company.visibility.replace') }))) {
			select.value = 'custom';
			return;
		}
		await save({ visibility: presetRows(next) });
	}

	function saveCore(patch: UpdateOrganizationSettingsRequest) {
		if (patch.coreHoursStart === '' || patch.coreHoursEnd === '') return; // a time is still being typed
		return save(patch);
	}
	const carry = $derived(leftOverText(org.vacationCarryOverMode, org.vacationCarryOverExpiry));
</script>

{#snippet modeRow(key: SettingKey)}
	<label class="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1">
		<span class="min-w-0 flex-[1_1_12rem]">{texts.get(key)}</span>
		<select class="select w-48" value={parseRuleMode(raw(key) as string)} disabled={saving} onchange={(e) => save({ [key]: Number(e.currentTarget.value) })}>
			<option value={2}>{t('company.mode.self')}</option>
			<option value={1}>{t('company.mode.ask')}</option>
			<option value={0}>{t('company.mode.never')}</option>
		</select>
	</label>
{/snippet}
{#snippet check(label: string, checked: boolean, change: (on: boolean) => unknown)}
	<label class="flex min-h-12 items-center justify-between gap-4 py-1">
		<span>{label}</span>
		<input type="checkbox" class="toggle toggle-primary shrink-0" role="switch" {checked} disabled={saving} onchange={(e) => change(e.currentTarget.checked)} />
	</label>
{/snippet}
{#snippet more(href: string, label: string)}<a class="quiet-link" href="{base}/{href}">{label}</a>{/snippet}

<div data-testid="company-settings">
	<section class="line-group" aria-labelledby="part-team">
		<h2 id="part-team">{t('company.parts.team')}</h2>
		<UnfoldLine id="people" title={t('company.people.title')} value={tp('orgs.members', org.members?.length ?? 0)} href="{base}/members" />
		<UnfoldLine id="groups" title={t('company.groups.title')} value={t('company.groups.value')} href="{base}/groups" />
		<UnfoldLine id="visibility" title={t('company.visibility.title')} value={t(`company.visibility.is.${preset ?? 'custom'}`)}>
			<label class="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1">
				<span>{t('company.visibility.label')}</span>
				<select class="select w-64" value={preset ?? 'custom'} disabled={saving} onchange={(e) => choosePreset(e.currentTarget)}>
					{#if !preset}<option value="custom" disabled>{t('company.visibility.options.custom')}</option>{/if}
					{#each Object.keys(VISIBILITY_PRESETS) as p (p)}<option value={p}>{t(`company.visibility.options.${p as VisibilityPreset}`)}</option>{/each}
				</select>
			</label>
			{@render check(t('company.visibility.admins'), !!org.memberTimeEntryVisibility, (on) => save({ memberTimeEntryVisibility: on }))}
			{@render more('settings#visibility', t('company.each'))}
		</UnfoldLine>
	</section>
	<section class="line-group" aria-labelledby="part-work">
		<h2 id="part-work">{t('company.parts.work')}</h2>
		<UnfoldLine id="times" title={t('company.times.title')} value={t('company.membersDo', { mode: mode('editPastEntriesMode') })}>
			{@render modeRow('editPastEntriesMode')}
			<details class="mt-1">
				<summary class="quiet-link cursor-pointer">{t('company.each')}</summary>
				{@render modeRow('editPauseMode')}
				{@render modeRow('workScheduleChangeMode')}
				{@render modeRow('initialOvertimeMode')}
				{@render modeRow('csvImportMode')}
			</details>
			{@render more('settings#groups', t('company.times.groups'))}
		</UnfoldLine>
		<UnfoldLine id="pauses" title={t('company.pauses.title')} value={org.autoPauseEnabled ? t('company.pauses.auto') : t('company.pauses.own')}>
			{@render check(t('company.pauses.toggle'), !!org.autoPauseEnabled, (on) => save({ autoPauseEnabled: on }))}
			{#if org.autoPauseEnabled}
				<ul class="m-0 my-1 list-none p-0 text-[0.9375rem] text-base-content/75">
					{#each [...(org.pauseRules ?? [])].sort((a, b) => (a.minHours ?? 0) - (b.minHours ?? 0)) as rule (rule.id)}<li>{t('company.pauses.rule', { hours: formatNumber(rule.minHours ?? 0), minutes: rule.pauseMinutes ?? 0 })}</li>{/each}
				</ul>
				{@render more('settings#pauses', t('company.pauses.more'))}
			{/if}
		</UnfoldLine>
		<UnfoldLine id="core-hours" title={t('company.core.title')} value={org.coreHoursEnabled ? t('company.core.value', { from: org.coreHoursStart ?? '', to: org.coreHoursEnd ?? '' }) : t('company.core.none')}>
			{@render check(t('company.core.toggle'), !!org.coreHoursEnabled, (on) => save({ coreHoursEnabled: on }))}
			{#if org.coreHoursEnabled}
				<div class="flex flex-wrap gap-3 pb-2">
					<label class="field">{t('entries.from')}<input type="time" class="input w-32" value={org.coreHoursStart} disabled={saving} onchange={(e) => saveCore({ coreHoursStart: e.currentTarget.value, coreHoursEnd: org.coreHoursEnd })} /></label>
					<label class="field">{t('entries.to')}<input type="time" class="input w-32" value={org.coreHoursEnd} disabled={saving} onchange={(e) => saveCore({ coreHoursStart: org.coreHoursStart, coreHoursEnd: e.currentTarget.value })} /></label>
				</div>
			{/if}
			{@render more('settings#core-hours', t('company.core.more'))}
		</UnfoldLine>
		<UnfoldLine id="terminals" title={t('company.terminals.title')} value={terminals ? tp('company.terminals.value', terminals) : t('company.terminals.none')} href="{base}/terminal" />
	</section>
	<section class="line-group" aria-labelledby="part-off">
		<h2 id="part-off">{t('company.parts.off')}</h2>
		<UnfoldLine id="vacation" title={t('company.vacation.title')} value="{t('company.membersDo', { mode: mode('absenceSelfServiceMode') })}, {carry}">
			{@render modeRow('absenceSelfServiceMode')}
			{@render more('settings#carry-over', t('company.vacation.more'))}
		</UnfoldLine>
		<UnfoldLine id="absence-types" title={t('orgSettings.absenceTypes.title')} value={[t('orgSettings.absenceTypes.builtIn'), ...types.map((a) => a.name)].join(', ')}>
			<AbsenceTypeEditor orgSlug={org.slug!} {types} error={typesError} reload={() => loadTypes(org.slug!)} />
		</UnfoldLine>
		<UnfoldLine id="days-off" title={t('company.daysOff.title')} value={org.holidayRegion ? t('company.daysOff.value', { region: holidayRegionLabel(org.holidayRegion) }) : t('company.daysOff.none')}>
			<label class="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1">
				<span>{t('company.daysOff.region')}</span>
				<select class="select w-56" value={org.holidayRegion ?? ''} disabled={saving} onchange={(e) => save({ holidayRegion: e.currentTarget.value })}>
					<option value="">{t('holidays.region.none')}</option>
					{#each regions as r (r.key)}<option value={r.key}>{holidayRegionLabel(r.key, r.name)}</option>{/each}
				</select>
			</label>
			{@render more('holidays', t('company.daysOff.more'))}
		</UnfoldLine>
	</section>
	<section class="line-group" aria-labelledby="part-admin">
		<h2 id="part-admin">{t('company.parts.admin')}</h2>
		<UnfoldLine id="sign-in" title={t('company.signIn.title')} value={org.require2fa ? t('company.signIn.two') : t('company.signIn.one')}>
			{@render check(t('company.signIn.toggle'), !!org.require2fa, (on) => save({ require2fa: on }))}
			{@render more('settings#joinPolicy', t('company.signIn.more'))}
		</UnfoldLine>
		<UnfoldLine id="export" title={t('company.export.title')} value={t('company.export.value')} href="{base}/export" />
		{#if isOwner}<UnfoldLine id="usage" title={t('company.usage.title')} value={t('company.usage.value')} href="{base}/usage" />{/if}
		<UnfoldLine id="general" title={t('company.general.title')} value={t('company.general.value', { name: org.name ?? '', time: org.businessDayEnd ?? '00:00' })} href="{base}/general" />
		<UnfoldLine id="changes" title={t('ruleChanges.title')} value={t('ruleChanges.value')}><RuleHistory orgSlug={org.slug!} /></UnfoldLine>
	</section>
</div>
