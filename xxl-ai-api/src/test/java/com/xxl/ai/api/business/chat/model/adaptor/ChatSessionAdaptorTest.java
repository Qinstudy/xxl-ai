package com.xxl.ai.api.business.chat.model.adaptor;

import com.xxl.ai.api.business.chat.model.dto.ChatSessionDTO;
import com.xxl.ai.api.business.chat.model.dto.ChatSessionEventDTO;
import com.xxl.ai.api.business.chat.model.dto.ChatSessionMessageDTO;
import com.xxl.ai.api.business.session.model.entity.Session;
import com.xxl.ai.api.business.session.model.entity.SessionEvent;
import com.xxl.ai.api.business.session.model.entity.SessionMessage;
import com.xxl.ai.api.business.session.model.vo.SessionConversation;
import org.junit.jupiter.api.Test;

import java.util.Date;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * ChatSessionAdaptor 实体转 DTO 适配器单元测试
 *
 * @author xxl-ai 2026-12-25
 */
class ChatSessionAdaptorTest {

    @Test
    void adaptHandlesNullAndEmptyInputs() {
        assertNull(ChatSessionAdaptor.adapt((Session) null));
        assertNull(ChatSessionAdaptor.adapt((SessionMessage) null));
        assertNull(ChatSessionAdaptor.adapt((SessionEvent) null));
        assertTrue(ChatSessionAdaptor.adaptSessions(null).isEmpty());
        assertTrue(ChatSessionAdaptor.adaptConversation(null).isEmpty());
        assertTrue(ChatSessionAdaptor.adaptConversation(new SessionConversation(List.of())).isEmpty());
        assertTrue(ChatSessionAdaptor.adaptEvents(null).isEmpty());
    }

    @Test
    void adaptMapsSessionMessageAndEventFields() {
        Date now = new Date();
        Session session = new Session();
        session.setId(1L);
        session.setAgentId(6L);
        session.setVisitorId("v1");
        session.setTitle("示例");
        session.setStatus("running");
        session.setMetricsJson("{\"turns\":2,\"steps\":3}");
        session.setContextJson("{\"used\":100,\"window\":1000}");
        session.setAddTime(now);
        session.setUpdateTime(now);

        ChatSessionDTO sDto = ChatSessionAdaptor.adapt(session);
        assertEquals(1L, sDto.getId());
        assertEquals(2, sDto.getMetrics().getTurns());
        assertEquals(1000, sDto.getContext().getWindow());
        assertNotNull(sDto.getAddTime());

        SessionMessage msg = new SessionMessage();
        msg.setId(2L);
        msg.setSessionId(1L);
        msg.setParentMessageId(1L);
        msg.setRole("assistant");
        msg.setStatus("running");
        msg.setContent("生成中");
        msg.setAttachmentsJson("[{\"name\":\"a.png\",\"path\":\"tmp/a.png\",\"size\":10,\"kind\":\"image\"}]");
        msg.setStartedAt(now);
        msg.setEndedAt(null);

        List<ChatSessionMessageDTO> msgDtos = ChatSessionAdaptor.adaptConversation(new SessionConversation(List.of(msg)));
        assertEquals(1, msgDtos.size());
        assertNull(msgDtos.get(0).getEndedAt());
        assertNotNull(msgDtos.get(0).getStartedAt());
        assertEquals(1, msgDtos.get(0).getAttachments().size());

        SessionEvent ev = new SessionEvent();
        ev.setId(10L);
        ev.setSessionId(1L);
        ev.setMessageId(2L);
        ev.setEventType("model");
        ev.setStatus("success");
        ev.setStepNo(1);
        ev.setDurationMs(123L);

        List<ChatSessionEventDTO> evDtos = ChatSessionAdaptor.adaptEvents(List.of(ev));
        assertEquals(1, evDtos.size());
        assertEquals(123L, evDtos.get(0).getDurationMs());
        assertNull(evDtos.get(0).getStartedAt());
    }

}
