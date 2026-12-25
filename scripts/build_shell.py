"""Inline the matching theme, seasonal UI and release code in one atomic app shell."""
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
INDEX = ROOT / 'index.html'
ASSETS = [('holiday.css','style'),('theme.css','style'),('theme.js','script'),('holiday.js','script'),('release.js','script')]

def render(text):
    for name, tag in ASSETS:
        asset = (ROOT / name).read_text().rstrip()
        marker = f'<!-- INLINE:{name} -->'
        end = f'<!-- END:{name} -->'
        wrapped = f'{marker}\n<{tag}>\n{asset}\n</{tag}>\n{end}'
        if marker in text:
            pattern = re.escape(marker) + r'.*?' + re.escape(end)
            text = re.sub(pattern, lambda _: wrapped,text,flags=re.S)
        elif name == 'release.js':
            text = text.replace('<!-- RELEASE_RUNTIME -->',wrapped,1)
        elif tag == 'style':
            text = text.replace(f'<link rel="stylesheet" href="{name}">',wrapped,1)
        else:
            text = text.replace(f'<script src="{name}"></script>',wrapped,1)
        if marker not in text: raise RuntimeError(f'Missing shell marker {name}')
    return text

def main():
    original = INDEX.read_text()
    result = render(original)
    if '--check' in sys.argv:
        if result != original: raise SystemExit('Run python scripts/build_shell.py before deployment')
    else:
        INDEX.write_text(result)

if __name__ == '__main__':
    main()
