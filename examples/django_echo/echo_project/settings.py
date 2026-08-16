from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

SECRET_KEY = "local-webtransport-echo-only"
DEBUG = True
ALLOWED_HOSTS = ["localhost", "127.0.0.1"]
INSTALLED_APPS = ["channels", "channels_webtransport"]
MIDDLEWARE = []
ROOT_URLCONF = "echo_project.urls"
ASGI_APPLICATION = "echo_project.asgi.application"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

WEBTRANSPORT = {
    "HOST": "127.0.0.1",
    "PORT": 4433,
    "CERTFILE": BASE_DIR.parent / "browser" / "certs" / "localhost.crt",
    "KEYFILE": BASE_DIR.parent / "browser" / "certs" / "localhost.key",
    "OPTIONS": {},
}

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "root": {"handlers": ["console"], "level": "DEBUG"},
    "loggers": {
        "pywebtransport": {"handlers": ["console"], "level": "DEBUG", "propagate": False},
        "channels_webtransport": {
            "handlers": ["console"],
            "level": "DEBUG",
            "propagate": False,
        },
    },
}
