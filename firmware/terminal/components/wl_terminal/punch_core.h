// Queue rules of the wall terminal: which scan is sent when, and what each server answer means.
// Plain C++17 without ESPHome or ESP-IDF, so tests/ and simulator/ run the very same code on a PC.
// Contract with the server: docs/TERMINAL.md. Not thread-safe: one task owns a PunchQueue.
#pragma once

#include <cstdint>
#include <functional>
#include <optional>
#include <string>
#include <vector>

#ifdef USE_ESP32
#include <esp_heap_caps.h>

#include <cstdlib>
#endif

namespace punch {

/// One scan as it lies in flash. Written once before the beep, erased once when it is settled.
struct Scan {
  uint32_t seq{0};
  std::string uid;    // normalised: 04A23B9C
  int64_t at_ms{0};   // UTC, milliseconds since 1970
};

#ifdef USE_ESP32
/// A full queue takes 120 kB. That is most of the internal memory, which Wi-Fi and TLS need: use the PSRAM.
template<typename T> struct ScanAllocator {
  using value_type = T;
  ScanAllocator() = default;
  template<typename U> ScanAllocator(const ScanAllocator<U> &) {}
  T *allocate(size_t n) {
    void *p = heap_caps_malloc_prefer(n * sizeof(T), 2, MALLOC_CAP_SPIRAM, MALLOC_CAP_8BIT);
    if (p == nullptr)
      abort();
    return static_cast<T *>(p);
  }
  void deallocate(T *p, size_t) { heap_caps_free(p); }
  template<typename U> bool operator==(const ScanAllocator<U> &) const { return true; }
  template<typename U> bool operator!=(const ScanAllocator<U> &) const { return false; }
};
using Scans = std::vector<Scan, ScanAllocator<Scan>>;
#else
using Scans = std::vector<Scan>;
#endif

/// Survives power cuts. Every call must be complete in flash when it returns true.
class PunchStore {
 public:
  virtual ~PunchStore() = default;
  /// False when the storage cannot be read. New storage is not an error: empty install id, no scans.
  virtual bool load(std::string &install_id, uint32_t &reserved_seq, Scans &scans) = 0;
  virtual bool save_install_id(const std::string &install_id) = 0;
  /// No number below this one is ever used again.
  virtual bool save_reserved_seq(uint32_t reserved_seq) = 0;
  virtual bool put(const Scan &scan) = 0;
  virtual bool erase(uint32_t seq) = 0;
  /// A scan that was not booked, for the status page. Best effort.
  virtual void journal(const Scan &scan, const std::string &code) = 0;
};

enum class ScanResult {
  QUEUED,
  READ_ERROR,     // no usable card number
  PHONE,          // random number of a phone, different on every scan
  NO_CLOCK,       // time unknown: a guessed scan time is worse than none
  FULL,           // never overwrites older scans
  STORAGE_ERROR,  // not saved, so not accepted
};

/// What the person at the terminal gets to see (plan, table 3.4).
enum class Screen {
  STARTED,
  STOPPED,
  CLOSED_FAILURE,
  UNKNOWN_CARD,
  UNKNOWN_CARD_LATER,
  CARD_BLOCKED,
  USE_APP_2FA,
  USE_APP,
  MONTH_CLOSED,
  NOT_BOOKED,
  READ_ERROR,
  NOT_CONFIGURED,
  CARD_SETUP,  // the terminal was switched to card setup a moment ago
  SAVED,
};

struct Request {
  uint32_t seq{0};
  std::string client_punch_id;
  std::string badge_id;
  std::string scanned_at;  // ISO 8601 UTC; empty for a live scan: leave the field out
};

/// The transport's view of a response. Everything the device could not read stays empty.
struct Answer {
  int status{0};             // 0 or less: no answer (timeout, DNS, TLS, no network)
  bool problem_json{false};  // Content-Type application/problem+json
  std::string code;          // problem details: "code"
  std::string action;        // 200: "action"
  bool repeated{false};      // 200: "repeated"
};

struct Outcome {
  uint32_t seq{0};
  Screen screen{Screen::SAVED};
  bool settled{false};  // the scan has left the queue
  bool booked{false};
  bool repeated{false};
};

struct Config {
  std::string device{"terminal"};  // start of every punch id
  size_t capacity{3000};
  int64_t live_ms{5000};           // older scans are sent as queued ones
  int64_t min_gap_ms{1000};        // between two queued scans: stays below the server's 120 per minute
  int64_t backoff_first_ms{1000};
  int64_t backoff_max_ms{300000};
  int max_app_errors{10};          // unexpected app errors for one scan before it is set aside
};

/// "04-A2-3B-9C", "04:a2 3b:9c" → "04A23B9C"; empty when it is not a card number.
std::string normalize_uid(const std::string &uid);
/// Whether a card can be used at all: QUEUED with its number in `card`, or READ_ERROR or PHONE.
ScanResult check_card(const std::string &uid, std::string &card);
/// ISO 8601 in UTC with milliseconds.
std::string iso_utc(int64_t epoch_ms);

class PunchQueue {
 public:
  /// `random` returns any 32-bit number (esp_random on the device).
  PunchQueue(PunchStore &store, Config config, std::function<uint32_t()> random);

  /// Loads the queue. False: storage unusable, the terminal must refuse scans.
  bool begin();

  /// A card was read. On QUEUED it is safe in flash: beep now. `now_ms` is UTC and only read if `clock_valid`.
  ScanResult scan(const std::string &uid, int64_t now_ms, bool clock_valid);

  /// The request to send now, or nothing. While one is out, returns nothing until `answered`.
  /// `mono_ms` is time since boot: a corrected clock must not disturb waiting times.
  std::optional<Request> next(int64_t mono_ms, int64_t now_ms);
  /// Milliseconds until `next` may have something; -1 when only a new scan or answer changes that.
  int64_t wait_ms(int64_t mono_ms) const;

  /// The answer to the last request.
  Outcome answered(const Answer &answer, int64_t mono_ms);

  /// The network is back: try at once instead of sitting out the wait.
  void wake();

  size_t waiting() const { return this->scans_.size() - this->first_; }
  /// Scan time of the oldest waiting scan, 0 when none.
  int64_t oldest_ms() const { return this->waiting() == 0 ? 0 : this->scans_[this->first_].at_ms; }
  /// The number given to the latest scan.
  uint32_t last_seq() const { return this->next_seq_ - 1; }
  /// The server refused the key. Nothing is sent until a restart (a new key means new firmware).
  bool stopped() const { return this->stopped_; }

 private:
  Outcome keep_(Screen screen, int64_t mono_ms);
  void drop_first_();
  Outcome settle_(Screen screen, const std::string &refusal);

  PunchStore &store_;
  Config config_;
  std::function<uint32_t()> random_;
  std::string install_id_;
  // Oldest first, from index first_. One block of full size from the start, so memory never runs out later
  Scans scans_;
  size_t first_{0};
  uint32_t next_seq_{1};
  uint32_t reserved_seq_{1};
  int64_t next_try_ms_{0};
  int64_t last_sent_ms_{0};
  int failures_{0};         // in a row, sets the wait
  int app_errors_{0};       // of the oldest scan
  bool ready_{false};
  bool out_{false};
  bool stopped_{false};
  bool attempted_{false};   // the oldest scan was sent before, maybe by an earlier run
};

}  // namespace punch
