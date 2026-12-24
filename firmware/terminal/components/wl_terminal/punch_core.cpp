#include "punch_core.h"

#include <algorithm>
#include <cstdio>

namespace punch {

namespace {

constexpr uint32_t SEQ_BLOCK = 100;           // flash is written once per block, not per scan
constexpr int64_t CLOCK_STEP_MS = 2 * 60000;  // corrections up to this size keep the scan order

bool starts_with(const std::string &text, const char *prefix) { return text.rfind(prefix, 0) == 0; }

/// The app's own refusals from docs/TERMINAL.md. Anything else is not a verdict about the scan.
std::optional<Screen> refusal(const Answer &a) {
  static const struct {
    int status;
    const char *code;
    Screen screen;
  } EXACT[] = {
      {404, "terminal.unknownCard", Screen::UNKNOWN_CARD},
      {429, "terminal.tooManyUnknown", Screen::UNKNOWN_CARD_LATER},
      {403, "terminal.cardBlocked", Screen::CARD_BLOCKED},
      {403, "org.twoFactorRequired", Screen::USE_APP_2FA},
      {409, "terminal.timerElsewhere", Screen::USE_APP},
      {409, "period.closed", Screen::MONTH_CLOSED},
      {409, "terminal.cardSetup", Screen::CARD_SETUP},
      {409, "terminal.outOfOrder", Screen::NOT_BOOKED},
      {409, "entry.overlap", Screen::NOT_BOOKED},
      {409, "timer.alreadyRunning", Screen::NOT_BOOKED},
      {404, "entry.notFound", Screen::NOT_BOOKED},
      {400, "terminal.scannedAtOutOfRange", Screen::NOT_BOOKED},
      {400, "terminal.cardRequired", Screen::READ_ERROR},
      {400, "", Screen::READ_ERROR},  // model validation carries no code
  };
  for (const auto &e : EXACT) {
    if (a.status == e.status && a.code == e.code)
      return e.screen;
  }
  if (a.status == 400 && starts_with(a.code, "entry."))
    return Screen::NOT_BOOKED;
  return std::nullopt;
}

std::optional<Screen> accepted(const std::string &action) {
  if (action == "Started")
    return Screen::STARTED;
  if (action == "Stopped")
    return Screen::STOPPED;
  if (action == "ClosedFailure")
    return Screen::CLOSED_FAILURE;
  return std::nullopt;
}

}  // namespace

std::string normalize_uid(const std::string &uid) {
  std::string out;
  for (char c : uid) {
    if (c == '-' || c == ':' || c == ' ')
      continue;
    if (c >= 'a' && c <= 'f')
      c = static_cast<char>(c - 'a' + 'A');
    if (!((c >= '0' && c <= '9') || (c >= 'A' && c <= 'F')))
      return "";
    out += c;
  }
  // ISO 14443: 4, 7 or 10 bytes
  return out.size() == 8 || out.size() == 14 || out.size() == 20 ? out : "";
}

ScanResult check_card(const std::string &uid, std::string &card) {
  card = normalize_uid(uid);
  if (card.empty())
    return ScanResult::READ_ERROR;
  return card.size() == 8 && starts_with(card, "08") ? ScanResult::PHONE : ScanResult::QUEUED;
}

std::string iso_utc(int64_t epoch_ms) {
  int64_t ms = epoch_ms % 86400000;
  int64_t days = epoch_ms / 86400000;
  if (ms < 0) {
    ms += 86400000;
    days--;
  }
  // Days to date (Howard Hinnant's civil_from_days); gmtime_r differs between platforms
  days += 719468;
  const int64_t era = (days >= 0 ? days : days - 146096) / 146097;
  const unsigned doe = static_cast<unsigned>(days - era * 146097);
  const unsigned yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
  const unsigned doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  const unsigned mp = (5 * doy + 2) / 153;
  const unsigned day = doy - (153 * mp + 2) / 5 + 1;
  const unsigned month = mp < 10 ? mp + 3 : mp - 9;
  const int year = static_cast<int>(yoe + era * 400) + (month <= 2 ? 1 : 0);
  const int t = static_cast<int>(ms);
  char buf[64];
  snprintf(buf, sizeof(buf), "%04d-%02u-%02uT%02d:%02d:%02d.%03dZ", year, month, day, t / 3600000, t / 60000 % 60,
           t / 1000 % 60, t % 1000);
  return buf;
}

PunchQueue::PunchQueue(PunchStore &store, Config config, std::function<uint32_t()> random)
    : store_(store), config_(std::move(config)), random_(std::move(random)) {}

bool PunchQueue::begin() {
  uint32_t reserved = 0;
  this->ready_ = false;
  Scans &scans = this->scans_;
  scans.clear();
  scans.reserve(this->config_.capacity);
  this->first_ = 0;
  this->install_id_.clear();
  if (!this->store_.load(this->install_id_, reserved, scans))
    return false;
  if (this->install_id_.empty()) {
    // New or erased storage: without a new id the counter would reuse old punch ids, and the server
    // would answer those with the old result and book nothing
    char buf[20];
    snprintf(buf, sizeof(buf), "%08lx", static_cast<unsigned long>(this->random_()));
    if (!this->store_.save_install_id(buf))
      return false;
    this->install_id_ = buf;
  }
  std::sort(scans.begin(), scans.end(), [](const Scan &a, const Scan &b) { return a.seq < b.seq; });
  this->next_seq_ = std::max<uint32_t>(reserved, 1);
  if (!scans.empty())
    this->next_seq_ = std::max(this->next_seq_, scans.back().seq + 1);
  this->reserved_seq_ = this->next_seq_;  // the next scan reserves a new block
  this->attempted_ = true;                // may have been sent just before the power cut
  this->out_ = false;
  this->ready_ = true;
  return true;
}

ScanResult PunchQueue::scan(const std::string &uid, int64_t now_ms, bool clock_valid) {
  std::string card;
  if (const ScanResult result = check_card(uid, card); result != ScanResult::QUEUED)
    return result;
  if (!clock_valid)
    return ScanResult::NO_CLOCK;
  if (!this->ready_)
    return ScanResult::STORAGE_ERROR;
  if (this->waiting() >= this->config_.capacity)
    return ScanResult::FULL;

  if (this->next_seq_ >= this->reserved_seq_) {
    if (!this->store_.save_reserved_seq(this->next_seq_ + SEQ_BLOCK))
      return ScanResult::STORAGE_ERROR;
    this->reserved_seq_ = this->next_seq_ + SEQ_BLOCK;
  }

  Scan scan{this->next_seq_, card, now_ms};
  // The clock was set back a little: keep the order, the server refuses scans that go back in time
  if (this->waiting() != 0) {
    const int64_t last = this->scans_.back().at_ms;
    if (now_ms < last && last - now_ms <= CLOCK_STEP_MS)
      scan.at_ms = last;
  }
  // The number is spent even if writing fails: part of the record may be in flash
  this->next_seq_++;
  if (!this->store_.put(scan)) {
    this->store_.erase(scan.seq);
    return ScanResult::STORAGE_ERROR;
  }
  if (this->waiting() == 0)
    this->attempted_ = false;
  if (this->scans_.size() == this->scans_.capacity()) {  // make room in place
    this->scans_.erase(this->scans_.begin(), this->scans_.begin() + static_cast<ptrdiff_t>(this->first_));
    this->first_ = 0;
  }
  this->scans_.push_back(scan);
  return ScanResult::QUEUED;
}

int64_t PunchQueue::wait_ms(int64_t mono_ms) const {
  if (this->waiting() == 0 || this->out_ || this->stopped_)
    return -1;
  return std::max<int64_t>(0, this->next_try_ms_ - mono_ms);
}

std::optional<Request> PunchQueue::next(int64_t mono_ms, int64_t now_ms) {
  if (this->wait_ms(mono_ms) != 0)
    return std::nullopt;
  const Scan &scan = this->scans_[this->first_];
  const int64_t age = now_ms - scan.at_ms;
  const bool live = !this->attempted_ && age >= 0 && age <= this->config_.live_ms;

  Request request;
  request.seq = scan.seq;
  request.badge_id = scan.uid;
  const std::string tail = "-" + this->install_id_ + "-" + std::to_string(scan.seq);
  request.client_punch_id = this->config_.device.substr(0, 64 - tail.size()) + tail;
  if (!live)
    request.scanned_at = iso_utc(scan.at_ms);
  this->out_ = true;
  this->attempted_ = true;
  this->last_sent_ms_ = mono_ms;
  return request;
}

Outcome PunchQueue::answered(const Answer &answer, int64_t mono_ms) {
  if (!this->out_ || this->waiting() == 0)
    return {};
  this->out_ = false;

  if (answer.status == 200) {
    // A guest Wi-Fi page answers 200 as well
    const auto screen = accepted(answer.action);
    if (!screen)
      return this->keep_(Screen::SAVED, mono_ms);
    Outcome outcome = this->settle_(*screen, "");
    outcome.booked = true;
    outcome.repeated = answer.repeated;
    return outcome;
  }
  // Proxies and guest Wi-Fi send their own 4xx: only the app's problem JSON is a verdict
  if (answer.status < 400 || answer.status >= 500 || !answer.problem_json)
    return this->keep_(Screen::SAVED, mono_ms);
  if (answer.status == 401 && answer.code == "terminal.invalidKey") {
    this->stopped_ = true;
    return this->keep_(Screen::NOT_CONFIGURED, mono_ms);
  }
  if (const auto screen = refusal(answer))
    return this->settle_(*screen, answer.code.empty() ? "http.400" : answer.code);
  if (answer.status == 429)  // too many requests from this key: says nothing about the scan
    return this->keep_(Screen::SAVED, mono_ms);
  // common.* or a code this firmware does not know: retry, but never block everybody behind it forever
  if (++this->app_errors_ >= this->config_.max_app_errors)
    return this->settle_(Screen::NOT_BOOKED, answer.code.empty() ? "http." + std::to_string(answer.status) : answer.code);
  return this->keep_(Screen::SAVED, mono_ms);
}

void PunchQueue::wake() {
  this->failures_ = 0;
  this->next_try_ms_ = 0;
}

Outcome PunchQueue::keep_(Screen screen, int64_t mono_ms) {
  int64_t wait = this->config_.backoff_first_ms;
  for (int i = 0; i < this->failures_ && wait < this->config_.backoff_max_ms; i++)
    wait *= 2;
  wait = std::min(wait, this->config_.backoff_max_ms);
  this->failures_++;
  // Up to a quarter less, so terminals do not all come back in the same second
  wait -= static_cast<int64_t>(this->random_() % 1000) * (wait / 4) / 1000;
  this->next_try_ms_ = mono_ms + wait;
  Outcome outcome;
  outcome.seq = this->scans_[this->first_].seq;
  outcome.screen = screen;
  return outcome;
}

void PunchQueue::drop_first_() {
  if (++this->first_ == this->scans_.size()) {
    this->scans_.clear();
    this->first_ = 0;
  }
}

Outcome PunchQueue::settle_(Screen screen, const std::string &refusal) {
  const Scan scan = this->scans_[this->first_];
  if (!refusal.empty())
    this->store_.journal(scan, refusal);
  // If erasing fails, the scan comes back after a restart; the server knows its punch id then
  this->store_.erase(scan.seq);
  this->drop_first_();
  this->failures_ = 0;
  this->app_errors_ = 0;
  this->attempted_ = false;
  // The next one waits its turn only if there is a backlog; a card held up now is sent at once
  this->next_try_ms_ = this->waiting() == 0 ? 0 : this->last_sent_ms_ + this->config_.min_gap_ms;
  Outcome outcome;
  outcome.seq = scan.seq;
  outcome.screen = screen;
  outcome.settled = true;
  return outcome;
}

}  // namespace punch
