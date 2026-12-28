import type { TerminalInfoResponse, TerminalPunchResponse, TimeEntryResponse } from '$lib/api';
import { t, tp, type MessageKey } from '$lib/i18n';
import { translateErrorCode } from './errorHandler';
import { formatDateTime, formatNumber, formatTimeAgo } from './formatters';

/** Small source badge of an entry ("Terminal Eingang", "Nachgetragen", …); null for plain app timers. */
export function entrySourceBadge(entry: TimeEntryResponse): { label: string; title?: string } | null {
	const start = entry.terminalStartName ?? null;
	const stop = entry.terminalStopName ?? null;
	// An app timer stopped at a terminal still names the terminal
	if (entry.source === 'Terminal' || start || stop) {
		const name = start ?? stop;
		const label = name ? t('entries.source.terminalNamed', { name }) : t('entries.source.terminal');
		const title = start && stop && start !== stop ? t('entries.source.terminalRoute', { start, stop }) : undefined;
		return { label, title };
	}
	switch (entry.source) {
		case 'Manual':
			return { label: t('entries.source.manual') };
		case 'Import':
			return { label: t('entries.source.import') };
		case 'Admin':
			return { label: t('entries.source.admin') };
		default:
			return null;
	}
}

const resultKeys: Record<string, MessageKey> = {
	Started: 'orgSettings.terminal.results.Started',
	Stopped: 'orgSettings.terminal.results.Stopped',
	ClosedFailure: 'orgSettings.terminal.results.ClosedFailure',
	Repeated: 'orgSettings.terminal.results.Repeated',
	UnknownCard: 'orgSettings.terminal.results.UnknownCard',
	Blocked: 'orgSettings.terminal.results.Blocked',
	Rejected: 'orgSettings.terminal.results.Rejected',
	CardSetup: 'orgSettings.terminal.results.CardSetup'
};

export function punchResultLabel(result: string | null | undefined): string {
	return result && resultKeys[result] ? t(resultKeys[result]) : (result ?? '');
}

// Error texts that address the member or name a month the protocol does not store
const reasonKeys: Record<string, MessageKey> = {
	'period.closed': 'orgSettings.terminal.reasons.periodClosed',
	'org.twoFactorRequired': 'orgSettings.terminal.reasons.twoFactorRequired'
};

/** Why a scan was refused, in the admin's language; the raw code when it has no text, null when none was stored. */
export function punchReason(code: string | null | undefined): string | null {
	if (!code) return null;
	return reasonKeys[code] ? t(reasonKeys[code]) : (translateErrorCode(code) ?? code);
}

/** Badge class per punch result: accepted, harmless, refused. */
export function punchResultClass(result: string | null | undefined): string {
	switch (result) {
		case 'Started':
		case 'Stopped':
		case 'ClosedFailure':
			return 'badge-success';
		case 'Repeated':
		case 'CardSetup':
			return 'badge-ghost';
		case 'UnknownCard':
			return 'badge-warning';
		default:
			return 'badge-error';
	}
}

/** A scan the terminal queued while offline: it arrived more than a minute after it was scanned. */
export function isQueuedPunch(punch: Pick<TerminalPunchResponse, 'scannedAt' | 'receivedAt'>): boolean {
	if (!punch.scannedAt || !punch.receivedAt) return false;
	return new Date(punch.receivedAt).getTime() - new Date(punch.scannedAt).getTime() > 60_000;
}

const restartKeys: Record<string, MessageKey> = {
	PowerOn: 'orgSettings.terminalInfo.restarts.PowerOn',
	Brownout: 'orgSettings.terminalInfo.restarts.Brownout',
	Crash: 'orgSettings.terminalInfo.restarts.Crash',
	Software: 'orgSettings.terminalInfo.restarts.Software'
};

export function signalQuality(dbm: number): 'good' | 'fair' | 'weak' {
	return dbm >= -67 ? 'good' : dbm >= -75 ? 'fair' : 'weak';
}

