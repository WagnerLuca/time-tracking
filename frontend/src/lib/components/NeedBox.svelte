<script lang="ts">
	import { untrack } from 'svelte';
	import { accountingApi, timeTrackingApi } from '$lib/apiClient';
	import type { NotificationResponse, OrganizationDetailResponse, OrgRequestResponse, TimeEntryResponse } from '$lib/api';
	import { auth } from '$lib/stores/auth.svelte';
	import { inbox } from '$lib/stores/inbox.svelte';
	import { invalidateOrgDetail } from '$lib/stores/orgDetail';
	import { orgContext } from '$lib/stores/orgContext.svelte';
	import { toast } from '$lib/stores/toast.svelte';
	import { awayColleagues, shortNames } from '$lib/utils/away';
	import { rangeLabel } from '$lib/utils/calendarDays';
	import { formatMonth, lastClosableMonth, monthKey } from '$lib/utils/closedPeriods';
	import { dateKey, toLocalDateTimeInput } from '$lib/utils/dateHelpers';
	import { toastEntryWarnings } from '$lib/utils/entryEditor.svelte';
	import { formatDate, formatDateShort, formatRequestType, formatTime, parseRequestData } from '$lib/utils/formatters';
	import { noticeTarget, noticeText, noticeTitle } from '$lib/utils/noticeTexts';
	import { canUseAccounting, isOrgAdmin } from '$lib/utils/orgRules';
	import { requestDays } from '$lib/utils/requestDays';
	import { endAfter } from '$lib/utils/workday';
	import DeclineForm from './DeclineForm.svelte';
	import { t, tp } from '$lib/i18n';

	/**
	 * What needs the person, one thing at a time and answered right here: a missing end, a request, an answer, a notice, a
	 * month to close. Nothing open = no box. The whole list is on /inbox.
	 */
	interface Props {
		orgDetail: OrganizationDetailResponse | null;
		/** The caller may change past entries directly (else a missing end is a request in the day's form). */
		canEdit: boolean;
		onchanged?: () => void;
	}
	let { orgDetail, canEdit, onchanged }: Props = $props();

	type Need =
		| { key: string; kind: 'failure'; entry: TimeEntryResponse }
		| { key: string; kind: 'request'; req: OrgRequestResponse }
		| { key: string; kind: 'decision'; req: OrgRequestResponse }
		| { key: string; kind: 'notice'; notice: NotificationResponse }
		| { key: string; kind: 'close'; month: string };

	/** Last month, while an organization that closes its months has not closed it yet. */
	let openMonth = $state<string | null>(null);
	$effect(() => {
		const org = orgDetail;
		const allowed = canUseAccounting(orgContext.selectedOrg);
		untrack(() => checkMonth(org, allowed));
	});
	async function checkMonth(org: OrganizationDetailResponse | null, allowed: boolean) {
		openMonth = null;
		if (!allowed || !org?.closedMonths?.length || !org.slug) return;
		const month = lastClosableMonth(new Date(), org.timeZone);
		if (!org.closedMonths.some((m) => monthKey(m) === month)) openMonth = month;
	}
	let monthIssues = $state<number | null>(null);
	$effect(() => {
		const [slug, month] = [orgDetail?.slug, openMonth];
		monthIssues = null;
		if (!slug || !month) return;
		accountingApi.apiV1OrganizationsSlugAccountingMonthsGet(slug, Number(month.slice(0, 4)))
			.then(({ data }) => {
				const m = (data.months ?? []).find((x) => monthKey(x.month ?? '') === month);
				monthIssues = (m?.failureEntryCount ?? 0) + (m?.pendingRequestCount ?? 0);
			})
			.catch(() => {});
	});

	const needs = $derived<Need[]>([
		...[...inbox.failures].sort((a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? '')).map((entry): Need => ({ key: `f${entry.id}`, kind: 'failure', entry })),
		...inbox.toApprove.map((req): Need => ({ key: `r${req.id}`, kind: 'request', req })),
		...inbox.decisions.map((req): Need => ({ key: `d${req.id}`, kind: 'decision', req })),
		...inbox.notices.map((notice): Need => ({ key: `n${notice.id}`, kind: 'notice', notice })),
		...(openMonth ? [{ key: `m${openMonth}`, kind: 'close', month: openMonth } as Need] : [])
	]);
	let skipped = $state(0);
	const need = $derived(needs.length ? needs[skipped % needs.length] : null);

	let busy = $state(false);
	let declining = $state(false);
	let endTime = $state('');
	$effect(() => {
		void need?.key;
		declining = false;
		endTime = '';
	});

	const slugOf = (id: number) => orgContext.organizations.find((o) => o.organizationId === id)?.slug;
	const orgSuffix = (req: OrgRequestResponse) => (orgContext.organizations.length > 1 && req.organizationName ? ` (${req.organizationName})` : '');

	function requestTitle(req: OrgRequestResponse) {
		const name = req.userFirstName ?? '';
		const days = requestDays(req);
		if (req.type === 'RequestAbsence' && days.length > 0) return t('me.need.wantsOff', { name, range: rangeLabel(days[0], days[days.length - 1]) });
		return t('me.need.asks', { name, type: formatRequestType(req.type) });
	}
	/** The details the title does not already say. */
	const requestLines = (req: OrgRequestResponse) => parseRequestData(req.type, req.requestData).slice(req.type === 'RequestAbsence' ? 1 : 0);

	let away = $state<string[] | null>(null);
	$effect(() => {
		away = null;
		if (need?.kind !== 'request' || need.req.type !== 'RequestAbsence' || need.req.organizationId !== orgDetail?.id) return;
		const { req, key } = need;
		const days = requestDays(req);
		if (days.length === 0 || !req.organizationSlug) return;
		awayColleagues(req.organizationSlug, orgDetail, req.userId, days[0], days[days.length - 1], isOrgAdmin(orgContext.selectedOrg?.role))
			.then((names) => { if (need?.key === key) away = names; })
			.catch(() => {});
	});
	const lockedForLead = $derived(need?.kind === 'request' && !!need.req.closedMonth && !isOrgAdmin(orgContext.organizations.find((o) => o.organizationId === (need as { req: OrgRequestResponse }).req.organizationId)?.role));

	async function act(action: () => Promise<unknown>, fallback: string) {
		busy = true;
		try {
			await action();
			onchanged?.();
		} catch (err) {
			toast.error(err, fallback);
			inbox.load();
		} finally {
			busy = false;
		}
	}

	const saveEnd = (entry: TimeEntryResponse) => act(async () => {
		const { data } = await timeTrackingApi.apiV1TimeTrackingIdPut(entry.id!, { endTime: new Date(endAfter(toLocalDateTimeInput(entry.startTime!), endTime)).toISOString() });
		toast.success(t('entries.saved'));
		toastEntryWarnings(data);
		await inbox.load();
	}, t('entries.saveFailed'));

	const respond = (req: OrgRequestResponse, accept: boolean, reason?: string) => act(async () => {
		const name = `${req.userFirstName ?? ''} ${req.userLastName ?? ''}`.trim();
		await inbox.respond(req, accept, reason);
		invalidateOrgDetail(req.organizationSlug); // e.g. vacation counts, new members
		toast.success(t(accept ? 'inbox.approve.accepted' : 'inbox.approve.declined', { name }));
		inbox.load();
	}, t('inbox.approve.failed'));
