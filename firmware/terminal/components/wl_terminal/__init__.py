"""WL time tracking terminal: takes card scans, keeps them in flash and books them on the server."""

from pathlib import Path
import re
from urllib.parse import urlsplit

from esphome import automation
import esphome.codegen as cg
from esphome.components import esp32, time
import esphome.config_validation as cv
from esphome.const import CONF_ID, CONF_TIME_ID

DEPENDENCIES = ["esp32", "network", "psram", "time"]
AUTO_LOAD = ["json"]

CONF_API_KEY = "api_key"
CONF_SERVER = "server"
CONF_DEVICE = "device"
CONF_ALLOW_HTTP = "allow_http"
CONF_CA_CERTIFICATE_PATH = "ca_certificate_path"
CONF_ON_SHOW = "on_show"
CONF_ON_CHANGE = "on_change"
CONF_ON_SETTINGS = "on_settings"

# 3,000 scans need about 200 kB; the rest keeps NVS from rewriting the same pages all the time
PARTITION_SIZE = 0x80000

wl_terminal_ns = cg.esphome_ns.namespace("wl_terminal")
WlTerminal = wl_terminal_ns.class_("WlTerminal", cg.Component)


def _origin(value):
    value = cv.string_strict(value).rstrip("/")
    parts = urlsplit(value)
    if parts.scheme not in ("http", "https") or not parts.netloc or parts.path or "@" in parts.netloc:
        raise cv.Invalid("Only the address, without a path: https://zeit.example.com")
    return value


def _device(value):
    value = cv.string_strict(value)
    # Goes into every clientPunchId (64 characters at most) and unescaped into JSON
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,32}", value):
        raise cv.Invalid("1 to 32 letters, digits, - or _")
    return value


def _api_key(value):
    value = cv.string_strict(value)
    if not re.fullmatch(r"[\x21-\x7e]+", value):
        raise cv.Invalid("Not a terminal key")
    return value


def _https(config):
    if config[CONF_SERVER].startswith("http:") and not config[CONF_ALLOW_HTTP]:
        raise cv.Invalid("https only: the key would travel in the clear", path=[CONF_SERVER])
    return config


CONFIG_SCHEMA = cv.All(
    cv.Schema(
        {
            cv.GenerateID(): cv.declare_id(WlTerminal),
            cv.GenerateID(CONF_TIME_ID): cv.use_id(time.RealTimeClock),
            cv.Required(CONF_SERVER): _origin,
            cv.Required(CONF_API_KEY): cv.sensitive(_api_key),
            cv.Required(CONF_DEVICE): _device,
            # Only for the emulator, whose network never leaves the computer
            cv.Optional(CONF_ALLOW_HTTP, default=False): cv.boolean,
            cv.Optional(CONF_CA_CERTIFICATE_PATH): cv.file_,
            cv.Optional(CONF_ON_SHOW): automation.validate_automation(single=True),
            cv.Optional(CONF_ON_CHANGE): automation.validate_automation(single=True),
            cv.Optional(CONF_ON_SETTINGS): automation.validate_automation(single=True),
        }
    ).extend(cv.COMPONENT_SCHEMA),
    _https,
)


async def to_code(config):
    var = cg.new_Pvariable(config[CONF_ID])
    await cg.register_component(var, config)
    cg.add(var.set_server(config[CONF_SERVER]))
    cg.add(var.set_api_key(config[CONF_API_KEY]))
    cg.add(var.set_device(config[CONF_DEVICE]))
    cg.add(var.set_time(await cg.get_variable(config[CONF_TIME_ID])))

    esp32.request_http_client()
    if path := config.get(CONF_CA_CERTIFICATE_PATH):
        cg.add(var.set_ca_certificate(Path(path).read_text(encoding="utf-8")))
    else:
        esp32.require_certificate_bundle()
    esp32.add_partition("punchq", "data", "nvs", PARTITION_SIZE)
    esp32.add_idf_sdkconfig_option("CONFIG_NVS_ALLOCATE_CACHE_IN_SPIRAM", True)

    if CONF_ON_SHOW in config:
        await automation.build_automation(
            var.get_show_trigger(),
            [
                (cg.int_, "tone"),
                (cg.std_string, "headline"),
                (cg.std_string, "big"),
                (cg.std_string, "detail"),
                (cg.std_string, "sound"),
            ],
            config[CONF_ON_SHOW],
        )
    if CONF_ON_CHANGE in config:
        await automation.build_automation(var.get_change_trigger(), [], config[CONF_ON_CHANGE])
    if CONF_ON_SETTINGS in config:
        await automation.build_automation(var.get_settings_trigger(), [], config[CONF_ON_SETTINGS])
