// 前端数据 Hook：拉取组织架构、订阅 SSE 实时流、发布任务、配置模型策略。
import { useState, useEffect, useCallback, useRef } from 'react';
import { CompanyState, CompanyNode, OrgData, ProviderConfig } from './types';

export interface ModelInfo {
  modelId: string;
  name: string;
}
export interface ModelsResp {
  models: ModelInfo[];
  defaultModel: string;
}
export interface StatusResp {
  running: boolean;
  mock: boolean;
  providerName: 'codebuddy' | 'gemini' | 'groq' | 'mock';
  modelPolicy: 'unified' | 'tiered' | 'chat';
  currentModel: string;
  loggedIn: boolean;
  providerB?: ProviderConfig;
}

export function useCompany() {
  const [org, setOrg] = useState<OrgData | null>(null);
  const [state, setState] = useState<CompanyState | null>(null);
  const [models, setModels] = useState<ModelsResp>({ models: [], defaultModel: '' });
  const [status, setStatus] = useState<StatusResp | null>(null);
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    fetch('/api/company/org')
      .then((r) => r.json())
      .then(setOrg)
      .catch(() => {});
    fetch('/api/models')
      .then((r) => r.json())
      .then(setModels)
      .catch(() => {});
    fetch('/api/company/status')
      .then((r) => r.json())
      .then(setStatus)
      .catch(() => {});

    const es = new EventSource('/api/company/stream');
    es.onmessage = (e) => {
      try {
        setState(JSON.parse(e.data) as CompanyState);
      } catch {
        /* ignore */
      }
    };
    esRef.current = es;
    return () => es.close();
  }, []);

  const postTask = useCallback(async (text: string) => {
    await fetch('/api/company/task', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
  }, []);

  const setConfig = useCallback(
    async (cfg: {
      modelPolicy?: 'unified' | 'tiered' | 'chat';
      currentModel?: string;
      providerB?: ProviderConfig;
    }) => {
    const r = await fetch('/api/company/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    });
    const j = await r.json();
    setStatus((s) => (s ? { ...s, ...j } : s));
  }, []);

  // 双模型互聊入口（Part E）：触发后端 /api/company/chat
  const startChat = useCallback(
    async (req: { aId: string; bId: string; topic: string; rounds: number }) => {
      await fetch('/api/company/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
      });
    },
    [],
  );

  // 优先使用 SSE 实时状态里的运行信息
  const liveStatus: StatusResp = state
    ? {
        running: state.running,
        mock: state.mock,
        providerName: state.providerName ?? status?.providerName ?? 'mock',
        modelPolicy: state.modelPolicy,
        currentModel: state.currentModel,
        loggedIn: status?.loggedIn ?? !state.mock,
        providerB: state.providerB ?? status?.providerB,
      }
    : status ?? {
        running: false,
        mock: true,
        providerName: 'mock',
        modelPolicy: 'unified',
        currentModel: '',
        loggedIn: false,
      };

  return { org, state, models, status: liveStatus, postTask, setConfig, startChat };
}
