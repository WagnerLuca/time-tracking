<script lang="ts">
	import { getOrgDetail } from '$lib/stores/orgDetail';
	import { tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import { auth } from '$lib/stores/auth.svelte';
	import { toast } from '$lib/stores/toast.svelte';
	import { confirmDialog } from '$lib/stores/confirm.svelte';
	import { organizationsApi, pauseRulesApi, absenceDayApi, groupApi } from '$lib/apiClient';
	import { t } from '$lib/i18n';
	import { formatNumber } from '$lib/utils/formatters';
	import { DEFAULT_GROUP_COLOR, GROUP_COLOR_PRESETS, safeColor } from '$lib/utils/colors';
	import { extractErrorMessage, getErrorStatus } from '$lib/utils/errorHandler';
	import {
		isOrgAdmin, parseRuleMode, ruleModeLabel,
		settingTopics, appliedSetting, type TopicSetting,
		ruleModeOptions, joinPolicyOptions
	} from '$lib/utils/orgRules';
	import { previewSentence, type VisibilityKind } from '$lib/utils/visibility';
	import ModeSelector from '$lib/components/ModeSelector.svelte';
	import RuleHistory from '$lib/components/RuleHistory.svelte';
	import UnfoldLine from '$lib/components/UnfoldLine.svelte';
	import VisibilityMatrix from '$lib/components/VisibilityMatrix.svelte';
	import Skeleton from '$lib/components/Skeleton.svelte';
	import CoreHoursBackfill from '$lib/components/CoreHoursBackfill.svelte';
	import VacationCarryOverSettings from '$lib/components/VacationCarryOverSettings.svelte';
	import { carryOverRuleText } from '$lib/utils/vacation';
	import type {
		OrganizationDetailResponse,
		UpdateOrganizationSettingsRequest,
		PauseRuleResponse,
		EffectivePermissionsResponse,
		AbsenceTypeDefinitionResponse,
		AbsenceCreditMode,
		GroupResponse,
		GroupPermissionsResponse,
	} from '$lib/api';

	let org = $state<OrganizationDetailResponse | null>(null);
	let loading = $state(true);
	let error = $state('');

	let myRole = $derived(
		org?.members?.find((m) => m.id === auth.user?.id)?.role ?? null
	);
	let canEdit = $derived(isOrgAdmin(myRole));

	// Settings
	let settingsSaving = $state(false);

	// Pause Rules
	let showAddRule = $state(false);
	let newRuleMinHours = $state(6);
	let newRulePauseMinutes = $state(30);
	let addRuleError = $state('');
	let addingRule = $state(false);
	let editingRuleId = $state<number | null>(null);
	let editRuleMinHours = $state(0);
	let editRulePauseMinutes = $state(0);
	let editRuleError = $state('');
	let editingRuleSaving = $state(false);

	// What applies to the caller (group overrides), for the member view
	let perms = $state<EffectivePermissionsResponse | null>(null);

	/** Topics of the page; "visibility" and "groups" are admin sections of their own. */
	type TopicId = 'time' | 'schedule' | 'absences' | 'access' | 'visibility' | 'groups';
	let topics = $derived(settingTopics());
	let topicIds = $derived<TopicId[]>([...topics.map((tp) => tp.id), 'visibility', ...(canEdit ? (['groups'] as const) : [])]);

	const orgSlug = $derived(page.params.slug ?? '');

	// (Re)load whenever the slug in the URL changes, so switching orgs never shows stale data
	$effect(() => {
		if (!orgSlug) return;
		untrack(() => {
			loadOrg();
		});
	});

	async function loadOrg() {
		loading = true;
		error = '';
		try {
			const data = await getOrgDetail(orgSlug);
			org = data;
			if (isOrgAdmin(data.members?.find((m) => m.id === auth.user?.id)?.role)) {
				loadAbsenceTypes();
				loadPermGroups();
			} else {
				groupApi.apiV1OrganizationsSlugEffectivePermissionsGet(orgSlug).then((r) => (perms = r.data)).catch(() => (perms = null));
			}
		} catch (err) {
			error = getErrorStatus(err) === 404 ? t('orgSettings.notFound') : extractErrorMessage(err, t('orgSettings.loadOrgFailed'));
		} finally {
			loading = false;
		}
		// The company page links to one topic; it only exists now
		await tick();
		if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' });
	}

	/** Refreshes the settings in place (no page spinner); returns false when that failed. */
	async function reloadOrg(): Promise<boolean> {
		try {
			const data = await getOrgDetail(orgSlug, { fresh: true });
			org = data;
			return true;
		} catch (err) {
			toast.error(err, t('orgSettings.reloadFailed'));
			return false;
		}
	}

	// ── Custom absence types ──
	let absenceTypes = $state<AbsenceTypeDefinitionResponse[]>([]);
	let absenceTypesError = $state('');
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

	async function loadAbsenceTypes() {
		absenceTypesError = '';
		try {
			const { data } = await absenceDayApi.apiV1OrganizationsSlugAbsenceTypesGet(orgSlug);
			absenceTypes = data;
		} catch (err) {
			absenceTypesError = extractErrorMessage(err, t('orgSettings.absenceTypes.loadFailed'));
		}
	}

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
			await loadAbsenceTypes();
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
			await loadAbsenceTypes();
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
			await loadAbsenceTypes();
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

	// ── Unified permissions overview (org defaults x group overrides) ──
	interface GroupPermsColumn { group: GroupResponse; perms: GroupPermissionsResponse }
	let permGroups = $state<GroupPermsColumn[]>([]);
	let permGroupsLoading = $state(false);
	let permGroupsError = $state('');
	let permSaving = $state(false);

	// Row labels reuse the shared rule texts (format.rules) and the group capability texts (groups.perm)
	const MATRIX_RULE_KEYS = ['editPastEntriesMode', 'editPauseMode', 'initialOvertimeMode', 'workScheduleChangeMode', 'csvImportMode', 'absenceSelfServiceMode'] as const;
	const MATRIX_CAPABILITY_KEYS = ['groupAdminCanApproveAbsences', 'groupAdminCanApproveTimeEdits', 'groupAdminCanApproveScheduleChanges', 'groupAdminCanManageMembers', 'groupAdminCanViewAllTimeEntries', 'groupAdminCanExportData'] as const;

	let matrixRuleRows = $derived(MATRIX_RULE_KEYS.map((key) => ({ key, label: t(`format.rules.${key}.label`) })));
	let matrixCapabilityRows = $derived(MATRIX_CAPABILITY_KEYS.map((key) => ({ key, label: t(`groups.perm.${key}.label`) })));

	async function loadPermGroups() {
		permGroupsLoading = true;
		permGroupsError = '';
		try {
			const [{ data: groups }, { data: allPerms }] = await Promise.all([
				groupApi.apiV1OrganizationsSlugGroupsGet(orgSlug),
				groupApi.apiV1OrganizationsSlugGroupsPermissionsGet(orgSlug)
			]);
			const permsById = new Map(allPerms.map((p) => [p.groupId, p]));
			const columns = groups.map((group) => ({ group, perms: permsById.get(group.id) ?? { groupId: group.id } }));
			permGroups = columns.sort((a, b) => (a.group.name ?? '').localeCompare(b.group.name ?? ''));
		} catch (err) {
			permGroupsError = extractErrorMessage(err, t('orgSettings.matrix.loadFailed'));
		} finally {
			permGroupsLoading = false;
		}
	}

	/** Cycles an org-level mode (3 states) from the matrix. */
	async function cycleOrgMatrixCell(key: string) {
		if (!org) return;
		await setSetting(key, (parseRuleMode((org as Record<string, any>)[key]) + 1) % 3);
	}

	/** Cycles a group override: Inherit -> Disabled -> Approval -> Allowed -> Inherit. */
	async function cycleGroupMatrixCell(col: GroupPermsColumn, key: string) {
		const raw = (col.perms as Record<string, any>)[key];
		const next = raw == null ? 0 : parseRuleMode(raw) >= 2 ? -1 : parseRuleMode(raw) + 1; // -1 = back to inherit
		await saveGroupPerm(col, key, next);
	}

	async function toggleGroupCapability(col: GroupPermsColumn, key: string) {
		const current = (col.perms as Record<string, any>)[key] === true;
		await saveGroupPerm(col, key, !current);
	}

	async function saveGroupPerm(col: GroupPermsColumn, key: string, value: number | boolean) {
		permSaving = true;
		try {
			await groupApi.apiV1OrganizationsSlugGroupsGroupIdPermissionsPut(orgSlug, col.group.id!, { [key]: value } as any);
			const { data } = await groupApi.apiV1OrganizationsSlugGroupsGroupIdPermissionsGet(orgSlug, col.group.id!);
			col.perms = data;
			permGroups = [...permGroups];
			toast.success(t('orgSettings.matrix.saved'));
		} catch (err) {
			toast.error(err, t('orgSettings.matrix.saveFailed'));
		} finally {
			permSaving = false;
		}
	}

	/** Badge classes for a mode value in the matrix. */
	function matrixBadge(mode: string | null | undefined): { label: string; cls: string } {
		if (mode == null) return { label: '—', cls: 'badge-ghost' };
		if (mode === 'Disabled') return { label: t('format.options.disabled'), cls: 'badge-neutral' };
		if (mode === 'RequiresApproval') return { label: t('format.options.approval'), cls: 'badge-warning' };
		return { label: t('format.options.allowed'), cls: 'badge-success' };
	}

	/** "Abweichend: Frontend → Erlaubt" — groups that override a rule (only rule modes can be overridden). */
	function groupOverrides(key: string): string {
		const list = permGroups
			.filter((c) => (c.perms as Record<string, any>)[key] != null)
			.map((c) => `${c.group.name}: ${ruleModeLabel((c.perms as Record<string, any>)[key])}`);
		return list.length ? t('orgSettings.topics.overrides', { list: list.join(', ') }) : '';
	}

	/** Saves one setting, then refreshes the page's copy of the org. */
	async function saveSettings(patch: UpdateOrganizationSettingsRequest, failMessage = t('orgSettings.settingFailed')) {
		if (!org) return;
		settingsSaving = true;
		try {
			await organizationsApi.apiV1OrganizationsSlugSettingsPut(orgSlug, patch);
			if (await reloadOrg()) toast.success(t('common.saved'));
		} catch (err) {
			toast.error(err, failMessage);
		} finally {
			settingsSaving = false;
		}
	}

	// ── Member visibility matrix ──
	/** Group whose members the preview sentence describes (null = a member without a group). */
	let previewGroupId = $state<number | null>(null);
	let previewGroup = $derived(permGroups.find((c) => c.group.id === previewGroupId) ?? null);

	function saveVisibility(kind: VisibilityKind, inGroups: boolean, outsideGroups: boolean) {
		return saveSettings({ visibility: [{ kind, inGroups, outsideGroups }] }, t('visibility.saveFailed'));
	}

	function setSetting(key: string, value: number) {
		return saveSettings({ [key]: value } as UpdateOrganizationSettingsRequest);
	}

	function toggleSetting(key: string) {
		return saveSettings({ [key]: !(org as Record<string, any>)[key] } as UpdateOrganizationSettingsRequest);
	}

	function saveDefaultVacationDays(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const val = parseFloat(input.value);
		if (isNaN(val) || val < 0 || val > 365) {
			toast.error(t('orgSettings.vacationDays.invalid'));
			return;
		}
		saveSettings({ defaultVacationDays: val });
	}

	/** Saves start and end together, so moving the window never trips the start-before-end check halfway. */
	function saveCoreHoursWindow() {
		const start = (document.getElementById('core-hours-start') as HTMLInputElement | null)?.value;
		const end = (document.getElementById('core-hours-end') as HTMLInputElement | null)?.value;
		if (!start || !end) {
			toast.error(t('orgSettings.businessDayEnd.timeRequired'));
			return;
		}
		saveSettings({ coreHoursStart: start, coreHoursEnd: end }, t('orgSettings.coreHours.failed'));
	}

	/** "Auch die letzten N Tage prüfen", sent with the switch-on only. */
	let coreBackfill = $state(false);
	let coreBackfillDays = $state(7);

	function toggleCoreHours() {
		if (org?.coreHoursEnabled) return saveSettings({ coreHoursEnabled: false }, t('orgSettings.coreHours.failed'));
		return saveSettings(
			{ coreHoursEnabled: true, ...(coreBackfill ? { coreHoursBackfillDays: coreBackfillDays } : {}) },
			t('orgSettings.coreHours.failed')
		);
	}

	function saveCoreHoursTolerance(e: Event) {
		const val = Number((e.currentTarget as HTMLInputElement).value);
		if (!Number.isInteger(val) || val < 0 || val > 120) {
			toast.error(t('orgSettings.coreHours.toleranceInvalid'));
			return;
		}
		saveSettings({ coreHoursToleranceMinutes: val }, t('orgSettings.coreHours.failed'));
	}

	let pauseRules = $derived(org?.pauseRules ? [...org.pauseRules].sort((a, b) => (a.minHours ?? 0) - (b.minHours ?? 0)) : []);

	function ruleInvalid(minHours: number, pauseMinutes: number): string {
		if (!(minHours > 0) || minHours > 24) return t('orgSettings.pause.invalidHours');
		if (!(pauseMinutes >= 1) || !Number.isInteger(pauseMinutes)) return t('orgSettings.pause.invalidMinutes');
		return '';
	}

	function toggleAddRule() {
		showAddRule = !showAddRule;
		addRuleError = '';
	}

	async function addPauseRule(e: Event) {
		e.preventDefault();
		addRuleError = ruleInvalid(newRuleMinHours, newRulePauseMinutes);
		if (addRuleError) return;
		addingRule = true;
		try {
			await pauseRulesApi.apiV1OrganizationsSlugPauseRulesPost(orgSlug, {
				minHours: newRuleMinHours,
				pauseMinutes: newRulePauseMinutes
			});
			toast.success(t('orgSettings.pause.added'));
			await reloadOrg();
			showAddRule = false;
			newRuleMinHours = 6;
			newRulePauseMinutes = 30;
		} catch (err) {
			addRuleError = extractErrorMessage(err, t('orgSettings.pause.addFailed'));
		} finally {
			addingRule = false;
		}
	}

	function startEditRule(rule: PauseRuleResponse) {
		editingRuleId = rule.id ?? null;
		editRuleMinHours = rule.minHours ?? 0;
		editRulePauseMinutes = rule.pauseMinutes ?? 0;
		editRuleError = '';
	}

	async function saveEditRule(e: Event, ruleId: number) {
		e.preventDefault();
		editRuleError = ruleInvalid(editRuleMinHours, editRulePauseMinutes);
		if (editRuleError) return;
		editingRuleSaving = true;
		try {
			await pauseRulesApi.apiV1OrganizationsSlugPauseRulesRuleIdPut(orgSlug, ruleId, {
				minHours: editRuleMinHours,
				pauseMinutes: editRulePauseMinutes
			});
			toast.success(t('orgSettings.pause.saved'));
			await reloadOrg();
			editingRuleId = null;
		} catch (err) {
			editRuleError = extractErrorMessage(err, t('orgSettings.pause.saveFailed'));
		} finally {
			editingRuleSaving = false;
		}
	}

	async function deleteRule(rule: PauseRuleResponse) {
		const ok = await confirmDialog({
			title: t('orgSettings.pause.deleteTitle'),
			message: t('orgSettings.pause.deleteMessage', { hours: formatNumber(rule.minHours ?? 0), minutes: rule.pauseMinutes ?? 0 }),
			confirmLabel: t('common.delete'),
			danger: true
		});
		if (!ok) return;
		try {
			await pauseRulesApi.apiV1OrganizationsSlugPauseRulesRuleIdDelete(orgSlug, rule.id!);
			toast.success(t('orgSettings.pause.deleted'));
			await reloadOrg();
		} catch (err) {
			toast.error(err, t('orgSettings.pause.deleteFailed'));
		}
	}
</script>

<svelte:head>
	<title>{t('common.pageTitle', { page: org ? `${canEdit ? t('orgSettings.titleAdmin') : t('orgSettings.titleMember')} – ${org.name}` : t('orgSettings.titleAdmin') })}</title>
</svelte:head>

{#snippet settingInfo(label: string, description: string)}
	<div class="min-w-0 flex-1 basis-60">
		<div class="font-semibold text-base-content mb-0.5">{label}</div>
		<div class="text-sm text-base-content/70 max-w-[400px]">{description}</div>
	</div>
{/snippet}

{#snippet pauseRuleText(rule: PauseRuleResponse)}
	<strong>&ge; {formatNumber(rule.minHours ?? 0)} h</strong> {t('orgSettings.pause.tracked')} &rarr; <strong>{t('orgSettings.pause.minutes', { value: rule.pauseMinutes ?? 0 })}</strong> {t('orgSettings.pause.deducted')}
{/snippet}

<div class="max-w-5xl mx-auto sm:px-6 pb-6">
	{#if loading}
		<Skeleton lines={4} />
	{:else if error}
		<div class="alert alert-error">{error}</div>
	{:else if org}
		<h1 class="text-2xl font-bold text-base-content mb-1">{canEdit ? t('orgSettings.titleAdmin') : t('orgSettings.titleMember')}</h1>
		<p class="text-base-content/70 text-sm mb-4 leading-relaxed">
			{canEdit ? t('orgSettings.introAdmin') : t('orgSettings.introMember')}
		</p>

		<!-- Jump to a topic -->
		<nav class="flex flex-wrap gap-2 mb-6" aria-label={t('orgSettings.topics.jump')}>
			{#each topicIds as id (id)}
				<a href="#topic-{id}" class="btn btn-outline btn-sm rounded-full">{t(`orgSettings.topics.${id}.title`)}</a>
			{/each}
		</nav>

		<RuleHistory {orgSlug} recent />

		{#snippet topicHeader(id: TopicId)}
			<h2 id="topic-{id}" class="text-lg font-bold text-base-content m-0 scroll-mt-20">{t(`orgSettings.topics.${id}.title`)}</h2>
			<p class="text-sm text-base-content/70 mt-0.5 mb-3">{t(`orgSettings.topics.${id}.intro`)}</p>
		{/snippet}

		{#if canEdit}
			{#snippet adminRow(ts: TopicSetting)}
				{@const raw = (org as Record<string, any>)[ts.key]}
				<div class="flex items-center justify-between gap-4 p-4 border-b border-base-200 last:border-b-0 flex-wrap">
					<div class="min-w-0 flex-1 basis-60">
						<div class="font-semibold text-base-content mb-0.5">{ts.label}</div>
						<div class="text-sm text-base-content/70 max-w-[440px]">{ts.description}</div>
						{#if groupOverrides(ts.key)}
							<div class="text-xs text-base-content/70 mt-1" data-testid="group-overrides">{groupOverrides(ts.key)}</div>
						{/if}
					</div>
					{#if ts.toggle}
						<input
							type="checkbox"
							class="toggle toggle-primary shrink-0"
							role="switch"
							checked={!!raw}
							aria-checked={!!raw}
							aria-label={ts.label}
							disabled={settingsSaving}
							onchange={(e) => { e.currentTarget.checked = !!raw; toggleSetting(ts.key); }}
						/>
					{:else}
						<ModeSelector
							options={ts.key === 'joinPolicy' ? joinPolicyOptions() : ruleModeOptions()}
							value={parseRuleMode(raw)}
							onselect={(v) => setSetting(ts.key, v as number)}
							disabled={settingsSaving}
						/>
					{/if}
				</div>
			{/snippet}

			{#each topics as topic (topic.id)}
				<section class="mb-8" aria-labelledby="topic-{topic.id}">
					{@render topicHeader(topic.id)}
					<div class="bg-base-100 border border-base-300 rounded-xl overflow-hidden">
						{#each topic.settings as ts (ts.key)}{@render adminRow(ts)}{/each}
					</div>
					{#if topic.id === 'time'}
				<!-- Pause Rules -->
				{#if org.autoPauseEnabled}
					<div class="mt-4">
						<div class="flex items-center justify-between gap-2 mb-4 flex-wrap">
							<h3 class="text-base font-bold text-base-content/70 m-0">{t('orgSettings.pause.title')}</h3>
							<button class="btn btn-primary btn-sm" onclick={toggleAddRule} aria-expanded={showAddRule}>
								{showAddRule ? t('common.cancel') : t('orgSettings.pause.add')}
							</button>
						</div>

						{#if showAddRule}
							<div class="bg-base-200/50 p-4 rounded-lg mb-4 border border-base-300">
								{#if addRuleError}
									<div class="alert alert-error mb-4 text-sm" role="alert">{addRuleError}</div>
								{/if}
								<form onsubmit={addPauseRule} class="flex gap-2 items-center flex-wrap" novalidate>
									<div class="flex items-center gap-1.5">
										<label for="new-rule-hours" class="text-sm text-base-content/70 font-medium whitespace-nowrap">{t('orgSettings.pause.whenTracked')}</label>
										<input id="new-rule-hours" type="number" class="input input-xs w-[70px] text-center" step="0.5" min="0.5" max="24" bind:value={newRuleMinHours} required disabled={addingRule} />
										<span class="text-sm text-base-content/70 whitespace-nowrap">{t('orgSettings.pause.hours')}</span>
									</div>
									<div class="flex items-center gap-1.5">
										<label for="new-rule-pause" class="text-sm text-base-content/70 font-medium whitespace-nowrap">{t('orgSettings.pause.deduct')}</label>
										<input id="new-rule-pause" type="number" class="input input-xs w-[70px] text-center" min="1" step="1" bind:value={newRulePauseMinutes} required disabled={addingRule} />
										<span class="text-sm text-base-content/70 whitespace-nowrap">{t('orgSettings.pause.minPause')}</span>
									</div>
									<button type="submit" class="btn btn-primary btn-sm" disabled={addingRule}>
										{addingRule ? t('common.adding') : t('orgSettings.pause.addSubmit')}
									</button>
								</form>
							</div>
						{/if}

						{#if pauseRules.length === 0}
							<p class="text-base-content/70">{t('orgSettings.pause.empty')}</p>
						{:else}
							<ul class="bg-base-100 border border-base-300 rounded-xl overflow-hidden">
								{#each pauseRules as rule (rule.id)}
									<li class="flex items-center justify-between p-3 border-b border-base-200 last:border-b-0 flex-wrap gap-2">
										{#if editingRuleId === rule.id}
											<form onsubmit={(e) => saveEditRule(e, rule.id!)} class="flex items-center gap-3 flex-wrap w-full" novalidate>
												{#if editRuleError}
													<div class="alert alert-error text-sm w-full" role="alert">{editRuleError}</div>
												{/if}
												<div class="flex items-center gap-1.5">
													<label for="edit-rule-hours" class="text-sm text-base-content/70 font-medium whitespace-nowrap">{t('orgSettings.pause.whenTracked')}</label>
													<input id="edit-rule-hours" type="number" class="input input-xs w-[70px] text-center" step="0.5" min="0.5" max="24" bind:value={editRuleMinHours} disabled={editingRuleSaving} />
													<span class="text-sm text-base-content/70 whitespace-nowrap">{t('orgSettings.pause.hoursShort')}</span>
												</div>
												<div class="flex items-center gap-1.5">
													<label for="edit-rule-pause" class="text-sm text-base-content/70 font-medium whitespace-nowrap">{t('orgSettings.pause.deduct')}</label>
													<input id="edit-rule-pause" type="number" class="input input-xs w-[70px] text-center" min="1" step="1" bind:value={editRulePauseMinutes} disabled={editingRuleSaving} />
													<span class="text-sm text-base-content/70 whitespace-nowrap">{t('orgSettings.pause.min')}</span>
												</div>
												<div class="flex items-center gap-1.5">
													<button type="submit" class="btn btn-primary btn-sm" disabled={editingRuleSaving}>{editingRuleSaving ? t('common.saving') : t('common.save')}</button>
													<button type="button" class="btn btn-ghost btn-sm" onclick={() => (editingRuleId = null)}>{t('common.cancel')}</button>
												</div>
											</form>
										{:else}
											<div class="text-[0.9375rem] text-base-content/70">{@render pauseRuleText(rule)}</div>
											<div class="flex items-center gap-1.5">
												<button class="btn btn-ghost btn-sm" onclick={() => startEditRule(rule)}>{t('common.edit')}</button>
												<button class="btn btn-ghost btn-xs text-error" title={t('orgSettings.pause.deleteLabel')} aria-label={t('orgSettings.pause.deleteLabel')} onclick={() => deleteRule(rule)}>&times;</button>
											</div>
										{/if}
									</li>
								{/each}
							</ul>
							<p class="text-sm text-base-content/60 mt-2">{t('orgSettings.pause.capHint')}</p>
						{/if}
					</div>
				{/if}
				<!-- Core working hours (Kernarbeitszeit) -->
				<div class="bg-base-200/50 rounded-lg p-4 mt-4 border border-base-300" data-testid="core-hours-settings">
					<div class="flex items-center justify-between gap-4 flex-wrap">
						{@render settingInfo(t('orgSettings.coreHours.label'), t('orgSettings.coreHours.description'))}
						<input
							type="checkbox"
							class="toggle toggle-primary shrink-0"
							role="switch"
							checked={!!org.coreHoursEnabled}
							aria-checked={!!org.coreHoursEnabled}
							aria-label={t('orgSettings.coreHours.label')}
							disabled={settingsSaving}
							onchange={(e) => { e.currentTarget.checked = !!org?.coreHoursEnabled; toggleCoreHours(); }}
						/>
					</div>
					<div class="flex items-center gap-2 flex-wrap mt-3 text-sm">
						<label class="flex items-center gap-2">
							<span class="text-base-content/70">{t('orgSettings.coreHours.from')}</span>
							<input id="core-hours-start" type="time" class="input input-sm w-28" value={org.coreHoursStart ?? '09:00'} onchange={saveCoreHoursWindow} disabled={settingsSaving} />
						</label>
						<label class="flex items-center gap-2">
							<span class="text-base-content/70">{t('orgSettings.coreHours.to')}</span>
							<input id="core-hours-end" type="time" class="input input-sm w-28" value={org.coreHoursEnd ?? '15:00'} onchange={saveCoreHoursWindow} disabled={settingsSaving} />
						</label>
						{#if (org.coreHoursEnd ?? '15:00') < (org.coreHoursStart ?? '09:00')}
							<span class="text-xs text-base-content/70" data-testid="core-hours-overnight">{t('orgSettings.coreHours.overnight')}</span>
						{/if}
						<label class="flex items-center gap-2">
							<span class="text-base-content/70">{t('orgSettings.coreHours.tolerance')}</span>
							<input id="core-hours-tolerance" type="number" class="input input-sm w-20 text-center" min="0" max="120" step="1" value={org.coreHoursToleranceMinutes ?? 5} onchange={saveCoreHoursTolerance} disabled={settingsSaving} />
							<span class="text-base-content/70">{t('orgSettings.coreHours.minutes')}</span>
						</label>
					</div>
					{#if !org.coreHoursEnabled}
						<CoreHoursBackfill bind:enabled={coreBackfill} bind:days={coreBackfillDays} disabled={settingsSaving} />
					{/if}
				</div>


					{:else if topic.id === 'absences'}
				<!-- Default Vacation Days -->
				<div class="bg-base-200/50 rounded-lg p-4 mt-4 border border-base-300">
					<div class="flex items-center justify-between gap-4 flex-wrap">
						{@render settingInfo(t('orgSettings.vacationDays.label'), t('orgSettings.vacationDays.description'))}
						<div class="flex items-center gap-2">
							<input
								id="default-vacation-days"
								type="number"
								class="input input-sm w-20 text-center"
								step="0.5"
								min="0"
								max="365"
								value={org.defaultVacationDays ?? 0}
								aria-label={t('orgSettings.vacationDays.label')}
								onchange={saveDefaultVacationDays}
								disabled={settingsSaving}
							/>
							<span class="text-sm text-base-content/70">{t('orgSettings.vacationDays.unit')}</span>
						</div>
					</div>
				</div>

				<VacationCarryOverSettings {org} disabled={settingsSaving} save={(patch) => saveSettings(patch)} />

				<!-- Custom Absence Types -->
				<div class="mt-6">
					<div class="flex items-center justify-between gap-3 mb-4 flex-wrap">
						<div class="min-w-0 flex-1 basis-60">
							<h3 class="text-base font-bold text-base-content/70 m-0">{t('orgSettings.absenceTypes.title')}</h3>
							<p class="text-sm text-base-content/70 m-0">{t('orgSettings.absenceTypes.intro')}</p>
						</div>
						<button class="btn btn-primary btn-sm" onclick={toggleAddType} aria-expanded={showAddType}>
							{showAddType ? t('common.cancel') : t('orgSettings.absenceTypes.add')}
						</button>
					</div>

					{#if absenceTypesError}
						<div class="alert alert-error mb-4 text-sm" role="alert">
							<span>{absenceTypesError}</span>
							<button class="btn btn-sm" onclick={loadAbsenceTypes}>{t('common.retry')}</button>
						</div>
					{/if}

					{#if showAddType}
						<form onsubmit={addAbsenceType} class="bg-base-200/50 p-4 rounded-lg mb-4 border border-base-300 flex gap-3 items-end flex-wrap" novalidate>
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

					{#if absenceTypes.length === 0}
						{#if !absenceTypesError}
							<p class="text-base-content/70">{t('orgSettings.absenceTypes.empty')}</p>
						{/if}
					{:else}
						<ul class="bg-base-100 border border-base-300 rounded-xl overflow-hidden">
							{#each absenceTypes as at (at.id)}
								<li class="flex items-center justify-between p-3 border-b border-base-200 last:border-b-0 flex-wrap gap-2">
									<div class="flex items-center gap-2 min-w-[160px]">
										<span class="w-3 h-3 rounded-full shrink-0" style="background: {safeColor(at.color)}" aria-hidden="true"></span>
										<span class="font-semibold text-sm">{at.name}</span>
										{#if at.countsAsVacation}<span class="badge badge-xs badge-info badge-outline">{t('orgSettings.absenceTypes.vacationBudget')}</span>{/if}
									</div>
									<div class="flex items-center gap-2 flex-wrap">
										<select
											class="select select-xs"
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
								</li>
							{/each}
						</ul>
					{/if}
				</div>


					{/if}
				</section>
			{/each}

			<section class="mb-8" aria-labelledby="topic-visibility">
				{@render topicHeader('visibility')}
				<!-- Member visibility matrix -->
				<div data-testid="visibility-settings">
										<p class="text-sm text-base-content/70 mb-3">{t('visibility.intro')}</p>
					<VisibilityMatrix mode="org" org={org.visibility} disabled={settingsSaving} onorgchange={saveVisibility} />
					<div class="mt-3 p-3 rounded-lg bg-base-200/50 border border-base-300 text-sm">
						{#if permGroups.length > 0}
							<label class="flex items-center gap-2 flex-wrap mb-2">
								<span class="text-base-content/70">{t('visibility.previewGroup')}</span>
								<select class="select select-sm max-w-full" bind:value={previewGroupId}>
									<option value={null}>{t('visibility.previewNoGroup')}</option>
									{#each permGroups as col (col.group.id)}
										<option value={col.group.id}>{col.group.name}</option>
									{/each}
								</select>
							</label>
						{/if}
						<p class="m-0" aria-live="polite" data-testid="visibility-preview">
							{previewSentence(org.visibility, previewGroup ? { name: previewGroup.group.name, visibility: previewGroup.perms.visibility } : null)}
						</p>
						<p class="m-0 mt-1 text-xs text-base-content/70">{t('visibility.preview.othersNote')}</p>
					</div>
				</div>


			</section>

			<section class="mb-8" aria-labelledby="topic-groups">
				{@render topicHeader('groups')}
				<!-- Unified Permissions Overview -->
				<div class="mt-6">
					<div class="flex items-center justify-between gap-2 mb-1 flex-wrap">
						<span></span>
						<a href="/organizations/{orgSlug}/groups" class="btn btn-ghost btn-xs">{t('orgSettings.matrix.openGroups')}</a>
					</div>
					<p class="text-sm text-base-content/70 mb-3">
						{t('orgSettings.matrix.intro')} <span class="italic">{t('orgSettings.matrix.cycle')}</span>.
					</p>
					{#if permGroupsError}
						<div class="alert alert-error text-sm mb-3" role="alert">
							<span>{permGroupsError}</span>
							<button class="btn btn-sm" onclick={loadPermGroups}>{t('common.retry')}</button>
						</div>
					{/if}
					{#if permGroupsLoading}
						<p class="text-base-content/70 text-sm">{t('orgSettings.matrix.loadingGroups')}</p>
					{:else}
						<div class="overflow-x-auto bg-base-100 border border-base-300 rounded-xl">
							<table class="table table-sm">
								<thead>
									<tr>
										<th class="bg-base-200/50 text-xs">{t('orgSettings.matrix.permission')}</th>
										<th class="bg-base-200/50 text-center text-xs">{t('orgSettings.matrix.organization')}</th>
										{#each permGroups as col (col.group.id)}
											<th class="bg-base-200/50 text-center text-xs">
												<span class="inline-flex items-center gap-1.5">
													<span class="w-2.5 h-2.5 rounded-full shrink-0" style="background: {safeColor(col.group.color)}" aria-hidden="true"></span>
													{col.group.name}
												</span>
											</th>
										{/each}
									</tr>
								</thead>
								<tbody>
									<tr><td colspan={2 + permGroups.length} class="text-[10px] font-semibold uppercase tracking-wide text-base-content/70 bg-base-200/30 py-1">{t('orgSettings.matrix.rulesSection')}</td></tr>
									{#each matrixRuleRows as row (row.key)}
										{@const orgBadge = matrixBadge((org as Record<string, any>)[row.key])}
										<tr>
											<td class="font-medium text-sm whitespace-nowrap">{row.label}</td>
											<td class="text-center">
												<button class="badge badge-sm cursor-pointer {orgBadge.cls}" title={t('orgSettings.matrix.orgCellTitle')} onclick={() => cycleOrgMatrixCell(row.key)} disabled={settingsSaving}>
													{orgBadge.label}
												</button>
											</td>
											{#each permGroups as col (col.group.id)}
												{@const raw = (col.perms as Record<string, any>)[row.key]}
												<td class="text-center">
													{#if raw == null}
														<button class="badge badge-sm badge-ghost cursor-pointer" title={t('orgSettings.matrix.inheritTitle')} onclick={() => cycleGroupMatrixCell(col, row.key)} disabled={permSaving}>
															↳ {orgBadge.label}
														</button>
													{:else}
														<button class="badge badge-sm cursor-pointer {matrixBadge(raw).cls}" title={t('orgSettings.matrix.overrideTitle')} onclick={() => cycleGroupMatrixCell(col, row.key)} disabled={permSaving}>
															{matrixBadge(raw).label}
														</button>
													{/if}
												</td>
											{/each}
										</tr>
									{/each}

									<tr><td colspan={2 + permGroups.length} class="text-[10px] font-semibold uppercase tracking-wide text-base-content/70 bg-base-200/30 py-1">{t('orgSettings.matrix.capabilitiesSection')}</td></tr>
									{#each matrixCapabilityRows as row (row.key)}
										<tr>
											<td class="font-medium text-sm whitespace-nowrap">{row.label}</td>
											<td class="text-center text-xs text-base-content/70" title={t('orgSettings.matrix.alwaysTitle')}>{t('orgSettings.matrix.always')}</td>
											{#each permGroups as col (col.group.id)}
												{@const enabled = (col.perms as Record<string, any>)[row.key] === true}
												<td class="text-center">
													<button
														class="badge badge-sm cursor-pointer {enabled ? 'badge-success' : 'badge-ghost'}"
														title={t('orgSettings.matrix.capabilityTitle')}
														aria-pressed={enabled}
														onclick={() => toggleGroupCapability(col, row.key)}
														disabled={permSaving}
													>
														{enabled ? t('orgSettings.matrix.enabled') : t('orgSettings.matrix.disabled')}
													</button>
												</td>
											{/each}
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
						{#if permGroups.length === 0 && !permGroupsError}
							<p class="text-base-content/70 text-sm mt-2">{t('orgSettings.matrix.noGroups')}</p>
						{/if}
					{/if}
				</div>


			</section>
		{:else}
			<!-- ==================== Member: what applies to you ==================== -->
			{#each topics as topic (topic.id)}
				<section class="mb-8" aria-labelledby="topic-{topic.id}">
					{@render topicHeader(topic.id)}
					<ul class="m-0 p-0 list-none bg-base-100 border border-base-300 rounded-xl overflow-hidden">
						{#each topic.settings as ts (ts.key)}
							{@const applied = appliedSetting(ts.key, perms, org)}
							<li class="flex items-center justify-between gap-4 p-4 border-b border-base-200 last:border-b-0 flex-wrap" data-testid="applied-{ts.key}">
								<div class="min-w-0 flex-1 basis-60">
									<div class="font-semibold text-base-content mb-0.5">{ts.label}</div>
									<div class="text-sm text-base-content/70 max-w-[440px]">{ts.description}</div>
								</div>
								<div class="text-sm text-right">
									<span class="text-base-content/70">{t('orgSettings.topics.appliesToYou')}</span>
									<span class="badge {applied.badge}">{applied.label}</span>
									{#if applied.fromGroup}<div class="text-xs text-base-content/70 mt-1">{t('orgSettings.topics.fromYourGroup')}</div>{/if}
								</div>
							</li>
						{/each}
						{#if topic.id === 'absences'}
							<li class="flex items-center justify-between gap-4 p-4 border-b border-base-200 last:border-b-0 flex-wrap" data-testid="applied-carry-over">
								<div class="min-w-0 flex-1 basis-60">
									<div class="font-semibold text-base-content mb-0.5">{t('orgSettings.carryOver.label')}</div>
									<div class="text-sm text-base-content/70 max-w-[440px]">{t(`orgSettings.carryOver.modeHints.${org.vacationCarryOverMode === 'None' || org.vacationCarryOverMode === 'Unlimited' ? org.vacationCarryOverMode : 'UntilDate'}`)}</div>
								</div>
								<div class="text-sm text-right">
									<span class="text-base-content/70">{t('orgSettings.topics.appliesToYou')}</span>
									<span class="badge badge-ghost">{carryOverRuleText(org)}</span>
								</div>
							</li>
						{/if}
					</ul>
				</section>
			{/each}
			<section class="mb-8" aria-labelledby="topic-visibility">
				{@render topicHeader('visibility')}
				<VisibilityMatrix mode="readonly" org={org.visibility} />
				{#if org.autoPauseEnabled}
					<div class="mt-6 pt-4 border-t border-base-300">
						<h3 class="text-base font-bold text-base-content mb-3">{t('orgSettings.pause.title')}</h3>
						{#if pauseRules.length === 0}
							<p class="text-base-content/70">{t('orgSettings.pause.emptyMember')}</p>
						{:else}
							<ul class="flex flex-col gap-2">
								{#each pauseRules as rule (rule.id)}
									<li class="p-2 bg-base-200/50 border border-base-300 rounded-lg text-sm text-base-content/80">{@render pauseRuleText(rule)}</li>
								{/each}
							</ul>
							<p class="text-sm text-base-content/60 mt-2">{t('orgSettings.pause.capHint')}</p>
						{/if}
					</div>
				{/if}
			</section>
		{/if}

		<UnfoldLine id="changes" title={t('ruleChanges.title')} value={t('ruleChanges.value')}><RuleHistory {orgSlug} /></UnfoldLine>
	{/if}
</div>
