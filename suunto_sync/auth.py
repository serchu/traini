import os
import json
import requests

from urllib.parse import urlencode, urlparse, parse_qs
from settings import TOKEN_FILE, load_suunto_env

load_suunto_env()

CLIENT_ID = os.environ["SUUNTO_CLIENT_ID"]
CLIENT_SECRET = os.environ["SUUNTO_CLIENT_SECRET"]
REDIRECT_URI = os.environ["SUUNTO_REDIRECT_URI"]

BASE_URL = "https://cloudapi-oauth.suunto.com"

params = {
    "response_type": "code",
    "client_id": CLIENT_ID,
    "redirect_uri": REDIRECT_URI,
}

url = f"{BASE_URL}/oauth/authorize?{urlencode(params)}"

print("\nAbre esta URL en tu navegador:\n")
print(url)

redirect = input("\nPega la URL final del navegador: ").strip()
code = parse_qs(urlparse(redirect).query)["code"][0]

response = requests.post(
    f"{BASE_URL}/oauth/token",
    auth=(CLIENT_ID, CLIENT_SECRET),
    data={
        "grant_type": "authorization_code",
        "redirect_uri": REDIRECT_URI,
        "code": code,
    },
    timeout=30,
)

response.raise_for_status()

tokens = response.json()

with open(TOKEN_FILE, "w") as f:
    json.dump(tokens, f, indent=2)

os.chmod(TOKEN_FILE, 0o600)

print("Autenticación completada correctamente.")
