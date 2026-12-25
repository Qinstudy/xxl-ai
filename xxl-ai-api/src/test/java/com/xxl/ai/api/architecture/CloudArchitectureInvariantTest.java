package com.xxl.ai.api.architecture;

import com.xxl.ai.api.business.harness.content.ContentTool;
import com.xxl.ai.api.business.harness.loop.ChatEventEnum;
import com.xxl.ai.api.business.session.mapper.SessionEventMapper;
import com.xxl.ai.api.business.session.model.vo.SessionMetrics;
import com.xxl.ai.api.framework.constant.enums.XxlRoleEnum;
import com.xxl.ai.api.framework.model.entity.Resource;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Properties;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 云端架构不变式静态与反射守卫测试（INV-01/04/05/07/10）
 *
 * @author xxl-ai 2026-12-25
 */
class CloudArchitectureInvariantTest {

    private static final Pattern STREAM_EVENT_VALUE_PATTERN =
            Pattern.compile(":\\s*'([a-zA-Z0-9_-]+)'");
    private static final Pattern MESSAGE_PART_PATTERN =
            Pattern.compile("\\bMessagePart\\b");
    private static final Pattern FORBIDDEN_SDK_IMPORT_PATTERN =
            Pattern.compile("^\\s*import\\s+(org\\.springframework\\.ai\\.|io\\.milvus\\.|io\\.modelcontextprotocol\\.)",
                    Pattern.MULTILINE);
    private static final Pattern CONTROLLER_ANNO_PATTERN =
            Pattern.compile("^\\s*@(RestController|Controller)\\b", Pattern.MULTILINE);

    /* 解析仓库根目录：兼容 user.dir 为仓库根或 xxl-ai-api 子模块目录 */
    private static Path repoRoot() {
        Path cwd = Path.of("").toAbsolutePath().normalize();
        if (Files.isDirectory(cwd.resolve("xxl-ai-api"))) {
            return cwd;
        }
        Path parent = cwd.getParent();
        if (parent != null && Files.isDirectory(parent.resolve("xxl-ai-api"))) {
            return parent;
        }
        throw new IllegalStateException("无法定位仓库根目录，当前工作目录=" + cwd);
    }

    /* INV-01：harness 层严禁定义任何 @RestController / @Controller */
    @Test
    void inv01_harnessHasNoRestController() throws IOException {
        Path harnessDir = repoRoot().resolve("xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness");
        assertTrue(Files.isDirectory(harnessDir), "harness 目录不存在: " + harnessDir);

        List<String> violations = new ArrayList<>();
        try (Stream<Path> stream = Files.walk(harnessDir)) {
            for (Path file : stream.filter(p -> p.toString().endsWith(".java")).toList()) {
                String content = Files.readString(file, StandardCharsets.UTF_8);
                if (CONTROLLER_ANNO_PATTERN.matcher(content).find()) {
                    violations.add(harnessDir.relativize(file).toString());
                }
            }
        }
        assertTrue(violations.isEmpty(), "harness 不允许定义 Controller，违规文件: " + violations);
    }

