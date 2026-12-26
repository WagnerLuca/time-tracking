import { redirect } from '@sveltejs/kit';

/** The old overview of hours: the people are on the team page, the hours in the evaluations. */
export function load() {
	redirect(307, '/team');
}
