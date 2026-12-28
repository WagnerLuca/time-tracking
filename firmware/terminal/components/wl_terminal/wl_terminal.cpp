#include "wl_terminal.h"

#ifdef USE_ESP32

#include <esp_random.h>
#include <esp_system.h>
#include <esp_timer.h>
#include <sys/time.h>

#include <cinttypes>

#include "esphome/components/json/json_util.h"
#include "esphome/components/network/util.h"
#include "esphome/core/application.h"
#include "esphome/core/helpers.h"
#include "esphome/core/log.h"
#ifdef USE_WIFI
#include "esphome/components/wifi/wifi_component.h"
#endif

namespace esphome::wl_terminal {

static const char *const TAG = "wl_terminal";

static constexpr int64_t ANSWER_WAIT_MS = 2000;   // then the person sees "saved"
static constexpr int64_t LATE_ANSWER_MS = 10000;  // afterwards nobody is standing there any more
static constexpr int64_t NTP_WAIT_MS = 30000;     // then the server's clock has to do
static constexpr int64_t HEALTH_OK_MS = 5 * 60000;
static constexpr int64_t HEALTH_FAILED_MS = 60000;
static constexpr int64_t STATE_MS = 5000;  // how soon the terminal hears that an admin has started card setup
static constexpr int64_t LANGUAGE_MS = 60000;  // back to the language set by the admins
static constexpr int64_t INFO_MS = 60000;  // what admins see about the terminal
static constexpr int64_t INFO_UNKNOWN_MS = 10 * 60000;  // the server is older than this firmware
static constexpr int64_t EARLIEST_CLOCK = 1767225600;  // 2026-01-01: anything before is a clock that was never set
static constexpr const char *const PARTITION = "punchq";

static int64_t mono_ms() { return esp_timer_get_time() / 1000; }

static int64_t utc_ms() {
  timeval tv{};
  gettimeofday(&tv, nullptr);
  return static_cast<int64_t>(tv.tv_sec) * 1000 + tv.tv_usec / 1000;
}

void WlTerminal::setup() {
  this->lang_pref_ = global_preferences->make_preference<uint8_t>(fnv1_hash("wl_terminal.lang"), true);
  uint8_t lang = 0;
  if (this->lang_pref_.load(&lang) && lang <= 1)
    this->lang_ = static_cast<Lang>(lang);
  this->settings_pref_ = global_preferences->make_preference<Settings>(fnv1_hash("wl_terminal.settings"), true);
  Settings settings;
  if (this->settings_pref_.load(&settings))
    this->settings_ = settings;
  if (this->settings_.language != 0)
    this->lang_ = this->settings_.language == 1 ? Lang::DE : Lang::EN;
  this->restart_pref_ = global_preferences->make_preference<uint32_t>(fnv1_hash("wl_terminal.restart"), true);
  uint32_t restart_id = 0;
  if (this->restart_pref_.load(&restart_id))
    this->restart_id_ = restart_id;

  this->store_ = std::make_unique<NvsPunchStore>(PARTITION);
  Config config;
  config.device = this->device_;
  this->queue_ = std::make_unique<PunchQueue>(*this->store_, config, esp_random);
  const int64_t start = mono_ms();
  this->storage_ok_ = this->queue_->begin();
  ESP_LOGI(TAG, "Queue loaded in %d ms, %u waiting", (int) (mono_ms() - start), (unsigned) this->queue_->waiting());
  if (!this->http_.begin(this->origin_, this->api_key_, this->ca_certificate_)) {
    ESP_LOGE(TAG, "Cannot start the sender");
    this->mark_failed();
  }
}

void WlTerminal::dump_config() {
  ESP_LOGCONFIG(TAG,
                "WL Terminal:\n"
                "  Device: %s\n"
                "  Server: %s\n"
                "  Waiting scans: %u",
                this->device_, this->origin_, (unsigned) this->waiting());
}

bool WlTerminal::clock_valid_() const { return utc_ms() / 1000 >= EARLIEST_CLOCK; }

Problem WlTerminal::problem() const {
  if (!this->storage_ok_)
    return Problem::STORAGE;
  if (this->reader_failed_)
    return Problem::READER;
  if (this->key_ == Check::FAILED)
    return Problem::WRONG_KEY;
  if (!this->clock_valid_())
    return this->online_ ? Problem::NO_CLOCK : Problem::NO_NETWORK;
  if (!this->online_)
    return Problem::NO_NETWORK;
  if (this->server_ == Check::FAILED)
    return Problem::NO_SERVER;
  return Problem::NONE;
}

void WlTerminal::show_(const View &view) {
  this->show_trigger_.trigger(static_cast<int>(view.tone), view.headline, view.time, view.detail, view.sound);
}

void WlTerminal::scan(const std::string &uid) {
  if (this->lang_until_ms_ != 0)
    this->lang_until_ms_ = mono_ms() + LANGUAGE_MS;  // whoever switched is still here
  // Known to be useless until an admin acts: say so instead of storing scans that may never be sent
  if (this->key_ == Check::FAILED) {
    this->show_(problem_view(Problem::WRONG_KEY, this->lang_));
    return;
  }
  if (this->card_setup_) {
    std::string card;
    const ScanResult result = check_card(uid, card);
    this->shown_seq_ = 0;
    if (result != ScanResult::QUEUED) {
      this->show_(refused_scan_view(result, this->lang_));
      return;
    }
    this->setup_uid_ = card;
    this->show_(reading_view(this->lang_));
    this->send_next_();
    return;
  }
  const int64_t now = utc_ms();
  const ScanResult result = this->queue_->scan(uid, now, this->clock_valid_());
  if (result != ScanResult::QUEUED) {
    ESP_LOGW(TAG, "Scan refused (%d)", static_cast<int>(result));
    this->shown_seq_ = 0;
    this->show_(refused_scan_view(result, this->lang_));
    return;
  }
  this->shown_seq_ = this->queue_->last_seq();
  ESP_LOGI(TAG, "Scan %" PRIu32 " saved, %u waiting", this->shown_seq_, (unsigned) this->queue_->waiting());
  this->shown_since_ms_ = mono_ms();
  this->shown_at_utc_ms_ = now;
  this->shown_saved_ = false;
  this->show_(reading_view(this->lang_));  // starts the beep
  this->change_trigger_.trigger();
  this->send_next_();
}

void WlTerminal::set_reader_failed(bool failed) {
  if (failed != this->reader_failed_) {
    this->reader_failed_ = failed;
    this->next_info_ms_ = 0;  // admins should hear of it now
    this->change_trigger_.trigger();
  }
}

void WlTerminal::toggle_language() {
  this->lang_ = this->lang_ == Lang::DE ? Lang::EN : Lang::DE;
  if (this->settings_.language != 0) {
    this->lang_until_ms_ = mono_ms() + LANGUAGE_MS;
  } else {
    const auto lang = static_cast<uint8_t>(this->lang_);
    this->lang_pref_.save(&lang);
  }
  this->change_trigger_.trigger();
}

void WlTerminal::set_server_state_(Check state) {
  if (state == Check::OK)
    this->last_contact_ms_ = utc_ms();
  if (state == Check::OK && this->server_ == Check::FAILED)
    this->queue_->wake();  // reachable again: do not sit out a five-minute wait
  this->server_ = state;
  // Without the server there is no setup, and nobody would notice its end: back to normal, scans are kept
  if (state == Check::FAILED)
    this->set_card_setup_(false);
}

void WlTerminal::set_card_setup_(bool on) {
  if (!on && !this->setup_uid_.empty()) {
    this->setup_uid_.clear();
    this->show_(setup_view(SetupResult::FAILED, 0, this->lang_));
  }
  if (on != this->card_setup_) {
    ESP_LOGI(TAG, "Card setup %s", on ? "on" : "off");
    this->card_setup_ = on;
    this->change_trigger_.trigger();
  }
}

void WlTerminal::loop() {
  const int64_t now = mono_ms();
  const bool online = network::is_connected();
  if (online != this->online_) {
    this->online_ = online;
    this->online_since_ms_ = now;
    this->next_health_ms_ = now;
    this->next_state_ms_ = now;
    this->next_info_ms_ = now;  // the address may be another one
    if (online)
      this->queue_->wake();
    else
      this->set_card_setup_(false);
    this->change_trigger_.trigger();
  }

  HttpReply reply;
  if (this->http_.receive(reply)) {
    this->handle_(reply);
    this->change_trigger_.trigger();
  }
  this->send_next_();

  if (this->shown_seq_ != 0 && !this->shown_saved_) {
    // Tell the person at once when there is nothing to wait for
    const bool hopeless = !this->online_ || this->server_ == Check::FAILED || this->queue_->waiting() > 5;
    if (hopeless || now - this->shown_since_ms_ >= ANSWER_WAIT_MS) {
      this->shown_saved_ = true;
      Outcome saved;
      this->show_(outcome_view(saved, "", {"", this->local_time_(this->shown_at_utc_ms_), ""}, this->lang_));
    }
  }

  if (this->lang_until_ms_ != 0 && now >= this->lang_until_ms_) {
    this->lang_until_ms_ = 0;
    if (this->settings_.language != 0)
      this->lang_ = this->settings_.language == 1 ? Lang::DE : Lang::EN;
  }

  if (now - this->last_change_check_ms_ >= 1000) {
    this->last_change_check_ms_ = now;
    this->change_trigger_.trigger();
  }
}

void WlTerminal::send_next_() {
  if (!this->online_ || !this->storage_ok_)
    return;
  const int64_t now = mono_ms();
  if (!this->setup_uid_.empty()) {
    if (this->http_.send({SETUP_SCAN, "/api/v1/terminal/card-setup", R"({"badgeId":")" + this->setup_uid_ + "\"}"}))
      this->setup_uid_.clear();
    return;
  }
  if (this->key_ != Check::FAILED && this->clock_valid_() && this->queue_->wait_ms(now) == 0) {
    HttpJob job{PUNCH, "/api/v1/terminal/punch", ""};
    // Only take a request out of the queue when the sender is free
    if (!this->http_.idle())
      return;
    const auto request = this->queue_->next(now, utc_ms());
    if (!request)
      return;
    // All values are hex digits, ISO times or the checked device name: nothing to escape
    job.body = R"({"badgeId":")" + request->badge_id + R"(","clientPunchId":")" + request->client_punch_id + "\"";
    if (!request->scanned_at.empty())
      job.body += R"(,"scannedAt":")" + request->scanned_at + "\"";
    job.body += "}";
    this->sent_uid_ = request->badge_id;
    this->http_.send(std::move(job));
    return;
  }
  if (now >= this->next_health_ms_) {
    if (this->http_.send({HEALTH, "/health", ""}))
      this->next_health_ms_ = now + HEALTH_FAILED_MS;
    return;
  }
  // Also checks the key, and finds out quickly when the server is gone
  if (this->key_ != Check::FAILED && this->server_ == Check::OK && now >= this->next_state_ms_) {
    // Once a minute the question carries the terminal's own data; the answer is the same
    if (now >= this->next_info_ms_) {
      if (this->http_.send({INFO, "/api/v1/terminal/info", this->info_json_()})) {
        this->next_info_ms_ = now + INFO_MS;
        this->next_state_ms_ = now + HEALTH_FAILED_MS;
      }
      return;
    }
    if (this->http_.send({STATE, "/api/v1/terminal/state", ""}))
      this->next_state_ms_ = now + HEALTH_FAILED_MS;
  }
}

