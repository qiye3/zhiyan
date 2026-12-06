export function formattingToolbar(iconButton, side = false) {
  const controls = [
    ['bold', '加粗', 'formatText:bold', 'bold'],
    ['italic', '斜体', 'formatText:italic', 'italic'],
    ['heading', '标题', 'insertHeading', 'heading'],
    ['highlight', '高亮', 'formatText:highlight', 'highlight'],
    ['link', '知识链接', 'insertLink', 'link'],
    ['sigma', '独立公式', 'insertMath:block', 'math:block'],
    ['inlineMath', '行内公式', 'insertMath:inline', 'math:inline'],
    ['table', '插入表格', 'insertTable', 'table'],
    ['image', '插入图片', 'insertImage', 'image'],
    ['network', '插入流程图', 'insertFlowchart', 'flowchart'],
    ['undo', '撤销', 'editorUndo', 'undo'],
    ['redo', '重做', 'editorRedo', 'redo'],
  ];
  return '<div class="format-toolbar" role="toolbar" aria-label="Markdown 格式">'
    + controls.map(([icon, title, mainAction, sideAction]) => iconButton(icon, side ? 'side:' + sideAction : mainAction, title)).join('')
    + '</div>';
}
