"""Verify autosave, reading, references and session recovery using isolated preview data."""
from pathlib import Path
import json
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown

KEY = 'zhiyan-workspace-development-v1'


def load_page(browser, preview, memory=None, resume=True):
    page = browser.new_page(viewport={'width': 1380, 'height': 900})
    page.set_default_timeout(7000)
    serialized = json.dumps(memory or {}, ensure_ascii=False).replace('<', r'\u003c')
    injected = '''<script>
      const memory = MEMORY;
      window.failWrites = false;
      Object.defineProperty(window, 'localStorage', {value: {
        getItem: key => memory[key] ?? null,
        setItem: (key, value) => {
          if (window.failWrites) throw new Error('模拟写入失败');
          memory[key] = value;
        }
      }});
    </script>'''.replace('MEMORY', serialized)
    page.set_content(preview.read_text().replace('<script>', injected + '<script>', 1))
    page.locator('#homeScreen h1:visible, #page .page-head h1:visible, #page .editor-toolbar:visible, #page .company-heading h1:visible, #page .reading-toolbar:visible').first.wait_for()
    if memory and resume:
        session = json.loads(memory[KEY]).get('session', {})
        if session.get('homeVisible') is not True and session.get('current') != 'home':
            page.locator('#homeScreen [data-action="resumeWorkspace"]').click()
    return page


def saved(page):
    return page.evaluate(f"JSON.parse(memory['{KEY}'])")


def wait_saved(page):
    page.wait_for_function("document.querySelector('#statusbar').textContent.includes('已保存')")


def search_go(page, query, identifier):
    page.locator('#titlebar [data-action="search"]').click()
    page.fill('#globalSearch', query)
    page.locator(f'[data-action="searchGo:{identifier}"]').click()
    page.wait_for_function("!document.querySelector('#globalSearch')")


def open_company_list(page, industry='all'):
    page.locator('[data-action="module:companies"]:visible').click()
    if industry != 'all':
        if not page.locator('#tree').is_visible():
            page.locator('[data-action="toggleTree"]').click()
        page.locator('#treeQuery').fill(saved(page)['nodes'][industry]['title'])
        page.locator(f'#tree [data-action="companyFolder:{industry}"]').click()
    elif page.locator('#page [data-action="industryList:all"]').count() == 0:
        page.locator('#page .crumb [data-action="companyFolder:root"]').click()
    page.locator(f'#page [data-action="industryList:{industry}"]').click()


def set_tab_limit(page, limit):
    page.locator('[data-action="module:settings"]:visible').click()
    page.locator('#tabLimit').fill(str(limit))
    page.locator('#tabLimit').press('Tab')
    page.wait_for_function(f"JSON.parse(memory['{KEY}']).tabLimit === {limit}")
    page.keyboard.press('Meta+w')


