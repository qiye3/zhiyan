"""Check rendered summaries and web-link hints without changing the formal library."""
from pathlib import Path
import json
import os
import sys
from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page, saved, search_go
from page_preview_ui import hover_preview, close_preview


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless=True)
        preview = Path(sys.argv[1]).resolve()
        setup = load_page(browser, preview)
        data = saved(setup)
        selected = setup.locator('.discovery-card').evaluate_all('cards => cards.map(card => card.dataset.nodeId)')
        setup.close()
        body = '# 设备研究\n\n## 需求与资本开支\n\n需求 $D_i$ 取决于产能。\n\n$$R = \\sum_i D_i s_i$$\n\n' + '关注订单、收入确认和现金流变化。' * 8
        for identifier in set(selected + ['equipment']):
            data['nodes'][identifier]['body'] = body
            data['nodes'][identifier]['summary'] = ''
        data['nodes']['risk_section']['body'] = '[[equipment]]\n\n[官网](https://example.com)\n\nhttps://example.com/data'
        page = load_page(browser, preview, {KEY: json.dumps(data, ensure_ascii=False)}, resume=False)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        assert page.locator('.discovery-card .katex').count() >= 6
        assert page.locator('.discovery-card .katex-error').count() == 0
        assert page.locator('.discovery-card button, .discovery-card a').count() == 0
        page.screenshot(path='/private/tmp/zhiyan-rich-preview/home.png')
        search_go(page, '风险因素', 'risk_section')
        assert page.locator('#page [data-external-link][title^="网页链接："]').count() == 2
        card = hover_preview(page, '#page', 'equipment')
        assert card.locator('.markdown-preview h1').inner_text() == '设备研究'
        assert card.locator('.markdown-preview h2').inner_text() == '需求与资本开支'
        assert card.locator('.katex').count() == 2
        assert card.locator('.katex-error').count() == 0
        assert card.locator('h1').evaluate('element => getComputedStyle(element).fontSize') != card.locator('h2').evaluate('element => getComputedStyle(element).fontSize')
        page.screenshot(path='/private/tmp/zhiyan-rich-preview/hover.png')
        close_preview(page)
        page.locator('#page .doc').click(button='right')
        page.screenshot(path='/private/tmp/zhiyan-rich-preview/menu.png')
        page.keyboard.press('Escape')
        page.locator('#page [data-action="edit"]').first.click()
        assert page.locator('#page .cm-content [title^="网页链接："]').count() == 2
        page.locator('[data-action="cancelEdit"]').click()
        page.locator('#nav [data-action="module:settings"]').click()
        page.locator('[data-action="formulaSettings"]').click()
        page.locator('.formula-builtins > summary').click()
        page.locator('#formulaBuiltinQuery').fill('pmat')
        assert page.locator('.formula-builtin-row').count() == 2
        page.screenshot(path='/private/tmp/zhiyan-rich-preview/catalog.png')
        assert not errors, errors
        browser.close()
    print('Rendered headings, formula previews, web-link hints and compact menus verified')


if __name__ == '__main__':
    main()
