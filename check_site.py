"""Check that all pages are reachable and every local URL resolves."""
from collections import deque
from html.parser import HTMLParser
from pathlib import Path
import re
from urllib.parse import unquote, urlsplit

root = Path(__file__).resolve().parent

class Page(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.ids, self.urls = set(), []
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key == 'id':
                assert value not in self.ids, f'duplicate id: {value}'
                self.ids.add(value)
            if key in ('href', 'src', 'poster', 'data-poster') and value:
                self.urls.append(value)

pages = {p.name: Page(p.read_text()) for p in root.glob('*.html')}
# The display test is a legacy bookmark, not a destination in the directory.
assert not any(urlsplit(url).path.lstrip('/') == 'display.html' for p in pages.values() for url in p.urls)
queue, seen, remotes = deque(['index.html', '404.html', 'display.html']), set(), set()
checks = 0
while queue:
    name = queue.popleft()
    if name in seen:
        continue
    seen.add(name)
    for url in pages[name].urls:
        part = urlsplit(url)
        if part.scheme == 'mailto':
            assert part.path == 'midulanmathi@gmail.com', url
            continue
        if part.netloc in {'www.linkedin.com', 'www.instagram.com'}:
            assert part.scheme == 'https' and part.path in {'/in/midulan/', '/0x6.mm/'}, url
            continue
        if part.scheme or part.netloc:
            assert part.scheme == 'https' and (part.netloc == 'github.com' or url == 'https://www.eng.mcmaster.ca/ece/degree-options/electrical-and-biomedical-engineering/'), url
            remotes.add(url)
            continue
        target = ('index.html' if part.path == '/' else unquote(part.path).lstrip('/')) or name
        assert (root / target).resolve().is_relative_to(root), (name, url)
        assert (root / target).is_file(), (name, url)
        if target in pages:
            assert not part.fragment or unquote(part.fragment) in pages[target].ids, (name, url)
            queue.append(target)
        checks += 1
assert seen == set(pages), f'unreachable: {set(pages) - seen}'
for css in root.glob('*.css'):
    for asset in re.findall(r'url\(["\']?([^\s"\')]+)', css.read_text()):
        path = (root / unquote(urlsplit(asset).path)).resolve()
        assert path.is_relative_to(root) and path.is_file(), (css.name, asset)
        checks += 1
print(f'{len(seen)} reachable pages; {checks} local URL checks; {len(remotes)} unique external links to verify')
if '--external' in __import__('sys').argv:
    import subprocess
    for url in sorted(remotes):
        subprocess.run(['curl', '-fsSL', '--max-time', '12', '-o', '/dev/null', url], check=True)
    print('Checked external links resolved')
