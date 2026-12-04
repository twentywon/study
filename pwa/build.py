#!/usr/bin/env python3
"""artifact/study.html(claude.ai 아티팩트)을 태블릿 앱 bookshelf/index.html로 바꾼다.
study.html을 고친 뒤 이 스크립트를 돌리고 푸시하면, 태블릿 앱에도 반영된다.
  python3 pwa/build.py"""
import pathlib, re, datetime
ROOT = pathlib.Path(__file__).resolve().parent.parent
src = (ROOT / 'artifact' / 'study.html').read_text(encoding='utf-8')
shim = (ROOT / 'pwa' / 'shim.js').read_text(encoding='utf-8')
# 그림·PDF 주소: 아티팩트는 '/_blob/<id>'(사이트 맨 위), 앱은 서비스 워커가 맡는 '_blob/<id>'(앱 폴더 안)
body = src.replace('/_blob/', '_blob/')
assert '/_blob/' not in body
ver = datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
head = f'''<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#2b4a3b">
<meta name="app-build" content="{ver}">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="icon-192.png">
<style>[hidden]{{display:none!important}}body{{margin:0;background:#f2f3ee}}@media (prefers-color-scheme:dark){{body{{background:#151917}}}}</style>
<script>
{shim}
</script>
</head>
<body>
'''
out = head + body + '\n</body>\n</html>\n'
(ROOT / 'bookshelf' / 'index.html').write_text(out, encoding='utf-8')
print('bookshelf/index.html', len(out), 'bytes, build', ver)
