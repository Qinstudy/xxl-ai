package com.xxl.ai.api.framework.constant.enums;

import com.xxl.ai.api.framework.model.entity.Resource;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 框架全部内置枚举（XxlRoleEnum 及 9 个 IEnum）单元测试
 *
 * @author xxl-ai 2026-12-25
 */
class FrameworkEnumsTest {

    /* XxlRoleEnum：ADMIN/USER 编码、match 与角色菜单树完整性 */
    @Test
    void xxlRoleEnumMatchesAndBuildsMenuTrees() {
        assertEquals(XxlRoleEnum.ADMIN, XxlRoleEnum.match("admin"));
        assertEquals(XxlRoleEnum.USER, XxlRoleEnum.match("user"));
        assertNull(XxlRoleEnum.match("ghost"));
        assertNull(XxlRoleEnum.match(null));

        List<Resource> userList = XxlRoleEnum.getResources(XxlRoleEnum.USER);
        List<Resource> adminList = XxlRoleEnum.getResources(XxlRoleEnum.ADMIN);
        assertEquals(15, userList.size());
        assertEquals(20, adminList.size());
        assertTrue(XxlRoleEnum.getResources("unknown").isEmpty());

        Set<String> userPerms = userList.stream().map(Resource::getPermission).collect(Collectors.toSet());
        Set<String> adminPerms = adminList.stream().map(Resource::getPermission).collect(Collectors.toSet());
        assertFalse(userPerms.contains("system:config"));
        assertFalse(userPerms.contains("system:log"));
        assertTrue(adminPerms.contains("system:config"));
        assertTrue(adminPerms.contains("system:log"));
        assertTrue(adminPerms.contains("space:default"));
    }

    /* 平台其余 9 个 IEnum：编码非负、标题非空与 match 方法覆盖 */
    @Test
    void allPlatformIEnumsExposeValidCodesTitlesAndMatches() {
        assertEquals(2, ConfigStatusEnum.values().length);
        assertEquals(0, ConfigStatusEnum.NORMAL.getCode());
        assertEquals(1, ConfigStatusEnum.DISABLED.getCode());

        assertEquals(LogTypeEnum.OPT_LOG, LogTypeEnum.match(0));
        assertEquals(LogTypeEnum.LOGIN_LOG, LogTypeEnum.match(1));
        assertNull(LogTypeEnum.match(999));

        assertEquals(LogModuleEnum.USER, LogModuleEnum.match(1001));
        assertEquals(LogModuleEnum.LOGIN, LogModuleEnum.match(1301));
        assertNull(LogModuleEnum.match(-1));

        for (var val : OrgStatuEnum.values()) {
            assertNotNull(val.getTitle());
        }
        for (var val : ResourceStatuEnum.values()) {
            assertNotNull(val.getTitle());
        }
        assertEquals(3, ResourceTypeEnum.values().length);
        assertEquals(2, ResourceVisibleEnum.values().length);
        assertEquals(2, RoleStatusEnum.values().length);
        assertEquals(2, UserStatuEnum.values().length);
    }

}
