<script lang="ts">
	import { t } from '$lib/i18n';

	/** One click per point of view. Only for the dev server: the login page leaves it out of every build. */
	interface Props {
		disabled: boolean;
		onpick: (login: { email: string; password: string }) => void;
	}
	let { disabled, onpick }: Props = $props();

	// The accounts of backend/src/Data/DbSeeder.cs, one per role
	const users = [
		{ name: 'Max Mueller', email: 'max.mueller@example.com', role: 'auth.demo.owner' },
		{ name: 'Anna Schmidt', email: 'anna.schmidt@example.com', role: 'auth.demo.admin' },
		{ name: 'Niklas Hoffmann', email: 'niklas.hoffmann@example.com', role: 'auth.demo.lead' },
		{ name: 'Lisa Buchhaltung', email: 'lisa.buchhaltung@example.com', role: 'auth.demo.accountant' },
		{ name: 'Tom Weber', email: 'tom.weber@example.com', role: 'auth.demo.member' }
	] as const;
</script>

<section class="card bg-base-100 w-full max-w-[420px] shadow-lg" aria-labelledby="demo-title" data-testid="demo-logins">
	<div class="card-body p-6 sm:px-10">
		<h2 id="demo-title" class="m-0 text-base font-semibold">{t('auth.demo.title')}</h2>
		<p class="m-0 mb-2 text-sm text-base-content/70">{t('auth.demo.hint')}</p>
		<ul class="m-0 flex list-none flex-col gap-1.5 p-0">
			{#each users as user (user.email)}
				<li>
					<button type="button" class="btn w-full justify-between font-normal" {disabled} onclick={() => onpick({ email: user.email, password: 'Password123' })}>
						<span class="font-medium">{t(user.role)}</span>
						<span class="text-base-content/70">{user.name}</span>
					</button>
				</li>
			{/each}
		</ul>
	</div>
</section>
