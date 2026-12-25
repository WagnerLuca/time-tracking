<script lang="ts">
	import type { AbsenceDayResponse, OrganizationMemberResponse } from '$lib/api';
	import { confirmDialog } from '$lib/stores/confirm.svelte';
	import { toast } from '$lib/stores/toast.svelte';
	import { deleteAbsences } from '$lib/utils/absences';
	import { buildAbsenceSpans, type AbsenceSpan } from '$lib/utils/absenceSpans';
	import { absenceTypeLabel, formatDate } from '$lib/utils/formatters';
	import { t, tp } from '$lib/i18n';

	/** Every absence of a year, to look one up or delete it. */
	interface Props {
		orgSlug: string;
		absences: AbsenceDayResponse[];
		loading: boolean;
		/** Filter by person (admins); null hides it. */
		members: OrganizationMemberResponse[] | null;
		year: number;
		canDelete: (userId: number) => boolean;
		ondeleted: () => Promise<void>;
	}
	let { orgSlug, absences, loading, members, year = $bindable(), canDelete, ondeleted }: Props = $props();

	let person = $state<number | null>(null);
	let type = $state('all');
	let deleting = $state<AbsenceSpan | null>(null);

	/** Next year back to five years ago (absences are loaded per chosen year, so not derived from them). */
	const years = $derived([...new Set([year, ...Array.from({ length: 7 }, (_, i) => new Date().getFullYear() + 1 - i)])].sort((a, b) => b - a));
	const shown = $derived(absences.filter((a) => a.date?.startsWith(String(year)) && (person === null || a.userId === person) && (type === 'all' || a.type === type)));
	const spans = $derived(buildAbsenceSpans(shown));

	const range = (s: AbsenceSpan) => (s.from === s.to ? formatDate(s.from) : `${formatDate(s.from)} – ${formatDate(s.to)}`);
	const what = (s: AbsenceSpan) => s.customTypeName ?? absenceTypeLabel(s.type);

	async function remove(span: AbsenceSpan) {
		const ok = await confirmDialog({ title: t('absences.deleteTitle'), message: `${span.userName}: ${range(span)} (${what(span)})`, confirmLabel: t('common.delete'), danger: true });
		if (!ok) return;
		deleting = span;
		try {
			await deleteAbsences(orgSlug, span.ids);
			toast.success(t('absences.deleted'));
		} catch (err) {
			toast.error(err, t('absences.deleteFailed'));
		}
		await ondeleted(); // also after an error: the list shows what is stored
		deleting = null;
	}
</script>

<div class="mb-2 flex flex-wrap gap-3">
	<label class="field">{t('absences.list.year')}
		<select bind:value={year} class="select w-28">{#each years as y (y)}<option value={y}>{y}</option>{/each}</select>
	</label>
	{#if members}
		<label class="field">{t('absences.list.member')}
			<select bind:value={person} class="select w-52">
				<option value={null}>{t('absences.allMembers')}</option>
				{#each members as m (m.id)}<option value={m.id}>{m.firstName} {m.lastName}</option>{/each}
			</select>
		</label>
	{/if}
	<label class="field">{t('absences.list.type')}
		<select bind:value={type} class="select w-40">
			<option value="all">{t('absences.list.allTypes')}</option>
			{#each ['Vacation', 'SickDay', 'Other'] as k (k)}<option value={k}>{absenceTypeLabel(k)}</option>{/each}
		</select>
	</label>
</div>
{#if loading && absences.length === 0}
	<p class="m-0 text-base-content/75">{t('common.loading')}</p>
{:else if spans.length === 0}
	<p class="m-0 py-3 text-base-content/75">{t('absences.list.empty', { year })}</p>
{:else}
	<ul class="m-0 list-none p-0">
		{#each spans as span (span.ids.join())}
			<li class="flex min-h-14 items-center gap-3 border-b border-base-300 py-2 last:border-b-0">
				<span class="min-w-0 flex-1">
					<span class="block font-medium break-words">{span.userName}</span>
					<span class="block text-[0.9375rem] text-base-content/75 break-words">{what(span)}, {range(span)}{span.days > 1 ? ` · ${tp('absences.days', span.days)}` : span.isHalfDay ? ` · ${t('absences.list.halfDay')}` : ''}{span.note ? ` · ${span.note}` : ''}</span>
				</span>
				{#if canDelete(span.userId)}
					<button type="button" class="btn btn-ghost btn-square text-base-content/70" aria-label={t('absences.deleteLabel')} title={t('absences.deleteLabel')} disabled={deleting !== null} onclick={() => remove(span)}>✕</button>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