export function signalText(dbm: number): string {
	return t(`orgSettings.terminalInfo.signals.${signalQuality(dbm)}`, { dbm: formatNumber(dbm) });
}

export interface TerminalInfoSection {
	title: string;
	rows: { label: string; value: string; problem?: boolean }[];
}

/** Everything a terminal told about itself, by subject; what it left out is left out here too. */
export function terminalInfoSections(info: TerminalInfoResponse): TerminalInfoSection[] {
	const restart = info.restartReason ? restartKeys[info.restartReason] : undefined;
	type Row = [label: MessageKey, value: string | null | undefined, problem?: boolean];
	const sections: [MessageKey, Row[]][] = [
		[
			'orgSettings.terminalInfo.sections.state',
			[
				['orgSettings.terminalInfo.reader', info.readerOk == null ? null : t(info.readerOk ? 'orgSettings.terminalInfo.readerOk' : 'orgSettings.terminalInfo.readerSilent'), info.readerOk === false],
				['orgSettings.terminalInfo.waiting', info.waitingScans == null ? null : formatNumber(info.waitingScans)],
				['orgSettings.terminalInfo.started', info.startedAt && formatDateTime(info.startedAt)],
				['orgSettings.terminalInfo.restart', restart && t(restart), info.restartReason === 'Brownout' || info.restartReason === 'Crash'],
				['orgSettings.terminalInfo.reported', info.reportedAt && formatTimeAgo(info.reportedAt)]
			]
		],
		[
			'orgSettings.terminalInfo.sections.network',
			[
				['orgSettings.terminalInfo.wifi', info.wifiName],
				['orgSettings.terminalInfo.signal', info.wifiSignal == null ? null : signalText(info.wifiSignal)],
				['orgSettings.terminalInfo.ip', info.ipAddress],
				['orgSettings.terminalInfo.mac', info.macAddress]
			]
		],
		[
			'orgSettings.terminalInfo.sections.device',
			[
				['orgSettings.terminalInfo.firmware', info.firmwareVersion],
				['orgSettings.terminalInfo.built', info.firmwareBuiltAt && formatDateTime(info.firmwareBuiltAt)],
				['orgSettings.terminalInfo.device', info.device]
			]
		]
	];
	return sections
		.map(([title, rows]) => ({
			title: t(title),
			rows: rows.filter(([, value]) => value).map(([label, value, problem]) => ({ label: t(label), value: value!, ...(problem && { problem }) }))
		}))
		.filter((section) => section.rows.length > 0);
}

/** How often the reader looks for a card; a value set elsewhere stays selectable. */
export function cardCheckOptions(current?: number): { value: number; label: string }[] {
	const ms = [250, 500, 1000, 2000, 3000, 5000];
	if (current && !ms.includes(current)) ms.push(current);
	const label = (v: number) =>
		v === 1000
			? t('orgSettings.terminalSettings.everySecond')
			: v < 1000 && 1000 % v === 0
				? t('orgSettings.terminalSettings.timesPerSecond', { count: 1000 / v })
				: t('orgSettings.terminalSettings.everySeconds', { count: formatNumber(v / 1000) });
	return ms.sort((a, b) => a - b).map((value) => ({ value, label: label(value) }));
}

/** When the display dims; a value set elsewhere stays selectable. */
export function dimAfterOptions(current?: number): { value: number; label: string }[] {
	const seconds = [30, 60, 300, 600, 1800];
	if (current && !seconds.includes(current)) seconds.push(current);
	const label = (s: number) =>
		s % 60 === 0 ? tp('orgSettings.terminalSettings.minutes', s / 60) : t('orgSettings.terminalSettings.seconds', { count: s });
	return [
		...seconds.sort((a, b) => a - b).map((value) => ({ value, label: label(value) })),
		{ value: 0, label: t('orgSettings.terminalSettings.never') }
	];
}
