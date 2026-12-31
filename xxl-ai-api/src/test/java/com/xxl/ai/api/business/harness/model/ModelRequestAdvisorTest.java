package com.xxl.ai.api.business.harness.model;

import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.client.ChatClientRequest;
import org.springframework.ai.chat.client.ChatClientResponse;
import org.springframework.ai.chat.client.advisor.api.StreamAdvisorChain;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.messages.SystemMessage;
import org.springframework.ai.chat.messages.ToolResponseMessage;
import org.springframework.ai.chat.messages.UserMessage;
import org.springframework.ai.chat.prompt.Prompt;
import org.springframework.ai.content.Media;
import org.springframework.core.Ordered;
import org.springframework.util.MimeTypeUtils;
import reactor.core.publisher.Flux;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * ModelRequestAdvisor 请求快照单元测试（INV-08 过滤图片 Base64）
 *
 * @author xxl-ai 2026-12-25
 */
class ModelRequestAdvisorTest {

    @Test
    void metadataAndOrderMatchDetailSpec() {
        ModelRequestAdvisor advisor = new ModelRequestAdvisor(null);
        assertEquals("Model Request Snapshot Advisor", advisor.getName());
        assertEquals(Ordered.LOWEST_PRECEDENCE - 1, advisor.getOrder());
    }

    /* INV-08：快照记录 system/user/assistant([toolCall])/tool 文本，不记录图片 Base64，且不篡改原请求 */
    @Test
    void adviseStreamSnapshotsTextOnlyMessagesWithoutMutatingRequest() {
        List<List<ModelStepListener.ModelRequestMessage>> captured = new ArrayList<>();
        ModelRequestAdvisor advisor = new ModelRequestAdvisor(captured::add);

        Media image = Media.builder()
                .mimeType(MimeTypeUtils.IMAGE_PNG)
                .data("secret-image-bytes".getBytes())
                .build();
        UserMessage userMsg = UserMessage.builder().text("看这张图").media(image).build();
        AssistantMessage assistantMsg = AssistantMessage.builder()
                .content("调用工具")
                .toolCalls(List.of(new AssistantMessage.ToolCall("tc1", "function", "Read", "{\"path\":\"a.txt\"}")))
                .build();
        ToolResponseMessage toolMsg = ToolResponseMessage.builder()
                .responses(List.of(new ToolResponseMessage.ToolResponse("tc1", "Read", "file-body")))
                .build();

        Prompt prompt = new Prompt(List.of(new SystemMessage("sys"), userMsg, assistantMsg, toolMsg));
        ChatClientRequest request = new ChatClientRequest(prompt, Map.of());
        StreamAdvisorChain chain = mock(StreamAdvisorChain.class);
        Flux<ChatClientResponse> expectedFlux = Flux.empty();
        when(chain.nextStream(request)).thenReturn(expectedFlux);

        Flux<ChatClientResponse> actual = advisor.adviseStream(request, chain);
        assertSame(expectedFlux, actual);
        assertEquals(1, captured.size());

        List<ModelStepListener.ModelRequestMessage> msgs = captured.get(0);
        assertEquals(4, msgs.size());
        assertEquals("system", msgs.get(0).role());
        assertEquals("sys", msgs.get(0).content());

        assertEquals("user", msgs.get(1).role());
        assertEquals("看这张图", msgs.get(1).content());
        assertFalse(msgs.get(1).content().contains("base64"));
        assertFalse(msgs.get(1).content().contains("secret-image-bytes"));

        assertEquals("assistant", msgs.get(2).role());
        assertTrue(msgs.get(2).content().contains("[toolCall] Read({\"path\":\"a.txt\"})"));

        assertEquals("tool", msgs.get(3).role());
        assertEquals("Read: file-body", msgs.get(3).content());
    }

    @Test
    void adviseStreamHandlesNullListenerAndNullRequest() {
        StreamAdvisorChain chain = mock(StreamAdvisorChain.class);
        when(chain.nextStream(null)).thenReturn(Flux.empty());

        List<ModelStepListener.ModelRequestMessage> captured = new ArrayList<>();
        new ModelRequestAdvisor(captured::addAll).adviseStream(null, chain);
        assertTrue(captured.isEmpty());

        new ModelRequestAdvisor(null).adviseStream(null, chain);
    }

}
