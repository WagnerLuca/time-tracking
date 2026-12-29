<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { absenceDayApi, groupApi, holidayApi } from '$lib/apiClient';
	import { t } from '$lib/i18n';
	import AbsenceDialog from '$lib/components/AbsenceDialog.svelte';
	import AbsenceList from '$lib/components/AbsenceList.svelte';
	import Skeleton from '$lib/components/Skeleton.svelte';
	import TeamMonth from '$lib/components/TeamMonth.svelte';
	import TeamTabs from '$lib/components/TeamTabs.svelte';
	import TeamVacationDays from '$lib/components/TeamVacationDays.svelte';
	import TeamWeekView from '$lib/components/TeamWeekView.svelte';
	import UnfoldLine from '$lib/components/UnfoldLine.svelte';
	import { auth } from '$lib/stores/auth.svelte';
	import { inbox } from '$lib/stores/inbox.svelte';
	import { getOrgDetail } from '$lib/stores/orgDetail';
	import { toast } from '$lib/stores/toast.svelte';
	import { closedMonthSet } from '$lib/utils/closedPeriods';
	import { dateKey, parseDateKey } from '$lib/utils/dateHelpers';
	import { extractErrorMessage, getErrorStatus } from '$lib/utils/errorHandler';
	import { buildGroupTree, flattenGroupTree } from '$lib/utils/groupTree';
	import { isOrgAdmin } from '$lib/utils/orgRules';
	import { fetchAllPages } from '$lib/utils/pagination';
	import { orgYear, vacationTotal } from '$lib/utils/vacation';
	import { canSee } from '$lib/utils/visibility';
	import type {
		AbsenceDayResponse,
		AbsenceTypeDefinitionResponse,
		EffectivePermissionsResponse,
		GroupResponse,
		HolidayResponse,
		OrganizationDetailResponse,
		OrganizationMemberResponse
	} from '$lib/api';

	/** The team's calendar: who is away in the month, or the week with appointments. */
	let org = $state<OrganizationDetailResponse | null>(null);
	const closed = $derived(closedMonthSet(org?.closedMonths));
	let loading = $state(true);
	let error = $state('');

	let myRole = $derived(
		org?.members?.find((m) => m.id === auth.user?.id)?.role ?? null
	);
	let canEdit = $derived(isOrgAdmin(myRole));
	// The matrix shows the viewer no absence kind of anyone else (the absences endpoint returns only their own)
	let seesNoOthers = $derived(
		!!org && !(org.members ?? []).some((m) => m.id !== auth.user?.id && (canSee(m, 'Vacation') || canSee(m, 'SickDays') || canSee(m, 'OtherAbsences')))
	);

	// Effective absence permissions for the current user (org + group overrides)
	let effectivePerms = $state<EffectivePermissionsResponse | null>(null);
	let absenceTypes = $state<AbsenceTypeDefinitionResponse[]>([]);
	let selfAbsenceMode = $derived(effectivePerms?.absenceSelfServiceMode ?? org?.absenceSelfServiceMode ?? 'Allowed');
	let mustRequest = $derived(!canEdit && selfAbsenceMode === 'RequiresApproval');
	let canAddSelf = $derived(!canEdit && selfAbsenceMode === 'Allowed');
	let canOpenDayDialog = $derived(canEdit || canAddSelf || mustRequest);

	// Holidays
	let holidays = $state<HolidayResponse[]>([]);

	// Absences
	let absences = $state<AbsenceDayResponse[]>([]);
	let absencesLoading = $state(false);
	let absencesError = $state('');
	let selectedListYear = $state(new Date().getFullYear());
	/** The month view's month ('YYYY-MM') and its chosen day (today at first), if any. */
	const today = dateKey(new Date());
	let month = $state(today.slice(0, 7));
	let day = $state<string | null>(today);
	/** Where the week and a new absence start: the chosen day, else today or the shown month's first. */
	const startDay = $derived(day ?? (today.startsWith(month) ? today : `${month}-01`));
	/** The year the week or month view needs absences for. */
	let calendarYear = $state(new Date().getFullYear());
	let showDayDialog = $state(false);
	let dayDialogDate = $state('');

	const orgSlug = $derived(page.params.slug ?? '');

	// "Gruppenkalender" (#66): ?group=<id> shows the group and its sub-groups (the backend filters), ?user=<id> one person
	const groupFilter = $derived(Number(page.url.searchParams.get('group')) || null);
	const userFilter = $derived(Number(page.url.searchParams.get('user')) || null);
	let groupOptions = $state<{ group: GroupResponse; depth: number }[]>([]);
	let loadedGroup: number | null = null;

	function setFilter(key: 'group' | 'user', id: number | null) {
		const url = new URL(page.url.href);
		if (id) url.searchParams.set(key, String(id));
		else url.searchParams.delete(key);
		goto(url, { replace: true, reset: false });
	}

	async function loadGroupOptions() {
		try {
			groupOptions = flattenGroupTree(buildGroupTree((await groupApi.apiV1OrganizationsSlugGroupsGet(orgSlug)).data));
		} catch {
			groupOptions = []; // the calendar works without the group filter
		}
	}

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
		absences = [];
		loadedYears = null;
		try {
			const data = await getOrgDetail(orgSlug);
			org = data; // → the effect below loads the absences
						loadGroupOptions();
			loadHolidays();
			loadEffectivePermissions();
			loadAbsenceTypes();
		} catch (err) {
			error = getErrorStatus(err) === 404 ? t('absences.notFound') : extractErrorMessage(err, t('absences.loadOrgFailed'));
		} finally {
			loading = false;
		}
	}

	async function loadEffectivePermissions() {
		try {
			const { data } = await groupApi.apiV1OrganizationsSlugEffectivePermissionsGet(orgSlug);
			effectivePerms = data;
		} catch (err) {
			// The org defaults still apply; group overrides are just not known
			effectivePerms = null;
			toast.error(err, t('absences.loadPermsFailed'));
		}
	}

	async function loadAbsenceTypes() {
		try {
			const { data } = await absenceDayApi.apiV1OrganizationsSlugAbsenceTypesGet(orgSlug);
			absenceTypes = data;
		} catch (err) {
			absenceTypes = [];
			toast.error(err, t('absences.loadTypesFailed'));
		}
	}

	async function reloadOrg() {
		try {
			const data = await getOrgDetail(orgSlug, { fresh: true });
			org = data;
		} catch (err) {
			toast.error(err, t('absences.refreshFailed'));
		}
	}

	/**
	 * The viewer's own holidays (their region and groups, as the server resolves them) around the shown year — colleagues
	 * in another Bundesland may have others, their own calendars show those.
	 */
	let holidaysYear = $state<number | null>(null);
	async function loadHolidays(year = calendarYear) {
		holidaysYear = year;
		try {
			const { data } = await holidayApi.apiV1OrganizationsSlugHolidaysDaysGet(orgSlug, `${year - 1}-12-01`, `${year + 1}-01-31`);
			if (holidaysYear !== year) return;
			holidays = (data.days ?? []).map((d, i) => ({ id: i + 1, organizationId: 0, date: d.date ?? '', name: d.name ?? '', isRecurring: false, isHalfDay: d.isHalfDay ?? false }));
		} catch (err) {
			holidays = [];
			toast.error(err, t('absences.loadHolidaysFailed'));
		}
	}

	/**
	 * Absences are loaded for a range of years — the calendar's and the list's year —
	 * and paged through, so the API's 200-item cap never hides the newest ones.
	 */
	interface YearRange { from: number; to: number }
	let loadedYears = $state<YearRange | null>(null);
	let absencesRequest = 0;
	const neededYears = $derived<YearRange>({ from: Math.min(calendarYear, selectedListYear), to: Math.max(calendarYear, selectedListYear) });

	$effect(() => {
		const years = neededYears;
		const group = groupFilter;
		if (!org) return;
		untrack(() => {
			if (!loadedYears || group !== loadedGroup || years.from < loadedYears.from || years.to > loadedYears.to) loadAbsences(years);
		});
	});

	async function loadAbsences(years: YearRange = loadedYears ?? neededYears) {
		const request = ++absencesRequest;
		const group = (loadedGroup = groupFilter);
		absencesLoading = true;
		absencesError = '';
		// A few days either side: the month grid shows the neighbouring years' first/last week
		const from = `${years.from - 1}-12-25`;
		const to = `${years.to + 1}-01-07`;
		try {
			const items = await fetchAllPages((limit, offset) =>
				absenceDayApi.apiV1OrganizationsSlugAbsencesGet(orgSlug, undefined, from, to, limit, offset, group ?? undefined).then((r) => r.data));
			if (request !== absencesRequest) return;
			absences = items.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
			loadedYears = years;
		} catch (err) {
			if (request !== absencesRequest) return;
			absences = [];
			absencesError = extractErrorMessage(err, t('absences.loadFailed'));
		} finally {
			if (request === absencesRequest) absencesLoading = false;
		}
	}

	function openDayDialog(key: string) {
		dayDialogDate = key;
		showDayDialog = true;
	}

	// Month or week view (#83) and the week's weekend toggle, remembered per user
	const viewKey = `wl-teamcal-view-${auth.user?.id ?? ''}`;
	const savedView = (() => {
		try {
			return JSON.parse(localStorage.getItem(viewKey) ?? '{}') as { view?: string; hideWeekend?: boolean; hours?: boolean };
		} catch {
			return {};
		}
	})();
	let view = $state<'month' | 'week'>(savedView.view === 'week' ? 'week' : 'month');
	let hideWeekend = $state(savedView.hideWeekend === true);
	let hours = $state(savedView.hours === true);
	/** Somebody else's hours are visible to the viewer: only then is there something to switch on. */
	const canShowHours = $derived((org?.members ?? []).some((m) => m.id !== auth.user?.id && canSee(m, 'TrackedTime')));
	$effect(() => {
		const value = JSON.stringify({ view, hideWeekend, hours });
		try {
			localStorage.setItem(viewKey, value);
		} catch {
			// private mode / blocked storage: the choice just is not remembered
		}
	});

	async function onAbsenceSaved(requestMessage?: string) {
		if (requestMessage) {
			toast.success(requestMessage);
			return;
		}
		toast.success(t('absences.saved'));
		await loadAbsences();
		await reloadOrg();
	}

	// Reload when the shown year changes (the grid's overflow days are in the loaded range)
	$effect(() => {
		const year = calendarYear;
		if (org && holidaysYear !== null && year !== holidaysYear) untrack(() => loadHolidays(year));
	});
	let holidayMap = $derived.by(() => {
		const map = new Map<string, HolidayResponse[]>();
		for (const h of holidays) if (h.date) map.set(h.date, [...(map.get(h.date) ?? []), h]);
		return map;
	});
	$effect(() => {
		if (view === 'month') calendarYear = Number(month.slice(0, 4));
	});

	/** The people on the calendar: everyone, or the one from the address (`?user=`). */
	const members = $derived((org?.members ?? []).filter((m) => userFilter === null || m.id === userFilter));
	const person = $derived(userFilter === null ? null : (members[0] ?? null));
	const requests = $derived([...inbox.toApprove, ...inbox.ownOpen.map((r) => ({ ...r, userId: r.userId ?? auth.user?.id }))].filter((r) => r.organizationSlug === orgSlug));
	const vacationMembers = $derived(members.filter((m) => m.vacationVisible && vacationTotal(m) > 0));
	/** A person's page has something to show: their hours, or the caller manages members. */
	const personHref = (m: OrganizationMemberResponse) =>
		canEdit || m.id === auth.user?.id || canSee(m, 'TrackedTime') ? `/organizations/${orgSlug}/members/${m.id}` : null;
	const addLabel = $derived(mustRequest ? t('absences.requestAbsence') : t('absences.addAbsence'));
