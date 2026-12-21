import os
import sys
import json
import time
import requests

from pathlib import Path
from suunto_auth import get_access_token

BASE_URL = "https://cloudapi.suunto.com"


def get_headers():
    return {
        "Authorization": f"Bearer {get_access_token()}",
        "Ocp-Apim-Subscription-Key": os.environ[
            "SUUNTO_SUBSCRIPTION_KEY"
        ],
    }


def upload_fit(filepath):
    headers = get_headers()
    filepath = Path(filepath)

    if not filepath.is_file():
        raise FileNotFoundError(filepath)

    # 1. Initialize upload
    response = requests.post(
        f"{BASE_URL}/v2/upload",
        headers=headers,
        json={
            "notifyUser": False,
            "privacy": "PRIVATE",
        },
        timeout=30,
    )
    response.raise_for_status()

    upload = response.json()
    upload_id = upload["id"]

    print(f"Upload ID: {upload_id}")

    # 2. Upload original FIT file
    with filepath.open("rb") as f:
        response = requests.request(
            method=upload["method"],
            url=upload["url"],
            headers=upload["headers"],
            data=f,
            timeout=120,
        )

    response.raise_for_status()
    print("FIT uploaded successfully")

    # 3. Poll processing status
    for _ in range(30):
        response = requests.get(
            f"{BASE_URL}/v2/upload/{upload_id}",
            headers=headers,
            timeout=30,
        )
        response.raise_for_status()

        result = response.json()
        status = result["status"]

        print(f"Status: {status}")

        if status == "PROCESSED":
            print(json.dumps(result, indent=2))
            return result

        if status == "ERROR":
            raise RuntimeError(result)

        time.sleep(5)

    raise TimeoutError(
        f"Processing pending. Upload ID: {upload_id}"
    )


if __name__ == "__main__":
    upload_fit(sys.argv[1])
