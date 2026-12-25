"""Скачивает таблицу колледжа, разбирает и обновляет data.json.
Запускается роботом GitHub Actions по расписанию."""
import json, sys, os, datetime, urllib.request, re, tempfile, shutil, zipfile
from html.parser import HTMLParser
sys.path.insert(0, os.path.dirname(__file__))
from parse_xlsx import parse, WARN
import difflib, collections

FILE_ID = '15gLO2V6V3jxHgYROBl3S_fxmZk7YYMOV'
OFFICIAL_URL = 'https://pskms.narod.ru/rasp.htm'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data.json')
MSK = datetime.timezone(datetime.timedelta(hours=3))
MAX_BYTES = 20 * 1024 * 1024


class SourceLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()

    def handle_starttag(self, tag, attrs):
        if tag != 'a':
            return
        href = dict(attrs).get('href', '') or ''
        from urllib.parse import urlparse
        u = urlparse(href)
        if u.scheme != 'https' or u.hostname != 'docs.google.com':
            return
        m = re.match(r'^/spreadsheets/d/([A-Za-z0-9_-]+)(?:/|$)', u.path)
        if m:
            self.ids.add(m.group(1))


def source_id(previous=FILE_ID):
    """Follow the official college link if it rotates; never fetch arbitrary links."""
    try:
        req = urllib.request.Request(OFFICIAL_URL, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=15) as response:
            body = response.read(2 * 1024 * 1024)
    except (OSError, ValueError) as error:
        print('Не удалось проверить ссылку колледжа, проверяю известную таблицу:', error)
        return previous
    parser = SourceLinks()
    parser.feed(body.decode('utf-8', errors='replace'))
    if len(parser.ids) == 1:
        return next(iter(parser.ids))
    if previous in parser.ids:
        return previous
    if parser.ids:
        raise RuntimeError('На сайте колледжа несколько новых таблиц, нельзя автоматически выбрать источник')
    print('На странице колледжа ссылка не распознана, проверяю известную таблицу')
    return previous


def try_download(file_id, dest):
    urls = [f'https://docs.google.com/spreadsheets/d/{file_id}/export?format=xlsx',
            f'https://drive.google.com/uc?export=download&id={file_id}']
    for url in urls:
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache'})
            with urllib.request.urlopen(req, timeout=25) as response:
                body = response.read(MAX_BYTES + 1)
            if len(body) > MAX_BYTES or not body.startswith(b'PK'):
                raise ValueError('Ответ не является XLSX или слишком велик')
            with open(dest, 'wb') as f:
                f.write(body)
            with zipfile.ZipFile(dest) as z:
                if 'xl/workbook.xml' not in z.namelist() or '[Content_Types].xml' not in z.namelist():
                    raise ValueError('ZIP не является таблицей Excel')
                if sum(x.file_size for x in z.infolist()) > MAX_BYTES * 20:
                    raise ValueError('Таблица слишком велика после распаковки')
                if z.testzip() is not None:
                    raise ValueError('Повреждённая таблица Excel')
            print('downloaded from', url, len(body))
            return True
        except (OSError, ValueError, zipfile.BadZipFile, RuntimeError) as error:
            print('fail', url, error)
    return False


def download(file_id, dest):
    import time
    for attempt in range(3):
        if try_download(file_id, dest):
            return
        if attempt != 2:
            time.sleep(10 * (attempt + 1))
    # Never report a previous local workbook as a successful online update.
    raise RuntimeError('Не удалось скачать актуальную таблицу колледжа после трёх попыток')


def read_json(path, default):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except FileNotFoundError:
        return default


def atomic_json(path, value):
    with tempfile.NamedTemporaryFile('w', encoding='utf-8', dir=os.path.dirname(path), delete=False) as f:
        temp = f.name
        json.dump(value, f, ensure_ascii=False, separators=(',', ':'))
    try:
        os.replace(temp, path)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


def fix_typos(groups):
    """Редкие написания с опечатками заменяем на частое правильное (Неарология -> Неврология)."""
    cnt = collections.Counter(l['s'] for g in groups.values() for v in g.values() for l in v)
    common = [s for s, n in cnt.items() if n >= 8]
    for g in groups.values():
        for v in g.values():
            for l in v:
                if cnt[l['s']] < 4 and len(l['s']) > 5:
                    m = difflib.get_close_matches(l['s'], common, n=2, cutoff=0.92)
                    if len(m) == 1 and not any(c.isdigit() for c in l['s'] + m[0]):
                        WARN.append(f"Исправлено название: {l['s']} → {m[0]}")
                        l['s'] = m[0]


