SET NAMES utf8mb4;

-- ====================================================================
-- XXL-AI 同步上游 1.9.1-SNAPSHOT 幂等增量升级补丁（兼容 dev-cloud 共库）
-- 说明：
--   1. xxl_ai_supplier_model 新增 context_window 字段并更新 type 注释；
--   2. xxl_ai_agent 将 tool_types 调整为可空选填（NULL DEFAULT NULL）；
--   3. xxl_ai_session 新增 status / metrics_json / context_json；
--   4. 新建 xxl_ai_session_message（含自研 ext_json）与 xxl_ai_session_event；
--   5. 保留旧表 xxl_ai_session_msg 不删除，以兼容 dev-cloud 分支共存，
--      并当 xxl_ai_session_message 为空时幂等迁移存量消息。
-- ====================================================================

DROP PROCEDURE IF EXISTS `xxl_ai_upgrade_1_9_1`;
DELIMITER $$
CREATE PROCEDURE `xxl_ai_upgrade_1_9_1`()
BEGIN
    DECLARE v_db VARCHAR(128);
    DECLARE v_old_msg_exists INT DEFAULT 0;
    DECLARE v_new_msg_count INT DEFAULT 0;
    SET v_db = DATABASE();

    -- 1、xxl_ai_supplier_model.context_window & type 注释
    IF NOT EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = v_db AND TABLE_NAME = 'xxl_ai_supplier_model' AND COLUMN_NAME = 'context_window'
    ) THEN
        ALTER TABLE `xxl_ai_supplier_model`
            ADD COLUMN `context_window` INT NOT NULL DEFAULT 1000000
            COMMENT '上下文窗口（Token）' AFTER `type`;
    END IF;

    ALTER TABLE `xxl_ai_supplier_model`
        MODIFY COLUMN `type` TINYINT NOT NULL DEFAULT 0
        COMMENT '类型：0-对话、1-嵌入、2-通用、3-文生图';

    -- 2、xxl_ai_agent.tool_types 改为选填可空
    IF EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = v_db AND TABLE_NAME = 'xxl_ai_agent' AND COLUMN_NAME = 'tool_types'
    ) THEN
        ALTER TABLE `xxl_ai_agent`
            MODIFY COLUMN `tool_types` VARCHAR(200) NULL DEFAULT NULL
            COMMENT '内置工具类型集合(逗号分隔)';
    END IF;

    -- 3、xxl_ai_session.status / metrics_json / context_json
    IF NOT EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = v_db AND TABLE_NAME = 'xxl_ai_session' AND COLUMN_NAME = 'status'
    ) THEN
        ALTER TABLE `xxl_ai_session`
            ADD COLUMN `status` VARCHAR(16) NOT NULL DEFAULT 'idle'
            COMMENT '会话状态：idle-空闲、running-生成中、completed-完成、failed-失败、aborted-中断' AFTER `title`;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = v_db AND TABLE_NAME = 'xxl_ai_session' AND COLUMN_NAME = 'metrics_json'
    ) THEN
        ALTER TABLE `xxl_ai_session`
            ADD COLUMN `metrics_json` LONGTEXT NULL DEFAULT NULL
            COMMENT '会话指标快照（JSON：turns/steps/modelMs/toolMs/*Tokens/lastEventId）' AFTER `status`;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = v_db AND TABLE_NAME = 'xxl_ai_session' AND COLUMN_NAME = 'context_json'
    ) THEN
        ALTER TABLE `xxl_ai_session`
            ADD COLUMN `context_json` LONGTEXT NULL DEFAULT NULL
            COMMENT '最近上下文快照（JSON：used/window）' AFTER `metrics_json`;
    END IF;

    -- 4、新建 Agent 会话消息表（兼容保留自研 ext_json）
    CREATE TABLE IF NOT EXISTS `xxl_ai_session_message` (
        `id`                BIGINT      NOT NULL            AUTO_INCREMENT,
        `session_id`        BIGINT      NOT NULL            COMMENT '会话ID',
        `parent_message_id` BIGINT      NOT NULL DEFAULT 0  COMMENT '助手消息指向本轮用户消息；用户消息为0',
        `role`              VARCHAR(10) NOT NULL            COMMENT '角色：user/assistant',
        `status`            VARCHAR(16) NOT NULL            COMMENT '消息状态：completed/running/success/error/aborted/truncated',
        `content`           TEXT        NOT NULL            COMMENT '用户输入 / 助手最终输出',
        `attachments_json`  TEXT        NULL DEFAULT NULL   COMMENT '用户消息附件（JSON：name/path/size/kind，path为工作区相对路径）',
        `error`             TEXT        NULL DEFAULT NULL   COMMENT '失败原因（可空）',
        `ext_json`          MEDIUMTEXT  NULL DEFAULT NULL   COMMENT '扩展信息(JSON：runMeta/tokenUsage/references/toolTraces/spans/logs/artifacts/interaction)',
        `started_at`        DATETIME    NULL DEFAULT NULL   COMMENT '轮次开始时间（助手消息）',
        `ended_at`          DATETIME    NULL DEFAULT NULL   COMMENT '轮次结束时间（助手消息）',
        `add_time`          DATETIME    NOT NULL            COMMENT '新增时间',
        `update_time`       DATETIME    NOT NULL            COMMENT '更新时间',
        PRIMARY KEY (`id`),
        KEY `i_session_id` (`session_id`),
        KEY `i_parent_message_id` (`parent_message_id`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Agent会话消息表';

    -- 5、同步补齐已存在 xxl_ai_session_message 时缺失的 ext_json 列（防早建表无该列）
    IF NOT EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = v_db AND TABLE_NAME = 'xxl_ai_session_message' AND COLUMN_NAME = 'ext_json'
    ) THEN
        ALTER TABLE `xxl_ai_session_message`
            ADD COLUMN `ext_json` MEDIUMTEXT NULL DEFAULT NULL
            COMMENT '扩展信息(JSON：runMeta/tokenUsage/references/toolTraces/spans/logs/artifacts/interaction)' AFTER `error`;
    END IF;

    -- 6、新建 Agent 会话事件表
    CREATE TABLE IF NOT EXISTS `xxl_ai_session_event` (
        `id`            BIGINT      NOT NULL            AUTO_INCREMENT,
        `session_id`    BIGINT      NOT NULL            COMMENT '会话ID',
        `message_id`    BIGINT      NOT NULL            COMMENT '所属助手消息ID',
        `event_type`    VARCHAR(10) NOT NULL            COMMENT '事件类型：model/tool/notice/retry/error',
        `status`        VARCHAR(16) NOT NULL DEFAULT 'running' COMMENT '事件状态：running/success/error/aborted',
        `step_no`       INT         NOT NULL DEFAULT 0  COMMENT '一轮内逻辑模型步骤（仅真实模型响应计步）',
        `notice`        TEXT        NULL DEFAULT NULL   COMMENT 'notice/retry=提示文本',
        `error`         TEXT        NULL DEFAULT NULL   COMMENT 'error=错误文本',
        `llm_data`      LONGTEXT    NULL DEFAULT NULL   COMMENT '模型步骤数据（JSON：request/reasoning/response/上下文）',
        `tool_data`     LONGTEXT    NULL DEFAULT NULL   COMMENT '工具调用数据（JSON：name/label/args/result/details）',
        `token_data`    LONGTEXT    NULL DEFAULT NULL   COMMENT 'Token 数据（JSON：input/output/totalTokens/cacheRead/cacheWrite）',
        `duration_ms`   BIGINT      NOT NULL DEFAULT 0  COMMENT '步骤/工具耗时（毫秒）',
        `started_at`    DATETIME    NULL DEFAULT NULL   COMMENT '事件开始时间',
        `ended_at`      DATETIME    NULL DEFAULT NULL   COMMENT '事件结束时间',
        `add_time`      DATETIME    NOT NULL            COMMENT '新增时间',
        `update_time`   DATETIME    NOT NULL            COMMENT '更新时间',
        PRIMARY KEY (`id`),
        KEY `i_session_id` (`session_id`),
        KEY `i_message_id` (`message_id`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Agent会话事件表';

    -- 7、幂等迁移旧表 xxl_ai_session_msg 存量消息至 xxl_ai_session_message（仅新表为空时执行，旧表保留不删）
    SELECT COUNT(*) INTO v_old_msg_exists
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = v_db AND TABLE_NAME = 'xxl_ai_session_msg';

    SELECT COUNT(*) INTO v_new_msg_count
    FROM `xxl_ai_session_message`;

    IF v_old_msg_exists > 0 AND v_new_msg_count = 0 THEN
        INSERT INTO `xxl_ai_session_message` (
            `id`, `session_id`, `parent_message_id`, `role`, `status`, `content`,
            `attachments_json`, `error`, `ext_json`, `started_at`, `ended_at`, `add_time`, `update_time`
        )
        SELECT
            m.`id`,
            m.`session_id`,
            CASE
                WHEN m.`role` = 'user' THEN 0
                ELSE COALESCE((
                    SELECT MAX(u.`id`)
                    FROM `xxl_ai_session_msg` u
                    WHERE u.`session_id` = m.`session_id` AND u.`role` = 'user' AND u.`id` < m.`id`
                ), 0)
            END AS `parent_message_id`,
            m.`role`,
            CASE
                WHEN m.`role` = 'user' THEN 'completed'
                WHEN m.`status` = 0 THEN 'running'
                WHEN m.`status` = 1 THEN 'success'
                WHEN m.`status` = 2 THEN 'error'
                WHEN m.`status` = 3 THEN 'aborted'
                WHEN m.`status` = 4 THEN 'truncated'
                ELSE 'success'
            END AS `status`,
            m.`content`,
            NULL AS `attachments_json`,
            NULL AS `error`,
            m.`ext_json`,
            CASE WHEN m.`role` = 'assistant' THEN m.`add_time` ELSE NULL END AS `started_at`,
            CASE WHEN m.`role` = 'assistant' AND m.`status` <> 0 THEN m.`update_time` ELSE NULL END AS `ended_at`,
            m.`add_time`,
            m.`update_time`
        FROM `xxl_ai_session_msg` m
        ORDER BY m.`id` ASC;
    END IF;
END$$
DELIMITER ;

CALL `xxl_ai_upgrade_1_9_1`();
DROP PROCEDURE IF EXISTS `xxl_ai_upgrade_1_9_1`;
