"""Exercise section previews, precise navigation and completion in isolated pages."""
from pathlib import Path
import json
import os
import subprocess
import sys

from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page, saved, search_go, wait_saved
from editor_helpers import fill_markdown
from dual_pane import open_right, replace_body

ROOT = Path(__file__).resolve().parents[1]
TARGET = '# 总览\n\n' + '\n\n'.join('前言内容。' * 15 for _ in range(40)) + '''

## 目标小节

第一处标记。

### 子小节

子小节内容与公式 $x^2$。

''' + '\n\n'.join('第一节正文。' * 15 for _ in range(20)) + '''

## 目标小节

第二处标记。

''' + '\n\n'.join('第二节正文。' * 15 for _ in range(20)) + '\n\n## 后记\n\n不应出现在预览的后记。'
SOURCE = '''[[macro_0#目标小节|跳到目标]]

[[macro_0#目标小节~2|跳到第二处]]

[[macro_0#不存在|失效的小节]]

[[C#|含井号的整页]]
'''


def fixture_memory():
    result = subprocess.run([
        'node', '--input-type=module', '-e',
        "import {initial} from './src/seed.js'; process.stdout.write(JSON.stringify(initial));",
    ], cwd=ROOT, capture_output=True, text=True, check=True)
    nodes = json.loads(result.stdout)
    nodes['macro_0']['title'] = '小节引用目标'
    nodes['macro_0']['body'] = TARGET.replace('\n', '\r\n')
    nodes['risk_section']['body'] = SOURCE
    nodes['hash_title'] = {**nodes['risk_section'], 'id': 'hash_title', 'title': 'C#', 'body': '## 原有标题\n\n整页正文'}
    return {KEY: json.dumps({
        'format': 'zhiyan-prototype-v1', 'nodes': nodes,
        'fav': [], 'customAttrs': [], 'dark': False,
        'session': {'current': 'risk_section', 'openTabs': ['risk_section'], 'homeVisible': False},
    }, ensure_ascii=False)}


def assert_located(page, pane, text):
    selector = '#scroll' if pane == '#page' else pane
    page.wait_for_function('''([pane, scroll, text]) => {
      const heading = [...document.querySelectorAll(pane + ' .doc h2')].find(element => element.textContent.trim() === text && element === document.activeElement);
      const container = document.querySelector(scroll);
      return heading && container.scrollTop > 500 && heading.getBoundingClientRect().top >= container.getBoundingClientRect().top - 2;
    }''', arg=[pane, selector, text])


def main():
    preview = Path(sys.argv[1]).resolve()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, preview, fixture_memory())
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        hash_link = page.get_by_role('button', name='含井号的整页', exact=True)
        assert hash_link.get_attribute('data-knowledge-id') == 'hash_title'
        assert hash_link.get_attribute('data-knowledge-section') is None
        first = page.locator('#page').get_by_role('button', name='跳到目标', exact=True)
        first.hover()
        card = page.get_by_role('dialog', name='小节概要')
        card.wait_for()
        assert '第一处标记' in card.inner_text()
        assert '子小节内容' in card.inner_text()
        assert card.locator('.katex').count() == 1
        assert '第二处标记' not in card.inner_text()
        assert '前言内容' not in card.inner_text()
        card.get_by_role('button', name='打开小节', exact=True).click()
        assert_located(page, '#page', '目标小节')

        search_go(page, '风险因素', 'risk_section')
        page.get_by_role('button', name='跳到第二处', exact=True).click()
        assert_located(page, '#page', '目标小节')
        assert page.locator('#page .doc h2').nth(1).evaluate('element => element === document.activeElement')

        search_go(page, '风险因素', 'risk_section')
        page.get_by_role('button', name='失效的小节', exact=True).hover()
        card.wait_for()
        assert '已被改名或删除' in card.inner_text()
        assert '前言内容' not in card.inner_text()
        card.get_by_role('button', name='打开小节', exact=True).click()
        page.get_by_text('未找到小节：不存在，它可能已被改名或删除。', exact=True).wait_for()

        search_go(page, '风险因素', 'risk_section')
        page.locator('#page [data-action="edit"]').first.click()
        page.locator('[data-action="editorMode:source"]').click()
        fill_markdown(page, '')
        page.keyboard.type('[[小节引用目标')
        tooltip = page.locator('.cm-tooltip-autocomplete')
        tooltip.wait_for()
        page.keyboard.press('Enter')
        page.keyboard.type('#')
        page.get_by_role('option', name='目标小节', exact=False).first.wait_for()
        assert '[[macro_0#]]' in page.locator('#page .cm-content').inner_text()
        page.keyboard.insert_text('目标小节')
        page.get_by_role('option', name='目标小节', exact=False).last.wait_for()
        page.keyboard.press('ArrowDown')
        page.keyboard.press('Enter')
        assert page.locator('#page .cm-content').inner_text() == '[[macro_0#目标小节~2]]'
        page.keyboard.press('Meta+z')
        assert '~2' not in page.locator('#page .cm-content').inner_text()
        page.keyboard.press('Meta+Shift+z')
        assert '~2' in page.locator('#page .cm-content').inner_text()
        wait_saved(page)

        self_source = '[[risk_section#本页小节|本页]]\n\n' + '\n\n'.join('前文。' * 20 for _ in range(30)) + '\n\n## 本页小节\n\n本页正文。'
        fill_markdown(page, self_source)
        page.locator('[data-action="editorMode:live"]').click()
        content = page.locator('#page .cm-content')
        content.press('Meta+Home')
        content.press('ArrowDown')
        self_link = page.locator('#page .md-knowledge-link[data-knowledge-section="本页小节"]')
        self_link.wait_for()
        page.evaluate('window.originalEditor = document.querySelector("#page .cm-editor")')
        self_link.click()
        assert page.locator('#page .cm-editor').count() == 1
        content.press('ArrowDown')
        self_link.click(modifiers=['Meta'])
        page.keyboard.insert_text('定位')
        page.wait_for_function(f'JSON.parse(memory[{json.dumps(KEY)}]).nodes.risk_section.body.includes("定位## 本页小节")')
        assert page.evaluate('originalEditor === document.querySelector("#page .cm-editor")')
        page.keyboard.press('Meta+z')
        page.locator('#page [data-action="cancelEdit"]').click()

        # 右栏引用留在右栏，主栏页面和位置保持独立。
        open_right(page, '风险因素', 'risk_section')
        page.locator('#sidePane [data-action="side:edit"]').click()
        page.locator('#sidePane [data-action="side:mode:source"]').click()
        replace_body(page, '#sidePane', SOURCE)
        page.locator('#sidePane [data-action="side:read"]').click()
        page.locator('#sidePane').get_by_role('button', name='跳到第二处', exact=True).click()
        assert_located(page, '#sidePane', '目标小节')
        assert saved(page)['session']['current'] == 'risk_section'
        assert page.locator('#sidePane .side-title').inner_text() == '小节引用目标'
        page.screenshot(path=str(preview.with_name('section-links.png')))
        assert not errors, errors
        browser.close()


if __name__ == '__main__':
    main()
