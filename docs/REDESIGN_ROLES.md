# What the application contains today, per role

Status: 2026-12-25. Starting point for the frontend redesign; the five proposals are in
[redesign/index.html](redesign/index.html). Page sizes were measured in the running app with the demo
organization (1280 × 800 window, seeded data).

## 1. The roles

| Role | How you get it | In one sentence |
|---|---|---|
| **Member** | default | Records own time, asks for days off |
| **Team lead** | admin of a group, with single rights switched on per group | Member + looks after the people of the group and its sub-groups |
| **Accounting** | a flag on top of any role | Member + sees everybody's hours, closes months, exports payroll |
| **Admin** | role | Runs the organization: people, groups, rules, devices |
| **Owner** | role | Admin + deletes the organization, sees usage |
| **Operator** | server configuration, independent of organizations | Response times of the server |

Roles add up: a person can be team lead and accountant at the same time. A redesign needs **one frame that grows**,
not one app per role.

## 2. What each role comes for

Ordered by how often it is probably needed. That order is an estimate, not measured.

| | Daily | Weekly / monthly | Rarely |
|---|---|---|---|
| **Member** | Start and stop the timer, see today's hours | Fix a forgotten end or day, check the balance, ask for vacation, see who is away | Change own schedule, export, password, 2FA, notifications |
| **Team lead** | Who is here, decide requests | Correct a member's entry, check balances, plan around absences | Manage group members, export |
| **Accounting** | – | Find unclear days, close the month, payroll export, vacation overview | Reopen a month, member report |
| **Admin** | Decide requests | Invite people, correct entries | Rules, visibility, groups, holidays, company leave, terminals and cards |
| **Owner** | – | Usage | Make someone else owner, delete the organization |

## 3. Everything there is

✓ = can use it · (✓) = only where the group's rights or the visibility rules allow it · ✎ = can also change it

| Area | Function | Member | Lead | Accounting | Admin / Owner |
|---|---|---|---|---|---|
| **Own time** | Timer, note, terminal and card | ✓ | ✓ | ✓ | ✓ |
| | Add or change past entries, pauses | by rule | by rule | by rule | by rule |
| | Calendar month / year, balance, history of changes | ✓ | ✓ | ✓ | ✓ |
| | Fix an entry that was stopped automatically | ✓ | ✓ | ✓ | ✓ |
| | Work schedule: current, planned, past | by rule | by rule | by rule | ✎ everyone |
| **Days off** | Vacation, sick, own absence types, half days | by rule | by rule | by rule | ✎ everyone |
| | Remaining vacation, carry-over | own | (✓) | ✓ | ✎ everyone |
| | Appointments (planned, information only) | own | (✓) group | own | ✎ everyone |
| **Team** | Team calendar month / week | (✓) | ✓ | (✓) | ✓ |
| | Presence and balances of the team | – | ✓ | – | ✓ |
| | Members, groups, org chart | (✓) | ✓ | (✓) | ✎ |
| | Decide requests | – | (✓) | – | ✓ |
| | Correct entries of others | – | (✓) | – | ✓ |
| **Closing** | Monthly summary, member report as PDF | – | – | ✓ | ✓ |
| | Close and reopen months | – | – | ✓ | ✓ |
| | Payroll export | – | – | ✓ | ✓ |
| | Export own data, CSV / PDF | ✓ | + group (✓) | ✓ | ✓ |
| **Organization** | Rules (read: what applies to me) | ✓ | ✓ | ✓ | ✎ |
| | Visibility: 13 kinds of information × 2 | read | read | read | ✎ |
| | Exceptions per group | – | – | – | ✎ |
| | Holidays, company leave, core hours, pause rules | read | read | read | ✎ |
| | Invitations, personnel numbers, accounting flag | – | – | – | ✎ |
| | Terminals, keys, cards, punch log | – | – | – | ✎ |
| | Usage | – | – | – | owner only |
| **Account** | Profile, password, 2FA, push, app, language, theme | ✓ | ✓ | ✓ | ✓ |

Admins see others' hours only while "Admins see working hours" is on.

## 4. Why it feels overwhelming

**1. The same figures appear again and again.** Week bars, month bars and balance are on Dashboard, Zeit and Verlauf.
Verlauf shows every day of the month twice, once as a calendar and once as a list of bars.

**2. Pages are sorted by data type, not by what you want to do.** Vacation is requested in Verlauf or the team calendar, remaining
vacation is on the dashboard, and your own work schedule is under "Organisation".

**3. Administration grew sideways.** An admin has 7 main links, and "Organisation" alone has 9 more sections (10 for
the owner).

**4. Everything has the same weight.** The timer, a finished checklist and a rarely needed figure all sit in the same kind of card.
On the admin's dashboard the own figures start below two checklists.

