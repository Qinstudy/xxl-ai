package com.xxl.ai.api.framework.web;

import com.xxl.ai.api.framework.annotation.XxlLog;
import com.xxl.ai.api.framework.constant.enums.LogModuleEnum;
import com.xxl.ai.api.framework.constant.enums.LogTypeEnum;
import com.xxl.ai.api.framework.model.entity.Log;
import com.xxl.ai.api.framework.service.LogService;
import com.xxl.ai.api.framework.util.RedisCacheUtil;
import com.xxl.ai.api.framework.web.error.WebHandlerExceptionResolver;
import com.xxl.ai.api.framework.web.xxllog.XxlLogAspect;
import com.xxl.ai.api.framework.web.xxllog.XxlLogQueueHelper;
import com.xxl.ai.api.framework.web.xxlsso.RedisLoginStore;
import com.xxl.ai.api.framework.web.xxlsso.XxlSsoConfig;
import com.xxl.ai.api.testsupport.ExpectedDefect;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import com.xxl.sso.core.model.LoginInfo;
import com.xxl.tool.error.BizException;
import com.xxl.tool.response.Response;
import org.aspectj.lang.ProceedingJoinPoint;
import org.aspectj.lang.reflect.MethodSignature;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.servlet.ModelAndView;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;

import java.io.IOException;
import java.io.PrintWriter;
import java.lang.reflect.Method;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 框架 Web 组件（异常处理 / 日志切面与队列 / SSO 配置与 Redis 登录存储）单元测试
 *
 * @author xxl-ai 2026-12-25
 */
class FrameworkWebComponentsTest {

    private XxlLogQueueHelper queueHelper;

    @AfterEach
    void tearDown() {
        RequestContextHolder.resetRequestAttributes();
        if (queueHelper != null) {
            queueHelper.stop();
            queueHelper = null;
        }
    }

    /* WebHandlerExceptionResolver：常规异常与 BizException 均写 HTTP 200 JSON，IO 异常吞并不外抛 */
    @Test
    void exceptionResolverWritesJsonResponseAndSwallowsIoError() throws Exception {
        WebHandlerExceptionResolver resolver = new WebHandlerExceptionResolver();
        MockHttpServletResponse resp = new MockHttpServletResponse();

        ModelAndView mv1 = resolver.resolveException(new MockHttpServletRequest(), resp, null, new RuntimeException("boom"));
        assertNotNull(mv1);
        assertEquals(200, resp.getStatus());
        assertTrue(resp.getContentAsString().contains("boom"));

        MockHttpServletResponse resp2 = new MockHttpServletResponse();
        resolver.resolveException(new MockHttpServletRequest(), resp2, null, new BizException("biz-err"));
        assertTrue(resp2.getContentAsString().contains("biz-err"));

        jakarta.servlet.http.HttpServletResponse broken = mock(jakarta.servlet.http.HttpServletResponse.class);
        PrintWriter writer = mock(PrintWriter.class);
        when(broken.getWriter()).thenThrow(new IOException("write-failed"));
        assertNotNull(resolver.resolveException(new MockHttpServletRequest(), broken, null, new RuntimeException("x")));
        verify(writer, never()).write(any(String.class));
    }

    /* XxlLogAspect：正常 @XxlLog 方法记录操作人/IP/非负耗时；无注解方法跳过记录 */
    @Test
    void xxlLogAspectLogsAnnotatedMethodsAndSkipsPlainMethods() throws Throwable {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/demo");
        req.setRemoteAddr("203.0.113.10");
        req.setAttribute("xxl_sso_user", new LoginInfo("1", "admin", "管理员", null, List.of("admin"), List.of(), 0L, null));
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(req));

        XxlLogQueueHelper helper = mock(XxlLogQueueHelper.class);
        XxlLogAspect aspect = new XxlLogAspect();
        TestReflectSupport.setField(aspect, "xxlLogQueueHelper", helper);

        Method annotatedMethod = DummyTarget.class.getDeclaredMethod("annotated", String.class);
        MethodSignature sig1 = mock(MethodSignature.class);
        when(sig1.getMethod()).thenReturn(annotatedMethod);
        ProceedingJoinPoint jp1 = mock(ProceedingJoinPoint.class);
        when(jp1.getSignature()).thenReturn(sig1);
        when(jp1.getArgs()).thenReturn(new Object[]{new MockMultipartFile("f", "a.txt", "text/plain", new byte[1])});
        when(jp1.proceed()).thenReturn("ok-result");

        assertEquals("ok-result", aspect.around(jp1));
        ArgumentCaptor<Log> captor = ArgumentCaptor.forClass(Log.class);
        verify(helper).push(captor.capture());
        assertEquals("admin", captor.getValue().getOperator());
        assertEquals("203.0.113.10", captor.getValue().getIp());
        assertTrue(captor.getValue().getContent().contains("【CostTime】:\n"));
        assertFalse(captor.getValue().getContent().contains("【CostTime】:\n-"));

