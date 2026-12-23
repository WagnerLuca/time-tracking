import { operationsApi } from '$lib/apiClient';

/**
 * Whether the signed-in user is one of the server's operators (configured on the server), so the menus
 * can offer the response times. Only for showing the link: the server checks every request itself.
 */
function createOperator() {
	let allowed = $state(false);
	let asked = 0;

	async function load() {
		const mine = ++asked;
		const answer = await operationsApi.apiV1OperationsAccessGet().then((r) => r.data.operator === true, () => false);
		if (mine === asked) allowed = answer; // a logout or another account in between wins
	}

	function reset() {
		asked++;
		allowed = false;
	}

	return {
		get allowed() {
			return allowed;
		},
		load,
		reset
	};
}

export const operator = createOperator();
