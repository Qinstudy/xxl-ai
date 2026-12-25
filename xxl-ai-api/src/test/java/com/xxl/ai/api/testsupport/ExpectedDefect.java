package com.xxl.ai.api.testsupport;

import org.junit.jupiter.api.extension.ExtendWith;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * 预期缺陷锁定注解（对标 Vitest it.fails()）
 *
 * @author xxl-ai 2026-12-25
 */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
@ExtendWith(ExpectedDefectExtension.class)
public @interface ExpectedDefect {

    /* 缺陷编号，如 ARCH-C04 / DEFECT-C02 */
    String value();

    /* 预期失败原因与源码锚点简述 */
    String reason();

}
