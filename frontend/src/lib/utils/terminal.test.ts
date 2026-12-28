import { afterEach, describe, expect, it } from 'vitest';
import { locale } from '$lib/stores/locale.svelte';
import type { TimeEntryResponse } from '$lib/api';
import { cardCheckOptions, dimAfterOptions, entrySourceBadge, isQueuedPunch, punchResultClass, punchReason, punchResultLabel, terminalInfoSections } from './terminal';

const entry = (e: Partial<TimeEntryResponse>): TimeEntryResponse => ({ id: 1, source: 'App', ...e });

describe('entrySourceBadge', () => {
	afterEach(() => locale.set('de'));

	it('shows nothing for a plain app timer', () => {
		expect(entrySourceBadge(entry({}))).toBeNull();
	});

	it('names the terminal, and both when start and stop differ', () => {
		expect(entrySourceBadge(entry({ source: 'Terminal', terminalStartName: 'Eingang' }))).toEqual({ label: 'Terminal Eingang', title: undefined });
		expect(entrySourceBadge(entry({ source: 'Terminal', terminalStartName: 'Eingang', terminalStopName: 'Hof' }))?.title).toBe('Gestartet an Eingang, gestoppt an Hof');
		expect(entrySourceBadge(entry({ source: 'Terminal' }))?.label).toBe('Terminal');
	});

	it('an app timer stopped at a terminal names that terminal', () => {
		expect(entrySourceBadge(entry({ source: 'App', terminalStopName: 'Hof' }))?.label).toBe('Terminal Hof');
	});

	it('labels manual, imported and admin entries in the current locale', () => {
		expect(entrySourceBadge(entry({ source: 'Manual' }))?.label).toBe('Nachgetragen');
		locale.set('en');
		expect(entrySourceBadge(entry({ source: 'Import' }))?.label).toBe('Imported');
		expect(entrySourceBadge(entry({ source: 'Admin' }))?.label).toBe('Entered by an admin');
	});
});

describe('punch protocol helpers', () => {
	it('translates results and falls back to the raw value', () => {
		expect(punchResultLabel('UnknownCard')).toBe('Unbekannte Karte');
		expect(punchResultLabel('Future')).toBe('Future');
		expect(punchResultClass('Stopped')).toBe('badge-success');
		expect(punchResultClass('Blocked')).toBe('badge-error');
	});

	it('explains refused scans', () => {
		expect(punchReason('terminal.outOfOrder')).toBe('Dieser Scan ist älter als der letzte Stempel des Mitglieds.');
		expect(punchReason('period.closed')).toBe('Der Monat ist abgeschlossen.');
		expect(punchReason('some.newCode')).toBe('some.newCode');
		expect(punchReason(null)).toBeNull();
	});

	it('flags scans that arrived more than a minute late as queued', () => {
		expect(isQueuedPunch({ scannedAt: '2026-10-02T08:00:00Z', receivedAt: '2026-10-02T08:00:30Z' })).toBe(false);
		expect(isQueuedPunch({ scannedAt: '2026-10-02T08:00:00Z', receivedAt: '2026-10-02T09:00:00Z' })).toBe(true);
	});
});

describe('terminal info', () => {
	afterEach(() => locale.set('de'));

	it('lists only what the terminal told, by subject', () => {
		expect(terminalInfoSections({ firmwareVersion: '0.4.0', wifiSignal: -80, waitingScans: 0, readerOk: true, restartReason: 'Other' })).toEqual([
			{
				title: 'Zustand',
				rows: [
					{ label: 'Kartenleser', value: 'in Ordnung' },
					{ label: 'Wartende Scans', value: '0' }
				]
			},
			{ title: 'Netzwerk', rows: [{ label: 'WLAN-Signal', value: 'schwach (-80 dBm)' }] },
			{ title: 'Gerät', rows: [{ label: 'Firmware', value: '0.4.0' }] }
		]);
		expect(terminalInfoSections({})).toEqual([]);
	});

	it('rates the signal, explains the last restart and marks problems', () => {
		locale.set('en');
		const row = (info: Parameters<typeof terminalInfoSections>[0]) => terminalInfoSections(info)[0].rows[0];
		expect(row({ wifiSignal: -67 }).value).toBe('good (-67 dBm)');
		expect(row({ wifiSignal: -68 }).value).toBe('fair (-68 dBm)');
		expect(row({ restartReason: 'Brownout' })).toMatchObject({ value: expect.stringContaining('voltage too low'), problem: true });
		expect(row({ restartReason: 'Software' }).problem).toBeUndefined();
		expect(row({ readerOk: false }).problem).toBe(true);
	});
});

it('offers the usual dimming times, plus one that was set elsewhere', () => {
	expect(dimAfterOptions(60).map((o) => o.label)).toEqual(['30 Sekunden', '1 Minute', '5 Minuten', '10 Minuten', '30 Minuten', 'nie']);
	expect(dimAfterOptions(0)).toHaveLength(6);
	expect(dimAfterOptions(45)[1]).toEqual({ value: 45, label: '45 Sekunden' });
});

it('offers how often the reader looks for a card', () => {
	expect(cardCheckOptions(250).map((o) => o.label)).toEqual(['4-mal pro Sekunde', '2-mal pro Sekunde', 'jede Sekunde', 'alle 2 Sekunden', 'alle 3 Sekunden', 'alle 5 Sekunden']);
	expect(cardCheckOptions(1500)[3]).toEqual({ value: 1500, label: 'alle 1,5 Sekunden' });
});