**5. Settings show every switch at once.** Most organizations will never touch most of them.

| Page | Role | Controls on the page | Height in screens |
|---|---|---|---|
| Regeln & Sichtbarkeit | Admin | **147** | **5.8** |
| Verlauf | Member | 70 | 2.5 |
| Teamkalender | Admin | 53 | 3.3 |
| Feiertage | Admin | 37 | 1.3 |
| Export | Admin | 34 | 1.5 |
| Terminal | Admin | 32 | 2.2 |
| Dashboard | Admin | 31 | 2.4 |
| Dashboard | Member | 13 | 1.9 |

## 5. What every redesign has to keep

- Start and stop in one tap, from every page, with the state always visible.
- Something that needs you (missing end, open request, unclear day) comes to you. Nobody has to look for it.
- Members see exactly what the visibility rules allow, and hidden people are not even counted.
- Closed months stay closed: changes need an admin and a reason.
- German and English, light and dark, phone and desktop, usable by keyboard.
- Everything from section 3 stays reachable, also what is rarely needed.

## 6. The five proposals

| | 1 Zeitfluss | 2 Jetzt | 3 Etage | 4 Zeitkonto | 5 Klartext |
|---|---|---|---|---|---|
| **Idea** | Everything lies on one line of time | One question at a time | The company as a floor plan | Time works like a bank account | The app speaks in sentences |
| **Replaces the menu with** | Zoom | A text field and a stack of cards | Rooms | 2 to 5 tabs | 3 to 4 chapters |
| **Special** | Seamless zoom from hours to year, drag to enter time | Understands "gestern 8 bis 16:30", preview before booking | Drag yourself into a room to clock in, play back the day | Forecast to year end, bridge-day finder | Rules as editable sentences, effect shown before they apply, read them as another person |
| **Closing a month** | Lock on the time axis | Cards, then one button | Switch the lights off room by room | Reconcile accounts | Answer open questions |
| **Rules** | On the line, where they apply | By sentence | Per room, walls = visibility | Three ready-made packages | The handbook itself |
| **Strongest for** | Lead, planning | Member | Lead, small teams on site | Member, accounting | Admin, accounting |
| **Weak point** | Rare settings have no natural place on a line | You must know what you can ask; the parser must be reliable in two languages | Hard beyond about 40 people; rules only partly fit | Less overview of the team | Less playful; long texts need good writing |
| **Needs from the backend** | Nothing new | Nothing new for the fixed phrases | A place (office / home) per entry | Nothing new for forecast and bridge days; rule packages are new | Effect preview and "valid from" for rules are new |
| **Effort (relative)** | High | Medium | Highest | Medium | Medium |

The prototypes run on made-up data. The effect texts in Klartext (such as "14 Anträge") are partly example figures.
Left out of all of them: login, profile, invitations, card setup, export formats, usage and the choice between several organizations.

## 7. First recommendation (replaced by section 8)

Not one of the five alone, but **Klartext as the frame** and the best parts of the others in it:

1. **Frame from 5:** Ich · Team · Abschluss · Regeln. Each role sees only its chapters. This removes the double navigation, and
   the 147 controls become about 20 sentences.
2. **Start page from 2:** the one sentence about today, then the cards of what needs you. The text field comes later as a shortcut.
3. **Team and history from 1:** the zoomable line replaces Verlauf, the team calendar and its week view.
4. **From 4:** bridge-day finder and forecast on "Ich", rule packages as the starting point in "Regeln".
5. **From 3:** the floor plan as an optional view, for example on a screen at the entrance.

Order: frame and start page first (existing endpoints are enough), then the line, then the rules.

## 8. Einfach: simplify first

Feedback on the five proposals: good ideas, but they add features and do not simplify the feeling of the application.
[einfach.html](redesign/einfach.html) starts from the opposite side. **It contains nothing the app cannot do today.**

**Rules of the design**

1. Two places for everyone: **Ich** and **Team**. Admins get a third one, **Firma**. A role adds content to a place, never another menu item.
2. Three building blocks: a calendar, a list of people, lines that show their value and unfold. Learn one, know all.
3. One main button per screen, and every figure exists once.
4. One open task at a time. No open task, no box.
5. A day has one answer: worked, vacation, sick or something else. So one panel replaces four dialogs.
6. Rare settings are behind "Einzeln festlegen". The common choice is one select.
7. No confirmation dialogs for everyday changes, but "Rückgängig" afterwards.

**Measured the same way (1280 × 800, demo data, without the menu)**

