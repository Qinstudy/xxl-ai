package com.xxl.ai.api.business.harness.skill;

import com.xxl.ai.api.business.agent.enums.ResourcePermissionEnum;
import com.xxl.ai.api.business.agent.model.entity.Agent;
import com.xxl.ai.api.business.harness.runtime.RuntimePathTool;
import com.xxl.ai.api.business.harness.runtime.RuntimeToolFactory;
import com.xxl.ai.api.business.harness.runtime.SkillShellTracker;
import com.xxl.ai.api.business.skill.mapper.SkillFileMapper;
import com.xxl.ai.api.business.skill.mapper.SkillMapper;
import com.xxl.ai.api.business.skill.model.entity.SkillFile;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springaicommunity.agent.common.exec.ExecSpec;
import org.springframework.ai.tool.ToolCallbackProvider;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.when;

/**
 * Skill/Runtime 宿主机安全防护与 RCE 门禁（[SEC-002]）单元测试
 *
 * 验证：
 * 1. 子进程环境变量脱敏：屏蔽包含 PASSWORD/SECRET/KEY/TOKEN/AUTH/CREDENTIAL 的系统变量
 * 2. 运行态分级门禁：未发布 Agent (publishStatus=0) 允许挂载 ShellTools，已发布 Agent (publishStatus=1) 剥离 ShellTools
 * 3. 进程跟踪器：单命令超时时间强行截断（<=120s），cancel 后阻断后续命令启动
 * 4. 物化防路径穿越：检测到越界文件名或非法路径时安全净化阻断
 *
 * @author xxl-ai 2026-11-11
 */
@ExtendWith(MockitoExtension.class)
public class SkillSecurityTest {

    @Mock
    private SkillMapper skillMapper;

    @Mock
    private SkillFileMapper skillFileMapper;

    @InjectMocks
    private SkillSyncTool skillSyncTool;

    @Test
    @DisplayName("1. [SEC-002] 验证子进程环境变量最小权限白名单净化（全面阻断非白名单宿主凭据）")
    void testSafeEnvironmentSanitization() {
        Map<String, String> simulatedHostEnv = Map.of(
                "PATH", "/usr/local/bin:/usr/bin",
                "HOME", "/home/app",
                "LANG", "en_US.UTF-8",
                "PYTHONUNBUFFERED", "1",
                "DATABASE_URL", "jdbc:mysql://prod:3306/xxl_ai",
                "SPRING_DATASOURCE_URL", "jdbc:mysql://10.0.0.1/db",
                "AWS_SECRET_ACCESS_KEY", "wJalrXUtnFEMI/K7MDENG",
                "REDIS_HOST", "10.0.0.2",
                "OPENAI_API_KEY", "sk-live-xxx",
                "CUSTOM_WEBHOOK_URL", "https://internal.hook/abc"
        );
        Map<String, String> filtered = RuntimeToolFactory.filterSafeEnvironment(simulatedHostEnv);
        assertEquals(4, filtered.size());
        assertTrue(filtered.containsKey("PATH"));
        assertTrue(filtered.containsKey("HOME"));
        assertTrue(filtered.containsKey("LANG"));
        assertTrue(filtered.containsKey("PYTHONUNBUFFERED"));
        assertFalse(filtered.containsKey("DATABASE_URL"));
        assertFalse(filtered.containsKey("SPRING_DATASOURCE_URL"));
        assertFalse(filtered.containsKey("AWS_SECRET_ACCESS_KEY"));
        assertFalse(filtered.containsKey("REDIS_HOST"));
        assertFalse(filtered.containsKey("OPENAI_API_KEY"));
        assertFalse(filtered.containsKey("CUSTOM_WEBHOOK_URL"));

        Map<String, String> safeEnv = RuntimeToolFactory.buildSafeEnvironment();
        assertNotNull(safeEnv);
        for (String key : safeEnv.keySet()) {
            String upper = key.toUpperCase();
            assertFalse(upper.contains("PASS"), "不应包含 PASS: " + key);
            assertFalse(upper.contains("SECRET"), "不应包含 SECRET: " + key);
            assertFalse(upper.contains("KEY"), "不应包含 KEY: " + key);
            assertFalse(upper.contains("TOKEN"), "不应包含 TOKEN: " + key);
            assertFalse(upper.contains("AUTH"), "不应包含 AUTH: " + key);
            assertFalse(upper.contains("CREDENTIAL"), "不应包含 CREDENTIAL: " + key);
        }
    }

