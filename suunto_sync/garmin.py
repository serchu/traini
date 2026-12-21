import io
import os
import zipfile

from pathlib import Path
from getpass import getpass
from garminconnect import Garmin

TOKENSTORE = Path.home() / ".garminconnect"


def login():
    if TOKENSTORE.exists():
        client = Garmin()
        client.login(str(TOKENSTORE))
    else:
        email = input("Garmin email: ")
        password = getpass("Garmin password: ")

        client = Garmin(email, password)
        client.login(str(TOKENSTORE))

    os.chmod(TOKENSTORE, 0o700)

    return client


def get_activities(client, start, end):
    return client.get_activities_by_date(start, end)


def download_fit(client, activity_id, output_dir):
    content = client.download_activity(
        activity_id,
        dl_fmt=client.ActivityDownloadFormat.ORIGINAL,
    )

    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    output = output_dir / f"{activity_id}.fit"

    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        files = [
            name for name in archive.namelist()
            if name.lower().endswith(".fit")
        ]

        if len(files) != 1:
            raise ValueError(
                f"Expected one FIT, found {len(files)}"
            )

        output.write_bytes(archive.read(files[0]))

    return output


if __name__ == "__main__":
    client = login()
    print("Garmin login successful")
