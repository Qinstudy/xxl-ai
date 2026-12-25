package com.xxl.ai.api.business.harness.runtime;

import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * RuntimePathTool 路径计算与 visitorId 净化单元测试
 *
 * @author xxl-ai 2026-12-25
 */
class RuntimePathToolTest {

    private RuntimePathTool pathTool;

    @BeforeEach
    void setUp() {
        pathTool = new RuntimePathTool();
        TestReflectSupport.setField(pathTool, "runtimeRoot", "/data/runtime");
    }

    @Test
    void buildsSpaceAndWorkspacePaths() {
        assertEquals(Path.of("/data/runtime"), pathTool.root());
        assertEquals(Path.of("/data/runtime/space_1"), pathTool.spaceRoot(1L));
        assertEquals(Path.of("/data/runtime/space_1/projects/agent_6/user_v-1"),
                pathTool.workspace(1L, 6L, "v-1"));
    }

    @Test
    void sanitizeVisitorIdHandlesInvalidCharsEmptyAndLengthLimit() {
        assertEquals("anonymous", pathTool.sanitizeVisitorId(null));
        assertEquals("anonymous", pathTool.sanitizeVisitorId("   "));
        assertEquals("anonymous", pathTool.sanitizeVisitorId("."));
        assertEquals("anonymous", pathTool.sanitizeVisitorId(".."));
        assertEquals("a_b_c_d_1.2-3", pathTool.sanitizeVisitorId("a/b\\c:d?1.2-3"));

        String tooLong = "x".repeat(80);
        assertEquals(64, pathTool.sanitizeVisitorId(tooLong).length());
    }

}
