"""The device's side of the terminal emulator (emulator/run.py). Never part of real firmware."""

from esphome import automation
import esphome.codegen as cg
from esphome.components.esp32 import include_builtin_idf_component
import esphome.config_validation as cv
from esphome.const import CONF_ID

DEPENDENCIES = ["esp32", "lvgl"]

CONF_ON_CARD = "on_card"
CONF_EMULATOR_ID = "emulator_id"

emulator_ns = cg.esphome_ns.namespace("wl_emulator")
EmulatorLink = emulator_ns.class_("EmulatorLink", cg.Component)

CONFIG_SCHEMA = cv.Schema(
    {
        cv.GenerateID(): cv.declare_id(EmulatorLink),
        cv.Required(CONF_ON_CARD): automation.validate_automation(single=True),
    }
).extend(cv.COMPONENT_SCHEMA)


async def to_code(config):
    var = cg.new_Pvariable(config[CONF_ID])
    await cg.register_component(var, config)
    include_builtin_idf_component("esp_driver_uart")
    # ESPHome's ethernet header names a clock type that only the first ESP32 has. QEMU's network card
    # (type OPENETH) needs no clock, so any type will do on the S3.
    for flag in ("-Demac_rmii_clock_mode_t=int", "-DEMAC_CLK_EXT_IN=0", "-DEMAC_CLK_OUT=1"):
        cg.add_build_flag(flag)
    await automation.build_automation(var.get_card_trigger(), [(cg.std_string, "x")], config[CONF_ON_CARD])
