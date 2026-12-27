package com.xxl.ai.api.sample.controller;

import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * xxl-ai-sample IndexController 单元测试
 *
 * @author xxl-ai 2026-12-25
 */
class IndexControllerTest {

    /* 根路径返回欢迎文本 */
    @Test
    void indexReturnsWelcomeMessage() throws Exception {
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new IndexController()).build();
        mvc.perform(get("/"))
                .andExpect(status().isOk())
                .andExpect(content().string("Welcome to XXL-AI Sample!"));
    }

}
