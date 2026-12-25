package com.xxl.ai.api.testsupport;

import com.xxl.ai.api.framework.util.I18nUtil;
import org.mockito.MockedStatic;
import org.mockito.Mockito;

import java.util.HashMap;
import java.util.Map;

import static org.mockito.ArgumentMatchers.anyString;

/**
 * I18nUtil 静态方法离线测试桩，避免无 Spring 上下文时 NPE
 *
 * @author xxl-ai 2026-12-25
 */
public final class I18nTestSupport {

    private static final Map<String, String> DEFAULT_TEMPLATES = Map.of(
            "chat_retry_notice", "retry[{0}]:{1}",
            "chat_retry_final", "final[{0}]:{1}",
            "chat_api_key_missing", "apikey-missing[{0}/{1}]",
            "chat_call_failed", "call-failed[{0}/{1}]{2}"
    );

    private I18nTestSupport() {
    }

    /* 默认桩：命中内置模板返回模板，否则原样回显 key */
    public static MockedStatic<I18nUtil> mockEcho() {
        return mockEcho(Map.of());
    }

    /* 自定义覆盖桩：优先使用传入映射，其次内置模板，最后原样回显 key */
    public static MockedStatic<I18nUtil> mockEcho(Map<String, String> overrides) {
        Map<String, String> merged = new HashMap<>(DEFAULT_TEMPLATES);
        if (overrides != null && !overrides.isEmpty()) {
            merged.putAll(overrides);
        }
        MockedStatic<I18nUtil> mocked = Mockito.mockStatic(I18nUtil.class);
        mocked.when(() -> I18nUtil.getString(anyString())).thenAnswer(invocation -> {
            String key = invocation.getArgument(0);
            return merged.getOrDefault(key, key);
        });
        return mocked;
    }

}
