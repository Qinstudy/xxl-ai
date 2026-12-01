package com.xxl.ai.api.business.harness.chat;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.JsonPrimitive;
import com.xxl.tool.core.StringTool;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 免登公开端高危工具调用物理阻断守卫（harness，[FEAT-016] HITL P0.5）
 *
 * 定位：
 *  1、配合 {@link ObservableToolCallback} 在调用底层 {@code delegate.call(...)} 前执行强制门禁，
 *     避免匿名访客通过 Prompt 注入诱使模型执行写库 SQL 或破坏性系统命令；
 *  2、命中高危规则时返回明确只读拒绝决策，由调用装饰器短路返回给模型，不抛出异常炸毁 SSE 流，也不向匿名访客弹出高危自批卡片；
 *  3、内置 SQL 注释/单引号字面量剥离与信任白名单机制，避免误伤包含 'delete' 等查询条件值的合法只读检索。
 *
 * @author xxl-ai 2026-12-01
 */
@Component
public class ToolApprovalGuard {

    /** 标准化只读拒绝错误前缀（可供模型识别并告知用户） */
    public static final String DENIED_PREFIX = "PERMISSION_DENIED_READONLY";

    /** 运行域身份模式 */
    public enum AccessMode {
        PUBLIC_ANON,       /* 免登公开访客端 */
        ADMIN_DEBUG,       /* 管理后台已登录调试态 */
        AUTHENTICATED_SSO  /* 已接入实名认证域 */
    }

    /** 守卫判定结果 */
    public record GuardDecision(boolean allowed, String ruleCode, String reason) {
        public static GuardDecision allow() {
            return new GuardDecision(true, null, null);
        }

        public static GuardDecision deny(String ruleCode, String reason) {
            return new GuardDecision(false, ruleCode, reason);
        }
    }

    /** 默认只读策略标识 */
    private static final String MODE_READ_ONLY = "READ_ONLY";

    /** 始终放行的纯交互/只读内置工具名 */
    private static final Set<String> SAFE_READ_ONLY_TOOLS = Set.of(
            "ask_user", "glob", "grep", "list_directory", "read_file", "view_file", "read"
    );

    /** 高危 SQL 参数常见 JSON 键名（优先按 SQL 解析） */
    private static final Set<String> SQL_ARG_KEYS = Set.of(
            "sql", "query", "statement", "stmt", "script", "code", "ddl", "dml"
    );

    /** Shell 命令常见 JSON 键名 */
    private static final Set<String> SHELL_ARG_KEYS = Set.of(
            "command", "cmd", "script", "bash", "shell"
    );

    /** 明显高危破坏性工具动作名前缀 */
    private static final Pattern HIGH_RISK_TOOL_NAME_PATTERN = Pattern.compile(
            "^(delete|drop|truncate|destroy|purge|remove|rm|rmdir|wipe)(?:$|[_\\-])"
                    + "|^(run_shell|execute_command|bash_exec|shell_exec)$",
            Pattern.CASE_INSENSITIVE
    );

    /** MySQL 条件执行注释（需先解包内部 SQL 再执行常规注释剥离，防版本号条件注释绕过） */
    private static final Pattern SQL_MYSQL_EXEC_COMMENT = Pattern.compile("/\\*!\\d*([\\s\\S]*?)\\*/");
    /** SQL 块注释 / 行注释 */
    private static final Pattern SQL_BLOCK_COMMENT = Pattern.compile("/\\*[\\s\\S]*?\\*/");
    private static final Pattern SQL_LINE_COMMENT = Pattern.compile("(?m)(?:--|#)[^\\r\\n]*");
    /** SQL 单引号字符串字面量（支持 '' 与 \' 转义）与反引号标识符 */
    private static final Pattern SQL_SINGLE_QUOTED = Pattern.compile("'([^'\\\\]|\\\\.|'')*'");
    private static final Pattern SQL_BACKTICKED = Pattern.compile("`([^`]|``)*`");

    /** 句首或分号后出现的写/DDL 语句关键字 */
    private static final Pattern SQL_LEADING_WRITE = Pattern.compile(
            "(?:^|;)\\s*(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE|RENAME|GRANT|REVOKE|REPLACE|MERGE|LOAD\\s+DATA|CALL|EXECUTE|EXEC)\\b",
            Pattern.CASE_INSENSITIVE
    );

