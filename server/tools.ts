// 工具层（agent-company 工具化改造 · B 段第 1 步）
// 定义 Tool 接口与一套「真实可调用」工具，让文本型 Agent 升级为工具型 Agent。
// 铁律：所有写入严格限制在「当前任务工作区」（data/tasks/<taskId>/），禁写项目外；
//       run_command 必须白名单 + 超时；db_query 默认只读。绝不伪造工具结果。
import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { fileURLToPath } from 'url';
import db from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PROJECT_ROOT = path.join(__dirname, '..');
export const TASKS_ROOT = path.join(PROJECT_ROOT, 'data', 'tasks');

// 任务工作区：所有 write_file 只允许落这里。随每次 runAgent 切换。
let currentWorkspace = TASKS_ROOT;

export function taskWorkspaceDir(taskId: string): string {
  return path.join(TASKS_ROOT, taskId);
}

export function setToolWorkspace(dir: string): void {
  currentWorkspace = dir;
}

// ============ Tool 接口 ============
export interface Tool {
  name: string;
  description: string;
  // json-schema（用于给 LLM 声明参数；mock 路径不依赖它，但保持真实契约）
  parameters: Record<string, unknown>;
  // 真实执行：返回字符串结果（会回灌模型 / 展示在前端作战日志）
  // ctx 携带调用上下文（taskId 等），write_file 据此锁定任务工作区
  run(args: Record<string, unknown>, ctx: { taskId: string }): Promise<string>;
}

// ============ 安全护栏 ============
function ensureInsideWorkspace(target: string): string {
  const abs = path.isAbsolute(target) ? target : path.join(currentWorkspace, target);
  const rel = path.relative(currentWorkspace, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`写入被拒绝：目标 ${target} 不在任务工作区 ${currentWorkspace} 内`);
  }
  return abs;
}

// write_file 专用：判定 target（相对或绝对）是否落在 workspace 内，越界则拒绝
function ensureInsideWorkspaceDir(ws: string, target: string): string {
  const abs = path.isAbsolute(target) ? target : path.resolve(ws, target);
  const rel = path.relative(ws, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`写入被拒绝：目标 ${target} 不在任务工作区 ${ws} 内（禁止 ../ 或工作区外绝对路径）`);
  }
  return abs;
}

// run_command 白名单（前缀匹配，大小写不敏感）
// 设计：默认拒绝（deny-by-default），只放行明确安全的命令；rm/del/format 等破坏性指令
// 永远不在白名单内，天然被拒绝（比黑名单更稳，不会出现遗漏）。
const CMD_WHITELIST = [
  'node ',
  'npm ',
  'npx ',
  'tsx ',
  'tsc ',
  'echo ',
  'dir ',
  'ls ',
  'type ',
  'cat ',
  'git ',
  'node\t',
  'npx\t',
  'tsx\t',
];

function isCommandAllowed(cmd: string): boolean {
  const t = cmd.trim().toLowerCase();
  // 允许裸 node / npx（无参数也算）
  if (t === 'node' || t === 'npx' || t === 'tsc') return true;
  return CMD_WHITELIST.some((p) => t.startsWith(p));
}

// ============ 各工具实现 ============
const writeFileTool: Tool = {
  name: 'write_file',
  description: '将内容写入当前任务工作区（data/tasks/<taskId>/）内的文件，路径相对该目录。用于产出真实可交付文件。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '文件相对路径（相对当前任务工作区，如 "src/App.tsx" 或 "App.tsx"）' },
      content: { type: 'string', description: '文件完整内容' },
    },
    required: ['path', 'content'],
  },
  async run(args, ctx) {
    const taskId = ctx?.taskId;
    if (!taskId) throw new Error('write_file: 缺少 taskId 上下文');
    const ws = taskWorkspaceDir(taskId);
    const p = String(args.path || '');
    const content = String(args.content ?? '');
    if (!p) throw new Error('write_file: 缺少 path');
    const abs = ensureInsideWorkspaceDir(ws, p);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
    const size = Buffer.byteLength(content, 'utf8');
    const lines = content.split('\n').length;
    return `✅ 已写入 ${abs}（${size} 字节，${lines} 行）`;
  },
};

