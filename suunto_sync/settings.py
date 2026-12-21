"""Shared project configuration for the Suunto scripts."""
import os
from pathlib import Path

from dotenv import dotenv_values

SCRIPT_DIR = Path(__file__).resolve().parent
TOKEN_FILE = SCRIPT_DIR / "tokens.json"


def load_suunto_env():
    values = dotenv_values(SCRIPT_DIR.parent / ".env", interpolate=False)
    for name, value in values.items():
        if name.startswith("SUUNTO_") and value is not None:
            os.environ.setdefault(name, value)
