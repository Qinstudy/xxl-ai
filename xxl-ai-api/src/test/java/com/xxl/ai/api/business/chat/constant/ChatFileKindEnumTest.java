package com.xxl.ai.api.business.chat.constant;

import com.xxl.ai.api.testsupport.ExpectedDefect;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * ChatFileKindEnum 文件分类、图片 MIME 与上传白名单单元测试（DEFECT-C03）
 *
 * @author xxl-ai 2026-12-25
 */
class ChatFileKindEnumTest {

    @Test
    void ofAndExtensionOfAreCaseInsensitive() {
        assertEquals("", ChatFileKindEnum.extensionOf(null));
        assertEquals("", ChatFileKindEnum.extensionOf("Makefile"));
        assertEquals(".png", ChatFileKindEnum.extensionOf("A.PNG"));
        assertEquals(ChatFileKindEnum.IMAGE, ChatFileKindEnum.of("photo.JPG"));
        assertEquals(ChatFileKindEnum.MARKDOWN, ChatFileKindEnum.of("README.MD"));
        assertEquals(ChatFileKindEnum.PDF, ChatFileKindEnum.of("doc.pdf"));
        assertEquals(ChatFileKindEnum.OTHER, ChatFileKindEnum.of("malware.exe"));
        assertFalse(ChatFileKindEnum.OTHER.uploadable());
        assertTrue(ChatFileKindEnum.IMAGE.uploadable());
    }

    @Test
    void imageMimeOfSupportsAllTenTypesAndRejectsNonImages() {
        assertEquals("image/png", ChatFileKindEnum.imageMimeOf("a.png"));
        assertEquals("image/apng", ChatFileKindEnum.imageMimeOf("a.apng"));
        assertEquals("image/jpeg", ChatFileKindEnum.imageMimeOf("a.jpg"));
        assertEquals("image/jpeg", ChatFileKindEnum.imageMimeOf("a.JPEG"));
        assertEquals("image/gif", ChatFileKindEnum.imageMimeOf("a.gif"));
        assertEquals("image/webp", ChatFileKindEnum.imageMimeOf("a.webp"));
        assertEquals("image/avif", ChatFileKindEnum.imageMimeOf("a.avif"));
        assertEquals("image/bmp", ChatFileKindEnum.imageMimeOf("a.bmp"));
        assertEquals("image/x-icon", ChatFileKindEnum.imageMimeOf("favicon.ico"));
        assertEquals("image/svg+xml", ChatFileKindEnum.imageMimeOf("icon.svg"));
        assertNull(ChatFileKindEnum.imageMimeOf("report.pdf"));
        assertNull(ChatFileKindEnum.imageMimeOf("clip.mp4"));
    }

    /* DEFECT-C03：类注释规定视频/音频不进入会话附件上传范围，但 uploadable() 实现为 this != OTHER 错误放行 */
    @Test
    @ExpectedDefect(value = "DEFECT-C03",
            reason = "ChatFileKindEnum 注释明确规定视频/音频不允许作为会话附件上传，但 uploadable() 实现为 this != OTHER，错误放行了 AUDIO 与 VIDEO")
    void audioAndVideoShouldNotBeUploadable() {
        assertFalse(ChatFileKindEnum.AUDIO.uploadable(), "AUDIO 不应允许作为会话附件上传");
        assertFalse(ChatFileKindEnum.VIDEO.uploadable(), "VIDEO 不应允许作为会话附件上传");
    }

}
