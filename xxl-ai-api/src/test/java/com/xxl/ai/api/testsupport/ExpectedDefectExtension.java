package com.xxl.ai.api.testsupport;

import org.junit.jupiter.api.extension.AfterTestExecutionCallback;
import org.junit.jupiter.api.extension.ExtensionContext;
import org.junit.jupiter.api.extension.TestExecutionExceptionHandler;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * @ExpectedDefect JUnit 5 扩展：断言失败放行，未失败则报警提示升级回归测试
 *
 * @author xxl-ai 2026-12-25
 */
public class ExpectedDefectExtension implements TestExecutionExceptionHandler, AfterTestExecutionCallback {

    private static final Logger logger = LoggerFactory.getLogger(ExpectedDefectExtension.class);

    private static final ExtensionContext.Namespace NAMESPACE =
            ExtensionContext.Namespace.create(ExpectedDefectExtension.class);
    private static final String KEY_SWALLOWED = "swallowed";

    /* 仅吞掉 AssertionError；非断言类异常原样抛出，杜绝 Mock/Setup 错配造成假绿 */
    @Override
    public void handleTestExecutionException(ExtensionContext context, Throwable throwable) throws Throwable {
        ExpectedDefect annotation = context.getRequiredTestMethod().getAnnotation(ExpectedDefect.class);
        if (annotation != null && throwable instanceof AssertionError) {
            context.getStore(NAMESPACE).put(KEY_SWALLOWED, Boolean.TRUE);
            logger.info("[EXPECTED-DEFECT] {}: {} (actual={})",
                    annotation.value(), annotation.reason(), throwable.getMessage());
            return;
        }
        throw throwable;
    }

    /* 若方法未触发预期断言失败，说明缺陷可能已被修复，主动报错提醒移除注解 */
    @Override
    public void afterTestExecution(ExtensionContext context) {
        ExpectedDefect annotation = context.getRequiredTestMethod().getAnnotation(ExpectedDefect.class);
        if (annotation == null) {
            return;
        }
        boolean swallowed = Boolean.TRUE.equals(context.getStore(NAMESPACE).get(KEY_SWALLOWED, Boolean.class));
        if (!swallowed && context.getExecutionException().isEmpty()) {
            throw new AssertionError("缺陷 " + annotation.value()
                    + " 似乎已修复（未触发预期断言失败），请移除 @ExpectedDefect 升级为普通回归测试！原因："
                    + annotation.reason());
        }
    }

}
