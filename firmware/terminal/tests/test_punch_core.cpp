// Tests of the queue rules on a PC: `make -C firmware/terminal test`.
#include <cstdio>
#include <cstdlib>
#include <map>
#include <random>
#include <set>

#include "../components/wl_terminal/punch_core.h"

using namespace punch;

static int failures = 0;
#define CHECK(condition) \
  do { \
    if (!(condition)) { \
      printf("%s:%d: %s\n", __FILE__, __LINE__, #condition); \
      failures++; \
    } \
  } while (0)

struct PowerCut {};

/// Flash that keeps its content across "restarts" and can lose power before or after any write.
struct FakeFlash : PunchStore {
  std::string install;
  uint32_t reserved{0};
  std::map<uint32_t, Scan> scans;
  std::vector<std::pair<uint32_t, std::string>> refused;
  int reserved_writes{0};
  bool readable{true}, writable{true};
  std::function<bool()> cut = [] { return false; };

  template<typename F> bool write(F apply) {
    if (cut())
      throw PowerCut{};
    if (!writable)
      return false;
    apply();
    if (cut())
      throw PowerCut{};
    return true;
  }
  bool load(std::string &id, uint32_t &res, std::vector<Scan> &out) override {
    id = install;
    res = reserved;
    // Deliberately not in order: NVS does not promise one
    for (auto it = scans.rbegin(); it != scans.rend(); ++it)
      out.push_back(it->second);
    return readable;
  }
  bool save_install_id(const std::string &id) override {
    return write([&] { install = id; });
  }
  bool save_reserved_seq(uint32_t seq) override {
    return write([&] { reserved = seq; reserved_writes++; });
  }
  bool put(const Scan &scan) override {
    return write([&] { scans[scan.seq] = scan; });
  }
  bool erase(uint32_t seq) override {
    return write([&] { scans.erase(seq); });
  }
  void journal(const Scan &scan, const std::string &code) override { refused.emplace_back(scan.seq, code); }
};

static const int64_t T0 = 1798012800000;  // 2026-12-23T08:00:00Z
static Answer ok(const char *action, bool repeated = false) { return {200, false, "", action, repeated}; }
static Answer problem(int status, const char *code) { return {status, true, code, "", false}; }
static uint32_t zero() { return 0; }

struct Bench {
  FakeFlash flash;
  PunchQueue queue;
  explicit Bench(Config config = {}) : queue(flash, config, zero) { CHECK(queue.begin()); }
};

static void card_numbers() {
  CHECK(normalize_uid("04-A2-3B-9C") == "04A23B9C");
  CHECK(normalize_uid("04:a2 3b:9c") == "04A23B9C");
  CHECK(normalize_uid("04-A2-3B-9C-11-22-33") == "04A23B9C112233");
  CHECK(normalize_uid("").empty());
  CHECK(normalize_uid("04-A2").empty());
  CHECK(normalize_uid("04-A2-3B-XY").empty());
  CHECK(iso_utc(T0) == "2026-12-23T08:00:00.000Z");
  CHECK(iso_utc(951825599999) == "2000-02-29T11:59:59.999Z");
  CHECK(iso_utc(1735689599001) == "2024-12-31T23:59:59.001Z");
}

static void what_a_scan_may_answer() {
  Bench b;
  CHECK(b.queue.scan("zz", T0, true) == ScanResult::READ_ERROR);
  CHECK(b.queue.scan("08-11-22-33", T0, true) == ScanResult::PHONE);
  CHECK(b.queue.scan("08-11-22-33-44-55-66", T0, true) == ScanResult::QUEUED);  // only 4 bytes are random
  CHECK(b.queue.scan("04A23B9C", T0, false) == ScanResult::NO_CLOCK);
  CHECK(b.queue.waiting() == 1 && b.flash.scans.size() == 1);

  b.flash.writable = false;
  CHECK(b.queue.scan("04A23B9C", T0, true) == ScanResult::STORAGE_ERROR);
  CHECK(b.queue.waiting() == 1);
  b.flash.writable = true;

  Config small;
  small.capacity = 2;
  Bench full(small);
  CHECK(full.queue.scan("04A23B9C", T0, true) == ScanResult::QUEUED);
  CHECK(full.queue.scan("04A23B9D", T0 + 1, true) == ScanResult::QUEUED);
  CHECK(full.queue.scan("04A23B9E", T0 + 2, true) == ScanResult::FULL);
  CHECK(full.flash.scans.count(1) == 1);  // the oldest is still there

  FakeFlash broken;
  broken.readable = false;
  PunchQueue queue(broken, {}, zero);
  CHECK(!queue.begin());
  CHECK(queue.scan("04A23B9C", T0, true) == ScanResult::STORAGE_ERROR);
}

/// The queue lives in one block of memory: a full one must keep working while scans come and go.
static void full_queue_makes_room_in_place() {
  Config small;
  small.capacity = 3;
  Bench b(small);
  int64_t mono = 1000;
  uint32_t expected = 1;
  for (int i = 0; i < 50; i++) {
    while (b.queue.scan("04A23B9C", T0 + i, true) == ScanResult::QUEUED) {
    }
    CHECK(b.queue.waiting() == 3 && b.flash.scans.size() == 3);
    for (int sent = 0; sent < 1 + i % 3; sent++) {
      mono += 5000;
      const auto request = b.queue.next(mono, T0 + mono);
      CHECK(request && request->seq == expected++);
      Answer ok;
      ok.status = 200;
      ok.action = "Started";
      CHECK(b.queue.answered(ok, mono).settled);
    }
    CHECK(b.queue.waiting() == static_cast<size_t>(2 - i % 3));
  }
}

static void live_or_queued() {
  Bench b;
  b.queue.scan("04A23B9C", T0, true);
  auto live = b.queue.next(1000, T0 + 100);
  CHECK(live && live->scanned_at.empty() && live->badge_id == "04A23B9C");
  CHECK(live->client_punch_id == "terminal-00000000-1");
  CHECK(!b.queue.next(1000, T0 + 100));  // one at a time

  // Another card while the first is out joins the end
  b.queue.scan("04A23B9D", T0 + 200, true);
  CHECK(!b.queue.next(1100, T0 + 300));

  // No answer: the retry has the same id and now names the scan time
  CHECK(!b.queue.answered({}, 2000).settled);
  CHECK(!b.queue.next(2500, T0 + 1600));
  auto retry = b.queue.next(3000, T0 + 2100);
  CHECK(retry && retry->client_punch_id == live->client_punch_id && retry->scanned_at == iso_utc(T0));
  Outcome done = b.queue.answered(ok("Started"), 3100);
  CHECK(done.settled && done.booked && done.seq == 1 && done.screen == Screen::STARTED);

  // Backlog: at most one per second. The second was never sent, but is older than 5 s by now
  CHECK(!b.queue.next(3500, T0 + 6000));
  auto second = b.queue.next(4000, T0 + 6500);
  CHECK(second && second->scanned_at == iso_utc(T0 + 200));
  b.queue.answered(ok("Stopped"), 4100);

  // Empty queue: a new card goes out at once
  b.queue.scan("04A23B9E", T0 + 6700, true);
  auto next = b.queue.next(4200, T0 + 6700);
  CHECK(next && next->scanned_at.empty());
}

static void restart_with_a_sent_scan() {
  Bench b;
  b.queue.scan("04A23B9C", T0, true);
  const auto sent = b.queue.next(0, T0);
  PunchQueue again(b.flash, {}, [] { return 7u; });
  CHECK(again.begin());
  const auto retry = again.next(0, T0 + 1000);  // still "fresh", but the server may know it already
  CHECK(retry && retry->client_punch_id == sent->client_punch_id && retry->scanned_at == iso_utc(T0));
}

static void clock_corrections() {
  Bench b;
  b.queue.scan("04A23B9C", T0, true);
  b.queue.scan("04A23B9D", T0 - 30000, true);    // set back by 30 s: order is kept
  b.queue.scan("04A23B9E", T0 - 3600000, true);  // a wrong hour is left as it is, the server decides
  CHECK(b.flash.scans[2].at_ms == T0);
  CHECK(b.flash.scans[3].at_ms == T0 - 3600000);
  // A clock behind the scan time never makes a scan "live"
  CHECK(!b.queue.next(0, T0 - 1000)->scanned_at.empty());
}

static void every_answer() {
  struct Row {
    Answer answer;
    Screen screen;
    bool settled;
  };
  const Row rows[] = {
      {ok("Started"), Screen::STARTED, true},
      {ok("Stopped"), Screen::STOPPED, true},
      {ok("ClosedFailure"), Screen::CLOSED_FAILURE, true},
      {problem(404, "terminal.unknownCard"), Screen::UNKNOWN_CARD, true},
      {problem(429, "terminal.tooManyUnknown"), Screen::UNKNOWN_CARD_LATER, true},
      {problem(403, "terminal.cardBlocked"), Screen::CARD_BLOCKED, true},
      {problem(403, "org.twoFactorRequired"), Screen::USE_APP_2FA, true},
      {problem(409, "terminal.timerElsewhere"), Screen::USE_APP, true},
      {problem(409, "period.closed"), Screen::MONTH_CLOSED, true},
      {problem(409, "terminal.outOfOrder"), Screen::NOT_BOOKED, true},
      {problem(409, "terminal.cardSetup"), Screen::CARD_SETUP, true},
      {problem(409, "entry.overlap"), Screen::NOT_BOOKED, true},
      {problem(409, "timer.alreadyRunning"), Screen::NOT_BOOKED, true},
      {problem(404, "entry.notFound"), Screen::NOT_BOOKED, true},
      {problem(400, "entry.tooLong"), Screen::NOT_BOOKED, true},
      {problem(400, "terminal.scannedAtOutOfRange"), Screen::NOT_BOOKED, true},
      {problem(400, "terminal.cardRequired"), Screen::READ_ERROR, true},
      {problem(400, ""), Screen::READ_ERROR, true},
      {problem(401, "terminal.invalidKey"), Screen::NOT_CONFIGURED, false},
      {problem(429, ""), Screen::SAVED, false},
      {problem(500, "common.unexpected"), Screen::SAVED, false},
      {problem(409, "common.conflict"), Screen::SAVED, false},
      {problem(401, "common.unauthorized"), Screen::SAVED, false},
      {problem(409, "something.new"), Screen::SAVED, false},
      {{0, false, "", "", false}, Screen::SAVED, false},     // timeout, DNS, TLS
      {{-1, false, "", "", false}, Screen::SAVED, false},
      {{502, false, "", "", false}, Screen::SAVED, false},   // proxy
      {{200, false, "", "", false}, Screen::SAVED, false},   // guest Wi-Fi page
      {{302, false, "", "", false}, Screen::SAVED, false},
      {{403, false, "", "", false}, Screen::SAVED, false},
      {{404, false, "terminal.unknownCard", "", false}, Screen::SAVED, false},  // not problem JSON
      {{400, false, "", "", false}, Screen::SAVED, false},
  };
  for (const auto &row : rows) {
    Bench b;
    b.queue.scan("04A23B9C", T0, true);
    b.queue.next(0, T0);
    const Outcome o = b.queue.answered(row.answer, 100);
    if (o.screen != row.screen || o.settled != row.settled || b.flash.scans.empty() != row.settled) {
      printf("answer %d '%s' '%s': screen %d, settled %d\n", row.answer.status, row.answer.code.c_str(),
             row.answer.action.c_str(), static_cast<int>(o.screen), o.settled);
      failures++;
    }
    CHECK(o.booked == (row.answer.status == 200 && row.settled));
    // Every scan that was given up without booking is in the journal
    CHECK(b.flash.refused.size() == (row.settled && !o.booked ? 1u : 0u));
  }
  Bench b;
  b.queue.scan("04A23B9C", T0, true);
  b.queue.next(0, T0);
  CHECK(b.queue.answered(ok("Started", true), 1).repeated);
  CHECK(!b.queue.answered(ok("Started"), 2).settled);  // an answer nobody waits for
}

static void refused_key_stops_everything() {
  Bench b;
  b.queue.scan("04A23B9C", T0, true);
  b.queue.next(0, T0);
  b.queue.answered(problem(401, "terminal.invalidKey"), 10);
  CHECK(b.queue.stopped() && b.queue.wait_ms(1000000000) == -1 && !b.queue.next(1000000000, T0));
  CHECK(b.queue.scan("04A23B9D", T0 + 1000, true) == ScanResult::QUEUED);  // still collects
  // New key = new firmware = restart: everything is still there
  PunchQueue again(b.flash, {}, zero);
  CHECK(again.begin() && again.waiting() == 2 && again.next(0, T0 + 2000)->seq == 1);
}

static void waiting_times() {
  Bench b;
  b.queue.scan("04A23B9C", T0, true);
  int64_t now = 0;
  const int64_t expected[] = {1000, 2000, 4000, 8000, 16000, 32000, 64000, 128000, 256000, 300000, 300000};
  for (int64_t wait : expected) {
    CHECK(b.queue.next(now, T0 + now));
    CHECK(b.queue.wait_ms(now) == -1);
    b.queue.answered({}, now);
    CHECK(b.queue.wait_ms(now) == wait);
    now += wait;
  }
  b.queue.next(now, T0);
  b.queue.answered({}, now);
  b.queue.wake();
  CHECK(b.queue.wait_ms(now) == 0);
  CHECK(b.queue.waiting() == 1);  // an outage never drops a scan, however long

  FakeFlash flash;
  PunchQueue jitter(flash, {}, [] { return 999u; });
  jitter.begin();
  jitter.scan("04A23B9C", T0, true);
  jitter.next(0, T0);
  jitter.answered({}, 0);
  CHECK(jitter.wait_ms(0) > 750 && jitter.wait_ms(0) < 1000);
}

static void stubborn_errors_do_not_block_the_queue() {
  for (const char *code : {"common.conflict", "something.new"}) {
    Bench b;
    b.queue.scan("04A23B9C", T0, true);
    b.queue.scan("04A23B9D", T0 + 1000, true);
    int64_t now = 0;
    for (int i = 1; i <= 10; i++) {
      CHECK(b.queue.next(now, T0 + now)->seq == 1);
      const Outcome o = b.queue.answered(problem(409, code), now);
      CHECK(o.settled == (i == 10));
      now += 300000;
      // Outages in between do not count
      if (i < 10) {
        b.queue.next(now, T0 + now);
        b.queue.answered({503, false, "", "", false}, now);
        now += 300000;
      }
    }
    CHECK(b.flash.refused.size() == 1 && b.flash.refused[0].second == code);
    CHECK(b.queue.next(now, T0 + now)->seq == 2);
    CHECK(!b.queue.answered(problem(409, code), now).settled);  // the count starts anew
  }
}

static void numbers_are_never_reused() {
  FakeFlash flash;
  uint32_t last = 0;
  for (int boot = 0; boot < 5; boot++) {
    PunchQueue queue(flash, {}, zero);
    queue.begin();
    for (int i = 0; i < 3; i++) {
      queue.scan("04A23B9C", T0, true);
      const auto request = queue.next(i * 1000, T0);
      CHECK(request && request->seq > last);
      last = request->seq;
      queue.answered(ok("Started"), i * 1000);
    }
  }
  CHECK(flash.reserved_writes == 5);  // once per start, not per scan

  // Erased storage: the counter starts over, the install id tells the difference
  const std::string before = flash.install;
  FakeFlash erased;
  PunchQueue queue(erased, {}, [] { return 0xCAFEu; });
  queue.begin();
  CHECK(erased.install == "0000cafe" && erased.install != before);

  Config config;
  config.device = std::string(100, 'x');
  PunchQueue longest(erased, config, zero);
  longest.begin();
  longest.scan("04A23B9C", T0, true);
  CHECK(longest.next(0, T0)->client_punch_id.size() == 64);
}

/// Thousands of scans against a server like the real one (remembers accepted punch ids), with lost
/// answers, outages and power cuts at any flash write. Every scan that beeped is booked once, in order.
static void random_days(uint32_t seed) {
  std::mt19937 rng(seed);
  auto chance = [&](int percent) { return static_cast<int>(rng() % 100) < percent; };
  FakeFlash flash;
  std::vector<int64_t> beeped, booked;  // scan times are unique here
  std::set<int64_t> maybe;              // power went out between flash and beep
  std::map<std::string, bool> known;    // the server's punch ids
  int64_t now = 0;
  int cuts = 0;
  flash.cut = [&] { return rng() % 60 == 0; };

  size_t made = 0;
  while (made < 1000 || !flash.scans.empty()) {
    try {
      PunchQueue queue(flash, {}, [&] { return static_cast<uint32_t>(rng()); });
      if (!queue.begin()) {
        CHECK(false);
        return;
      }
      while (made < 1000 || queue.waiting() > 0) {
        now += rng() % 4000;
        if (made < 1000 && chance(30)) {
          now++;
          made++;
          maybe.insert(T0 + now);
          if (queue.scan("04A23B9C", T0 + now, true) == ScanResult::QUEUED) {
            maybe.erase(T0 + now);
            beeped.push_back(T0 + now);
          }
        }
        if (made >= 1000 && queue.waiting() > 0)
          now += std::max<int64_t>(0, queue.wait_ms(now));
        const auto request = queue.next(now, T0 + now);
        if (!request)
          continue;
        Answer answer;
        if (chance(70)) {  // reaches the server
          if (!known[request->client_punch_id]) {
            known[request->client_punch_id] = true;
            booked.push_back(flash.scans[request->seq].at_ms);
          }
          if (rng() % 80 == 0)
            throw PowerCut{};
          if (chance(75))
            answer = ok("Started");
          else if (chance(50))
            answer = {502, false, "", "", false};
        } else if (chance(30)) {
          answer = {200, false, "", "", false};
        }
        queue.answered(answer, now);
      }
    } catch (const PowerCut &) {
      cuts++;
    }
  }
  std::vector<int64_t> certain;
  for (int64_t at : booked) {
    if (!maybe.count(at))
      certain.push_back(at);
  }
  CHECK(certain == beeped);
  CHECK(std::set<int64_t>(booked.begin(), booked.end()).size() == booked.size());
  CHECK(cuts > 20);
  CHECK(flash.refused.empty());
}

int main() {
  card_numbers();
  what_a_scan_may_answer();
  full_queue_makes_room_in_place();
  live_or_queued();
  restart_with_a_sent_scan();
  clock_corrections();
  every_answer();
  refused_key_stops_everything();
  waiting_times();
  stubborn_errors_do_not_block_the_queue();
  numbers_are_never_reused();
  for (uint32_t seed = 1; seed <= 200; seed++)
    random_days(seed);
  if (failures == 0)
    printf("punch_core: all tests passed\n");
  else
    printf("punch_core: %d failed\n", failures);
  return failures == 0 ? 0 : 1;
}
