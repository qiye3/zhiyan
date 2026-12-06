"""Verify knowledge link previews in isolated reading and writing panes."""
from pathlib import Path
import json
import os
import sys
from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page, saved, search_go
from dual_pane import open_right
from dictionary_ui import lookup


def hover_preview(page, pane, identifier, dialog_name='页面概要'):
    if not page.locator(pane + ' .cm-content').count():
        page.evaluate('getSelection().removeAllRanges()')
    link = page.locator(f'{pane} [data-knowledge-id="{identifier}"]').first
    link.hover()
    card = page.get_by_role('dialog', name=dialog_name, exact=True)
    card.wait_for()
    return card


def close_preview(page):
    page.keyboard.press('Escape')
    page.locator('.term-popover').wait_for(state='hidden')


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless=True)
        preview = Path(sys.argv[1]).resolve()
        setup = load_page(browser, preview)
        data = saved(setup)
        setup.close()
        nodes = data['nodes']
        nodes['equipment']['body'] = '# 半导体设备\n\n设备需求随晶圆厂资本开支变化，参考 [[c002371]]。\n\n```js\n不显示的代码\n```'
        nodes['equipment']['summary'] = ''
        nodes['products_section']['summary'] = '按工艺划分设备类别。'
        nodes['products_section']['body'] = '这一段被明确的摘要替代。'
        nodes['c600036']['body'] = ''
        nodes['c600036']['summary'] = ''
        term = json.loads(json.dumps(nodes['products_section']))
        term.update(id='preview_term', title='预览测试词条', parent=None, summary='', body='词条详细正文。', props={
            'term_entry': '1', 'term_aliases': 'PreviewTerm', 'term_definition': '保留原有词条简释。', 'term_domain': '测试',
        })
        nodes['preview_term'] = term
        source = '正文前言\n\n[[equipment]] · [[products_section]] · [[c600036]] · [[preview_term]]\n\nPreviewTerm'
        nodes['risk_section']['body'] = source
        page = load_page(browser, preview, {KEY: json.dumps(data, ensure_ascii=False)}, resume=False)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        search_go(page, '风险因素', 'risk_section')
        before_recent = list(saved(page)['session']['recent'])
        card = hover_preview(page, '#page', 'equipment')
        assert '设备需求随晶圆厂资本开支变化' in card.inner_text()
        assert '北方华创' in card.inner_text()
        assert '不显示的代码' not in card.inner_text()
        assert card.get_by_role('button', name='打开页面', exact=True).count() == 1
        assert page.locator('#page h1').inner_text() == '风险因素'
        assert saved(page)['session']['recent'] == before_recent
        page.screenshot(path='/private/tmp/zhiyan-page-preview/reading.png')
        close_preview(page)
        card = hover_preview(page, '#page', 'products_section')
        assert '按工艺划分设备类别。' in card.inner_text()
        assert '这一段被明确的摘要替代' not in card.inner_text()
        close_preview(page)
        card = hover_preview(page, '#page', 'c600036')
        assert '暂无正文' in card.inner_text()
        close_preview(page)
        card = hover_preview(page, '#page', 'preview_term', '词条释义')
        assert '保留原有词条简释。' in card.inner_text()
        close_preview(page)
        lookup(page, 'PreviewTerm')
        assert '保留原有词条简释。' in page.locator('.term-popover').inner_text()
        close_preview(page)
        page.locator('#page [data-action="toggleFocus"]').click()
        assert 'focus-mode' in page.locator('#app').get_attribute('class')
        hover_preview(page, '#page', 'equipment')
        close_preview(page)
        page.locator('#page [data-action="toggleFocus"]').click()
        page.locator('#page [data-action="edit"]').first.click()
        hover_preview(page, '#page', 'equipment')
        close_preview(page)
        assert page.locator('#page .cm-content').count() == 1
        assert saved(page)['nodes']['risk_section']['body'] == source
        page.locator('[data-action="cancelEdit"]').click()
        open_right(page, '风险因素', 'risk_section')
        hover_preview(page, '#sidePane', 'equipment')
        close_preview(page)
        page.locator('#sidePane [data-action="side:edit"]').click()
        hover_preview(page, '#sidePane', 'equipment')
        close_preview(page)
        page.locator('#sidePane [data-action="side:read"]').click()
        card = hover_preview(page, '#sidePane', 'equipment')
        card.get_by_role('button', name='打开页面', exact=True).click()
        page.locator('#page h1').filter(has_text='半导体设备').first.wait_for()
        assert not page.locator('.term-popover').count()
        assert saved(page)['nodes']['risk_section']['body'] == source
        assert not errors, errors
        browser.close()
    print('Page summaries, empty pages, term lookup, reading and both editor panes verified')


if __name__ == '__main__':
    main()
