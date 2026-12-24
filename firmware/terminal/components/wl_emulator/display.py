import esphome.codegen as cg
from esphome.components import display
import esphome.config_validation as cv
from esphome.const import CONF_HEIGHT, CONF_ID, CONF_WIDTH

from . import emulator_ns

DEPENDENCIES = ["wl_emulator"]

EmulatorDisplay = emulator_ns.class_("EmulatorDisplay", display.Display)

# byte_order is read by lvgl
CONFIG_SCHEMA = display.FULL_DISPLAY_SCHEMA.extend(
    {
        cv.GenerateID(): cv.declare_id(EmulatorDisplay),
        cv.Required("dimensions"): cv.Schema(
            {cv.Required(CONF_WIDTH): cv.int_range(80, 800), cv.Required(CONF_HEIGHT): cv.int_range(80, 600)}
        ),
        cv.Optional("byte_order", default="little_endian"): cv.one_of("little_endian", lower=True),
    }
)


async def to_code(config):
    var = cg.new_Pvariable(config[CONF_ID])
    await display.register_display(var, config)
    size = config["dimensions"]
    cg.add(var.set_size(size[CONF_WIDTH], size[CONF_HEIGHT]))