static const char *restart_reason() {
  switch (esp_reset_reason()) {
    case ESP_RST_POWERON:
    case ESP_RST_EXT:  // the RST button, or the pin during power-up
      return "PowerOn";
    case ESP_RST_BROWNOUT:
      return "Brownout";
    case ESP_RST_PANIC:
    case ESP_RST_INT_WDT:
    case ESP_RST_TASK_WDT:
    case ESP_RST_WDT:
      return "Crash";
    case ESP_RST_SW:
      return "Software";
    default:
      return "Other";
  }
}

std::string WlTerminal::info_json_() const {
  return json::build_json([this](JsonObject root) {
    root["device"] = this->device_;
    root["firmwareVersion"] = ESPHOME_PROJECT_VERSION;
    root["firmwareBuiltAt"] = iso_utc(static_cast<int64_t>(App.get_build_time()) * 1000);
    for (const auto &address : network::get_ip_addresses()) {
      if (address.is_set()) {
        char ip[network::IP_ADDRESS_BUFFER_SIZE];
        address.str_to(ip);
        root["ipAddress"] = std::string(ip);
        break;
      }
    }
    char mac[MAC_ADDRESS_PRETTY_BUFFER_SIZE];
    root["macAddress"] = std::string(get_mac_address_pretty_into_buffer(mac));
#ifdef USE_WIFI
    if (wifi::global_wifi_component->is_connected()) {
      char ssid[wifi::SSID_BUFFER_SIZE];
      root["wifiName"] = std::string(wifi::global_wifi_component->wifi_ssid_to(ssid));
      const int signal = wifi::global_wifi_component->wifi_rssi();
      if (signal <= 0 && signal >= -127)
        root["wifiSignal"] = signal;
    }
#endif
    root["uptimeSeconds"] = static_cast<uint32_t>(mono_ms() / 1000);
    root["restartReason"] = restart_reason();
    root["waitingScans"] = static_cast<uint32_t>(this->waiting());
    root["readerOk"] = !this->reader_failed_;
    root["remoteSettings"] = true;
  });
}

