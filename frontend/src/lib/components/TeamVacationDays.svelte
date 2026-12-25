<script lang="ts">
	import type { OrganizationMemberResponse } from '$lib/api';
	import { formatNumber } from '$lib/utils/formatters';
	import { memberCarryFigures, vacationDetailLines, vacationTotal } from '$lib/utils/vacation';
	import { t } from '$lib/i18n';

	/** How many vacation days everybody has left this year, the fewest first. */
	let { members, year, personHref }: { members: OrganizationMemberResponse[]; year: number; personHref: (m: OrganizationMemberResponse) => string | null } = $props();
	const sorted = $derived([...members].sort((a, b) => (a.vacationDaysRemaining ?? 0) - (b.vacationDaysRemaining ?? 0)));
</script>

{#if sorted.length === 0}
	<p class="m-0 text-base-content/75">{t('absences.balance.none')}</p>
{:else}
	<ul class="m-0 list-none p-0">
		{#each sorted as member (member.id)}
			{@const total = vacationTotal(member)}
			{@const taken = member.vacationDaysTaken ?? 0}
			{@const planned = member.vacationDaysPlanned ?? 0}
			{@const left = member.vacationDaysRemaining ?? total}
			{@const href = personHref(member)}
			{@const percent = (n: number) => (total > 0 ? Math.min(100, (n / total) * 100) : 0)}
			<li class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-base-300 py-2.5 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_8rem_12rem]" data-testid="vacation-row-{member.id}">
				<span class="min-w-0">
					{#if href}<a {href} class="font-medium text-base-content no-underline hover:underline">{member.firstName} {member.lastName}</a>{:else}<span class="font-medium">{member.firstName} {member.lastName}</span>{/if}
					{#if planned > 0}<span class="block text-sm text-base-content/70">{t('absences.balance.plannedSuffix', { planned: formatNumber(planned) })}</span>{/if}
					{#each vacationDetailLines(memberCarryFigures(member), year) as line (line)}<span class="block text-sm text-base-content/70">{line}</span>{/each}
				</span>
				<span class="flex h-1.5 overflow-hidden rounded-full bg-base-200 max-sm:hidden" aria-hidden="true">
					<span class="bg-primary" style="width: {percent(taken)}%"></span>
					<span class="bg-primary/40" style="width: {percent(planned)}%"></span>
				</span>
				<span class="text-right whitespace-nowrap tabular-nums {left <= 0 ? 'text-error' : ''}">{t('absences.balance.left', { remaining: formatNumber(left), total: formatNumber(total) })}</span>
			</li>
		{/each}
	</ul>
{/if}
