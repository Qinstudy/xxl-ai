package com.xxl.ai.api.business.tool;

import com.xxl.ai.api.business.tool.controller.BuiltinToolController;
import com.xxl.ai.api.business.tool.model.dto.BuiltinToolDTO;
import com.xxl.ai.api.business.tool.service.impl.BuiltinToolServiceImpl;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 内置工具目录（BuiltinToolServiceImpl / BuiltinToolController）单元测试
 *
 * @author xxl-ai 2026-12-25
 */
class BuiltinToolServiceAndControllerTest {

    /* catalog：精确返回 4 项 fileTerminal 内置工具（Read 只读，Write/Edit/Bash 可写） */
    @Test
    void catalogReturnsExactFourFileTerminalTools() throws Exception {
        BuiltinToolServiceImpl service = new BuiltinToolServiceImpl();
        List<BuiltinToolDTO> list = service.catalog();
        assertEquals(4, list.size());
        assertTrue(list.stream().allMatch(t -> "fileTerminal".equals(t.getCategory())));
        assertTrue(list.stream().anyMatch(t -> "Read".equals(t.getName()) && t.isReadOnly()));
        assertTrue(list.stream().anyMatch(t -> "Write".equals(t.getName()) && !t.isReadOnly()));
        assertTrue(list.stream().anyMatch(t -> "Edit".equals(t.getName()) && !t.isReadOnly()));
        assertTrue(list.stream().anyMatch(t -> "Bash".equals(t.getName()) && !t.isReadOnly()));
        assertFalse(list.get(0).getName().isBlank());

        BuiltinToolController controller = new BuiltinToolController();
        TestReflectSupport.setField(controller, "builtinToolService", service);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(controller).build();
        mvc.perform(get("/tool/catalog"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.length()").value(4));
    }

}
