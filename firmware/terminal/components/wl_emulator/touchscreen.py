import esphome.codegen as cg
from esphome.components import touchscreen
import esphome.config_validation as cv
from esphome.const import CONF_ID

from . import CONF_EMULATOR_ID, EmulatorLink, emulator_ns

DEPENDENCIES = ["wl_emulator"]

EmulatorTouch = emulator_ns.class_("EmulatorTouch", touchscreen.Touchscreen)

CONFIG_SCHEMA = touchscreen.touchscreen_schema("30ms").extend(
    {
        cv.GenerateID(): cv.declare_id(EmulatorTouch),
        cv.GenerateID(CONF_EMULATOR_ID): cv.use_id(EmulatorLink),
    }
)


async def to_code(config):
    var = cg.new_Pvariable(config[CONF_ID])
    await touchscreen.register_touchscreen(var, config)
    link = await cg.get_variable(config[CONF_EMULATOR_ID])
    cg.add(link.set_touch(var))
