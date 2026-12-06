SET NAMES utf8mb4;

-- ====================================================================
-- XXL-AI HITL 阶段一（P0 + P0.5）数据库补丁
-- 表：xxl_ai_agent 追加 ask_user_status 字段（默认 0 关闭，零存量破坏）
-- ====================================================================

ALTER TABLE `xxl_ai_agent`
    ADD COLUMN `ask_user_status` TINYINT NOT NULL DEFAULT 0 COMMENT '对话意图澄清追问开关：0-关闭、1-开启' AFTER `memory_status`;
