"""렛츠미트 디자인시스템 이행 변환 (2026-12-12).

저장소 루트에서 실행하면 3파일(index.html + src/styles/app.css +
src/App.jsx)을 변환한다. 순서: 진입 HTML 토큰 링크 → app.css 루트
매핑·특수 치환·리터럴 치환 → App.jsx 푸터 허브 링크 제거.
각 치환은 횟수를 assert로 검증하고, 마지막에 치환 횟수를 출력한다.
"""
import collections
import pathlib
import re

E = pathlib.Path('.')
counts = collections.Counter()

TOKENS_LINK = '<link rel="stylesheet" href="https://pyw31337.github.io/lets/sdk/lds-tokens.css?v=1.0.0">'
BASE_LINK = '<link rel="stylesheet" href="https://pyw31337.github.io/lets/sdk/lds-base.css?v=1.0.0">'


def exact(path, pairs, label):
    s = path.read_text()
    for old, new, want in pairs:
        got = s.count(old)
        assert got == want, f'{path}: {old!r} count {got} != {want}'
        s = s.replace(old, new)
        counts[label] += got
    path.write_text(s)


exact(E / 'index.html', [
    ('<!-- 렛츠 통합 계정·활동 SDK',
     TOKENS_LINK + '\n' + BASE_LINK + '\n'
     '<!-- 렛츠 통합 계정·활동 SDK', 1),
], 'index token links')

FS = {'12': 'fs-caption, 12',
      '13': 'fs-sm, 13',
      '14': 'fs-body, 15', '15': 'fs-body, 15',
      '16': 'fs-lg, 17', '18': 'fs-lg, 17',
      '20': 'fs-h3, 20', '21': 'fs-h3, 20',
      '22': 'fs-h2, 24', '23': 'fs-h2, 24', '24': 'fs-h2, 24',
      '25': 'fs-h2, 24', '27': 'fs-h2, 24',
      '28': 'fs-h1, 32'}
SP = {'4': 'sp-1, 4', '5': 'sp-1, 4',
      '6': 'sp-2, 8', '7': 'sp-2, 8', '8': 'sp-2, 8', '9': 'sp-2, 8',
      '10': 'sp-3, 12', '11': 'sp-3, 12', '12': 'sp-3, 12', '13': 'sp-3, 12',
      '14': 'sp-4, 16', '15': 'sp-4, 16', '16': 'sp-4, 16', '17': 'sp-4, 16',
      '18': 'sp-5, 20', '19': 'sp-5, 20', '20': 'sp-5, 20', '21': 'sp-5, 20',
      '22': 'sp-6, 24', '23': 'sp-6, 24', '24': 'sp-6, 24', '25': 'sp-6, 24',
      '26': 'sp-6, 24', '28': 'sp-6, 24',
      '29': 'sp-8, 32', '32': 'sp-8, 32', '35': 'sp-8, 32', '36': 'sp-8, 32',
      '40': 'sp-10, 40', '44': 'sp-12, 48',
      '50': 'sp-12, 48', '52': 'sp-12, 48', '64': 'sp-16, 64'}
RADIUS = {'5': 'r-sm, 6',
          '7': 'r-md, 10', '8': 'r-md, 10', '9': 'r-md, 10', '10': 'r-md, 10',
          '12': 'r-lg, 16', '14': 'r-lg, 16', '16': 'r-lg, 16',
          '17': 'r-lg, 16', '18': 'r-lg, 16',
          '99': 'r-full, 999'}
FW = {'900': '800'}


def tok(spec):
    name, val = spec.split(', ')
    return f'var(--lds-{name}, {val}px)'


