package com.xxl.ai.api.business.harness.model;

import com.openai.core.Timeout;
import com.xxl.ai.api.business.supplier.model.SupplierRuntime;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.embedding.EmbeddingModel;
import org.springframework.ai.model.tool.ToolCallingManager;
import org.springframework.ai.openai.OpenAiChatModel;
import org.springframework.ai.openai.OpenAiChatOptions;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNotSame;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;

/**
 * LlmModelFactory 配置指纹、分段超时、Header 替换与缓存单元测试
 *
 * @author xxl-ai 2026-11-01
 */
public class LlmModelFactoryTest {

    private final LlmModelFactory llmModelFactory = new LlmModelFactory();

    @Test
    void sameConfigProducesSameFingerprint() {
        assertEquals(llmModelFactory.configFingerprint(runtime("http://127.0.0.1:11434", "key-1", "qwen",
                        headers("Authorization", "Bearer 1", "X-Trace", "on"))),
                llmModelFactory.configFingerprint(runtime("http://127.0.0.1:11434", "key-1", "qwen",
                        headers("X-Trace", "on", "Authorization", "Bearer 1"))));
    }

    @Test
    void baseUrlNormalizationKeepsFingerprintStable() {
        // 裸地址与显式 /v1、结尾斜杠归一化后视为同一配置
        assertEquals(llmModelFactory.configFingerprint(runtime("http://127.0.0.1:11434", "key-1", "qwen", null)),
                llmModelFactory.configFingerprint(runtime("http://127.0.0.1:11434/v1/", "key-1", "qwen", null)));
    }

    @Test
    void configChangeProducesNewFingerprint() {
        String origin = llmModelFactory.configFingerprint(runtime("http://host/v1", "key-1", "qwen", null));
        // API Key / 模型标识 / BaseURL / Header 任一变化都必须产生新指纹
        assertNotEquals(origin, llmModelFactory.configFingerprint(runtime("http://host/v1", "key-2", "qwen", null)));
        assertNotEquals(origin, llmModelFactory.configFingerprint(runtime("http://host/v1", "key-1", "glm", null)));
        assertNotEquals(origin, llmModelFactory.configFingerprint(runtime("http://host-2/v1", "key-1", "qwen", null)));
        assertNotEquals(origin, llmModelFactory.configFingerprint(runtime("http://host/v1", "key-1", "qwen",
                headers("X-Trace", "on"))));
    }

    /* 校验详设-02 §5 模型工厂阈值常量与分段超时策略 */
    @Test
    void constantsAndTimeoutPolicyMatchDetailSpec() {
        assertEquals("{session}", TestReflectSupport.staticField(LlmModelFactory.class, "SESSION_PLACEHOLDER"));
        assertEquals("XXL-AI", TestReflectSupport.staticField(LlmModelFactory.class, "USER_AGENT"));
        assertEquals(1000, (Integer) TestReflectSupport.staticField(LlmModelFactory.class, "CACHE_MAX"));
        assertEquals(5 * 60 * 1000L, (Long) TestReflectSupport.staticField(LlmModelFactory.class, "CACHE_EXPIRE"));
        assertEquals(Duration.ofMinutes(1), TestReflectSupport.staticField(LlmModelFactory.class, "CONNECT_TIMEOUT"));
        assertEquals(Duration.ofMinutes(5), TestReflectSupport.staticField(LlmModelFactory.class, "READ_IDLE_TIMEOUT"));
        assertEquals(Duration.ofMinutes(10), TestReflectSupport.staticField(LlmModelFactory.class, "REQUEST_CALL_TIMEOUT"));

        Timeout policy = TestReflectSupport.staticField(LlmModelFactory.class, "REQUEST_TIMEOUT_POLICY");
        assertEquals(Duration.ofMinutes(1), policy.connect());
        assertEquals(Duration.ofMinutes(5), policy.read());
        assertEquals(Duration.ofMinutes(5), policy.write());
        assertEquals(Duration.ofMinutes(10), policy.request());
    }