    /* INV-01：business 业务模块禁止直连 Spring AI / Milvus / MCP SDK，且禁止新增运行时子包 */
    @Test
    void inv01_businessModulesDoNotDirectlyImportSdkOrAddRuntimeSubpackages() throws IOException {
        Path businessDir = repoRoot().resolve("xxl-ai-api/src/main/java/com/xxl/ai/api/business");
        Path harnessDir = businessDir.resolve("harness");
        List<String> importViolations = new ArrayList<>();
        List<String> subpkgViolations = new ArrayList<>();

        try (Stream<Path> stream = Files.walk(businessDir)) {
            for (Path path : stream.toList()) {
                if (path.startsWith(harnessDir)) {
                    continue;
                }
                if (Files.isDirectory(path)) {
                    Path rel = businessDir.relativize(path);
                    if (rel.getNameCount() >= 2) {
                        String dirName = path.getFileName().toString();
                        // 允许顶级业务域 business/tool，禁止在各业务模块内部新增 client/rag/stream/tool 运行时子包
                        if (Set.of("client", "rag", "stream", "tool").contains(dirName)) {
                            subpkgViolations.add(rel.toString());
                        }
                    }
                    continue;
                }
                if (!path.toString().endsWith(".java")) {
                    continue;
                }
                String content = Files.readString(path, StandardCharsets.UTF_8);
                Matcher matcher = FORBIDDEN_SDK_IMPORT_PATTERN.matcher(content);
                if (matcher.find()) {
                    importViolations.add(businessDir.relativize(path) + " -> " + matcher.group(1));
                }
            }
        }
        assertTrue(importViolations.isEmpty(), "business 禁止直连底层 SDK，违规: " + importViolations);
        assertTrue(subpkgViolations.isEmpty(), "business 禁止新增运行时子包，违规: " + subpkgViolations);
    }

    /* INV-04：ContentTool 历史上下文只读消息正文，不注入 SessionEventMapper */
    @Test
    void inv04_contentToolDoesNotDependOnSessionEventMapper() {
        List<String> forbiddenFields = Arrays.stream(ContentTool.class.getDeclaredFields())
                .filter(f -> SessionEventMapper.class.isAssignableFrom(f.getType()))
                .map(Field::getName)
                .toList();
        assertTrue(forbiddenFields.isEmpty(), "ContentTool 不得依赖 SessionEventMapper: " + forbiddenFields);
    }

    /* INV-05：前端无 MessagePart 中间层，且聊天与 SessionTrace 共享 turnSteps / stepView */
    @Test
    void inv05_uiHasNoMessagePartAndSharesTurnSteps() throws IOException {
        Path uiSrc = repoRoot().resolve("xxl-ai-ui/src");
        assertTrue(Files.isDirectory(uiSrc), "前端 src 目录不存在: " + uiSrc);

        List<String> hits = new ArrayList<>();
        try (Stream<Path> stream = Files.walk(uiSrc)) {
            for (Path file : stream.filter(p -> {
                String name = p.toString();
                return name.endsWith(".ts") || name.endsWith(".vue");
            }).toList()) {
                String content = Files.readString(file, StandardCharsets.UTF_8);
                if (MESSAGE_PART_PATTERN.matcher(content).find()) {
                    hits.add(uiSrc.relativize(file).toString());
                }
            }
        }
        assertTrue(hits.isEmpty(), "前端不允许存在 MessagePart 中间层，命中: " + hits);

        String chatPage = Files.readString(
                uiSrc.resolve("modules/business/chat/pages/index.vue"), StandardCharsets.UTF_8);
        String timeline = Files.readString(
                uiSrc.resolve("modules/business/chat/components/MessageTimeline.vue"), StandardCharsets.UTF_8);
        String trace = Files.readString(
                uiSrc.resolve("modules/business/chat/components/SessionTrace.vue"), StandardCharsets.UTF_8);
        // C 端由 pages/index.vue 经 turnSteps 构建 Step[]，MessageTimeline 复用 stepView / useToolView 渲染；管理端 SessionTrace 直接复用两者
        assertTrue(chatPage.contains("turnSteps"), "chat/pages/index.vue 必须复用 turnSteps 构建 Step[]");
        assertTrue(timeline.contains("stepView") && timeline.contains("useToolView"),
                "MessageTimeline.vue 必须复用 stepView 与 useToolView");
        assertTrue(trace.contains("turnSteps") && trace.contains("stepView"),
                "SessionTrace.vue 必须复用 turnSteps 与 stepView");
    }

