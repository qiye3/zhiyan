/** 页面操作固定绑定触发时的栏与页面，避免误操作另一栏。 */
export function pageContextItems({ id, pane, editing, favorite, columns, focused }) {
  const command = name => `pageAction:${name}:${pane}:${id}`;
  return [
    { label: '在目录中定位', action: command('locate') },
    { label: '设置彩色标记', action: command('mark') },
    { label: favorite ? '取消收藏' : '收藏', action: command('favorite'), checked: favorite },
    { label: editing ? '切换阅读模式' : '切换编辑模式', action: command('mode'), separatorBefore: true },
    { label: '双栏阅读', action: command('columns'), checked: columns },
    { label: focused ? '退出全屏阅读' : '全屏阅读', action: command('focus') },
  ];
}
