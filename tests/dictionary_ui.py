"""Exercise dictionary creation, aliases, lookup, links and persisted metadata."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import KEY, load_page, saved, search_go, wait_saved


def create_term(page, title, aliases, definition, domain=''):
    page.locator('[data-action="module:dictionary"]:visible').click()
    page.locator('#page [data-action="newTerm"]').click()
    page.locator('#termTitle').fill(title)
    page.locator('#termAliases').fill(aliases)
    page.locator('#termDefinition').fill(definition)
    if domain:
        page.locator('#modalRoot details summary').click()
        page.locator('#termDomain').fill(domain)
    page.locator('[data-action="saveTerm"]').click()
    page.get_by_role('heading', name=title, exact=True).wait_for()
    wait_saved(page)
    return saved(page)['session']['current']


def lookup(page, text, root='#page .doc'):
    coordinates = page.locator(root).evaluate('''(element, text) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const position = walker.currentNode.textContent.indexOf(text);
            if (position < 0) continue;
            walker.currentNode.parentElement.scrollIntoView({block: 'nearest'});
            const range = new Range();
            range.setStart(walker.currentNode, position);
            range.setEnd(walker.currentNode, position + text.length);
            getSelection().removeAllRanges();
            getSelection().addRange(range);
            const bounds = range.getBoundingClientRect();
            return {x: bounds.x + 2, y: bounds.y + bounds.height / 2};
        }
        throw new Error('word missing: ' + text);
    }''', text)
    page.mouse.click(coordinates['x'], coordinates['y'], button='right')
    page.get_by_role('menuitem', name='查词', exact=True).click()
    page.get_by_role('dialog', name='词条释义').wait_for()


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
        search_go(page, '风险因素', 'risk_section')
        navigation = page.locator('#nav .nav-primary .nav-item').all_text_contents()
        assert navigation[navigation.index('资料库') + 1] == '词典', navigation
        equipment_id = create_term(page, '晶圆制造设备', 'WFE，Wafer Fab Equipment', '用于晶圆制造环节的工艺设备。', '行业技术')
        assert page.locator('#nav [data-action="module:dictionary"]').get_attribute('class').endswith('active')
        page.locator('#page [data-action="edit"]').first.click()
        fill_markdown(page, '## 设备类别\n\n沉积、刻蚀与量测。\n\n$D_i$ 与 ==重点==。')
        page.locator('[data-action="cancelEdit"]').click()
        page.locator('#page [data-action="fav"]').click()
        page.locator('[data-action="module:dictionary"]:visible').click()
        page.locator('#dictionaryQuery').fill('wfe')
        assert page.locator('#dictionaryResults .dictionary-row').count() == 1
        page.locator('#dictionaryResults .dictionary-row').click()
        assert page.locator('#page .term-definition').inner_text() == '用于晶圆制造环节的工艺设备。'
        search_go(page, 'Wafer Fab Equipment', equipment_id)
        assert page.locator('#page .doc h2').inner_text() == '设备类别'

        create_term(page, '市盈率', 'PE', '股价与每股收益的比值。', '金融')
        create_term(page, '私募股权', 'PE', '以非公开方式投资企业股权。', '金融')
        search_go(page, '风险因素', 'risk_section')
        page.locator('#page [data-action="edit"]').first.click()
        source = f'研究 WFE、PE 与未收录概念。\n\n[[{equipment_id}]] 和 [[WFE]]。'
        fill_markdown(page, source)
        page.locator('[data-action="cancelEdit"]').click()
        wait_saved(page)
        lookup(page, 'WFE')
        assert page.locator('.term-popover').inner_text().count('晶圆制造设备') == 1
        assert page.locator('#page h1').inner_text() == '风险因素'
        assert saved(page)['nodes']['risk_section']['body'] == source
        page.keyboard.press('Escape')
        lookup(page, 'PE')
        assert page.locator('.term-popover .term-preview').count() == 2
        page.keyboard.press('Escape')
        lookup(page, '未收录概念')
        page.locator('[data-term-create]').click()
        assert page.locator('#termTitle').input_value() == '未收录概念'
        page.locator('#termDefinition').fill('从阅读中积累的解释。')
        page.locator('[data-action="saveTerm"]').click()
        page.get_by_role('dialog', name='词条释义').wait_for()
        wait_saved(page)
        assert page.locator('#page h1').inner_text() == '风险因素'
        added = next(node for node in saved(page)['nodes'].values() if node['title'] == '未收录概念')
        assert added['relations'] == ['risk_section']
        assert saved(page)['nodes']['risk_section']['body'] == source
        page.keyboard.press('Escape')
        page.evaluate('getSelection().removeAllRanges()')
        reference = page.locator(f'#page [data-knowledge-id="{equipment_id}"]').first
        reference.hover()
        page.get_by_role('dialog', name='词条释义').wait_for()
        assert '用于晶圆制造环节' in page.locator('.term-popover').inner_text()
        page.keyboard.press('Escape')

        page.locator('#page [data-action="openSide:risk_section"]').click()
        lookup(page, 'WFE', '#sidePane .doc')
        assert '晶圆制造设备' in page.locator('.term-popover').inner_text()
        page.keyboard.press('Escape')
        page.locator('#sidePane [data-action="side:close"]').click()
        page.locator('#page [data-action="pageMenu"]').click()
        page.locator('#modalRoot [data-action="termInfo:risk_section"]').click()
        page.locator('#termAliases').fill('设备行业研究')
        page.locator('[data-action="saveTerm"]').click()
        wait_saved(page)
        assert saved(page)['nodes']['risk_section']['body'] == source
        assert page.locator('#page .doc [data-knowledge-id]').count() == 2
        assert any('修改词条信息' == revision['reason'] for revision in saved(page)['nodes']['risk_section']['history'])
        page.locator('[data-action="module:dictionary"]:visible').click()
        page.locator('#dictionaryQuery').fill('')
        page.screenshot(path='/private/tmp/zhiyan-dictionary-home.png')
        wait_saved(page)
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, memory)
        restored.on('pageerror', lambda error: errors.append(str(error)))
        restored.locator('#dictionaryQuery').fill('WFE')
        assert restored.locator('#dictionaryResults .dictionary-row').count() == 2
        assert restored.locator('#dictionaryResults .dictionary-row').first.get_attribute('data-action') == 'go:' + equipment_id
        restored.locator('#dictionaryResults .dictionary-row').first.click()
        assert restored.locator('#page .doc h2').inner_text() == '设备类别'
        assert restored.locator('#page .term-definition').inner_text() == '用于晶圆制造环节的工艺设备。'
        restored.locator(f'#page [data-action="termInfo:{equipment_id}"]').click()
        restored.locator('#termDefinition').fill('修改后的设备简释。')
        restored.evaluate('window.failWrites = true')
        restored.locator('[data-action="saveTerm"]').click()
        restored.locator('#statusbar [data-action="retrySave"]').wait_for()
        assert restored.locator('#termDefinition').input_value() == '修改后的设备简释。'
        assert saved(restored)['nodes'][equipment_id]['props']['term_definition'] == '用于晶圆制造环节的工艺设备。'
        restored.evaluate('window.failWrites = false')
        restored.locator('[data-action="saveTerm"]').click()
        restored.locator('#modalRoot [role="dialog"]').wait_for(state='hidden')
        assert restored.locator('#page .term-definition').inner_text() == '修改后的设备简释。'
        assert not errors, errors
        browser.close()
    print('Dictionary navigation, aliases, lookup, reference previews, conversion and recovery verified')


if __name__ == '__main__':
    main()
