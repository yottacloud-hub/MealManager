import os

# Renseignés à la construction de l'image (GitHub Actions)
VERSION = os.environ.get("APP_VERSION", "dev")  # ex. 1.24
COMMIT = os.environ.get("APP_COMMIT", "")  # ex. 7488ff3
BUILT_AT = os.environ.get("APP_BUILT_AT", "")  # ex. 2026-12-18T17:13:53Z
