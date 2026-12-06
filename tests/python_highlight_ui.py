"""Verify scientific Python coloring in reading, both editing modes and both panes."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import load_page, search_go, wait_saved
from dual_pane import open_right

CODE = '''import numpy as np
import pandas as pd
from scipy import stats
import torch
from torch import nn

values = np.array([1, 2], dtype=np.float32)
frame = pd.DataFrame({"value": values})
average = frame.groupby("value").mean()
density = stats.norm.pdf(values)
model = nn.Linear(2, 1)
batch = torch.tensor(values)
loss = model(batch).sum()
loss.backward()'''
MARKDOWN = '# Python 科学计算\n\n```python\n' + CODE + '\n```\n\n正文 `inline_code`。'


def check_colors(container):
    for text, expected in [
        ('array', 'rgb(220, 220, 170)'),
        ('DataFrame', 'rgb(78, 201, 176)'),
        ('groupby', 'rgb(220, 220, 170)'),
        ('pdf', 'rgb(220, 220, 170)'),
        ('Linear', 'rgb(78, 201, 176)'),
        ('float32', 'rgb(78, 201, 176)'),
        ('tensor', 'rgb(220, 220, 170)'),
        ('backward', 'rgb(220, 220, 170)'),
    ]:
        token = container.locator('.code-token').filter(has_text=text).first
        assert token.evaluate('element => getComputedStyle(element).color') == expected, text


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, Path(sys.argv[1]).resolve())
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        search_go(page, '风险因素', 'risk_section')
        page.locator('#page [data-action="edit"]').first.click()
        fill_markdown(page, MARKDOWN)
        page.keyboard.press('Meta+Home')
        check_colors(page.locator('#page'))
        page.locator('[data-action="editorMode:source"]').click()
        check_colors(page.locator('#page'))
        page.locator('[data-action="cancelEdit"]').click()
        wait_saved(page)
        code_block = page.locator('#page pre[data-code-language="python"]')
        check_colors(code_block)
        assert code_block.inner_text() == CODE
        assert code_block.evaluate('element => getComputedStyle(element).backgroundColor') == 'rgb(0, 0, 0)'
        inline = page.locator('#page .doc p > code')
        assert inline.evaluate('element => getComputedStyle(element).backgroundColor') != 'rgb(0, 0, 0)'
        page.screenshot(path='/private/tmp/zhiyan-python-highlighting/reading.png')
        open_right(page, '风险因素', 'risk_section')
        check_colors(page.locator('#sidePane pre[data-code-language="python"]'))
        page.locator('#sidePane [data-action="side:edit"]').click()
        check_colors(page.locator('#sidePane'))
        assert not errors, errors
        browser.close()
    print('Scientific Python colors verified in reading, live/source editing and both panes.')


if __name__ == '__main__':
    main()