static bool starts_with(const std::string &text, const char *prefix) { return text.rfind(prefix, 0) == 0; }

static Answer read_answer(const HttpReply &reply, JsonDocument &doc) {
  Answer answer;
  answer.status = reply.status;
  answer.problem_json = starts_with(reply.content_type, "application/problem+json");
  if (answer.problem_json || starts_with(reply.content_type, "application/json"))
    doc = json::parse_json(reply.body);
  answer.code = doc["code"] | "";
  answer.action = doc["action"] | "";
  answer.repeated = doc["repeated"] | false;
  return answer;
}

void WlTerminal::handle_(const HttpReply &reply) {
  // Every few seconds: only worth a line when something is wrong
  if ((reply.kind != STATE && reply.kind != INFO) || reply.status != 200)
    ESP_LOGD(TAG, "Job %d: HTTP %d in %" PRIu32 " ms", reply.kind, reply.status, reply.took_ms);
  if (reply.kind == HEALTH) {
    this->handle_health_(reply);
  } else if (reply.kind == PUNCH) {
    this->handle_punch_(reply);
  } else if (reply.kind == SETUP_SCAN) {
    this->handle_setup_scan_(reply);
  } else if (reply.kind == INFO) {
    this->handle_info_(reply);
  } else {
    this->handle_state_(reply);
  }
}

