package com.xxl.ai.api.business.harness.loop;

/**
 * 对话 SSE 事件类型（与前端 config/streamEvent.ts#CHAT_STREAM_EVENT 一一对应）
 *
 * @author xxl-ai 2026-12-06
 */
public enum ChatStreamEventEnum {

    /** 结果流标识（连接建立即下发） */
    STREAM("stream"),
    /** 思考过程增量（JSON：eventId/stepNo/delta） */
    THINKING("thinking"),
    /** 回复内容增量 */
    MESSAGE("message"),
    /** 运行提示（JSON：eventId/stepNo/text） */
    NOTICE("notice"),
    /** 工具调用轨迹（JSON：id/name/status/args/result/durationMs） */
    TOOL("tool"),
    /** RAG 引用来源列表（JSON 数组） */
    REFERENCE("reference"),
    /** Token 消耗统计更新（JSON 对象） */
    USAGE("usage"),
    /** 本轮新产生的交付物产物列表（JSON 数组） */
    ARTIFACT("artifact"),
    /** 对话意图澄清追问交互卡（[FEAT-016] HITL P0） */
    INTERACTION("interaction"),
    /** 完整全链路 Trace 汇总（JSON 对象） */
    TRACE("trace"),
    /** 失败重试提示（JSON：eventId/stepNo/text） */
    RETRY("retry"),
    /** 会话状态快照（JSON：sessionId/status） */
    SESSION("session"),
    /** 空闲心跳 */
    PING("ping"),
    /** 终态（生成结束，内容为空） */
    DONE("done"),
    /** 终态（生成失败，data 为错误提示） */
    ERROR("error");

    private final String code;

    ChatStreamEventEnum(String code) {
        this.code = code;
    }

    public String getCode() {
        return code;
    }

}
