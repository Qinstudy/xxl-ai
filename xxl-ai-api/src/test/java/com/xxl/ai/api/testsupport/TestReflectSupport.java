package com.xxl.ai.api.testsupport;

import org.springframework.test.util.ReflectionTestUtils;

/**
 * 反射测试辅助封装：统一 @Resource/@Value 注入、私有方法调用与常量读取
 *
 * @author xxl-ai 2026-12-25
 */
public final class TestReflectSupport {

    private TestReflectSupport() {
    }

    /* 注入实例字段（含父类字段） */
    public static void setField(Object target, String name, Object value) {
        ReflectionTestUtils.setField(target, name, value);
    }

    /* 读取实例字段值 */
    @SuppressWarnings("unchecked")
    public static <T> T getField(Object target, String name) {
        return (T) ReflectionTestUtils.getField(target, name);
    }

    /* 调用实例方法（含私有方法） */
    @SuppressWarnings("unchecked")
    public static <T> T invoke(Object target, String methodName, Object... args) {
        return (T) ReflectionTestUtils.invokeMethod(target, methodName, args);
    }

    /* 读取类静态常量或静态字段 */
    @SuppressWarnings("unchecked")
    public static <T> T staticField(Class<?> targetClass, String name) {
        return (T) ReflectionTestUtils.getField(targetClass, name);
    }

    /* 写入类静态字段 */
    public static void setStaticField(Class<?> targetClass, String name, Object value) {
        ReflectionTestUtils.setField(targetClass, name, value);
    }

}
