package com.xxl.ai.api.business.harness.content;

import com.xxl.ai.api.business.agent.enums.ResourcePermissionEnum;
import com.xxl.ai.api.business.agent.model.entity.Agent;
import com.xxl.ai.api.business.harness.memory.MemoryTool;
import com.xxl.ai.api.business.harness.rag.RagTool;
import com.xxl.ai.api.business.knowledge.mapper.KnowledgeBaseMapper;
import com.xxl.ai.api.business.knowledge.model.entity.KnowledgeBase;
import com.xxl.ai.api.business.session.constant.SessionConstant;
import com.xxl.ai.api.business.session.constant.SessionMessageStatusEnum;
import com.xxl.ai.api.business.session.mapper.SessionMessageMapper;
import com.xxl.ai.api.business.session.model.entity.Session;
import com.xxl.ai.api.business.session.model.entity.SessionMessage;
import com.xxl.ai.api.framework.util.I18nUtil;
import com.xxl.ai.api.testsupport.I18nTestSupport;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.ai.chat.client.advisor.api.Advisor;
import org.springframework.ai.content.Media;
import org.springframework.util.MimeTypeUtils;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * ContentTool 历史裁剪、系统指令装配与 RAG 降级单元测试（INV-04）
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class ContentToolTest {

    @Mock
    private SessionMessageMapper sessionMessageMapper;
    @Mock
    private MemoryTool memoryTool;
    @Mock
    private RagTool ragTool;
    @Mock
    private KnowledgeBaseMapper knowledgeBaseMapper;
    @Mock
    private AttachmentContentTool attachmentContentTool;

    private ContentTool contentTool;

    @BeforeEach
    void setUp() {
        contentTool = new ContentTool();
        TestReflectSupport.setField(contentTool, "sessionMessageMapper", sessionMessageMapper);
        TestReflectSupport.setField(contentTool, "memoryTool", memoryTool);
        TestReflectSupport.setField(contentTool, "ragTool", ragTool);
        TestReflectSupport.setField(contentTool, "knowledgeBaseMapper", knowledgeBaseMapper);
        TestReflectSupport.setField(contentTool, "attachmentContentTool", attachmentContentTool);
        TestReflectSupport.setField(contentTool, "historyLimit", 50);
    }

    /* INV-04：loadHistory 按 id 升序、跳过 running 占位、空助手补说明、助手去图、移除末尾当前用户提问 */
    @Test
    void loadHistoryOrdersSkipsRunningStripsAssistantImagesAndRemovesCurrentUser() {
        SessionMessage current = msg(4L, SessionConstant.ROLE_USER, SessionMessageStatusEnum.COMPLETED.getCode(), "当前问题");
        SessionMessage runningAsst = msg(3L, SessionConstant.ROLE_ASSISTANT, SessionMessageStatusEnum.RUNNING.getCode(), "");
        SessionMessage emptyAsst = msg(2L, SessionConstant.ROLE_ASSISTANT, SessionMessageStatusEnum.SUCCESS.getCode(), "  ");
        SessionMessage oldUser = msg(1L, SessionConstant.ROLE_USER, SessionMessageStatusEnum.COMPLETED.getCode(), "历史提问");

        // Mapper 返回倒序
        when(sessionMessageMapper.listRecentBySessionId(1L, 5L, 50))
                .thenReturn(new ArrayList<>(List.of(current, runningAsst, emptyAsst, oldUser)));

        Media img = Media.builder().mimeType(MimeTypeUtils.IMAGE_PNG).data("x".getBytes()).build();
        when(attachmentContentTool.build(anyString(), any(), any(), anyBoolean()))
                .thenAnswer(inv -> new AttachmentContentTool.AttachmentPrompt(inv.getArgument(0), List.of(img)));

        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            ContentTool.History history = contentTool.loadHistory(1L, 5L, Path.of("ws"), true);
            assertEquals(2, history.messages().size());
            assertEquals("user", history.messages().get(0).role());
            assertEquals(1, history.messages().get(0).images().size());
            assertEquals("assistant", history.messages().get(1).role());
            assertEquals("chat_empty_reply", history.messages().get(1).content());
            assertTrue(history.messages().get(1).images().isEmpty());
        }
    }

    /* buildSystemPrompt：记忆合并/异常降级 + 资源权限 0/1/2 + 文件交付固定前缀 */
    @Test
    void buildSystemPromptHandlesMemoryPermissionAndFileDeliveryPrefix() {
        Agent agent = new Agent();
        agent.setId(6L);
        agent.setSystemPrompt("  BasePrompt  ");
        agent.setMemoryStatus(1);
        agent.setToolTypes("fileTerminal");
        agent.setResourcePermission(ResourcePermissionEnum.READ_ONLY.getCode());

        Session session = new Session();
        session.setId(1L);
        session.setVisitorId("v1");

        when(memoryTool.loadMemory(6L, "v1")).thenReturn("mem");
        when(memoryTool.mergePrompt("BasePrompt", "mem")).thenReturn("BasePrompt+mem");

        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho(Map.of(
                "chat_file_delivery_prompt", "|DELIVER:{0}"
        ))) {
            String p = contentTool.buildSystemPrompt(agent, session);
            assertEquals("BasePrompt+memchat_resource_permission_read_only|DELIVER:xxl-ai-desk-file://", p);

            // 记忆异常降级 + 权限 2 归一为 workspace_write
            when(memoryTool.loadMemory(6L, "v1")).thenThrow(new RuntimeException("db err"));
            agent.setResourcePermission(2);
            String p2 = contentTool.buildSystemPrompt(agent, session);
            assertEquals("BasePromptchat_resource_permission_workspace_write|DELIVER:xxl-ai-desk-file://", p2);

            // 无任何工具时不注入权限与文件交付提示
            agent.setToolTypes(null);
            agent.setSkillIds(null);
            agent.setMcpIds(null);
            agent.setMemoryStatus(0);
            String p3 = contentTool.buildSystemPrompt(agent, session);
            assertEquals("BasePrompt", p3);
            assertFalse(p3.contains("DELIVER"));
        }
    }

    /* buildRagAdvisors：跳过跨空间/缺失库，单库异常降级写 notice 不阻断其余正常库 */
    @Test
    void buildRagAdvisorsSkipsForeignSpaceAndDegradesSingleFailure() {
        Agent agent = new Agent();
        agent.setId(6L);
        agent.setSpaceId(1L);
        agent.setKbIds("1,2,3,4");

        KnowledgeBase foreign = kb(1L, 2L, "foreign");
        KnowledgeBase broken = kb(2L, 1L, "broken");
        KnowledgeBase healthy = kb(3L, 1L, "healthy");
        Advisor advisor = mock(Advisor.class);

        when(knowledgeBaseMapper.load(1L)).thenReturn(foreign);
        when(knowledgeBaseMapper.load(2L)).thenReturn(broken);
        when(knowledgeBaseMapper.load(3L)).thenReturn(healthy);
        when(knowledgeBaseMapper.load(4L)).thenReturn(null);
        when(ragTool.buildRagAdvisor(eq(broken), any())).thenThrow(new RuntimeException("redis down"));
        when(ragTool.buildRagAdvisor(eq(healthy), any())).thenReturn(advisor);

        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho(Map.of(
                "harness_rag_degrade", "DEGRADE:{0}"
        ))) {
            ContentTool.Advisors res = contentTool.buildRagAdvisors(agent, null);
            assertEquals(1, res.advisors().size());
            assertEquals(1, res.notices().size());
            assertEquals("DEGRADE:broken\n", res.notices().get(0));
        }
    }

    private static SessionMessage msg(long id, String role, String status, String content) {
        SessionMessage m = new SessionMessage();
        m.setId(id);
        m.setRole(role);
        m.setStatus(status);
        m.setContent(content);
        return m;
    }

    private static KnowledgeBase kb(long id, long spaceId, String name) {
        KnowledgeBase kb = new KnowledgeBase();
        kb.setId(id);
        kb.setSpaceId(spaceId);
        kb.setName(name);
        return kb;
    }

}
