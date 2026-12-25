package com.xxl.ai.api.business.harness.tool;

import com.xxl.ai.api.business.agent.model.entity.Agent;
import com.xxl.ai.api.business.harness.mcp.McpToolFactory;
import com.xxl.ai.api.business.harness.runtime.RuntimeToolFactory;
import com.xxl.ai.api.business.harness.runtime.SkillShellTracker;
import com.xxl.ai.api.business.harness.skill.SkillToolFactory;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.Test;

import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * ToolAssemblyTool 与 BuiltinToolCatalog 单元测试
 *
 * @author xxl-ai 2026-12-25
 */
class ToolAssemblyToolTest {

    @Test
    void builtinToolCatalogContainsExactFourFileTerminalTools() {
        List<BuiltinToolCatalog.Tool> tools = BuiltinToolCatalog.list();
        assertEquals(4, tools.size());
        assertEquals(List.of("Read", "Write", "Edit", "Bash"),
                tools.stream().map(BuiltinToolCatalog.Tool::name).toList());
        assertTrue(tools.stream().allMatch(t -> BuiltinToolCatalog.CATEGORY_FILE_TERMINAL.equals(t.category())));
        assertTrue(tools.get(0).readOnly());
        assertFalse(tools.get(1).readOnly());
        assertFalse(tools.get(2).readOnly());
        assertFalse(tools.get(3).readOnly());
    }

    @Test
    void toolAssemblyAssignsCorrectSourceAndSkipsNullSkillTool() {
        McpToolFactory mcpFactory = mock(McpToolFactory.class);
        SkillToolFactory skillFactory = mock(SkillToolFactory.class);
        RuntimeToolFactory runtimeFactory = mock(RuntimeToolFactory.class);
        ToolAssemblyTool assemblyTool = new ToolAssemblyTool();
        TestReflectSupport.setField(assemblyTool, "mcpToolFactory", mcpFactory);
        TestReflectSupport.setField(assemblyTool, "skillToolFactory", skillFactory);
        TestReflectSupport.setField(assemblyTool, "runtimeToolFactory", runtimeFactory);

        Agent agent = new Agent();
        SkillShellTracker tracker = mock(SkillShellTracker.class);
        Object mcpTool = new Object();
        Object skillTool = new Object();
        Object runtimeTool = new Object();
        List<Path> skillDirs = List.of(Path.of("skills/s1"));

        when(mcpFactory.buildTools(agent)).thenReturn(List.of(mcpTool));
        when(skillFactory.build(agent)).thenReturn(new SkillToolFactory.SkillToolSet(skillTool, skillDirs));
        when(runtimeFactory.buildExecutorTools(agent, "v1", tracker, skillDirs)).thenReturn(List.of(runtimeTool));

        List<ToolBinding> bindings = assemblyTool.build(agent, tracker, "v1");
        assertEquals(3, bindings.size());
        assertEquals(ToolCallEvent.SOURCE_MCP, bindings.get(0).source());
        assertEquals(ToolCallEvent.SOURCE_BUILTIN, bindings.get(1).source());
        assertEquals(ToolCallEvent.SOURCE_BUILTIN, bindings.get(2).source());

        // 无技能时不注册空绑定
        when(skillFactory.build(agent)).thenReturn(new SkillToolFactory.SkillToolSet(null, List.of()));
        when(runtimeFactory.buildExecutorTools(agent, "v1", tracker, List.of())).thenReturn(List.of());
        List<ToolBinding> noSkill = assemblyTool.build(agent, tracker, "v1");
        assertEquals(1, noSkill.size());
        assertEquals(ToolCallEvent.SOURCE_MCP, noSkill.get(0).source());
    }

}
