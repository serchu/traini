import os
import json
import time
import requests

from settings import TOKEN_FILE, load_suunto_env

load_suunto_env()

TOKEN_URL = (
    "https://cloudapi-oauth.suunto.com/oauth/token"
)


def get_access_token(force_refresh=False):
    tokens = json.loads(TOKEN_FILE.read_text())

    expires_at = tokens.get("expires_at", 0)

    if not force_refresh and time.time() < expires_at - 300:
        return tokens["access_token"]

    response = requests.post(
        TOKEN_URL,
        auth=(
            os.environ["SUUNTO_CLIENT_ID"],
            os.environ["SUUNTO_CLIENT_SECRET"],
        ),
        data={
            "grant_type": "refresh_token",
            "refresh_token": tokens["refresh_token"],
        },
        timeout=30,
    )

    response.raise_for_status()

    refreshed = response.json()
    tokens.update(refreshed)

    tokens["expires_at"] = (
        time.time() + int(refreshed["expires_in"])
    )

    tmp = TOKEN_FILE.with_suffix(".tmp")
    tmp.touch(mode=0o600, exist_ok=True)
    os.chmod(tmp, 0o600)
    tmp.write_text(json.dumps(tokens, indent=2))
    tmp.replace(TOKEN_FILE)

    return tokens["access_token"]
