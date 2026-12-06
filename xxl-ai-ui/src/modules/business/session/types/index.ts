/**
 * @fileoverview Session 类型定义
 * @description 对话、消息、全链路可观测模型与管理端列表类型，对应后端 Session / SessionMsg / SessionDTO
 * @author xuxueli 2026-11-22
 */

/** Run 状态机与基础耗时指标 */
export interface RunMeta {
  runId: number
  sessionId: number
  agentId: number
  supplierId?: number
  supplierName?: string
  modelId?: number
  modelName?: string
  state: 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | string
  startTime: number
  firstTokenTime?: number
  endTime?: number
  ttftMs?: number
  totalElapsedMs?: number
  errorMsg?: string
  workerNode?: string
  promptVariables?: Record<string, string>
}

/** Token 消耗统计（多轮 ReAct 累加） */
export interface TokenUsage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
  rounds: number
  estimated?: boolean
}

/** RAG 检索引用来源项 */
export interface RagReference {
  kbId: number
  kbName: string
  docId: number
  docName: string
  chunkIndex: number
  score: number
  content: string
}

/** SubAgent 并行子任务追踪明细（[FEAT-013]） */
export interface SubTaskTraceItem {
  agentId: number
  roleName: string
  mode?: 'SPECIALIST' | 'DECOMPOSE' | string
  status: 'RUNNING' | 'SUCCESS' | 'ERROR' | 'CANCELLED' | string
  elapsedMs?: number
  detail?: string
}

/** 工具调用证据链记录 */
export interface ToolTraceItem {
  callId: string
  toolName: string
  toolType: 'MCP' | 'SKILL' | 'EXEC' | 'SUBAGENT' | 'SUBAGENT_MCP' | 'INTERACTION' | string
  arguments?: string
  resultSummary?: string
  status: 'RUNNING' | 'SUCCESS' | 'ERROR' | 'CANCELLED' | 'BLOCKED' | string
  errorMsg?: string
  startTime: number
  endTime?: number
  elapsedMs?: number
  subTasks?: SubTaskTraceItem[]
}

/** 时延瀑布图阶段 Span */
export interface TraceSpan {
  spanId: string
  stage: 'context' | 'memory' | 'rag' | 'llm' | 'tool' | string
  name: string
  status: 'RUNNING' | 'SUCCESS' | 'ERROR' | 'SKIPPED' | string
  startTime: number
  endTime?: number
  elapsedMs?: number
  detail?: string
}

/** 实时执行日志流条目 */
export interface TraceLogEntry {
  time: string
  timestamp: number
  level: 'INFO' | 'WARN' | 'ERROR' | string
  stage: string
  message: string
}

/** Agent 交付物产物归档项（[FEAT-005]） */
export interface ArtifactItem {
  artifactId: string
  fileName: string
  storedName?: string
  relativePath?: string
  ext: 'sql' | 'html' | 'csv' | 'md' | string
  contentType?: string
  sizeBytes: number
  createdTime?: number
}

/** 交付物产物在线预览响应 DTO */
export interface ArtifactPreviewDTO {
  artifactId: string
  fileName: string
  ext: string
  sizeBytes: number
  truncated: boolean
  content: string
  createdTime?: number
}

/** 单个意图澄清问题项（[FEAT-016] HITL P0） */
export interface InteractionQuestion {
  questionId: string
  question: string
  options?: string[]
  multiSelect?: boolean
  allowOther?: boolean
}

/** 对话交互追问载荷（[FEAT-016] HITL P0） */
export interface InteractionPayload {
  type: 'ask_user' | string
  status: 'PENDING' | 'ANSWERED' | string
  questions: InteractionQuestion[]
}

/** 助手消息 ext_json 反序列化后的结构化扩展对象 */
export interface SessionMsgExt {
  runMeta?: RunMeta
  tokenUsage?: TokenUsage
  references?: RagReference[]
  toolTraces?: ToolTraceItem[]
  spans?: TraceSpan[]
  logs?: TraceLogEntry[]
  artifacts?: ArtifactItem[]
  interaction?: InteractionPayload
}

/**
 * 安全解析助手消息 extJson 字段
 */
export function parseSessionMsgExt(extJson?: string): SessionMsgExt | undefined {
  if (!extJson || !extJson.trim()) {
    return undefined
  }
  try {
    return JSON.parse(extJson) as SessionMsgExt
  } catch (e) {
    return undefined
  }
}

/** 对话（对应后端 Session 实体） */
export interface Session {
  /** 主键 */
  id: number
  /** Agent ID */
  agentId?: number
  /** 访客标识 */
  visitorId: string
  /** 对话标题 */
  title: string
  /** 添加时间 */
  addTime?: string
  /** 更新时间 */
  updateTime?: string
  /** 会话状态：idle-空闲 / running-生成中（后端按消息状态派生） */
  status?: string
  [key: string]: unknown
}

/** 对话消息（对应后端 SessionMsg 实体） */
export interface SessionMsg {
  /** 主键 */
  id?: number
  /** 对话 ID */
  sessionId?: number
  /** 角色：user-用户、assistant-助手 */
  role: string
  /** 思考过程（推理模型 reasoning_content，可空） */
  reasoning?: string
  /** 消息内容 */
  content: string
  /** 扩展信息 JSON 字符串（承载 runMeta/tokenUsage/references/toolTraces/spans/logs/artifacts） */
  extJson?: string
  /** 执行过程片段（JSON：思考/工具/正文，按发生顺序；助手消息） */
  parts?: string
  /** 本轮 Token 用量（JSON：input/output/totalTokens/cacheRead/cacheWrite） */
  usage?: string
  /** 本轮模型响应次数 */
  steps?: number
  /** 状态：0-生成中、1-完成、2-失败、3-中断、4-截断（生成中可据消息 ID 断点续传） */
  status?: number
  /** 添加时间 */
  addTime?: string
  /** 更新时间 */
  updateTime?: string
  [key: string]: unknown
}

/** 管理端对话列表项（含所属 Agent 名称） */
export interface SessionDTO {
  /** 主键 */
  id: number
  /** Agent ID */
  agentId?: number
  /** Agent 名称 */
  agentName?: string
  /** 访客标识 */
  visitorId: string
  /** 对话标题 */
  title: string
  /** 添加时间 */
  addTime?: string
  /** 更新时间 */
  updateTime?: string
  [key: string]: unknown
}

/** 管理端对话列表搜索栏参数（含分页） */
export interface SessionQuery {
  /** 当前页码 */
  pageNum: number
  /** 每页条数 */
  pageSize: number
  /** Agent 筛选，<=0 表示全部 */
  agentId?: number
  /** 对话标题，模糊匹配 */
  title?: string
  /** 访客标识，模糊匹配 */
  visitorId?: string
}

/** 对话消息分页查询参数（含分页） */
export interface SessionMsgQuery {
  /** 对话 ID */
  sessionId: number
  /** Agent ID（用于后端校验归属） */
  agentId?: number
  /** 当前页码 */
  pageNum: number
  /** 每页条数 */
  pageSize: number
}
