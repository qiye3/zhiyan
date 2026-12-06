"""Exercise daily home, independent color collections and keyboard formula input."""
from copy import deepcopy
from pathlib import Path
import json
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import KEY, load_page, saved, search_go, wait_saved


def prepare_memory(browser, preview):
    setup = load_page(browser, preview)
    wait_saved(setup)
    workspace = saved(setup)
    term = deepcopy(workspace['nodes']['risk_section'])
    term.update(id='term_example', title='原子层沉积', parent=None, body='', props={
        'term_entry': '1', 'term_aliases': 'ALD', 'term_definition': '逐层沉积薄膜的技术。', 'term_domain': '半导体',
    })
    workspace['nodes'][term['id']] = term
    workspace['fav'] = ['risk_section']
    workspace['session'].update(current='risk_section', openTabs=['risk_section'], homeVisible=False,
                                editing={'id': 'risk_section', 'mode': 'source'}, treeHidden=False)
    setup.close()
    return {KEY: json.dumps(workspace, ensure_ascii=False)}


def check_home(page):
    assert page.locator('#homeScreen').is_visible()
    assert not page.locator('.main').is_visible()
    assert page.locator('.discovery-card').count() == 3
    assert '原子层沉积' in page.locator('.discovery-term').inner_text()
    first = page.locator('.discovery-card').evaluate_all('cards => cards.map(card => card.dataset.nodeId)')
    page.evaluate('window.restoredEditor = document.querySelector(".cm-content")')
    page.locator('#homeScreen [data-action="resumeWorkspace"]').click()
    assert page.locator('.cm-content').is_visible()
    page.locator('#titlebar [data-action="showHome"]').click()
    assert page.locator('.discovery-card').evaluate_all('cards => cards.map(card => card.dataset.nodeId)') == first
    page.locator('#titlebar .brand[data-action="resumeWorkspace"]').click()
    assert page.evaluate('window.restoredEditor === document.querySelector(".cm-content")')
    page.locator('[data-action="cancelEdit"]').click()
    page.locator('#titlebar [data-action="showHome"]').click()
    page.locator('[data-action="refreshDiscovery"]').click()
    second = page.locator('.discovery-card').evaluate_all('cards => cards.map(card => card.dataset.nodeId)')
    assert set(second) != set(first)
    page.screenshot(path='/private/tmp/zhiyan-daily-home.png')


def check_collections(page):
    original = saved(page)['nodes']['equipment']['body']
    search_go(page, '半导体设备', 'equipment')
    page.locator('#page [data-action="pageMenu"]').click()
    page.locator('[data-action="collection:assign:equipment"]').click()
    page.locator('[data-category-option="color_red"]').check()
    page.locator('[data-category-option="color_blue"]').check()
    page.locator('[data-action="collection:apply"]').click()
    assert page.locator('[data-tab-id="equipment"] .category-dot').count() == 2
    assert page.locator('#tree [data-node-id="equipment"] .category-dot').count() == 2
    page.locator('#nav [data-action="module:favorites"]').click()
    assert '收藏与分类' in page.locator('#tree').inner_text()
    page.locator('[data-action="collection:view:color_red"]').click()
    assert page.locator('#page [data-action="go:equipment"]').count() == 1
    assert 'equipment' not in saved(page)['fav']
    page.locator('[data-action="collection:view:favorites"]').click()
    assert page.locator('#page [data-action="go:equipment"]').count() == 0
    page.locator('[data-collection-select="risk_section"]').check()
    page.locator('[data-action="collection:assignSelection"]').click()
    page.locator('[data-category-option="color_red"]').check()
    page.locator('[data-action="collection:apply"]').click()
    page.locator('[data-action="collection:view:color_red"]').click()
    assert page.locator('#page .collection-row').count() == 2
    for checkbox in page.locator('[data-collection-select]').all():
        checkbox.check()
    page.locator('[data-action="collection:assignSelection"]').click()
    assert page.locator('[data-category-option="color_blue"]').evaluate('element => element.indeterminate')
    page.locator('[data-category-option="color_blue"]').check()
    page.locator('[data-action="collection:apply"]').click()
    assert saved(page)['pageCategories']['risk_section'] == ['color_red', 'color_blue']
    page.locator('[data-action="collection:edit:color_red"]').click()
    page.locator('#categoryName').fill('重点观察')
    page.locator('#categoryColor').fill('#f04b55')
    page.evaluate('window.failWrites = true')
    page.locator('[data-action="collection:save"]').click()
    page.locator('#statusbar [data-action="retrySave"]').wait_for()
    assert saved(page)['colorCategories'][0]['name'] == '重点研究'
    assert page.locator('#categoryName').input_value() == '重点观察'
    page.evaluate('window.failWrites = false')
    page.locator('[data-action="collection:save"]').click()
    page.locator('#categoryName').wait_for(state='hidden')
    assert page.locator('#page h1').inner_text() == '重点观察'
    page.locator('[data-action="collection:edit:color_red"]').click()
    page.locator('[data-action="collection:move:color_red:1"]').click()
    page.locator('#modalRoot [data-action="closeModal"]').first.click()
    assert saved(page)['colorCategories'][1]['id'] == 'color_red'
    page.locator('#page [data-action="collection:new"]').click()
    page.locator('#categoryName').fill('自定义分类')
    page.locator('[data-action="collection:save"]').click()
    page.locator('#categoryName').wait_for(state='hidden')
    assert '自定义分类' in page.locator('#tree').inner_text()
    assert saved(page)['nodes']['equipment']['body'] == original
    page.screenshot(path='/private/tmp/zhiyan-color-collections.png')
    page.locator('#titlebar [data-action="themeToggle"]').click()
    page.set_viewport_size({'width': 840, 'height': 680})
    page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
    assert page.locator('#scroll').evaluate('element => element.scrollWidth <= element.clientWidth')
    page.screenshot(path='/private/tmp/zhiyan-color-collections-dark.png')
    page.set_viewport_size({'width': 1380, 'height': 900})


