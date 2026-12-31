package com.xxl.ai.api.business.harness.rag;

import com.xxl.ai.api.business.harness.model.LlmModelFactory;
import com.xxl.ai.api.business.harness.rag.impl.MilvusRagTool;
import com.xxl.ai.api.business.harness.rag.impl.RedisRagTool;
import com.xxl.ai.api.business.harness.runtime.RuntimePathTool;
import com.xxl.ai.api.business.harness.tool.ToolCallEvent;
import com.xxl.ai.api.business.harness.tool.ToolCallListener;
import com.xxl.ai.api.business.knowledge.mapper.KnowledgeBaseMapper;
import com.xxl.ai.api.business.knowledge.mapper.KnowledgeDocMapper;
import com.xxl.ai.api.business.knowledge.model.entity.KnowledgeBase;
import com.xxl.ai.api.business.supplier.model.SupplierRuntime;
import com.xxl.ai.api.business.supplier.service.SupplierService;
import com.xxl.ai.api.framework.util.I18nUtil;
import com.xxl.ai.api.testsupport.ExpectedDefect;
import com.xxl.ai.api.testsupport.I18nTestSupport;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import com.xxl.tool.response.Response;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.MockedStatic;
import org.springframework.ai.chat.client.ChatClientRequest;
import org.springframework.ai.chat.client.advisor.ToolCallAdvisor;
import org.springframework.ai.chat.client.advisor.api.AdvisorChain;
import org.springframework.ai.chat.client.advisor.api.BaseAdvisor;
import org.springframework.ai.chat.client.advisor.vectorstore.QuestionAnswerAdvisor;
import org.springframework.ai.chat.messages.UserMessage;
import org.springframework.ai.chat.prompt.Prompt;
import org.springframework.ai.document.Document;
import org.springframework.ai.vectorstore.SearchRequest;
import org.springframework.ai.vectorstore.VectorStore;
import org.springframework.ai.vectorstore.filter.Filter;
import org.springframework.ai.vectorstore.redis.RedisVectorStore;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Harness RAG（DocumentParseTool / KnowledgePathTool / RagTool / RedisRagTool / MilvusRagTool / RagTraceAdvisor）单元测试
 *
 * @author xxl-ai 2026-12-25
 */
class RagHarnessTest {

    @TempDir
    Path tempDir;

