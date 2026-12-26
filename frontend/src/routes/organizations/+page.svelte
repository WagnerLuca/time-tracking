<script lang="ts">
	import UnfoldLine from '$lib/components/UnfoldLine.svelte';
	import Skeleton from '$lib/components/Skeleton.svelte';
	import { onMount } from 'svelte';
	import { auth } from '$lib/stores/auth.svelte';
	import { orgContext } from '$lib/stores/orgContext.svelte';
	import { toast } from '$lib/stores/toast.svelte';
	import { goto } from '$app/navigation';
	import { organizationsApi, requestsApi } from '$lib/apiClient';
	import type { OrganizationResponse, UserOrganizationResponse } from '$lib/api';
	import { RequestType } from '$lib/api';
	import { extractErrorMessage } from '$lib/utils/errorHandler';
	import { roleLabel } from '$lib/utils/formatters';
	import { t, tp } from '$lib/i18n';

	let organizations = $state<OrganizationResponse[]>([]);
	let myOrgs = $state<UserOrganizationResponse[]>([]);
	let myOrgIds = $derived(new Set(myOrgs.map((o) => o.organizationId)));
	let otherOrgs = $derived(organizations.filter((o) => !myOrgIds.has(o.id)));
	let pendingJoinSlugs = $state<Set<string>>(new Set());
	let loading = $state(true);
	let error = $state('');
	let joiningSlug = $state<string | null>(null);

	// Join by slug (for organizations that are not listed or when the user got the slug from an admin)
	let joinSlug = $state('');
	let joinSlugTouched = $state(false);
	const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
	let joinSlugValue = $derived(joinSlug.trim().toLowerCase().replace(/^.*\/organizations\//, '').replace(/\/.*$/, ''));
	let joinSlugInvalid = $derived(joinSlugTouched && !SLUG_PATTERN.test(joinSlugValue));

	async function load() {
		loading = true;
		error = '';
		try {
			const [orgRes, myOrgsRes] = await Promise.all([
				organizationsApi.apiV1OrganizationsGet(),
				organizationsApi.apiV1OrganizationsMineGet()
			]);
			organizations = orgRes.data.items ?? [];
			myOrgs = myOrgsRes.data ?? [];
		} catch (err) {
			error = extractErrorMessage(err, t('orgs.loadFailed'));
		} finally {
			loading = false;
		}

		try {
			const { data: myRequestsPage } = await requestsApi.apiV1OrganizationsMyRequestsGet(RequestType.NUMBER_0);
			pendingJoinSlugs = new Set(
				(myRequestsPage.items ?? []).filter((r) => r.status === 'Pending' && r.organizationSlug).map((r) => r.organizationSlug!)
			);
		} catch (err) {
			toast.error(err, t('orgs.pendingLoadFailed'));
		}
	}

	onMount(load);

	function openOrg(org: UserOrganizationResponse) {
		orgContext.select(org.organizationId!);
		goto(`/organizations/${org.slug}`);
	}

	async function join(slug: string) {
		joiningSlug = slug;
		try {
			const res = await requestsApi.apiV1OrganizationsSlugRequestsPost(slug, {
				type: RequestType.NUMBER_0, // JoinOrganization
				message: ''
			});
			if (res.data?.status === 'Accepted') {
				toast.success(t('orgs.join.joined'));
				if (auth.user?.id) await orgContext.loadOrganizations(auth.user.id);
				const joined = orgContext.organizations.find((o) => o.slug === slug);
				if (joined) orgContext.select(joined.organizationId!);
				goto('/');
			} else {
				toast.info(t('orgs.join.requested'));
				pendingJoinSlugs = new Set([...pendingJoinSlugs, slug]);
				joinSlug = '';
				joinSlugTouched = false;
			}
		} catch (err) {
			toast.error(err, t('orgs.join.failed'));
		} finally {
			joiningSlug = null;
		}
	}

	function joinBySlug(e: Event) {
		e.preventDefault();
		joinSlugTouched = true;
		if (!SLUG_PATTERN.test(joinSlugValue)) return;
		if (myOrgs.some((o) => o.slug === joinSlugValue)) {
			toast.info(t('orgs.join.alreadyMember'));
			return;
		}
		join(joinSlugValue);
	}
</script>

<svelte:head>
	<title>{t('common.pageTitle', { page: t('orgs.title') })}</title>
</svelte:head>

<div class="mx-auto max-w-3xl pb-6">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h1 class="m-0 text-2xl font-bold">{t('orgs.title')}</h1>
		{#if !loading && myOrgs.length > 0}
			<a href="/organizations/new" class="btn btn-primary">{t('orgs.newOrg')}</a>
		{/if}
	</div>

	{#if loading}
		<Skeleton message={t('orgs.loading')} />
	{:else if error}
		<div class="alert alert-error">
			<span>{error}</span>
			<button type="button" class="btn btn-sm" onclick={load}>{t('common.retry')}</button>
		</div>
	{:else}
		{#if myOrgs.length === 0}
			<!-- First-time experience -->
			<section class="mt-6" aria-labelledby="welcomeHeading">
				<h2 id="welcomeHeading" class="m-0 text-lg font-semibold">{t('orgs.welcome.title')}</h2>
				<p class="line-hint mt-1!">{t('orgs.welcome.text')}</p>
				<a href="/organizations/new" class="btn btn-primary">{t('orgs.welcome.create')}</a>
				<div class="mt-8">{@render joinForm()}</div>
			</section>
		{:else}
			<section class="line-group" aria-labelledby="myOrgsHeading">
				<h2 id="myOrgsHeading">{t('orgs.mine')}</h2>
				<ul class="m-0 list-none p-0">
					{#each myOrgs as org (org.organizationId)}
						<li>
							<button type="button" class="line-row group-row" onclick={() => openOrg(org)}>
								<span class="min-w-0">
									<span class="block font-semibold break-words">{org.name}</span>
									<span class="block text-[0.9375rem] break-words text-base-content/70">{[roleLabel(org.role), org.description].filter(Boolean).join(' · ')}</span>
								</span>
								<span class="line-value">{org.organizationId === orgContext.selectedOrgId ? `${t('orgs.selected')} · ` : ''}{tp('orgs.members', org.memberCount ?? 0)}</span>
								<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
							</button>
						</li>
					{/each}
				</ul>
				<UnfoldLine id="join" title={t('orgs.join.title')} value={t('orgs.join.value')}>{@render joinForm()}</UnfoldLine>
			</section>
		{/if}

		{#if otherOrgs.length > 0}
			<section class="line-group" aria-labelledby="directoryHeading">
				<h2 id="directoryHeading">{t('orgs.others')}</h2>
				<ul class="plain-list">
					{#each otherOrgs as org (org.id)}
						<li class="flex min-h-15 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
							<span class="min-w-0 flex-[1_1_14rem]">
								<span class="block font-semibold break-words">{org.name}</span>
								{#if org.description}<span class="block text-[0.9375rem] break-words text-base-content/70">{org.description}</span>{/if}
							</span>
							{#if pendingJoinSlugs.has(org.slug!)}
								<span class="text-base-content/70">{t('orgs.join.pending')}</span>
							{:else if org.joinPolicy !== 'Disabled'}
								<button type="button" class="btn btn-sm" onclick={() => join(org.slug!)} disabled={joiningSlug !== null}>
									{joiningSlug === org.slug ? t('orgs.join.joining') : org.joinPolicy === 'Allowed' ? t('orgs.join.submit') : t('orgs.join.request')}
								</button>
							{:else}
								<span class="text-base-content/70">{t('orgs.join.inviteOnly')}</span>
							{/if}
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	{/if}
</div>

{#snippet joinForm()}
	<form class="flex max-w-md flex-col gap-3" onsubmit={joinBySlug} novalidate>
		<p class="text-sm text-base-content/70">{t('orgs.join.text')}</p>
		<div class="flex flex-col sm:flex-row gap-2">
			<label for="joinSlug" class="sr-only">{t('orgs.join.label')}</label>
			<input
				id="joinSlug"
				type="text"
				class="input input-sm w-full"
				class:input-error={joinSlugInvalid}
				placeholder={t('orgs.join.placeholder')}
				autocomplete="off"
				autocapitalize="none"
				spellcheck="false"
				bind:value={joinSlug}
				onblur={() => (joinSlugTouched = joinSlug.trim() !== '')}
				aria-invalid={joinSlugInvalid}
				aria-describedby={joinSlugInvalid ? 'joinSlugError' : undefined}
				disabled={joiningSlug !== null}
			/>
			<button type="submit" class="btn btn-sm shrink-0" disabled={joiningSlug !== null || !joinSlug.trim()}>
				{joiningSlug !== null && joiningSlug === joinSlugValue ? t('orgs.join.joining') : t('orgs.join.submit')}
			</button>
		</div>
		{#if joinSlugInvalid}
			<p id="joinSlugError" class="text-xs text-error">{t('orgs.join.invalid')}</p>
		{/if}
	</form>
{/snippet}
