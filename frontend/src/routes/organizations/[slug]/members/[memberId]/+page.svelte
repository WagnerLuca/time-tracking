<script lang="ts">
	import Skeleton from '$lib/components/Skeleton.svelte';
	import { getOrgDetail } from '$lib/stores/orgDetail';
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { auth } from '$lib/stores/auth.svelte';
	import { toast } from '$lib/stores/toast.svelte';
	import { t } from '$lib/i18n';
	import { workScheduleApi, absenceDayApi, groupApi } from '$lib/apiClient';
	import { extractErrorMessage, getErrorStatus } from '$lib/utils/errorHandler';
	import { canGrantAccountant, isOrgAdmin } from '$lib/utils/orgRules';
	import { canSee } from '$lib/utils/visibility';
	import MemberCalendar from '$lib/components/MemberCalendar.svelte';
	import WorkSchedulePlan from '$lib/components/WorkSchedulePlan.svelte';
	import InitialOvertimeEditor from '$lib/components/InitialOvertimeEditor.svelte';
	import MemberHeader from '$lib/components/member/MemberHeader.svelte';
	import UnfoldLine from '$lib/components/UnfoldLine.svelte';
	import { formatNumber } from '$lib/utils/formatters';
	import { vacationTotal } from '$lib/utils/vacation';
	import MemberReports from '$lib/components/member/MemberReports.svelte';
	import MemberAbsences from '$lib/components/member/MemberAbsences.svelte';
	import MemberPermissions from '$lib/components/member/MemberPermissions.svelte';
	import MemberVacation from '$lib/components/member/MemberVacation.svelte';
	import MemberCards from '$lib/components/member/MemberCards.svelte';
	import MemberPersonnelNumber from '$lib/components/member/MemberPersonnelNumber.svelte';
	import MemberAccountant from '$lib/components/member/MemberAccountant.svelte';
	import type {
		OrganizationDetailResponse,
		OrganizationMemberResponse,
		WorkScheduleResponse,
		AbsenceTypeDefinitionResponse,
		EffectivePermissionsResponse
	} from '$lib/api';

	const orgSlug = $derived(page.params.slug ?? '');
	const memberId = $derived(parseInt(page.params.memberId ?? '0', 10));

	let org = $state<OrganizationDetailResponse | null>(null);
	let calendar = $state<ReturnType<typeof MemberCalendar> | undefined>();
	let member = $state<OrganizationMemberResponse | null>(null);
	let loading = $state(true);
	let error = $state('');

	let absenceTypes = $state<AbsenceTypeDefinitionResponse[]>([]);
	let memberPerms = $state<EffectivePermissionsResponse | null>(null);
	let schedule = $state<WorkScheduleResponse | null>(null);

	let myRole = $derived(org?.members?.find((m) => m.id === auth.user?.id)?.role ?? null);
	let isAdmin = $derived(isOrgAdmin(myRole));
	let isSelf = $derived(auth.user?.id === memberId);
	let memberName = $derived(member ? `${member.firstName ?? ''} ${member.lastName ?? ''}`.trim() : '');

	// What the backend lets the caller see about this member (self and admins: everything, admins'
	// view of tracked times per the org setting; others per the visibility matrix and group admin rights)
	let canViewTime = $derived(canSee(member, 'TrackedTime'));
	let canViewSchedule = $derived(canSee(member, 'WorkSchedule'));
	let canViewAbsences = $derived(isAdmin || canSee(member, 'Vacation') || canSee(member, 'SickDays') || canSee(member, 'OtherAbsences'));

	// Admin corrections of the member's entries: the backend's rule (org admins; group admins whose group may approve time edits)
	let canCorrect = $derived(!isSelf && !!member?.canCorrectEntries);

	$effect(() => {
		if (!orgSlug || !memberId) return;
		untrack(() => loadAll());
	});

	/** 403 just means "not visible to you" → no toast; anything else is reported. */
	function reportUnlessForbidden(err: unknown, fallback: string) {
		if (getErrorStatus(err) !== 403) toast.error(err, fallback);
	}

	async function loadAll() {
		loading = true;
		error = '';
		memberPerms = null;
		try {
			await loadOrg();
			if (!member) error = t('memberDetail.notFound');
		} catch (err) {
			error = extractErrorMessage(err, t('memberDetail.loadFailed'));
		} finally {
			loading = false;
		}
		if (!member) return;
		loadAbsenceTypes();
		loadMemberPerms();
		if (canViewSchedule) loadSchedule();
	}

	async function loadOrg(fresh = false) {
		const data = await getOrgDetail(orgSlug, { fresh });
		org = data;
		member = data.members?.find((m) => m.id === memberId) ?? null;
	}

	/** Refresh org + member after a change without the page-level spinner. */
	async function reloadOrg() {
		try {
			await loadOrg(true);
		} catch (err) {
			toast.error(err, t('memberDetail.reloadFailed'));
		}
	}

	async function loadAbsenceTypes() {
		try {
			const { data } = await absenceDayApi.apiV1OrganizationsSlugAbsenceTypesGet(orgSlug);
			absenceTypes = data;
		} catch (err) {
			absenceTypes = [];
			toast.error(err, t('memberDetail.absenceTypesFailed'));
		}
	}

	async function loadMemberPerms() {
		try {
			const { data } = await groupApi.apiV1OrganizationsSlugMembersMemberIdEffectivePermissionsGet(orgSlug, memberId);
			memberPerms = data;
		} catch (err) {
			reportUnlessForbidden(err, t('memberDetail.permissionsFailed'));
		}
	}

	/** The current schedule carries the initial overtime; the schedule card loads its own data (and shows its errors). */
	async function loadSchedule() {
		try {
			const { data } = await workScheduleApi.apiV1OrganizationsSlugMembersMemberIdWorkScheduleGet(orgSlug, memberId);
			schedule = data;
		} catch {
			schedule = null;
		}
	}