def main():
    preview = Path(sys.argv[1]).resolve()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, preview)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        search_go(page, '半导体设备', 'equipment')
        page.locator('#page [data-action="edit"]').first.click()
        baseline_history = len(saved(page)['nodes']['equipment']['history'])
        fill_markdown(page, '第一段自动保存')
        page.wait_for_function(f"JSON.parse(memory['{KEY}']).nodes.equipment.body === '第一段自动保存'")
        fill_markdown(page, '第二段自动保存')
        page.wait_for_function(f"JSON.parse(memory['{KEY}']).nodes.equipment.body === '第二段自动保存'")
        assert len(saved(page)['nodes']['equipment']['history']) == baseline_history + 1
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, memory)
        assert '第二段自动保存' in restored.locator('.cm-content').inner_text()
        assert restored.locator('#page .editor-title').inner_text() == '半导体设备'
        restored.close()
        page.locator('[data-action="module:settings"]:visible').click()
        page.get_by_role('heading', name='设置与数据管理').wait_for()
        assert page.locator('#modalRoot').inner_text() == ''
        assert saved(page)['session']['current'] == 'settings'
        page.locator('#titlebar [data-action="toggleTree"]').click()
        wait_saved(page)
        page.wait_for_function(f"JSON.parse(memory['{KEY}']).session.treeHidden")
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, memory)
        assert restored.locator('#page .page-head h1').inner_text() == '设置与数据管理'
        assert not restored.locator('#tree').is_visible()
        restored.close()

        search_go(page, '半导体设备', 'equipment')
        page.locator('#page [data-action="edit"]').first.click()
        markdown = '#### 四级标题\n\n[资料](https://example.com)\n\n- [x] 已完成\n\n[[c600036]]\n\n|甲|乙|\n|--|--|\n|一|二|'
        fill_markdown(page, markdown)
        page.locator('[data-action="saveEdit"]').click()
        wait_saved(page)
        assert saved(page)['nodes']['equipment']['body'] == markdown
        page.locator('[data-action="cancelEdit"]').click()
        page.locator('#page .doc h4').wait_for()
        assert page.locator('#page .doc h4').inner_text() == '四级标题'
        assert page.locator('#page .doc a[data-external-link]').get_attribute('href') == 'https://example.com/'
        assert page.locator('#page .doc input[type="checkbox"]').is_checked()
        assert page.locator('#page .doc table tbody tr').count() == 1
        assert page.locator('#page .doc [data-action="go:c600036"]').count() == 1

        page.locator('#page [data-action="edit"]').first.click()
        page.evaluate('window.failWrites = true')
        fill_markdown(page, '失败后仍能重试的正文')
        page.locator('[data-action="retrySave"]').wait_for()
        assert saved(page)['nodes']['equipment']['body'] == markdown
        assert '失败后仍能重试的正文' in page.locator('.cm-content').inner_text()
        page.evaluate('window.failWrites = false')
        page.locator('[data-action="retrySave"]').click()
        page.wait_for_function(f"JSON.parse(memory['{KEY}']).nodes.equipment.body === '失败后仍能重试的正文'")
        fill_markdown(page, '审查独特词：现金流改善。\n\n[[c600036]]')
        page.locator('[data-action="cancelEdit"]').click()
        wait_saved(page)
        page.locator('#titlebar [data-action="search"]').click()
        page.fill('#globalSearch', '审查独特词')
        assert '现金流改善' in page.locator('#searchHits').inner_text()
        page.locator('[data-action="searchGo:equipment"]').click()
        assert page.locator('#page .doc mark').first.inner_text() == '审查独特词'
        page.locator('#page .doc [data-action="go:c600036"]').click()
        page.locator('#page [data-action="sub:relations"]').click()
        assert page.locator('#page [data-action="go:equipment"]').count() == 1
        assert '引用了本页' in page.locator('#page').inner_text()
        page.locator('[data-action="module:library"]:visible').click()
        page.locator('#page [data-action="manageLibrary"]').click()
        page.locator('[data-module-visible="macro"]').uncheck()
        page.locator('#modalRoot [data-action="closeModal"]').first.click()
        assert page.locator('#tree [data-action="go:macro"]').count() == 0
        assert 'macro' in saved(page)['archivedModules']
        search_go(page, '产品分类与技术路线', 'products_section')
        page.locator('#page [data-action="pageMenu"]').click()
        page.locator('[data-action="deletePage"]').click()
        page.locator('[data-action="confirmAction"]').click()
        page.wait_for_function(f"JSON.parse(memory['{KEY}']).nodes.products_section.deleted === true")
        page.locator('[data-action="module:settings"]:visible').click()
        page.locator('[data-action="go:trash"]').click()
        page.locator('[data-action="undelete:products_section"]').click()
        page.wait_for_function(f"!JSON.parse(memory['{KEY}']).nodes.products_section.deleted")
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        workspace = json.loads(memory[KEY])
        for ordinal in range(60):
            company = json.loads(json.dumps(workspace['nodes']['c002371']))
            identifier = f'virtual_{ordinal}'
            company.update(id=identifier, title=f'虚拟测试公司{ordinal:03}', code=f'{900000+ordinal:06}', body='', history=[], relations=[], masterSource='虚拟测试')
            workspace['nodes'][identifier] = company
        memory[KEY] = json.dumps(workspace, ensure_ascii=False)
        catalog = load_page(browser, preview, memory)
        open_company_list(catalog)
        catalog.locator('#stockSearch').fill('虚拟测试')
        assert catalog.locator('[data-company-row]').count() == 50
        catalog.locator('[data-action="stockPage:next"]').click()
        assert catalog.locator('[data-company-row]').count() == 10
        assert '2 / 2' in catalog.locator('#stockResults').inner_text()
        catalog.close()
        assert not errors, errors
        browser.close()
    print('PASS: autosave, consolidated history, recovered editor, navigation, session, reading and failed-write retry')


if __name__ == '__main__':
    main()
