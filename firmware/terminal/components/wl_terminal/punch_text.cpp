#include "punch_text.h"

#include <cstdio>

namespace punch {

namespace {

const char *const SOUND_IN = "in:d=16,o=6,b=180:e,8g";
const char *const SOUND_OUT = "out:d=16,o=6,b=180:g,8e";
const char *const SOUND_NO = "no:d=8,o=4,b=140:c,p,c";

const char *pick(Lang lang, const char *de, const char *en) { return lang == Lang::DE ? de : en; }

std::string with_name(const char *greeting, const std::string &name) {
  return name.empty() ? std::string(greeting) : std::string(greeting) + " " + name;
}

}  // namespace

const char *const SOUND_READ = "read:d=32,o=6,b=200:c";

View reading_view(Lang lang) {
  return {Tone::INFO, pick(lang, "Karte gelesen", "Card read"), "", pick(lang, "Einen Moment ...", "One moment ..."),
          SOUND_READ};
}

View outcome_view(const Outcome &outcome, const std::string &action, const Person &person, Lang lang) {
  if (outcome.booked && outcome.repeated) {
    const bool in = action == "Started";
    return {Tone::INFO, pick(lang, "Schon erfasst", "Already recorded"), person.time,
            in ? pick(lang, "Du bist eingestempelt", "You are clocked in")
               : pick(lang, "Du bist ausgestempelt", "You are clocked out"),
            ""};
  }
  switch (outcome.screen) {
    case Screen::STARTED:
      return {Tone::IN, pick(lang, "Eingestempelt", "Clocked in"), person.time,
              with_name(pick(lang, "Hallo", "Hello"), person.first_name), SOUND_IN};
    case Screen::STOPPED:
      return {Tone::OUT, pick(lang, "Ausgestempelt", "Clocked out"), person.time,
              with_name(pick(lang, "Tschüss", "Goodbye"), person.first_name), SOUND_OUT};
    case Screen::CLOSED_FAILURE:
      return {Tone::OUT, pick(lang, "Ausgestempelt", "Clocked out"), person.time,
              pick(lang, "Früherer Eintrag abgeschlossen", "Earlier entry closed"), SOUND_OUT};
    case Screen::UNKNOWN_CARD:
      return {Tone::WARN, pick(lang, "Karte unbekannt", "Unknown card"), "",
              std::string(pick(lang, "Karte ...", "Card ...")) + person.card_hint +
                  pick(lang, "\nBitte beim Admin melden", "\nPlease contact your admin"),
              SOUND_NO};
    case Screen::UNKNOWN_CARD_LATER:
      return {Tone::WARN, pick(lang, "Karte unbekannt", "Unknown card"), "",
              pick(lang, "Bitte später noch einmal", "Please try again later"), SOUND_NO};
    case Screen::CARD_BLOCKED:
      return {Tone::ERROR, pick(lang, "Karte gesperrt", "Card blocked"), "",
              pick(lang, "Bitte beim Admin melden", "Please contact your admin"), SOUND_NO};
    case Screen::USE_APP_2FA:
      return {Tone::WARN, pick(lang, "Bitte die App benutzen", "Please use the app"), "",
              pick(lang, "Zwei-Faktor-Anmeldung fehlt", "Two-factor login is missing"), SOUND_NO};
    case Screen::USE_APP:
      return {Tone::WARN, pick(lang, "Bitte die App benutzen", "Please use the app"), "",
              pick(lang, "Hier nicht buchbar", "Cannot be booked here"), SOUND_NO};
    case Screen::MONTH_CLOSED:
      return {Tone::ERROR, pick(lang, "Monat abgeschlossen", "Month closed"), "",
              pick(lang, "Bitte beim Admin melden", "Please contact your admin"), SOUND_NO};
    case Screen::NOT_BOOKED:
      return {Tone::WARN, pick(lang, "Nicht gebucht", "Not booked"), "",
              pick(lang, "Bitte in der App prüfen", "Please check the app"), SOUND_NO};
    case Screen::READ_ERROR:
      return refused_scan_view(ScanResult::READ_ERROR, lang);
    case Screen::NOT_CONFIGURED:
      return problem_view(Problem::WRONG_KEY, lang);
    case Screen::CARD_SETUP:
      return {Tone::WARN, pick(lang, "Karten anlernen", "Card setup"), "",
              pick(lang, "Hier wird gerade nicht gestempelt", "No clocking in or out right now"), SOUND_NO};
    case Screen::SAVED:
      break;
  }
  return {Tone::INFO, pick(lang, "Gespeichert", "Saved"), person.time,
          pick(lang, "Wird übertragen, sobald möglich", "Will be sent as soon as possible"), ""};
}

View refused_scan_view(ScanResult result, Lang lang) {
  switch (result) {
    case ScanResult::PHONE:
      return {Tone::WARN, pick(lang, "Bitte die Karte benutzen", "Please use your card"), "",
              pick(lang, "Handys werden nicht erkannt", "Phones cannot be recognised"), SOUND_NO};
    case ScanResult::NO_CLOCK:
      return problem_view(Problem::NO_CLOCK, lang);
    case ScanResult::FULL:
      return {Tone::ERROR, pick(lang, "Speicher voll", "Storage full"), "",
              pick(lang, "Nicht gebucht. Bitte die App benutzen", "Not booked. Please use the app"), SOUND_NO};
    case ScanResult::STORAGE_ERROR:
      return problem_view(Problem::STORAGE, lang);
    case ScanResult::READ_ERROR:
    case ScanResult::QUEUED:
      break;
  }
  return {Tone::WARN, pick(lang, "Lesefehler", "Read error"), "",
          pick(lang, "Bitte noch einmal vorhalten", "Please hold the card again"), SOUND_NO};
}

View setup_view(SetupResult result, int number, Lang lang) {
  switch (result) {
    case SetupResult::NUMBERED:
      return {Tone::IN, pick(lang, "Karte erfasst", "Card added"), std::to_string(number),
              pick(lang, "Sag dem Admin diese Nummer", "Tell the admin this number"), SOUND_IN};
    case SetupResult::ASSIGNED:
      return {Tone::INFO, pick(lang, "Bereits vergeben", "Already assigned"), "",
              pick(lang, "Diese Karte gehört schon jemandem", "This card belongs to somebody"), SOUND_NO};
    case SetupResult::ENDED:
      return {Tone::WARN, pick(lang, "Anlernen beendet", "Card setup finished"), "",
              pick(lang, "Zum Stempeln noch einmal vorhalten", "Hold it again to clock in or out"), SOUND_NO};
    case SetupResult::FAILED:
      break;
  }
  return {Tone::ERROR, pick(lang, "Keine Verbindung", "No connection"), "",
          pick(lang, "Karte nicht erfasst", "Card not added"), SOUND_NO};
}

std::string problem_line(Problem problem, Lang lang) {
  switch (problem) {
    case Problem::STORAGE:
      return pick(lang, "Speicherfehler", "Storage error");
    case Problem::WRONG_KEY:
      return pick(lang, "Terminal nicht eingerichtet", "Terminal not configured");
    case Problem::NO_NETWORK:
      return pick(lang, "Kein Netzwerk", "No network");
    case Problem::NO_CLOCK:
      return pick(lang, "Uhrzeit fehlt", "Time unknown");
    case Problem::NO_SERVER:
      return pick(lang, "Server nicht erreichbar", "Server not reachable");
    case Problem::READER:
      return pick(lang, "Kartenleser gestört", "Card reader fault");
    case Problem::NONE:
      break;
  }
  return "";
}

View problem_view(Problem problem, Lang lang) {
  return {Tone::ERROR, problem_line(problem, lang), "",
          pick(lang, "Nicht gebucht. Bitte die App benutzen", "Not booked. Please use the app"), SOUND_NO};
}

std::string waiting_line(size_t waiting, Lang lang) {
  if (waiting == 0)
    return "";
  if (waiting == 1)
    return pick(lang, "1 Buchung wartet", "1 scan waiting");
  return std::to_string(waiting) + pick(lang, " Buchungen warten", " scans waiting");
}

std::string date_line(int weekday, int day, int month, Lang lang) {
  static const char *const DAYS[2][7] = {
      {"Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"},
      {"Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"}};
  static const char *const MONTHS[2][12] = {
      {"Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November",
       "Dezember"},
      {"January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November",
       "December"}};
  if (weekday < 0 || weekday > 6 || month < 1 || month > 12)
    return "";
  const int l = static_cast<int>(lang);
  return std::string(DAYS[l][weekday]) + ", " + std::to_string(day) + (lang == Lang::DE ? ". " : " ") +
         MONTHS[l][month - 1];
}

const char *label(Label label, Lang lang) {
  switch (label) {
    case Label::HOLD_CARD:
      return pick(lang, "Karte vorhalten", "Hold your card here");
    case Label::BACK:
      return pick(lang, "Zurück", "Back");
    case Label::REFUSED:
      return pick(lang, "Abgelehnt", "Refused");
    case Label::NONE_REFUSED:
      return pick(lang, "Keine abgelehnten Buchungen", "No refused scans");
    case Label::OTHER_LANGUAGE:
      return pick(lang, "EN", "DE");
    case Label::SETUP_TITLE:
      return pick(lang, "Karten anlernen", "Card setup");
    case Label::SETUP_HINT:
      return pick(lang, "Hier wird gerade nicht gestempelt", "No clocking in or out right now");
    case Label::STATUS:
      break;
  }
  return "Status";
}

std::string printable_name(const std::string &utf8) {
  std::string out;
  for (size_t i = 0; i < utf8.size();) {
    const auto c = static_cast<unsigned char>(utf8[i]);
    const size_t len = c < 0x80 ? 1 : c >= 0xF8 ? 0 : c >= 0xF0 ? 4 : c >= 0xE0 ? 3 : c >= 0xC0 ? 2 : 0;
    bool broken = len == 0 || i + len > utf8.size();
    for (size_t k = 1; !broken && k < len; k++)
      broken = (static_cast<unsigned char>(utf8[i + k]) & 0xC0) != 0x80;
    if (broken) {
      i++;
      continue;
    }
    // Latin with accents: up to U+017F, plus the Romanian letters U+0218 to U+021B
    bool known = len == 1 ? (c >= 0x20 && c < 0x7F) : false;
    if (len == 2) {
      const unsigned code = ((c & 0x1Fu) << 6) | (static_cast<unsigned char>(utf8[i + 1]) & 0x3Fu);
      known = (code >= 0xC0 && code <= 0x17F) || (code >= 0x218 && code <= 0x21B);
    }
    if (known && !(c == ' ' && (out.empty() || out.back() == ' ')))
      out.append(utf8, i, len);
    i += len;
  }
  while (!out.empty() && out.back() == ' ')
    out.pop_back();
  return out;
}

int64_t parse_iso_utc(const std::string &text) {
  int year, month, day, hour, minute, second, read = 0;
  if (sscanf(text.c_str(), "%4d-%2d-%2dT%2d:%2d:%2d%n", &year, &month, &day, &hour, &minute, &second, &read) != 6 ||
      read != 19 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 60)
    return -1;
  size_t i = 19;
  int ms = 0;
  if (i < text.size() && text[i] == '.') {
    int scale = 100;
    for (i++; i < text.size() && text[i] >= '0' && text[i] <= '9'; i++, scale /= 10)
      ms += (text[i] - '0') * scale;
  }
  if (text.compare(i, std::string::npos, "Z") != 0)
    return -1;
  // Inverse of iso_utc (Howard Hinnant's days_from_civil)
  const int y = month <= 2 ? year - 1 : year;
  const int64_t era = y / 400;
  const int64_t yoe = y - era * 400;
  const int64_t doy = (153 * (month + (month > 2 ? -3 : 9)) + 2) / 5 + day - 1;
  const int64_t days = era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468;
  return (((days * 24 + hour) * 60 + minute) * 60 + second) * 1000 + ms;
}

}  // namespace punch
