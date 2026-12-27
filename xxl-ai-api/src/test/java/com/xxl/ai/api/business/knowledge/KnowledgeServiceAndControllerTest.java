package com.xxl.ai.api.business.knowledge;

import com.xxl.ai.api.business.harness.rag.DocumentParseTool;
import com.xxl.ai.api.business.harness.rag.KnowledgePathTool;
import com.xxl.ai.api.business.harness.rag.RagTool;
import com.xxl.ai.api.business.knowledge.controller.KnowledgeDocController;
import com.xxl.ai.api.business.knowledge.enums.DocFileTypeEnum;
import com.xxl.ai.api.business.knowledge.enums.DocStatusEnum;
import com.xxl.ai.api.business.knowledge.mapper.KnowledgeBaseMapper;
import com.xxl.ai.api.business.knowledge.mapper.KnowledgeDocMapper;
import com.xxl.ai.api.business.knowledge.model.dto.KnowledgeBaseDTO;
import com.xxl.ai.api.business.knowledge.model.dto.KnowledgeDocDTO;
import com.xxl.ai.api.business.knowledge.model.entity.KnowledgeBase;
import com.xxl.ai.api.business.knowledge.model.entity.KnowledgeDoc;
import com.xxl.ai.api.business.knowledge.service.impl.KnowledgeBaseServiceImpl;
import com.xxl.ai.api.business.knowledge.service.impl.KnowledgeDocServiceImpl;
import com.xxl.ai.api.business.space.model.SpaceContext;
import com.xxl.ai.api.business.space.service.SpaceService;
import com.xxl.ai.api.testsupport.ExpectedDefect;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import com.xxl.tool.response.Response;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 知识库与文档模块单元测试（含 ARCH-C01 / DEFECT-C13 锁定）
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class KnowledgeServiceAndControllerTest {

    @TempDir
    Path tempDir;

    @Mock
    private KnowledgeBaseMapper kbMapper;
    @Mock
    private KnowledgeDocMapper docMapper;
    @Mock
    private RagTool ragTool;
    @Mock
    private DocumentParseTool documentParseTool;
    @Mock
    private KnowledgePathTool knowledgePathTool;
    @Mock
    private SpaceService spaceService;

    private KnowledgeBaseServiceImpl kbService;
    private KnowledgeDocServiceImpl docService;

    @BeforeEach
    void setUp() {
        kbService = new KnowledgeBaseServiceImpl();
        TestReflectSupport.setField(kbService, "knowledgeBaseMapper", kbMapper);
        TestReflectSupport.setField(kbService, "knowledgeDocMapper", docMapper);
        TestReflectSupport.setField(kbService, "ragTool", ragTool);
        TestReflectSupport.setField(kbService, "knowledgePathTool", knowledgePathTool);

        docService = new KnowledgeDocServiceImpl();
        TestReflectSupport.setField(docService, "knowledgeDocMapper", docMapper);
        TestReflectSupport.setField(docService, "knowledgeBaseMapper", kbMapper);
        TestReflectSupport.setField(docService, "ragTool", ragTool);
        TestReflectSupport.setField(docService, "documentParseTool", documentParseTool);
        TestReflectSupport.setField(docService, "knowledgePathTool", knowledgePathTool);
    }

    /* 枚举与 KnowledgeBaseServiceImpl 默认参数、跨空间拦截、换嵌入模型驱逐缓存 */
    @Test
    void enumsAndKnowledgeBaseServiceWork() {
        assertEquals(DocFileTypeEnum.MD, DocFileTypeEnum.ofFileName("README.MD"));
        assertEquals(DocFileTypeEnum.PDF, DocFileTypeEnum.ofSuffix("pdf"));
        assertEquals(DocStatusEnum.VECTORIZED.getCode(), 1);

        KnowledgeBaseDTO dto = new KnowledgeBaseDTO();
        dto.setName("KB1");
        dto.setEmbedSupplierId(10L);
        dto.setEmbedModelId(20L);
        dto.setChunkSize(0);
        dto.setChunkOverlap(-1);
        dto.setTopK(0);
        when(kbMapper.insert(any())).thenReturn(1);
        assertTrue(kbService.insert(1L, dto).isSuccess());

        ArgumentCaptor<KnowledgeBase> captor = ArgumentCaptor.forClass(KnowledgeBase.class);
        verify(kbMapper).insert(captor.capture());
        assertEquals(500, captor.getValue().getChunkSize());
        assertEquals(50, captor.getValue().getChunkOverlap());
        assertEquals(5, captor.getValue().getTopK());

        KnowledgeBase other = buildKb(2L, 2L, 10L, 20L);
        when(kbMapper.load(2L)).thenReturn(other);
        assertFalse(kbService.load(1L, 2L).isSuccess());

        KnowledgeBase mine = buildKb(1L, 1L, 10L, 20L);
        when(kbMapper.load(1L)).thenReturn(mine);
        when(kbMapper.update(any())).thenReturn(1);
        KnowledgeBaseDTO changeModel = new KnowledgeBaseDTO();
        changeModel.setId(1L);
        changeModel.setName("KB1");
        changeModel.setEmbedSupplierId(10L);
        changeModel.setEmbedModelId(99L);
        assertTrue(kbService.update(1L, changeModel).isSuccess());
        verify(ragTool).evict(1L);
    }

    /* KnowledgeDocServiceImpl：upload 校验与落盘、download 越权抛异常、vectorize 成功与失败 */
    @Test
    void docUploadDownloadAndVectorizeWork() {
        assertEquals(20 * 1024 * 1024L, (long) TestReflectSupport.staticField(KnowledgeDocServiceImpl.class, "MAX_UPLOAD_BYTES"));
        assertEquals(200, (int) TestReflectSupport.staticField(KnowledgeDocServiceImpl.class, "NAME_MAX_LENGTH"));

        KnowledgeBase kb = buildKb(1L, 1L, 10L, 20L);
        when(kbMapper.load(1L)).thenReturn(kb);
        MockMultipartFile badExt = new MockMultipartFile("file", "x.exe", "application/octet-stream", "a".getBytes(StandardCharsets.UTF_8));
        assertFalse(docService.upload(1L, 1L, badExt).isSuccess());

        when(knowledgePathTool.uploadTmpDir(1L)).thenReturn(tempDir.resolve("tmp"));
        when(knowledgePathTool.docFile(eq(1L), eq(1L), any(Long.class), eq("txt"))).thenReturn(tempDir.resolve("stored/1.txt"));
        when(documentParseTool.parse(any())).thenReturn("parsed text");
        when(docMapper.insert(any())).thenAnswer(inv -> {
            KnowledgeDoc d = inv.getArgument(0);
            d.setId(50L);
            return 1;
        });
        MockMultipartFile ok = new MockMultipartFile("file", "notes.txt", "text/plain", "parsed text".getBytes(StandardCharsets.UTF_8));
        assertTrue(docService.upload(1L, 1L, ok).isSuccess());

        KnowledgeDoc otherDoc = buildDoc(99L, 2L, 2L, "d", "content", 1, 3);
        when(docMapper.load(99L)).thenReturn(otherDoc);
        assertThrows(IllegalArgumentException.class, () -> docService.download(1L, 99L));

        KnowledgeDoc mineDoc = buildDoc(50L, 1L, 1L, "d", "hello", 0, 0);
        when(docMapper.load(50L)).thenReturn(mineDoc);
        when(ragTool.vectorize(1L, 50L, "hello")).thenReturn(2);
        assertTrue(docService.vectorize(1L, 50L).isSuccess());
        assertEquals(DocStatusEnum.VECTORIZED.getCode(), mineDoc.getStatus());

        when(ragTool.vectorize(1L, 50L, "hello")).thenThrow(new RuntimeException("vec-err"));
        assertFalse(docService.vectorize(1L, 50L).isSuccess());
        assertEquals(DocStatusEnum.FAILED.getCode(), mineDoc.getStatus());
    }

    /* ARCH-C01：KnowledgeBaseServiceImpl#deleteByIds 循环跳过跨空间，但最终仍删原始 ids */
    @Test
    @ExpectedDefect(value = "ARCH-C01",
            reason = "KnowledgeBaseServiceImpl#deleteByIds L106 将未过滤的原始 ids 传入 deleteByIds")
    void knowledgeBaseDeleteShouldNotDeleteCrossSpaceIds() {
        when(kbMapper.load(200L)).thenReturn(buildKb(200L, 2L, 10L, 20L));
        kbService.deleteByIds(1L, List.of(200L));
        verify(kbMapper, never()).deleteByIds(List.of(200L));
    }

    /* ARCH-C01：KnowledgeDocServiceImpl#deleteByIds 仍删除未过滤的跨空间文档 ID */
    @Test
    @ExpectedDefect(value = "ARCH-C01",
            reason = "KnowledgeDocServiceImpl#deleteByIds L135 将未过滤的原始 ids 传入 deleteByIds")
    void knowledgeDocDeleteShouldNotDeleteCrossSpaceIds() {
        when(docMapper.load(300L)).thenReturn(buildDoc(300L, 20L, 2L, "other", "c", 0, 0));
        when(kbMapper.load(20L)).thenReturn(buildKb(20L, 2L, 10L, 20L));
        docService.deleteByIds(1L, List.of(300L));
        verify(docMapper, never()).deleteByIds(List.of(300L));
    }

    /* ARCH-C01：KnowledgeDocController#pageList 丢弃 spaceId 导致跨空间列举文档 */
    @Test
    @ExpectedDefect(value = "ARCH-C01",
            reason = "KnowledgeDocController#pageList 未传 spaceId，SQL 仅按 baseId 过滤")
    void knowledgeDocPageListShouldRejectCrossSpaceBaseId() throws Exception {
        KnowledgeDocController controller = new KnowledgeDocController();
        TestReflectSupport.setField(controller, "knowledgeDocService", docService);
        TestReflectSupport.setField(controller, "spaceService", spaceService);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(controller).build();

        SpaceContext ctx = new SpaceContext();
        ctx.setUserId(10);
        ctx.setSpaceId(1L);
        when(spaceService.checkSpace(any(), eq(1))).thenReturn(Response.ofSuccess(ctx));
        when(docMapper.pageList(eq(20L), eq(0), eq(10), any(), eq(-1))).thenReturn(List.of());
        when(docMapper.pageListCount(eq(20L), eq(0), eq(10), any(), eq(-1))).thenReturn(0);

        MvcResult res = mvc.perform(get("/knowledge/doc/pageList")
                        .header("xxl-space-id", "1")
                        .param("baseId", "20"))
                .andExpect(status().isOk())
                .andReturn();
        assertFalse(res.getResponse().getContentAsString().contains("\"code\":200"));
    }

    /* DEFECT-C13：仅修改文档名称未改正文时，未保留原 status 与 chunkCount 被清零 */
    @Test
    @ExpectedDefect(value = "DEFECT-C13",
            reason = "KnowledgeDocServiceImpl#update 正文未变时未拷回 existDoc 的 status/chunkCount")
    void docRenameOnlyShouldPreserveVectorizedStatusAndChunkCount() {
        KnowledgeDoc existed = buildDoc(10L, 1L, 1L, "old", "same-body", DocStatusEnum.VECTORIZED.getCode(), 7);
        when(docMapper.load(10L)).thenReturn(existed);
        when(docMapper.update(any())).thenReturn(1);

        KnowledgeDocDTO rename = new KnowledgeDocDTO();
        rename.setId(10L);
        rename.setBaseId(1L);
        rename.setName("new-name");
        rename.setContent("same-body");
        assertTrue(docService.update(1L, rename).isSuccess());

        ArgumentCaptor<KnowledgeDoc> captor = ArgumentCaptor.forClass(KnowledgeDoc.class);
        verify(docMapper).update(captor.capture());
        assertEquals(DocStatusEnum.VECTORIZED.getCode(), captor.getValue().getStatus(), "仅改名不应重置向量化状态");
        assertEquals(7, captor.getValue().getChunkCount(), "仅改名不应清零分片数");
    }

    private static KnowledgeBase buildKb(long id, long spaceId, long supplierId, long modelId) {
        KnowledgeBase kb = new KnowledgeBase();
        kb.setId(id);
        kb.setSpaceId(spaceId);
        kb.setName("KB-" + id);
        kb.setEmbedSupplierId(supplierId);
        kb.setEmbedModelId(modelId);
        return kb;
    }

    private static KnowledgeDoc buildDoc(long id, long baseId, long spaceId, String name, String content, int status, int chunks) {
        KnowledgeDoc d = new KnowledgeDoc();
        d.setId(id);
        d.setBaseId(baseId);
        d.setSpaceId(spaceId);
        d.setName(name);
        d.setContent(content);
        d.setStatus(status);
        d.setChunkCount(chunks);
        return d;
    }

}