    /** 显式 SQL 写/DDL 子句（覆盖 CTE WITH ... DELETE 等组合语句） */
    private static final Pattern SQL_WRITE_CLAUSE = Pattern.compile(
            "\\bINSERT\\s+(?:IGNORE\\s+)?INTO\\b"
                    + "|\\bUPDATE\\s+[a-zA-Z_][a-zA-Z0-9_$.]*\\s+SET\\b"
                    + "|\\bDELETE\\s+(?:[a-zA-Z_][a-zA-Z0-9_$.]*\\s+)?FROM\\b"
                    + "|\\bDROP\\s+(?:TEMPORARY\\s+)?(?:TABLE|DATABASE|SCHEMA|INDEX|VIEW|TRIGGER|PROCEDURE|FUNCTION|EVENT)\\b"
                    + "|\\bTRUNCATE\\s+(?:TABLE\\s+)?[a-zA-Z_]"
                    + "|\\bALTER\\s+(?:TABLE|DATABASE|SCHEMA|VIEW|USER|ROLE|PROCEDURE|FUNCTION)\\b"
                    + "|\\bCREATE\\s+(?:OR\\s+REPLACE\\s+)?(?:TEMPORARY\\s+)?(?:TABLE|DATABASE|SCHEMA|INDEX|VIEW|TRIGGER|PROCEDURE|FUNCTION|USER|ROLE)\\b"
                    + "|\\b(?:GRANT|REVOKE)\\s+(?:ALL|SELECT|INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|EXECUTE|USAGE)\\b"
                    + "|\\b(?:REPLACE|MERGE)\\s+INTO\\b"
                    + "|\\bINTO\\s+(?:OUTFILE|DUMPFILE)\\b",
            Pattern.CASE_INSENSITIVE
    );

    /** 危险 Shell 命令模式 */
    private static final List<Pattern> DANGEROUS_SHELL_PATTERNS = List.of(
            Pattern.compile("(?:^|[;&|(\\s])rm\\s+(?:-[a-zA-Z]*[rfRF][a-zA-Z]*|--recursive|--force)\\b", Pattern.CASE_INSENSITIVE),
            Pattern.compile("(?:^|[;&|(\\s])rm\\s+(?:/|~|C:\\\\)", Pattern.CASE_INSENSITIVE),
            Pattern.compile("(?:^|[;&|(\\s])rmdir\\s+/", Pattern.CASE_INSENSITIVE),
            Pattern.compile("\\b(?:mkfs(?:\\.[a-z0-9]+)?|fdisk|parted|wipefs)\\b", Pattern.CASE_INSENSITIVE),
            Pattern.compile("\\bdd\\s+if=", Pattern.CASE_INSENSITIVE),
            Pattern.compile("(?:^|[;&|(\\s])(?:chmod|chown|chgrp)\\b", Pattern.CASE_INSENSITIVE),
            Pattern.compile("(?:^|[;&|(\\s])(?:shutdown|reboot|poweroff|halt|init\\s+[06])\\b", Pattern.CASE_INSENSITIVE),
            Pattern.compile("(?:^|[;&|(\\s])(?:killall|pkill|kill\\s+-9)\\b", Pattern.CASE_INSENSITIVE),
            Pattern.compile("\\b(?:curl|wget)\\b[^|;\\n]*\\|\\s*(?:sh|bash|zsh|dash|python|perl|powershell|pwsh)\\b", Pattern.CASE_INSENSITIVE),
            Pattern.compile("(?:>|>>)\\s*(?:/etc/|/usr/|/bin/|/sbin/|/root/|/boot/|/var/|C:\\\\Windows|C:/Windows)", Pattern.CASE_INSENSITIVE),
            Pattern.compile("(?:^|[;&|(\\s])(?:del\\s+/[sqf]|rmdir\\s+/s|format\\s+[a-z]:|Remove-Item\\b[^\\n]*-Recurse)", Pattern.CASE_INSENSITIVE)
    );

    @Value("${xxl-ai.hitl.guard.enabled:true}")
    private boolean enabled = true;

    @Value("${xxl-ai.hitl.guard.public-mode:READ_ONLY}")
    private String publicMode = MODE_READ_ONLY;

    @Value("${xxl-ai.hitl.guard.trusted-tools:}")
    private String trustedToolsRaw = "";

    public ToolApprovalGuard() {
    }

    public ToolApprovalGuard(boolean enabled, String publicMode, String trustedToolsRaw) {
        this.enabled = enabled;
        this.publicMode = publicMode;
        this.trustedToolsRaw = trustedToolsRaw;
    }

