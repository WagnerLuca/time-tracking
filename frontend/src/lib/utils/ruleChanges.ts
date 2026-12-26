import type { RuleChangeResponse } from '$lib/api';
import { de } from '$lib/i18n/messages/ruleChanges/de';
import { t } from '$lib/i18n';
import { formatDate, formatNumber, holidayRegionLabel } from './formatters';
import { formatExpiry } from './vacation';

type Label = keyof typeof de.labels;
type Mode = keyof typeof de.mode;
type Kind = keyof (typeof import('$lib/i18n/messages/visibility/de').de)['short'];
type Value = string | null | undefined;
/** What the texts need; the server's values are described in the backend's RuleHistory. */
export type RuleChange = Pick<RuleChangeResponse, 'key' | 'oldValue' | 'newValue' | 'groupId' | 'groupName'>;

/** Splits "a|b|name" into its parts; the last one keeps any further "|". */
function parts(value: string, count: number): string[] {
	const all = value.split('|');
	return [...all.slice(0, count - 1), all.slice(count - 1).join('|')];
}

/** The rules there are several of: one holiday, one pause rule, … in words. */
const items: Record<string, (value: string) => string> = {
	holiday(value) {
		const [date, half, yearly, name] = parts(value, 4);
		const day = yearly ? t('ruleChanges.yearly', { date: formatDate(date, { day: 'numeric', month: 'long' }) }) : formatDate(date);
		return t(half ? 'ruleChanges.halfHoliday' : 'ruleChanges.holiday', { name, date: day });
	},
	companyLeave(value) {
		const [from, to, name] = parts(value, 3);
		return t('ruleChanges.companyLeave', { name, from: formatDate(from), to: formatDate(to) });
	},
	pauseRule(value) {
		const [hours, minutes] = parts(value, 2);
		return t('ruleChanges.pauseRule', { hours: formatNumber(Number(hours)), minutes });
	},
	absenceType(value) {
		const [mode, vacation, name] = parts(value, 3);
		const credit = t(`ruleChanges.credit.${mode as keyof typeof de.credit}`);
		return t('ruleChanges.absenceType', { name, credit: vacation ? t('ruleChanges.asVacation', { credit }) : credit });
	}
};

function valueText(key: Label, value: Value, group: boolean): string {
	if (value == null) {
		if (key === 'vacationCarryOverMaxDays') return t('ruleChanges.noCap');
		return group && key !== 'parentGroup' ? t('ruleChanges.noOwnRule') : t('ruleChanges.none');
	}
	if (value === 'true') return t('ruleChanges.yes');
	if (value === 'false') return t('ruleChanges.no');
	switch (key) {
		case 'joinPolicy': return t(`ruleChanges.join.${value as Mode}`);
		case 'holidayRegion': return holidayRegionLabel(value);
		case 'defaultVacationDays':
		case 'vacationCarryOverMaxDays': return t('ruleChanges.days', { count: formatNumber(Number(value)) });
		case 'vacationCarryOver': {
			const [mode, day] = value.split(':');
			return mode === 'UntilDate' ? t('ruleChanges.carryOver.until', { date: formatExpiry(day) }) : t(`ruleChanges.carryOver.${mode as 'None' | 'Unlimited'}`);
		}
		case 'coreHours': {
			const [from, to] = value.split('-');
			return to ? t('ruleChanges.range', { from, to }) : t('ruleChanges.none');
		}
		case 'coreHoursTolerance': return t('ruleChanges.minutes', { count: value });
		case 'terminalDoubleScanSeconds': return t('ruleChanges.seconds', { count: value });
		case 'terminalOfflineHours': return t('ruleChanges.hours', { count: value });
	}
	return key.endsWith('Mode') && value in de.mode ? t(`ruleChanges.mode.${value as Mode}`) : value;
}

/** "+Email,-Vacation" → which kinds appeared, disappeared or follow the organization again. */
function visibilityText(oldValue: Value, newValue: Value, group: boolean): string {
	const read = (value: Value) => new Map((value ?? '').split(',').filter(Boolean).map((cell) => [cell.slice(1), cell[0]]));
	const [before, now] = [read(oldValue), read(newValue)];
	const names = (is: (kind: string) => boolean) =>
		[...new Set([...before.keys(), ...now.keys()])].filter((kind) => before.get(kind) !== now.get(kind) && is(kind)).map((kind) => t(`visibility.short.${kind as Kind}`)).join(', ');
	return ([
		['ruleChanges.seen', names((kind) => now.get(kind) === '+')],
		['ruleChanges.unseen', names((kind) => now.get(kind) === '-' || (!group && !now.has(kind)))],
		['ruleChanges.inherited', names((kind) => group && !now.has(kind))]
	] as const).filter(([, kinds]) => kinds).map(([key, kinds]) => t(key, { kinds })).join('; ');
}

/** One changed rule as a sentence: "Zeiten ändern: selbst → mit Genehmigung". */
export function ruleChangeText(change: RuleChange): string {
	const { oldValue, newValue } = change;
	const key = change.key ?? '';
	const item = items[key];
	if (item) {
		if (oldValue == null) return t('ruleChanges.added', { what: item(newValue ?? '') });
		if (newValue == null) return t('ruleChanges.removed', { what: item(oldValue) });
		return t('ruleChanges.replaced', { from: item(oldValue), to: item(newValue) });
	}
	// A rule this version does not know yet (the page is older than the server)
	if (!(key in de.labels)) return `${key}: ${oldValue ?? '–'} → ${newValue ?? '–'}`;
	const label = t(`ruleChanges.labels.${key as Label}`);
	const group = change.groupId != null;
	if (key.startsWith('visibility')) return t('ruleChanges.set', { label, to: visibilityText(oldValue, newValue, group) });
	return t('ruleChanges.changed', { label, from: valueText(key as Label, oldValue, group), to: valueText(key as Label, newValue, group) });
}

/** The sentence with the group it belongs to in front. */
export function ruleChangeLine(change: RuleChange): string {
	const text = ruleChangeText(change);
	return change.groupId == null ? text : `${t('ruleChanges.group', { name: change.groupName ?? '' })} · ${text}`;
}
