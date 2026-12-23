import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	PUBLIC_API_BASE_URL: {
		public: true,
		description: "Base URL of the API; optional, the browser falls back to the page's own origin",
		schema: (value: string | undefined) => value?.trim() || undefined
	}
});
