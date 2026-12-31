package com.xxl.ai.api.business.harness.mcp;

import com.xxl.ai.api.business.agent.model.entity.Agent;
import com.xxl.ai.api.business.mcp.enums.McpTypeEnum;
import com.xxl.ai.api.business.mcp.controller.McpController;
import com.xxl.ai.api.business.mcp.mapper.McpMapper;
import com.xxl.ai.api.business.mcp.model.dto.McpConnectDTO;
import com.xxl.ai.api.business.mcp.model.dto.McpDTO;
import com.xxl.ai.api.business.mcp.model.entity.Mcp;
import com.xxl.ai.api.business.mcp.service.McpService;
import com.xxl.ai.api.business.mcp.service.impl.McpServiceImpl;
import com.xxl.ai.api.business.space.model.SpaceContext;
import com.xxl.ai.api.business.space.service.SpaceService;
import com.xxl.ai.api.testsupport.ExpectedDefect;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import com.xxl.tool.response.Response;
import io.modelcontextprotocol.client.McpClient;
import io.modelcontextprotocol.client.McpSyncClient;
import io.modelcontextprotocol.spec.McpSchema;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.Mockito;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.ai.tool.ToolCallback;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.Duration;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * MCP 运行时与业务层（McpClientTool / McpToolFactory / McpServiceImpl / McpController）单元测试
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class McpHarnessAndServiceTest {

    @Mock
    private McpMapper mcpMapper;
    @Mock
    private McpService mcpService;
    @Mock
    private SpaceService spaceService;

    /* McpClientTool：parseConfig、buildHttpTransport/buildStdioTransport、mockStatic McpClient 覆盖 test/listTools/callTool/evict */
    @Test
    void mcpClientToolConfigTransportsAndClientLifecycleWork() {
        McpClientTool tool = new McpClientTool();

        Mcp httpMcp = buildMcp(1L, 1L, "demo", McpTypeEnum.REMOTE.getCode(), 0,
                "{\"transport\":\"http\",\"url\":\"http://mcp.example.invalid/custom?k=1\",\"headers\":{\"X-T\":\"v\"}}");
        assertNotNull(TestReflectSupport.invoke(tool, "buildHttpTransport",
                (Object) TestReflectSupport.invoke(tool, "parseConfig", httpMcp)));

        Mcp stdioMcp = buildMcp(2L, 1L, "local", McpTypeEnum.LOCAL.getCode(), 0,
                "{\"command\":\"node\",\"args\":[\"srv.js\"],\"env\":{\"A\":\"1\"}}");
        assertNotNull(TestReflectSupport.invoke(tool, "buildStdioTransport",
                (Object) TestReflectSupport.invoke(tool, "parseConfig", stdioMcp)));

        McpSchema.Tool schemaTool = McpSchema.Tool.builder("calc")
                .description("calc desc")
                .inputSchema(Map.of("type", "object"))
                .build();
        McpSchema.ListToolsResult toolsResult = new McpSchema.ListToolsResult(List.of(schemaTool), null);
        McpSchema.CallToolResult callResult = McpSchema.CallToolResult.builder()
                .content(List.of(new McpSchema.TextContent("42")))
                .build();

        McpSyncClient syncClient = mock(McpSyncClient.class);
        when(syncClient.listTools()).thenReturn(toolsResult);
        when(syncClient.callTool(any())).thenReturn(callResult);
        when(syncClient.closeGracefully()).thenReturn(true);

        McpClient.SyncSpec syncSpec = mock(McpClient.SyncSpec.class);
        when(syncSpec.requestTimeout(any(Duration.class))).thenReturn(syncSpec);
        when(syncSpec.initializationTimeout(any(Duration.class))).thenReturn(syncSpec);
        when(syncSpec.build()).thenReturn(syncClient);

        try (MockedStatic<McpClient> mocked = Mockito.mockStatic(McpClient.class)) {
            mocked.when(() -> McpClient.sync(any(io.modelcontextprotocol.spec.McpClientTransport.class)))
                    .thenReturn(syncSpec);

            McpClientTool.McpConnectResult tr = tool.test(httpMcp);
            assertTrue(tr.isConnectable());
            assertEquals(1, tr.getTools().size());
            assertEquals("calc", tr.getTools().get(0).getName());
            verify(syncSpec).requestTimeout(Duration.ofSeconds(30));
            verify(syncSpec).initializationTimeout(Duration.ofSeconds(15));

            List<McpClientTool.McpToolInfo> cached1 = tool.listTools(httpMcp);
            List<McpClientTool.McpToolInfo> cached2 = tool.listTools(httpMcp);
            assertEquals(1, cached1.size());
            assertEquals(1, cached2.size());

            assertEquals("42", tool.callTool(httpMcp, "calc", "{\"a\":1}"));
            tool.evict(httpMcp.getId());
        }
    }

    /* DEFECT-C11：McpClientTool#parseStringMap 与 parseHeadersString 互递归导致 StackOverflowError */
    @Test
    @ExpectedDefect(value = "DEFECT-C11",
            reason = "McpClientTool#parseStringMap L344 与 parseHeadersString L376 对非 JSON 对象字符串互递归爆栈")
    void mcpClientToolShouldNotStackOverflowOnInvalidHeadersString() {
        McpClientTool tool = new McpClientTool();
        Mcp bad = buildMcp(9L, 1L, "bad", McpTypeEnum.REMOTE.getCode(), 0,
                "{\"transport\":\"http\",\"url\":\"http://mcp.example.invalid/mcp\",\"headers\":\"bad\"}");
        assertDoesNotThrow(() -> TestReflectSupport.invoke(tool, "parseConfig", bad),
                "非法 headers 字符串不应引发 StackOverflowError");
    }

    /* DEFECT-C12：listTools 瞬时异常后仍将空列表写入 toolsCache 造成永久缓存毒化 */
    @Test
    @ExpectedDefect(value = "DEFECT-C12",
            reason = "McpClientTool#listTools L84 在 catch 异常后仍写入空 list 缓存，导致工具永久不可用")
    void mcpClientToolShouldNotPoisonCacheWhenListToolsTemporarilyFails() {
        McpClientTool tool = new McpClientTool();
        Mcp mcp = buildMcp(11L, 1L, "flaky", McpTypeEnum.REMOTE.getCode(), 0,
                "{\"transport\":\"http\",\"url\":\"http://mcp.example.invalid/mcp\"}");

        McpSchema.Tool okTool = McpSchema.Tool.builder("ping").description("p").inputSchema(Map.of("type", "object")).build();
        McpSyncClient syncClient = mock(McpSyncClient.class);
        when(syncClient.listTools())
                .thenThrow(new RuntimeException("temp network blip"))
                .thenReturn(new McpSchema.ListToolsResult(List.of(okTool), null));
        McpClient.SyncSpec syncSpec = mock(McpClient.SyncSpec.class);
        when(syncSpec.requestTimeout(any(Duration.class))).thenReturn(syncSpec);
        when(syncSpec.initializationTimeout(any(Duration.class))).thenReturn(syncSpec);
        when(syncSpec.build()).thenReturn(syncClient);

        try (MockedStatic<McpClient> mocked = Mockito.mockStatic(McpClient.class)) {
            mocked.when(() -> McpClient.sync(any(io.modelcontextprotocol.spec.McpClientTransport.class)))
                    .thenReturn(syncSpec);
            assertTrue(tool.listTools(mcp).isEmpty());
            assertEquals(1, tool.listTools(mcp).size(), "临时失败恢复后应重新拉取到工具列表");
        }
    }

    /* McpToolFactory：工具命名 slugify + __ + toolName、空 schema 补默认、跳过停用 */
    @Test
    void mcpToolFactoryBuildsToolCallbacksAndSkipsDisabled() {
        McpClientTool clientTool = mock(McpClientTool.class);
        McpToolFactory factory = new McpToolFactory();
        TestReflectSupport.setField(factory, "mcpService", mcpService);
        TestReflectSupport.setField(factory, "mcpClient", clientTool);

        Mcp active = buildMcp(1L, 1L, "Demo-MCP", 0, 0, "{}");
        Mcp disabled = buildMcp(2L, 1L, "Off", 0, 1, "{}");
        when(mcpService.listByIds(List.of(1L, 2L))).thenReturn(List.of(active, disabled));
        when(clientTool.listTools(active)).thenReturn(List.of(
                new McpClientTool.McpToolInfo(1L, "Demo-MCP", "hello", "hi", Map.of())
        ));

        Agent agent = new Agent();
        agent.setSpaceId(1L);
        agent.setMcpIds("1,2");

        List<Object> callbacks = factory.buildTools(agent);
        assertEquals(1, callbacks.size());
        assertEquals("demo_mcp__hello", ((ToolCallback) callbacks.get(0)).getToolDefinition().name());
    }

    /* ARCH-C01：McpToolFactory#buildTools 未校验 mcp.spaceId == agent.spaceId */
    @Test
    @ExpectedDefect(value = "ARCH-C01",
            reason = "McpToolFactory#buildTools L65 仅检查 status==1，未过滤跨空间 MCP")
    void mcpToolFactoryShouldSkipCrossSpaceMcp() {
        McpClientTool clientTool = mock(McpClientTool.class);
        McpToolFactory factory = new McpToolFactory();
        TestReflectSupport.setField(factory, "mcpService", mcpService);
        TestReflectSupport.setField(factory, "mcpClient", clientTool);

        Mcp otherSpace = buildMcp(99L, 2L, "OtherSpace", 0, 0, "{}");
        when(mcpService.listByIds(List.of(99L))).thenReturn(List.of(otherSpace));
        when(clientTool.listTools(otherSpace)).thenReturn(List.of(
                new McpClientTool.McpToolInfo(99L, "OtherSpace", "leak", "d", Map.of())
        ));

        Agent agent = new Agent();
        agent.setSpaceId(1L);
        agent.setMcpIds("99");

        List<Object> callbacks = factory.buildTools(agent);
        assertTrue(callbacks.isEmpty(), "不应装配来自其他空间的 MCP");
    }

    /* McpServiceImpl：REMOTE/LOCAL 校验、test 跨空间拦截与成功映射 */
    @Test
    void mcpServiceNormalizesConfigAndTestsOwnership() {
        McpClientTool clientTool = mock(McpClientTool.class);
        McpServiceImpl service = new McpServiceImpl();
        TestReflectSupport.setField(service, "mcpMapper", mcpMapper);
        TestReflectSupport.setField(service, "mcpClient", clientTool);

        McpDTO noUrl = new McpDTO();
        noUrl.setName("r1");
        noUrl.setType(McpTypeEnum.REMOTE.getCode());
        assertFalse(service.insert(1L, noUrl).isSuccess());

        McpDTO noCmd = new McpDTO();
        noCmd.setName("l1");
        noCmd.setType(McpTypeEnum.LOCAL.getCode());
        assertFalse(service.insert(1L, noCmd).isSuccess());

        McpDTO okRemote = new McpDTO();
        okRemote.setName("r-ok");
        okRemote.setType(McpTypeEnum.REMOTE.getCode());
        okRemote.setUrl("http://mcp.example.invalid/mcp");
        when(mcpMapper.insert(any())).thenReturn(1);
        assertTrue(service.insert(1L, okRemote).isSuccess());

        Mcp other = buildMcp(20L, 2L, "other", 0, 0, "{}");
        when(mcpMapper.load(20L)).thenReturn(other);
        assertFalse(service.test(1L, 20L).isSuccess());

        Mcp mine = buildMcp(10L, 1L, "mine", 0, 0, "{}");
        when(mcpMapper.load(10L)).thenReturn(mine);
        McpClientTool.McpConnectResult tr = mock(McpClientTool.McpConnectResult.class);
        when(tr.isConnectable()).thenReturn(true);
        when(tr.getTools()).thenReturn(List.of(new McpClientTool.McpToolDetail("t1", "T1", "d1")));
        when(clientTool.test(mine)).thenReturn(tr);
        Response<McpConnectDTO> resp = service.test(1L, 10L);
        assertTrue(resp.isSuccess());
        assertTrue(resp.getData().isConnectable());
    }

    /* ARCH-C01：McpController#delete 跨空间越权 */
    @Test
    @ExpectedDefect(value = "ARCH-C01",
            reason = "McpController#delete/update 未将 spaceId 传入 Service，可跨空间删改 MCP")
    void mcpDeleteShouldRejectCrossSpace() throws Exception {
        McpClientTool clientTool = mock(McpClientTool.class);
        McpServiceImpl service = new McpServiceImpl();
        TestReflectSupport.setField(service, "mcpMapper", mcpMapper);
        TestReflectSupport.setField(service, "mcpClient", clientTool);
        McpController controller = new McpController();
        TestReflectSupport.setField(controller, "mcpService", service);
        TestReflectSupport.setField(controller, "spaceService", spaceService);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(controller).build();

        SpaceContext ctx = new SpaceContext();
        ctx.setUserId(10);
        ctx.setSpaceId(1L);
        when(spaceService.checkSpace(any(), eq(1))).thenReturn(Response.ofSuccess(ctx));
        when(mcpMapper.deleteByIds(List.of(200L))).thenReturn(1);

        MvcResult res = mvc.perform(post("/mcp/delete")
                        .header("xxl-space-id", "1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("[200]"))
                .andExpect(status().isOk())
                .andReturn();
        assertFalse(res.getResponse().getContentAsString().contains("\"code\":200"));
    }

    /* DEFECT-C17：同时传 dto.url 和缺 url 的 dto.config 时，normalizeConfig 未回填 url 进 config */
    @Test
    @ExpectedDefect(value = "DEFECT-C17",
            reason = "McpServiceImpl#normalizeConfig 在 config 非空但缺 url 时未回填 dto.url，运行期报配置不完整")
    void mcpNormalizeConfigShouldBackfillUrlIntoConfigJson() {
        McpServiceImpl service = new McpServiceImpl();
        McpDTO dto = new McpDTO();
        dto.setName("r1");
        dto.setType(McpTypeEnum.REMOTE.getCode());
        dto.setUrl("http://mcp.example.invalid/mcp");
        dto.setConfig("{\"transport\":\"http\"}");

        TestReflectSupport.invoke(service, "normalizeConfig", dto);
        assertTrue(dto.getConfig() != null && dto.getConfig().contains("http://mcp.example.invalid/mcp"),
                "落库 config 应包含回填的 url，实际=" + dto.getConfig());
    }

    private static Mcp buildMcp(long id, long spaceId, String name, int type, int status, String config) {
        Mcp m = new Mcp();
        m.setId(id);
        m.setSpaceId(spaceId);
        m.setName(name);
        m.setType(type);
        m.setStatus(status);
        m.setConfig(config);
        m.setUrl("http://mcp.example.invalid/mcp");
        return m;
    }

}
