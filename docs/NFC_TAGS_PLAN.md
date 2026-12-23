# Idea: check in with NFC tags and a phone

Status: 2026-12-23. An idea written down for later; nothing is built. It complements the wall terminal
([TERMINAL_DEVICE_PLAN.md](TERMINAL_DEVICE_PLAN.md)) and does not depend on it.

## 1. What it is

A small NFC sticker hangs at a place: the office entrance, a workshop, the desk at home. A member
holds their phone to it, the app opens and starts or stops their timer. It feels like the terminal, but the
reader is the member's own phone and the member is recognised by their login, not by a card.

| | Wall terminal | NFC tag |
|---|---|---|
| Hardware per place | device, power, Wi-Fi | a sticker, usually well under 1 € (estimate) |
| Member needs | a card | a phone with NFC, signed in to the app |
| Who is it? | whoever holds the card | the signed-in account |
| Works offline | yes, queued | no |
| Good for | shared entrances, people without a work phone | home office, small sites, vehicles, rooms |

**Home office** is the best fit: no device at home, one sticker on the desk, and nobody forgets to open
the app in the morning.

## 2. How it works

1. The tag holds one web address: `https://<app>/t/<token>`. The token is random and says nothing about the
   place or the member.
2. The phone opens the address. Not signed in: login first, then back to the tag (`?next=` exists already).
3. The page sends the token to the server with one POST. The server finds the tag, checks that the
   member belongs to its organization and toggles the timer.
4. The page shows the result: "Eingestempelt 07:58 – Homeoffice", with **Undo** and a link to the timer.

**Rules that keep it from booking by accident**

- **Opening the address changes nothing by itself;** only the POST from the signed-in page does. Link previews
  and scanners therefore never book.
- **Replace the address right after the toggle** (`history.replaceState`). Otherwise a phone that
  restores its tabs in the evening would open the tag page again and toggle a second time.
- **Double-scan window as at the terminal** (default 60 seconds): a second scan of the same tag shows the previous result.
- **Someone sends you the link:** it would toggle your timer when opened. Undo and the visible place
  name make that harmless.
- A timer running in another organization is not stopped; the page says so.

## 3. Phones: the part to test first

| | Android | iPhone |
|---|---|---|
| Reading | screen on and unlocked | [iPhone XS and later](https://developer.apple.com/documentation/corenfc/adding-support-for-background-tag-reading.md), screen on; tap the notification that appears |
| Opens in | the installed app if it came [from Chrome](https://web.dev/articles/webapks), else the browser | Safari |
| Signed in? | yes, same storage as the browser that installed it | **separately from the home-screen app** |

**The iPhone catch:** apps on the home screen
[do not share storage with Safari](https://bugs.webkit.org/show_bug.cgi?id=181849). Someone who uses the app from the
home screen has to sign in once more in Safari. A session also ends after 7 days without use
(`RefreshTokenExpiryDays`), so after a holiday the first scan would ask for the password. Options:

1. Accept it: one extra login, then again after longer breaks. Enough for a trial.
2. A longer-lived **device pairing** that can do nothing but use tags, created in the settings and revocable there.
3. A native app. Not worth it for this alone.

That Safari opens instead of the home-screen app, and how Android routes a tag's address, was not tried
here. A sticker with the address of the existing `/time` page answers both in ten minutes.

## 4. Managing tags

**Organisation → NFC-Tags**, next to the terminal section:

| Field | Example |
|---|---|
| Name (shown to members) | "Homeoffice", "Eingang Nord" |
| Description: where it sits | "Unterseite Schreibtisch, links" |
| For whom | everybody in the organization, one group, or one member |
| Type of place | on site, home office, on the road |
| State | active, blocked, replaced |
| Shown only | created by and when, last used |

- Admins manage all tags. Optionally members may create **their own home office tag**
  (`RuleMode` as elsewhere: off, with approval, allowed).
- **Lost or copied:** block it. **Replace** creates a new token for the same place, so name and history stay.
- "Last used" is shown per tag without a name. Who used it is on the time entry, visible to whoever may see that entry.

## 5. Writing tags

| Way | For | Notes |
|---|---|---|
| **In the app, "Tag beschreiben"** | Android with Chrome | [Web NFC](https://developer.chrome.com/docs/capabilities/nfc): needs HTTPS, a tap and permission. Can also [lock the tag](https://developer.chrome.com/docs/capabilities/nfc) |
| Copy the address | iPhone and everything else | paste it into any NFC writing app. Always available as fallback |
| Existing PN532 reader | many tags at once | ESPHome can [write addresses](https://esphome.io/components/binary_sensor/pn532/) (`write_mode`) |
| The wall terminal | later | "write next tag" from the web app needs a command channel to the terminal |

- **Tag type:** NTAG213. It has [144 bytes](https://nxp.com/docs/en/data-sheet/NTAG213_215_216.pdf), enough
  for the address. On metal, buy tags marked for metal.
- **Lock every tag after writing**, otherwise anyone passing by can put another address on it, for example a fake
  login page. Locking is permanent, but a locked tag can still be blocked on the server.
- After writing, read it back and show "Test: scan it now".

## 6. What it proves

**Nothing about the place.** The address can be copied, saved and opened from the sofa. That is no new
hole: members can already start the timer in the app from anywhere. The tag is convenience, and
the place name on the entry means "scanned this tag", not "was there". The interface should not claim more.

If proof is ever needed, NTAG 424 DNA tags create a
[new signed address on every tap](https://www.nxp.com/products/NTAG424DNA). The server then checks signature and counter
and refuses old addresses. It needs a key per tag and a way to program them; keep the token lookup
separate from the check so this can be added.

**Privacy:** "home office" on an entry is information about where someone worked. Show it only to those who may see the
entry, include it in the personal data export, and involve a works council if there is one, as for the terminal.

## 7. What to build

**Backend**
- `CheckInTag` (organization, name, description, place type, optional group or member, SHA-256 of the token, state,
  created by, last used) with admin endpoints next to `ApiKeysController`.
- `POST /api/v1/tags/scan {token, clientScanId}` for signed-in members. Unknown, blocked and foreign tags all answer 404.
- **Share the toggle with the terminal.** Double-scan window, overdue timer, transaction and retry id live in
  `ApiKeyService.PunchAsync` today; move that core into its own service instead of copying it.
- `TimeEntrySource.Tag`, and the tag names for start and stop on the entry like the terminal names.
- `period.closed`, 2FA and "timer elsewhere" need no work of their own; they come from the shared core.

**Frontend**
- `/t/[token]`: spinner, result, undo. Offline it says that nothing was booked.
- Management page with write, copy, lock, block and replace; place name in the history.

**Undo** within the double-scan window: a start is deleted, a stop reopens the timer. Both go through the
normal save, so history and balances stay right.

## 8. Order

1. **Trial (one evening, no code):** write `https://<app>/time` to a sticker and try it on the phones you have:
   signed in, signed out, home-screen app, locked screen. This decides between options 1 and 2 of section 3.
2. **Shared toggle service** with the terminal's tests still passing.
3. **Tags and the scan page,** address copied by hand.
4. **Writing in the app** on Android, locking, replacing.
5. **Later, if wanted:** members' own tags, device pairing, NTAG 424 DNA, reports by place type.

## 9. Open questions

1. **Should a scan toggle at once or ask first?** *Recommendation:* at once, with undo. That is the point of it.
2. **May members create their own home office tag?** *Recommendation:* yes, as an organization setting that is off by default.
3. **Should the place type appear in reports** (home office days per month)? *Recommendation:* not in the first
   version; it is a different purpose and needs an agreement with the staff first.
