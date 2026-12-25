<script lang="ts">
	import Skeleton from '$lib/components/Skeleton.svelte';
	import { getOrgDetail } from '$lib/stores/orgDetail';
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { auth } from '$lib/stores/auth.svelte';
	import { toast } from '$lib/stores/toast.svelte';
	import { t, tp } from '$lib/i18n';
	import { workScheduleApi, absenceDayApi, notificationsApi, groupApi } from '$lib/apiClient';
	import { extractErrorMessage, getErrorStatus } from '$lib/utils/errorHandler';
	import { formatNumber, holidayRegionLabel } from '$lib/utils/formatters';
	import { vacationTotal } from '$lib/utils/vacation';
	import { isOrgAdmin, ruleMode } from '$lib/utils/orgRules';
	import WorkSchedulePlan from '$lib/components/WorkSchedulePlan.svelte';
	import InitialOvertimeEditor from '$lib/components/InitialOvertimeEditor.svelte';
	import MemberVacation from '$lib/components/member/MemberVacation.svelte';
	import MemberPermissions from '$lib/components/member/MemberPermissions.svelte';
	import CompanySettings from '$lib/components/CompanySettings.svelte';
	import UnfoldLine from '$lib/components/UnfoldLine.svelte';
	import MemberAbsences from '$lib/components/member/MemberAbsences.svelte';
	import type {
		OrganizationDetailResponse,
		WorkScheduleResponse,
		AbsenceTypeDefinitionResponse,
		EffectivePermissionsResponse
	} from '$lib/api';

	const orgSlug = $derived(page.params.slug ?? '');

	let org = $state<OrganizationDetailResponse | null>(null);
	let loading = $state(true);
	let error = $state('');

	let workSchedule = $state<WorkScheduleResponse | null>(null);
	let scheduleError = $state('');
	let scheduleLoaded = $state(false);
	let perms = $state<EffectivePermissionsResponse | null>(null);
	let absenceTypes = $state<AbsenceTypeDefinitionResponse[]>([]);

	let myMember = $derived(org?.members?.find((m) => m.id === auth.user?.id) ?? null);
	let myRole = $derived(myMember?.role ?? null);
	let isAdmin = $derived(isOrgAdmin(myRole));
	let absenceMode = $derived(ruleMode('absenceSelfServiceMode', perms, org));
	let canAddAbsence = $derived(isAdmin || (absenceMode !== null && absenceMode !== 'Disabled'));

	// Unread "organization rules changed" notifications
	let settingsNotificationIds = $state<number[]>([]);

	$effect(() => {
		if (!orgSlug) return;
		untrack(() => loadOrg());
	});

	async function loadOrg() {
		loading = true;
		error = '';
		perms = null;
		settingsNotificationIds = [];
		try {
			const data = await getOrgDetail(orgSlug);
			org = data;
		} catch (err) {
			error = getErrorStatus(err) === 404 ? t('orgHome.notFound') : extractErrorMessage(err, t('orgHome.loadFailed'));
			loading = false;
			return;
		}
		loading = false;
		loadSchedule();
		loadPerms();
		loadAbsenceTypes();
		loadSettingsNotifications();
	}

	/** Reload org data without the page spinner (keeps the scroll position). */
	async function reloadOrg() {
		try {
			const data = await getOrgDetail(orgSlug, { fresh: true });
			org = data;
		} catch (err) {
			toast.error(err, t('orgHome.reloadFailed'));
		}
	}

	async function loadSchedule() {
		scheduleError = '';
		try {
			const { data } = await workScheduleApi.apiV1OrganizationsSlugWorkScheduleGet(orgSlug);
			workSchedule = data;
		} catch (err) {
			workSchedule = null;
			if (getErrorStatus(err) !== 404) scheduleError = extractErrorMessage(err, t('orgHome.scheduleFailed'));
		}
		scheduleLoaded = true;
	}

	async function loadPerms() {
		try {
			const { data } = await groupApi.apiV1OrganizationsSlugEffectivePermissionsGet(orgSlug);
			perms = data;
		} catch (err) {
			// The org defaults still apply (ruleMode falls back to org)
			toast.error(err, t('orgHome.permissionsFailed'));
		}
	}

	async function loadAbsenceTypes() {
		try {
			const { data } = await absenceDayApi.apiV1OrganizationsSlugAbsenceTypesGet(orgSlug);
			absenceTypes = data;
		} catch (err) {
			absenceTypes = [];
			toast.error(err, t('orgHome.absenceTypesFailed'));
		}
	}

	async function loadSettingsNotifications() {
		const orgId = org?.id;
		try {
			const { data } = await notificationsApi.apiV1NotificationsGet(true, 100);
			settingsNotificationIds = (data.items ?? [])
				.filter((n) => n.type === 'SettingsChanged' && n.organizationId === orgId && !n.isRead && n.id != null)
				.map((n) => n.id!);
		} catch {
			// Optional hint banner only; the notification bell in the layout reports its own errors
			settingsNotificationIds = [];
		}
	}

	async function dismissSettingsNotifications() {
		const ids = settingsNotificationIds;
		settingsNotificationIds = [];
		const results = await Promise.allSettled(ids.map((id) => notificationsApi.apiV1NotificationsIdReadPut(id)));
		const failed = results.find((r) => r.status === 'rejected');
		if (failed) toast.error((failed as PromiseRejectedResult).reason, t('orgHome.markReadFailed'));
	}

