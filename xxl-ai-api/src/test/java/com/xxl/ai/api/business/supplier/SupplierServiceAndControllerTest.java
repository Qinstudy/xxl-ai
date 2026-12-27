package com.xxl.ai.api.business.supplier;

import com.xxl.ai.api.business.agent.mapper.AgentMapper;
import com.xxl.ai.api.business.harness.model.SupplierApiTool;
import com.xxl.ai.api.business.space.model.SpaceContext;
import com.xxl.ai.api.business.space.service.SpaceService;
import com.xxl.ai.api.business.supplier.controller.SupplierController;
import com.xxl.ai.api.business.supplier.controller.SupplierModelController;
import com.xxl.ai.api.business.supplier.enums.ModelTypeEnum;
import com.xxl.ai.api.business.supplier.mapper.SupplierMapper;
import com.xxl.ai.api.business.supplier.mapper.SupplierModelMapper;
import com.xxl.ai.api.business.supplier.model.SupplierRuntime;
import com.xxl.ai.api.business.supplier.model.dto.RemoteModelDTO;
import com.xxl.ai.api.business.supplier.model.dto.SupplierConnectDTO;
import com.xxl.ai.api.business.supplier.model.dto.SupplierDTO;
import com.xxl.ai.api.business.supplier.model.dto.SupplierModelDTO;
import com.xxl.ai.api.business.supplier.model.entity.Supplier;
import com.xxl.ai.api.business.supplier.model.entity.SupplierModel;
import com.xxl.ai.api.business.supplier.service.impl.SupplierModelServiceImpl;
import com.xxl.ai.api.business.supplier.service.impl.SupplierServiceImpl;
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

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 供应商与模型 Service / Controller 单元测试（含 ARCH-C01 / ARCH-C03 / DEFECT-C08 锁定）
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class SupplierServiceAndControllerTest {

    private static final String FAKE_KEY = "sk-fake-supplier-secret-1234";

    @Mock
    private SupplierMapper supplierMapper;
    @Mock
    private SupplierModelMapper supplierModelMapper;
    @Mock
    private SupplierApiTool supplierApiTool;
    @Mock
    private AgentMapper agentMapper;
    @Mock
    private SpaceService spaceService;

    private SupplierServiceImpl supplierService;
    private SupplierModelServiceImpl supplierModelService;
    private MockMvc supplierMvc;
    private MockMvc modelMvc;

    @BeforeEach
    void setUp() {
        supplierService = new SupplierServiceImpl();
        TestReflectSupport.setField(supplierService, "supplierMapper", supplierMapper);
        TestReflectSupport.setField(supplierService, "supplierModelMapper", supplierModelMapper);
        TestReflectSupport.setField(supplierService, "supplierApiTool", supplierApiTool);

        supplierModelService = new SupplierModelServiceImpl();
        TestReflectSupport.setField(supplierModelService, "supplierModelMapper", supplierModelMapper);
        TestReflectSupport.setField(supplierModelService, "agentMapper", agentMapper);

        SupplierController supplierController = new SupplierController();
        TestReflectSupport.setField(supplierController, "supplierService", supplierService);
        TestReflectSupport.setField(supplierController, "spaceService", spaceService);
        supplierMvc = MockMvcBuilders.standaloneSetup(supplierController).build();

        SupplierModelController modelController = new SupplierModelController();
        TestReflectSupport.setField(modelController, "supplierModelService", supplierModelService);
        TestReflectSupport.setField(modelController, "supplierService", supplierService);
        TestReflectSupport.setField(modelController, "spaceService", spaceService);
        modelMvc = MockMvcBuilders.standaloneSetup(modelController).build();
    }

    /* SupplierServiceImpl：新增/更新校验 name 与 headers JSON 对象格式、有模型禁删 */
    @Test
    void supplierInsertUpdateDeleteValidations() {
        SupplierDTO noName = new SupplierDTO();
        assertEquals("供应商名称不能为空", supplierService.insert(1L, noName).getMsg());

        SupplierDTO badHeader = new SupplierDTO();
        badHeader.setName("S1");
        badHeader.setHeaders("[1,2]");
        assertTrue(supplierService.insert(1L, badHeader).getMsg().contains("JSON对象"));

        SupplierDTO good = new SupplierDTO();
        good.setName("S1");
        good.setHeaders("{\"X-Test\":\"v1\"}");
        when(supplierMapper.insert(any())).thenReturn(1);
        assertTrue(supplierService.insert(1L, good).isSuccess());

        assertEquals("请选择要删除的供应商", supplierService.deleteByIds(List.of()).getMsg());
        when(supplierModelMapper.listBySupplier(5L)).thenReturn(List.of(buildModel(1L, 5L, "m1", 0)));
        assertEquals("供应商下存在模型，禁止删除", supplierService.deleteByIds(List.of(5L)).getMsg());
    }

    /* loadRuntime：跨空间、停用、模型不归属与正常构造 */
    @Test
    void loadRuntimeChecksOwnershipStatusAndParsesHeaders() {
        when(supplierMapper.load(2L)).thenReturn(buildSupplier(2L, 2L, "Other", 0));
        assertTrue(supplierService.loadRuntime(1L, 2L, 10L).getMsg().contains("不属于当前空间"));

        when(supplierMapper.load(3L)).thenReturn(buildSupplier(3L, 1L, "Disabled", 1));
        assertEquals("供应商已停用", supplierService.loadRuntime(1L, 3L, 10L).getMsg());

        Supplier ok = buildSupplier(1L, 1L, "OK", 0);
        ok.setHeaders("{\"X-Org\":\"acme\",\"X-Nested\":{\"a\":1}}");
        when(supplierMapper.load(1L)).thenReturn(ok);
        when(supplierModelMapper.load(99L)).thenReturn(buildModel(99L, 2L, "wrong", 0));
        assertTrue(supplierService.loadRuntime(1L, 1L, 99L).getMsg().contains("不属于该供应商"));

        SupplierModel model = buildModel(10L, 1L, "chat-x", ModelTypeEnum.CHAT.getCode());
        model.setTags("reasoning,multimodal");
        model.setContextWindow(0);
        when(supplierModelMapper.load(10L)).thenReturn(model);

        Response<SupplierRuntime> resp = supplierService.loadRuntime(1L, 1L, 10L);
        assertTrue(resp.isSuccess());
        assertEquals(1_000_000, resp.getData().getContextWindow());
        assertEquals("acme", resp.getData().getHeaders().get("X-Org"));
        assertEquals("", resp.getData().getHeaders().get("X-Nested"));
    }

    /* testConnect 与 loadRemoteModels：空地址、连通探测、远程模型 imported 标记与失败分支 */
    @Test
    void testConnectAndLoadRemoteModelsWork() {
        Supplier noUrl = buildSupplier(1L, 1L, "NoUrl", 0);
        noUrl.setBaseUrl("  ");
        when(supplierMapper.load(1L)).thenReturn(noUrl);
        assertTrue(supplierService.testConnect(1L, 1L).getMsg().contains("地址为空"));
        assertTrue(supplierService.loadRemoteModels(1L, 1L).getMsg().contains("地址为空"));

        Supplier ok = buildSupplier(2L, 1L, "OK", 0);
        when(supplierMapper.load(2L)).thenReturn(ok);
        SupplierApiTool.ConnectResult connectResult = mock(SupplierApiTool.ConnectResult.class);
        when(connectResult.isConnectable()).thenReturn(true);
        when(connectResult.getHttpCode()).thenReturn(200);
        when(supplierApiTool.testConnect(eq(ok.getBaseUrl()), eq(ok.getApiKey()), any())).thenReturn(connectResult);
        Response<SupplierConnectDTO> cResp = supplierService.testConnect(1L, 2L);
        assertTrue(cResp.isSuccess());
        assertTrue(cResp.getData().isConnectable());

        when(supplierApiTool.listModels(anyString(), anyString(), any())).thenReturn(null);
        assertTrue(supplierService.loadRemoteModels(1L, 2L).getMsg().contains("拉取失败"));

        when(supplierApiTool.listModels(anyString(), anyString(), any())).thenReturn(List.of());
        assertEquals("远程未返回可用模型", supplierService.loadRemoteModels(1L, 2L).getMsg());

        when(supplierApiTool.listModels(anyString(), anyString(), any())).thenReturn(List.of("m-exist", "m-new"));
        when(supplierModelMapper.listBySupplier(2L)).thenReturn(List.of(buildModel(1L, 2L, "m-exist", 0)));
        Response<List<RemoteModelDTO>> rResp = supplierService.loadRemoteModels(1L, 2L);
        assertTrue(rResp.isSuccess());
        assertTrue(rResp.getData().get(0).isImported());
        assertFalse(rResp.getData().get(1).isImported());
    }

    /* SupplierModelServiceImpl：常规增删改校验与远程导入去重 */
    @Test
    void supplierModelCrudAndImportRemoteWork() {
        SupplierModelDTO blank = new SupplierModelDTO();
        assertEquals("模型标识不能为空", supplierModelService.insert(1L, blank).getMsg());

        when(supplierModelMapper.listBySupplier(1L)).thenReturn(List.of(buildModel(1L, 1L, "m-dup", 0)));
        SupplierModelDTO dup = new SupplierModelDTO();
        dup.setModel("m-dup");
        assertEquals("模型标识已存在", supplierModelService.insert(1L, dup).getMsg());

        when(agentMapper.countByModelId(1L)).thenReturn(1);
        assertEquals("模型已被Agent使用，禁止删除", supplierModelService.deleteByIds(List.of(1L)).getMsg());

        assertEquals("请选择要导入的模型", supplierModelService.importRemote(1L, List.of()).getMsg());
        assertEquals("所选模型均已导入，无需重复导入", supplierModelService.importRemote(1L, List.of("m-dup")).getMsg());

        when(supplierModelMapper.insert(any())).thenReturn(1);
        assertTrue(supplierModelService.importRemote(1L, List.of("m-dup", "m-new")).isSuccess());
        verify(supplierModelMapper, times(1)).insert(any());
    }

    /* ARCH-C01：SupplierController#load 无 checkSpace，可跨空间读取 spaceId=2 供应商 */
    @Test
    @ExpectedDefect(value = "ARCH-C01",
            reason = "SupplierController#load 未接收/校验 xxl-space-id，可跨空间读取他人供应商及明文 apiKey")
    void supplierLoadShouldRejectCrossSpace() throws Exception {
        when(supplierMapper.load(200L)).thenReturn(buildSupplier(200L, 2L, "OtherSpace", 0));

        MvcResult result = supplierMvc.perform(get("/supplier/load")
                        .header("xxl-space-id", "1")
                        .param("id", "200"))
                .andExpect(status().isOk())
                .andReturn();
        assertFalse(result.getResponse().getContentAsString().contains("\"code\":200"),
                "携带 spaceId=1 不应成功读取 spaceId=2 的供应商");
    }

    /* ARCH-C01：SupplierController#delete 与 update 跨空间越权 */
    @Test
    @ExpectedDefect(value = "ARCH-C01",
            reason = "SupplierServiceImpl#deleteByIds/update 未复核目标记录 space_id，允许跨空间删除/修改")
    void supplierDeleteAndUpdateShouldRejectCrossSpace() throws Exception {
        mockAuthorizedSpace1();
        when(supplierModelMapper.listBySupplier(200L)).thenReturn(List.of());
        when(supplierMapper.deleteByIds(List.of(200L))).thenReturn(1);

        MvcResult del = supplierMvc.perform(post("/supplier/delete")
                        .header("xxl-space-id", "1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("[200]"))
                .andExpect(status().isOk())
                .andReturn();
        assertFalse(del.getResponse().getContentAsString().contains("\"code\":200"),
                "不应跨空间删除 spaceId=2 供应商");
    }

    /* ARCH-C01：SupplierModelController 未校验 supplierId 归属当前空间 */
    @Test
    @ExpectedDefect(value = "ARCH-C01",
            reason = "SupplierModelController 除 loadRemoteModels 外 6 个接口未校验 supplierId/模型归属当前空间")
    void supplierModelImportRemoteShouldRejectCrossSpaceSupplier() throws Exception {
        mockAuthorizedSpace1();
        when(supplierModelMapper.listBySupplier(200L)).thenReturn(List.of());
        when(supplierModelMapper.insert(any())).thenReturn(1);

        MvcResult res = modelMvc.perform(post("/supplier/model/importRemote")
                        .header("xxl-space-id", "1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"supplierId\":200,\"models\":[\"injected-model\"]}"))
                .andExpect(status().isOk())
                .andReturn();
        assertFalse(res.getResponse().getContentAsString().contains("\"code\":200"),
                "不应向 spaceId=2 的供应商导入模型");
    }

    /* ARCH-C03：SupplierServiceImpl#load 与 listBySpace 不应透出明文 apiKey */
    @Test
    @ExpectedDefect(value = "ARCH-C03",
            reason = "SupplierServiceImpl#load 与 listBySpace 直接返回原实体，暴露明文 apiKey")
    void supplierLoadAndListBySpaceShouldMaskApiKey() {
        Supplier s = buildSupplier(1L, 1L, "S1", 0);
        when(supplierMapper.load(1L)).thenReturn(s);
        when(supplierMapper.listBySpace(1L, 0)).thenReturn(List.of(s));

        String loadedKey = supplierService.load(1L).getData().getApiKey();
        String listedKey = supplierService.listBySpace(1L, 0).get(0).getApiKey();
        assertNotEquals(FAKE_KEY, loadedKey, "load 不得返回明文 apiKey");
        assertNotEquals(FAKE_KEY, listedKey, "listBySpace 不得返回明文 apiKey");
    }

    /* DEFECT-C08：importRemote 同批含 ["gpt-4", " gpt-4 "] 未把新插入项写入 existSet，导致重复入库 */
    @Test
    @ExpectedDefect(value = "DEFECT-C08",
            reason = "SupplierModelServiceImpl#importRemote 插入后未更新 existSet，批内重复模型被重复 insert")
    void importRemoteShouldDeduplicateWithinSameBatch() {
        when(supplierModelMapper.listBySupplier(1L)).thenReturn(List.of());
        when(supplierModelMapper.insert(any())).thenReturn(1);

        assertTrue(supplierModelService.importRemote(1L, List.of("gpt-4", " gpt-4 ")).isSuccess());
        verify(supplierModelMapper, times(1)).insert(any());
    }

    private void mockAuthorizedSpace1() {
        SpaceContext ctx = new SpaceContext();
        ctx.setUserId(10);
        ctx.setSpaceId(1L);
        when(spaceService.checkSpace(any(), eq(1))).thenReturn(Response.ofSuccess(ctx));
    }

    private static Supplier buildSupplier(long id, long spaceId, String name, int status) {
        Supplier s = new Supplier();
        s.setId(id);
        s.setSpaceId(spaceId);
        s.setName(name);
        s.setBaseUrl("https://api.example.invalid/v1");
        s.setApiKey(FAKE_KEY);
        s.setStatus(status);
        return s;
    }

    private static SupplierModel buildModel(long id, long supplierId, String model, int type) {
        SupplierModel m = new SupplierModel();
        m.setId(id);
        m.setSupplierId(supplierId);
        m.setModel(model);
        m.setType(type);
        m.setContextWindow(1_000_000);
        return m;
    }

}
