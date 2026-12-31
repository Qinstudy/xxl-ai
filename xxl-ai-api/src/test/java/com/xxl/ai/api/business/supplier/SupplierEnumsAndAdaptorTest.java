package com.xxl.ai.api.business.supplier;

import com.xxl.ai.api.business.supplier.constant.SupplierModelConstant;
import com.xxl.ai.api.business.supplier.enums.ModelTagEnum;
import com.xxl.ai.api.business.supplier.enums.ModelTypeEnum;
import com.xxl.ai.api.business.supplier.model.adaptor.SupplierAdaptor;
import com.xxl.ai.api.business.supplier.model.adaptor.SupplierModelAdaptor;
import com.xxl.ai.api.business.supplier.model.dto.SupplierDTO;
import com.xxl.ai.api.business.supplier.model.dto.SupplierModelDTO;
import com.xxl.ai.api.business.supplier.model.entity.Supplier;
import com.xxl.ai.api.business.supplier.model.entity.SupplierModel;
import com.xxl.ai.api.testsupport.ExpectedDefect;
import org.junit.jupiter.api.Test;

import java.util.Date;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 供应商常量、模型枚举与适配器单元测试（含 ARCH-C03 锁定）
 *
 * @author xxl-ai 2026-12-25
 */
class SupplierEnumsAndAdaptorTest {

    private static final String FAKE_SECRET_KEY = "sk-placeholder-secret-9999";

    /* SupplierModelConstant：默认值 1_000_000 与正数保留/非法回退 */
    @Test
    void contextWindowConstantAndFallbackWork() {
        assertEquals(1_000_000, SupplierModelConstant.CONTEXT_WINDOW_DEFAULT);
        assertEquals(1_000_000, SupplierModelConstant.contextWindowOrDefault(null));
        assertEquals(1_000_000, SupplierModelConstant.contextWindowOrDefault(0));
        assertEquals(1_000_000, SupplierModelConstant.contextWindowOrDefault(-128));
        assertEquals(128_000, SupplierModelConstant.contextWindowOrDefault(128_000));
    }

    /* ModelTypeEnum：编码连续顺序 0/1/2 及 isChat/isEmbedding 判定 */
    @Test
    void modelTypeEnumOrderAndPredicates() {
        ModelTypeEnum[] values = ModelTypeEnum.values();
        assertEquals(3, values.length);
        assertEquals(ModelTypeEnum.CHAT, values[0]);
        assertEquals(0, ModelTypeEnum.CHAT.getCode());
        assertEquals(ModelTypeEnum.EMBEDDING, values[1]);
        assertEquals(1, ModelTypeEnum.EMBEDDING.getCode());
        assertEquals(ModelTypeEnum.TEXT_TO_IMAGE, values[2]);
        assertEquals(2, ModelTypeEnum.TEXT_TO_IMAGE.getCode());

        assertTrue(ModelTypeEnum.isChat(0));
        assertFalse(ModelTypeEnum.isChat(1));
        assertTrue(ModelTypeEnum.isEmbedding(1));
        assertFalse(ModelTypeEnum.isEmbedding(0));
    }

