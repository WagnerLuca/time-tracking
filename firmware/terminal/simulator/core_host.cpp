// The terminal's real queue rules behind stdin/stdout, driven by simulate.py. One tab-separated line in, one out.
// The store is a directory with one file per scan; killing this process is the simulator's power cut.
//
//   scan <uid> <utc_ms> <clock 0|1>                       -> queued <seq> | refused <why>
//   next <mono_ms> <utc_ms>                               -> send <seq> <punch id> <badge id> <scannedAt or -> | wait <ms>
//   answer <mono_ms> <status> <json 0|1> <code> <action> <repeated 0|1>
//                                                         -> kept|booked|dropped <seq> <screen>
//   wake                                                  -> ok
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <random>
#include <sstream>

#include "../components/wl_terminal/punch_core.h"

namespace fs = std::filesystem;
using namespace punch;

class DirStore : public PunchStore {
 public:
  explicit DirStore(fs::path dir) : dir_(std::move(dir)) { fs::create_directories(this->dir_); }

  bool load(std::string &install_id, uint32_t &reserved_seq, std::vector<Scan> &scans) override {
    std::ifstream(this->dir_ / "install") >> install_id;
    std::ifstream(this->dir_ / "reserved") >> reserved_seq;
    for (const auto &entry : fs::directory_iterator(this->dir_)) {
      if (entry.path().extension() != ".scan")
        continue;
      Scan scan;
      if (!(std::ifstream(entry.path()) >> scan.seq >> scan.uid >> scan.at_ms))
        return false;
      scans.push_back(scan);
    }
    return true;
  }
  bool save_install_id(const std::string &install_id) override { return this->write_("install", install_id); }
  bool save_reserved_seq(uint32_t seq) override { return this->write_("reserved", std::to_string(seq)); }
  bool put(const Scan &scan) override {
    return this->write_(std::to_string(scan.seq) + ".scan",
                        std::to_string(scan.seq) + " " + scan.uid + " " + std::to_string(scan.at_ms));
  }
  bool erase(uint32_t seq) override { return fs::remove(this->dir_ / (std::to_string(seq) + ".scan")); }
  void journal(const Scan &scan, const std::string &code) override {
    std::ofstream(this->dir_ / "journal", std::ios::app) << scan.seq << " " << scan.uid << " " << iso_utc(scan.at_ms) << " " << code << "\n";
  }

 private:
  bool write_(const std::string &name, const std::string &text) {
    const fs::path tmp = this->dir_ / "tmp";
    {
      std::ofstream out(tmp);
      out << text << std::flush;
      if (!out)
        return false;
    }
    fs::rename(tmp, this->dir_ / name);  // all or nothing, like an NVS entry
    return true;
  }
  fs::path dir_;
};

static const char *name(ScanResult r) {
  static const char *const NAMES[] = {"queued", "read_error", "phone", "no_clock", "full", "storage_error"};
  return NAMES[static_cast<int>(r)];
}
static const char *name(Screen s) {
  static const char *const NAMES[] = {"started",     "stopped",  "closed_failure", "unknown_card", "unknown_card_later",
                                      "card_blocked", "use_app_2fa", "use_app",     "month_closed", "not_booked",
                                      "read_error",  "not_configured", "card_setup", "saved"};
  static_assert(sizeof(NAMES) / sizeof(NAMES[0]) == static_cast<size_t>(Screen::SAVED) + 1);
  return NAMES[static_cast<int>(s)];
}

int main(int argc, char **argv) {
  if (argc != 3) {
    fprintf(stderr, "usage: core_host <directory> <device name>\n");
    return 2;
  }
  DirStore store(argv[1]);
  Config config;
  config.device = argv[2];
  std::random_device random;
  PunchQueue queue(store, config, [&] { return static_cast<uint32_t>(random()); });
  if (!queue.begin()) {
    printf("error\tstorage\n");
    return 1;
  }
  printf("ready\t%zu\n", queue.waiting());
  fflush(stdout);

  std::string line;
  while (std::getline(std::cin, line)) {
    std::vector<std::string> f;
    std::stringstream in(line);
    for (std::string field; std::getline(in, field, '\t');)
      f.push_back(field);
    if (f.size() == 4 && f[0] == "scan") {
      const ScanResult r = queue.scan(f[1], std::stoll(f[2]), f[3] == "1");
      if (r == ScanResult::QUEUED)
        printf("queued\t%u\n", queue.last_seq());
      else
        printf("refused\t%s\n", name(r));
    } else if (f.size() == 3 && f[0] == "next") {
      const int64_t mono = std::stoll(f[1]);
      if (const auto r = queue.next(mono, std::stoll(f[2])))
        printf("send\t%u\t%s\t%s\t%s\n", r->seq, r->client_punch_id.c_str(), r->badge_id.c_str(),
               r->scanned_at.empty() ? "-" : r->scanned_at.c_str());
      else
        printf("wait\t%lld\n", static_cast<long long>(queue.wait_ms(mono)));
    } else if (f.size() == 7 && f[0] == "answer") {
      const Outcome o = queue.answered({std::stoi(f[2]), f[3] == "1", f[4], f[5], f[6] == "1"}, std::stoll(f[1]));
      printf("%s\t%u\t%s\n", !o.settled ? "kept" : o.booked ? "booked" : "dropped", o.seq, name(o.screen));
    } else if (f.size() == 1 && f[0] == "wake") {
      queue.wake();
      printf("ok\n");
    } else {
      printf("error\tcommand\n");
    }
    fflush(stdout);
  }
  return 0;
}