static bool key_refused(const Answer &answer) {
  return answer.problem_json && answer.status == 401 && answer.code == "terminal.invalidKey";
}

void WlTerminal::handle_state_(const HttpReply &reply) {
  JsonDocument doc;
  const Answer answer = read_answer(reply, doc);
  if (answer.status == 200 && doc["cardSetup"].is<bool>()) {
    if (this->key_ != Check::OK)
      ESP_LOGI(TAG, "Key accepted");
    this->key_ = Check::OK;
    this->set_server_state_(Check::OK);
    this->set_card_setup_(doc["cardSetup"].as<bool>());
    this->next_state_ms_ = mono_ms() + STATE_MS;
    if (doc["settings"].is<JsonObjectConst>())  // an older server sends none
      this->apply_settings_(doc["settings"]);
    this->restart_(doc["restartId"] | 0u);
  } else if (key_refused(answer)) {
    this->key_ = Check::FAILED;
    this->set_card_setup_(false);
  } else if (answer.status < 400 || answer.status >= 500) {
    this->next_health_ms_ = mono_ms();  // no answer, a proxy or a guest Wi-Fi page: the health check decides
  }
}

void WlTerminal::apply_settings_(JsonObjectConst json) {
  Settings next = this->settings_;
  // Within the range whatever the server says: a black display could not even show what is wrong
  next.brightness = clamp(json["brightness"] | static_cast<int>(next.brightness), 10, 100);
  next.dimmed = clamp(json["dimmedBrightness"] | static_cast<int>(next.dimmed), 0, static_cast<int>(next.brightness));
  const int dim_after = json["dimAfterSeconds"] | static_cast<int>(next.dim_after_s);
  next.dim_after_s = dim_after <= 0 ? 0 : clamp(dim_after, 10, 3600);
  next.sound = (json["sound"] | (next.sound != 0)) ? 1 : 0;
  const std::string language = json["language"] | "";
  next.language = language == "de" ? 1 : language == "en" ? 2 : 0;
  next.card_check_ms = clamp(json["cardCheckMs"] | static_cast<int>(next.card_check_ms), 250, 5000);
  if (next == this->settings_)
    return;
  const bool new_language = next.language != this->settings_.language;
  this->settings_ = next;
  this->settings_pref_.save(&this->settings_);
  global_preferences->sync();  // at once: a power cut must not bring the old ones back
  if (new_language) {
    this->lang_until_ms_ = 0;
    if (next.language != 0)
      this->lang_ = next.language == 1 ? Lang::DE : Lang::EN;
  }
  ESP_LOGI(TAG, "Settings: brightness %d/%d %%, dims after %d s, sound %s, language %s, card check every %d ms", next.brightness, next.dimmed,
           next.dim_after_s, next.sound ? "on" : "off", language.empty() ? "free" : language.c_str(), next.card_check_ms);
  this->settings_trigger_.trigger();
}

