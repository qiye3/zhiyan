export const shell = `
<div class="app" id="app">
  <header class="titlebar" id="titlebar" data-window-drag></header>
  <main class="home-screen" id="homeScreen" hidden></main>
  <div class="main">
    <aside class="nav" id="nav"></aside>
    <aside class="tree" id="tree"></aside>
    <main class="work">
      <div class="tabs" id="tabs"></div>
      <div class="workspace-panes" id="workspacePanes">
        <section class="primary-pane" aria-label="主栏">
          <div class="page-scroll" id="scroll"><div class="page" id="page"></div></div>
        </section>
        <div class="pane-divider" id="paneDivider" role="separator" tabindex="0" aria-label="调整左右栏宽度" aria-orientation="vertical" aria-valuemin="25" aria-valuemax="70" aria-valuenow="50" hidden></div>
        <section class="secondary-pane" id="sidePane" aria-label="右栏" tabindex="-1" hidden></section>
      </div>
    </main>
    <aside class="inspector hide" id="inspector"></aside>
  </div>
  <aside class="ai-panel" id="aiPanel" aria-label="知研 AI 助手" hidden></aside>
  <footer class="statusbar" id="statusbar"></footer>
</div>
<div id="modalRoot"></div><div id="toastRoot"></div>
<input type="file" id="filePicker" accept=".md,.markdown,.json,.csv" hidden>
`;
