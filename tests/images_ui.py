"""Verify clipboard images, undo, reading and session recovery with isolated data."""
from pathlib import Path
import sys
import os
from playwright.sync_api import sync_playwright
from writing_flow import load_page, saved, search_go, wait_saved
from editor_helpers import fill_markdown
from dual_pane import open_right, replace_body

PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jF3sAAAAASUVORK5CYII='


def paste_image(content):
    content.evaluate('''(element, encoded) => {
        const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
        const clipboard = new DataTransfer();
        clipboard.items.add(new File([bytes], 'image.png', {type:'image/png'}));
        element.dispatchEvent(new ClipboardEvent('paste', {clipboardData:clipboard, bubbles:true, cancelable:true}));
    }''', PNG)


def wait_image(page, selector):
    page.wait_for_function('selector => { const image = document.querySelector(selector); return image && image.complete && image.naturalWidth === 1; }', arg=selector)


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless=True)
        page = load_page(browser, Path(sys.argv[1]).resolve())
        search_go(page, '风险因素', 'risk_section')
        page.locator('#page [data-action="edit"]').first.click()
        fill_markdown(page, '图片前文')
        paste_image(page.locator('#page .cm-content'))
        wait_image(page, '#page .md-image')
        wait_saved(page)
        original = saved(page)['nodes']['risk_section']['body']
        assert original.startswith('图片前文\n\n![图片](data:image/png;base64,')
        page.locator('#page .cm-content').press('Meta+z')
        assert 'data:image/png' not in page.locator('#page .cm-content').inner_text()
        page.locator('#page .cm-content').press('Meta+Shift+z')
        wait_image(page, '#page .md-image')
        page.locator('[data-action="cancelEdit"]').click()
        wait_image(page, '#page .md-image')
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, Path(sys.argv[1]).resolve(), memory)
        wait_image(restored, '#page .md-image')
        open_right(restored, '招商银行', 'c600036')
        restored.locator('#sidePane [data-action="side:edit"]').click()
        replace_body(restored, '#sidePane', '')
        paste_image(restored.locator('#sidePane .cm-content'))
        restored.locator('#sidePane [data-action="side:read"]').click()
        wait_image(restored, '#sidePane .md-image')
        assert 'data:image/png' in saved(restored)['nodes']['c600036']['body']
        browser.close()
    print('Clipboard images render, undo, persist and work in both panes')


if __name__ == '__main__':
    main()
