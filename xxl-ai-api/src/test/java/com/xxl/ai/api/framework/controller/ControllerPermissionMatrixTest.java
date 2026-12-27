package com.xxl.ai.api.framework.controller;

import com.xxl.ai.api.framework.constant.enums.XxlRoleEnum;
import com.xxl.ai.api.framework.controller.base.FileController;
import com.xxl.ai.api.framework.controller.base.IndexController;
import com.xxl.ai.api.framework.controller.system.ConfigController;
import com.xxl.ai.api.framework.controller.system.DictController;
import com.xxl.ai.api.framework.controller.system.LogController;
import com.xxl.ai.api.framework.controller.system.RoleController;
import com.xxl.ai.api.framework.model.entity.Config;
import com.xxl.ai.api.framework.model.entity.Resource;
import com.xxl.ai.api.framework.service.ConfigService;
import com.xxl.ai.api.framework.service.RoleService;
import com.xxl.ai.api.framework.util.I18nUtil;
import com.xxl.ai.api.testsupport.ExpectedDefect;
import com.xxl.ai.api.testsupport.I18nTestSupport;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import com.xxl.sso.core.annotation.XxlSso;
import com.xxl.tool.response.Response;
import org.junit.jupiter.api.Test;
import org.mockito.MockedStatic;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.type.filter.AnnotationTypeFilter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 全量 @RestController @XxlSso 权限矩阵反射审计与基础端点 MockMvc 测试（含 ARCH-C02 锁定）
 *
 * @author xxl-ai 2026-12-25
 */
class ControllerPermissionMatrixTest {

    private static final Set<String> PUBLIC_CHAT_CONTROLLERS = Set.of(
            "ChatController", "ChatFileController", "ChatSessionController", "VisitorController"
    );

    /* 全量扫描 26 个 @RestController：验证公开端 login=false 及管理端权限标记无漂移 */
    @Test
    void scanAllRestControllersAndVerifyPublicAndAdminAnnotations() throws Exception {
        List<Class<?>> controllers = scanControllers();
        assertEquals(26, controllers.size(), "当前项目应精确包含 26 个 @RestController");

        Set<String> validPerms = XxlRoleEnum.getResources(XxlRoleEnum.ADMIN).stream()
                .map(Resource::getPermission)
                .filter(p -> p != null && !p.isBlank())
                .collect(Collectors.toSet());

        List<String> violations = new ArrayList<>();
        for (Class<?> clazz : controllers) {
            String simple = clazz.getSimpleName();
            for (Method m : handlerMethods(clazz)) {
                XxlSso sso = m.getAnnotation(XxlSso.class);
                if (PUBLIC_CHAT_CONTROLLERS.contains(simple)) {
                    if (sso == null || sso.login()) {
                        violations.add(simple + "#" + m.getName() + " 必须显式标 @XxlSso(login=false)");
                    }
                    continue;
                }
                if (sso != null && !sso.permission().isBlank() && !validPerms.contains(sso.permission())) {
                    violations.add(simple + "#" + m.getName() + " 使用了未注册权限: " + sso.permission());
                }
            }
        }
        assertTrue(violations.isEmpty(), "权限矩阵违规: " + violations);
    }

    /* ARCH-C02：ConfigController 全部 6 个方法均缺失 permission="system:config" */
    @Test
    @ExpectedDefect(value = "ARCH-C02",
            reason = "ConfigController 全 6 个方法仅标裸 @XxlSso，缺失 permission=\"system:config\"")
    void configControllerShouldRequireSystemConfigPermission() {
        List<String> missing = missingPermissionMethods(ConfigController.class, "system:config");
        assertTrue(missing.isEmpty(), "ConfigController 缺失 system:config 权限: " + missing);
    }

    /* ARCH-C02：LogController 全部 7 个方法均缺失 permission="system:log" */
    @Test
    @ExpectedDefect(value = "ARCH-C02",
            reason = "LogController 全 7 个方法仅标裸 @XxlSso，缺失 permission=\"system:log\"")
    void logControllerShouldRequireSystemLogPermission() {
        List<String> missing = missingPermissionMethods(LogController.class, "system:log");
        assertTrue(missing.isEmpty(), "LogController 缺失 system:log 权限: " + missing);
    }

