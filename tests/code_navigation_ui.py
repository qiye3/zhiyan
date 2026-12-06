"""Check cursor movement after live Markdown widgets in isolated scrollable editors."""
from pathlib import Path
import argparse
import os
import subprocess

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ENTRY = '''
import { mountMarkdownEditor } from './src/editor/markdown-editor.js';
import { EditorView } from '@codemirror/view';
const controllers = [];
window.mountFixture = (markdown, mode) => {
  controllers.splice(0).forEach(editor => editor.destroy());
  window.views = [];
  for (const container of document.querySelectorAll('.markdown-editor')) {
    controllers.push(mountMarkdownEditor(container, {
      markdown, mode, onChange: () => {}, getLinkNodes: () => ({}), resolveLink: () => null,
      onOpenLink: () => {}, onEditorError: error => { throw error; }, openFlowchart: () => {},
    }));
    window.views.push(EditorView.findFromDOM(container.querySelector('.cm-editor')));
  }
};
'''
PARAGRAPH = '这里是一段足够长的正文，用来检查滚动后的编辑位置。' * 18
WIDGETS = {
    'math': '$$\nx^2 + y^2 = z^2\n$$',
    'table': '| 项目 | 数值 |\n| --- | --- |\n| 第一项 | 1 |\n| 第二项 | 2 |',
    'flowchart': '```zhiyan-flowchart\n{"version":1,"nodes":[{"id":"a","label":"开始","x":0,"y":0,"shape":"process"}],"edges":[]}\n```',
}
CODE = '''```python
row_one = np.array([1, 2])
row_two = pd.DataFrame(row_one)
row_three = torch.tensor(row_one)
row_four = row_three.sum()
row_wrapped = "WRAPPED"
```'''.replace('WRAPPED', 'abcdefghij ' * 45)


def source_for(widgets):
    sections = ['## 开始', PARAGRAPH, PARAGRAPH]
    for widget in widgets:
        sections.extend([WIDGETS[widget], PARAGRAPH])
    return '\n\n'.join([*sections, CODE, '代码块后的正文。'])


def cursor_at(page, pane, marker, column=3):
    page.evaluate('''([pane, marker, column]) => {
      const view = views[pane];
      const position = view.state.doc.toString().indexOf(marker) + column;
      view.dispatch({ selection: { anchor: position }, scrollIntoView: true });
      view.focus();
    }''', [pane, marker, column])
    page.wait_for_timeout(150)
    return selection(page, pane)


def selection(page, pane):
    return page.evaluate('''pane => {
      const view = views[pane];
      const range = view.state.selection.main;
      const line = view.state.doc.lineAt(range.head);
      return { head: range.head, anchor: range.anchor, line: line.number, column: range.head - line.from };
    }''', pane)


def check_navigation(page, pane):
    original = cursor_at(page, pane, 'row_three')
    page.keyboard.press('ArrowUp')
    moved = selection(page, pane)
    assert moved['line'] == original['line'] - 1, (original, moved)
    assert moved['column'] == original['column'], (original, moved)
    page.keyboard.press('ArrowDown')
    assert selection(page, pane)['head'] == original['head']
    page.keyboard.press('Shift+ArrowUp')
    extended = selection(page, pane)
    assert extended['anchor'] == original['anchor']
    assert extended['line'] == original['line'] - 1, extended

    first = cursor_at(page, pane, 'row_one', 0)
    page.keyboard.press('ArrowUp')
    assert selection(page, pane)['line'] == first['line'] - 1
    page.keyboard.press('ArrowUp')
    assert selection(page, pane)['line'] == first['line'] - 2

    wrapped = cursor_at(page, pane, 'row_wrapped', 250)
    page.keyboard.press('ArrowUp')
    moved = selection(page, pane)
    assert moved['line'] == wrapped['line'] and moved['head'] < wrapped['head'], (wrapped, moved)

    source = page.evaluate('pane => views[pane].state.doc.toString()', pane)
    page.keyboard.press('ArrowDown')
    assert page.evaluate('pane => views[pane].state.doc.toString()', pane) == source


def main():
    arguments = argparse.ArgumentParser()
    arguments.add_argument('--webkit', action='store_true')
    options = arguments.parse_args()
    javascript = subprocess.run([
        str(ROOT / 'node_modules/.bin/esbuild'), '--bundle', '--format=iife', '--target=safari15', '--log-level=error',
    ], cwd=ROOT, input=ENTRY, text=True, capture_output=True, check=True).stdout
    styles = (ROOT / 'node_modules/katex/dist/katex.css').read_text()
    styles += '\n' + '\n'.join((ROOT / filename).read_text() for filename in [
        'src/styles.css', 'src/editor/editor.css', 'src/editor/code.css', 'src/editor/math.css', 'src/theme.css',
    ])
    styles += '\n.fixture { display:grid; grid-template-columns:1fr 1fr; gap:20px; padding:10px; } .fixture-pane { height:700px; overflow:auto; }'
    with sync_playwright() as playwright:
        if options.webkit:
            browser = playwright.webkit.launch(headless=True)
        else:
            browser = playwright.chromium.launch(
                executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
                headless=True,
            )
        page = browser.new_page(viewport={'width': 1250, 'height': 800})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_content('<style>' + styles + '</style><div class="fixture">'
                         '<div class="fixture-pane"><div class="markdown-editor"></div></div>'
                         '<div class="fixture-pane"><div class="markdown-editor"></div></div></div>')
        page.add_script_tag(content=javascript)
        for widgets in [['math'], ['table'], ['flowchart'], ['math', 'table', 'flowchart']]:
            page.evaluate('source => mountFixture(source, "live")', source_for(widgets))
            page.wait_for_timeout(200)
            check_navigation(page, 0)
        check_navigation(page, 1)
        page.evaluate('source => mountFixture(source, "source")', source_for(['math', 'table']))
        page.wait_for_timeout(200)
        check_navigation(page, 0)
        assert not errors, errors
        browser.close()
    print('Code cursor movement, selections, wrapping and boundary exit verified after preview widgets.')


if __name__ == '__main__':
    main()
