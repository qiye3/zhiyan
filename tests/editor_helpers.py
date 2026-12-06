"""Interact with the Markdown editor through keyboard input."""


def fill_markdown(page, markdown):
    editor = page.locator('.cm-content')
    editor.click()
    page.keyboard.press('Meta+a')
    # Chromium 的整段 insertText 会补段落换行，使用编辑器实际处理的剪贴板事件。
    editor.evaluate('''(element, markdown) => {
        const clipboard = new DataTransfer();
        clipboard.setData('text/plain', markdown);
        element.dispatchEvent(new ClipboardEvent('paste', {
            clipboardData: clipboard, bubbles: true, cancelable: true,
        }));
    }''', markdown)
