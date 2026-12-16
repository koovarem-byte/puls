"""Run checks and update as a transaction; preserve last good data on failure."""
import datetime
import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]


def main():
    paths = [ROOT / p for p in ('data.json', 'cache/latest.xlsx', 'status.json')]
    saved = {p: p.read_bytes() if p.exists() else None for p in paths}
    previous = json.loads(saved[paths[2]] or b'{}')
    now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=3))).strftime('%Y-%m-%d %H:%M')
    try:
        for command in ([sys.executable, '-m', 'compileall', '-q', 'scripts'],
                        [sys.executable, 'tests/check_parse.py'],
                        [sys.executable, 'scripts/update.py']):
            run = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, timeout=420)
            print(run.stdout, flush=True)
            if run.returncode:
                raise RuntimeError((run.stderr or run.stdout)[-3000:])
        status = json.loads(paths[2].read_text())
        status.update(checked=now, attempted=now, state='ok', last_success=now)
    except Exception as error:
        for path, content in saved.items():
            if content is not None:
                path.write_bytes(content)
            elif path.exists():
                path.unlink()
        status = dict(previous)
        status.update(attempted=now, state='error', last_success=previous.get('last_success', previous.get('checked')),
                      warn=['Пульс не смог обновить расписание. Сохранена последняя рабочая версия. Следующий запуск повторит попытку.', str(error)[-3000:]])
        print(str(error), file=sys.stderr)
    paths[2].write_text(json.dumps(status, ensure_ascii=False))
    return 1 if status['state'] == 'error' else 0


if __name__ == '__main__':
    sys.exit(main())