    /* buildHeaders 替换 {session} 占位、空 sessionId 跳过占位头、跳过空白 key */
    @Test
    void buildHeadersAndNormalizeBaseUrlEdgeCases() {
        Map<String, String> raw = new LinkedHashMap<>();
        raw.put("  ", "ignored");
        raw.put(" X-Session ", "sid-{session}");
        raw.put("X-Static", "ok");
        raw.put("X-Null", null);

        Map<String, String> withSession = TestReflectSupport.invoke(llmModelFactory, "buildHeaders", raw, "s1");
        assertEquals("sid-s1", withSession.get("X-Session"));
        assertEquals("ok", withSession.get("X-Static"));
        assertEquals("", withSession.get("X-Null"));
        assertEquals(3, withSession.size());

        Map<String, String> withoutSession = TestReflectSupport.invoke(llmModelFactory, "buildHeaders", raw, "");
        assertEquals(2, withoutSession.size());
        assertTrue(!withoutSession.containsKey("X-Session"));

        // 非法 URL 降级原值不抛异常
        String bad = "http://[invalid url";
        assertEquals(bad, TestReflectSupport.invoke(llmModelFactory, "normalizeBaseUrl", bad));
    }

    /* 缓存复用策略：无 {session} 跨会话复用，有 {session} 按会话隔离，指纹变化重建，streamUsage=true */
    @Test
    void chatModelCacheReusesIsolatesAndRebuildsOnFingerprintChange() {
        TestReflectSupport.setField(llmModelFactory, "toolCallingManager", mock(ToolCallingManager.class));

        SupplierRuntime plain = runtime("http://127.0.0.1:11434", "sk-test", "qwen", null);
        OpenAiChatModel m1 = TestReflectSupport.invoke(llmModelFactory, "chatModel", plain, "sess-1");
        OpenAiChatModel m2 = TestReflectSupport.invoke(llmModelFactory, "chatModel", plain, "sess-2");
        assertSame(m1, m2);
        OpenAiChatOptions opts = (OpenAiChatOptions) m1.getDefaultOptions();
        assertNotNull(opts.getStreamOptions());
        assertTrue(Boolean.TRUE.equals(opts.getStreamOptions().includeUsage()));

        // 配置变化 → 指纹不同 → 重建实例
        SupplierRuntime changed = runtime("http://127.0.0.1:11434", "sk-changed", "qwen", null);
        OpenAiChatModel m3 = TestReflectSupport.invoke(llmModelFactory, "chatModel", changed, "sess-1");
        assertNotSame(m1, m3);

        // 含 {session} 占位符 → 按会话隔离缓存
        SupplierRuntime sessionScoped = runtime("http://127.0.0.1:11434", "sk-test", "qwen",
                headers("X-Session", "{session}"));
        OpenAiChatModel s1 = TestReflectSupport.invoke(llmModelFactory, "chatModel", sessionScoped, "sess-A");
        OpenAiChatModel s2 = TestReflectSupport.invoke(llmModelFactory, "chatModel", sessionScoped, "sess-B");
        assertNotSame(s1, s2);

        ChatClient client = llmModelFactory.chatClient(plain, "sess-1");
        assertNotNull(client);

        // Embedding 模型每次新建实例
        EmbeddingModel e1 = llmModelFactory.buildEmbeddingModel(plain);
        EmbeddingModel e2 = llmModelFactory.buildEmbeddingModel(plain);
        assertNotSame(e1, e2);
    }

    private SupplierRuntime runtime(String baseUrl, String apiKey, String modelName, Map<String, String> headers) {
        SupplierRuntime runtime = new SupplierRuntime();
        runtime.setSupplierId(1L);
        runtime.setModelId(2L);
        runtime.setBaseUrl(baseUrl);
        runtime.setApiKey(apiKey);
        runtime.setModelName(modelName);
        runtime.setModelType(1);
        runtime.setHeaders(headers);
        return runtime;
    }

    private Map<String, String> headers(String... keyValues) {
        Map<String, String> headers = new LinkedHashMap<>();
        for (int i = 0; i < keyValues.length; i += 2) {
            headers.put(keyValues[i], keyValues[i + 1]);
        }
        return headers;
    }

}
