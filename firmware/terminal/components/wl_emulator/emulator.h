// Stands in for the parts Espressif's QEMU does not have: ILI9341, XPT2046, PN532, buzzer and backlight.
// The picture goes to QEMU's virtual display; everything else travels as text lines over UART1, which
// QEMU connects to emulator/run.py. Only for the emulator: real hardware has none of these registers.
//
// To the device:   "T x y" finger down or moved, "U" finger up, "C 04-A2-3B-9C" card held up
// From the device: "A [[x1,y1,x2,y2,"text"],...]" touchable areas, "F hertz level" buzzer, "B level" backlight
#pragma once

#ifdef USE_ESP32

#include <string>

#include "esphome/components/display/display.h"
#include "esphome/components/output/float_output.h"
#include "esphome/components/touchscreen/touchscreen.h"
#include "esphome/core/automation.h"
#include "esphome/core/component.h"

namespace esphome::wl_emulator {

class EmulatorTouch;

class EmulatorLink : public Component {
 public:
  void setup() override;
  void loop() override;
  float get_setup_priority() const override { return setup_priority::BUS; }
  void set_touch(EmulatorTouch *touch) { this->touch_ = touch; }
  void send(const std::string &line);
  Trigger<std::string> *get_card_trigger() { return &this->card_trigger_; }

 protected:
  void handle_(const std::string &line);
  void report_areas_();

  EmulatorTouch *touch_{nullptr};
  std::string line_;
  std::string areas_;
  uint32_t last_areas_ms_{0};
  uint32_t last_full_ms_{0};
  Trigger<std::string> card_trigger_;
};

class EmulatorDisplay : public display::Display {
 public:
  void set_size(int width, int height) {
    this->width_ = width;
    this->height_ = height;
  }
  void setup() override;
  void loop() override;
  void update() override {}
  void draw_pixel_at(int x, int y, Color color) override;
  display::DisplayType get_display_type() override { return display::DISPLAY_TYPE_COLOR; }

 protected:
  void draw_pixels_internal(int x_start, int y_start, int w, int h, const uint8_t *ptr, display::ColorBitness bitness,
                            bool big_endian, int x_offset, int y_offset, int x_pad) override;
  int get_width_internal() override { return this->width_; }
  int get_height_internal() override { return this->height_; }

  int width_{0};
  int height_{0};
  bool dirty_{false};
};

class EmulatorTouch : public touchscreen::Touchscreen {
 public:
  /// This controller reports pixels, so its calibration is the size of the display.
  void setup() override { this->set_calibration(0, this->display_width_ - 1, 0, this->display_height_ - 1); }
  void press(int x, int y) {
    this->x_ = x;
    this->y_ = y;
    this->down_ = this->seen_ = true;
    this->up_ = false;
  }
  void release() { this->up_ = true; }

 protected:
  void update_touches() override;

  int x_{0}, y_{0};
  bool down_{false};
  bool up_{false};
  bool seen_{false};
};

class EmulatorOutput : public output::FloatOutput, public Component {
 public:
  void set_link(EmulatorLink *link) { this->link_ = link; }
  void set_buzzer(bool buzzer) { this->buzzer_ = buzzer; }
  void update_frequency(float frequency) override { this->frequency_ = frequency; }

 protected:
  void write_state(float state) override;

  EmulatorLink *link_{nullptr};
  bool buzzer_{false};
  float frequency_{1000};
};

}  // namespace esphome::wl_emulator

#endif
