import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn());
vi.mock('$lib/apiClient', () => ({ operationsApi: { apiV1OperationsAccessGet: get } }));
import { operator } from './operator.svelte';

describe('operator', () => {
	beforeEach(() => operator.reset());

	it('is true only when the server says so', async () => {
		get.mockResolvedValueOnce({ data: { operator: true } });
		await operator.load();
		expect(operator.allowed).toBe(true);
		get.mockRejectedValueOnce(new Error('offline'));
		await operator.load();
		expect(operator.allowed).toBe(false);
	});

	it('an answer arriving after the logout is ignored', async () => {
		let answer!: (v: unknown) => void;
		get.mockReturnValueOnce(new Promise((r) => (answer = r)));
		const loading = operator.load();
		operator.reset();
		answer({ data: { operator: true } });
		await loading;
		expect(operator.allowed).toBe(false);
	});
});
