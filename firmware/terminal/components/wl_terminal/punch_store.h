// The scan queue in flash: ESP-IDF's NVS in a partition of its own, so neither ESPHome's settings nor a
// firmware update ever touches it. NVS writes are atomic: after a power cut a scan is there or not.
#pragma once

#ifdef USE_ESP32

#include <nvs.h>

#include "punch_core.h"

namespace punch {

struct JournalEntry {
  int64_t at_ms{0};
  std::string card_hint;
  std::string code;
};

class NvsPunchStore : public PunchStore {
 public:
  explicit NvsPunchStore(const char *partition) : partition_(partition) {}

  bool load(std::string &install_id, uint32_t &reserved_seq, Scans &scans) override;
  bool save_install_id(const std::string &install_id) override;
  bool save_reserved_seq(uint32_t reserved_seq) override;
  bool put(const Scan &scan) override;
  bool erase(uint32_t seq) override;
  void journal(const Scan &scan, const std::string &code) override;

  /// The latest refused scans, newest first.
  std::vector<JournalEntry> refused(size_t limit);

 private:
  bool open_();
  bool saved_(esp_err_t err);

  const char *partition_;
  nvs_handle_t nvs_{0};
  bool open_ok_{false};
};

}  // namespace punch

#endif
