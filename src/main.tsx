import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { isTauri } from '@tauri-apps/api/core';
import { nativeStore } from './storage/native';
import { browserStore } from './storage/browser.js';
import { mountWorkspace } from './legacy/workspace.js';
import { shell } from './legacy/shell.js';
import './styles.css';
import 'katex/dist/katex.css';
import './editor/math.css';
import './editor/editor.css';
import './editor/code.css';
import './theme.css';
import './workspace/panes.css';
import './workspace/dictionary.css';
import './workspace/discovery.css';
import './ai/ai.css';
import './health/health.css';

function App() {
  const container = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (started.current) {
      return;
    }
    started.current = true;
    const store = isTauri() ? nativeStore : browserStore;
    store.load().then(data => {
      if (!container.current) {
        return;
      }
      container.current.innerHTML = shell;
      return mountWorkspace(store, data);
    }).catch(error => setError(String(error)));
  }, []);

  if (error) {
    return (
      <section className="startup">
        <h1>无法打开知识库</h1>
        <p>{error}</p>
        <p>未覆盖现有数据。请先备份知识库，再排查错误。</p>
        <button className="btn" onClick={() => location.reload()}>重新打开</button>
      </section>
    );
  }
  return (
    <div ref={container} style={{ height: '100%' }}>
      <div className="startup">正在打开本地知识库…</div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