void WlTerminal::restart_(uint32_t id) {
  if (id == 0 || id == this->restart_id_)
    return;
  if (this->shown_seq_ != 0 && mono_ms() - this->shown_since_ms_ < LATE_ANSWER_MS)
    return;  // somebody is waiting for an answer: the server repeats the request
  // Noted in flash first, or it would restart again and again
  this->restart_id_ = id;
  if (!this->restart_pref_.save(&id) || !global_preferences->sync()) {
    ESP_LOGE(TAG, "Cannot note the restart, not restarting");
    return;
  }
  ESP_LOGI(TAG, "Restarting, asked for by an admin");
  App.safe_reboot();
}

void WlTerminal::handle_info_(const HttpReply &reply) {
  if (reply.status >= 400 && reply.status < 500 && reply.status != 401) {
    // Nothing a terminal needs for its work: ask the plain question instead
    this->next_info_ms_ = mono_ms() + INFO_UNKNOWN_MS;
    this->next_state_ms_ = mono_ms();
    return;
  }
  this->handle_state_(reply);
}

void WlTerminal::handle_setup_scan_(const HttpReply &reply) {
  JsonDocument doc;
  const Answer answer = read_answer(reply, doc);
  ESP_LOGI(TAG, "Card setup: HTTP %d %s", answer.status, answer.code.c_str());
  if (answer.status == 200 && doc["alreadyAssigned"].is<bool>()) {
    const int number = doc["number"] | 0;
    const bool assigned = doc["alreadyAssigned"].as<bool>() || number <= 0;
    this->show_(setup_view(assigned ? SetupResult::ASSIGNED : SetupResult::NUMBERED, number, this->lang_));
  } else if (answer.problem_json && answer.code == "terminal.setupEnded") {
    this->set_card_setup_(false);
    this->show_(setup_view(SetupResult::ENDED, 0, this->lang_));
  } else if (key_refused(answer)) {
    this->key_ = Check::FAILED;
    this->set_card_setup_(false);
    this->show_(problem_view(Problem::WRONG_KEY, this->lang_));
  } else {
    this->show_(setup_view(SetupResult::FAILED, 0, this->lang_));
    if (answer.status < 400 || answer.status >= 500)
      this->next_health_ms_ = mono_ms();
  }
}