    /* ARCH-C02：FileController#upload 完全漏标 @XxlSso */
    @Test
    @ExpectedDefect(value = "ARCH-C02",
            reason = "FileController#upload 未标注 @XxlSso，缺少显式鉴权与权限控制")
    void fileControllerUploadShouldDeclareXxlSsoAnnotation() throws Exception {
        Method upload = FileController.class.getDeclaredMethod("upload", org.springframework.web.multipart.MultipartFile.class);
        XxlSso sso = upload.getAnnotation(XxlSso.class);
        assertNotNull(sso, "FileController#upload 必须显式标注 @XxlSso");
        assertFalse(sso.permission().isBlank(), "FileController#upload 应配置权限标识");
    }

    /* DictController / RoleController / IndexController#loadBaseConfig 冒烟 */
    @Test
    void dictRoleAndIndexEndpointsWork() throws Exception {
        DictController dict = new DictController();
        MockMvc dictMvc = MockMvcBuilders.standaloneSetup(dict).build();
        dictMvc.perform(get("/system/dict/loadEnumItem").param("enumName", "ModelTypeEnum"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));
        dictMvc.perform(get("/system/dict/loadEnumItem").param("enumName", "NoSuchEnum"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(500));

        RoleService roleService = mock(RoleService.class);
        when(roleService.queryRoleList()).thenReturn(List.of());
        RoleController role = new RoleController();
        TestReflectSupport.setField(role, "roleService", roleService);
        MockMvc roleMvc = MockMvcBuilders.standaloneSetup(role).build();
        roleMvc.perform(get("/system/role/list"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));

        ConfigService configService = mock(ConfigService.class);
        Config captcha = new Config();
        captcha.setValue("true");
        when(configService.loadByKeyWithCache("system.login.captcha.enabled")).thenReturn(Response.ofSuccess(captcha));
        IndexController index = new IndexController();
        TestReflectSupport.setField(index, "configService", configService);
        MockMvc indexMvc = MockMvcBuilders.standaloneSetup(index).build();
        try (MockedStatic<I18nUtil> mocked = I18nTestSupport.mockEcho()) {
            mocked.when(I18nUtil::getI18n).thenReturn("zh");
            indexMvc.perform(get("/loadBaseConfig"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.language").value("zh"))
                    .andExpect(jsonPath("$.data.captchaEnabled").value(true));
        }
    }

    private static List<String> missingPermissionMethods(Class<?> clazz, String expectedPerm) {
        List<String> missing = new ArrayList<>();
        for (Method m : handlerMethods(clazz)) {
            XxlSso sso = m.getAnnotation(XxlSso.class);
            if (sso == null || !expectedPerm.equals(sso.permission())) {
                missing.add(m.getName());
            }
        }
        return missing;
    }

    private static List<Method> handlerMethods(Class<?> clazz) {
        List<Method> result = new ArrayList<>();
        for (Method m : clazz.getDeclaredMethods()) {
            if (m.isAnnotationPresent(RequestMapping.class)
                    || m.isAnnotationPresent(GetMapping.class)
                    || m.isAnnotationPresent(PostMapping.class)
                    || m.isAnnotationPresent(PutMapping.class)
                    || m.isAnnotationPresent(DeleteMapping.class)) {
                result.add(m);
            }
        }
        return result;
    }

    private static List<Class<?>> scanControllers() throws ClassNotFoundException {
        ClassPathScanningCandidateComponentProvider scanner =
                new ClassPathScanningCandidateComponentProvider(false);
        scanner.addIncludeFilter(new AnnotationTypeFilter(RestController.class));
        List<Class<?>> result = new ArrayList<>();
        for (BeanDefinition bd : scanner.findCandidateComponents("com.xxl.ai.api")) {
            result.add(Class.forName(bd.getBeanClassName()));
        }
        return result;
    }

}
