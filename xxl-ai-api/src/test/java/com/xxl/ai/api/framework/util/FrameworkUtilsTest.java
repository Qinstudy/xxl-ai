package com.xxl.ai.api.framework.util;

import com.xxl.ai.api.framework.model.entity.Config;
import com.xxl.ai.api.framework.service.ConfigService;
import com.xxl.ai.api.testsupport.ExpectedDefect;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import com.xxl.tool.response.Response;
import freemarker.template.Configuration;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 框架工具类（IdListUtil / I18nUtil / Ip2regionUtil）单元测试（含 DEFECT-C10 锁定）
 *
 * @author xxl-ai 2026-12-25
 */
class FrameworkUtilsTest {

    @AfterEach
    void resetStatics() {
        TestReflectSupport.setStaticField(I18nUtil.class, "single", null);
        TestReflectSupport.setStaticField(I18nUtil.class, "prop", null);
        TestReflectSupport.setStaticField(I18nUtil.class, "propI18n", null);
    }

    /* IdListUtil：空值、空白项、非法数字跳过与保序保留 */
    @Test
    void idListUtilParsesValidLongsInOrder() {
        assertEquals(List.of(), IdListUtil.parseLongIds(null));
        assertEquals(List.of(), IdListUtil.parseLongIds("   "));
        assertEquals(List.of(3L, 1L, 3L, 2L), IdListUtil.parseLongIds(" 3, , abc, 1, 3, 2 "));
    }

    /* I18nUtil：语言选择（zh/en/非法回退 zh）、属性读取与多键 JSON 导出 */
    @Test
    void i18nUtilLoadsLanguagesAndMultStrings() {
        ConfigService configService = mock(ConfigService.class);
        Configuration fmConfig = mock(Configuration.class);
        I18nUtil util = new I18nUtil();
        TestReflectSupport.setField(util, "configService", configService);
        TestReflectSupport.setField(util, "configuration", fmConfig);
        util.afterPropertiesSet();

        Config enCfg = new Config();
        enCfg.setValue("en");
        when(configService.loadByKeyWithCache("system.i18n.language")).thenReturn(Response.ofSuccess(enCfg));
        assertEquals("en", I18nUtil.getI18n());
        assertNotNull(I18nUtil.getString("admin_name_full"));
        assertNull(I18nUtil.getString("non_existent_key_xyz"));

        String subset = I18nUtil.getMultString("admin_name_full");
        assertTrue(subset.contains("admin_name_full"));
        String all = I18nUtil.getMultString();
        assertTrue(all.length() > subset.length());

        Config badCfg = new Config();
        badCfg.setValue("fr");
        when(configService.loadByKeyWithCache("system.i18n.language")).thenReturn(Response.ofSuccess(badCfg));
        assertEquals("zh", I18nUtil.getI18n());
    }

    /* Ip2regionUtil：代理头优先级、unknown 降级、本机地址与真实 xdb 公网解析 */
    @Test
    void ip2regionUtilResolvesHeadersAndRegions() {
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("198.51.100.1");
        req.addHeader("x-forwarded-for", "unknown");
        req.addHeader("Proxy-Client-IP", "203.0.113.5");
        assertEquals("203.0.113.5", Ip2regionUtil.getIp(req));

        MockHttpServletRequest localReq = new MockHttpServletRequest();
        localReq.setRemoteAddr("127.0.0.1");
        String localIp = Ip2regionUtil.getIp(localReq);
        assertNotNull(localIp);
        assertFalse(localIp.isBlank());

        assertNull(Ip2regionUtil.getRegionInfo(null));
        assertNull(Ip2regionUtil.getRegionInfo("invalid-ip"));

        Ip2regionUtil.initIp2Region();
        Ip2regionUtil.RegionInfo info = Ip2regionUtil.getRegionInfo("114.114.114.114");
        assertNotNull(info);
        assertEquals("114.114.114.114", info.getIp());
        assertNotNull(info.getCountry());
    }

    /* DEFECT-C10：多级代理 X-Forwarded-For 未拆分逗号取首跳 */
    @Test
    @ExpectedDefect(value = "DEFECT-C10",
            reason = "Ip2regionUtil#getIp 未按逗号拆分 x-forwarded-for，导致返回多段串且 getRegionInfo 恒为 null")
    void ip2regionUtilShouldExtractFirstIpFromForwardedFor() {
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.addHeader("x-forwarded-for", "1.2.3.4, 10.0.0.1");
        assertEquals("1.2.3.4", Ip2regionUtil.getIp(req));
    }

}
