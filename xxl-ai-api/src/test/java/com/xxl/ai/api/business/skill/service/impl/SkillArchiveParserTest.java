package com.xxl.ai.api.business.skill.service.impl;

import com.xxl.ai.api.testsupport.ExpectedDefect;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * SkillArchiveParser 压缩包解析与 ZIP 安全边界单元测试（纯计算、零 Spring）
 *
 * @author xxl-ai 2026-12-25
 */
class SkillArchiveParserTest {

    @TempDir
    Path tempDir;

    /* 合法单技能根：含嵌套 SKILL.md 视为普通文件，跳过 __MACOSX 与 ._ 资源分叉，文件树排序与锁定标记正确 */
    @Test
    void parseSingleRootSkillSortsEntriesAndSetsLockedFlags() throws IOException {
        Path zip = tempDir.resolve("single.zip");
        try (ZipOutputStream zos = new ZipOutputStream(Files.newOutputStream(zip), StandardCharsets.UTF_8)) {
            writeText(zos, "__MACOSX/._junk", "ignored");
            writeText(zos, "._hidden", "ignored");
            writeText(zos, "SKILL.md", "---\nname: Demo-Skill-1\ndescription: " + "a".repeat(600) + "\nversion: " + "1".repeat(30) + "\n---\n# body");
            writeText(zos, "scripts/run.sh", "echo ok");
            writeText(zos, "reference/nested/SKILL.md", "nested doc");
        }

        List<SkillArchiveParser.ParsedArchive> archives = SkillArchiveParser.parse(zip);
        assertEquals(1, archives.size());
        SkillArchiveParser.ParsedArchive archive = archives.get(0);
        assertEquals("Demo-Skill-1", archive.name());
        assertEquals(500, archive.description().length());
        assertEquals(20, archive.version().length());

        // 目录在前、文件在后；scripts/reference/根 SKILL.md 为 locked
        assertTrue(archive.entries().get(0).directory());
        assertTrue(archive.entries().stream().anyMatch(e -> "SKILL.md".equals(e.path()) && e.locked()));
        assertTrue(archive.entries().stream().anyMatch(e -> "scripts".equals(e.path()) && e.directory() && e.locked()));
        assertTrue(archive.entries().stream().anyMatch(e -> "reference".equals(e.path()) && e.directory() && e.locked()));
        assertTrue(archive.entries().stream().anyMatch(e -> "reference/nested/SKILL.md".equals(e.path()) && !e.locked()));
    }

    /* 合法多技能根：排除祖先根，version 缺省为 1.0，description 允许为空 */
    @Test
    void parseMultiRootSkillsExcludesNestedAncestors() throws IOException {
        Path zip = tempDir.resolve("multi.zip");
        try (ZipOutputStream zos = new ZipOutputStream(Files.newOutputStream(zip), StandardCharsets.UTF_8)) {
            writeText(zos, "skill-a/SKILL.md", "---\nname: skill-a\n---\nbody");
            writeText(zos, "skill-a/sub/SKILL.md", "---\nname: sub\n---\nbody");
            writeText(zos, "skill-b/SKILL.md", "---\nname: skill-b\ndescription: b\n---\nbody");
        }

        List<SkillArchiveParser.ParsedArchive> archives = SkillArchiveParser.parse(zip);
        assertEquals(2, archives.size());
        assertTrue(archives.stream().anyMatch(a -> "skill-a".equals(a.name()) && "1.0".equals(a.version()) && "".equals(a.description())));
        assertTrue(archives.stream().anyMatch(a -> "skill-b".equals(a.name())));
    }

    /* SafeConstructor 阻断危险 YAML 标签反序列化；名称规则校验 */
    @Test
    void blocksUnsafeYamlTagsAndValidatesSkillName() throws IOException {
        assertTrue(SkillArchiveParser.isValidName("valid-Skill-01"));
        assertFalse(SkillArchiveParser.isValidName("bad_name"));
        assertFalse(SkillArchiveParser.isValidName("a".repeat(101)));

        Path unsafeZip = tempDir.resolve("unsafe.zip");
        try (ZipOutputStream zos = new ZipOutputStream(Files.newOutputStream(unsafeZip), StandardCharsets.UTF_8)) {
            writeText(zos, "SKILL.md", "---\nname: !!javax.script.ScriptEngineManager []\n---\nbody");
        }
        assertThrows(IOException.class, () -> SkillArchiveParser.parse(unsafeZip));
    }

