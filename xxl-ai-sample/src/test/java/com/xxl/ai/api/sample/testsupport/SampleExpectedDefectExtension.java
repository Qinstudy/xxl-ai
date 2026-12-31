package com.xxl.ai.api.sample.testsupport;

import org.junit.jupiter.api.extension.AfterTestExecutionCallback;
import org.junit.jupiter.api.extension.ExtensionContext;
import org.junit.jupiter.api.extension.TestExecutionExceptionHandler;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * @SampleExpectedDefect JUnit 5 扩展：仅放行 AssertionError，修复后自动报错提醒升级回归测试
 *
 * @author xxl-ai 2026-12-25
 */
public class SampleExpectedDefectExtension implements TestExecutionExceptionHandler, AfterTestExecutionCallback {

    private static final Logger logger = LoggerFactory.getLogger(SampleExpectedDefectExtension.class);

    private static final ExtensionContext.Namespace NAMESPACE =
            ExtensionContext.Namespace.create(SampleExpectedDefectExtension.class);
    private static final String KEY_SWALLOWED = "swallowed";

    @Override
    public void handleTestExecutionException(ExtensionContext context, Throwable throwable) throws Throwable {
        SampleExpectedDefect annotation = context.getRequiredTestMethod().getAnnotation(SampleExpectedDefect.class);
        if (annotation != null && throwable instanceof AssertionError) {
            context.getStore(NAMESPACE).put(KEY_SWALLOWED, Boolean.TRUE);
            logger.info("[EXPECTED-DEFECT] {}: {} (actual={})",
                    annotation.value(), annotation.reason(), throwable.getMessage());
            return;
        }
        throw throwable;
    }

    @Override
    public void afterTestExecution(ExtensionContext context) {
        SampleExpectedDefect annotation = context.getRequiredTestMethod().getAnnotation(SampleExpectedDefect.class);
        if (annotation == null) {
            return;
        }
        boolean swallowed = Boolean.TRUE.equals(context.getStore(NAMESPACE).get(KEY_SWALLOWED, Boolean.class));
        if (!swallowed && context.getExecutionException().isEmpty()) {
            throw new AssertionError("缺陷 " + annotation.value()
                    + " 似乎已修复（未触发预期断言失败），请移除 @SampleExpectedDefect 升级为普通回归测试！原因："
                    + annotation.reason());
        }
    }

}
