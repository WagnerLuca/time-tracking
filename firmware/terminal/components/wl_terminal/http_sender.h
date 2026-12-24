// HTTPS in a FreeRTOS task of its own, so a slow connection never delays the beep or the screen.
// One request at a time. The task touches nothing but the two queues.
#pragma once

#ifdef USE_ESP32

#include <esp_http_client.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>

#include <cstdint>
#include <string>

namespace punch {

struct HttpJob {
  int kind{0};
  std::string path;  // "/health"
  std::string body;  // JSON; empty = GET
};

struct HttpReply {
  int kind{0};
  int status{0};  // 0 = no answer
  std::string content_type;
  std::string body;
  uint32_t took_ms{0};
};

class HttpSender {
 public:
  /// `ca_certificate`: PEM of an own authority; null = the usual public ones.
  bool begin(const char *origin, const char *api_key, const char *ca_certificate);
  /// False while a request is out.
  bool send(HttpJob job);
  bool receive(HttpReply &reply);
  bool idle() const { return !this->out_; }

 private:
  static void run(void *self);
  static esp_err_t on_event(esp_http_client_event_t *event);
  HttpReply perform_(const HttpJob &job);
  bool attempt_(const HttpJob &job, HttpReply &reply);

  const char *origin_{nullptr};
  const char *api_key_{nullptr};
  esp_http_client_handle_t client_{nullptr};
  std::string content_type_;
  int64_t last_use_us_{0};
  QueueHandle_t jobs_{nullptr};
  QueueHandle_t replies_{nullptr};
  bool out_{false};  // main loop only
};

}  // namespace punch

#endif