    /* ZIP 安全边界：路径穿越、绝对路径、二进制 NUL、非法 UTF-8 与非法明细汇总上限 10 条 */
    @Test
    void rejectsTraversalBinaryInvalidUtf8AndCapsIllegalDetailList() throws IOException {
        Path badZip = tempDir.resolve("bad.zip");
        try (ZipOutputStream zos = new ZipOutputStream(Files.newOutputStream(badZip), StandardCharsets.UTF_8)) {
            writeText(zos, "SKILL.md", "---\nname: ok\n---\nbody");
            writeText(zos, "../evil.txt", "boom");
            writeText(zos, "/abs.txt", "boom");
            writeBytes(zos, "bin.dat", new byte[]{1, 0, 2});
            writeBytes(zos, "badutf8.txt", new byte[]{(byte) 0xFF, (byte) 0xFE});
            for (int i = 0; i < 10; i++) {
                writeBytes(zos, "extra" + i + ".bin", new byte[]{0});
            }
        }
        IOException ex = assertThrows(IOException.class, () -> SkillArchiveParser.parse(badZip));
        assertTrue(ex.getMessage().contains("非法文件"));
        assertTrue(ex.getMessage().contains("等 14 个文件"));
    }

    /* 单文件超过 5MB 与条目数超过 1000 拦截 */
    @Test
    void rejectsOversizedEntryAndTooManyEntries() throws IOException {
        Path bigEntryZip = tempDir.resolve("big-entry.zip");
        try (ZipOutputStream zos = new ZipOutputStream(Files.newOutputStream(bigEntryZip), StandardCharsets.UTF_8)) {
            writeText(zos, "SKILL.md", "---\nname: ok\n---\nbody");
            writeBytes(zos, "big.txt", new byte[5 * 1024 * 1024 + 16]);
        }
        IOException bigEx = assertThrows(IOException.class, () -> SkillArchiveParser.parse(bigEntryZip));
        assertTrue(bigEx.getMessage().contains("超过 5MB"));

        Path manyEntriesZip = tempDir.resolve("many.zip");
        try (ZipOutputStream zos = new ZipOutputStream(Files.newOutputStream(manyEntriesZip), StandardCharsets.UTF_8)) {
            writeText(zos, "SKILL.md", "---\nname: ok\n---\nbody");
            for (int i = 0; i < 1001; i++) {
                writeText(zos, "f" + i + ".txt", "x");
            }
        }
        IOException manyEx = assertThrows(IOException.class, () -> SkillArchiveParser.parse(manyEntriesZip));
        assertTrue(manyEx.getMessage().contains("1000"));
    }

    /* 解压文本总量超过 50MB 拦截（使用高压缩比全 'a' 内容，ZIP 体积很小） */
    @Test
    void rejectsTotalTextSizeOver50Mb() throws IOException {
        Path bombZip = tempDir.resolve("bomb.zip");
        byte[] fourMb = new byte[4 * 1024 * 1024];
        java.util.Arrays.fill(fourMb, (byte) 'a');
        try (ZipOutputStream zos = new ZipOutputStream(Files.newOutputStream(bombZip), StandardCharsets.UTF_8)) {
            writeText(zos, "SKILL.md", "---\nname: ok\n---\nbody");
            for (int i = 0; i < 14; i++) {
                writeBytes(zos, "chunk" + i + ".txt", fourMb);
            }
        }
        IOException ex = assertThrows(IOException.class, () -> SkillArchiveParser.parse(bombZip));
        assertTrue(ex.getMessage().contains("50MB"));
    }

    /* DEFECT-C18：locateSkillRoots 未过滤目录条目，同名 SKILL.md/ 目录会误判为根级技能导致解析失败 */
    @Test
    @ExpectedDefect(value = "DEFECT-C18",
            reason = "SkillArchiveParser#locateSkillRoots L195 未过滤 entry.isDirectory()，导致 SKILL.md/ 目录遮蔽真实技能")
    void parseShouldIgnoreDirectoryNamedSkillMd() throws IOException {
        Path zip = tempDir.resolve("dir-skill-md.zip");
        try (ZipOutputStream zos = new ZipOutputStream(Files.newOutputStream(zip), StandardCharsets.UTF_8)) {
            ZipEntry dirEntry = new ZipEntry("SKILL.md/");
            zos.putNextEntry(dirEntry);
            zos.closeEntry();
            writeText(zos, "real-skill/SKILL.md", "---\nname: real-skill\n---\nbody");
        }
        List<SkillArchiveParser.ParsedArchive> archives = org.junit.jupiter.api.Assertions.assertDoesNotThrow(
                () -> SkillArchiveParser.parse(zip), "应忽略 SKILL.md/ 目录条目并成功解析 real-skill");
        assertEquals(1, archives.size());
        assertEquals("real-skill", archives.get(0).name());
    }

    private static void writeText(ZipOutputStream zos, String name, String content) throws IOException {
        writeBytes(zos, name, content.getBytes(StandardCharsets.UTF_8));
    }

    private static void writeBytes(ZipOutputStream zos, String name, byte[] bytes) throws IOException {
        ZipEntry entry = new ZipEntry(name);
        zos.putNextEntry(entry);
        zos.write(bytes);
        zos.closeEntry();
    }

}