</script>

{#if need}
	<section class="mb-11 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-box bg-base-200 p-4 sm:p-5 max-sm:mb-8" aria-label={t('me.need.label')} aria-live="polite" data-testid="need-box">
		{#snippet body(title: string, lines: (string | null | undefined)[])}
			<div class="min-w-0 flex-[1_1_16rem]">
				<p class="m-0 font-semibold break-words">{title}</p>
				{#each lines.filter(Boolean) as line, i (i)}<p class="m-0 text-[0.9375rem] text-base-content/75 break-words">{line}</p>{/each}
			</div>
		{/snippet}

		{#if need.kind === 'failure'}
			{@const entry = need.entry}
			{@const day = dateKey(new Date(entry.startTime!))}
			{@render body(t('me.need.missingEnd', { day: formatDate(day, { weekday: 'long' }) }), [t('me.need.missingEndHint', { date: formatDateShort(day), time: formatTime(entry.startTime!) })])}
			{#if canEdit && entry.organizationId === orgContext.selectedOrgId}
				<form class="flex items-center gap-2 max-sm:w-full" onsubmit={(e) => { e.preventDefault(); if (endTime && !busy) saveEnd(entry); }}>
					<input type="time" class="input w-30 max-sm:flex-1" aria-label={t('me.need.endLabel')} bind:value={endTime} disabled={busy} required />
					<button type="submit" class="btn btn-primary" disabled={busy || !endTime}>{t('common.save')}</button>
				</form>
			{:else}
				<a class="btn btn-primary max-sm:w-full" href="/?date={day}&entry={entry.id}" onclick={() => { if (entry.organizationId && entry.organizationId !== orgContext.selectedOrgId) orgContext.select(entry.organizationId); }}>{t('me.need.fix')}</a>
			{/if}
		{:else if need.kind === 'request'}
			{@const req = need.req}
			{@render body(requestTitle(req) + orgSuffix(req), [
				...requestLines(req),
				req.message && !requestLines(req).some((l) => l.includes(req.message!)) ? `„${req.message}“` : '',
				away ? (away.length ? tp('me.need.alsoAway', away.length, { names: shortNames(away, (names, count) => t('calendar.absence.andMore', { names, count })) }) : t('me.need.nobodyAway')) : '',
				req.closedMonth ? t(lockedForLead ? 'closedPeriods.requestHintLead' : 'closedPeriods.requestHint', { month: formatMonth(req.closedMonth) }) : ''
			])}
			{#if declining}
				<DeclineForm {busy} onconfirm={(reason) => respond(req, false, reason)} oncancel={() => (declining = false)} />
			{:else}
				<div class="flex gap-2 max-sm:w-full">
					<button type="button" class="btn max-sm:flex-1" disabled={busy} onclick={() => (declining = true)}>{t('inbox.approve.decline')}</button>
					<button type="button" class="btn btn-primary max-sm:flex-1" disabled={busy || lockedForLead} onclick={() => respond(req, true)}>{t('me.need.approve')}</button>
				</div>
			{/if}
		{:else if need.kind === 'decision'}
			{@const req = need.req}
			{@render body(t(req.status === 'Accepted' ? 'me.need.accepted' : 'me.need.declined', { type: formatRequestType(req.type) }), [...parseRequestData(req.type, req.requestData).slice(0, 1), req.responseReason ? t('common.reason', { reason: req.responseReason }) : ''])}
			<button type="button" class="btn max-sm:w-full" disabled={busy} onclick={() => act(() => inbox.dismissDecisions([req.id!]), t('inbox.decisions.failed'))}>{t('inbox.decisions.dismiss')}</button>
		{:else if need.kind === 'notice'}
			{@const notice = need.notice}
			{@const target = noticeTarget(notice, inbox.failures, auth.user?.id, slugOf)}
			{@render body(noticeTitle(notice), [noticeText(notice, target.date, auth.user?.id)])}
			<div class="flex gap-2 max-sm:w-full">
				{#if target.href && target.href !== '/'}<a class="btn max-sm:flex-1" href={target.href} onclick={() => inbox.markRead([notice.id!]).catch(() => {})}>{t('inbox.notices.open')}</a>{/if}
				<button type="button" class="btn max-sm:flex-1" disabled={busy} onclick={() => act(() => inbox.markRead([notice.id!]), t('inbox.notices.failed'))}>{t('inbox.notices.done')}</button>
			</div>
		{:else}
			{@render body(t('me.need.monthOpen', { month: formatMonth(need.month) }), [monthIssues == null ? '' : monthIssues ? tp('me.need.monthIssues', monthIssues) : t('me.need.monthReady')])}
			<a class="btn btn-primary max-sm:w-full" href="/organizations/{orgDetail?.slug}/accounting?tab=closing">{t('inbox.notices.open')}</a>
		{/if}

		{#if needs.length > 1}
			<button type="button" class="quiet-link -mb-2 basis-full" onclick={() => skipped++}>{tp('me.need.more', needs.length - 1)}</button>
		{/if}
	</section>
{/if}
