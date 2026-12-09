"""Exercise conversation search, management and reading restoration in an isolated app."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import json
import os
import sys

from playwright.sync_api import sync_playwright
from writing_flow import load_page

AI_KEY = 'zhiyan-ai-isolated-test'


def conversations():
    now = datetime.now(timezone.utc)
    messages = []
    for index in range(20):
        messages.append({
            'id': f'read_{index:02d}', 'role': 'assistant' if index % 2 else 'user',
            'content': f'第 {index + 1} 轮研究讨论\n\n' + ('这是用于检查阅读位置的长对话，切换后仍保留当前段落。' * 24),
            'status': 'complete',
            'sources': [{'kind': 'web', 'title': '公开来源', 'url': 'https://example.com'}] if index == 9 else [],
        })
    reading = {
        'id': 'reading', 'title': '长对话阅读记录', 'updatedAt': now.isoformat(),
        'messages': messages, 'noteIds': [], 'library': False, 'web': False, 'fullPage': False,
        'context': {'id': 'equipment', 'title': '半导体设备', 'selected': '', 'section': '', 'body': '', 'from': 0, 'to': 0, 'sectionFrom': 0},
    }
    entries = [reading]
    for index, days in enumerate([1, 3, 20, 30]):
        entries.append({
            'id': f'other_{index}', 'title': f'统计学习 {index + 1}',
            'updatedAt': (now - timedelta(days=days)).isoformat(),
            'messages': [{'id': f'other_message_{index}', 'role': 'assistant', 'content': '条件概率与贝叶斯后验解释' if index == 0 else f'其他研究内容 {index}', 'status': 'complete'}],
            'context': None, 'noteIds': [], 'library': False, 'web': False, 'fullPage': False,
        })
    return entries


def position(page, message='read_09', offset=35):
    page.locator('.ai-messages').evaluate('''(container, target) => {
        const message = container.querySelector(`[data-message-id="${target.id}"]`);
        container.scrollTop += message.getBoundingClientRect().top - container.getBoundingClientRect().top + target.offset;
    }''', {'id': message, 'offset': offset})


def reading_offset(page, message='read_09'):
    return page.locator('.ai-messages').evaluate('''(container, id) => {
        return container.querySelector(`[data-message-id="${id}"]`).getBoundingClientRect().top - container.getBoundingClientRect().top;
    }''', message)


def open_history(page):
    page.locator('[data-ai="history"]').click()
    page.locator('#aiHistoryQuery').wait_for()


def open_record(page, identifier):
    page.locator(f'[data-ai-history="open"][data-id="{identifier}"]').click()
    page.locator('.ai-messages').wait_for()


def main():
    preview = Path(sys.argv[1])
    stored = {'conversations': conversations(), 'config': None}
    memory = {AI_KEY: json.dumps(stored, ensure_ascii=False)}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, preview, memory, resume=False)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.locator('[data-action="toggleAi"]').click()
        page.locator('.ai-conversation-title').get_by_text('长对话阅读记录', exact=True).wait_for()
        assert page.locator('[data-action="toggleAi"] svg path').count() == 2
        assert page.locator('.ai-mark svg path').count() == 2

        page.locator('[data-message-id="read_09"] .ai-sources').evaluate("element => element.open = true")
        position(page)
        page.wait_for_function("aiTest.conversations.find(chat=>chat.id==='reading').view?.anchor==='read_09'")
        expected = reading_offset(page)
        page.select_option('#aiProvider', 'deepseek')
        assert abs(reading_offset(page) - expected) < 3
        assert page.locator('[data-message-id="read_09"] .ai-sources').get_attribute('open') is not None

        open_history(page)
        assert page.locator('.ai-composer:visible').count() == 0
        assert page.locator('.ai-history-results').bounding_box()['height'] > 650
        assert page.locator('.ai-history-group h3').all_text_contents() == ['今天', '昨天', '近 7 天', '更早']
        assert '半导体设备' in page.locator('[data-conversation-id="reading"] .ai-history-notes').inner_text()
        page.locator('[data-action="themeToggle"]').click()
        page.screenshot(path='/private/tmp/zhiyan-ai-history-update/history.png')
        page.fill('#aiHistoryQuery', '条件 概率')
        page.wait_for_function("document.querySelectorAll('.ai-history-row').length === 1")
        open_record(page, 'other_0')
        assert page.locator('[data-message-id="other_message_0"]').get_attribute('class').endswith('ai-history-match')
        open_history(page)
        assert page.input_value('#aiHistoryQuery') == '条件 概率'
        page.fill('#aiHistoryQuery', '')
        page.locator('[data-ai-history="open"][data-id="reading"]').wait_for()
        open_record(page, 'reading')
        assert abs(reading_offset(page) - expected) < 3

        # 生成期间只更新新回复，阅读和选区不被打断。
        page.evaluate('aiTest.slow = true')
        page.fill('#aiPrompt', '补充研究')
        page.keyboard.press('Meta+Enter')
        page.locator('[data-ai="stop"]').wait_for()
        position(page, 'read_05')
        page.locator('[data-message-id="read_05"] .ai-message-body').evaluate('''element => {
            const range = document.createRange();
            range.selectNodeContents(element);
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
        }''')
        before = reading_offset(page, 'read_05')
        selected = page.evaluate('window.getSelection().toString()')
        page.wait_for_function("!document.querySelector('[data-ai=stop]')")
        assert abs(reading_offset(page, 'read_05') - before) < 3
        assert page.evaluate('window.getSelection().toString()') == selected
        page.locator('[data-ai="latest"]').click()
        assert page.locator('[data-ai="latest"]').is_hidden()
        position(page)
        assert page.evaluate('aiTest.close()') is True

        # 完整重开页面，恢复上次会话、草稿和阅读位置。
        snapshot = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, snapshot, resume=False)
        restored.on('pageerror', lambda error: errors.append(str(error)))
        restored.locator('[data-action="toggleAi"]').click()
        restored.locator('.ai-conversation-title').get_by_text('长对话阅读记录', exact=True).wait_for()
        assert abs(reading_offset(restored) + 35) < 3
        open_history(restored)
        row = restored.locator('.ai-history-row[data-conversation-id="reading"]')
        row.click(button='right')
        restored.get_by_role('menuitem', name='重命名', exact=True).click()
        restored.fill('#aiHistoryName', '长对话 · 已整理')
        restored.locator('.ai-history-dialog [type="submit"]').click()
        restored.locator('.ai-history-name').get_by_text('长对话 · 已整理', exact=True).wait_for()
        assert restored.evaluate("aiTest.conversations.find(chat=>chat.id==='reading').messages.length") == 22

        # 对未缓存会话快速连点，最后一次选择生效。
        restored.evaluate("aiTest.readDelays.other_1 = 500; aiTest.readDelays.other_2 = 20")
        restored.locator('[data-ai-history="open"][data-id="other_1"]').click()
        restored.locator('[data-ai-history="open"][data-id="other_2"]').click()
        restored.locator('.ai-conversation-title').get_by_text('统计学习 3', exact=True).wait_for()
        restored.wait_for_timeout(550)
        assert restored.locator('.ai-conversation-title').inner_text() == '统计学习 3'

        open_history(restored)
        restored.evaluate("aiTest.searchDelays['不存在'] = 500")
        restored.fill('#aiHistoryQuery', '不存在')
        restored.wait_for_function("aiTest.searches.includes('不存在')")
        restored.fill('#aiHistoryQuery', '长对话')
        restored.locator('.ai-history-name').get_by_text('长对话 · 已整理', exact=True).wait_for()
        restored.wait_for_timeout(550)
        assert restored.locator('.ai-history-row').count() == 1
        restored.fill('#aiHistoryQuery', '')
        restored.locator('[data-ai-history="open"][data-id="other_0"]').wait_for()
        restored.locator('.ai-history-row[data-conversation-id="other_0"]').click(button='right')
        restored.get_by_role('menuitem', name='删除会话', exact=True).click()
        restored.locator('.ai-history-dialog [type="submit"]').click()
        restored.wait_for_function("!aiTest.conversations.some(chat=>chat.id==='other_0')")
        assert restored.locator('#aiHistoryQuery').is_visible()
        assert restored.locator('.ai-history-row[data-conversation-id="other_0"]').count() == 0
        assert not errors, errors
        browser.close()
        print('AI conversation history and reading restoration verified')


if __name__ == '__main__':
    main()