    /* ModelTagEnum：适用范围、归一顺序、去重、格式化与 isMultimodal */
    @Test
    void modelTagEnumNormalizeParseFormatAndApplicability() {
        assertTrue(ModelTagEnum.REASONING.isApplicable(ModelTypeEnum.CHAT.getCode()));
        assertFalse(ModelTagEnum.REASONING.isApplicable(ModelTypeEnum.EMBEDDING.getCode()));
        assertFalse(ModelTagEnum.REASONING.isApplicable(ModelTypeEnum.TEXT_TO_IMAGE.getCode()));
        assertTrue(ModelTagEnum.MULTIMODAL.isApplicable(ModelTypeEnum.CHAT.getCode()));
        assertTrue(ModelTagEnum.MULTIMODAL.isApplicable(ModelTypeEnum.EMBEDDING.getCode()));
        assertTrue(ModelTagEnum.MULTIMODAL.isApplicable(ModelTypeEnum.TEXT_TO_IMAGE.getCode()));

        assertEquals(List.of("reasoning", "multimodal"),
                ModelTagEnum.normalize(List.of(" multimodal ", "unknown", "reasoning", "reasoning"), 0));
        assertEquals(List.of("multimodal"),
                ModelTagEnum.parse("reasoning, multimodal", ModelTypeEnum.EMBEDDING.getCode()));
        assertEquals(List.of(), ModelTagEnum.parse("  ", 0));

        assertEquals("reasoning,multimodal", ModelTagEnum.format(List.of("multimodal", "reasoning"), 0));
        assertNull(ModelTagEnum.format(List.of("reasoning"), 1));
        assertNull(ModelTagEnum.format("", 0));

        assertTrue(ModelTagEnum.isMultimodal("reasoning, multimodal"));
        assertFalse(ModelTagEnum.isMultimodal("reasoning"));
        assertFalse(ModelTagEnum.isMultimodal(null));
    }

    /* SupplierModelAdaptor：标签归一与 contextWindow 默认回填 */
    @Test
    void supplierModelAdaptorMapsTagsAndContextWindow() {
        assertNull(SupplierModelAdaptor.adapt(null));
        assertNull(SupplierModelAdaptor.adapt2dto((SupplierModel) null));
        assertTrue(SupplierModelAdaptor.adapt2dto((List<SupplierModel>) null).isEmpty());

        SupplierModelDTO dto = new SupplierModelDTO();
        dto.setId(5L);
        dto.setSupplierId(2L);
        dto.setModel("gpt-fake");
        dto.setType(ModelTypeEnum.EMBEDDING.getCode());
        dto.setTags(List.of("reasoning", "multimodal"));
        dto.setContextWindow(null);

        SupplierModel entity = SupplierModelAdaptor.adapt(dto);
        assertEquals("multimodal", entity.getTags());
        assertEquals(0, entity.getContextWindow());

        entity.setAddTime(new Date());
        entity.setUpdateTime(new Date());
        SupplierModelDTO back = SupplierModelAdaptor.adapt2dto(entity);
        assertEquals(List.of("multimodal"), back.getTags());
        assertEquals(1_000_000, back.getContextWindow());
    }

    /* SupplierAdaptor：空值容错与常规字段映射 */
    @Test
    void supplierAdaptorHandlesNullAndBasicFields() {
        assertNull(SupplierAdaptor.adapt(null));
        assertNull(SupplierAdaptor.adapt2dto((Supplier) null));
        assertTrue(SupplierAdaptor.adapt2dto((List<Supplier>) null).isEmpty());

        Supplier s = new Supplier();
        s.setId(1L);
        s.setSpaceId(1L);
        s.setName("MockLLM");
        s.setBaseUrl("https://api.example.invalid/v1");
        s.setStatus(0);
        s.setAddTime(new Date());
        s.setUpdateTime(new Date());

        SupplierDTO dto = SupplierAdaptor.adapt2dto(s);
        assertEquals("MockLLM", dto.getName());
        assertEquals("https://api.example.invalid/v1", dto.getBaseUrl());
        assertEquals(0, dto.getStatus());
    }

    /* ARCH-C03：SupplierAdaptor#adapt2dto 不应将明文 apiKey 原样返回 */
    @Test
    @ExpectedDefect(value = "ARCH-C03",
            reason = "SupplierAdaptor#adapt2dto 直接 setApiKey(supplier.getApiKey()) 明文透出密钥")
    void supplierAdaptorShouldMaskApiKeyInDto() {
        Supplier s = new Supplier();
        s.setId(1L);
        s.setApiKey(FAKE_SECRET_KEY);
        s.setAddTime(new Date());
        s.setUpdateTime(new Date());

        SupplierDTO dto = SupplierAdaptor.adapt2dto(s);
        assertNotEquals(FAKE_SECRET_KEY, dto.getApiKey(), "apiKey 不得明文回传前端");
        assertFalse(dto.getApiKey() != null && dto.getApiKey().contains(FAKE_SECRET_KEY));
    }

}