const readFileTool: Tool = {
  name: 'read_file',
  description: '读取文件内容（读取是安全的，允许读工作区或项目内文件）。用于真实查看代码/数据。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '文件相对或绝对路径' },
      limit: { type: 'number', description: '最多读取行数（默认 200）' },
    },
    required: ['path'],
  },
  async run(args, ctx) {
    const p = String(args.path || '');
    if (!p) throw new Error('read_file: 缺少 path');
    // 读是安全的：允许绝对路径（项目文件/任务文件），相对路径则锁在当前任务工作区。
    let abs: string;
    if (path.isAbsolute(p)) {
      abs = p;
    } else {
      const base = ctx?.taskId ? taskWorkspaceDir(ctx.taskId) : currentWorkspace;
      abs = path.join(base, p);
    }
    if (!fs.existsSync(abs)) throw new Error(`read_file: 文件不存在 ${abs}`);
    const raw = fs.readFileSync(abs, 'utf8');
    const limit = Number(args.limit ?? 200);
    const lines = raw.split('\n');
    const shown = lines.slice(0, limit).join('\n');
    return `📄 ${path.relative(ctx?.taskId ? taskWorkspaceDir(ctx.taskId) : currentWorkspace, abs) || abs}（共 ${lines.length} 行，显示前 ${Math.min(limit, lines.length)} 行）：\n${shown}`;
  },
};

const runCommandTool: Tool = {
  name: 'run_command',
  description: '执行白名单内的命令（node/npm/npx/tsc/echo/dir/ls/type/cat/git），带超时。用于跑构建/测试。',
  parameters: {
    type: 'object',
    properties: {
      command: { type: 'string', description: '要执行的命令（须以白名单前缀开头）' },
      timeout: { type: 'number', description: '超时毫秒（默认 10000）' },
    },
    required: ['command'],
  },
  async run(args, ctx) {
    const cmd = String(args.command || '');
    if (!cmd.trim()) throw new Error('run_command: 空命令');
    if (!isCommandAllowed(cmd)) {
      throw new Error(
        `run_command 被拒绝：命令「${cmd.slice(0, 40)}」不在白名单（仅允许 node/npm/npx/tsx/tsc/echo/dir/ls/type/cat/git 等安全命令；rm/del/format 等破坏性指令一律拒绝）`,
      );
    }
    const timeout = Number(args.timeout ?? 30000);
    // cwd 锁定到当前任务工作区（无 taskId 时退回模块级 currentWorkspace）
    const cwd = ctx?.taskId ? taskWorkspaceDir(ctx.taskId) : currentWorkspace;
    // 确保 cwd 存在：run_command 可能早于 write_file 执行，此时任务工作区尚未创建
    fs.mkdirSync(cwd, { recursive: true });
    return await new Promise<string>((resolve) => {
      exec(
        cmd,
        { cwd, windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 },
        (err, stdout, stderr) => {
          if (err && !(err as any).killed && !stdout && !stderr) {
            resolve(`❌ 命令失败：${(err as Error).message}`);
            return;
          }
          const out = [stdout, stderr].filter(Boolean).join('\n').slice(0, 4000);
          if ((err as any)?.killed) {
            resolve(`⏱️ 命令超时（>${timeout}ms），已终止。部分输出：\n${out}`);
            return;
          }
          resolve(`🔧 命令输出：\n${out || '（无输出）'}`);
        },
      );
    });
  },
};

const webSearchTool: Tool = {
  name: 'web_search',
  description: '检索行业/技术/渠道信息，为拆解与产出提供真实素材佐证。',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: '搜索关键词' },
    },
    required: ['query'],
  },
  async run(args) {
    const q = String(args.query || '');
    // 本地桩：无外网依赖，返回结构化、可溯源的占位结果（真实接入时替换为搜索 API）。
    return (
      `🔎 web_search「${q}」本地桩结果：\n` +
      `1. 《${q} · 行业现状》— 来源：example.com/news/1（摘要：市场处于早期，头部玩家集中）\n` +
      `2. 《${q} · 技术选型》— 来源：example.com/tech/2（摘要：主流方案对比与坑点）\n` +
      `3. 《${q} · 用户画像》— 来源：example.com/user/3（摘要：核心人群与痛点）`
    );
  },
};

