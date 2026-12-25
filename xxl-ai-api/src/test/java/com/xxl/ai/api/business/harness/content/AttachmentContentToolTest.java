package com.xxl.ai.api.business.harness.content;

import com.xxl.ai.api.business.session.model.dto.SessionAttachmentDTO;
import com.xxl.ai.api.framework.util.I18nUtil;
import com.xxl.ai.api.testsupport.I18nTestSupport;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.MockedStatic;

import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * AttachmentContentTool 多模态图片装配与回退单元测试（U2-W03）
 *
 * @author xxl-ai 2026-12-25
 */
class AttachmentContentToolTest {

    private final AttachmentContentTool tool = new AttachmentContentTool();

    @TempDir
    Path tempDir;

    /* 校验详设-02 §5 单张图片内联上限常量 */
    @Test
    void constantsMatchDetailSpec() {
        assertEquals(10 * 1024 * 1024L,
                (Long) TestReflectSupport.staticField(AttachmentContentTool.class, "MAX_INLINE_IMAGE_BYTES"));
    }

    /* U2-W03：多模态 + 工作区内真实 <=10MB 图片直传 Media，不重复附路径块；非多模态回退路径块 */
    @Test
    void u2_w03_multimodalInlinesValidImageAndNonMultimodalFallsBack() throws IOException {
        Path ws = Files.createDirectories(tempDir.resolve("ws"));
        Path tmp = Files.createDirectories(ws.resolve("tmp"));
        Files.write(tmp.resolve("a.png"), new byte[200]);
        SessionAttachmentDTO png = attachment("a.png", "tmp/a.png");

        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            // 多模态：内联 Media，不含路径块
            AttachmentContentTool.AttachmentPrompt inline = tool.build("分析图片", List.of(png), ws, true);
            assertEquals(1, inline.images().size());
            assertEquals("image/png", inline.images().get(0).getMimeType().toString());
            assertEquals("分析图片", inline.text());
            assertFalse(inline.text().contains("tmp/a.png"));

            // 非多模态：回退路径块
            AttachmentContentTool.AttachmentPrompt fallback = tool.build("分析图片", List.of(png), ws, false);
            assertTrue(fallback.images().isEmpty());
            assertTrue(fallback.text().contains("tmp/a.png"));
            assertTrue(fallback.text().contains("harness_file_attachments_title"));
        }
    }

    /* U2-W03：非图片 / 超 10MB / 缺失 / 越界 ../ / 软链逃逸全部回退路径块 */
    @Test
    void u2_w03_invalidImagesAndSymlinkEscapeFallBackToPathBlock() throws IOException {
        Path ws = Files.createDirectories(tempDir.resolve("ws2"));
        Path outside = Files.createDirectories(tempDir.resolve("outside"));
        Path tmp = Files.createDirectories(ws.resolve("tmp"));

        Files.write(tmp.resolve("data.xlsx"), new byte[]{1, 2, 3});
        Path bigImg = tmp.resolve("big.png");
        try (RandomAccessFile raf = new RandomAccessFile(bigImg.toFile(), "rw")) {
            raf.setLength(10 * 1024 * 1024L + 1L);
        }
        Files.write(outside.resolve("secret.png"), new byte[]{1, 2, 3});

        List<SessionAttachmentDTO> list = List.of(
                attachment("data.xlsx", "tmp/data.xlsx"),
                attachment("big.png", "tmp/big.png"),
                attachment("missing.png", "tmp/missing.png"),
                attachment("outside.png", "../outside/secret.png")
        );

        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            AttachmentContentTool.AttachmentPrompt prompt = tool.build("检查", list, ws, true);
            assertTrue(prompt.images().isEmpty());
            assertTrue(prompt.text().contains("tmp/data.xlsx"));
            assertTrue(prompt.text().contains("tmp/big.png"));
            assertTrue(prompt.text().contains("tmp/missing.png"));
            assertTrue(prompt.text().contains("../outside/secret.png"));

            // 软链接逃逸检测：仅当当前 OS 权限允许创建符号链接时附加断言（避免 Assumptions 产生 Skipped）
            Path symlink = tmp.resolve("escape.png");
            boolean created = false;
            try {
                Files.createSymbolicLink(symlink, outside.resolve("secret.png"));
                created = true;
            } catch (IOException | UnsupportedOperationException ignoredSymlink) {
                // Windows 无管理员/开发者模式权限时跳过软链创建，不触发 Skipped
            }
            if (created) {
                AttachmentContentTool.AttachmentPrompt esc = tool.build("检查",
                        List.of(attachment("escape.png", "tmp/escape.png")), ws, true);
                assertTrue(esc.images().isEmpty());
                assertTrue(esc.text().contains("tmp/escape.png"));
            }
        }
    }

    /* 正文中手写的相对路径不自动识别为图片附件 */
    @Test
    void handWrittenPathInTextIsNotAutoAttached() throws IOException {
        Path ws = Files.createDirectories(tempDir.resolve("ws3"));
        Files.createDirectories(ws.resolve("tmp"));
        Files.write(ws.resolve("tmp/a.png"), new byte[]{1, 2, 3});

        AttachmentContentTool.AttachmentPrompt prompt = tool.build("请看 tmp/a.png", null, ws, true);
        assertTrue(prompt.images().isEmpty());
        assertEquals("请看 tmp/a.png", prompt.text());
    }

    private static SessionAttachmentDTO attachment(String name, String path) {
        SessionAttachmentDTO dto = new SessionAttachmentDTO();
        dto.setName(name);
        dto.setPath(path);
        return dto;
    }

}