    /* INV-07：RedisSearch 向量库模式强绑定 Redis database=0 */
    @Test
    void inv07_redisRagRequiresDatabaseZero() throws IOException {
        Path propFile = repoRoot().resolve("xxl-ai-api/src/main/resources/application.properties");
        Properties props = new Properties();
        try (var reader = Files.newBufferedReader(propFile, StandardCharsets.UTF_8)) {
            props.load(reader);
        }
        String store = props.getProperty("xxl-ai.rag.store", "redis").trim();
        if ("redis".equalsIgnoreCase(store)) {
            assertEquals("0", props.getProperty("spring.data.redis.database", "0").trim(),
                    "xxl-ai.rag.store=redis 时 spring.data.redis.database 必须为 0");
        }
    }

    /* INV-10：XxlRoleEnum 纯枚举菜单树非空、ID 唯一，且 USER 不包含系统管理员专属菜单 */
    @Test
    void inv10_roleEnumMenuTreeValidAndUserExcludesSystemAdmin() {
        List<Resource> adminResources = XxlRoleEnum.getResources(XxlRoleEnum.ADMIN);
        List<Resource> userResources = XxlRoleEnum.getResources(XxlRoleEnum.USER);
        assertFalse(adminResources.isEmpty(), "ADMIN 菜单树不能为空");
        assertFalse(userResources.isEmpty(), "USER 菜单树不能为空");

        Set<Integer> adminIds = adminResources.stream().map(Resource::getId).collect(Collectors.toSet());
        Set<Integer> userIds = userResources.stream().map(Resource::getId).collect(Collectors.toSet());
        assertEquals(adminResources.size(), adminIds.size(), "ADMIN 菜单存在重复 ID");
        assertEquals(userResources.size(), userIds.size(), "USER 菜单存在重复 ID");

        Set<String> userPerms = userResources.stream()
                .map(Resource::getPermission)
                .collect(Collectors.toSet());
        for (String adminOnly : List.of("system:user", "system:config", "system:log", "space:default")) {
            assertFalse(userPerms.contains(adminOnly), "USER 菜单不应包含管理员权限: " + adminOnly);
        }
    }

    /* INV-10：后端 ChatEventEnum 与前端 streamEvent.ts#CHAT_STREAM_EVENT 严格 1:1 对齐（10 项） */
    @Test
    void inv10_sseEventEnumMatchesFrontendStreamEvents1To1() throws IOException {
        Path tsFile = repoRoot().resolve("xxl-ai-ui/src/modules/business/chat/config/streamEvent.ts");
        String content = Files.readString(tsFile, StandardCharsets.UTF_8);

        Set<String> frontendEvents = new HashSet<>();
        Matcher matcher = STREAM_EVENT_VALUE_PATTERN.matcher(content);
        while (matcher.find()) {
            frontendEvents.add(matcher.group(1));
        }

        Set<String> backendEvents = Arrays.stream(ChatEventEnum.values())
                .map(ChatEventEnum::getCode)
                .collect(Collectors.toSet());

        assertEquals(10, backendEvents.size(), "ChatEventEnum 应精确包含 10 种 SSE 事件");
        assertEquals(backendEvents, frontendEvents, "前后端 SSE 事件集合必须严格 1:1 一致");
    }

    /* 详设-01 §2.2：SessionMetrics 精确 10 个实例字段，不含 Desk 的 reasoningTokens */
    @Test
    void sessionMetricsHasExactTenFieldsWithoutReasoningTokens() {
        Set<String> fieldNames = Arrays.stream(SessionMetrics.class.getDeclaredFields())
                .filter(f -> !Modifier.isStatic(f.getModifiers()))
                .map(Field::getName)
                .collect(Collectors.toSet());
        Set<String> expected = Set.of(
                "turns", "steps", "modelMs", "toolMs",
                "inputTokens", "cacheReadTokens", "cacheWriteTokens",
                "outputTokens", "totalTokens", "lastEventId"
        );
        assertEquals(expected, fieldNames);
        assertFalse(fieldNames.contains("reasoningTokens"));
    }

}
