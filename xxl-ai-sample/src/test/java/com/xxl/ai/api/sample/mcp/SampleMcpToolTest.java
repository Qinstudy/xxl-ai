package com.xxl.ai.api.sample.mcp;

import com.xxl.ai.api.sample.testsupport.SampleExpectedDefect;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * SampleMcpTool（get_current_time / calculator）单元测试（含 DEFECT-C15 锁定）
 *
 * @author xxl-ai 2026-12-25
 */
class SampleMcpToolTest {

    private final SampleMcpTool tool = new SampleMcpTool();

    /* get_current_time 返回格式校验 */
    @Test
    void getCurrentTimeMatchesExpectedPattern() {
        String text = tool.getCurrentTime();
        assertTrue(text.matches("^当前时间: \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}$"), text);
    }

    /* calculator：无空格四则运算、括号优先级、一元负号、小数除法与非法字符校验 */
    @Test
    void calculatorEvaluatesValidCompactExpressionsAndRejectsInvalid() {
        assertEquals("计算结果: 1+2*3 = 7", tool.calculator("1+2*3"));
        assertEquals("计算结果: (1+2)*3 = 9", tool.calculator("(1+2)*3"));
        assertEquals("计算结果: -5+2 = -3", tool.calculator("-5+2"));
        assertEquals("计算结果: 10/4 = 2.5", tool.calculator("10/4"));
        assertEquals("计算结果: 1/3 = 0.333333", tool.calculator("1/3"));
        assertTrue(tool.calculator("").contains("不合法"));
        assertTrue(tool.calculator("1+abc").contains("不合法"));
        assertTrue(tool.calculator("(1+2").contains("缺少右括号"));
    }

    /* DEFECT-C15：运算符前含空格的合法表达式因 expr/term 未 skipSpaces 报错 */
    @Test
    @SampleExpectedDefect(value = "DEFECT-C15",
            reason = "SampleMcpTool.ExprParser#expr/term 读运算符前未 skipSpaces，导致 '1 + 2' 报非法字符")
    void calculatorShouldSupportSpacesBeforeOperators() {
        assertEquals("计算结果: 1 + 2 = 3", tool.calculator("1 + 2"));
        assertEquals("计算结果: (1+2) * 3 = 9", tool.calculator("(1+2) * 3"));
    }

    /* DEFECT-C15：除零抛 ArithmeticException 未被 catch(IllegalArgumentException) 兜底 */
    @Test
    @SampleExpectedDefect(value = "DEFECT-C15",
            reason = "SampleMcpTool#calculator 仅捕获 IllegalArgumentException，除零会抛出未捕获 ArithmeticException")
    void calculatorShouldHandleDivisionByZeroGracefully() {
        String res = assertDoesNotThrow(() -> tool.calculator("1/0"), "除零不应抛出未捕获 ArithmeticException");
        assertTrue(res.contains("失败") || res.contains("除"));
    }

}