    /**
     * 评估单次工具调用是否允许执行
     *
     * @param toolName   工具名（含 MCP 服务前缀或裸名）
     * @param toolType   工具分类（MCP / SUBAGENT_MCP / SKILL / EXEC / SUBAGENT / INTERACTION）
     * @param toolInput  原始工具入参 JSON 或文本
     * @param accessMode 当前运行域身份模式
     */
    public GuardDecision evaluate(String toolName, String toolType, String toolInput, AccessMode accessMode) {
        // 1、守卫关闭、非免登公开端、或策略未配置为 READ_ONLY 时直接放行
        if (!enabled || accessMode != AccessMode.PUBLIC_ANON) {
            return GuardDecision.allow();
        }
        String mode = publicMode == null ? "" : publicMode.trim();
        if (!MODE_READ_ONLY.equalsIgnoreCase(mode)) {
            return GuardDecision.allow();
        }

        // 2、放行纯交互/只读门面类型（注意：SUBAGENT_MCP 不在此列，必须受守卫管控以防子代理绕过）
        if ("INTERACTION".equalsIgnoreCase(toolType)
                || "SKILL".equalsIgnoreCase(toolType)
                || "SUBAGENT".equalsIgnoreCase(toolType)) {
            return GuardDecision.allow();
        }

        String safeName = toolName == null ? "" : toolName.trim();
        String actionName = extractActionName(safeName);
        if (SAFE_READ_ONLY_TOOLS.contains(safeName.toLowerCase(Locale.ROOT))
                || SAFE_READ_ONLY_TOOLS.contains(actionName.toLowerCase(Locale.ROOT))) {
            return GuardDecision.allow();
        }

        // 3、命中管理员配置的精确工具白名单直接放行
        Set<String> trustedTools = parseTrustedTools(trustedToolsRaw);
        if (trustedTools.contains(safeName.toLowerCase(Locale.ROOT))
                || trustedTools.contains(actionName.toLowerCase(Locale.ROOT))) {
            return GuardDecision.allow();
        }

        // 4、沙箱 EXEC 工具：仅拦截 bash 终端中的高危命令（FileSystemTools 的 read/write/edit 已由 allowedDirectory 限定）
        if ("EXEC".equalsIgnoreCase(toolType)) {
            if ("bash".equalsIgnoreCase(actionName)) {
                List<String> shellInputs = extractCandidateTexts(toolInput, SHELL_ARG_KEYS);
                String hit = matchDangerousShell(shellInputs);
                if (hit != null) {
                    return GuardDecision.deny("SHELL_DANGEROUS_CMD", "免登公开访问模式下禁止执行高危系统命令（命中规则：" + hit + "）");
                }
            }
            return GuardDecision.allow();
        }

        // 5、MCP / SUBAGENT_MCP 等外部工具：依次检测 SQL 写/DDL、危险 Shell 命令与高危工具名
        List<String> sqlCandidates = extractCandidateTexts(toolInput, SQL_ARG_KEYS);
        String sqlKeyword = matchSqlWriteKeyword(sqlCandidates);
        if (sqlKeyword != null) {
            return GuardDecision.deny("SQL_WRITE_BLOCKED",
                    "免登公开访问模式下处于只读保护态，禁止执行写库或 DDL SQL 操作（命中关键字：" + sqlKeyword + "）");
        }

        List<String> shellCandidates = extractCandidateTexts(toolInput, SHELL_ARG_KEYS);
        String shellHit = matchDangerousShell(shellCandidates);
        if (shellHit != null) {
            return GuardDecision.deny("SHELL_DANGEROUS_CMD",
                    "免登公开访问模式下禁止通过外部工具执行高危系统命令（命中规则：" + shellHit + "）");
        }

        if (HIGH_RISK_TOOL_NAME_PATTERN.matcher(actionName).find()) {
            return GuardDecision.deny("MCP_HIGH_RISK_TOOL",
                    "免登公开访问模式下禁止调用高危变更类工具：" + safeName);
        }

        return GuardDecision.allow();
    }

    /**
     * 构造标准化只读拦截返回文案，便于模型向访客体面解释原因而不崩溃
     */
    public static String formatDeniedMessage(String toolName, GuardDecision decision) {
        String code = decision != null && StringTool.isNotBlank(decision.ruleCode()) ? decision.ruleCode() : "GUARD_BLOCKED";
        String reason = decision != null && StringTool.isNotBlank(decision.reason()) ? decision.reason() : "当前工具操作已被安全策略拦截";
        return DENIED_PREFIX + " [" + code + "] 工具 `" + (toolName == null ? "unknown" : toolName)
                + "` 调用已被物理阻断（未执行）：" + reason + "。请向用户说明免登公开端仅支持只读查询，如需变更操作请联系管理员在后台处理。";
    }

