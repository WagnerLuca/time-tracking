// The texts on the display: complete, both languages, and nothing the font cannot draw.
#include <cstdio>
#include <cstdlib>
#include <set>

#include "../components/wl_terminal/punch_text.h"

using namespace punch;

#define CHECK(condition) \
  do { \
    if (!(condition)) { \
      fprintf(stderr, "%s:%d: %s\n", __FILE__, __LINE__, #condition); \
      exit(1); \
    } \
  } while (0)

static const Lang LANGS[] = {Lang::DE, Lang::EN};

static void complete(const View &view) {
  CHECK(!view.headline.empty());
  CHECK(!view.detail.empty());
  CHECK(view.sound != nullptr);
  CHECK(view.headline.size() <= 30);  // two lines at most in the large font
}

static void every_screen() {
  const Person mia{"Mia", "07:58", "3B9C"};
  for (Lang lang : LANGS) {
    for (int s = 0; s <= static_cast<int>(Screen::SAVED); s++) {
      Outcome outcome;
      outcome.screen = static_cast<Screen>(s);
      outcome.booked = s <= static_cast<int>(Screen::CLOSED_FAILURE);
      const View view = outcome_view(outcome, "", mia, lang);
      complete(view);
      // Only what was booked or saved carries a time, and only failures sound like one
      const bool fine = outcome.booked || outcome.screen == Screen::SAVED;
      CHECK(view.time == (fine ? "07:58" : ""));
      CHECK((view.tone == Tone::WARN || view.tone == Tone::ERROR) == !fine);
      CHECK((std::string(view.sound).rfind("no:", 0) == 0) == !fine);
    }
    for (int r = 0; r <= static_cast<int>(ScanResult::STORAGE_ERROR); r++)
      complete(refused_scan_view(static_cast<ScanResult>(r), lang));
    for (int p = 1; p <= static_cast<int>(Problem::READER); p++)
      complete(problem_view(static_cast<Problem>(p), lang));
    complete(reading_view(lang));
    for (int r = 0; r <= static_cast<int>(SetupResult::FAILED); r++) {
      const View view = setup_view(static_cast<SetupResult>(r), 12, lang);
      complete(view);
      CHECK(view.time == (r == static_cast<int>(SetupResult::NUMBERED) ? "12" : ""));
    }
  }
  CHECK(problem_line(Problem::NONE, Lang::DE).empty());
}

static void languages_differ() {
  for (int s = 0; s <= static_cast<int>(Screen::SAVED); s++) {
    Outcome outcome;
    outcome.screen = static_cast<Screen>(s);
    CHECK(outcome_view(outcome, "", {}, Lang::DE).headline != outcome_view(outcome, "", {}, Lang::EN).headline);
  }
}

static void repeated_scan_says_what_holds() {
  Outcome outcome;
  outcome.booked = outcome.repeated = true;
  outcome.screen = Screen::STARTED;
  CHECK(outcome_view(outcome, "Started", {"Mia", "07:58", ""}, Lang::EN).detail == "You are clocked in");
  CHECK(outcome_view(outcome, "Stopped", {"Mia", "16:32", ""}, Lang::EN).detail == "You are clocked out");
  CHECK(outcome_view(outcome, "ClosedFailure", {"Mia", "16:32", ""}, Lang::DE).detail == "Du bist ausgestempelt");
}

static void greeting_without_a_name() {
  Outcome outcome;
  outcome.booked = true;
  outcome.screen = Screen::STARTED;
  CHECK(outcome_view(outcome, "Started", {"", "07:58", ""}, Lang::DE).detail == "Hallo");
}

static void names() {
  CHECK(printable_name("Mia") == "Mia");
  CHECK(printable_name("Yıldız Şebnem") == "Yıldız Şebnem");
  CHECK(printable_name("Jürgen-Ștefan O'Neill") == "Jürgen-Ștefan O'Neill");
  CHECK(printable_name("Mia 🎉") == "Mia");
  CHECK(printable_name("🎉 Mia") == "Mia");
  CHECK(printable_name("Мария").empty());
  CHECK(printable_name("A\nB\x01") == "AB");
  CHECK(printable_name("Mia\xC3") == "Mia");  // cut in the middle of a letter
  CHECK(printable_name("\xFF\x80Mia") == "Mia");
}

static void dates_and_counts() {
  CHECK(date_line(3, 23, 12, Lang::DE) == "Mittwoch, 23. Dezember");
  CHECK(date_line(0, 1, 3, Lang::EN) == "Sunday, 1 March");
  CHECK(date_line(7, 1, 3, Lang::EN).empty());
  CHECK(date_line(1, 1, 13, Lang::EN).empty());
  CHECK(waiting_line(0, Lang::DE).empty());
  CHECK(waiting_line(1, Lang::DE) == "1 Buchung wartet");
  CHECK(waiting_line(12, Lang::EN) == "12 scans waiting");
}

static void iso_times() {
  CHECK(parse_iso_utc("1970-01-01T00:00:00Z") == 0);
  CHECK(parse_iso_utc("2026-10-02T06:58:12Z") == 1790924292000);
  CHECK(parse_iso_utc("2026-10-02T06:58:12.622339Z") == 1790924292622);
  CHECK(parse_iso_utc("2026-10-02T06:58:12.5Z") == 1790924292500);
  for (const char *bad : {"", "2026-10-02", "2026-10-02T06:58:12", "2026-10-02T06:58:12+02:00", "2026-13-02T06:58:12Z",
                          "2026-10-02T25:58:12Z", "null"})
    CHECK(parse_iso_utc(bad) == -1);
  for (int64_t ms = 1700000000123; ms < 2100000000000; ms += 86399999777 / 7)
    CHECK(parse_iso_utc(iso_utc(ms)) == ms);
}

int main() {
  every_screen();
  languages_differ();
  repeated_scan_says_what_holds();
  greeting_without_a_name();
  names();
  dates_and_counts();
  iso_times();
  puts("punch_text: all tests passed");
}
