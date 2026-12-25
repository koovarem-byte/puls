"""Run checks and update as a transaction; preserve last good data on failure."""
import datetime
import json
import pathlib
import subprocess
import sys
import tempfile
import os

ROOT = pathlib.Path(__file__).resolve().parents[1]
MSK = datetime.timezone(datetime.timedelta(hours=3))
HEARTBEAT_MINUTES = 20
TIME_FIELDS = {'checked', 'attempted', 'last_success'}


def atomic_write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(content)
    os.replace(f.name, path)


def json_bytes(status):
    return json.dumps(status, ensure_ascii=False, separators=(',', ':')).encode('utf-8')


def success_status(previous, next_status, now, changed):
    """Publish on real schedule/health change, otherwise one heartbeat per 20 min."""
    stamp = now.strftime('%Y-%m-%d %H:%M')
    metadata = {k: v for k, v in next_status.items() if k not in TIME_FIELDS}
    metadata['state'] = 'ok'
    prev_metadata = {k: v for k, v in previous.items() if k not in TIME_FIELDS}
    try:
        last = datetime.datetime.strptime(previous['checked'], '%Y-%m-%d %H:%M').replace(tzinfo=MSK)
        fresh = datetime.timedelta(0) <= now-last < datetime.timedelta(minutes=HEARTBEAT_MINUTES)
    except (KeyError, TypeError, ValueError):
        fresh = False
    if fresh and not changed and metadata == prev_metadata:
        return previous
    return dict(metadata, checked=stamp, attempted=stamp, last_success=stamp)


def main():
    paths = [ROOT / p for p in ('data.json', 'cache/latest.xlsx', 'status.json')]
    saved = {p: p.read_bytes() if p.exists() else None for p in paths}
    try:
        previous = json.loads(saved[paths[2]] or b'{}')
        if not isinstance(previous, dict):
            previous = {}
    except (ValueError, TypeError):
        previous = {}
    try:
        for command in ([sys.executable, '-m', 'compileall', '-q', 'scripts'],
                        [sys.executable, 'tests/check_parse.py'],
                        [sys.executable, 'tests/check_refresh.py'],
                        [sys.executable, 'scripts/build_shell.py', '--check'],
                        ['node', 'tests/check_client.js'],
                        ['node', 'tests/check_worker.js'],
                        [sys.executable, 'scripts/update.py']):
            run = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, timeout=420)
            print(run.stdout, flush=True)
            if run.returncode:
                raise RuntimeError((run.stderr or run.stdout)[-1500:])
        now = datetime.datetime.now(MSK)
        meta = json.loads(paths[2].read_text(encoding='utf-8'))
        changed = saved[paths[0]] != paths[0].read_bytes()
        status = success_status(previous, meta, now, changed)
        # Keep identical bytes as well as identical timestamps when throttled.
        atomic_write(paths[2], saved[paths[2]] if status == previous and saved[paths[2]] else json_bytes(status))
    except Exception as error:
        for path, content in saved.items():
            if content is not None:
                atomic_write(path, content)
            elif path.exists():
                path.unlink()
        now = datetime.datetime.now(MSK).strftime('%Y-%m-%d %H:%M')
        status = dict(previous, attempted=now, state='error',
                      last_success=previous.get('last_success', previous.get('checked')),
                      warn=['Пульс не смог обновить расписание. Сохранена последняя рабочая версия. Следующий запуск повторит попытку.', str(error)[-1500:]])
        atomic_write(paths[2], json_bytes(status))
        print(str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
