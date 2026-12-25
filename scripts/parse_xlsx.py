"""Разбор xlsx-таблицы колледжа (основной источник для автообновления)."""
import re, datetime, difflib
import openpyxl
from lessons import build_day, NOTE, TIME


def P_NOTE(v):
    return bool(NOTE.match(v) or TIME.match(v))

LABEL = re.compile(r'^\s*(\d{3})\s*([А-Яа-яA-Za-z]?)\s*$')
DATE = re.compile(r'(\d{1,2})\.(\d{1,2})\.(\d{4})')


def s(v):
    if v is None:
        return ''
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    if isinstance(v, (datetime.datetime, datetime.date)):
        return v.strftime('%d.%m.%Y')
    return str(v).strip()


MONTHS = ['январ', 'феврал', 'март', 'апрел', 'ма', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр']
MONTH_PATTERN = r'(январ[а-яё]*|феврал[а-яё]*|март[а-яё]*|апрел[а-яё]*|ма[йя][а-яё]*|июн[а-яё]*|июл[а-яё]*|август[а-яё]*|сентябр[а-яё]*|октябр[а-яё]*|ноябр[а-яё]*|декабр[а-яё]*)'
WORD_DATE = re.compile(r'^(\d{1,2})\s*' + MONTH_PATTERN + r'(?:\s*[,;.]?\s*(?:(?:г(?:од)?\.?\s*)?(\d{4})(?:\s*г\.?)?|г\.?))?\.?$', re.I)
SHORT_DATE = re.compile(r'^(\d{1,2})[./](\d{1,2})\.?$')
NUMERIC_DATE = re.compile(r'(?<!\d)(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?!\d)')
ISO_DATE = re.compile(r'(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)')
WEEKDAYS = ('понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье')


def _valid_date(year, month, day):
    try:
        return datetime.date(int(year), int(month), int(day)).isoformat()
    except (TypeError, ValueError):
        return None


def _strip_weekday(text):
    """Удаляет день недели, включая короткие/слегка ошибочные варианты из таблицы."""
    m = re.match(r'^\s*([^\d,;:—–-]+?)\s*[,;:—–-]*\s*(?=\d)', text)
    if not m:
        return text
    word = re.sub(r'[^а-яё]', '', m.group(1).lower().replace('ё', 'е'))
    choices = list(WEEKDAYS) + ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс']
    normalized = [x.replace('ё', 'е') for x in choices]
    match = difflib.get_close_matches(word, normalized, n=1, cutoff=0.68)
    return text[m.end():] if match else text


def as_date(v, year=None, previous_month=None):
    """Распознаёт даты таблицы, в том числе числа Excel, день недели, опечатки и разные разделители."""
    if isinstance(v, (datetime.datetime, datetime.date)):
        return v.strftime('%Y-%m-%d')
    # В некоторых строках Google Sheets отдаёт дату числом Excel, хотя визуально
    # в таблице показаны «вторник 1 декабря» и т.п.
    if isinstance(v, (int, float)) and not isinstance(v, bool) and 20000 <= float(v) <= 60000:
        try:
            return (datetime.date(1899, 12, 30) + datetime.timedelta(days=int(v))).isoformat()
        except (OverflowError, ValueError):
            pass
    t = re.sub(r'\s+', ' ', s(v).replace('\u00a0', ' ').replace('\u202f', ' ')).strip()
    t = re.sub(r'^(?:дата\s*[:—–-]\s*)', '', t, flags=re.I)
    t = _strip_weekday(t)
    m = ISO_DATE.search(t)
    if m:
        return _valid_date(m.group(1), m.group(2), m.group(3))
    m = NUMERIC_DATE.search(t)
    if m:
        return _valid_date(m.group(3), m.group(2), m.group(1))
    m = WORD_DATE.match(t)
    if m:
        month_name = m.group(2).lower().replace('ё', 'е')
        mon = 5 if month_name.startswith('ма') else next(i for i, x in enumerate(MONTHS, 1) if month_name.startswith(x))
        y = int(m.group(3)) if m.group(3) else guess_year(mon, year, previous_month)
        return _valid_date(y, mon, m.group(1))
    m = SHORT_DATE.match(t)
    if m and 1 <= int(m.group(2)) <= 12 and 1 <= int(m.group(1)) <= 31:
        mon = int(m.group(2))
        return _valid_date(guess_year(mon, year, previous_month), mon, m.group(1))
    return None


def guess_year(mon, year=None, previous_month=None):
    """Год для даты без года: учебный год идёт с сентября по июль."""
    if year:
        if previous_month is not None and previous_month >= 10 and mon <= 2:
            return year + 1
        if previous_month is not None and previous_month <= 2 and mon >= 10:
            return year - 1
        return year
    today = datetime.date.today()
    start = today.year if today.month >= 8 else today.year - 1
    return start if mon >= 8 else start + 1


def norm_group(a, b):
    lat = {'A': 'А', 'B': 'Б', 'V': 'В'}
    b = lat.get(b.upper(), b.upper())
    return a + b


WARN = []  # что разобрать не удалось — показывается в админке
_fill_cache = {}


def fill_of(ws, r0, c0):
    """Цвет заливки ячейки (r0, c0 — с нуля) или None для белого / без заливки."""
    key = (id(ws), r0, c0)
    if key in _fill_cache:
        return _fill_cache[key]
    v = None
    try:
        f = ws.cell(r0 + 1, c0 + 1).fill
        if f is not None and f.fill_type == 'solid':
            col = f.fgColor
            rgb = col.rgb if col.type == 'rgb' else (f'theme{col.theme}:{col.tint}' if col.type == 'theme' else None)
            if isinstance(rgb, str) and rgb.upper() not in ('FFFFFFFF', '00000000', '00FFFFFF'):
                v = rgb
    except Exception:
        v = None
    _fill_cache[key] = v
    return v


def parse_sheet(ws):
    grid = [list(r) for r in ws.iter_rows(values_only=True)]
    ncols = max((len(r) for r in grid), default=0)
    for r in grid:
        r += [None] * (ncols - len(r))
    headers = []
    for i, row in enumerate(grid):
        labs = []
        for j, v in enumerate(row):
            m = LABEL.match(s(v)) if v is not None else None
            if m:
                labs.append((norm_group(m.group(1), m.group(2)), j))
        if len(labs) >= 8:
            headers.append((i, labs))
    # даты: ячейка в первых столбцах; если она объединена, берём центр объединения
    merged = {}
    for m in ws.merged_cells.ranges:
        if m.min_col <= 3:
            merged[(m.min_row - 1, m.min_col - 1)] = (m.min_row - 1 + m.max_row - 1) / 2
    hrows = [h for h, _ in headers]
    dates_by_header = {}
    last_year = None
    last_month = None
    for i, row in enumerate(grid):
        for c in range(0, min(3, ncols)):
            v = row[c]
            # дата словами («Среда 18 ноября») — только в первом столбце, чтобы не спутать с предметом
            d = as_date(v, last_year, last_month)
            if not d:
                continue
            last_year = int(d[:4])
            last_month = int(d[5:7])
            center = merged.get((i, c), i)
            # дата может стоять в строке с группами, внутри дня (объединённая ячейка) или строкой выше
            hs = [h for h in hrows if h <= center + 1.5]
            if hs and hs[-1] not in dates_by_header:
                dates_by_header[hs[-1]] = d
    days = {}
    for hi, (hr, labs) in enumerate(headers):
        nxt = headers[hi + 1][0] if hi + 1 < len(headers) else min(len(grid), hr + 16)
        date = dates_by_header.get(hr)
        if not date:
            WARN.append(f'не понял дату дня в строке {hr + 1} таблицы')
            continue
        block = grid[hr + 1:nxt]
        has_rv = any('разговор' in s(v).lower() for row in block[:2] for v in row)
        start = 3 if has_rv else 1
        if has_rv and len(block) > 1:
            # классный час иногда занимает одну строку: тогда 1 пара начинается со 2-й строки
            row1 = [s(v).lower() for v in block[0]]
            row2 = [s(v) for v in block[1]]
            one_row = any(
                row2[j] and 'разговор' not in row2[j].lower() and not row2[j].replace('.', '').isdigit()
                and 'разговор' in row1[j] and not P_NOTE(row2[j])
                for _, j in labs if j < len(row2))
            if one_row:
                start = 2
        for g, j in labs:
            fills = {}
            for k in range(1, len(block) + 1):
                f = fill_of(ws, hr + k, j)
                if f:
                    fills[k] = f
            rows = {}
            for k, row in enumerate(block, start=1):
                vals = [s(row[j]) if j < ncols else '', s(row[j + 1]) if j + 1 < ncols else '', s(row[j + 2]) if j + 2 < ncols else '']
                if any(vals):
                    rows[k] = vals
            parsed_day = build_day(rows, start, fills=fills)
            by_date = days.setdefault(g, {})
            # В таблице иногда по ошибке повторяется заголовок одной и той же
            # группы в соседнем блоке. Первый блок — основной; второй не должен
            # перезаписывать его чужим расписанием.
            if date not in by_date or (not by_date[date] and parsed_day):
                by_date[date] = parsed_day
    return days


def parse(path):
    WARN.clear()
    _fill_cache.clear()
    wb = openpyxl.load_workbook(path, data_only=True, keep_links=False)
    out = {}
    for ws in wb.worksheets:
        for g, d in parse_sheet(ws).items():
            out.setdefault(g, {}).update(d)
    return out
