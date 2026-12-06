"""Bundle the real workspace modules into an isolated browser preview."""
from pathlib import Path
import base64
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def formula_styles():
    katex_directory = ROOT / 'node_modules/katex/dist'
    katex_styles = (katex_directory / 'katex.css').read_text()

    def embed_font(match):
        font = katex_directory / match[1]
        mime_type = {'woff2': 'font/woff2', 'woff': 'font/woff', 'ttf': 'font/ttf'}[font.suffix[1:]]
        encoded = base64.b64encode(font.read_bytes()).decode('ascii')
        return f'url(data:{mime_type};base64,{encoded})'

    katex_styles = re.sub(r'url\((fonts/[^)]+)\)', embed_font, katex_styles)
    return katex_styles


def main():
    result = subprocess.run([
        str(ROOT / 'node_modules/.bin/esbuild'),
        'src/preview.js',
        '--bundle', '--format=iife', '--target=safari15', '--log-level=error',
    ], cwd=ROOT, capture_output=True, text=True, check=True)
    javascript = result.stdout.replace('</script', '<\\/script')
    styles = formula_styles() + '\n' + '\n'.join((ROOT / filename).read_text() for filename in [
        'src/styles.css', 'src/editor/editor.css', 'src/editor/code.css', 'src/editor/math.css', 'src/theme.css', 'src/workspace/panes.css', 'src/workspace/dictionary.css', 'src/workspace/discovery.css',
    ])
    html = (
        '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '<title>知研 · 预览</title><style>' + styles + '</style></head>'
        '<body><div id="root"></div><script>\n' + javascript + '\n</script></body></html>'
    )
    output = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'preview.html'
    output.write_text(html)
    print(output)


if __name__ == '__main__':
    main()