def update(src, file_id, online):
    now = datetime.datetime.now(MSK)
    previous_status = read_json(os.path.join(ROOT, 'status.json'), {})
    new = parse(src)
    # A group header without a parsed date means the source may contain a new
    # schedule that would otherwise be silently replaced by stale merged data.
    missing_dates = [w for w in WARN if w.startswith('не понял дату дня')]
    if missing_dates:
        sys.exit('Не обновляю расписание: у заголовков не распознаны даты. Проверь формат таблицы: ' + '; '.join(missing_dates[:5]))
    # За последние 7 дней каждая дата должна содержать полный набор групп.
    # Иначе не публикуем частично разобранную таблицу.
    expected_groups = set(new)
    coverage = {}
    for group, group_days in new.items():
        for day in group_days:
            coverage.setdefault(day, set()).add(group)
    active_from = (now.date() - datetime.timedelta(days=7)).isoformat()
    incomplete = [day for day, seen in coverage.items()
                  if day >= active_from and seen != expected_groups]
    if incomplete:
        sys.exit('Не обновляю расписание: неполный набор групп за ' + ', '.join(sorted(incomplete)[:5]))
    total = sum(len(v) for v in new.values())
    if len(new) < 5 or total < 20:
        sys.exit(f'Подозрительно мало данных: групп {len(new)}, дней {total}. data.json не трогаю')
    old = read_json(DATA, {'groups': {}})
    missing_groups = set(old.get('groups', {})) - set(new)
    if missing_groups:
        sys.exit('В источнике пропали группы: ' + ', '.join(sorted(missing_groups)))
    # Preserve history, not future entries removed from a verified source. A large
    # backwards jump in coverage is suspicious, so keep last good data and alert.
    source_from = min(coverage)
    source_through = max(coverage)
    prior_through = previous_status.get('source_through')
    if online and prior_through and source_through < prior_through:
        raise RuntimeError(f'Источник неожиданно сократился: было до {prior_through}, стало до {source_through}')
    import copy
    groups = copy.deepcopy(old.get('groups', {}))
    for g, days in new.items():
        if online:
            for day in list(groups.get(g, {})):
                if day >= now.date().isoformat() and day not in days:
                    del groups[g][day]
        groups.setdefault(g, {}).update(days)
    fix_typos(groups)
    # предохранитель: запись, которая может сломать сайт, не пропускаем
    import re as _re
    for g, days in groups.items():
        for d, v in list(days.items()):
            ok = []
            for l in v if isinstance(v, list) else []:
                a, b = l.get('a'), l.get('b')
                good = (isinstance(a, int) and 0 <= a <= 6 and isinstance(l.get('s'), str) and l['s'].strip()
                        and (b is None or (isinstance(b, int) and a < b <= 6))
                        and (not l.get('start') or _re.fullmatch(r'\d\d:\d\d', str(l['start']))))
                if good:
                    ok.append(l)
                else:
                    sys.exit(f'Не распознана запись {g} {d}: {str(l)[:160]}')
            days[d] = ok
    # защита: если новая таблица разобралась подозрительно плохо (колледж поменял вёрстку), ничего не портим
    old_n = new_n = 0
    for g, days in new.items():
        for d, v in days.items():
            if d in old.get('groups', {}).get(g, {}):
                old_n += len(old['groups'][g][d]); new_n += len(v)
    if old_n > 50 and new_n < 0.6 * old_n:
        sys.exit(f'Разбор выглядит сломанным: пар было {old_n}, стало {new_n}. data.json не трогаю')
    same = groups == old.get('groups') and old.get('source') == 'xlsx'
    status_path = os.path.join(ROOT, 'status.json')
    # Status is assembled by safe_update. The workbook is only promoted after
    # validation; an identical export does not trigger a new Pages build.
    st = {'source_from': source_from, 'source_through': source_through,
          'source_groups': len(new), 'source_id': file_id,
          'source_mode': 'online' if online else 'manual'}
    if WARN:
        st['warn'] = list(dict.fromkeys(WARN))[:5]
        print('ВНИМАНИЕ:', *WARN, sep='\n  ')
    if not same:
        atomic_json(DATA, {'updated': now.strftime('%Y-%m-%d %H:%M'), 'source': 'xlsx', 'groups': groups})
        print('обновлено: групп', len(groups))
    else:
        print('без изменений: все группы совпадают')
    # Avoid changing the binary cache on every identical export. Do save a new
    # valid workbook when the data or verified source changes.
    cache = os.path.join(ROOT, 'cache', 'latest.xlsx')
    if online and (not same or not os.path.exists(cache) or previous_status.get('source_id') != file_id):
        os.makedirs(os.path.dirname(cache), exist_ok=True)
        temp_cache = cache + '.tmp'
        shutil.copyfile(src, temp_cache)
        os.replace(temp_cache, cache)
    # Do not let a manual import claim that the live source was verified.
    atomic_json(status_path, st if online else dict(previous_status, **st, state='error',
                warn=['Ручной импорт. Актуальность онлайн-источника не проверена.']))
    print(f'Источник: {len(new)} групп, даты {source_from} — {source_through}')


def main():
    if len(sys.argv) > 1:
        update(sys.argv[1], FILE_ID, False)
        return
    previous_status = read_json(os.path.join(ROOT, 'status.json'), {})
    file_id = source_id(previous_status.get('source_id') or FILE_ID)
    with tempfile.TemporaryDirectory(prefix='puls-') as tmp:
        src = os.path.join(tmp, 'rasp.xlsx')
        download(file_id, src)
        update(src, file_id, True)


if __name__ == '__main__':
    main()
