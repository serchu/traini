import argparse
import sqlite3
import tempfile
import time

from datetime import date
from pathlib import Path

from garmin import login, get_activities, download_fit
from upload import upload_fit

DB_PATH = Path(__file__).parent / "sync.db"


def init_db():
    db = sqlite3.connect(DB_PATH)

    db.execute("""
        CREATE TABLE IF NOT EXISTS synced_activities (
            garmin_id INTEGER PRIMARY KEY,
            activity_date TEXT,
            activity_name TEXT,
            suunto_key TEXT,
            status TEXT NOT NULL,
            synced_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)

    db.commit()
    return db


def get_status(db, activity_id):
    row = db.execute(
        """
        SELECT status FROM synced_activities
        WHERE garmin_id = ?
        """,
        (activity_id,),
    ).fetchone()

    return row[0] if row else None


def is_cycling(activity):
    activity_type = activity.get("activityType", {})
    type_key = activity_type.get("typeKey", "").lower()

    return any(
        key in type_key
        for key in ("cycling", "biking", "bike", "gravel")
    )


def sync(start, end, dry_run=True, all_sports=False):
    db = init_db()
    client = login()

    activities = get_activities(client, start, end)

    activities = sorted(
        activities,
        key=lambda a: a["startTimeLocal"],
    )

    if not all_sports:
        activities = [
            a for a in activities if is_cycling(a)
        ]

    print(f"\nActivities found: {len(activities)}")
    print(f"Period: {start} - {end}\n")

    for activity in activities:
        activity_id = activity["activityId"]
        name = activity["activityName"]
        activity_date = activity["startTimeLocal"]

        status = get_status(db, activity_id)

        if status:
            print(f"[SKIP: {status}] {activity_id} {name}")
            continue

        print(f"[NEW] {activity_id} {activity_date} | {name}")

        if dry_run:
            continue

        with tempfile.TemporaryDirectory() as tmp:
            fit_path = download_fit(
                client, activity_id, tmp
            )

            # Record before uploading to prevent
            # duplicates if the process is interrupted.
            db.execute("""
                INSERT INTO synced_activities (
                    garmin_id,
                    activity_date,
                    activity_name,
                    status
                )
                VALUES (?, ?, ?, 'pending')
            """, (activity_id, activity_date, name))

            db.commit()

            try:
                result = upload_fit(fit_path)

                db.execute("""
                    UPDATE synced_activities
                    SET status = 'synced',
                        suunto_key = ?
                    WHERE garmin_id = ?
                """, (
                    result.get("workoutKey"),
                    activity_id,
                ))

                db.commit()

                print(f"[OK] {name}")

            except Exception:
                print(
                    f"[PENDING] {activity_id}: "
                    "Check Suunto before retrying."
                )
                raise

        time.sleep(3)

    db.close()
    print("\nSync finished")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()

    parser.add_argument("--start", required=True)
    parser.add_argument("--end", required=True)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--all-sports", action="store_true")

    args = parser.parse_args()

    start = date.fromisoformat(args.start)
    end = date.fromisoformat(args.end)

    if start > end:
        parser.error("Start must precede end")

    sync(
        args.start,
        args.end,
        dry_run=not args.apply,
        all_sports=args.all_sports,
    )
