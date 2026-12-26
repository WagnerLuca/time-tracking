<script lang="ts">
	import '../app.css';
	import { auth } from '$lib/stores/auth.svelte';
	import { orgContext } from '$lib/stores/orgContext.svelte';
	import { timer } from '$lib/stores/timer.svelte';
	import { theme } from '$lib/stores/theme.svelte';
	import { locale, type Locale } from '$lib/stores/locale.svelte';
	import { toast } from '$lib/stores/toast.svelte';
	import { page } from '$app/state';
	import { goto, afterNavigate } from '$app/navigation';
	import { onMount } from 'svelte';
	import { scale } from 'svelte/transition';
	import { prefersReducedMotion } from 'svelte/motion';
	import { authApi } from '$lib/apiClient';
	import { inbox } from '$lib/stores/inbox.svelte';
	import { operator } from '$lib/stores/operator.svelte';
	import { isOrgAdmin } from '$lib/utils/orgRules';
	import { formatClock, getInitials, roleLabel } from '$lib/utils/formatters';
	import { t } from '$lib/i18n';
	import ConfirmDialog from '$lib/components/ConfirmDialog.svelte';
	import Toaster from '$lib/components/Toaster.svelte';
	import { dev } from '$app/env';
	import { network } from '$lib/pwa/network.svelte';
	import { serviceWorker } from '$lib/pwa/serviceWorker.svelte';
	import { install } from '$lib/pwa/install.svelte';
	import { disablePush, syncPush } from '$lib/pwa/push';

	let { children } = $props();

	const publicRoutes = ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email', '/health'];
	const isPublicRoute = $derived(publicRoutes.some((r) => page.url.pathname.startsWith(r)));

	/** The menu behind the initials; Esc or a click outside closes it. */
	let menuOpen = $state(false);

	// Re-check after every navigation (throttled) so the hints disappear once entries are corrected,
	// and the timer indicator picks up timers started elsewhere (e.g. an RFID terminal)
	afterNavigate(() => {
		menuOpen = false;
		if (auth.isAuthenticated) {
			inbox.refresh();
			timer.refresh().catch(() => {});
		}
	});

	// The inbox also refreshes every minute while the tab is visible
	onMount(() => {
		const interval = setInterval(() => {
			if (document.visibilityState === 'visible' && auth.isAuthenticated && network.online) inbox.load();
		}, 60_000);
		const onVisible = () => { if (document.visibilityState === 'visible' && auth.isAuthenticated) inbox.refresh(); };
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			clearInterval(interval);
			document.removeEventListener('visibilitychange', onVisible);
		};
	});

	// Unconfirmed email: a dismissible hint with a resend button (undefined = older cached user → no hint)
	let emailHintDismissed = $state(false);
	let resendingEmail = $state(false);
	const showEmailHint = $derived(auth.user?.emailConfirmed === false && !emailHintDismissed);

	async function resendVerification() {
		resendingEmail = true;
		try {
			await authApi.apiV1AuthVerifyEmailResendPost();
			toast.success(t('common.emailVerify.resent'));
		} catch (err) {
			toast.error(err, t('common.emailVerify.resendFailed'));
		} finally {
			resendingEmail = false;
		}
	}

	// 2FA enforcement: the selected org requires 2FA but the user hasn't set it up
	let requires2faSetup = $derived.by(() => {
		if (!auth.isAuthenticated || !auth.user) return false;
		if (auth.user.twoFactorEnabled) return false;
		return orgContext.selectedOrg?.require2fa === true;
	});

	onMount(() => {
		auth.init();
		orgContext.init();
		theme.load();
		document.documentElement.lang = locale.current;
		// PWA (issue #67): the service worker only in production builds / preview
		if (!dev) serviceWorker.register((path) => goto(path)).catch(() => {});
		const stopNetwork = network.listen();
		const stopInstall = install.listen();
		return () => {
			stopNetwork();
			stopInstall();
		};
	});

	// Keep this device's push subscription in step with the account and language (no prompt here)
	$effect(() => {
		const userId = auth.user?.id;
		const lang = locale.current;
		if (auth.isAuthenticated && userId != null) syncPush(userId, lang).catch(() => {});
	});

	// Back online after a read failed: refresh the shared stores (the page remounts via {#key})
	$effect(() => {
		if (network.reconnects > 0 && auth.isAuthenticated && auth.user?.id != null) {
			orgContext.loadOrganizations(auth.user.id);
			inbox.refresh();
			timer.refresh().catch(() => {});
		}
	});

	async function installApp() {
		menuOpen = false;
		if (!(await install.prompt())) goto('/settings#app');
	}

	$effect(() => {
		if (!auth.loading && !auth.isAuthenticated && !isPublicRoute) {
			const next = page.url.pathname + page.url.search;
			goto(next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`, { replace: true });
		}
	});

	// Load orgs, notifications, failures and the running timer when the user becomes authenticated
	$effect(() => {
		if (auth.isAuthenticated && auth.user) {
			orgContext.loadOrganizations(auth.user.id!);
			inbox.load();
			operator.load();
			timer.refresh().catch(() => {});
		}
	});

	const path = $derived(page.url.pathname);
	const orgHome = $derived(orgContext.selectedOrgSlug ? `/organizations/${orgContext.selectedOrgSlug}` : '/organizations');
	/** Which of the places a page belongs to: people, calendar and evaluations are "Team", the rest of an organization is "Firma". */
	const place = $derived(
		path === '/' ? 'me'
		: path === '/team' || /^\/organizations\/[^/]+\/(absences|accounting|members\/\d+)/.test(path) ? 'team'
		: path.startsWith('/organizations') ? 'company'
		: null
	);

	/** Two places for everyone, a third for those who run the organization (others reach it from their menu). */
	const places = $derived([
		{ id: 'me', href: '/', label: t('nav.me') },
		...(orgContext.selectedOrgSlug ? [{ id: 'team', href: '/team', label: t('nav.team') }] : []),
		...(isOrgAdmin(orgContext.selectedOrg?.role) ? [{ id: 'company', href: orgHome, label: t('nav.company') }] : [])
	]);

	/** Switch org context; on an org page, stay on the same sub-page of the new org. */
	function switchOrg(orgId: number, slug: string | null | undefined) {
		const oldSlug = orgContext.selectedOrgSlug;
		orgContext.select(orgId);
		menuOpen = false;
		if (slug && oldSlug && path.startsWith(`/organizations/${oldSlug}`)) {
			// members/[id] of the old org makes no sense in the new one — go to that section's list
			const rest = path.slice(`/organizations/${oldSlug}`.length).replace(/^\/members\/\d+.*/, '/members');
			goto(`/organizations/${slug}${rest}`);
		}
	}

	function setLocale(l: Locale) {
		locale.set(l);
	}

	async function handleLogout() {
		menuOpen = false;
		// This device stops receiving the account's notifications
		await disablePush().catch(() => {});
		await auth.logout();
		timer.reset();
		inbox.reset();
		operator.reset();
		goto('/login');
	}
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape') menuOpen = false; }} />

{#snippet pwaBanners()}
	{#if !network.online}
		<div role="status" class="alert alert-warning mb-6 max-sm:alert-vertical text-sm" data-testid="offline-banner">
			<span><strong>{t('pwa.offline.title')}</strong> {t('pwa.offline.hint')}</span>
		</div>
	{/if}
	{#if serviceWorker.updateAvailable}
		<div role="status" class="alert alert-info mb-6 text-sm">
			<span>{t('pwa.update.available')}</span>
			<button type="button" class="btn btn-sm" onclick={() => serviceWorker.applyUpdate()}>{t('pwa.update.reload')}</button>
		</div>
	{/if}
{/snippet}

{#snippet languageToggle()}
	<div class="join" role="group" aria-label={t('nav.switchLanguage')}>
		{#each ['de', 'en'] as l (l)}
			<button
				type="button"
				class="join-item btn btn-xs {locale.current === l ? 'btn-neutral' : 'btn-ghost'}"
				aria-pressed={locale.current === l}
				lang={l}
				onclick={() => setLocale(l as Locale)}
			>{l.toUpperCase()}</button>
		{/each}
	</div>
{/snippet}

{#if auth.loading}
	<div class="min-h-screen flex items-center justify-center text-base-content/70">
		<span class="loading loading-spinner loading-md" aria-label={t('common.loading')}></span>
	</div>
{:else if auth.isAuthenticated}
	{#if menuOpen}
		<!-- Transparent click-catcher: closes the open popup when clicking anywhere else -->
		<button type="button" class="fixed inset-0 z-40 cursor-default" tabindex="-1" aria-label={t('common.close')} onclick={() => (menuOpen = false)}></button>
	{/if}

	<a href="#main" class="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-[60] btn btn-primary btn-sm">{t('nav.skipToContent')}</a>

	<nav class="sticky top-0 z-50 bg-base-100/95 pt-[env(safe-area-inset-top)] backdrop-blur" aria-label={t('nav.menu')}>
		<div class="mx-auto flex w-full max-w-5xl items-center gap-1 py-2 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:gap-3">
			<!-- Port of @wagnerluca/ui's LogoLockup (accent="time") -->
			<a href="/" class="flex shrink-0 items-center justify-center gap-2.5 text-base-content no-underline min-h-11 min-w-11" aria-label={t('nav.brandHome')}>
				<svg width="28" height="28" viewBox="0 0 100 100" fill="none" aria-hidden="true">
					<rect x="68" y="4" width="20" height="10" rx="5" style="fill: var(--accent-time)" />
					<polyline points="6,26 24,88 42,30 60,88 78,26 78,88 96,88" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</a>

			<div class="flex min-w-0 items-center sm:gap-1">
				{#each places as p (p.id)}
					<a href={p.href} class="flex min-h-11 items-center gap-1.5 rounded-xl px-3 font-semibold no-underline transition-colors sm:px-4 {place === p.id ? 'bg-neutral text-neutral-content' : 'text-base-content/75 hover:bg-base-200 hover:text-base-content'}" aria-current={place === p.id ? 'page' : undefined}>
						{p.label}
						{#if p.id === 'me' && inbox.count > 0}<span class="badge badge-error badge-xs" data-testid="need-count"><span class="sr-only">{t('nav.waiting')}</span>{inbox.count}</span>{/if}
					</a>
				{/each}
			</div>

			<div class="ml-auto flex shrink-0 items-center gap-2">
				<!-- The start page shows the time itself -->
				{#if timer.current && path !== '/'}
					<a href="/" out:scale={{ start: prefersReducedMotion.current ? 1 : 0.95, duration: 150 }} class="timer-pill flex min-h-11 items-center gap-1.5 rounded-full px-2.5 text-sm font-semibold tabular-nums text-success no-underline hover:bg-success/15 max-sm:px-1" title={t('nav.timerRunning', { elapsed: formatClock(timer.elapsedSeconds) })} aria-label={t('nav.timerRunning', { elapsed: formatClock(timer.elapsedSeconds) })}>
						<span class="h-2 w-2 rounded-full bg-success" aria-hidden="true"></span>
						<span class="max-sm:hidden" aria-hidden="true">{formatClock(timer.elapsedSeconds)}</span>
					</a>
				{/if}

				<div class="relative z-50">
					<button type="button" class="flex size-11 items-center justify-center rounded-full bg-base-200 text-sm font-semibold hover:bg-base-300" aria-haspopup="menu" aria-expanded={menuOpen} aria-label={t('nav.userMenu')} title={`${auth.user?.firstName ?? ''} ${auth.user?.lastName ?? ''}`} onclick={() => (menuOpen = !menuOpen)}>{getInitials(auth.user?.firstName, auth.user?.lastName)}</button>
					{#if menuOpen}
						<ul class="menu popover origin-top-right absolute right-0 top-full mt-2 max-h-[calc(100dvh-5rem)] w-72 flex-nowrap overflow-y-auto rounded-box border border-base-300 bg-base-100 p-2 shadow-xl" role="menu">
							<li class="menu-title break-words">{auth.user?.firstName} {auth.user?.lastName}<br /><span class="font-normal [overflow-wrap:anywhere]">{auth.user?.email}</span></li>
							<li role="none"><a role="menuitem" class="min-h-11" href="/inbox"><span class="flex-1">{t('nav.requests')}</span>{#if inbox.count > 0}<span class="badge badge-error badge-xs">{inbox.count}</span>{/if}</a></li>
							<li role="none"><a role="menuitem" class="min-h-11" href={orgHome}>{orgContext.selectedOrgSlug ? t('nav.myCompany') : t('nav.org.create')}</a></li>
							{#if orgContext.selectedOrgSlug}
								<li role="none"><a role="menuitem" class="min-h-11" href="{orgHome}/export#csv">{t('nav.myHours')}</a></li>
								<li role="none"><a role="menuitem" class="min-h-11" href={isOrgAdmin(orgContext.selectedOrg?.role) ? `${orgHome}#my-rules` : `${orgHome}/settings`}>{t('nav.myRules')}</a></li>
							{/if}
							<li role="none"><a role="menuitem" class="min-h-11" href="/settings">{t('nav.settings')}</a></li>
							{#if operator.allowed}<li role="none"><a role="menuitem" class="min-h-11" href="/operations">{t('operations.title')}</a></li>{/if}
							{#if !install.installed}<li role="none"><button type="button" role="menuitem" class="min-h-11" onclick={installApp}>{t('pwa.install.button')}</button></li>{/if}
							{#if orgContext.organizations.length > 1}
								<li class="menu-title">{t('nav.org.switch')}</li>
								{#each orgContext.organizations as org (org.organizationId)}
									<li role="none">
										<button type="button" role="menuitemradio" aria-checked={org.organizationId === orgContext.selectedOrgId} class="min-h-11 {org.organizationId === orgContext.selectedOrgId ? 'menu-active' : ''}" onclick={() => switchOrg(org.organizationId!, org.slug)}>
											<span class="flex-1 truncate">{org.name}</span>
											<span class="text-xs text-base-content/70">{roleLabel(org.role)}</span>
										</button>
									</li>
								{/each}
							{/if}
							{#if orgContext.organizations.length > 0}<li role="none"><a role="menuitem" class="min-h-11" href="/organizations">{t('nav.org.manage')}</a></li>{/if}
							<li role="none"><div class="flex min-h-11 items-center justify-between">{t('nav.language')} {@render languageToggle()}</div></li>
							<li role="none"><button type="button" role="menuitem" class="min-h-11" onclick={handleLogout}>{t('nav.signOut')}</button></li>
						</ul>
					{/if}
				</div>
			</div>
		</div>
	</nav>

	<main id="main" tabindex="-1" class="max-w-5xl mx-auto px-4 pt-6 pb-[calc(4rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-10 focus:outline-none">
		{@render pwaBanners()}
		{#if requires2faSetup && !page.url.pathname.startsWith('/settings')}
			<div class="flex items-center justify-center min-h-[60vh]">
				<div class="card bg-base-100 border border-warning shadow-lg w-full max-w-md">
					<div class="card-body text-center">
						<div class="text-4xl mb-3" aria-hidden="true">🔐</div>
						<h2 class="card-title justify-center text-lg">{t('nav.twoFactor.title')}</h2>
						<p class="text-sm text-base-content/70 mt-2">{t('nav.twoFactor.text')}</p>
						<div class="mt-4">
							<a href="/settings" class="btn btn-primary">{t('nav.twoFactor.goToSettings')}</a>
						</div>
					</div>
				</div>
			</div>
		{:else}
			{#if showEmailHint}
				<div role="status" class="alert alert-info mb-6 max-sm:alert-vertical text-sm">
					<span>{t('common.emailVerify.notConfirmed')}</span>
					<div class="flex gap-2">
						<button type="button" class="btn btn-sm" onclick={resendVerification} disabled={resendingEmail}>
							{resendingEmail ? t('common.emailVerify.resending') : t('common.emailVerify.resend')}
						</button>
						<button type="button" class="btn btn-sm btn-ghost btn-square" onclick={() => (emailHintDismissed = true)} aria-label={t('common.emailVerify.dismiss')} title={t('common.emailVerify.dismiss')}>✕</button>
					</div>
				</div>
			{/if}
			<!-- Offline every control that needs the server is locked; a read that failed offline
			     remounts the page on reconnect so it loads again (lib/pwa/network.svelte.ts) -->
			<fieldset class="contents" disabled={!network.online}>
				{#key network.reconnects}
					{@render children?.()}
				{/key}
			</fieldset>
		{/if}
	</main>
{:else if isPublicRoute}
	<div class="mx-auto max-w-md px-4 pt-4 empty:hidden">{@render pwaBanners()}</div>
	{@render children?.()}
{:else}
	<!-- Protected page while signed out: render nothing (no API calls) until the redirect to /login lands -->
	<div class="min-h-screen flex items-center justify-center text-base-content/70">
		<span class="loading loading-spinner loading-md"></span>
	</div>
{/if}

<ConfirmDialog />
<Toaster />
