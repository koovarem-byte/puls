"""Regression tests for source discovery, heartbeat and rollback (no network)."""
import datetime
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import safe_update
import update
import update_manifest


class RefreshTests(unittest.TestCase):
    def test_existing_shortcut_manifest_season_boundary(self):
        for month, day, expected in [(12,19,'blue'),(12,20,'winter'),(1,8,'winter'),(1,9,'blue')]:
            now=datetime.datetime(2027,month,day,0,0,tzinfo=safe_update.MSK)
            self.assertEqual(update_manifest.seasonal_manifest(now),f'manifest-{expected}.webmanifest')

    def test_only_official_google_spreadsheet_links(self):
        parser = update.SourceLinks()
        parser.feed('''<a href="https://docs.google.com/spreadsheets/d/new-id/edit?gid=1">1</a>
        <a href="https://docs.google.com/spreadsheets/d/new-id/edit?gid=2">2</a>
        <a href="https://docs.google.com.bad.example/spreadsheets/d/wrong/edit">3</a>
        <a href="javascript:alert(1)">4</a>''')
        self.assertEqual(parser.ids, {'new-id'})

    def test_heartbeat_throttle_and_recovery(self):
        start = datetime.datetime(2026, 12, 25, 13, 30, tzinfo=safe_update.MSK)
        meta = {'source_through':'2026-12-26','source_groups':23,'source_id':'real','source_mode':'online'}
        initial = safe_update.success_status({}, meta, start, False)
        self.assertEqual(initial['state'], 'ok')
        self.assertEqual(safe_update.success_status(initial, meta, start+datetime.timedelta(minutes=10), False), initial)
        self.assertEqual(safe_update.success_status(initial, meta, start+datetime.timedelta(minutes=20), False)['checked'], '2026-12-25 13:50')
        self.assertEqual(safe_update.success_status(initial, meta, start+datetime.timedelta(minutes=10), True)['checked'], '2026-12-25 13:40')
        self.assertEqual(safe_update.success_status(dict(initial,state='error'), meta, start+datetime.timedelta(minutes=1), False)['state'], 'ok')

    def test_source_failure_is_not_success_from_local_copy(self):
        with patch.object(update, 'try_download', return_value=False) as attempt, patch('time.sleep'):
            with self.assertRaises(RuntimeError):
                update.download('source', '/does/not/matter')
        self.assertEqual(attempt.call_count, 3)

    def test_transaction_rolls_back_data_on_failed_update(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root/'cache').mkdir()
            (root/'data.json').write_bytes(b'{"old":true}')
            (root/'cache/latest.xlsx').write_bytes(b'old workbook')
            (root/'status.json').write_text(json.dumps({'checked':'2026-12-25 13:30','state':'ok'}))
            def run(args, **kw):
                if args[-1] == 'scripts/update.py':
                    (root/'data.json').write_bytes(b'{"broken":true}')
                    (root/'cache/latest.xlsx').write_bytes(b'broken workbook')
                    return subprocess.CompletedProcess(args, 1, '', 'simulated failure')
                return subprocess.CompletedProcess(args, 0, '', '')
            with patch.object(safe_update, 'ROOT', root), patch.object(safe_update.subprocess,'run',side_effect=run):
                self.assertEqual(safe_update.main(), 1)
            self.assertEqual((root/'data.json').read_bytes(), b'{"old":true}')
            self.assertEqual((root/'cache/latest.xlsx').read_bytes(), b'old workbook')
            status=json.loads((root/'status.json').read_text())
            self.assertEqual(status['state'],'error')
            self.assertEqual(status['last_success'],'2026-12-25 13:30')


if __name__ == '__main__':
    unittest.main()
