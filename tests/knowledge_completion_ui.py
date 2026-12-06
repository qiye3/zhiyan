"""Exercise page/term completion in both editing modes and the right pane."""
from pathlib import Path
import json
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import KEY, load_page, saved, search_go, wait_saved
from dual_pane import open_right, replace_body


def main():
    preview = Path(sys.argv[1]).resolve()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        setup = load_page(browser, preview)
        data = saved(setup)
        data['nodes']['completion_term'] = {
            'id': 'completion_term', 'title': '补全测试词条', 'type': 'article', 'parent': None,
            'body': '词条释义', 'status': '初步研究', 'tags': [], 'relations': [], 'history': [],
            'props': {'term_entry': '1', 'term_aliases': 'QAlpha', 'term_definition': '测试简释', 'term_domain': '测试'},
        }
        setup.close()
        page = load_page(browser, preview, {KEY: json.dumps(data, ensure_ascii=False)})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        search_go(page, '风险因素', 'risk_section')
        page.locator('#page [data-action="edit"]').first.click()
        content = page.locator('#page .cm-content')
        tooltip = page.locator('.cm-tooltip-autocomplete')
        fill_markdown(page, '')
        page.keyboard.type('[[')
        tooltip.wait_for()
        page.keyboard.insert_text('半导体')
        page.get_by_role('option', name='半导体', exact=False).first.wait_for()
        page.keyboard.press('ArrowDown')
        page.keyboard.press('ArrowUp')
        selected_title = tooltip.locator('[aria-selected=true] .cm-completionLabel').inner_text()
        selected_id = next(node['id'] for node in data['nodes'].values() if node['title'] == selected_title)
        page.keyboard.press('Enter')
        tooltip.wait_for(state='hidden')
        page.keyboard.type(' ')
        wait_saved(page)
        assert saved(page)['nodes']['risk_section']['body'] == '[[' + selected_id + ']] '
        content.press('Meta+z')
        content.press('Meta+z')
        assert selected_id not in content.inner_text()
        content.press('Meta+Shift+z')
        assert selected_id in content.inner_text()
        page.locator('[data-action="editorMode:source"]').click()
        fill_markdown(page, '')
        page.keyboard.type('[[')
        tooltip.wait_for()
        input_session = page.context.new_cdp_session(page)
        input_session.send('Input.imeSetComposition', {'text': 'Q', 'selectionStart': 1, 'selectionEnd': 1})
        content.evaluate('''element => element.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Enter', code: 'Enter', keyCode: 229, isComposing: true, bubbles: true,
        }))''')
        assert 'completion_term' not in content.inner_text()
        input_session.send('Input.insertText', {'text': 'QAlpha'})
        page.get_by_role('option', name='补全测试词条', exact=False).wait_for()
        assert '词条' in tooltip.inner_text()
        assert '补全测试词条' in tooltip.inner_text()
        page.keyboard.press('Enter')
        assert content.inner_text() == '[[completion_term]]', repr(content.inner_text())
        page.keyboard.type(' ')
        wait_saved(page)
        page.locator('[data-action="cancelEdit"]').click()
        page.locator('[data-knowledge-id="completion_term"]').wait_for()
        page.locator('[data-knowledge-id="completion_term"]').click()
        page.get_by_role('heading', name='补全测试词条', exact=True).wait_for()
        search_go(page, '风险因素', 'risk_section')
        page.locator('#page [data-action="edit"]').first.click()
        fill_markdown(page, '')
        page.keyboard.type('[[QAlpha')
        tooltip.wait_for()
        page.keyboard.press('Escape')
        tooltip.wait_for(state='hidden')
        assert content.inner_text().startswith('[[QAlpha')
        page.locator('[data-action="cancelEdit"]').click()
        open_right(page, '招商银行', 'c600036')
        page.locator('#sidePane [data-action="side:edit"]').click()
        replace_body(page, '#sidePane', '')
        page.keyboard.type('[[QAlpha')
        tooltip.wait_for()
        page.keyboard.press('Enter')
        page.keyboard.type(' ')
        wait_saved(page)
        assert saved(page)['nodes']['c600036']['body'] == '[[completion_term]] '
        assert not errors, errors
        browser.close()
    print('Page and term completion, keyboard navigation, undo, links and right-pane editing verified')


if __name__ == '__main__':
    main()
