#include "punch_store.h"

#ifdef USE_ESP32

#include <esp_log.h>
#include <esp_task_wdt.h>
#include <nvs_flash.h>

#include <cinttypes>
#include <cstdio>
#include <cstdlib>

namespace punch {

namespace {

const char *const TAG = "wl_terminal.store";
const char *const NAMESPACE = "scans";
constexpr uint32_t JOURNAL_SIZE = 200;
constexpr size_t TIME_DIGITS = 11;  // hex milliseconds, enough until the year 2527

struct Key {
  char text[16];
  Key(char kind, uint32_t number) { snprintf(this->text, sizeof(this->text), "%c%" PRIu32, kind, number); }
};

/// "0199F3A5C2B04A23B9C...": time, then the rest. At most 32 bytes for a scan = 2 NVS entries.
std::string pack(int64_t at_ms, const std::string &rest) {
  char buf[24];
  snprintf(buf, sizeof(buf), "%011" PRIX64, static_cast<uint64_t>(at_ms));
  return buf + rest;
}

int64_t packed_time(const std::string &value) {
  return static_cast<int64_t>(strtoull(value.substr(0, TIME_DIGITS).c_str(), nullptr, 16));
}

bool read(nvs_handle_t nvs, const char *key, std::string &value) {
  char buf[96];
  size_t len = sizeof(buf);
  if (nvs_get_str(nvs, key, buf, &len) != ESP_OK)
    return false;
  value = buf;
  return true;
}

}  // namespace

bool NvsPunchStore::open_() {
  // Never erase on an error: the partition may hold scans that were already confirmed with a beep
  esp_err_t err = nvs_flash_init_partition(this->partition_);
  if (err == ESP_OK)
    err = nvs_open_from_partition(this->partition_, NAMESPACE, NVS_READWRITE, &this->nvs_);
  if (err != ESP_OK)
    ESP_LOGE(TAG, "Cannot open partition %s: %s", this->partition_, esp_err_to_name(err));
  return err == ESP_OK;
}

bool NvsPunchStore::saved_(esp_err_t err) {
  if (err == ESP_OK)
    err = nvs_commit(this->nvs_);
  if (err != ESP_OK)
    ESP_LOGE(TAG, "Write failed: %s", esp_err_to_name(err));
  return err == ESP_OK;
}

bool NvsPunchStore::load(std::string &install_id, uint32_t &reserved_seq, Scans &scans) {
  if (!this->open_ok_ && !(this->open_ok_ = this->open_()))
    return false;
  esp_err_t err = nvs_get_u32(this->nvs_, "reserved", &reserved_seq);
  if (err != ESP_OK && err != ESP_ERR_NVS_NOT_FOUND)
    return false;
  size_t len = 0;
  err = nvs_get_str(this->nvs_, "install", nullptr, &len);
  if (err != ESP_ERR_NVS_NOT_FOUND && (err != ESP_OK || !read(this->nvs_, "install", install_id)))
    return false;

  nvs_iterator_t it = nullptr;
  err = nvs_entry_find(this->partition_, NAMESPACE, NVS_TYPE_STR, &it);
  while (err == ESP_OK) {
    nvs_entry_info_t info;
    nvs_entry_info(it, &info);
    if (info.key[0] == 's') {
      esp_task_wdt_reset();  // thousands of scans take seconds; a restart here would repeat forever
      std::string value;
      if (read(this->nvs_, info.key, value) && value.size() > TIME_DIGITS) {
        scans.push_back({static_cast<uint32_t>(strtoul(info.key + 1, nullptr, 10)), value.substr(TIME_DIGITS),
                         packed_time(value)});
      } else {
        ESP_LOGE(TAG, "Unreadable scan %s", info.key);
      }
    }
    err = nvs_entry_next(&it);
  }
  nvs_release_iterator(it);
  return err == ESP_ERR_NVS_NOT_FOUND;
}

bool NvsPunchStore::save_install_id(const std::string &install_id) {
  return this->saved_(nvs_set_str(this->nvs_, "install", install_id.c_str()));
}

bool NvsPunchStore::save_reserved_seq(uint32_t reserved_seq) {
  return this->saved_(nvs_set_u32(this->nvs_, "reserved", reserved_seq));
}

bool NvsPunchStore::put(const Scan &scan) {
  return this->saved_(nvs_set_str(this->nvs_, Key('s', scan.seq).text, pack(scan.at_ms, scan.uid).c_str()));
}

bool NvsPunchStore::erase(uint32_t seq) {
  const esp_err_t err = nvs_erase_key(this->nvs_, Key('s', seq).text);
  return err == ESP_ERR_NVS_NOT_FOUND || this->saved_(err);
}

void NvsPunchStore::journal(const Scan &scan, const std::string &code) {
  uint32_t count = 0;
  nvs_get_u32(this->nvs_, "journal", &count);
  const std::string hint = scan.uid.size() > 4 ? scan.uid.substr(scan.uid.size() - 4) : scan.uid;
  const std::string value = pack(scan.at_ms, hint + code.substr(0, 64));
  if (this->saved_(nvs_set_str(this->nvs_, Key('j', count % JOURNAL_SIZE).text, value.c_str())))
    this->saved_(nvs_set_u32(this->nvs_, "journal", count + 1));
}

std::vector<JournalEntry> NvsPunchStore::refused(size_t limit) {
  std::vector<JournalEntry> out;
  uint32_t count = 0;
  if (!this->open_ok_ || nvs_get_u32(this->nvs_, "journal", &count) != ESP_OK)
    return out;
  for (uint32_t i = count; i > 0 && count - i < JOURNAL_SIZE && out.size() < limit; i--) {
    std::string value;
    if (read(this->nvs_, Key('j', (i - 1) % JOURNAL_SIZE).text, value) && value.size() >= TIME_DIGITS + 4)
      out.push_back({packed_time(value), value.substr(TIME_DIGITS, 4), value.substr(TIME_DIGITS + 4)});
  }
  return out;
}

}  // namespace punch

#endif
