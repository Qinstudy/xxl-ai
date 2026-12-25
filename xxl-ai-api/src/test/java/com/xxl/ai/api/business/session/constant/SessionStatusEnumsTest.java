package com.xxl.ai.api.business.session.constant;

import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.Set;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

/**
 * 会话状态枚举与角色常量契约单元测试
 *
 * @author xxl-ai 2026-12-25
 */
class SessionStatusEnumsTest {

    @Test
    void verifyAllSessionEnumsAndConstants() {
        Set<String> sessionStatuses = Arrays.stream(SessionStatusEnum.values())
                .map(SessionStatusEnum::getCode)
                .collect(Collectors.toSet());
        assertEquals(Set.of("idle", "running", "completed", "failed", "aborted"), sessionStatuses);
        assertFalse(sessionStatuses.contains("waiting-confirm"));

        Set<String> messageStatuses = Arrays.stream(SessionMessageStatusEnum.values())
                .map(SessionMessageStatusEnum::getCode)
                .collect(Collectors.toSet());
        assertEquals(Set.of("completed", "running", "success", "error", "aborted", "truncated"), messageStatuses);

        Set<String> eventTypes = Arrays.stream(SessionEventTypeEnum.values())
                .map(SessionEventTypeEnum::getCode)
                .collect(Collectors.toSet());
        assertEquals(Set.of("model", "tool", "notice", "retry", "error"), eventTypes);

        Set<String> eventStatuses = Arrays.stream(SessionEventStatusEnum.values())
                .map(SessionEventStatusEnum::getCode)
                .collect(Collectors.toSet());
        assertEquals(Set.of("running", "success", "error", "aborted"), eventStatuses);

        assertEquals("user", SessionConstant.ROLE_USER);
        assertEquals("assistant", SessionConstant.ROLE_ASSISTANT);
    }

}