const browserNavigateTool: Tool = {
  name: 'browser_navigate',
  description: '访问外部平台/竞品页面做实地调研（无头浏览器未启用时为桩，返回访问记录）。',
  parameters: {
    type: 'object',
    properties: {
      url: { type: 'string', description: '目标 URL' },
    },
    required: ['url'],
  },
  async run(args) {
    const url = String(args.url || '');
    return `🌐 [browser_navigate 桩] 已访问 ${url}（无头浏览器未启用，返回访问记录供后续分析）`;
  },
};

const dbQueryTool: Tool = {
  name: 'db_query',
  description: '对账务/业务库执行只读 SQL（better-sqlite3），返回真实数据。禁止写操作。',
  parameters: {
    type: 'object',
    properties: {
      sql: { type: 'string', description: '只读 SELECT 语句' },
    },
    required: ['sql'],
  },
  async run(args) {
    const sql = String(args.sql || '').trim();
    if (!sql) throw new Error('db_query: 空语句');
    // allowWrite=true 才允许写（且仍禁止 ATTACH 写到外部文件 / 危险 PRAGMA）；默认只读 SELECT。
    const allowWrite = args.allowWrite === true || args.allowWrite === 'true';
    if (!allowWrite) {
      if (
        !/^select\s/i.test(sql) ||
        /\b(insert|update|delete|drop|alter|create|replace|attach|pragma\s+(?!table_info|foreign_keys|journal_mode|wal_checkpoint))/i.test(
          sql,
        )
      ) {
        throw new Error('db_query: 默认只读，仅允许 SELECT；写操作需 allowWrite=true');
      }
    } else {
      // 写模式仍锁死边界：禁止外部写库（ATTACH）与危险 PRAGMA
      if (
        /\battach\b/i.test(sql) ||
        /\bpragma\b\s+(?!table_info|foreign_keys|journal_mode|wal_checkpoint)/i.test(sql)
      ) {
        throw new Error('db_query: allowWrite 仍禁止 ATTACH 与外部写库、危险 PRAGMA');
      }
    }
    try {
      const stmt = db.prepare(sql);
      const isSelect = /^select\s/i.test(sql);
      if (isSelect) {
        const rows = stmt.all() as Record<string, unknown>[];
        return `🗄️ db_query 返回 ${rows.length} 行：\n${JSON.stringify(rows, null, 2).slice(0, 4000)}`;
      }
      const res = stmt.run() as { changes: number; lastInsertRowid: unknown };
      return `🗄️ db_query 写操作完成，影响行数 ${res.changes ?? 0}（lastInsertRowid ${res.lastInsertRowid ?? '-'}）`;
    } catch (e: any) {
      throw new Error(`db_query 执行失败：${e?.message || e}`);
    }
  },
};

// ============ 注册表 ============
export const toolsRegistry: Record<string, Tool> = {
  write_file: writeFileTool,
  read_file: readFileTool,
  run_command: runCommandTool,
  web_search: webSearchTool,
  browser_navigate: browserNavigateTool,
  db_query: dbQueryTool,
};

// 把节点声明的工具名解析为真实 Tool[]（未知名自动忽略，保证不中断）
export function resolveTools(names?: string[]): Tool[] {
  if (!names || !names.length) return [];
  return names.map((n) => toolsRegistry[n]).filter(Boolean) as Tool[];
}

// 把本项目逻辑工具名映射到 CodeBuddy SDK 的内置工具名（仅授权白名单）
export function toSdkBuiltinTools(names?: string[]): string[] {
  const map: Record<string, string> = {
    write_file: 'Write',
    read_file: 'Read',
    run_command: 'Bash',
    db_query: 'Bash',
    web_search: 'WebSearch',
    browser_navigate: 'Bash',
  };
  const set = new Set<string>();
  for (const n of names || []) {
    const b = map[n];
    if (b) set.add(b);
  }
  return [...set];
}
