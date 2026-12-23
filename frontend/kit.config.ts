import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import type { sveltekit } from '@sveltejs/kit/vite';

/** SvelteKit options, shared by vite.config.ts and vitest.config.ts (SvelteKit 3 no longer reads svelte.config.js). */
export const kitConfig: Parameters<typeof sveltekit>[0] = {
	preprocess: vitePreprocess(),
	// SvelteKit 3 dropped the built-in $lib alias; declared here so the imports stay as they are
	alias: { $lib: 'src/lib' },
	// Node.js adapter for SSR capabilities
	adapter: adapter({ out: 'build' }),
	// The service worker looks for new versions itself (lib/pwa/serviceWorker.svelte.ts)
	version: { pollInterval: 0 },
	// src/service-worker/ is registered by lib/pwa/serviceWorker.svelte.ts, production only
	// (the dev server never runs it), so the update prompt controls when a new one takes over
	serviceWorker: { register: false },
	// Nonces/hashes for SvelteKit's own inline scripts and the pre-paint script in app.html
	csp: {
		mode: 'auto',
		directives: {
			'default-src': ['self'],
			'script-src': ['self'],
			// Svelte transitions and style="" attributes need inline styles
			'style-src': ['self', 'unsafe-inline'],
			'img-src': ['self', 'data:'],
			'font-src': ['self'],
			// The API is always same-origin: Caddy routes /api/* in production, the Vite
			// proxy in dev (vite.config.ts). Never make this depend on the mode — a
			// `vite build` rewrites .svelte-kit/generated, which the dev server shares.
			'connect-src': ['self'],
			// The PWA's service worker and manifest (issue #67)
			'worker-src': ['self'],
			'manifest-src': ['self'],
			'object-src': ['none'],
			'base-uri': ['self'],
			'form-action': ['self'],
			'frame-ancestors': ['none']
		}
	}
};
