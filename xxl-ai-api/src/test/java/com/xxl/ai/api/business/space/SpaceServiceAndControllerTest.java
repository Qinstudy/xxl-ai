package com.xxl.ai.api.business.space;

import com.xxl.ai.api.business.agent.mapper.AgentMapper;
import com.xxl.ai.api.business.knowledge.mapper.KnowledgeBaseMapper;
import com.xxl.ai.api.business.mcp.mapper.McpMapper;
import com.xxl.ai.api.business.skill.mapper.SkillMapper;
import com.xxl.ai.api.business.space.controller.SpaceController;
import com.xxl.ai.api.business.space.mapper.SpaceMapper;
import com.xxl.ai.api.business.space.mapper.UserSpaceMapper;
import com.xxl.ai.api.business.space.model.SpaceContext;
import com.xxl.ai.api.business.space.model.adaptor.SpaceAdaptor;
import com.xxl.ai.api.business.space.model.dto.SpaceDTO;
import com.xxl.ai.api.business.space.model.entity.Space;
import com.xxl.ai.api.business.space.service.SpaceService;
import com.xxl.ai.api.business.space.service.impl.SpaceServiceImpl;
import com.xxl.ai.api.business.supplier.mapper.SupplierMapper;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import com.xxl.sso.core.model.LoginInfo;
import com.xxl.tool.response.PageModel;
import com.xxl.tool.response.Response;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.Date;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 业务空间模块（SpaceAdaptor / SpaceServiceImpl / SpaceController）单元测试
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class SpaceServiceAndControllerTest {

    @Mock
    private SpaceMapper spaceMapper;
    @Mock
    private UserSpaceMapper userSpaceMapper;
    @Mock
    private SupplierMapper supplierMapper;
    @Mock
    private McpMapper mcpMapper;
    @Mock
    private SkillMapper skillMapper;
    @Mock
    private KnowledgeBaseMapper knowledgeBaseMapper;
    @Mock
    private AgentMapper agentMapper;

    private SpaceServiceImpl spaceService;

    @BeforeEach
    void setUp() {
        spaceService = new SpaceServiceImpl();
        TestReflectSupport.setField(spaceService, "spaceMapper", spaceMapper);
        TestReflectSupport.setField(spaceService, "userSpaceMapper", userSpaceMapper);
        TestReflectSupport.setField(spaceService, "supplierMapper", supplierMapper);
        TestReflectSupport.setField(spaceService, "mcpMapper", mcpMapper);
        TestReflectSupport.setField(spaceService, "skillMapper", skillMapper);
        TestReflectSupport.setField(spaceService, "knowledgeBaseMapper", knowledgeBaseMapper);
        TestReflectSupport.setField(spaceService, "agentMapper", agentMapper);
    }

    /* SpaceAdaptor：null 容错、字段双向映射与日期格式化、空列表返回空集合 */
    @Test
    void adaptorMapsBidirectionallyAndHandlesNull() {
        assertNull(SpaceAdaptor.adapt(null));
        assertNull(SpaceAdaptor.adapt2dto((Space) null));
        assertTrue(SpaceAdaptor.adapt2dto((List<Space>) null).isEmpty());
        assertTrue(SpaceAdaptor.adapt2dto(List.of()).isEmpty());

        SpaceDTO dto = new SpaceDTO();
        dto.setId(2L);
        dto.setName("研发空间");
        dto.setCode("dev2");
        dto.setStatus(0);
        dto.setRemark("desc");

        Space entity = SpaceAdaptor.adapt(dto);
        assertEquals(2L, entity.getId());
        assertEquals("研发空间", entity.getName());
        assertEquals("dev2", entity.getCode());
        assertEquals(0, entity.getStatus());
        assertEquals("desc", entity.getRemark());

        Date now = new Date();
        entity.setAddTime(now);
        entity.setUpdateTime(now);
        SpaceDTO back = SpaceAdaptor.adapt2dto(entity);
        assertEquals("研发空间", back.getName());
        assertNotNull(back.getAddTime());
        assertNotNull(back.getUpdateTime());
    }

    /* insert/update：名称非空、编码格式正则、编码唯一性校验 */
    @Test
    void insertAndUpdateValidateNameCodeAndUniqueness() {
        assertFalse(spaceService.insert(null).isSuccess());

        SpaceDTO noName = new SpaceDTO();
        noName.setCode("dev");
        assertEquals("空间名称不能为空", spaceService.insert(noName).getMsg());

        SpaceDTO noCode = new SpaceDTO();
        noCode.setName("开发");
        assertEquals("空间编码不能为空", spaceService.insert(noCode).getMsg());

        SpaceDTO badCode = new SpaceDTO();
        badCode.setName("开发");
        badCode.setCode("1Dev_bad");
        assertTrue(spaceService.insert(badCode).getMsg().contains("编码格式错误"));

        SpaceDTO dup = new SpaceDTO();
        dup.setName("开发");
        dup.setCode(" dev1 ");
        Space existed = buildSpace(10L, "已有", "dev1", 0);
        when(spaceMapper.loadByCode("dev1")).thenReturn(existed);
        assertEquals("空间编码已存在", spaceService.insert(dup).getMsg());

        dup.setId(10L);
        when(spaceMapper.update(any())).thenReturn(1);
        assertTrue(spaceService.update(dup).isSuccess());

        SpaceDTO conflict = new SpaceDTO();
        conflict.setId(20L);
        conflict.setName("冲突");
        conflict.setCode("dev1");
        assertEquals("空间编码已存在", spaceService.update(conflict).getMsg());

        SpaceDTO fresh = new SpaceDTO();
        fresh.setName("新空间");
        fresh.setCode("space2");
        when(spaceMapper.loadByCode("space2")).thenReturn(null);
        when(spaceMapper.insert(any())).thenReturn(1);
        assertTrue(spaceService.insert(fresh).isSuccess());
    }

    /* deleteByIds：空列表、保底最后一个空间、已授权用户、5 类资产引用与正常删除 */
    @Test
    void deleteByIdsEnforcesGuardsAndDeletesCleanSpace() {
        assertEquals("请选择要删除的空间", spaceService.deleteByIds(List.of()).getMsg());

        when(spaceMapper.listByIds(List.of(99L))).thenReturn(List.of());
        assertEquals("请选择要删除的空间", spaceService.deleteByIds(List.of(99L)).getMsg());

        Space target = buildSpace(2L, "二号空间", "s2", 0);
        when(spaceMapper.listByIds(List.of(2L))).thenReturn(List.of(target));
        when(spaceMapper.countAll()).thenReturn(1);
        assertTrue(spaceService.deleteByIds(List.of(2L)).getMsg().contains("至少需保留一个"));

        when(spaceMapper.countAll()).thenReturn(2);
        when(userSpaceMapper.countBySpaceId(2L)).thenReturn(1);
        assertTrue(spaceService.deleteByIds(List.of(2L)).getMsg().contains("已授权给用户"));

        when(userSpaceMapper.countBySpaceId(2L)).thenReturn(0);
        when(supplierMapper.countBySpaceId(2L)).thenReturn(1);
        assertTrue(spaceService.deleteByIds(List.of(2L)).getMsg().contains("存在业务资产"));

        when(supplierMapper.countBySpaceId(2L)).thenReturn(0);
        when(mcpMapper.countBySpaceId(2L)).thenReturn(0);
        when(skillMapper.countBySpaceId(2L)).thenReturn(0);
        when(knowledgeBaseMapper.countBySpaceId(2L)).thenReturn(0);
        when(agentMapper.countBySpaceId(2L)).thenReturn(1);
        assertTrue(spaceService.deleteByIds(List.of(2L)).getMsg().contains("存在业务资产"));

        when(agentMapper.countBySpaceId(2L)).thenReturn(0);
        when(spaceMapper.deleteByIds(List.of(2L))).thenReturn(1);
        assertTrue(spaceService.deleteByIds(List.of(2L)).isSuccess());
    }

    /* checkSpace：覆盖未登录、非法 ID、不存在、停用、无权、有权与 admin 放行（无需 static mock XxlSsoHelper） */
    @Test
    void checkSpaceHandlesAuthStatusAndRole() {
        MockHttpServletRequest unauth = new MockHttpServletRequest();
        assertEquals("登录态异常，请重新登录", spaceService.checkSpace(unauth, 1).getMsg());

        MockHttpServletRequest req = new MockHttpServletRequest();
        LoginInfo user = new LoginInfo("10", "u1", "用户1", null, List.of("user"), List.of(), 0L, null);
        req.setAttribute("xxl_sso_user", user);

        assertEquals("请选择业务空间", spaceService.checkSpace(req, null).getMsg());
        assertEquals("请选择业务空间", spaceService.checkSpace(req, 0).getMsg());

        when(spaceMapper.load(99L)).thenReturn(null);
        assertEquals("业务空间不存在", spaceService.checkSpace(req, 99).getMsg());

        when(spaceMapper.load(2L)).thenReturn(buildSpace(2L, "停用空间", "s2", 1));
        assertEquals("业务空间已停用", spaceService.checkSpace(req, 2).getMsg());

        when(spaceMapper.load(1L)).thenReturn(buildSpace(1L, "默认空间", "default", 0));
        when(userSpaceMapper.countByUserAndSpace(10, 1L)).thenReturn(0);
        assertEquals("无该业务空间的访问权限", spaceService.checkSpace(req, 1).getMsg());

        when(userSpaceMapper.countByUserAndSpace(10, 1L)).thenReturn(1);
        Response<SpaceContext> userResp = spaceService.checkSpace(req, 1);
        assertTrue(userResp.isSuccess());
        assertEquals(10, userResp.getData().getUserId());
        assertFalse(userResp.getData().isAdmin());
        assertEquals(1L, userResp.getData().getSpaceId());

        LoginInfo admin = new LoginInfo("1", "admin", "管理员", null, List.of("admin"), List.of(), 0L, null);
        MockHttpServletRequest adminReq = new MockHttpServletRequest();
        adminReq.setAttribute("xxl_sso_user", admin);
        Response<SpaceContext> adminResp = spaceService.checkSpace(adminReq, 1);
        assertTrue(adminResp.isSuccess());
        assertTrue(adminResp.getData().isAdmin());
    }

    /* listByUser 与 saveUserSpaces：管理员查全量、用户授权先删后过滤无效/不存在 ID 批量写入 */
    @Test
    void listByUserAndSaveUserSpacesWorkAsExpected() {
        when(spaceMapper.listAll()).thenReturn(List.of(buildSpace(1L, "s1", "s1", 0)));
        when(spaceMapper.listByUserId(10)).thenReturn(List.of());
        assertEquals(1, spaceService.listByUser(10, true).size());
        assertEquals(0, spaceService.listByUser(10, false).size());

        when(spaceMapper.load(1L)).thenReturn(buildSpace(1L, "s1", "s1", 0));
        when(spaceMapper.load(999L)).thenReturn(null);
        assertTrue(spaceService.saveUserSpaces(10, List.of(0, -1, 999, 1)).isSuccess());
        verify(userSpaceMapper).deleteByUserId(10);
        verify(userSpaceMapper).insertBatch(any());

        org.mockito.Mockito.clearInvocations(userSpaceMapper);
        assertTrue(spaceService.saveUserSpaces(10, List.of()).isSuccess());
        verify(userSpaceMapper).deleteByUserId(10);
        verify(userSpaceMapper, never()).insertBatch(any());
    }

    /* SpaceController：standalone MockMvc 覆盖全部 7 个端点 */
    @Test
    void controllerEndpointsDelegateToService() throws Exception {
        SpaceService mockSvc = mock(SpaceService.class);
        SpaceController controller = new SpaceController();
        TestReflectSupport.setField(controller, "spaceService", mockSvc);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(controller).build();

        PageModel<SpaceDTO> pm = new PageModel<>();
        pm.setData(List.of());
        pm.setTotal(0);
        when(mockSvc.pageList(anyInt(), anyInt(), any(), anyInt())).thenReturn(pm);
        when(mockSvc.load(1L)).thenReturn(buildSpace(1L, "默认", "default", 0));
        when(mockSvc.insert(any())).thenReturn(Response.ofSuccess());
        when(mockSvc.deleteByIds(any())).thenReturn(Response.ofSuccess());
        when(mockSvc.update(any())).thenReturn(Response.ofSuccess());
        when(mockSvc.listByUser(1, true)).thenReturn(List.of(buildSpace(1L, "默认", "default", 0)));
        when(mockSvc.loadSpaceIdsByUserId(10)).thenReturn(Response.ofSuccess(List.of(1, 2)));

        mvc.perform(get("/space/pageList").param("offset", "0").param("pagesize", "10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));
        mvc.perform(get("/space/load").param("id", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.code").value("default"));
        mvc.perform(post("/space/insert").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"n\",\"code\":\"n1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));
        mvc.perform(post("/space/delete").contentType(MediaType.APPLICATION_JSON).content("[2]"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));
        mvc.perform(post("/space/update").contentType(MediaType.APPLICATION_JSON).content("{\"id\":1,\"name\":\"n\",\"code\":\"n1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));
        mvc.perform(get("/space/listByUser").requestAttr("xxl_sso_user",
                        new LoginInfo("1", "admin", "Admin", null, List.of("admin"), List.of(), 0L, null)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value(1));
        mvc.perform(get("/space/listSpaceIdsByUser").param("userId", "10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0]").value(1));
        verify(mockSvc).load(anyLong());
    }

    private static Space buildSpace(long id, String name, String code, int status) {
        Space s = new Space();
        s.setId(id);
        s.setName(name);
        s.setCode(code);
        s.setStatus(status);
        return s;
    }

}
