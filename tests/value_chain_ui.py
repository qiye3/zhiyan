"""Exercise clickable chains, page-owned editing, recovery and persistence in isolated storage."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from writing_flow import load_page, saved, search_go, wait_saved


def open_chain(page, title, identifier):
    search_go(page,title,identifier)
    page.locator('#page [data-action="sub:chain"]').click()
    page.locator('.chain-section').wait_for()


def add_link(page, index, code, identifier):
    page.locator(f'[data-action="chainPick:{index}"]').click()
    page.locator('#chainQuery').fill(code)
    page.locator(f'[data-action="chainToggle:{identifier}"]').click()
    page.keyboard.press('Escape')
    page.locator(f'#chainTitle{index}').wait_for()


def save_chain(page):
    page.locator('[data-action="saveChain"]').click()
    page.wait_for_function('document.querySelector("#modalRoot").children.length === 0')
    wait_saved(page)


def main():
    preview = Path(sys.argv[1]).resolve()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser,preview)
        errors = []
        page.on('pageerror',lambda error: errors.append(str(error)))
        open_chain(page,'半导体','semiconductor')
        assert page.locator('.value-chain-stage').count() == 4
        page.locator('.value-chain [data-action="go:equipment"]').click()
        page.locator('.industry-overview').wait_for()
        page.locator('[data-action="sub:chain"]').click()
        assert page.locator('.value-chain-stage').count() == 3
        page.locator('.value-chain [data-action="go:c002371"]').click()
        page.get_by_role('heading',name='北方华创',exact=True).wait_for()
        page.locator('#titlebar [data-action="back"]').click()
        page.locator('.value-chain').wait_for()
        assert page.locator('[data-action="sub:chain"]').get_attribute('class') == 'active'
        page.locator('.value-chain [data-action="go:wafer"]').click()
        page.get_by_role('heading',name='集成电路制造',exact=True).wait_for()
        page.locator('#titlebar [data-action="back"]').click()
        page.locator('.value-chain').wait_for()
        page.locator('#titlebar [data-action="themeToggle"]').click()
        wait_saved(page)
        page.screenshot(path=str(preview.parent / 'release/value-chain.png'))
        search_go(page,'半导体产业链','chain_0')
        assert page.locator('.value-chain-stage').count() == 4

        open_chain(page,'银行','banking')
        original_body = saved(page)['nodes']['banking']['body']
        page.locator('[data-action="editChain:banking"]').click()
        page.locator('[data-action="chainAdd"]').click()
        page.locator('#chainTitle0').fill('上游 · 资金来源')
        page.locator('#chainDescription0').fill('存款与资本。<研究记录>')
        add_link(page,0,'600036','c600036')
        assert page.locator('#chainDescription0').input_value() == '存款与资本。<研究记录>'
        page.locator('[data-action="chainAdd"]').click()
        page.locator('#chainTitle1').fill('下游 · 金融服务')
        page.locator('#chainDescription1').fill('公司与个人金融服务。')
        add_link(page,1,'601398','c601398')
        page.locator('[data-action="chainMove:1:up"]').click()
        assert page.locator('#chainTitle0').input_value() == '下游 · 金融服务'
        page.locator('[data-action="chainMove:0:down"]').click()
        page.locator('[data-action="chainAdd"]').click()
        page.locator('#chainTitle2').fill('取消的环节')
        page.locator('[data-action="chainRemove:2"]').click()
        save_chain(page)
        workspace = saved(page)
        assert workspace['nodes']['banking']['body'] == original_body
        assert workspace['nodes']['banking']['valueChain'][0]['links'] == ['c600036']
        assert page.locator('.value-chain-stage').count() == 2
        assert '<研究记录>' in page.locator('.value-chain').inner_text()

        history_length = len(workspace['nodes']['banking']['history'])
        page.locator('[data-action="editChain:banking"]').click()
        page.locator('#chainTitle0').fill('失败后保留的草稿')
        page.evaluate('window.failWrites = true')
        page.locator('[data-action="saveChain"]').click()
        page.wait_for_function('document.querySelector("#toastRoot").textContent.includes("失败")')
        assert page.locator('#chainTitle0').input_value() == '失败后保留的草稿'
        assert saved(page)['nodes']['banking']['valueChain'][0]['title'] == '上游 · 资金来源'
        page.evaluate('window.failWrites = false')
        save_chain(page)
        assert len(saved(page)['nodes']['banking']['history']) == history_length+1
        page.locator('[data-action="sub:history"]').click()
        page.locator('[data-action="revision:0"]').click()
        assert '上游 · 资金来源' in page.locator('#modalRoot .value-chain').inner_text()
        page.locator('#modalRoot [data-action="restore:0"]').click()
        page.locator('[data-action="confirmAction"]').click()
        page.wait_for_function('!document.querySelector("#modalRoot").children.length')
        page.locator('[data-action="sub:chain"]').click()
        assert page.locator('.value-chain-stage h3').first.inner_text() == '上游 · 资金来源'
        page.locator('[data-action="editChain:banking"]').click()
        page.locator('#chainTitle0').fill('取消的修改')
        page.keyboard.press('Escape')
        assert page.locator('.value-chain-stage h3').first.inner_text() == '上游 · 资金来源'

        page.locator('.value-chain [data-action="go:c600036"]').click(button='right')
        page.get_by_role('menuitem',name='移入回收站',exact=True).click()
        page.locator('[data-action="confirmAction"]').click()
        page.wait_for_function('document.querySelector(".value-chain [data-action=\\"go:c600036\\"]").disabled')
        assert '已回收' in page.locator('.value-chain [data-action="go:c600036"]').inner_text()
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser,preview,memory)
        restored.on('pageerror',lambda error: errors.append(str(error)))
        assert restored.locator('.value-chain-stage').count() == 2
        assert restored.locator('.value-chain [data-action="go:c600036"]').is_disabled()
        restored.locator('[data-action="module:settings"]:visible').click()
        restored.locator('[data-action="go:trash"]').click()
        restored.locator('[data-action="undelete:c600036"]').click()
        open_chain(restored,'银行','banking')
        assert restored.locator('.value-chain [data-action="go:c600036"]').is_enabled()
        initial_revision = len(saved(restored)['nodes']['banking']['history'])-1
        restored.locator('[data-action="sub:history"]').click()
        restored.locator(f'#page [data-action="restore:{initial_revision}"]').click()
        restored.locator('[data-action="confirmAction"]').click()
        restored.wait_for_function('!document.querySelector("#modalRoot").children.length')
        restored.locator('[data-action="sub:chain"]').click()
        assert restored.locator('.value-chain-stage').count() == 0
        assert 'valueChain' not in saved(restored)['nodes']['banking']
        assert not errors,errors
        browser.close()
    print('PASS: restored chain links, return navigation, editing, failed-write recovery, history and recycled links')


if __name__ == '__main__':
    main()
