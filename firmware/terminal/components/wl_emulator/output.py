import esphome.codegen as cg
from esphome.components import output
import esphome.config_validation as cv
from esphome.const import CONF_ID, CONF_TYPE

from . import CONF_EMULATOR_ID, EmulatorLink, emulator_ns

DEPENDENCIES = ["wl_emulator"]

EmulatorOutput = emulator_ns.class_("EmulatorOutput", output.FloatOutput, cg.Component)

CONFIG_SCHEMA = output.FLOAT_OUTPUT_SCHEMA.extend(
    {
        cv.Required(CONF_ID): cv.declare_id(EmulatorOutput),
        cv.GenerateID(CONF_EMULATOR_ID): cv.use_id(EmulatorLink),
        cv.Required(CONF_TYPE): cv.one_of("buzzer", "backlight", lower=True),
    }
).extend(cv.COMPONENT_SCHEMA)


async def to_code(config):
    var = cg.new_Pvariable(config[CONF_ID])
    await cg.register_component(var, config)
    await output.register_output(var, config)
    cg.add(var.set_link(await cg.get_variable(config[CONF_EMULATOR_ID])))
    cg.add(var.set_buzzer(config[CONF_TYPE] == "buzzer"))
