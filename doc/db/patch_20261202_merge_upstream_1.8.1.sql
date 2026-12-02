SET NAMES utf8mb4;

-- ====================================================================
-- XXL-AI 同步上游 1.8.1-SNAPSHOT 幂等增量升级补丁
-- 说明：
--   1. 为 xxl_ai_agent 补充内置工具类型字段 tool_types；
--   2. 新增访客表 xxl_ai_visitor；
--   3. 为 xxl_ai_session_msg 补充 turn_parts / turn_usage / turn_steps 并更新 status 注释；
--   4. 增量补齐上游新版预设模型供应商（按名称判重，不覆盖已有供应商 Key）。
-- ====================================================================

DROP PROCEDURE IF EXISTS `xxl_ai_upgrade_1_8_1`;
DELIMITER $$
CREATE PROCEDURE `xxl_ai_upgrade_1_8_1`()
BEGIN
    DECLARE v_db VARCHAR(128);
    SET v_db = DATABASE();

    -- 1、xxl_ai_agent.tool_types
    IF NOT EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = v_db AND TABLE_NAME = 'xxl_ai_agent' AND COLUMN_NAME = 'tool_types'
    ) THEN
        ALTER TABLE `xxl_ai_agent`
            ADD COLUMN `tool_types` VARCHAR(200) NOT NULL DEFAULT 'fs,shell'
            COMMENT '内置工具类型集合(逗号分隔，如 fs,shell)' AFTER `skill_ids`;
    END IF;

    -- 2、xxl_ai_session_msg.turn_parts
    IF NOT EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = v_db AND TABLE_NAME = 'xxl_ai_session_msg' AND COLUMN_NAME = 'turn_parts'
    ) THEN
        ALTER TABLE `xxl_ai_session_msg`
            ADD COLUMN `turn_parts` LONGTEXT NULL DEFAULT NULL
            COMMENT '本轮执行过程片段（JSON：思考/工具/正文，按发生顺序）' AFTER `content`;
    END IF;

    -- 3、xxl_ai_session_msg.turn_usage
    IF NOT EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = v_db AND TABLE_NAME = 'xxl_ai_session_msg' AND COLUMN_NAME = 'turn_usage'
    ) THEN
        ALTER TABLE `xxl_ai_session_msg`
            ADD COLUMN `turn_usage` LONGTEXT NULL DEFAULT NULL
            COMMENT '本轮 Token 用量（JSON：input/output/totalTokens/cacheRead/cacheWrite）' AFTER `turn_parts`;
    END IF;

    -- 4、xxl_ai_session_msg.turn_steps
    IF NOT EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = v_db AND TABLE_NAME = 'xxl_ai_session_msg' AND COLUMN_NAME = 'turn_steps'
    ) THEN
        ALTER TABLE `xxl_ai_session_msg`
            ADD COLUMN `turn_steps` INT NOT NULL DEFAULT 0
            COMMENT '本轮模型响应次数' AFTER `turn_usage`;
    END IF;

    -- 5、更新 xxl_ai_session_msg.status 注释（0-生成中、1-完成、2-失败、3-中断、4-截断）
    ALTER TABLE `xxl_ai_session_msg`
        MODIFY COLUMN `status` TINYINT NOT NULL DEFAULT 1
        COMMENT '状态：0-生成中、1-完成、2-失败、3-中断、4-截断（助手消息ID复用为结果流标识）';
END$$
DELIMITER ;

CALL `xxl_ai_upgrade_1_8_1`();
DROP PROCEDURE IF EXISTS `xxl_ai_upgrade_1_8_1`;

-- 6、访客表
CREATE TABLE IF NOT EXISTS `xxl_ai_visitor` (
    `id`            BIGINT          NOT NULL            AUTO_INCREMENT,
    `visitor_id`    VARCHAR(64)     NOT NULL            COMMENT '访客标识',
    `add_time`      DATETIME        NOT NULL            COMMENT '首次访问时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `i_visitor_id` (`visitor_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='访客表';

-- 7、按名称幂等补充上游预设供应商（不覆盖已有供应商 API Key 与 ID）
INSERT INTO `xxl_ai_supplier` (`space_id`, `name`, `base_url`, `api_key`, `headers`, `status`, `remark`, `add_time`, `update_time`)
SELECT 1, v.`name`, v.`base_url`, '', v.`headers`, 0, v.`remark`, NOW(), NOW()
FROM (
    SELECT 'OpenRouter' AS `name`, 'https://openrouter.ai/api/v1' AS `base_url`, NULL AS `headers`, 'OpenRouter 聚合模型' AS `remark`
    UNION ALL SELECT '阿里云百炼', 'https://dashscope.aliyuncs.com/compatible-mode/v1', NULL, '阿里云百炼（通义千问）模型'
    UNION ALL SELECT '火山方舟', 'https://ark.cn-beijing.volces.com/api/v3', NULL, '火山方舟（豆包）模型'
    UNION ALL SELECT '硅基流动', 'https://api.siliconflow.cn/v1', NULL, '硅基流动（SiliconFlow）模型'
    UNION ALL SELECT '月之暗面Kimi', 'https://api.moonshot.cn/v1', NULL, 'Moonshot Kimi 模型（国际站使用 api.moonshot.ai）'
) AS v
WHERE NOT EXISTS (
    SELECT 1 FROM `xxl_ai_supplier` s WHERE s.`space_id` = 1 AND s.`name` = v.`name`
);
