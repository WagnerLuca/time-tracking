// The terminal on the device: takes scans, keeps them in flash, sends them and says what to show.
// Rules: punch_core. Texts: punch_text. Screens and hardware: ../../ui.yaml, ../../terminal.yaml.
#pragma once

#ifdef USE_ESP32

#include <memory>
#include <string>

#include "esphome/components/json/json_util.h"
#include "esphome/components/time/real_time_clock.h"
#include "esphome/core/automation.h"
#include "esphome/core/component.h"
#include "esphome/core/preferences.h"

#include "http_sender.h"
#include "punch_core.h"
#include "punch_store.h"
#include "punch_text.h"

namespace esphome::wl_terminal {

using namespace ::punch;

/// Set by admins in the app and kept in flash, so they hold without a connection too. The defaults are the server's.
struct Settings {
  uint8_t brightness{100};  // percent
  uint8_t dimmed{30};
  uint16_t dim_after_s{60};  // 0 = never
  uint8_t sound{1};
  uint8_t language{0};  // 0 = as chosen here, 1 = German, 2 = English
  uint16_t card_check_ms{250};  // the reader looks for a card this often

  bool operator==(const Settings &o) const {
    return brightness == o.brightness && dimmed == o.dimmed && dim_after_s == o.dim_after_s && sound == o.sound &&
           language == o.language && card_check_ms == o.card_check_ms;
  }
};

class WlTerminal : public Component {
 public:
  void set_server(const char *origin) { this->origin_ = origin; }
  void set_api_key(const char *api_key) { this->api_key_ = api_key; }
  void set_ca_certificate(const char *pem) { this->ca_certificate_ = pem; }
  void set_device(const char *device) { this->device_ = device; }
  void set_time(time::RealTimeClock *time) { this->time_ = time; }

  void setup() override;
  void loop() override;
  void dump_config() override;
  float get_setup_priority() const override { return setup_priority::DATA; }

  /// A card was held up. Answers through on_show.
  void scan(const std::string &uid);
  /// Set by the YAML when the reader stops answering.
  void set_reader_failed(bool failed);
  void toggle_language();

  // Set from remote
  float brightness() const { return this->settings_.brightness / 100.0f; }
  float dimmed_brightness() const { return this->settings_.dimmed / 100.0f; }
  uint32_t dim_after_ms() const { return this->settings_.dim_after_s * 1000u; }  // 0 = never
  bool sound() const { return this->settings_.sound != 0; }
  uint32_t card_check_ms() const { return this->settings_.card_check_ms; }

  Lang lang() const { return this->lang_; }
  Problem problem() const;
  /// An admin has switched this terminal to card setup: cards get a number, nothing is booked.
  bool card_setup() const { return this->card_setup_; }
  size_t waiting() const { return this->queue_ ? this->queue_->waiting() : 0; }
  // Finished texts for the screens
  std::string label(Label label) const { return ::punch::label(label, this->lang_); }
  std::string clock_text() const;
  std::string date_text() const;
  std::string hint_text() const;     // "Karte vorhalten" or what is wrong
  std::string waiting_text() const;  // empty when nothing waits
  /// The status page as two columns: the names, or the values beside them.
  std::string status_text(bool values) const;
  std::string refused_text();

  Trigger<int, std::string, std::string, std::string, std::string> *get_show_trigger() { return &this->show_trigger_; }
  Trigger<> *get_change_trigger() { return &this->change_trigger_; }
  Trigger<> *get_settings_trigger() { return &this->settings_trigger_; }

 protected:
  enum Job { HEALTH, STATE, PUNCH, SETUP_SCAN, INFO };
  enum class Check : uint8_t { UNKNOWN, OK, FAILED };

  void show_(const View &view);
  bool clock_valid_() const;
  void send_next_();
  void handle_(const HttpReply &reply);
  void handle_health_(const HttpReply &reply);
  void handle_state_(const HttpReply &reply);
  void handle_info_(const HttpReply &reply);
  std::string info_json_() const;
  void apply_settings_(JsonObjectConst json);
  void restart_(uint32_t id);
  void handle_punch_(const HttpReply &reply);
  void handle_setup_scan_(const HttpReply &reply);
  void set_card_setup_(bool on);
  void set_server_state_(Check state);
  std::string local_time_(int64_t epoch_ms) const;

  const char *origin_{nullptr};
  const char *api_key_{nullptr};
  const char *ca_certificate_{nullptr};
  const char *device_{nullptr};
  time::RealTimeClock *time_{nullptr};

  std::unique_ptr<NvsPunchStore> store_;
  std::unique_ptr<PunchQueue> queue_;
  HttpSender http_;
  ESPPreferenceObject lang_pref_;
  Lang lang_{Lang::DE};
  int64_t lang_until_ms_{0};  // somebody switched for the moment
  ESPPreferenceObject settings_pref_;
  Settings settings_;
  ESPPreferenceObject restart_pref_;
  uint32_t restart_id_{0};  // the last restart asked for that was carried out

  bool storage_ok_{false};
  bool reader_failed_{false};
  bool online_{false};
  int64_t online_since_ms_{0};
  Check server_{Check::UNKNOWN};
  Check key_{Check::UNKNOWN};
  int64_t next_health_ms_{0};
  int64_t next_state_ms_{0};
  int64_t next_info_ms_{0};
  int64_t last_contact_ms_{0};  // UTC

  bool card_setup_{false};
  std::string setup_uid_;  // held up in card setup, not sent yet

  std::string sent_uid_;
  // The scan whose answer the person is waiting for
  uint32_t shown_seq_{0};
  int64_t shown_since_ms_{0};
  int64_t shown_at_utc_ms_{0};
  bool shown_saved_{false};

  int64_t last_change_check_ms_{0};
  Trigger<int, std::string, std::string, std::string, std::string> show_trigger_;
  Trigger<> change_trigger_;
  Trigger<> settings_trigger_;
};

}  // namespace esphome::wl_terminal

#endif