def decl_sub(s, props, mapping, label):
    def repl(m):
        if 'clamp(' in m.group(2) or 'var(' in m.group(2) or 'calc(' in m.group(2):
            return m.group(0)

        def one(mm):
            v = mm.group(1)
            if v in mapping:
                counts[f'{label} {v}'] += 1
                return tok(mapping[v])
            return mm.group(0)
        return m.group(1) + re.sub(r'(?<![0-9.\-])([0-9]+(?:\.[0-9]+)?)px\b', one, m.group(2))
    return re.sub(r'((?:' + props + r')\s*:\s*)([^;}]+)', repl, s)


def literal_rules(s):
    s = decl_sub(s, r'font-size', FS, 'font-size')
    s = decl_sub(s, r'(?:margin|padding)(?:-[a-z]+)?|gap|row-gap|column-gap', SP, 'spacing')
    s = decl_sub(s, r'border-radius', RADIUS, 'radius')

    def fw(m):
        if m.group(2) in FW:
            counts[f'font-weight {m.group(2)}'] += 1
            return m.group(1) + FW[m.group(2)]
        return m.group(0)
    s = re.sub(r'(font-weight\s*:\s*)([0-9]+)\b', fw, s)
    s, n = re.subn(r'(min-height\s*:\s*)44px\b', r'\g<1>var(--lds-hit, 44px)', s)
    counts['min-height 44'] += n
    return s


p = E / 'src/styles/app.css'
exact(p, [
    ('  font-family: "Pretendard Variable", Pretendard;',
     '  font-family: var(--lds-font-sans, "Pretendard Variable", Pretendard, sans-serif);\n'
     '  /* 디자인시스템 이행: 액센트 배리에이션(한우 레드)만 토큰으로\n'
     '     덮어쓴다. 종이색·잉크·선 색은 밝은 바탕 전용이라 리터럴로\n'
     '     유지한다(다크에서 뒤집히는 토큰에 매핑하면 종이 바탕과 충돌). */\n'
     '  --lds-accent: #bf493b; --lds-accent-deep: #bb3d2f;\n'
     '  --lds-accent-soft: #fff0e8; --lds-focus: #1b73c9;', 1),
    ('.page-shell { width: min(1400px, calc(100% - 48px));',
     '.page-shell { width: min(var(--lds-page-max, 1320px),'
     ' calc(100% - var(--lds-gutter, clamp(16px, 4vw, 32px)) * 2));', 1),
    ('font-size: clamp(36px, 5vw, 61px);',
     'font-size: var(--lds-fs-display, clamp(32px, 5vw, 48px));', 1),
    ('.page-intro h1 { font-size: clamp(34px, 10vw, 49px); }',
     '.page-intro h1 { font-size: clamp(32px, 10vw, 48px); }', 1),
    ('margin-top: 64px', 'margin-top: var(--lds-sec-gap, clamp(40px, 6vw, 72px))', 3),
    ('margin-top: 51px', 'margin-top: var(--lds-sec-gap, clamp(40px, 6vw, 72px))', 1),
    ('margin-top: 52px', 'margin-top: var(--lds-sec-gap, clamp(40px, 6vw, 72px))', 2),
    ('.notification-enable { width: 100%; min-height: 43px;',
     '.notification-enable { width: 100%; min-height: var(--lds-hit, 44px);', 1),
    ('.collection-day { min-height: 43px; }',
     '.collection-day { min-height: var(--lds-hit, 44px); }', 1),
    ('color: var(--sub2, #5F5F58);', 'color: var(--lds-muted, #64748b);', 1),
    ('.lds-i:hover, .lds-i.open { color: var(--ink, #0D0D0D); }',
     '.lds-i:hover, .lds-i.open { color: var(--lds-ink, #0f172a); }', 1),
], 'app root/special')
p.write_text(literal_rules(p.read_text()))

exact(E / 'src/App.jsx', [
    ('<div className="footer-links"><a href="https://pyw31337.github.io/lets/">렛츠 허브로 돌아가기</a>',
     '<div className="footer-links">', 1),
], 'hub link removal')

for k in sorted(counts):
    print(k, counts[k])
print('total', sum(counts.values()))
