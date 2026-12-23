import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';
import { kitConfig } from './kit.config.ts';

// Unit tests only (pure TS + .svelte.ts rune modules); no DOM environment needed.
// TZ is pinned so date-key / DST tests behave the same on every machine and in CI.
export default defineConfig({
	plugins: [sveltekit(kitConfig)],
	test: {
		include: ['src/**/*.test.ts'],
		env: { TZ: 'Europe/Berlin' },
		// English loaded up front, so tests can switch languages synchronously (see the file)
		setupFiles: ['src/test-setup.ts'],
		coverage: {
			provider: 'v8',
			reporter: ['text', 'text-summary', 'json-summary', 'lcov', 'html'],
			reportsDirectory: 'coverage',
			// Only .ts (incl. .svelte.ts rune stores): v8 reports untested .svelte
			// components as a single 100 % line, which would inflate the totals.
			// The generated API client and the plain message dictionaries are excluded.
			include: ['src/lib/**/*.ts'],
			exclude: ['src/lib/api/**', 'src/lib/i18n/messages/**', '**/*.test.ts', '**/*.d.ts'],
			// ~2 points below the measured totals: raise them when coverage goes up, never lower them.
			// Re-based for Vitest 5, which counts per AST node: the same tests and code that measured
			// 98.1 / 98.1 / 97.2 / 94.5 % with Vitest 3 measure 97.5 / 96.8 / 97.1 / 90.8 % with it.
			thresholds: { lines: 95, statements: 94, functions: 95, branches: 88 }
		}
	}
});
