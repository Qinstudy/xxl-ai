package com.xxl.ai.api.business.harness.model;

import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.metadata.FinishReasonCategory;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * ChatFinishReasonEnum 六态真值表与失败判定单元测试
 *
 * @author xxl-ai 2026-12-25
 */
class ChatFinishReasonEnumTest {

    @Test
    void verifyFullTruthTableAndMapping() {
        assertEquals(6, ChatFinishReasonEnum.values().length);

        assertFalse(ChatFinishReasonEnum.COMPLETED.isFailure());
        assertTrue(ChatFinishReasonEnum.COMPLETED.isTerminal());

        assertFalse(ChatFinishReasonEnum.TRUNCATED.isFailure());
        assertTrue(ChatFinishReasonEnum.TRUNCATED.isTerminal());

        assertFalse(ChatFinishReasonEnum.TOOL_CALL.isFailure());
        assertFalse(ChatFinishReasonEnum.TOOL_CALL.isTerminal());

        assertTrue(ChatFinishReasonEnum.FILTERED.isFailure());
        assertFalse(ChatFinishReasonEnum.FILTERED.isTerminal());

        assertFalse(ChatFinishReasonEnum.OTHER.isFailure());
        assertFalse(ChatFinishReasonEnum.OTHER.isTerminal());

        assertFalse(ChatFinishReasonEnum.UNSPECIFIED.isFailure());
        assertFalse(ChatFinishReasonEnum.UNSPECIFIED.isTerminal());

        assertEquals(ChatFinishReasonEnum.UNSPECIFIED, ChatFinishReasonEnum.of(null));
        assertEquals(ChatFinishReasonEnum.COMPLETED, ChatFinishReasonEnum.of(FinishReasonCategory.COMPLETED));
        assertEquals(ChatFinishReasonEnum.TRUNCATED, ChatFinishReasonEnum.of(FinishReasonCategory.TRUNCATED));
        assertEquals(ChatFinishReasonEnum.TOOL_CALL, ChatFinishReasonEnum.of(FinishReasonCategory.TOOL_CALL));
        assertEquals(ChatFinishReasonEnum.FILTERED, ChatFinishReasonEnum.of(FinishReasonCategory.FILTERED));
        assertEquals(ChatFinishReasonEnum.OTHER, ChatFinishReasonEnum.of(FinishReasonCategory.OTHER));
        assertEquals(ChatFinishReasonEnum.UNSPECIFIED, ChatFinishReasonEnum.of(FinishReasonCategory.UNSPECIFIED));
    }

    @Test
    void isFailureMatchesFilteredAndRawErrorOrFailed() {
        assertTrue(ChatFinishReasonEnum.isFailure("content_filter", FinishReasonCategory.FILTERED));
        assertTrue(ChatFinishReasonEnum.isFailure("error", FinishReasonCategory.OTHER));
        assertTrue(ChatFinishReasonEnum.isFailure("FAILED", FinishReasonCategory.OTHER));
        assertFalse(ChatFinishReasonEnum.isFailure("stop", FinishReasonCategory.COMPLETED));
        assertFalse(ChatFinishReasonEnum.isFailure("length", FinishReasonCategory.TRUNCATED));
        assertFalse(ChatFinishReasonEnum.isFailure("tool_calls", FinishReasonCategory.TOOL_CALL));
        assertFalse(ChatFinishReasonEnum.isFailure("unknown", FinishReasonCategory.OTHER));
    }

}
