import { describe, expect, it } from 'vitest';
import { trendGeometry, trendIndex } from './balanceTrend';

describe('balanceTrend', () => {
	it('puts negative values below the zero line and closes the area on it', () => {
		const g = trendGeometry([-120, 0, 120], 212, 120);
		expect(g.points).toEqual([{ x: 6, y: 110 }, { x: 106, y: 60 }, { x: 206, y: 10 }]);
		expect(g.zero).toBe(60);
		expect(g.area).toBe(`${g.line}L206,60L6,60Z`);
	});

	it('keeps a nearly flat balance flat and survives one or no value', () => {
		const g = trendGeometry([5, 6], 212, 120);
		expect(Math.abs(g.points[0].y - g.points[1].y)).toBeLessThan(2);
		expect(trendGeometry([30], 212, 120).area).toBe('');
		expect(trendGeometry([], 212, 120)).toMatchObject({ points: [], line: '', area: '' });
	});

	it('reads out the nearest point, clamped to the ends', () => {
		expect([-20, 6, 60, 110, 400].map((x) => trendIndex(x, 3, 212))).toEqual([0, 0, 1, 1, 2]);
		expect(trendIndex(50, 1, 212)).toBe(0);
	});
});
