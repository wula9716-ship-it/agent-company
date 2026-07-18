// 一人公司相关路由：组织架构、SSE 实时流、任务发布、模型配置、生产静态托管。
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { COMPANY, OFFICE_LAYOUT, OFFICE_POINTS, ROOMS } from './org.js';
import { bus } from './progressBus.js';
import { dispatchTask, dispatchChat } from './orchestrator.js';
import { getProviderName } from './agentRuntime.js';

// ESM 环境下没有 __dirname，用 import.meta.url 推导
const __dirname = path.dirname(fileURLToPath(import.meta.url));

function hasKey(): boolean {
  return !!(process.env.CODEBUDDY_API_KEY || process.env.CODEBUDDY_AUTH_TOKEN || process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY);
}

export function registerCompanyRoutes(app: express.Express) {
  // 组织架构（含节点与层级、办公室布局坐标）
  app.get('/api/company/org', (_req, res) => {
    res.json({ nodes: COMPANY, rootId: 'ceo', officeLayout: OFFICE_LAYOUT, officePoints: OFFICE_POINTS, rooms: ROOMS });
  });

  // 实时进度流（SSE）
  app.get('/api/company/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const unsub = bus.subscribe((snap) => {
      res.write(`data: ${JSON.stringify(snap)}\n\n`);
    });

    // 心跳，防止代理断开
    const hb = setInterval(() => {
      try {
        res.write(`: ping\n\n`);
      } catch {
        /* ignore */
      }
    }, 15000);

    req.on('close', () => {
      clearInterval(hb);
      unsub();
    });
  });

  // 发布任务
  app.post('/api/company/task', (req, res) => {
    const text = (req.body?.text || '').toString().trim();
    if (!text) return res.status(400).json({ error: '任务内容不能为空' });
    if (bus.state.running) return res.status(409).json({ error: '当前有任务在执行中，请稍候' });
    bus.addLog('info', '📨 已接收任务，CEO 开始拆解…');
    dispatchTask(text).catch((e: any) => {
      bus.addLog('error', `任务执行异常：${e?.message || e}`);
      bus.setMeta({ running: false });
    });
    res.json({ accepted: true });
  });

  // 双模型互聊（Part E）：两个 agent 用两路 provider 真实多轮对话
  app.post('/api/company/chat', (req, res) => {
    const { aId, bId, topic, rounds } = req.body || {};
    if (!aId || !bId || !topic || !topic.trim())
      return res.status(400).json({ error: '互聊需要两个 agent 与主题' });
    if (aId === bId) return res.status(400).json({ error: '两个 agent 不能相同' });
    if (bus.state.running) return res.status(409).json({ error: '当前有任务执行中，请稍候' });
    const n = Math.max(1, Math.min(10, Number(rounds) || 3));
    dispatchChat(String(aId), String(bId), String(topic).trim(), n).catch((e: any) => {
      bus.addLog('error', `互聊执行异常：${e?.message || e}`);
      bus.setMeta({ running: false });
    });
    res.json({ accepted: true });
  });

  // 当前运行状态 / 是否模拟模式
  app.get('/api/company/status', (_req, res) => {
    res.json({
      running: bus.state.running,
      mock: !hasKey(),
      providerName: getProviderName(),
      modelPolicy: bus.state.modelPolicy,
      currentModel: bus.state.currentModel,
      loggedIn: hasKey(),
      providerB: bus.state.providerB,
    });
  });

  // 模型策略配置（unified 统一 / tiered 分层 / chat 互聊；
  // currentModel 为统一模式下的模型；providerB 为双模型互聊的第二路 OpenAI 兼容配置）
  app.post('/api/company/config', (req, res) => {
    const { modelPolicy, currentModel, providerB } = req.body || {};
    const patch: any = {};
    if (modelPolicy === 'unified' || modelPolicy === 'tiered' || modelPolicy === 'chat')
      patch.modelPolicy = modelPolicy;
    if (typeof currentModel === 'string' && currentModel) patch.currentModel = currentModel;
    if (providerB && typeof providerB === 'object') {
      const pb: any = {};
      if (typeof providerB.model === 'string' && providerB.model) pb.model = providerB.model;
      if (typeof providerB.baseURL === 'string') pb.baseURL = providerB.baseURL;
      if (typeof providerB.apiKey === 'string') pb.apiKey = providerB.apiKey;
      if (Object.keys(pb).length) patch.providerB = pb;
    }
    bus.setMeta(patch);
    res.json({ ok: true, ...patch, providerB: bus.state.providerB });
  });

  // 生产模式：Express 同时托管前端静态资源（供 Electron 使用）
  const distPath = path.join(__dirname, '..', 'dist');
  if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get(/^\/(?!api).*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }
}
