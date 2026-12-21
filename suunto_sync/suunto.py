import os
import json
import requests

from settings import TOKEN_FILE, load_suunto_env

load_suunto_env()

BASE_URL = "https://cloudapi.suunto.com"

with open(TOKEN_FILE) as f:
    tokens = json.load(f)

headers = {
    "Authorization": f"Bearer {tokens['access_token']}",
    "Ocp-Apim-Subscription-Key": os.environ[
        "SUUNTO_SUBSCRIPTION_KEY"
    ],
}

response = requests.get(
    f"{BASE_URL}/v2/workouts",
    headers=headers,
    timeout=30,
)

response.raise_for_status()

print(json.dumps(response.json(), indent=2))