</script>

<svelte:head>
	<title>{t('common.pageTitle', { page: org?.name ?? t('orgHome.fallbackName') })}</title>
</svelte:head>

<div class="mx-auto max-w-160">
	{#if loading}
		<Skeleton />
	{:else if error}
		<div class="alert alert-error">{error}</div>
	{:else if org}
		<h1 class="m-0 mb-1 text-2xl font-semibold break-words">{org.name}</h1>
		{#if org.description}<p class="m-0 text-base-content/75 break-words">{org.description}</p>{/if}
		<!-- Only http(s) becomes a link: a javascript:/data: URL must never be clickable -->
		{#if org.website && /^https?:\/\//i.test(org.website)}
			<a href={org.website} target="_blank" rel="noopener noreferrer" class="quiet-link break-all">{org.website}</a>
		{/if}

		{#if settingsNotificationIds.length > 0}
			<div role="status" class="my-4 flex flex-wrap items-center gap-3 rounded-box bg-base-200 p-4">
				<p class="m-0 flex-1">{t('orgHome.rulesChangedBefore')} <a href="/organizations/{orgSlug}/settings" class="link font-semibold" onclick={dismissSettingsNotifications}>{t('orgHome.rulesChangedLink')}</a>{t('orgHome.rulesChangedAfter')}</p>
				<button type="button" class="btn" onclick={dismissSettingsNotifications}>{t('inbox.decisions.dismiss')}</button>
			</div>
		{/if}

		{#if isAdmin}
			<CompanySettings {org} isOwner={myRole === 'Owner'} onsaved={reloadOrg} />
		{/if}

		{#if myMember}
			<section class="line-group" aria-labelledby="part-mine">
				<h2 id="part-mine">{t('company.mine.title')}</h2>
				<UnfoldLine id="schedule" title={t('company.mine.schedule')} value={workSchedule?.weeklyWorkHours ? t('common.perWeek', { value: formatNumber(workSchedule.weeklyWorkHours) }) : scheduleLoaded ? t('company.mine.noSchedule') : ''}>
					{#if scheduleError}<div class="alert alert-error text-sm">{scheduleError}</div>{/if}
					<WorkSchedulePlan {orgSlug} mode={workSchedule?.workScheduleChangeMode} onchanged={loadSchedule} />
				</UnfoldLine>
				<UnfoldLine id="my-vacation" title={t('company.mine.vacation')} value={vacationTotal(myMember) > 0 ? t('company.mine.vacationValue', { left: formatNumber(myMember.vacationDaysRemaining ?? 0), total: formatNumber(vacationTotal(myMember)) }) : t('company.mine.noVacation')}>
					<MemberVacation {orgSlug} timeZone={org?.timeZone} member={myMember} canEdit={isAdmin} onchanged={reloadOrg} />
				</UnfoldLine>
				<UnfoldLine id="my-absences" title={t('company.mine.absences')} value={t('company.mine.absencesValue')}>
					<MemberAbsences
						{orgSlug}
						userId={myMember.id!}
						title={t('orgHome.myAbsences')}
						canAdd={canAddAbsence}
						canDelete={isAdmin || absenceMode === 'Allowed'}
						{isAdmin}
						mustRequest={absenceMode === 'RequiresApproval'}
						{absenceTypes}
						onchanged={reloadOrg}
					/>
				</UnfoldLine>
				{#if workSchedule}
					<UnfoldLine id="initial-overtime" title={t('schedule.overtime.title')} value={t('common.hoursShort', { value: formatNumber(workSchedule.initialOvertimeHours ?? 0, { signDisplay: 'exceptZero', maximumFractionDigits: 2 }) })}>
						<InitialOvertimeEditor
							{orgSlug}
							hours={workSchedule.initialOvertimeHours ?? 0}
							editable={workSchedule.initialOvertimeMode === 'Allowed'}
							mode={workSchedule.initialOvertimeMode}
							onsaved={loadSchedule}
						/>
					</UnfoldLine>
				{/if}
				{#if perms}
					<UnfoldLine id="my-rules" title={t('company.mine.rules')} value={org.memberTimeEntryVisibility ? t('company.mine.adminsSee') : t('company.mine.adminsDont')}>
						<MemberPermissions {orgSlug} {perms} isSelf canManage={isAdmin} />
						{#if !isAdmin}<a class="quiet-link" href="/organizations/{orgSlug}/settings">{t('company.mine.allRules')}</a>{/if}
					</UnfoldLine>
				{/if}
			</section>
			{#if !isAdmin}
				<section class="line-group" aria-labelledby="part-company">
					<h2 id="part-company">{t('company.parts.company')}</h2>
					<UnfoldLine id="days-off" title={t('company.daysOff.title')} value={org.holidayRegion ? t('company.daysOff.value', { region: holidayRegionLabel(org.holidayRegion) }) : t('company.daysOff.none')} href="/organizations/{orgSlug}/holidays" />
					<UnfoldLine id="people" title={t('company.people.title')} value={tp('orgs.members', org.members?.length ?? 0)} href="/organizations/{orgSlug}/members" />
					<UnfoldLine id="groups" title={t('company.groups.title')} value={t('company.groups.value')} href="/organizations/{orgSlug}/groups" />
					<UnfoldLine id="export" title={t('company.export.title')} value={t('company.export.value')} href="/organizations/{orgSlug}/export" />
				</section>
			{/if}
		{/if}
	{/if}
</div>
