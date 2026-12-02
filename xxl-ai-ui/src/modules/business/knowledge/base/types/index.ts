/**
 * @fileoverview KnowledgeBase 类型定义
 * @description 实体、查询、表单与检索命中类型，对应后端 KnowledgeBase / KnowledgeBaseDTO
 * @author xuxueli 2026-11-22
 */

/** 知识库实体（对应后端 KnowledgeBase / KnowledgeBaseDTO） */
export interface KnowledgeBase {
  /** 主键 */
  id?: number
  /** 业务空间 ID */
  spaceId?: number
  /** 知识库名称 */
  name?: string
  /** 描述 */
  description?: string
  /** 向量化供应商 ID */
  embedSupplierId?: number
  /** 向量化模型 ID */
  embedModelId?: number
  /** 分片大小 */
  chunkSize?: number
  /** 分片重叠 */
  chunkOverlap?: number
  /** 检索数量 */
  topK?: number
  /** 相似度阈值 (0.00-1.00，默认 0.40) */
  similarityThreshold?: number
  /** 状态：0-正常、1-停用 */
  status?: number
  /** 添加时间 */
  addTime?: string
  /** 更新时间 */
  updateTime?: string
  [key: string]: unknown
}

/** 搜索栏查询参数（含分页，前端表单形态） */
export interface KnowledgeBaseQuery {
  /** 当前页码 */
  pageNum: number
  /** 每页条数 */
  pageSize: number
  /** 知识库名称，模糊匹配 */
  name?: string
  /** 状态筛选，-1 表示全部 */
  status?: number
}

/** 新增/修改表单：复用实体中的可编辑字段 */
export type KnowledgeBaseForm = Pick<
  KnowledgeBase,
  | 'id'
  | 'name'
  | 'description'
  | 'embedSupplierId'
  | 'embedModelId'
  | 'chunkSize'
  | 'chunkOverlap'
  | 'topK'
  | 'similarityThreshold'
  | 'status'
>

/** 检索命中项（多路召回 + RRF 融合打分透视） */
export interface KnowledgeHit {
  /** 命中文本 */
  text: string
  /** 文档 ID */
  docId: number
  /** 文档名称 */
  docName?: string
  /** 分片序号 */
  chunkIndex: number
  /** 相似度分数 */
  score: number
  matchType?: 'HYBRID' | 'VECTOR' | 'BM25'
  vectorScore?: number
  bm25Score?: number
  bm25NormScore?: number
  rrfScore?: number
  qaChunk?: boolean
  threshold?: number
  passed?: boolean
  [key: string]: unknown
}
