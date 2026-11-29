"""Проверка разбора на сохранённой таблице: python3 tests/check_parse.py
Каждый случай — день, который раньше разбирался неправильно и был исправлен вручную по таблице."""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'scripts'))
from parse_xlsx import parse

got = parse(os.path.join(HERE, 'fixture_2026-11-12.xlsx'))
exp = json.load(open(os.path.join(HERE, 'expected.json')))
bad = 0
for key, want in exp.items():
    g, d = key.split('|')
    have = [[l['a'], l.get('b'), l.get('g'), l['s'], l.get('start')] for l in got.get(g, {}).get(d, [])]
    # опечатки правит update.py (fix_typos), здесь сравниваем без неё — по номерам пар и подгруппам
    norm = lambda xs: [(x[0], x[1], x[2], x[4]) for x in xs]
    if norm(have) != norm(want):
        bad += 1
        print('ОШИБКА', key, '\n  ждали ', want, '\n  вышло ', have)
print(f'проверено {len(exp)}, ошибок {bad}')
if bad:
    sys.exit(1)

# формат дат «Среда\n18 ноября» и дата строкой выше групп (с 15.11): все дни недели на месте
import parse_xlsx
parse_xlsx.WARN.clear()
got2 = parse(os.path.join(HERE, 'fixture_2026-11-15.xlsx'))
miss = [d for d in ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21']
        if sum(d in v for v in got2.values()) != 23]
print('даты 16–21.11:', 'ок' if not miss else f'ОШИБКА, нет {miss}', '| предупреждений:', len(parse_xlsx.WARN))
if miss or parse_xlsx.WARN:
    sys.exit(1)

# названия: склейка «ЭКЗАМЕН / по / АНАТОМИИ», капс, «ПМ0;4», время в названии
def names(got, g, d):
    return [(l['a'], l['s'], l.get('note')) for l in got.get(g, {}).get(d, [])]
checks = [
    (got, '211', '2026-11-06', lambda x: x[0][1] == 'Экзамен по анатомии'),
    (got, '305В', '2026-10-22', lambda x: x[0][1] == 'Зачет по хирургии'),
    (got, '205А', '2026-10-21', lambda x: all(';' not in s for _, s, _ in x)),
    (got2, '205В', '2026-11-17', lambda x: any(s == 'Физкультура' for _, s, _ in x) and all(l.get('g') is None for l in got2['205В']['2026-11-17'] if l['s'] == 'Физкультура')),
    (got2, '205А', '2026-11-18', lambda x: x[-1][1] == 'ПМ04' and (x[-1][2] or '').startswith('с 14:30')),
]
nbad = sum(1 for G, g, d, ok in checks if not ok(names(G, g, d)) and not print('ОШИБКА названия', g, d, names(G, g, d)))
print('названия:', 'ок' if not nbad else f'ошибок {nbad}')
if nbad:
    sys.exit(1)

# Варианты записи дат, включая реально встретившееся «прнедельник 30ноября».
from parse_xlsx import as_date, parse_sheet
date_cases = [
    ('прнедельник 30ноября', '2026-11-30'),
    ('Понедельник, 30 ноября 2026 г.', '2026-11-30'),
    ('ПН 30.11.2026', '2026-11-30'),
    ('Среда\n2декабря', '2026-12-02'),
    ('Дата: 2026-12-03', '2026-12-03'),
    ('31 февраля 2026', None),
]
date_bad = [(raw, want, as_date(raw, 2026)) for raw, want in date_cases if as_date(raw, 2026) != want]
if as_date('1 января', 2026, 12) != '2027-01-01':
    date_bad.append(('year rollover', '2027-01-01', as_date('1 января', 2026, 12)))
print('варианты дат:', 'ок' if not date_bad else f'ОШИБКИ {date_bad}')
if date_bad:
    sys.exit(1)

# Заголовок с датой на следующей строке должен получить правильный день,
# иначе робот мог бы сохранить для понедельника данные прошлой недели.
class _FakeSheet:
    def __init__(self, rows):
        self.rows = rows
        self.merged_cells = type('Merged', (), {'ranges': []})()
    def iter_rows(self, values_only=False):
        return iter(self.rows)
    def cell(self, row, col):
        return type('Cell', (), {'fill': type('Fill', (), {'fill_type': None})()})()

row = [None] * 24
groups = ['101 А', '101 Б', '105 А', '105 Б', '105 В', '201 А', '201 Б', '201 В']
for i, group in enumerate(groups):
    row[1 + i * 3] = group
date_row = ['прнедельник 30ноября'] + [None] * 23
lesson_row = [None] * 24
lesson_row[1] = 'Анатомия'
parsed = parse_sheet(_FakeSheet([row, date_row, lesson_row]))
if '2026-11-30' not in parsed.get('101А', {}) or parse_xlsx.WARN:
    print('ОШИБКА присвоения даты заголовку:', parsed.keys(), parse_xlsx.WARN)
    sys.exit(1)
print('дата заголовка понедельника: ок')
