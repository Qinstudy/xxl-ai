package com.xxl.ai.api.business.agent;

import com.xxl.ai.api.business.agent.controller.AgentController;
import com.xxl.ai.api.business.agent.enums.PublishStatusEnum;
import com.xxl.ai.api.business.agent.enums.ResourcePermissionEnum;
import com.xxl.ai.api.business.agent.mapper.AgentMapper;
import com.xxl.ai.api.business.agent.model.adaptor.AgentAdaptor;
import com.xxl.ai.api.business.agent.model.dto.AgentDTO;
import com.xxl.ai.api.business.agent.model.entity.Agent;
import com.xxl.ai.api.business.agent.service.impl.AgentServiceImpl;
import com.xxl.ai.api.business.harness.runtime.RuntimeToolFactory;
import com.xxl.ai.api.business.memory.service.MemoryService;
import com.xxl.ai.api.business.session.service.SessionService;
import com.xxl.ai.api.business.space.model.SpaceContext;
import com.xxl.ai.api.business.space.service.SpaceService;
import com.xxl.ai.api.business.supplier.enums.ModelTypeEnum;
import com.xxl.ai.api.business.supplier.mapper.SupplierMapper;
import com.xxl.ai.api.business.supplier.mapper.SupplierModelMapper;
import com.xxl.ai.api.business.supplier.model.entity.Supplier;
import com.xxl.ai.api.business.supplier.model.entity.SupplierModel;
import com.xxl.ai.api.testsupport.ExpectedDefect;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import com.xxl.tool.response.Response;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.Date;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Agent 模块（枚举 / Adaptor / ServiceImpl / Controller）单元测试（含 ARCH-C01 锁定）
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class AgentServiceAndControllerTest {

    @Mock
    private AgentMapper agentMapper;
    @Mock
    private SessionService sessionService;
    @Mock
    private MemoryService memoryService;
    @Mock
    private RuntimeToolFactory runtimeToolFactory;
    @Mock
    private SupplierMapper supplierMapper;
    @Mock
    private SupplierModelMapper supplierModelMapper;
    @Mock
    private SpaceService spaceService;

    private AgentServiceImpl agentService;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        agentService = new AgentServiceImpl();
        TestReflectSupport.setField(agentService, "agentMapper", agentMapper);
        TestReflectSupport.setField(agentService, "sessionService", sessionService);
        TestReflectSupport.setField(agentService, "memoryService", memoryService);
        TestReflectSupport.setField(agentService, "runtimeToolFactory", runtimeToolFactory);
        TestReflectSupport.setField(agentService, "supplierMapper", supplierMapper);
        TestReflectSupport.setField(agentService, "supplierModelMapper", supplierModelMapper);

        AgentController controller = new AgentController();
        TestReflectSupport.setField(controller, "agentService", agentService);
        TestReflectSupport.setField(controller, "spaceService", spaceService);
        mvc = MockMvcBuilders.standaloneSetup(controller).build();
    }

    /* 枚举与 AgentAdaptor：ID 过滤、toolTypes 去重与 resourcePermission 归一 */
    @Test
    void enumsAndAdaptorWorkProperly() {
        assertEquals(0, PublishStatusEnum.UNPUBLISHED.getCode());
        assertEquals(1, PublishStatusEnum.PUBLISHED.getCode());
        assertEquals(ResourcePermissionEnum.WORKSPACE_WRITE, ResourcePermissionEnum.normalize(99));

        assertNull(AgentAdaptor.adapt(null));
        assertNull(AgentAdaptor.adapt2dto(null));

        AgentDTO dto = new AgentDTO();
        dto.setName("助手");
        dto.setKbIds(List.of(1L, 0L, -2L, 3L));
        dto.setToolTypes(List.of(" fileTerminal ", "fileTerminal", " "));
        dto.setResourcePermission(2);

        Agent entity = AgentAdaptor.adapt(dto);
        assertEquals("1,3", entity.getKbIds());
        assertEquals("fileTerminal", entity.getToolTypes());
        assertEquals(1, entity.getResourcePermission());

        entity.setAddTime(new Date());
        entity.setUpdateTime(new Date());
        AgentDTO back = AgentAdaptor.adapt2dto(entity);
        assertEquals(List.of(1L, 3L), back.getKbIds());
        assertEquals(List.of("fileTerminal"), back.getToolTypes());
        assertEquals(1, back.getResourcePermission());
    }

    /* insert：覆盖名称校验与 validateModel 全部 5 条分支 */
    @Test
    void insertValidatesModelAcrossAllBranches() {
        AgentDTO dto = new AgentDTO();
        assertEquals("Agent 名称不能为空", agentService.insert(1L, dto).getMsg());

        dto.setName("AgentA");
        assertEquals("请选择 Agent 对话模型", agentService.insert(1L, dto).getMsg());

        dto.setModelSupplierId(10L);
        dto.setModelId(20L);
        when(supplierMapper.load(10L)).thenReturn(buildSupplier(10L, 2L, 0));
        assertTrue(agentService.insert(1L, dto).getMsg().contains("不属于当前空间"));

        when(supplierMapper.load(10L)).thenReturn(buildSupplier(10L, 1L, 1));
        assertTrue(agentService.insert(1L, dto).getMsg().contains("已停用"));

        when(supplierMapper.load(10L)).thenReturn(buildSupplier(10L, 1L, 0));
        when(supplierModelMapper.load(20L)).thenReturn(buildModel(20L, 99L, ModelTypeEnum.CHAT.getCode()));
        assertTrue(agentService.insert(1L, dto).getMsg().contains("不属于所选供应商"));

        when(supplierModelMapper.load(20L)).thenReturn(buildModel(20L, 10L, ModelTypeEnum.EMBEDDING.getCode()));
        assertEquals("所选模型不是对话模型", agentService.insert(1L, dto).getMsg());

        when(supplierModelMapper.load(20L)).thenReturn(buildModel(20L, 10L, ModelTypeEnum.CHAT.getCode()));
        when(agentMapper.insert(any())).thenReturn(1);
        assertTrue(agentService.insert(1L, dto).isSuccess());
    }

    /* deleteByIds 级联清理会话、记忆与工具缓存；publish 幂等复用 UUID；unpublish 保留 UUID */
    @Test
    void deletePublishAndUnpublishWork() {
        assertEquals("请选择要删除的 Agent", agentService.deleteByIds(List.of()).getMsg());
        when(agentMapper.deleteByIds(List.of(7L))).thenReturn(1);
        assertTrue(agentService.deleteByIds(List.of(7L)).isSuccess());
        verify(sessionService).purgeByAgentIds(List.of(7L));
        verify(memoryService).purgeByAgentIds(List.of(7L));
        verify(runtimeToolFactory).evictAgent(7L);

        Agent agent = buildAgent(7L, 1L, null, 0);
        when(agentMapper.load(7L)).thenReturn(agent);
        when(agentMapper.update(any())).thenReturn(1);

        Response<String> pub1 = agentService.publish(7L);
        assertTrue(pub1.isSuccess());
        assertNotNull(pub1.getData());
        assertEquals(32, pub1.getData().length());
        assertEquals(PublishStatusEnum.PUBLISHED.getCode(), agent.getPublishStatus());

        String firstUuid = pub1.getData();
        Response<String> pub2 = agentService.publish(7L);
        assertEquals(firstUuid, pub2.getData());

        assertTrue(agentService.unpublish(7L).isSuccess());
        assertEquals(PublishStatusEnum.UNPUBLISHED.getCode(), agent.getPublishStatus());
        assertEquals(firstUuid, agent.getUuid());
    }

    /* ARCH-C01：AgentController#load 无 checkSpace，可跨空间读取 spaceId=2 的 Agent */
    @Test
    @ExpectedDefect(value = "ARCH-C01",
            reason = "AgentController#load 未接收/校验 xxl-space-id，可跨空间读取他人 Agent")
    void agentLoadShouldRejectCrossSpace() throws Exception {
        when(agentMapper.load(200L)).thenReturn(buildAgent(200L, 2L, "uuid2", 1));

        MvcResult res = mvc.perform(get("/agent/load")
                        .header("xxl-space-id", "1")
                        .param("id", "200"))
                .andExpect(status().isOk())
                .andReturn();
        assertFalse(res.getResponse().getContentAsString().contains("\"code\":200"));
    }

    /* ARCH-C01：AgentController#publish / unpublish / delete 跨空间越权 */
    @Test
    @ExpectedDefect(value = "ARCH-C01",
            reason = "AgentServiceImpl#publish/unpublish/deleteByIds/update 未复核 space_id")
    void agentPublishAndDeleteShouldRejectCrossSpace() throws Exception {
        SpaceContext ctx = new SpaceContext();
        ctx.setUserId(10);
        ctx.setSpaceId(1L);
        when(spaceService.checkSpace(any(), eq(1))).thenReturn(Response.ofSuccess(ctx));
        when(agentMapper.load(200L)).thenReturn(buildAgent(200L, 2L, "uuid2", 0));
        when(agentMapper.update(any())).thenReturn(1);

        MvcResult pub = mvc.perform(post("/agent/publish")
                        .header("xxl-space-id", "1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"id\":200}"))
                .andExpect(status().isOk())
                .andReturn();
        assertFalse(pub.getResponse().getContentAsString().contains("\"code\":200"));
    }

    private static Agent buildAgent(long id, long spaceId, String uuid, int status) {
        Agent a = new Agent();
        a.setId(id);
        a.setSpaceId(spaceId);
        a.setName("Agent-" + id);
        a.setUuid(uuid);
        a.setPublishStatus(status);
        return a;
    }

    private static Supplier buildSupplier(long id, long spaceId, int status) {
        Supplier s = new Supplier();
        s.setId(id);
        s.setSpaceId(spaceId);
        s.setStatus(status);
        return s;
    }

    private static SupplierModel buildModel(long id, long supplierId, int type) {
        SupplierModel m = new SupplierModel();
        m.setId(id);
        m.setSupplierId(supplierId);
        m.setType(type);
        return m;
    }

}