    /* DocumentParseTool：Apache Tika 离线解析、空文件、不存在文件与超 2M 字符上限 */
    @Test
    void documentParseToolParsesTextAndEnforcesLimits() throws IOException {
        assertEquals(2_000_000, (int) TestReflectSupport.staticField(DocumentParseTool.class, "MAX_CHARACTERS"));
        DocumentParseTool parser = new DocumentParseTool();

        Path txt = tempDir.resolve("ok.txt");
        Files.writeString(txt, "hello rag document", StandardCharsets.UTF_8);
        assertTrue(parser.parse(txt).contains("hello rag document"));

        Path empty = tempDir.resolve("empty.txt");
        Files.writeString(empty, "   ", StandardCharsets.UTF_8);
        assertThrows(IllegalArgumentException.class, () -> parser.parse(empty));

        assertThrows(IllegalArgumentException.class, () -> parser.parse(tempDir.resolve("missing.txt")));

        Path tooLong = tempDir.resolve("huge.txt");
        Files.writeString(tooLong, "a".repeat(2_000_050), StandardCharsets.UTF_8);
        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class, () -> parser.parse(tooLong));
        assertTrue(ex.getMessage().contains("2000000"));
    }

    /* KnowledgePathTool：路径拼装与删除清理 */
    @Test
    void knowledgePathToolBuildsAndDeletesPaths() throws IOException {
        RuntimePathTool runtimePath = new RuntimePathTool();
        TestReflectSupport.setField(runtimePath, "runtimeRoot", tempDir.toString());
        KnowledgePathTool pathTool = new KnowledgePathTool();
        TestReflectSupport.setField(pathTool, "runtimePathTool", runtimePath);

        Path doc = pathTool.docFile(1L, 2L, 3L, "txt");
        assertTrue(doc.endsWith(Path.of("space_1", "knowledge", "knowledge_2", "3.txt")));
        Files.createDirectories(doc.getParent());
        Files.writeString(doc, "data", StandardCharsets.UTF_8);
        pathTool.deleteDocFile(1L, 2L, 3L, "txt");
        assertTrue(Files.notExists(doc));

        pathTool.deleteBaseDir(1L, 2L);
        assertTrue(Files.notExists(pathTool.baseDir(1L, 2L)));
    }

    /* RagTool：缓存常量、vectorize/search/evict 与 buildRagAdvisor 包装 */
    @Test
    void ragToolVectorizesSearchesAndBuildsAdvisor() {
        assertEquals(1000, (int) TestReflectSupport.staticField(RagTool.class, "CACHE_MAX"));
        assertEquals(5 * 60 * 1000L, (long) TestReflectSupport.staticField(RagTool.class, "CACHE_EXPIRE"));
        assertEquals(5, (int) TestReflectSupport.staticField(RagTool.class, "DEFAULT_TOP_K"));

        VectorStore vectorStore = mock(VectorStore.class);
        Document hitDoc = Document.builder().id("d1").text("chunk-text").score(0.88).metadata(Map.of("docId", 7L, "chunkIndex", 0)).build();
        when(vectorStore.similaritySearch(any(SearchRequest.class))).thenReturn(List.of(hitDoc));

        SupplierService supplierService = mock(SupplierService.class);
        LlmModelFactory modelFactory = mock(LlmModelFactory.class);
        KnowledgeBaseMapper kbMapper = mock(KnowledgeBaseMapper.class);
        KnowledgeDocMapper docMapper = mock(KnowledgeDocMapper.class);

        RagTool ragTool = new RagTool() {
            @Override
            protected VectorStore buildVectorStore(KnowledgeBase kb, SupplierRuntime runtime) {
                return vectorStore;
            }
        };
        TestReflectSupport.setField(ragTool, "supplierService", supplierService);
        TestReflectSupport.setField(ragTool, "llmModelFactory", modelFactory);
        TestReflectSupport.setField(ragTool, "knowledgeBaseMapper", kbMapper);
        TestReflectSupport.setField(ragTool, "knowledgeDocMapper", docMapper);

        KnowledgeBase kb = new KnowledgeBase();
        kb.setId(1L);
        kb.setSpaceId(1L);
        kb.setName("KB-1");
        kb.setEmbedSupplierId(10L);
        kb.setEmbedModelId(20L);
        kb.setChunkSize(10);
        kb.setChunkOverlap(2);
        kb.setTopK(0);

        SupplierRuntime runtime = new SupplierRuntime();
        runtime.setSupplierId(10L);
        runtime.setModelId(20L);
        runtime.setModelName("embed-x");
        runtime.setModelType(com.xxl.ai.api.business.supplier.enums.ModelTypeEnum.EMBEDDING.getCode());
        when(supplierService.loadRuntime(1L, 10L, 20L)).thenReturn(Response.ofSuccess(runtime));
        when(modelFactory.configFingerprint(runtime)).thenReturn("fp-1");

        int chunks = ragTool.vectorize(kb, 7L, "abcdefghijklmno\n\npqrstuvwxyz");
        assertTrue(chunks >= 2);
        verify(vectorStore).add(any());

        List<Map<String, Object>> hits = ragTool.search(kb, "query", 0);
        assertEquals(1, hits.size());
        assertEquals("chunk-text", hits.get(0).get("text"));
        assertEquals(0.88, hits.get(0).get("score"));

        assertThrows(IllegalArgumentException.class, () -> ragTool.search(kb, " ", 5));

        ToolCallListener listener = event -> {};
        assertTrue(ragTool.buildRagAdvisor(kb, listener) instanceof RagTraceAdvisor);
        assertNotNull(ragTool.buildRagAdvisor(kb, null));
        ragTool.evict(1L);
    }

    /* RedisRagTool#addDocuments：count 匹配放行，count 不一致清理脏分片并抛异常；Milvus 默认维度 1024 */
    @Test
    void redisAddDocumentsChecksCountAndMilvusHasDefaultDimension() {
        assertEquals(1024, (int) TestReflectSupport.staticField(MilvusRagTool.class, "DEFAULT_EMBEDDING_DIMENSION"));

        RedisRagTool redisRagTool = new RedisRagTool();
        RedisVectorStore store = mock(RedisVectorStore.class);
        Document d1 = Document.builder().id("id-1").text("t1").build();
        when(store.count(any(Filter.Expression.class))).thenReturn(1L, 0L);

        TestReflectSupport.invoke(redisRagTool, "addDocuments", store, 7L, List.of(d1));
        verify(store).add(List.of(d1));

        IllegalStateException ex = assertThrows(IllegalStateException.class,
                () -> TestReflectSupport.invoke(redisRagTool, "addDocuments", store, 7L, List.of(d1)));
        assertTrue(ex.getMessage().contains("向量维度"));
        verify(store).delete(List.of("id-1"));
    }

    /* RagTraceAdvisor：发射 running/success/error 事件、4000 截断与 200_000 详情丢弃 */
    @Test
    void ragTraceAdvisorEmitsEventsClipsTextAndDropsHugeDetails() {
        assertEquals(4000, (int) TestReflectSupport.staticField(RagTraceAdvisor.class, "MAX_TEXT_LENGTH"));
        assertEquals(200_000, (int) TestReflectSupport.staticField(RagTraceAdvisor.class, "MAX_DETAILS_LENGTH"));

        BaseAdvisor delegate = mock(BaseAdvisor.class);
        AdvisorChain chain = mock(AdvisorChain.class);
        List<ToolCallEvent> events = new ArrayList<>();
        RagTraceAdvisor advisor = new RagTraceAdvisor(delegate, "KB-A", events::add);

        ChatClientRequest req = new ChatClientRequest(new Prompt(new UserMessage("q1")), Map.of());
        Document doc = Document.builder().id("1").text("x".repeat(5000)).score(0.9).build();
        ChatClientRequest enriched = new ChatClientRequest(new Prompt(new UserMessage("q1")),
                Map.of(QuestionAnswerAdvisor.RETRIEVED_DOCUMENTS, List.of(doc)));
        when(delegate.before(req, chain)).thenReturn(enriched);

        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho(Map.of(
                "harness_rag_empty", "无命中",
                "harness_rag_hit", "命中 {0} 段"
        ))) {
            advisor.before(req, chain);
            assertEquals(2, events.size());
            assertEquals(ToolCallEvent.STATUS_RUNNING, events.get(0).status());
            assertEquals(ToolCallEvent.SOURCE_RAG, events.get(0).source());
            assertEquals(ToolCallEvent.STATUS_SUCCESS, events.get(1).status());
            assertTrue(events.get(1).result().endsWith("…"));
            assertEquals(4001, events.get(1).result().length());

            // 超 200_000 详情丢弃置 null
            events.clear();
            Document hugeDoc = Document.builder().id("2").text("y".repeat(210_000)).score(0.5).build();
            when(delegate.before(req, chain)).thenReturn(new ChatClientRequest(
                    new Prompt(new UserMessage("q1")),
                    Map.of(QuestionAnswerAdvisor.RETRIEVED_DOCUMENTS, List.of(hugeDoc))));
            advisor.before(req, chain);
            assertNull(events.get(1).details());

            // delegate 抛异常发射 error 并重抛
            events.clear();
            when(delegate.before(req, chain)).thenThrow(new RuntimeException("vec-down"));
            assertThrows(RuntimeException.class, () -> advisor.before(req, chain));
            assertEquals(ToolCallEvent.STATUS_ERROR, events.get(1).status());
        }
    }

    /* ARCH-C06：RagTraceAdvisor 无单轮去重，多步工具循环内相同 query 会重复触发向量检索 */
    @Test
    @ExpectedDefect(value = "ARCH-C06",
            reason = "RagTraceAdvisor#getOrder 透传 0（晚于 ToolCallingAdvisor）且无单轮去重，相同 query 重复检索 K+1 次")
    void ragTraceAdvisorShouldReuseRetrievalWithinSameRoundForSameQuery() {
        BaseAdvisor delegate = mock(BaseAdvisor.class);
        AdvisorChain chain = mock(AdvisorChain.class);
        when(delegate.getOrder()).thenReturn(0);
        RagTraceAdvisor advisor = new RagTraceAdvisor(delegate, "KB-A", e -> {});
        assertTrue(advisor.getOrder() > ToolCallAdvisor.DEFAULT_ORDER);

        ChatClientRequest req = new ChatClientRequest(new Prompt(new UserMessage("same-query")), Map.of());
        when(delegate.before(req, chain)).thenReturn(new ChatClientRequest(
                new Prompt(new UserMessage("same-query")),
                Map.of(QuestionAnswerAdvisor.RETRIEVED_DOCUMENTS, List.of())));

        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho(Map.of(
                "harness_rag_empty", "无命中",
                "harness_rag_hit", "命中 {0} 段"
        ))) {
            advisor.before(req, chain);
            advisor.before(req, chain);
        }
        verify(delegate, times(1)).before(any(), any());
    }

}
