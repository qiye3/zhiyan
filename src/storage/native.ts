import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { createNativePersistence } from './native-persistence.js';

export const nativeStore = {
  native: true,
  ...createNativePersistence(invoke),

  async aiLoad() {
    return invoke('ai_load');
  },
  async aiListModels(profile: string) {
    return invoke('ai_list_models', { profile });
  },
  async aiListConversations(query: string) {
    return invoke('ai_list_conversations', { query });
  },
  async aiSaveView(id: string, view: unknown) {
    await invoke('ai_save_view', { id, view });
  },
  async aiReadConversation(id: string) {
    return invoke('ai_read_conversation', { id });
  },
  async aiSaveConversation(conversation: unknown) {
    await invoke('ai_save_conversation', { conversation });
  },
  async aiDeleteConversation(id: string) {
    await invoke('ai_delete_conversation', { id });
  },
  async aiSaveConfig(config: unknown, profile: string, secret: string | null) {
    await invoke('ai_save_config', { config, profile, secret });
  },
  async aiGenerate(request: unknown) {
    return invoke('ai_generate', { request });
  },
  async aiCancel(requestId: string) {
    await invoke('ai_cancel', { requestId });
  },
  async onAiStream(callback: (event: {requestId: string; delta?: string; text?: string; phase?: string}) => void) {
    return listen<{requestId: string; delta?: string; text?: string; phase?: string}>('ai-stream', event => callback(event.payload));
  },

  paperdeskQuestions: (id: string) => invoke('paperdesk_questions', { id }),
  openPaperdesk: (id: string | null) => invoke('open_paperdesk', { id }),
  async onLinkedPage(open: (id: string) => Promise<void>) {
    async function receive() {
      const id = await invoke<string | null>('take_linked_page');
      if (id) await open(id);
    }
    await listen('paperdesk-page', receive);
    await receive();
  },

  async apiConnectionInfo() {
    return invoke<{ socketPath: string; scriptPath: string }>('knowledge_api_info');
  },

  async onKnowledgeRequest(handler: (tool: string, arguments_: Record<string, unknown>) => Promise<unknown>) {
    const unlisten = await listen<{ requestId: string; tool: string; arguments: Record<string, unknown> }>('knowledge-api-request', async event => {
      const request = event.payload;
      let response;
      try {
        response = { result: await handler(request.tool, request.arguments) };
      } catch (error) {
        response = { error: String(error) };
      }
      await invoke('knowledge_api_response', { requestId: request.requestId, response });
    });
    await invoke('knowledge_api_ready');
    return unlisten;
  },

  async saveImage(file: File) {
    return invoke<string>('save_image', await file.arrayBuffer());
  },

  async readNode(id: string) {
    return invoke('read_workspace', { query: { node: { id } } });
  },

  async listChildren(parent: string, offset = 0, limit = 100) {
    return invoke('read_workspace', { query: { children: { parent, offset, limit } } });
  },

  async listCompanies(offset = 0, limit = 100) {
    return invoke('read_workspace', { query: { companies: { offset, limit } } });
  },

  async companyPage(query: string, industry: string | null, context: string | null, status: string | null, offset: number, limit: number) {
    return invoke<{ ids: string[]; total: number }>('read_workspace', {
      query: { companyPage: { query, industry, context, status, offset, limit } },
    });
  },

  async getRelations(id: string) {
    return invoke('read_workspace', { query: { relations: { id } } });
  },

  async openExternal(url: string) {
    await invoke('open_external', { url });
  },

  async openBackups() {
    await invoke('open_backups');
  },

  async exportFile(file: string, text: string, _mime: string) {
    return invoke<boolean>('export_file', { file, text });
  },

  async setAppearance(dark: boolean) {
    const window = getCurrentWindow();
    await window.setTheme(dark ? 'dark' : 'light');
    await window.setBackgroundColor(dark ? '#000000' : '#eef1f3');
  },

  async setUiZoom(factor: number) {
    await getCurrentWebview().setZoom(factor);
  },

  async onUiZoom(callback: (action: string) => void) {
    return listen<string>('workspace-ui-zoom', event => callback(event.payload));
  },

  async onCloseTab(callback: () => void) {
    return listen('workspace-close-tab', callback);
  },

  async dragWindow() {
    await getCurrentWindow().startDragging();
  },

  async maximizeWindow() {
    await getCurrentWindow().toggleMaximize();
  },

  async guardClose(canClose: () => boolean | Promise<boolean>, onBlocked: () => void) {
    const requestExit = async () => {
      if (await canClose()) {
        await invoke('confirm_exit');
      } else {
        onBlocked();
      }
    };
    const unlistenExit = await listen('workspace-exit-requested', requestExit);
    const unlistenClose = await getCurrentWindow().onCloseRequested(async event => {
      event.preventDefault();
      await requestExit();
    });
    await invoke('enable_exit_guard');
    return () => {
      unlistenExit();
      unlistenClose();
    };
  },
};
