package com.xxl.ai.api.business.harness.memory;

import com.xxl.ai.api.business.agent.mapper.AgentMapper;
import com.xxl.ai.api.business.agent.model.entity.Agent;
import com.xxl.ai.api.business.harness.model.LlmChatTool;
import com.xxl.ai.api.business.memory.controller.MemoryController;
import com.xxl.ai.api.business.memory.mapper.MemoryMapper;
import com.xxl.ai.api.business.memory.model.entity.Memory;
import com.xxl.ai.api.business.memory.service.impl.MemoryServiceImpl;
import com.xxl.ai.api.business.session.mapper.SessionMapper;
import com.xxl.ai.api.business.session.mapper.SessionMessageMapper;
import com.xxl.ai.api.business.session.model.entity.SessionMessage;
import com.xxl.ai.api.business.space.model.SpaceContext;
import com.xxl.ai.api.business.space.service.SpaceService;
import com.xxl.ai.api.business.supplier.enums.ModelTypeEnum;
import com.xxl.ai.api.business.supplier.model.SupplierRuntime;
import com.xxl.ai.api.business.supplier.service.SupplierService;
import com.xxl.ai.api.framework.service.ConfigService;
import com.xxl.ai.api.testsupport.ExpectedDefect;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import com.xxl.tool.response.Response;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.Duration;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 长期记忆运行时与业务层（MemoryTool / MemoryArchiveTool / MemoryServiceImpl / MemoryController）单元测试
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class MemoryHarnessAndServiceTest {

    @Mock
    private MemoryMapper memoryMapper;
    @Mock
    private SupplierService supplierService;
    @Mock
    private LlmChatTool llmChatTool;
    @Mock
    private StringRedisTemplate stringRedisTemplate;
    @Mock
    private ConfigService configService;
    @Mock
    private AgentMapper agentMapper;
    @Mock
    private SessionMapper sessionMapper;
    @Mock
    private SessionMessageMapper sessionMsgMapper;
    @Mock
    private SpaceService spaceService;

    /* MemoryTool：loadMemory 边界、mergePrompt 拼接与 generate 调用 ChatCallbacks.NONE + 截断 */
    @Test
    void memoryToolLoadMergeAndGenerateWork() {
        MemoryTool tool = new MemoryTool();
        TestReflectSupport.setField(tool, "memoryMapper", memoryMapper);
        TestReflectSupport.setField(tool, "supplierService", supplierService);
        TestReflectSupport.setField(tool, "llmChatTool", llmChatTool);

        assertNull(tool.loadMemory(0L, "v1"));
        assertNull(tool.loadMemory(1L, " "));
        assertEquals("base", tool.mergePrompt("base", " "));
        assertTrue(tool.mergePrompt("base", "fact-1").contains("fact-1"));

        Agent agent = new Agent();
        agent.setId(1L);
        agent.setSpaceId(1L);
        agent.setModelSupplierId(10L);
        agent.setModelId(20L);

        SupplierRuntime runtime = new SupplierRuntime();
        runtime.setModelType(ModelTypeEnum.CHAT.getCode());
        when(supplierService.loadRuntime(1L, 10L, 20L)).thenReturn(Response.ofSuccess(runtime));
        LlmChatTool.ChatText result = mock(LlmChatTool.ChatText.class);
        when(result.content()).thenReturn("a".repeat(250));
        when(llmChatTool.chat(any(), eq(LlmChatTool.ChatCallbacks.NONE))).thenReturn(result);

        SessionMessage msg = new SessionMessage();
        msg.setRole("user");
        msg.setContent("hi");
        String generated = tool.generate(agent, null, List.of(msg), 100);
        assertEquals(100, generated.length());
    }

    /* MemoryArchiveTool：常量校验、抢锁失败跳过、抢锁成功归档推进水位线与单访客异常隔离 */
    @Test
    void memoryArchiveToolTickSkipsWhenLockedAndArchivesNewMessages() {
        assertEquals(60_000L, (long) TestReflectSupport.staticField(MemoryArchiveTool.class, "TICK_MILLIS"));
        assertEquals("xxl:ai:memory:archive:lock", TestReflectSupport.staticField(MemoryArchiveTool.class, "LOCK_KEY"));
        assertEquals(2000, (int) TestReflectSupport.staticField(MemoryArchiveTool.class, "DEFAULT_MAX_LEN"));

        @SuppressWarnings("unchecked")
        ValueOperations<String, String> valueOps = mock(ValueOperations.class);
        when(stringRedisTemplate.opsForValue()).thenReturn(valueOps);

        MemoryTool memoryTool = mock(MemoryTool.class);
        MemoryArchiveTool archive = new MemoryArchiveTool();
        TestReflectSupport.setField(archive, "stringRedisTemplate", stringRedisTemplate);
        TestReflectSupport.setField(archive, "configService", configService);
        TestReflectSupport.setField(archive, "agentMapper", agentMapper);
        TestReflectSupport.setField(archive, "sessionMapper", sessionMapper);
        TestReflectSupport.setField(archive, "sessionMsgMapper", sessionMsgMapper);
        TestReflectSupport.setField(archive, "memoryMapper", memoryMapper);
        TestReflectSupport.setField(archive, "memoryTool", memoryTool);
        TestReflectSupport.setField(archive, "running", true);

        // 抢锁失败直接跳过
        when(valueOps.setIfAbsent(eq("xxl:ai:memory:archive:lock"), anyString(), eq(Duration.ofMillis(60_000L))))
                .thenReturn(Boolean.FALSE);
        TestReflectSupport.invoke(archive, "tick");
        verify(agentMapper, never()).listMemoryEnabled();

        // 抢锁成功并归档
        when(valueOps.setIfAbsent(eq("xxl:ai:memory:archive:lock"), anyString(), eq(Duration.ofMillis(60_000L))))
                .thenReturn(Boolean.TRUE);
        Agent a = new Agent();
        a.setId(1L);
        when(agentMapper.listMemoryEnabled()).thenReturn(List.of(a));
        when(sessionMapper.listVisitorIds(1L)).thenReturn(List.of("v1", "v2"));
        when(memoryMapper.loadByAgentVisitor(eq(1L), anyString())).thenReturn(null);
        when(sessionMsgMapper.maxIdByAgentVisitor(1L, "v1")).thenReturn(10L);
        when(sessionMsgMapper.maxIdByAgentVisitor(1L, "v2")).thenThrow(new RuntimeException("v2-err"));
        SessionMessage sm = new SessionMessage();
        sm.setId(10L);
        sm.setContent("c");
        when(sessionMsgMapper.listByAgentVisitorAfterId(1L, "v1", 0L)).thenReturn(List.of(sm));
        when(memoryTool.generate(eq(a), any(), any(), eq(2000))).thenReturn("new-mem");

        TestReflectSupport.invoke(archive, "tick");
        verify(memoryMapper).upsert(any(Memory.class));
        verify(stringRedisTemplate).delete("xxl:ai:memory:archive:lock");
    }

    /* DEFECT-C14：MemoryArchiveTool#tick 释放锁未校验 instanceId，超 60s 过期后可能误删其他节点锁 */
    @Test
    @ExpectedDefect(value = "DEFECT-C14",
            reason = "MemoryArchiveTool#tick finally 直接 delete(LOCK_KEY)，未使用 Lua CAS 比对 instanceId")
    void memoryArchiveToolShouldUseAtomicCompareAndDeleteForLockRelease() {
        @SuppressWarnings("unchecked")
        ValueOperations<String, String> valueOps = mock(ValueOperations.class);
        when(stringRedisTemplate.opsForValue()).thenReturn(valueOps);
        when(valueOps.setIfAbsent(eq("xxl:ai:memory:archive:lock"), anyString(), any(Duration.class)))
                .thenReturn(Boolean.TRUE);
        when(agentMapper.listMemoryEnabled()).thenReturn(List.of());

        MemoryArchiveTool archive = new MemoryArchiveTool();
        TestReflectSupport.setField(archive, "stringRedisTemplate", stringRedisTemplate);
        TestReflectSupport.setField(archive, "configService", configService);
        TestReflectSupport.setField(archive, "agentMapper", agentMapper);
        TestReflectSupport.setField(archive, "running", true);

        TestReflectSupport.invoke(archive, "tick");
        verify(stringRedisTemplate, never()).delete("xxl:ai:memory:archive:lock");
    }

    /* MemoryServiceImpl 基础操作与 ARCH-C01 MemoryController#delete 跨空间越权 */
    @Test
    void memoryServiceUpdateAndPurgeWork() {
        MemoryServiceImpl service = new MemoryServiceImpl();
        TestReflectSupport.setField(service, "memoryMapper", memoryMapper);

        assertFalse(service.update(1L, 0L, "x").isSuccess());
        assertFalse(service.update(1L, 1L, " ").isSuccess());
        when(memoryMapper.updateContent(1L, "hello", 1L)).thenReturn(1);
        assertTrue(service.update(1L, 1L, " hello ").isSuccess());
        service.purgeByAgentIds(List.of(1L));
        verify(memoryMapper).deleteByAgentId(1L);
    }

    @Test
    @ExpectedDefect(value = "ARCH-C01",
            reason = "MemoryController#delete 未将 spaceId 传入 MemoryServiceImpl#deleteByIds")
    void memoryDeleteShouldRejectCrossSpace() throws Exception {
        MemoryServiceImpl service = new MemoryServiceImpl();
        TestReflectSupport.setField(service, "memoryMapper", memoryMapper);
        MemoryController controller = new MemoryController();
        TestReflectSupport.setField(controller, "memoryService", service);
        TestReflectSupport.setField(controller, "spaceService", spaceService);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(controller).build();

        SpaceContext ctx = new SpaceContext();
        ctx.setUserId(10);
        ctx.setSpaceId(1L);
        when(spaceService.checkSpace(any(), eq(1))).thenReturn(Response.ofSuccess(ctx));
        when(memoryMapper.deleteByIds(List.of(200L))).thenReturn(1);

        MvcResult res = mvc.perform(post("/memory/delete")
                        .header("xxl-space-id", "1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("[200]"))
                .andExpect(status().isOk())
                .andReturn();
        assertFalse(res.getResponse().getContentAsString().contains("\"code\":200"));
    }

}