    @Test
    @DisplayName("2. [SEC-002] 验证运行态分级门禁：已发布公网 Agent 剥离 ShellTools，未发布草稿 Agent 保留")
    void testBuildExecutorToolsPublishStatusPartitioning(@TempDir Path tempDir) {
        RuntimePathTool runtimePathTool = new RuntimePathTool();
        ReflectionTestUtils.setField(runtimePathTool, "runtimeRoot", tempDir.toString());

        RuntimeToolFactory runtimeToolFactory = new RuntimeToolFactory();
        ReflectionTestUtils.setField(runtimeToolFactory, "runtimePathTool", runtimePathTool);
        ReflectionTestUtils.setField(runtimeToolFactory, "allowPublicShell", false);

        SkillShellTracker tracker = runtimeToolFactory.newShellTracker(1L, 1L, "v1");

        // A. 未发布 Agent (publishStatus = 0, WORKSPACE_WRITE)：FileTerminalTools 暴露 Read/Write/Edit/Bash 共 4 个工具
        Agent draftAgent = new Agent();
        draftAgent.setId(1L);
        draftAgent.setSpaceId(1L);
        draftAgent.setToolTypes("fileTerminal");
        draftAgent.setPublishStatus(0);
        draftAgent.setResourcePermission(ResourcePermissionEnum.WORKSPACE_WRITE.getCode());

        List<Object> draftTools = runtimeToolFactory.buildExecutorTools(draftAgent, "v1", tracker, List.of());
        assertEquals(1, draftTools.size());
        assertInstanceOf(ToolCallbackProvider.class, draftTools.get(0));
        Set<String> draftNames = Arrays.stream(((ToolCallbackProvider) draftTools.get(0)).getToolCallbacks())
                .map(cb -> cb.getToolDefinition().name())
                .collect(Collectors.toSet());
        assertEquals(Set.of("Read", "Write", "Edit", "Bash"), draftNames, "草稿调试态应挂载 Read/Write/Edit/Bash");

        // B. 已发布 Agent (publishStatus = 1, 即使为 WORKSPACE_WRITE)：仍强制剥离 Bash，仅保留 Read/Write/Edit 3 个安全文件工具
        Agent publishedAgent = new Agent();
        publishedAgent.setId(1L);
        publishedAgent.setSpaceId(1L);
        publishedAgent.setToolTypes("fileTerminal");
        publishedAgent.setPublishStatus(1);
        publishedAgent.setResourcePermission(ResourcePermissionEnum.WORKSPACE_WRITE.getCode());

        List<Object> publishedTools = runtimeToolFactory.buildExecutorTools(publishedAgent, "v1", tracker, List.of());
        assertEquals(1, publishedTools.size());
        assertInstanceOf(ToolCallbackProvider.class, publishedTools.get(0));
        Set<String> publishedNames = Arrays.stream(((ToolCallbackProvider) publishedTools.get(0)).getToolCallbacks())
                .map(cb -> cb.getToolDefinition().name())
                .collect(Collectors.toSet());
        assertEquals(Set.of("Read", "Write", "Edit"), publishedNames, "已发布公网态必须剥离 Bash");
    }

    @Test
    @DisplayName("3. [SEC-002] 验证 SkillShellTracker 超时约束与主动终止拒绝")
    void testSkillShellTrackerTimeoutClampAndCancel() {
        // (1) 超时时间过长（如 600秒）强行钳制在 MAX_COMMAND_TIMEOUT_MILLIS (120秒)
        ExecSpec overTimeout = new ExecSpec("python script.py", 600_000L, Map.of());
        ExecSpec clamped = SkillShellTracker.boundSpec(overTimeout);
        assertEquals(SkillShellTracker.MAX_COMMAND_TIMEOUT_MILLIS, clamped.timeoutMillis());

        // (2) 未设置超时时间（<= 0）兜底赋值最大超时
        ExecSpec zeroTimeout = new ExecSpec("sleep 10", 0L, Map.of());
        ExecSpec defaultClamped = SkillShellTracker.boundSpec(zeroTimeout);
        assertEquals(SkillShellTracker.MAX_COMMAND_TIMEOUT_MILLIS, defaultClamped.timeoutMillis());

        // (3) 合法合理超时时间保持不变
        ExecSpec normalSpec = new ExecSpec("ls -la", 10_000L, Map.of());
        ExecSpec normalClamped = SkillShellTracker.boundSpec(normalSpec);
        assertEquals(10_000L, normalClamped.timeoutMillis());

        // (4) 会话终止后拒绝再次启动新进程
        SkillShellTracker tracker = new SkillShellTracker(null);
        tracker.cancel();
        assertTrue(tracker.isCancelled());

        assertThrows(IllegalStateException.class, () -> tracker.run(normalSpec));
        assertThrows(IllegalStateException.class, () -> tracker.start(normalSpec));
    }

    @Test
    @DisplayName("4. [SEC-002] 验证物化路径防目录穿越与合法隔离")
    void testMaterializeSkillPathTraversalProtection(@TempDir Path tempDir) throws IOException {
        Path skillDir = tempDir.resolve("space_1").resolve("skills").resolve("skill_99");
        Files.createDirectories(skillDir);

        // 构造带有非法越界路径、独立 ".." 以及普通文件
        SkillFile evilFile = new SkillFile();
        evilFile.setId(999L);
        evilFile.setSkillId(99L);
        evilFile.setName("../../../../etc/passwd");
        evilFile.setType(1);
        evilFile.setParentId(0L);
        evilFile.setContent("root:x:0:0:root:/root:/bin/bash");

        SkillFile dotdotDir = new SkillFile();
        dotdotDir.setId(998L);
        dotdotDir.setSkillId(99L);
        dotdotDir.setName("..");
        dotdotDir.setType(0);
        dotdotDir.setParentId(0L);

        SkillFile validReport = new SkillFile();
        validReport.setId(997L);
        validReport.setSkillId(99L);
        validReport.setName("report_v2.md");
        validReport.setType(1);
        validReport.setParentId(0L);
        validReport.setContent("# Safe");

        when(skillFileMapper.listBySkill(99L)).thenReturn(List.of(evilFile, dotdotDir, validReport));

        // 触发物化：穿越片段被净化到技能目录内，不越界写宿主机文件
        boolean hasMain = Boolean.TRUE.equals(ReflectionTestUtils.invokeMethod(skillSyncTool, "materializeSkill", skillDir, 99L));
        assertFalse(hasMain);
        assertTrue(Files.exists(skillDir.resolve("report_v2.md")), "正规文件名应落入技能目录内");
        assertFalse(Files.exists(tempDir.resolve("space_1").resolve("report_v2.md")));
        Path evilPath = Path.of("/etc/passwd");
        assertNotEquals("root:x:0:0:root:/root:/bin/bash", Files.exists(evilPath) ? Files.readString(evilPath) : "");
    }
}