</script>

<svelte:head>
	<title>{t('common.pageTitle', { page: org ? `${t('absences.title')} – ${org.name}` : t('absences.title') })}</title>
</svelte:head>

<div class="mx-auto max-w-5xl">
	<div class="mb-7"><TeamTabs slug={orgSlug} /></div>

	{#if loading}
		<Skeleton />
	{:else if error}
		<div class="alert alert-error">{error}</div>
	{:else if org}
		<h1 class="sr-only">{t('absences.title')}</h1>
		{#if seesNoOthers}<p role="status" class="m-0 mb-5 text-base-content/75">{t('absences.noOthers')}</p>{/if}
		{#if absencesError}
			<div class="alert alert-error mb-4 max-sm:alert-vertical" role="alert">
				<span>{absencesError}</span>
				<button type="button" class="btn btn-sm" onclick={() => loadAbsences()}>{t('common.retry')}</button>
			</div>
		{/if}

		<div class="mb-5 flex flex-wrap items-center gap-3">
			<div class="seg bg-base-200" role="group" aria-label={t('appointments.view.label')}>
				{#each ['month', 'week'] as const as v (v)}
					<button type="button" aria-pressed={view === v} data-testid="view-toggle-{v}" onclick={() => (view = v)}>{t(`appointments.view.${v}`)}</button>
				{/each}
			</div>
			{#if groupOptions.length > 1 || groupFilter}
				<select id="calendar-group-filter" aria-label={t('absences.group')} value={groupFilter ?? ''} onchange={(e) => setFilter('group', Number(e.currentTarget.value) || null)} class="select w-52">
					<option value="">{t('absences.allGroups')}</option>
					{#each groupOptions as o (o.group.id)}<option value={o.group.id}>{'\u00a0\u00a0'.repeat(o.depth - 1)}{o.group.name}</option>{/each}
				</select>
			{/if}
			{#if person}<button type="button" class="quiet-link" onclick={() => setFilter('user', null)}>{t('absences.onlyPerson', { name: `${person.firstName} ${person.lastName}` })}</button>{/if}
			{#if view === 'month'}
				{#if canShowHours}
					<label class="flex min-h-11 cursor-pointer items-center gap-2"><input type="checkbox" class="toggle" bind:checked={hours} data-testid="show-hours" />{t('absences.showHours')}</label>
				{/if}
				{#if canOpenDayDialog}<button type="button" class="btn btn-primary ml-auto max-sm:w-full" onclick={() => openDayDialog(startDay)}>{addLabel}</button>{/if}
			{/if}
		</div>

		{#if view === 'month'}
			<TeamMonth
				{orgSlug} {members} me={auth.user?.id} {absences} {requests} {holidayMap} {closed} groupId={groupFilter}
				bind:month bind:day showHours={hours && canShowHours} loading={absencesLoading} {personHref}
			/>
		{:else}
			<TeamWeekView
				{orgSlug} {members} me={auth.user?.id} isAdmin={canEdit} {absences} {holidayMap} groupId={groupFilter}
				initialDate={parseDateKey(startDay)} bind:hideWeekend
				onweekchange={(monday) => (calendarYear = monday.getFullYear())}
				onabsence={canOpenDayDialog ? openDayDialog : undefined}
			/>
		{/if}

		<AbsenceDialog
			open={canOpenDayDialog && showDayDialog}
			{orgSlug}
			date={dayDialogDate}
			members={canEdit ? (org.members ?? []) : null}
			isAdmin={canEdit}
			{mustRequest}
			{absenceTypes}
			dayAbsences={absences.filter((a) => a.date === dayDialogDate)}
			onclose={() => (showDayDialog = false)}
			onsaved={onAbsenceSaved}
		/>

		<div class="mt-10">
			{#if canEdit || vacationMembers.length > 0}
				<UnfoldLine id="vacation-days" title={t('absences.balance.title')} value={t('absences.balance.value')}>
					<TeamVacationDays members={vacationMembers} year={orgYear(org.timeZone)} {personHref} />
				</UnfoldLine>
			{/if}
			<UnfoldLine id="list" title={t('absences.list.title')} value={t('absences.list.value')}>
				<AbsenceList
					{orgSlug} {absences} loading={absencesLoading} members={canEdit ? (org.members ?? []) : null} bind:year={selectedListYear}
					canDelete={(userId) => canEdit || (userId === auth.user?.id && selfAbsenceMode === 'Allowed')}
					ondeleted={async () => { await loadAbsences(); await reloadOrg(); }}
				/>
			</UnfoldLine>
		</div>
	{/if}
</div>
