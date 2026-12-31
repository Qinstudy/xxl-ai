package com.xxl.ai.api.sample.testsupport;

import org.junit.jupiter.api.extension.ExtendWith;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * xxl-ai-sample 模块零依赖预期缺陷锁定注解（镜像 xxl-ai-api @ExpectedDefect）
 *
 * @author xxl-ai 2026-12-25
 */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
@ExtendWith(SampleExpectedDefectExtension.class)
public @interface SampleExpectedDefect {

    /* 缺陷编号，如 DEFECT-C15 */
    String value();

    /* 预期失败原因与源码锚点简述 */
    String reason();

}
