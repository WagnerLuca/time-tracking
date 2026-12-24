#include "http_sender.h"

#ifdef USE_ESP32

#include <esp_log.h>
#include <esp_timer.h>
#include <sdkconfig.h>

#if CONFIG_MBEDTLS_CERTIFICATE_BUNDLE
#include <esp_crt_bundle.h>
#endif

#include <strings.h>

namespace punch {

namespace {
const char *const TAG = "wl_terminal.http";
constexpr int TIMEOUT_MS = 8000;
constexpr size_t MAX_BODY = 8192;
// In a rush the connection stays open and saves the TLS handshake. After this pause the other side may
// have closed it already, so start fresh.
constexpr int64_t KEEP_US = 30 * 1000000LL;
}  // namespace

bool HttpSender::begin(const char *origin, const char *api_key, const char *ca_certificate) {
  this->origin_ = origin;
  this->api_key_ = api_key;
  esp_http_client_config_t config = {};
  config.url = origin;
  config.timeout_ms = TIMEOUT_MS;
  config.disable_auto_redirect = true;  // the key must not follow to another address
  config.keep_alive_enable = true;
  config.user_agent = "wl-terminal";
  config.event_handler = on_event;
  config.user_data = this;
  if (ca_certificate != nullptr) {
    config.cert_pem = ca_certificate;
#if CONFIG_MBEDTLS_CERTIFICATE_BUNDLE
  } else {
    config.crt_bundle_attach = esp_crt_bundle_attach;
#endif
  }
  this->client_ = esp_http_client_init(&config);
  this->jobs_ = xQueueCreate(1, sizeof(HttpJob *));
  this->replies_ = xQueueCreate(1, sizeof(HttpReply *));
  return this->client_ != nullptr && this->jobs_ != nullptr && this->replies_ != nullptr &&
         xTaskCreate(run, "wl_http", 8192, this, 3, nullptr) == pdPASS;
}

bool HttpSender::send(HttpJob job) {
  if (this->out_)
    return false;
  auto *item = new HttpJob(std::move(job));
  if (xQueueSend(this->jobs_, &item, 0) != pdTRUE) {
    delete item;
    return false;
  }
  this->out_ = true;
  return true;
}

bool HttpSender::receive(HttpReply &reply) {
  HttpReply *item = nullptr;
  if (!this->out_ || xQueueReceive(this->replies_, &item, 0) != pdTRUE)
    return false;
  reply = std::move(*item);
  delete item;
  this->out_ = false;
  return true;
}

void HttpSender::run(void *self) {
  auto *sender = static_cast<HttpSender *>(self);
  for (;;) {
    HttpJob *job = nullptr;
    if (xQueueReceive(sender->jobs_, &job, portMAX_DELAY) != pdTRUE)
      continue;
    auto *reply = new HttpReply(sender->perform_(*job));
    delete job;
    xQueueSend(sender->replies_, &reply, portMAX_DELAY);
  }
}

esp_err_t HttpSender::on_event(esp_http_client_event_t *event) {
  if (event->event_id == HTTP_EVENT_ON_HEADER && strcasecmp(event->header_key, "Content-Type") == 0)
    static_cast<HttpSender *>(event->user_data)->content_type_ = event->header_value;
  return ESP_OK;
}

HttpReply HttpSender::perform_(const HttpJob &job) {
  const int64_t start = esp_timer_get_time();
  const bool reused = this->last_use_us_ != 0 && start - this->last_use_us_ < KEEP_US;
  if (!reused)
    esp_http_client_close(this->client_);
  HttpReply reply;
  bool ok = this->attempt_(job, reply);
  if (!ok && reused) {
    // The server closed the kept connection. Sending twice is safe: same clientPunchId
    reply = {};
    ok = this->attempt_(job, reply);
  }
  this->last_use_us_ = ok ? esp_timer_get_time() : 0;
  reply.kind = job.kind;
  reply.took_ms = static_cast<uint32_t>((esp_timer_get_time() - start) / 1000);
  return reply;
}

bool HttpSender::attempt_(const HttpJob &job, HttpReply &reply) {
  this->content_type_.clear();
  esp_http_client_set_url(this->client_, (std::string(this->origin_) + job.path).c_str());
  const bool post = !job.body.empty();
  esp_http_client_set_method(this->client_, post ? HTTP_METHOD_POST : HTTP_METHOD_GET);
  if (post) {
    esp_http_client_set_header(this->client_, "Content-Type", "application/json");
  } else {
    esp_http_client_delete_header(this->client_, "Content-Type");
  }
  if (job.path.rfind("/api/", 0) == 0) {
    esp_http_client_set_header(this->client_, "X-Api-Key", this->api_key_);
  } else {
    esp_http_client_delete_header(this->client_, "X-Api-Key");
  }

  esp_err_t err = esp_http_client_open(this->client_, static_cast<int>(job.body.size()));
  if (err != ESP_OK) {
    ESP_LOGW(TAG, "No connection: %s", esp_err_to_name(err));
    esp_http_client_close(this->client_);
    return false;
  }
  const int size = static_cast<int>(job.body.size());
  bool ok = !post || esp_http_client_write(this->client_, job.body.data(), size) == size;
  ok = ok && esp_http_client_fetch_headers(this->client_) >= 0;
  const int status = ok ? esp_http_client_get_status_code(this->client_) : 0;
  char buf[512];
  while (ok && reply.body.size() + sizeof(buf) <= MAX_BODY) {
    const int got = esp_http_client_read(this->client_, buf, sizeof(buf));
    if (got > 0) {
      reply.body.append(buf, got);
      continue;
    }
    // Cut off: like no answer at all, the retry returns the same result
    ok = got == 0 && esp_http_client_is_complete_data_received(this->client_);
    break;
  }
  // Longer than any answer of the app: status and content type decide, the rest is not read
  if (!ok || reply.body.size() + sizeof(buf) > MAX_BODY)
    esp_http_client_close(this->client_);
  if (!ok || status == 0) {
    ESP_LOGW(TAG, "No complete answer");
    return false;
  }
  reply.status = status;
  reply.content_type = this->content_type_;
  return true;
}

}  // namespace punch

#endif