| Page | Controls | Words | Screens |
|---|---|---|---|
| Member today: Dashboard + Zeit + Verlauf | 13 + 23 + 68 | 174 + 224 + 315 | 1.9 + 2.1 + 2.5 |
| Member new: Ich | 36, of which 30 are the days | 79 | 1.4 |
| Admin today: Regeln & Sichtbarkeit | 147 | 854 | 5.7 |
| Admin new: Firma, all lines closed | 9 | 48 | 1.0 |

The new figures come from a prototype. Opened lines add their controls, and the real app has a few more cases (see below).

**Where everything goes**

| Today | New |
|---|---|
| Dashboard, Zeit, Verlauf | Ich |
| Anfragen, bell, banner, checklists | One box on Ich |
| Teamkalender, team cards, Auswertungen, closing | Team: Heute / Monat |
| Mitglieder, member page | A person in Team |
| Gruppen | The headings in Team |
| Export | At the month it belongs to |
| Regeln, Feiertage, Terminal, Allgemein | Firma |
| Mein Arbeitszeitmodell, Einstellungen | Own initials, top right |

**Proposed to remove:** org chart, year view, week and month bars, the figures above the calendar, average per day, first-steps checklists.

**Not drawn yet, needs a place:** several entries on one day, note on an entry, half days, history of changes, core-hours marks,
group-specific rules, appointments in the week view, export of a free date range, unknown cards, usage (owner), response times (operator),
teams with more than about 30 people (search).

**Backend:** no new endpoints expected; the existing ones deliver everything shown.

## 9. Which of the five ideas fit into Einfach

An idea may join only if the screen at rest stays the same: no new menu item, no new permanent field, no new box.
Switch in the prototype: "Ideen: an / aus" in the grey bar. The start page has 79 words with and without the ideas.

| Idea | From | Verdict |
|---|---|---|
| One sentence about today | Jetzt | Already in: "Seit 7:58. Fertig gegen 16:28." |
| One open task at a time | Jetzt | Already in: the box on Ich |
| Who else is away, next to a request | Zeitfluss | Already in: one line in the box and in the day panel |
| Team on one line of time, with the month lock | Zeitfluss | Already in: Team, Monat |
| Settings that read as words | Klartext | Already in: the lines in Firma |
| Drag over days to take them off | Zeitfluss | **Fits, built.** A shortcut for the mouse; the date field stays, also for phones |
| Zoom out to the year | Zeitfluss | **Fits, built.** Click the month name. This also brings back the year view |
| Bridge days | Zeitkonto | **Fits, built** as one line in the day panel, only when one more day brings at least 3 more free days |
| Effect of a rule before it applies | Klartext | Fits, later: one line inside an opened rule. Needs a new endpoint |
| Rule packages | Zeitkonto | Fits only once: when an organization is created |
| Typing "gestern 8 bis 16:30" | Jetzt | Does not fit: a permanent field, and clicking the day is as fast |
| Forecast with sliders, "what if I leave earlier" | Zeitkonto, Jetzt | Does not fit: more figures to understand |
| Continuous zoom line as navigation | Zeitfluss | Does not fit: a second way next to the calendar |
| Account statement | Zeitkonto | Does not fit: repeats the calendar |
| Read the rules as another person | Klartext | Does not fit at first: useful, but rare |
| Floor plan | Etage | Does not fit: only as a separate screen at the entrance |

## 10. Built

Einfach is the real frontend now: Ich, Team, a person's page and Firma, with the three ideas above.

- **Trend chart** (from Zeitkonto): the balance per day below the calendar on Ich and on a person's page, up to today only. It needed one new endpoint, `GET members/{id}/balance/history`.
- **Hours against the target:** a past day's hours are softly or strongly green or red in the calendar; the opened day says the difference in words.
- **Team calendar:** the month is one line per person with a bar where somebody is away; the chosen day is written out below. The week keeps the appointments.
- **Changed rules:** the notice says who changed what, from what to what, and only reaches people it concerns. The rules page shows the last few changes of the past four weeks; the whole history is a folded line at the very end.
- **Firma** has four groups: Team, Arbeitszeit, Urlaub und freie Tage, Verwaltung.
- **Terminal:** the wall terminal's display has the same look (`firmware/terminal/ui.yaml`).
- **Every other page** follows the same pattern since 2026-12-26: rules, people, groups, days off, name and time, terminals, export and import, own settings and organizations are lines that show their value and unfold; usage, response times and evaluations are flat, without cards. The unlinked hours overview (`/organizations/<slug>/time-overview`) leads to Team.
- **Org chart:** out of the navigation, its address still works.
- **Old addresses:** `/time` and `/history` lead to Ich.
- **Shortcuts after the before/after review:** the week's hours and "Urlaub beantragen" on Ich, "Meine Stunden laden" and "Meine Regeln" in the menu, and on wide screens the led people beside a lead's own month: who is at work, on vacation or sick today, and the balance where the lead may see hours.