    /**
     * 从工具入参（优先 JSON 结构字段，回退全文字符串）提取待检文本列表
     */
    private List<String> extractCandidateTexts(String toolInput, Set<String> preferredKeys) {
        List<String> preferred = new ArrayList<>();
        List<String> fallback = new ArrayList<>();
        if (StringTool.isBlank(toolInput)) {
            return preferred;
        }
        String trimmed = toolInput.trim();
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
            try {
                JsonElement element = JsonParser.parseString(trimmed);
                collectStrings(element, null, preferredKeys, preferred, fallback);
                if (!preferred.isEmpty()) {
                    return preferred;
                }
                if (!fallback.isEmpty()) {
                    return fallback;
                }
            } catch (Exception ignored) {
                // 非严格 JSON 时回退原始字符串扫描
            }
        }
        preferred.add(trimmed);
        return preferred;
    }

    private void collectStrings(JsonElement element,
                                String parentKey,
                                Set<String> preferredKeys,
                                List<String> preferred,
                                List<String> fallback) {
        if (element == null || element.isJsonNull()) {
            return;
        }
        if (element.isJsonPrimitive()) {
            JsonPrimitive primitive = element.getAsJsonPrimitive();
            if (primitive.isString()) {
                String val = primitive.getAsString();
                if (StringTool.isNotBlank(val)) {
                    if (parentKey != null && preferredKeys.contains(parentKey.toLowerCase(Locale.ROOT))) {
                        preferred.add(val);
                    } else {
                        fallback.add(val);
                    }
                }
            }
            return;
        }
        if (element.isJsonArray()) {
            JsonArray arr = element.getAsJsonArray();
            for (JsonElement item : arr) {
                collectStrings(item, parentKey, preferredKeys, preferred, fallback);
            }
            return;
        }
        if (element.isJsonObject()) {
            JsonObject obj = element.getAsJsonObject();
            for (Map.Entry<String, JsonElement> entry : obj.entrySet()) {
                collectStrings(entry.getValue(), entry.getKey(), preferredKeys, preferred, fallback);
            }
        }
    }

    /**
     * SQL 写/DDL 检测：先剥离注释、单引号字面量与反引号标识符，防止 SELECT 查询条件值引发误杀
     */
    static String matchSqlWriteKeyword(List<String> candidates) {
        if (candidates == null || candidates.isEmpty()) {
            return null;
        }
        for (String raw : candidates) {
            if (StringTool.isBlank(raw)) {
                continue;
            }
            String sanitized = sanitizeSqlForScan(raw);
            Matcher leading = SQL_LEADING_WRITE.matcher(sanitized);
            if (leading.find()) {
                return leading.group(1).toUpperCase(Locale.ROOT);
            }
            Matcher clause = SQL_WRITE_CLAUSE.matcher(sanitized);
            if (clause.find()) {
                return clause.group().trim().replaceAll("\\s+", " ").toUpperCase(Locale.ROOT);
            }
        }
        return null;
    }

    /**
     * 剥离 SQL 注释、单引号字符串字面量与反引号标识符（MySQL 条件执行注释先行解包）
     */
    static String sanitizeSqlForScan(String sql) {
        String unwrapped = SQL_MYSQL_EXEC_COMMENT.matcher(sql).replaceAll(" $1 ");
        String step1 = SQL_BLOCK_COMMENT.matcher(unwrapped).replaceAll(" ");
        String step2 = SQL_LINE_COMMENT.matcher(step1).replaceAll(" ");
        String step3 = SQL_SINGLE_QUOTED.matcher(step2).replaceAll(" '' ");
        return SQL_BACKTICKED.matcher(step3).replaceAll(" id ");
    }

    /**
     * Shell 危险命令检测
     */
    static String matchDangerousShell(List<String> candidates) {
        if (candidates == null || candidates.isEmpty()) {
            return null;
        }
        for (String raw : candidates) {
            if (StringTool.isBlank(raw)) {
                continue;
            }
            for (Pattern pattern : DANGEROUS_SHELL_PATTERNS) {
                Matcher matcher = pattern.matcher(raw);
                if (matcher.find()) {
                    return matcher.group().trim();
                }
            }
        }
        return null;
    }

    private static String extractActionName(String toolName) {
        if (StringTool.isBlank(toolName)) {
            return "";
        }
        int idx = toolName.indexOf("__");
        if (idx >= 0 && idx + 2 < toolName.length()) {
            return toolName.substring(idx + 2);
        }
        return toolName;
    }

    private static Set<String> parseTrustedTools(String raw) {
        Set<String> set = new LinkedHashSet<>();
        if (StringTool.isBlank(raw)) {
            return set;
        }
        for (String item : raw.split(",")) {
            if (StringTool.isNotBlank(item)) {
                set.add(item.trim().toLowerCase(Locale.ROOT));
            }
        }
        return set;
    }

}
