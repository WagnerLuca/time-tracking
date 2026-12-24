#include "emulator.h"

#ifdef USE_ESP32

#include <driver/uart.h>
#include <lvgl.h>

#include <cstdio>
#include <cstring>

#include "esphome/core/hal.h"
#include "esphome/core/log.h"

namespace esphome::wl_emulator {

static const char *const TAG = "wl_emulator";
static constexpr uart_port_t LINK = UART_NUM_1;

// QEMU's virtual RGB display, as in Espressif's esp_lcd_qemu_rgb driver
struct RgbDevice {
  uint32_t version;
  uint32_t size;         // width << 16 | height
  uint32_t update_from;  // x << 16 | y
  uint32_t update_to;
  const void *content;
  uint32_t enable;
  uint32_t bpp;
};
static volatile RgbDevice *const RGB = reinterpret_cast<volatile RgbDevice *>(0x21000000);
static uint16_t *const FRAME = reinterpret_cast<uint16_t *>(0x20000000);

void EmulatorDisplay::setup() {
  RGB->size = (static_cast<uint32_t>(this->width_) << 16) | static_cast<uint32_t>(this->height_);
  RGB->bpp = 16;
}

void EmulatorDisplay::draw_pixel_at(int x, int y, Color color) {
  if (x < 0 || y < 0 || x >= this->width_ || y >= this->height_)
    return;
  FRAME[y * this->width_ + x] = display::ColorUtil::color_to_565(color);
  this->dirty_ = true;
}

void EmulatorDisplay::draw_pixels_internal(int x_start, int y_start, int w, int h, const uint8_t *ptr,
                                           display::ColorBitness bitness, bool big_endian, int x_offset, int y_offset,
                                           int x_pad) {
  if (bitness != display::COLOR_BITNESS_565 || big_endian || x_start < 0 || y_start < 0 ||
      x_start + w > this->width_ || y_start + h > this->height_) {
    Display::draw_pixels_internal(x_start, y_start, w, h, ptr, bitness, big_endian, x_offset, y_offset, x_pad);
    return;
  }
  const auto *source = reinterpret_cast<const uint16_t *>(ptr);
  const int stride = x_offset + w + x_pad;
  for (int y = 0; y < h; y++) {
    memcpy(FRAME + (y_start + y) * this->width_ + x_start, source + (y_offset + y) * stride + x_offset,
           w * sizeof(uint16_t));
  }
  this->dirty_ = true;
}

void EmulatorDisplay::loop() {
  if (!this->dirty_)
    return;
  this->dirty_ = false;
  RGB->update_from = 0;
  RGB->update_to = (static_cast<uint32_t>(this->width_) << 16) | static_cast<uint32_t>(this->height_);
  RGB->content = FRAME;
  RGB->enable = 1;
  for (int i = 0; RGB->enable != 0 && i < 100000; i++) {
  }
}

void EmulatorTouch::update_touches() {
  if (!this->down_)
    return;
  // A tap shorter than one poll still counts as one, as a finger always is longer
  if (this->up_ && !this->seen_) {
    this->down_ = false;
    return;
  }
  this->seen_ = false;
  this->add_raw_touch_position_(0, this->x_, this->y_);
}

void EmulatorOutput::write_state(float state) {
  char buf[40];
  if (this->buzzer_)
    snprintf(buf, sizeof(buf), "F %.0f %.3f", this->frequency_, state);
  else
    snprintf(buf, sizeof(buf), "B %.3f", state);
  this->link_->send(buf);
}

void EmulatorLink::setup() {
  uart_config_t config{};
  config.baud_rate = 921600;
  config.data_bits = UART_DATA_8_BITS;
  config.parity = UART_PARITY_DISABLE;
  config.stop_bits = UART_STOP_BITS_1;
  config.source_clk = UART_SCLK_DEFAULT;
  if (uart_driver_install(LINK, 1024, 8192, 0, nullptr, 0) != ESP_OK || uart_param_config(LINK, &config) != ESP_OK)
    this->mark_failed();
}

void EmulatorLink::send(const std::string &line) {
  const std::string out = line + "\n";
  uart_write_bytes(LINK, out.data(), out.size());
}

void EmulatorLink::loop() {
  char buf[128];
  int got;
  while ((got = uart_read_bytes(LINK, buf, sizeof(buf), 0)) > 0) {
    for (int i = 0; i < got; i++) {
      if (buf[i] != '\n') {
        if (this->line_.size() < 100)
          this->line_ += buf[i];
        continue;
      }
      this->handle_(this->line_);
      this->line_.clear();
    }
  }
  if (millis() - this->last_areas_ms_ >= 100) {
    this->last_areas_ms_ = millis();
    this->report_areas_();
  }
}

void EmulatorLink::handle_(const std::string &line) {
  int x, y;
  if (sscanf(line.c_str(), "T %d %d", &x, &y) == 2) {
    this->touch_->press(x, y);
  } else if (line == "U") {
    this->touch_->release();
  } else if (line.size() > 2 && line[0] == 'C') {
    ESP_LOGI(TAG, "Card held up");
    this->card_trigger_.trigger(line.substr(2));
  }
}

static void first_text(lv_obj_t *obj, std::string &out) {
  if (lv_obj_check_type(obj, &lv_label_class)) {
    for (const char *c = lv_label_get_text(obj); *c != '\0' && out.size() < 40; c++) {
      if (*c == '"' || *c == '\\')
        out += '\\';
      out += *c == '\n' ? ' ' : *c;
    }
  }
  for (uint32_t i = 0; out.empty() && i < lv_obj_get_child_count(obj); i++)
    first_text(lv_obj_get_child(obj, static_cast<int32_t>(i)), out);
}

/// What LVGL itself would hand a touch to: visible, clickable, and with something listening.
static void collect_areas(lv_obj_t *obj, std::string &out) {
  if (lv_obj_has_flag(obj, LV_OBJ_FLAG_HIDDEN))
    return;
  if (lv_obj_has_flag(obj, LV_OBJ_FLAG_CLICKABLE) && !lv_obj_has_state(obj, LV_STATE_DISABLED) &&
      lv_obj_get_event_count(obj) > 0 && lv_obj_get_parent(obj) != nullptr) {
    lv_area_t area;
    lv_obj_get_click_area(obj, &area);
    if (lv_obj_area_is_visible(obj, &area)) {
      std::string text;
      first_text(obj, text);
      char buf[48];
      snprintf(buf, sizeof(buf), "%s[%d,%d,%d,%d,\"", out.empty() ? "" : ",", (int) area.x1, (int) area.y1,
               (int) area.x2, (int) area.y2);
      out += buf + text + "\"]";
    }
  }
  for (uint32_t i = 0; i < lv_obj_get_child_count(obj); i++)
    collect_areas(lv_obj_get_child(obj, static_cast<int32_t>(i)), out);
}

void EmulatorLink::report_areas_() {
  lv_obj_t *screen = lv_screen_active();
  if (screen == nullptr)
    return;
  std::string areas;
  collect_areas(screen, areas);
  // Repeated now and then: the panel may connect later than the device starts
  if (areas == this->areas_ && millis() - this->last_full_ms_ < 2000)
    return;
  this->areas_ = areas;
  this->last_full_ms_ = millis();
  this->send("A [" + areas + "]");
}

}  // namespace esphome::wl_emulator

#endif