def check_formulas(page):
    search_go(page, '风险因素', 'risk_section')
    page.locator('#page [data-action="edit"]').first.click()
    page.locator('[data-action="editorMode:source"]').click()
    fill_markdown(page, '')
    page.keyboard.press('Meta+m')
    page.keyboard.type('frac')
    assert r'\frac{a}{b}' in page.locator('.cm-content').inner_text()
    page.keyboard.type('sqrt')
    assert r'\frac{\sqrt{x}}{b}' in page.locator('.cm-content').inner_text()
    page.keyboard.type('y')
    page.keyboard.press('Tab')
    page.keyboard.type('2')
    page.keyboard.press('Tab')
    assert r'\frac{\sqrt{y}}{2}' in page.locator('.cm-content').inner_text()
    assert page.locator('[aria-label="公式实时预览"]').count() == 1
    page.screenshot(path='/private/tmp/zhiyan-formula-input.png')
    page.keyboard.press('Meta+m')
    page.keyboard.insert_text('正文')
    assert page.locator('[aria-label="公式实时预览"]').count() == 0
    page.keyboard.press('Meta+m')
    page.keyboard.type('jjj')
    assert r'\begin{aligned}' in page.locator('.cm-content').inner_text()
    page.keyboard.press('Meta+z')
    assert 'jjj' in page.locator('.cm-content').inner_text()
    assert r'\begin{aligned}' not in page.locator('.cm-content').inner_text()
    page.keyboard.press('Meta+Shift+z')
    assert r'\begin{aligned}' in page.locator('.cm-content').inner_text()
    page.keyboard.press('Meta+m')
    page.keyboard.type('frac')
    assert page.locator('.cm-content').inner_text().rstrip().endswith('frac')
    page.locator('[data-action="cancelEdit"]').click()
    wait_saved(page)
    assert r'\frac{\sqrt{y}}{2}' in saved(page)['nodes']['risk_section']['body']
    assert page.locator('#page .katex-error').count() == 0
    page.locator('#nav [data-action="module:settings"]').click()
    page.locator('[data-action="formulaSettings"]').click()
    snippets = json.loads(page.locator('#formulaSnippets').input_value())
    assert len(snippets) == 20 and 'duli' in snippets
    snippets['zztest'] = r'\mathbf{${1:x}}'
    page.locator('#formulaSnippets').fill(json.dumps(snippets))
    page.locator('[data-action="saveFormulaSettings"]').click()
    page.locator('#formulaSnippets').wait_for(state='hidden')
    search_go(page, '风险因素', 'risk_section')
    page.locator('#page [data-action="openSide:risk_section"]').click()
    page.locator('#sidePane [data-action="side:edit"]').click()
    editor = page.locator('#sidePane .cm-content')
    editor.click()
    page.keyboard.press('Meta+End')
    page.keyboard.press('Meta+m')
    page.keyboard.type('zztest')
    assert r'\mathbf{x}' in editor.inner_text()
    page.locator('#sidePane [data-action="side:read"]').click()
    wait_saved(page)


def main():
    preview = Path(sys.argv[1]).resolve()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        memory = prepare_memory(browser, preview)
        page = load_page(browser, preview, memory, resume=False)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        try:
            check_home(page)
            check_collections(page)
            check_formulas(page)
            memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
            restarted = load_page(browser, preview, memory, resume=False)
            assert restarted.locator('#homeScreen').is_visible()
            restarted.locator('#homeScreen [data-action="resumeWorkspace"]').click()
            assert saved(restarted)['pageCategories']['risk_section'] == ['color_red', 'color_blue']
            assert 'zztest' in saved(restarted)['formulaSnippets']
            assert not errors, errors
        except Exception:
            page.screenshot(path='/private/tmp/zhiyan-next-failed.png')
            print('Browser errors:', errors)
            raise
        finally:
            browser.close()
    print('Daily home, color collections and formula input verified')


if __name__ == '__main__':
    main()
