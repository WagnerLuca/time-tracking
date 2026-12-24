// Every text a person can see on the terminal, in German and English. Plain C++17 like punch_core.
#pragma once

#include <cstdint>
#include <string>

#include "punch_core.h"

namespace punch {

enum class Lang : uint8_t { DE = 0, EN = 1 };

enum class Tone : uint8_t { IN, OUT, INFO, WARN, ERROR };

/// One full-screen message.
struct View {
  Tone tone{Tone::INFO};
  std::string headline;
  std::string time;    // "07:58", drawn large; may be empty
  std::string detail;  // may be empty
  const char *sound{""};  // RTTTL; empty = the card's own beep was enough
};

/// What the server said about the person, as far as it is known.
struct Person {
  std::string first_name;
  std::string time;       // local HH:MM of the start or the stop
  std::string card_hint;  // last four characters
};

/// What keeps the terminal from working, most important first.
enum class Problem { NONE, STORAGE, WRONG_KEY, NO_NETWORK, NO_CLOCK, NO_SERVER, READER };

/// Fixed labels.
enum class Label { HOLD_CARD, BACK, REFUSED, NONE_REFUSED, OTHER_LANGUAGE, STATUS, SETUP_TITLE, SETUP_HINT };

/// What became of a card held up in card setup mode.
enum class SetupResult {
  NUMBERED,  // new: the number is in the admin's list
  ASSIGNED,  // belongs to somebody already
  ENDED,     // the admin has finished meanwhile
  FAILED,    // no usable answer
};

/// A card was read and is safe in flash; the answer is still on its way.
extern const char *const SOUND_READ;

View reading_view(Lang lang);
View outcome_view(const Outcome &outcome, const std::string &action, const Person &person, Lang lang);
/// For every ScanResult but QUEUED.
View refused_scan_view(ScanResult result, Lang lang);
/// Scans are not taken while the terminal is in this state.
View problem_view(Problem problem, Lang lang);
/// A card held up in card setup mode. `number` only counts for NUMBERED.
View setup_view(SetupResult result, int number, Lang lang);
/// One line for the idle screen, empty for NONE.
std::string problem_line(Problem problem, Lang lang);
/// "3 Buchungen warten"; empty for 0.
std::string waiting_line(size_t waiting, Lang lang);
/// month and day from 1, weekday 0 = Sunday.
std::string date_line(int weekday, int day, int month, Lang lang);
const char *label(Label label, Lang lang);

/// Drops everything the display's font cannot draw (emoji, other scripts) and trims.
std::string printable_name(const std::string &utf8);
/// "2026-10-02T06:58:12.123Z" → milliseconds since 1970; -1 when it is not a UTC time.
int64_t parse_iso_utc(const std::string &text);

}  // namespace punch
