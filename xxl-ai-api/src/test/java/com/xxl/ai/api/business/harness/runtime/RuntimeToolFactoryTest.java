package com.xxl.ai.api.business.harness.runtime;

import com.xxl.ai.api.business.agent.enums.ResourcePermissionEnum;
import com.xxl.ai.api.business.agent.model.entity.Agent;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springaicommunity.agent.common.exec.ExecBackend;
import org.springaicommunity.agent.common.exec.ExecHandle;
import org.springaicommunity.agent.common.exec.ExecResult;
import org.springaicommunity.agent.common.exec.ExecSpec;
import org.springaicommunity.agent.tools.FileSystemTools;
import org.springaicommunity.agent.tools.ShellTools;
import org.springframework.ai.tool.ToolCallback;
import org.springframework.ai.tool.ToolCallbackProvider;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * RuntimeToolFactory / FileTerminalTools / SkillShellTracker / ResourcePermissionEnum 单元测试（U2-W03）
 *
 * @author xxl-ai 2026-12-25
 */
class RuntimeToolFactoryTest {

    @TempDir
    Path tempDir;

    /* ResourcePermissionEnum 归一：0->READ_ONLY、1->WORKSPACE_WRITE、其余(含预留2)->DEFAULT */
    @Test
    void resourcePermissionNormalize() {
        assertEquals(ResourcePermissionEnum.READ_ONLY, ResourcePermissionEnum.normalize(0));
        assertEquals(ResourcePermissionEnum.WORKSPACE_WRITE, ResourcePermissionEnum.normalize(1));
        assertEquals(ResourcePermissionEnum.WORKSPACE_WRITE, ResourcePermissionEnum.normalize(2));
        assertEquals(ResourcePermissionEnum.WORKSPACE_WRITE, ResourcePermissionEnum.normalize(-1));
        assertEquals(ResourcePermissionEnum.WORKSPACE_WRITE, ResourcePermissionEnum.normalize(99));
    }

    /* U2-W03：toolTypes 开关与 ResourcePermissionEnum 0/1/2 装配矩阵 */
    @Test
    void u2_w03_buildExecutorToolsRespectsToolTypesAndPermission() {
        RuntimePathTool pathTool = new RuntimePathTool();
        TestReflectSupport.setField(pathTool, "runtimeRoot", tempDir.toString());
        RuntimeToolFactory factory = new RuntimeToolFactory();
        TestReflectSupport.setField(factory, "runtimePathTool", pathTool);

        SkillShellTracker tracker = mock(SkillShellTracker.class);

        // 未启用 fileTerminal → 空工具列表
        Agent disabled = agent(1L, 6L, null, 1);
        assertTrue(factory.buildExecutorTools(disabled, "v1", tracker, List.of()).isEmpty());

        // 权限 0（只读）：仅暴露 Read
        Agent readOnly = agent(1L, 6L, "fileTerminal", 0);
        List<Object> roTools = factory.buildExecutorTools(readOnly, "v1", tracker, List.of());
        assertEquals(1, roTools.size());
        assertEquals(Set.of("Read"), toolNames((ToolCallbackProvider) roTools.get(0)));

        // 权限 1（工作区内修改）与预留 2：均暴露 Read/Write/Edit/Bash
        for (int perm : List.of(1, 2)) {
            Agent rw = agent(1L, 6L, "fileTerminal", perm);
            List<Object> rwTools = factory.buildExecutorTools(rw, "v1", tracker, List.of());
            assertEquals(1, rwTools.size());
            assertEquals(Set.of("Read", "Write", "Edit", "Bash"), toolNames((ToolCallbackProvider) rwTools.get(0)));
        }
    }

    /* FileTerminalTools 四个工具透传底层 FileSystemTools / ShellTools */
    @Test
    void fileTerminalToolsDelegatesToFsAndShell() {
        FileSystemTools fs = mock(FileSystemTools.class);
        ShellTools shell = mock(ShellTools.class);
        when(fs.read("a.txt", 1, 10)).thenReturn("r");
        when(fs.write("a.txt", "c")).thenReturn("w");
        when(fs.edit("a.txt", "o", "n", true)).thenReturn("e");
        when(shell.bash("echo 1", 120000L, null, false)).thenReturn("1");

        FileTerminalTools tools = new FileTerminalTools(fs, shell);
        assertEquals("r", tools.read("a.txt", 1, 10));
        assertEquals("w", tools.write("a.txt", "c"));
        assertEquals("e", tools.edit("a.txt", "o", "n", true));
        assertEquals("1", tools.bash("echo 1", 120000L));
    }

    /* SkillShellTracker：run 透传、start 登记、cancel 幂等回收且拒绝再次启动 */
    @Test
    void skillShellTrackerCancelsHandlesAndRejectsNewStarts() {
        ExecBackend backend = mock(ExecBackend.class);
        ExecSpec spec = mock(ExecSpec.class);
        ExecResult result = mock(ExecResult.class);
        ExecHandle handle = mock(ExecHandle.class);
        when(backend.run(spec)).thenReturn(result);
        when(backend.start(spec)).thenReturn(handle);

        SkillShellTracker tracker = new SkillShellTracker(backend);
        assertSame(result, tracker.run(spec));
        assertSame(handle, tracker.start(spec));

        tracker.cancel();
        verify(handle).kill();
        // 幂等再调一次不抛异常
        tracker.cancel();

        assertThrows(IllegalStateException.class, () -> tracker.start(spec));
    }

    /* evictAgent 仅递归删除全部空间下目标 agentId 目录，不误伤其他 Agent */
    @Test
    void evictAgentRemovesOnlyTargetAgentAcrossSpaces() throws IOException {
        RuntimePathTool pathTool = new RuntimePathTool();
        TestReflectSupport.setField(pathTool, "runtimeRoot", tempDir.toString());
        RuntimeToolFactory factory = new RuntimeToolFactory();
        TestReflectSupport.setField(factory, "runtimePathTool", pathTool);

        Path s1a6 = Files.createDirectories(tempDir.resolve("space_1/projects/agent_6/user_v1"));
        Path s2a6 = Files.createDirectories(tempDir.resolve("space_2/projects/agent_6/user_v2"));
        Path s1a7 = Files.createDirectories(tempDir.resolve("space_1/projects/agent_7/user_v1"));
        Files.writeString(s1a6.resolve("a.txt"), "x");
        Files.writeString(s2a6.resolve("b.txt"), "y");
        Files.writeString(s1a7.resolve("keep.txt"), "z");

        factory.evictAgent(6L);

        assertFalse(Files.exists(tempDir.resolve("space_1/projects/agent_6")));
        assertFalse(Files.exists(tempDir.resolve("space_2/projects/agent_6")));
        assertTrue(Files.exists(s1a7.resolve("keep.txt")));
    }

    private static Set<String> toolNames(ToolCallbackProvider provider) {
        return Arrays.stream(provider.getToolCallbacks())
                .map(cb -> cb.getToolDefinition().name())
                .collect(Collectors.toSet());
    }

    private static Agent agent(long spaceId, long id, String toolTypes, int permission) {
        Agent agent = new Agent();
        agent.setSpaceId(spaceId);
        agent.setId(id);
        agent.setToolTypes(toolTypes);
        agent.setResourcePermission(permission);
        return agent;
    }

}
