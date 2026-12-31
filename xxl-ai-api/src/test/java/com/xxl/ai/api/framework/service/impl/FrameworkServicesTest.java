package com.xxl.ai.api.framework.service.impl;

import com.xxl.ai.api.business.space.model.entity.Space;
import com.xxl.ai.api.business.space.mapper.UserSpaceMapper;
import com.xxl.ai.api.business.space.service.SpaceService;
import com.xxl.ai.api.framework.mapper.ConfigMapper;
import com.xxl.ai.api.framework.mapper.LogMapper;
import com.xxl.ai.api.framework.mapper.UserMapper;
import com.xxl.ai.api.framework.model.dto.UserDTO;
import com.xxl.ai.api.framework.model.entity.Config;
import com.xxl.ai.api.framework.model.entity.Log;
import com.xxl.ai.api.framework.model.entity.User;
import com.xxl.ai.api.framework.service.RoleService;
import com.xxl.ai.api.framework.util.I18nUtil;
import com.xxl.ai.api.testsupport.ExpectedDefect;
import com.xxl.ai.api.testsupport.I18nTestSupport;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import com.xxl.tool.crypto.Sha256Tool;
import com.xxl.tool.response.Response;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 框架服务（Config / User / Log / Role）单元测试（含 DEFECT-C01/C05/C06/C07 锁定）
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class FrameworkServicesTest {

    @Mock
    private ConfigMapper configMapper;
    @Mock
    private UserMapper userMapper;
    @Mock
    private RoleService roleService;
    @Mock
    private SpaceService spaceService;
    @Mock
    private UserSpaceMapper userSpaceMapper;
    @Mock
    private LogMapper logMapper;

    /* ConfigServiceImpl：新增校验、修改禁止改 key、本地缓存命中 */
    @Test
    void configServiceValidatesAndCachesReads() {
        ConfigServiceImpl service = new ConfigServiceImpl();
        TestReflectSupport.setField(service, "configMapper", configMapper);

        assertEquals("必要参数缺失", service.insert(null).getMsg());
        Config badKey = buildConfig(0, "名", "BAD_KEY", "v");
        assertEquals("配置Key格式不正确", service.insert(badKey).getMsg());
        Config shortKey = buildConfig(0, "名", "abc", "v");
        assertEquals("配置Key长度需在4-100之间", service.insert(shortKey).getMsg());

        Config existed = buildConfig(1, "名", "sys.demo", "v1");
        when(configMapper.loadByKey("sys.demo")).thenReturn(existed);
        assertEquals("配置Key已存在", service.insert(buildConfig(0, "名", "sys.demo", "v2")).getMsg());

        when(configMapper.load(1)).thenReturn(existed);
        assertEquals("配置Key创建后不可修改", service.update(buildConfig(1, "名", "sys.other", "v2")).getMsg());

        assertEquals("v1", service.loadByKeyWithCache("sys.demo").getData().getValue());
        assertEquals("v1", service.loadByKeyWithCache("sys.demo").getData().getValue());
        // insert 校验重复查库 1 次 + 缓存未命中回源 1 次 = 2 次（第二次缓存读取不再查库）
        verify(configMapper, times(2)).loadByKey("sys.demo");
    }

    /* DEFECT-C01：ConfigServiceImpl#update 与 delete 后未主动驱逐 30s 本地 LRU 缓存 */
    @Test
    @ExpectedDefect(value = "DEFECT-C01",
            reason = "ConfigServiceImpl#update/delete 未驱逐 configCache，立即读取仍命中陈旧 30s 缓存")
    void configUpdateShouldEvictLocalCacheImmediately() {
        ConfigServiceImpl service = new ConfigServiceImpl();
        TestReflectSupport.setField(service, "configMapper", configMapper);

        Config oldCfg = buildConfig(1, "验证码", "system.login.captcha.enabled", "true");
        Config newCfg = buildConfig(1, "验证码", "system.login.captcha.enabled", "false");
        when(configMapper.loadByKey("system.login.captcha.enabled")).thenReturn(oldCfg, newCfg);
        when(configMapper.load(1)).thenReturn(oldCfg);
        when(configMapper.update(newCfg)).thenReturn(1);

        assertEquals("true", service.loadByKeyWithCache("system.login.captcha.enabled").getData().getValue());
        assertTrue(service.update(newCfg).isSuccess());
        assertEquals("false", service.loadByKeyWithCache("system.login.captcha.enabled").getData().getValue());
    }

    /* UserServiceImpl：新增加密与默认空间授权、删自己拦截、修改密码与个人资料更新 */
    @Test
    void userServiceCrudAndPasswordFlowWork() {
        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            UserServiceImpl service = new UserServiceImpl();
            TestReflectSupport.setField(service, "userMapper", userMapper);
            TestReflectSupport.setField(service, "roleService", roleService);
            TestReflectSupport.setField(service, "spaceService", spaceService);
            TestReflectSupport.setField(service, "userSpaceMapper", userSpaceMapper);

            UserDTO dto = new UserDTO();
            dto.setUsername("tester01");
            dto.setPassword("fakePass1");
            dto.setRole("user");
            when(userMapper.loadByUserName("tester01")).thenReturn(null);
            Space defaultSpace = new Space();
            defaultSpace.setId(1L);
            when(spaceService.loadByCode("default")).thenReturn(defaultSpace);
            when(userMapper.insert(any())).thenAnswer(inv -> {
                User u = inv.getArgument(0);
                u.setId(10);
                return 1;
            });
            assertTrue(service.insert(dto).isSuccess());
            verify(spaceService).saveUserSpaces(10, List.of(1));

            assertFalse(service.deleteByIds(List.of(10), 10).isSuccess());
            when(userMapper.deleteByIds(List.of(11))).thenReturn(1);
            assertTrue(service.deleteByIds(List.of(11), 10).isSuccess());
            verify(userSpaceMapper).deleteByUserId(11);

            User user = new User();
            user.setId(10);
            user.setUsername("tester01");
            user.setPassword(Sha256Tool.sha256("oldPass1"));
            when(userMapper.loadByUserName("tester01")).thenReturn(user);
            when(userMapper.update(any())).thenReturn(1);
            assertFalse(service.updatePwd("tester01", "wrongOld", "newPass1").isSuccess());
            assertTrue(service.updatePwd("tester01", "oldPass1", "newPass1").isSuccess());

            assertFalse(service.updateProfile("tester01", new UserDTO()).isSuccess());
            UserDTO profile = new UserDTO();
            profile.setRealName("昵称");
            profile.setEmail("a@example.invalid");
            assertTrue(service.updateProfile("tester01", profile).isSuccess());
        }
    }

    /* DEFECT-C05：UserServiceImpl#updatePwd 校验空密码缺少 return，导致 NPE / 错报长度 */
    @Test
    @ExpectedDefect(value = "DEFECT-C05",
            reason = "UserServiceImpl#updatePwd L187-192 校验空串漏写 return，传 null 直接 NPE")
    void updatePwdShouldReturnFailInsteadOfNpeOnNullNewPassword() {
        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            UserServiceImpl service = new UserServiceImpl();
            TestReflectSupport.setField(service, "userMapper", userMapper);

            Response<String> resp = assertDoesNotThrow(
                    () -> service.updatePwd("tester01", "oldPass1", null),
                    "新密码为 null 不应抛出 NullPointerException");
            assertFalse(resp.isSuccess());
        }
    }

    /* DEFECT-C06：UserServiceImpl#update 仅比对入参 username，伪造 username 可绕过自改保护 */
    @Test
    @ExpectedDefect(value = "DEFECT-C06",
            reason = "UserServiceImpl#update L149 信任入参 dto.username，伪造后可禁用/降权当前登录用户自身")
    void updateUserShouldRejectSelfModificationEvenWithSpoofedUsername() {
        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            UserServiceImpl service = new UserServiceImpl();
            TestReflectSupport.setField(service, "userMapper", userMapper);
            TestReflectSupport.setField(service, "spaceService", spaceService);

            UserDTO spoof = new UserDTO();
            spoof.setId(1);
            spoof.setUsername("spoofed_other_name");
            spoof.setRole("user");
            spoof.setStatus(1);
            when(userMapper.update(any())).thenReturn(1);

            assertFalse(service.update(spoof, "admin").isSuccess(), "不得允许绕过自改保护修改自己");
        }
    }

    /* DEFECT-C07：UserServiceImpl#loadProfile 使用 adapt2dto(user, true) 泄露密码哈希 */
    @Test
    @ExpectedDefect(value = "DEFECT-C07",
            reason = "UserServiceImpl#loadProfile L273 调用 UserAdaptor.adapt2dto(user, true) 透出 SHA-256 密码哈希")
    void loadProfileShouldNotExposePasswordHash() {
        UserServiceImpl service = new UserServiceImpl();
        TestReflectSupport.setField(service, "userMapper", userMapper);
        TestReflectSupport.setField(service, "roleService", roleService);

        User user = new User();
        user.setId(1);
        user.setUsername("admin");
        user.setPassword("fake-sha256-hash");
        user.setRole("admin");
        when(userMapper.loadByUserName("admin")).thenReturn(user);
        when(roleService.queryRoleNameByCode("admin")).thenReturn("管理员");

        UserDTO dto = service.loadProfile("admin").getData();
        assertNull(dto.getPassword(), "loadProfile 不得返回密码哈希");
    }

    /* LogServiceImpl 与 RoleServiceImpl 基础契约 */
    @Test
    void logServiceAndRoleServiceWork() {
        LogServiceImpl logService = new LogServiceImpl();
        TestReflectSupport.setField(logService, "logMapper", logMapper);
        assertEquals("必要参数缺失", logService.insert(null).getMsg());
        when(logMapper.insert(any())).thenReturn(1);
        assertTrue(logService.insert(new Log()).isSuccess());
        when(logMapper.delete(List.of(1))).thenReturn(1);
        assertTrue(logService.delete(List.of(1)).isSuccess());

        RoleServiceImpl roleServiceImpl = new RoleServiceImpl();
        TestReflectSupport.setField(roleServiceImpl, "userMapper", userMapper);
        assertEquals(2, roleServiceImpl.queryRoleList().size());
        assertEquals("管理员", roleServiceImpl.queryRoleNameByCode("admin"));
        assertNull(roleServiceImpl.queryRoleNameByCode("none"));

        User admin = new User();
        admin.setId(1);
        admin.setRole("admin");
        when(userMapper.load(1)).thenReturn(admin);
        assertEquals(1, roleServiceImpl.queryRoleByUserid(1).size());
        assertEquals(20, roleServiceImpl.queryResourceByUserid(1, -1).size());
        assertEquals(17, roleServiceImpl.queryResourceByUserid(1, 0).size());
        assertEquals(3, roleServiceImpl.queryResourceByUserid(1, 1).size());
    }

    private static Config buildConfig(int id, String name, String key, String value) {
        Config c = new Config();
        c.setId(id);
        c.setName(name);
        c.setKey(key);
        c.setValue(value);
        c.setStatus(0);
        return c;
    }

}
