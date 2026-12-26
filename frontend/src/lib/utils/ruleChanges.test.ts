import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { de } from '$lib/i18n/messages/ruleChanges/de';
import { locale } from '$lib/stores/locale.svelte';
import { noticeLines, noticeTitle } from './noticeTexts';
import { ruleChangeLine, ruleChangeText } from './ruleChanges';

const text = (key: string, oldValue: string | null, newValue: string | null, groupId: number | null = null) => ruleChangeText({ key, oldValue, newValue, groupId });

afterEach(() => locale.set('de'));

describe('rule changes in words', () => {
	it.each([
		['absenceSelfServiceMode', 'Allowed', 'RequiresApproval', 'Urlaub und Abwesenheiten eintragen: selbst → mit Genehmigung'],
		['joinPolicy', 'Allowed', 'Disabled', 'Beitreten: jeder → nur auf Einladung'],
		['memberTimeEntryVisibility', 'false', 'true', 'Admins sehen erfasste Zeiten: nein → ja'],
		['coreHours', 'Off', '09:00-15:00', 'Kernzeit: keine → 09:00 bis 15:00'],
		['coreHoursTolerance', '5', '10', 'Toleranz bei der Kernzeit: 5 Minuten → 10 Minuten'],
		['vacationCarryOver', 'UntilDate:03-31', 'Unlimited', 'Resturlaub: verfällt nach dem 31.03. → verfällt nicht'],
		['vacationCarryOver', 'None', 'Unlimited', 'Resturlaub: verfällt am Jahresende → verfällt nicht'],
		['vacationCarryOverMaxDays', null, '2.5', 'Resturlaub, der ins nächste Jahr geht: alle Tage → 2,5 Tage'],
		['holidayRegion', null, 'DE-BY', 'Gesetzliche Feiertage: keine → Bayern'],
		['businessDayEnd', '00:00', '04:00', 'Ende des Arbeitstags: 00:00 → 04:00'],
		['terminalDoubleScanSeconds', '60', '90', 'Terminal: doppelter Scan zählt nicht innerhalb von: 60 Sekunden → 90 Sekunden'],
		['terminalOfflineHours', '72', '24', 'Terminal: spätere Übertragung möglich bis: 72 Stunden → 24 Stunden'],
		['pauseRule', null, '4.5|15', 'Neu: Pause von 15 Minuten ab 4,5 Stunden'],
		['pauseRule', '6|30', '6|45', 'Pause von 30 Minuten ab 6 Stunden → Pause von 45 Minuten ab 6 Stunden'],
		['holiday', null, '2026-12-24|half|yearly|Heiligabend', 'Neu: Halber freier Tag „Heiligabend“, jedes Jahr am 24. Dezember'],
		['holiday', '2027-05-14|||Brücke | Mai', null, 'Entfällt: Freier Tag „Brücke | Mai“, 14.05.2027'],
		['companyLeave', null, '2027-08-02|2027-08-13|Sommer', 'Neu: Betriebsurlaub „Sommer“, 02.08.2027 bis 13.08.2027'],
		['absenceType', null, 'FullCredit|vacation|Sonderurlaub', 'Neu: Abwesenheitsart „Sonderurlaub“ (zählt als voller Tag, vom Urlaub)'],
		['somethingNew', null, '1', 'somethingNew: – → 1']
	])('%s: %s → %s', (key, from, to, expected) => expect(text(key, from, to)).toBe(expected));

	it('says for a group without a rule that it has none of its own', () => {
		expect(ruleChangeLine({ key: 'editPauseMode', oldValue: null, newValue: 'Disabled', groupId: 3, groupName: 'Küche' })).toBe('Gruppe Küche · Pausen ändern: keine eigene Regel → gar nicht');
		expect(text('parentGroup', null, 'Gastro', 3)).toBe('Gehört zur Gruppe: keine → Gastro');
	});

	it('lists only the kinds of information that changed', () => {
		expect(text('visibilityInGroups', '+Member,+Email,+Vacation', '+Member,+Presence')).toBe('Was Kollegen aus der eigenen Gruppe sehen: jetzt sichtbar: Anwesenheit; nicht mehr sichtbar: E-Mail, Urlaub');
		expect(text('visibilityOutsideGroups', '+Email,-Vacation', '-Email', 3)).toBe('Was andere Kollegen sehen: nicht mehr sichtbar: E-Mail; wie in der Firma: Urlaub');
	});

	it('speaks English too', () => {
		locale.set('en');
		expect(text('absenceSelfServiceMode', 'Allowed', 'Disabled')).toBe('Enter vacation and absences: on their own → not at all');
	});

	it('has a label for every rule the backend records', () => {
		const source = readFileSync('../backend/src/Services/Common/RuleHistory.cs', 'utf8');
		const keys = new Set([...source.matchAll(/^\s+\["(\w+)"\] = /gm)].map((m) => m[1]));
		expect(keys.size).toBeGreaterThan(20);
		expect([...keys].filter((key) => !(key in de.labels))).toEqual([]);
	});
});

describe('the notice about changed rules', () => {
	const change = (id: number) => ({ id, key: 'businessDayEnd', oldValue: '00:00', newValue: `0${id}:00`, changedBy: 'Anna Schmidt', groupId: null });
	const notice = (count: number) => ({ type: 'SettingsChanged', title: '', message: '', ruleChanges: Array.from({ length: count }, (_, i) => change(i + 1)) });

	it('names the person and what changed', () => {
		expect(noticeTitle(notice(1))).toBe('Anna Schmidt hat Regeln geändert');
		expect(noticeLines(notice(1), null, 1)).toEqual(['Ende des Arbeitstags: 00:00 → 01:00']);
	});
	it('stops after a few lines', () => {
		expect(noticeLines(notice(4), null, 1)).toHaveLength(4);
		expect(noticeLines(notice(6), null, 1)).toHaveLength(4);
		expect(noticeLines(notice(6), null, 1).at(-1)).toBe('und 3 weitere Änderungen');
	});
	it('keeps the old text for notices from before the history', () => {
		expect(noticeLines({ type: 'SettingsChanged', message: 'The rules for "Acme" have been updated by an administrator.' }, null, 1)).toEqual(['Die Regeln von „Acme“ wurden geändert.']);
		expect(noticeTitle({ type: 'SettingsChanged', title: '' })).toBe('Einstellungen der Organisation geändert');
	});
});