        Method plainMethod = DummyTarget.class.getDeclaredMethod("plain");
        MethodSignature sig2 = mock(MethodSignature.class);
        when(sig2.getMethod()).thenReturn(plainMethod);
        ProceedingJoinPoint jp2 = mock(ProceedingJoinPoint.class);
        when(jp2.getSignature()).thenReturn(sig2);
        when(jp2.proceed()).thenReturn("plain");
        assertEquals("plain", aspect.around(jp2));
        verify(helper).push(any());
    }

    /* DEFECT-C09：proceed() 抛异常时 endTime 未赋值，导致 CostTime 为巨大负数 */
    @Test
    @ExpectedDefect(value = "DEFECT-C09",
            reason = "XxlLogAspect#around 异常分支 endTime 保持 0，finally 算出巨大负耗时")
    void xxlLogAspectShouldRecordNonNegativeCostOnException() throws Throwable {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/fail");
        req.setRemoteAddr("203.0.113.10");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(req));

        XxlLogQueueHelper helper = mock(XxlLogQueueHelper.class);
        XxlLogAspect aspect = new XxlLogAspect();
        TestReflectSupport.setField(aspect, "xxlLogQueueHelper", helper);

        Method annotatedMethod = DummyTarget.class.getDeclaredMethod("annotated", String.class);
        MethodSignature sig = mock(MethodSignature.class);
        when(sig.getMethod()).thenReturn(annotatedMethod);
        ProceedingJoinPoint jp = mock(ProceedingJoinPoint.class);
        when(jp.getSignature()).thenReturn(sig);
        when(jp.getArgs()).thenReturn(new Object[]{"p1"});
        when(jp.proceed()).thenThrow(new RuntimeException("boom"));

        assertThrows(RuntimeException.class, () -> aspect.around(jp));
        ArgumentCaptor<Log> captor = ArgumentCaptor.forClass(Log.class);
        verify(helper).push(captor.capture());
        assertFalse(captor.getValue().getContent().contains("【CostTime】:\n-"),
                "异常分支耗时不应为负数: " + captor.getValue().getContent());
    }

    /* XxlLogQueueHelper：异步队列消费写入 LogService 并在 @AfterEach 停止线程 */
    @Test
    void xxlLogQueueHelperConsumesPushedLogs() throws InterruptedException {
        LogService logService = mock(LogService.class);
        CountDownLatch latch = new CountDownLatch(1);
        doAnswer(inv -> {
            latch.countDown();
            return Response.ofSuccess();
        }).when(logService).insert(any());

        queueHelper = new XxlLogQueueHelper();
        TestReflectSupport.setField(queueHelper, "logService", logService);
        queueHelper.start();
        assertTrue(queueHelper.isRunning());

        Log log = new Log();
        log.setTitle("t1");
        queueHelper.push(log);
        assertTrue(latch.await(5, TimeUnit.SECONDS), "队列应在超时内消费日志");
    }

    /* XxlSsoConfig 与 RedisLoginStore：配置装配与登录态 CRUD/TTL/过期/不支持 ticket */
    @Test
    void xxlSsoConfigAndRedisLoginStoreWork() {
        RedisCacheUtil redis = mock(RedisCacheUtil.class);
        RedisLoginStore store = new RedisLoginStore();
        TestReflectSupport.setField(store, "storeKeyPrefix", "xxl_sso_user:");
        TestReflectSupport.setField(store, "redisCacheUtil", redis);

        XxlSsoConfig config = new XxlSsoConfig();
        TestReflectSupport.setField(config, "tokenKey", "xxl-sso-login-token");
        TestReflectSupport.setField(config, "tokenTimeout", 7200L);
        TestReflectSupport.setField(config, "excludedPaths", "/profile/**");
        TestReflectSupport.setField(config, "simpleLoginStore", store);
        assertNotNull(config.xxlSsoBootstrap());
        config.addInterceptors(new InterceptorRegistry());

        long nowSec = System.currentTimeMillis() / 1000L;
        assertFalse(store.set(null).isSuccess());
        LoginInfo expired = new LoginInfo("1", "u", "n", null, List.of("user"), List.of(), nowSec - 10, "sig1");
        assertEquals("expireTime invalid.", store.set(expired).getMsg());

        LoginInfo valid = new LoginInfo("1", "u", "n", null, List.of("user"), List.of(), nowSec + 3600, "sig1");
        assertTrue(store.set(valid).isSuccess());
        verify(redis).setObject(eq("xxl_sso_user:1"), eq(valid), anyLong(), eq(TimeUnit.SECONDS));

        when(redis.getObject("xxl_sso_user:1")).thenReturn(valid);
        assertTrue(store.get("1").isSuccess());

        LoginInfo updated = new LoginInfo("1", "u2", "n2", null, List.of("admin"), List.of(), nowSec + 7200, "new-sig");
        assertTrue(store.update(updated).isSuccess());
        assertEquals("sig1", valid.getSignature());

        when(redis.getObject("xxl_sso_user:2")).thenReturn(expired);
        assertEquals("loginInfo is timeout", store.get("2").getMsg());
        verify(redis).delete("xxl_sso_user:2");

        assertTrue(store.remove("1").isSuccess());
        assertEquals("not support.", store.createTicket("t", "tok", 60L).getMsg());
        assertEquals("not support.", store.validTicket("t").getMsg());
    }

    static class DummyTarget {
        @XxlLog(type = LogTypeEnum.OPT_LOG, module = LogModuleEnum.USER, title = "测试")
        public String annotated(String name) {
            return name;
        }

        public String plain() {
            return "ok";
        }
    }

}