void WlTerminal::handle_health_(const HttpReply &reply) {
  JsonDocument doc;
  if (reply.status == 200)
    doc = json::parse_json(reply.body);
  // A guest Wi-Fi page answers 200 as well
  const bool healthy = std::string(doc["status"] | "") == "healthy";
  this->set_server_state_(healthy ? Check::OK : Check::FAILED);
  this->next_health_ms_ = mono_ms() + (healthy ? HEALTH_OK_MS : HEALTH_FAILED_MS);
  if (healthy)  // it was asked because the state was not to be had
    this->next_state_ms_ = std::min(this->next_state_ms_, mono_ms() + STATE_MS);
  if (!healthy || this->clock_valid_())
    return;
  if (mono_ms() - this->online_since_ms_ < NTP_WAIT_MS) {
    this->next_health_ms_ = this->online_since_ms_ + NTP_WAIT_MS;
    return;
  }
  const int64_t server_ms = parse_iso_utc(doc["timestamp"] | "");
  if (server_ms / 1000 >= EARLIEST_CLOCK) {
    timeval tv{};
    tv.tv_sec = static_cast<time_t>(server_ms / 1000);
    tv.tv_usec = static_cast<suseconds_t>(server_ms % 1000 * 1000);
    settimeofday(&tv, nullptr);
    this->last_contact_ms_ = server_ms;
    ESP_LOGW(TAG, "No time server reachable, using the server's clock");
  }
}

void WlTerminal::handle_punch_(const HttpReply &reply) {
  JsonDocument doc;
  const Answer answer = read_answer(reply, doc);
  const Outcome outcome = this->queue_->answered(answer, mono_ms());
  if (this->queue_->stopped())
    this->key_ = Check::FAILED;
  if (outcome.settled) {
    if (this->key_ == Check::UNKNOWN)
      this->key_ = Check::OK;
    this->set_server_state_(Check::OK);
  } else if (answer.status <= 0 || answer.status >= 500) {
    this->set_server_state_(Check::FAILED);
    this->next_health_ms_ = std::min(this->next_health_ms_, mono_ms() + HEALTH_FAILED_MS);
  }
  ESP_LOGI(TAG, "Scan %" PRIu32 ": HTTP %d %s%s, %u waiting", outcome.seq, answer.status, answer.action.c_str(),
           answer.code.c_str(), (unsigned) this->queue_->waiting());

  if (outcome.screen == Screen::CARD_SETUP)
    this->set_card_setup_(true);
  // Only the latest card's person can still be standing here
  if (outcome.seq != this->shown_seq_ || mono_ms() - this->shown_since_ms_ > LATE_ANSWER_MS)
    return;
  if (outcome.screen == Screen::CARD_SETUP) {
    // The server switched before the terminal had asked again: the same card counts for the setup
    this->shown_seq_ = 0;
    this->setup_uid_ = this->sent_uid_;
    return;
  }
  if (outcome.screen == Screen::SAVED) {
    if (this->shown_saved_)
      return;
    this->shown_saved_ = true;
  } else {
    this->shown_seq_ = 0;
  }
  Person person;
  person.first_name = printable_name(doc["firstName"] | "");
  person.card_hint = this->sent_uid_.substr(this->sent_uid_.size() - 4);
  const char *moment = answer.action == "Started" ? "startTime" : "endTime";
  const int64_t at = parse_iso_utc(doc["entry"][moment] | "");
  person.time = this->local_time_(at > 0 ? at : this->shown_at_utc_ms_);
  this->show_(outcome_view(outcome, answer.action, person, this->lang_));
}