</script>

<svelte:head>
	<title>{t('common.pageTitle', { page: memberName || t('memberDetail.pageTitle') })}</title>
</svelte:head>

<div class="mx-auto max-w-160">
	<a href="/team" class="mb-3 inline-flex min-h-11 items-center gap-1 font-medium text-base-content/75 no-underline hover:text-base-content"><span aria-hidden="true">‹</span> {t('nav.team')}</a>

	{#if loading}
		<Skeleton />
	{:else if error}
		<div class="alert alert-error mb-4 text-sm">{error}</div>
	{:else if member}
		<MemberHeader {orgSlug} {member} {isSelf} canManage={isAdmin && !isSelf} callerIsOwner={myRole === 'Owner'} onchanged={reloadOrg} />

		{#if canViewTime}
			{#key `${orgSlug}-${memberId}`}
				<MemberCalendar bind:this={calendar} {orgSlug} orgId={org?.id} userId={memberId} {isSelf} {canCorrect} orgDetail={org} onchanged={reloadOrg} />
			{/key}
		{/if}

		<div class={canViewTime ? 'mt-10' : ''}>
			{#if canViewSchedule}
				<UnfoldLine id="schedule" title={t('company.mine.schedule')} value={schedule?.weeklyWorkHours ? t('common.perWeek', { value: formatNumber(schedule.weeklyWorkHours) }) : t('company.mine.noSchedule')}>
					<WorkSchedulePlan {orgSlug} {memberId} {isAdmin} onchanged={async () => { await loadSchedule(); await calendar?.reloadBalance(); }} />
				</UnfoldLine>
			{/if}
			{#if canSee(member, 'VacationBalance')}
				<UnfoldLine id="vacation" title={t('company.mine.vacation')} value={vacationTotal(member) > 0 ? t('company.mine.vacationValue', { left: formatNumber(member.vacationDaysRemaining ?? 0), total: formatNumber(vacationTotal(member)) }) : t('company.mine.noVacation')}>
					<MemberVacation {orgSlug} timeZone={org?.timeZone} {member} canEdit={isAdmin} onchanged={reloadOrg} />
				</UnfoldLine>
			{/if}
			{#if canViewAbsences}
				<UnfoldLine id="absences" title={t('memberDetail.absences.title')} value={t('company.mine.absencesValue')}>
					<MemberAbsences
						{orgSlug}
						userId={memberId}
						title={t('memberDetail.absences.title')}
						canAdd={isAdmin}
						canDelete={isAdmin}
						{isAdmin}
						{absenceTypes}
						showAudit={isSelf || isAdmin}
						onchanged={reloadOrg}
					/>
				</UnfoldLine>
			{/if}
			{#if isSelf || isAdmin}
				<!-- The starting overtime balance is payroll data: the person and admins only -->
				<UnfoldLine id="initial-overtime" title={t('schedule.overtime.title')} value={t('common.hoursShort', { value: formatNumber(schedule?.initialOvertimeHours ?? 0, { signDisplay: 'exceptZero', maximumFractionDigits: 2 }) })}>
					<InitialOvertimeEditor {orgSlug} {memberId} hours={schedule?.initialOvertimeHours ?? 0} editable={isAdmin} onsaved={async () => { await loadSchedule(); await calendar?.reloadBalance(); }} />
				</UnfoldLine>
			{/if}
			{#if canViewTime}
				<UnfoldLine id="reports" title={t('memberDetail.reports.title')} value={t('company.person.reports')}>
					<MemberReports {orgSlug} {memberId} subject={isSelf ? t('memberDetail.reports.subjectSelf') : memberName} />
				</UnfoldLine>
			{/if}
			{#if isAdmin}
				<UnfoldLine id="number" title={t('memberDetail.personnelNumber.title')} value={member.personnelNumber || t('company.person.missing')}>
					<MemberPersonnelNumber {orgSlug} {member} onchanged={reloadOrg} />
				</UnfoldLine>
				{#if canGrantAccountant(myRole, member.role, isSelf)}
					<UnfoldLine id="accountant" title={t('accounting.member.title')} value={member.isAccountant ? t('common.yes') : t('common.no')}>
						<MemberAccountant {orgSlug} {member} onchanged={reloadOrg} />
					</UnfoldLine>
				{/if}
				<UnfoldLine id="cards" title={t('memberDetail.cards.title')} value={t('company.person.cards')}>
					<MemberCards {orgSlug} {memberId} onchanged={reloadOrg} />
				</UnfoldLine>
			{/if}
			{#if (isAdmin || isSelf) && memberPerms}
				<UnfoldLine id="permissions" title={isSelf ? t('memberDetail.permissions.titleSelf') : t('memberDetail.permissions.title')} value={t('company.person.permissions')}>
					<MemberPermissions {orgSlug} perms={memberPerms} {isSelf} canManage={isAdmin} />
				</UnfoldLine>
			{/if}
		</div>
	{/if}
</div>
