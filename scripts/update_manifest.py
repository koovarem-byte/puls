"""Keep the manifest URL of already-installed Pulse apps stable and seasonal."""
import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MSK = datetime.timezone(datetime.timedelta(hours=3))

def seasonal_manifest(now):
    d = now.astimezone(MSK)
    winter = (d.month == 12 and d.day >= 20) or (d.month == 1 and d.day <= 8)
    return 'manifest-winter.webmanifest' if winter else 'manifest-blue.webmanifest'

def main():
    source = ROOT / seasonal_manifest(datetime.datetime.now(MSK))
    target = ROOT / 'manifest.webmanifest'
    data = source.read_bytes()
    if not target.exists() or target.read_bytes() != data:
        target.write_bytes(data)

if __name__ == '__main__':
    main()