std::string WlTerminal::local_time_(int64_t epoch_ms) const {
  return ESPTime::from_epoch_local(static_cast<time_t>(epoch_ms / 1000)).strftime("%H:%M");
}

std::string WlTerminal::clock_text() const { return this->clock_valid_() ? this->local_time_(utc_ms()) : "--:--"; }

std::string WlTerminal::date_text() const {
  if (!this->clock_valid_())
    return "";
  const ESPTime now = this->time_->now();
  return date_line(now.day_of_week - 1, now.day_of_month, now.month, this->lang_);
}

std::string WlTerminal::hint_text() const {
  const Problem problem = this->problem();
  // Offline, scans are still taken: the person needs the invitation, not the reason
  if (problem == Problem::NONE || ((problem == Problem::NO_NETWORK || problem == Problem::NO_SERVER) && this->clock_valid_()))
    return this->label(Label::HOLD_CARD);
  return problem_line(problem, this->lang_);
}

std::string WlTerminal::waiting_text() const {
  std::string out = waiting_line(this->waiting(), this->lang_);
  const Problem problem = this->problem();
  if ((problem == Problem::NO_NETWORK || problem == Problem::NO_SERVER) && this->clock_valid_())
    out = problem_line(problem, this->lang_) + (out.empty() ? "" : "\n" + out);
  return out;
}

std::string WlTerminal::status_text(bool values) const {
  const bool de = this->lang_ == Lang::DE;
  const auto state = [de](Check check) {
    return check == Check::OK ? "OK" : check == Check::FAILED ? (de ? "Fehler" : "failed") : (de ? "offen" : "pending");
  };
  std::string ip = de ? "nicht verbunden" : "not connected";
  if (this->online_) {
    for (const auto &address : network::get_ip_addresses()) {
      if (address.is_set()) {
        char buf[network::IP_ADDRESS_BUFFER_SIZE];
        address.str_to(buf);
        ip = buf;
        break;
      }
    }
  }
  std::string out;
  const auto row = [&out, values](const char *name, const std::string &value) {
    out += (out.empty() ? "" : "\n") + (values ? value : std::string(name));
  };
  row("Terminal", std::string(this->device_) + ", " ESPHOME_PROJECT_VERSION);
  row(de ? "Netzwerk" : "Network", ip);
  row("Server", state(this->server_));
  row(de ? "Schlüssel" : "Key", state(this->key_));
  row(de ? "Speicher" : "Storage", this->storage_ok_ ? "OK" : (de ? "Fehler" : "failed"));
  row(de ? "Wartend" : "Waiting",
      std::to_string(this->waiting()) +
          (this->waiting() ? (de ? " seit " : " since ") + this->local_time_(this->queue_->oldest_ms()) : ""));
  row(de ? "Letzter Kontakt" : "Last contact", this->last_contact_ms_ >= EARLIEST_CLOCK * 1000 ? this->local_time_(this->last_contact_ms_) : "-");
  return out;
}

std::string WlTerminal::refused_text() {
  std::string out;
  for (const auto &entry : this->store_->refused(4)) {
    ESPTime at = ESPTime::from_epoch_local(static_cast<time_t>(entry.at_ms / 1000));
    out += at.strftime("%d.%m. %H:%M") + "  ..." + entry.card_hint + "\n  " + entry.code + "\n";
  }
  return out.empty() ? this->label(Label::NONE_REFUSED) : out;
}

}  // namespace esphome::wl_terminal

#endif
