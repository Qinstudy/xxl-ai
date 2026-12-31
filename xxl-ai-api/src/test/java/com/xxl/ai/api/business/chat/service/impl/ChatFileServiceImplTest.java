package com.xxl.ai.api.business.chat.service.impl;

import com.xxl.ai.api.business.agent.model.entity.Agent;
import com.xxl.ai.api.business.chat.controller.ChatFileController;
import com.xxl.ai.api.business.chat.model.dto.ChatFileEntryDTO;
import com.xxl.ai.api.business.chat.service.ChatFileService;
import com.xxl.ai.api.business.chat.service.ChatService;
import com.xxl.ai.api.business.harness.runtime.RuntimePathTool;
import com.xxl.ai.api.business.session.model.dto.SessionAttachmentDTO;
import com.xxl.ai.api.framework.util.I18nUtil;
import com.xxl.ai.api.testsupport.I18nTestSupport;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.MockedStatic;
import org.springframework.mock.web.MockMultipartFile;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * ChatFileServiceImpl 与 ChatFileController 单元测试（INV-08 / 边界 / 路径穿越）
 *
 * @author xxl-ai 2026-12-25
 */
class ChatFileServiceImplTest {

    @TempDir
    Path tempDir;

    private ChatFileServiceImpl fileService;
    private Agent agent;

    @BeforeEach
    void setUp() {
        RuntimePathTool pathTool = new RuntimePathTool();
        TestReflectSupport.setField(pathTool, "runtimeRoot", tempDir.toString());
        fileService = new ChatFileServiceImpl();
        TestReflectSupport.setField(fileService, "runtimePathTool", pathTool);

        agent = new Agent();
        agent.setSpaceId(1L);
        agent.setId(6L);
    }

    /* 校验详设-02 §5 上传/附件/列表阈值常量 */
    @Test
    void constantsMatchDetailSpec() {
        assertEquals(20 * 1024 * 1024L, (Long) TestReflectSupport.staticField(ChatFileServiceImpl.class, "MAX_UPLOAD_BYTES"));
        assertEquals(10, (Integer) TestReflectSupport.staticField(ChatFileServiceImpl.class, "MAX_ATTACHMENTS"));
        assertEquals(500, (Integer) TestReflectSupport.staticField(ChatFileServiceImpl.class, "MAX_LIST_SIZE"));
        assertEquals("tmp", TestReflectSupport.staticField(ChatFileServiceImpl.class, "TMP_DIR"));
    }

    /* INV-08：合法上传落 tmp/ 返回相对路径，同名自动重命名，空/超限/非法类型拦截 */
    @Test
    void uploadStoresRelativePathAndDeduplicatesNames() {
        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            MockMultipartFile empty = new MockMultipartFile("file", "a.png", "image/png", new byte[0]);
            assertThrows(IllegalArgumentException.class, () -> fileService.upload(agent, "v1", empty));

            MockMultipartFile badExt = new MockMultipartFile("file", "bad.exe", "application/octet-stream", new byte[]{1});
            assertThrows(IllegalArgumentException.class, () -> fileService.upload(agent, "v1", badExt));

            MockMultipartFile f1 = new MockMultipartFile("file", "dir/a\r\n.png", "image/png", "img1".getBytes());
            SessionAttachmentDTO r1 = fileService.upload(agent, "v1", f1);
            assertEquals("tmp/a.png", r1.getPath());
            assertEquals("a.png", r1.getName());
            assertEquals(4L, r1.getSize());

            MockMultipartFile f2 = new MockMultipartFile("file", "a.png", "image/png", "img22".getBytes());
            SessionAttachmentDTO r2 = fileService.upload(agent, "v1", f2);
            assertEquals("tmp/a (1).png", r2.getPath());
        }
    }

    /* normalize 校验附件数量上限、越界路径与缺失文件 */
    @Test
    void normalizeValidatesLimitMissingAndTraversal() {
        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            List<SessionAttachmentDTO> eleven = Collections.nCopies(11, new SessionAttachmentDTO());
            assertThrows(IllegalArgumentException.class, () -> fileService.normalize(agent, "v1", eleven));

            SessionAttachmentDTO uploaded = fileService.upload(agent, "v1",
                    new MockMultipartFile("file", "note.txt", "text/plain", "hello".getBytes()));
            List<SessionAttachmentDTO> ok = fileService.normalize(agent, "v1", List.of(uploaded));
            assertEquals(1, ok.size());
            assertEquals(5L, ok.get(0).getSize());

            SessionAttachmentDTO traversal = new SessionAttachmentDTO();
            traversal.setPath("../../etc/passwd");
            assertThrows(IllegalArgumentException.class, () -> fileService.normalize(agent, "v1", List.of(traversal)));

            SessionAttachmentDTO missing = new SessionAttachmentDTO();
            missing.setPath("tmp/missing.txt");
            assertThrows(IllegalArgumentException.class, () -> fileService.normalize(agent, "v1", List.of(missing)));
        }
    }

    /* list 目录优先排序 + resolve 拒绝越界/目录 + delete 拒绝根目录并支持递归删目录 */
    @Test
    void listResolveAndDeleteEnforceWorkspaceBoundary() throws IOException {
        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            SessionAttachmentDTO uploaded = fileService.upload(agent, "v1",
                    new MockMultipartFile("file", "z.txt", "text/plain", "hi".getBytes()));
            Path ws = tempDir.resolve("space_1/projects/agent_6/user_v1");
            Files.writeString(ws.resolve("a.txt"), "root");
            Files.createDirectories(ws.resolve("alpha"));

            List<ChatFileEntryDTO> entries = fileService.list(agent, "v1", "");
            assertTrue(entries.get(0).getIsDir());
            assertEquals("alpha", entries.get(0).getName());
            assertEquals("tmp", entries.get(1).getName());
            assertEquals("a.txt", entries.get(2).getName());

            Path resolved = fileService.resolve(agent, "v1", uploaded.getPath());
            assertTrue(Files.isRegularFile(resolved));
            assertThrows(IllegalArgumentException.class, () -> fileService.resolve(agent, "v1", "tmp"));
            assertThrows(IllegalArgumentException.class, () -> fileService.resolve(agent, "v1", "../../etc/passwd"));

            assertThrows(IllegalArgumentException.class, () -> fileService.delete(agent, "v1", ""));
            assertThrows(IllegalArgumentException.class, () -> fileService.delete(agent, "v1", "."));
            fileService.delete(agent, "v1", "tmp");
            assertFalse(Files.exists(ws.resolve("tmp")));
        }
    }

    /* ChatFileController 校验空白 uuid/visitorId 并委托 service */
    @Test
    void chatFileControllerValidatesUuidAndVisitorId() {
        ChatFileController controller = new ChatFileController();
        ChatService chatService = mock(ChatService.class);
        ChatFileService fsMock = mock(ChatFileService.class);
        TestReflectSupport.setField(controller, "chatService", chatService);
        TestReflectSupport.setField(controller, "chatFileService", fsMock);

        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            assertFalse(controller.list(" ", "v1", "").isSuccess());
            assertFalse(controller.list("u1", " ", "").isSuccess());

            when(chatService.requireReadyAgent("u1")).thenReturn(agent);
            when(fsMock.list(agent, "v1", "")).thenReturn(List.of());
            assertTrue(controller.list("u1", "v1", "").isSuccess());
            verify(fsMock).list(agent, "v1", "");

            assertTrue(controller.delete("u1", "v1", "tmp/a.txt").isSuccess());
            verify(fsMock).delete(agent, "v1", "tmp/a.txt");
        }
    }

}
