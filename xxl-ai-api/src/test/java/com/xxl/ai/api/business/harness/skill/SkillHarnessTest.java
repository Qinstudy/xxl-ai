package com.xxl.ai.api.business.harness.skill;

import com.xxl.ai.api.business.agent.model.entity.Agent;
import com.xxl.ai.api.business.harness.runtime.RuntimePathTool;
import com.xxl.ai.api.business.skill.mapper.SkillFileMapper;
import com.xxl.ai.api.business.skill.mapper.SkillMapper;
import com.xxl.ai.api.business.skill.model.entity.Skill;
import com.xxl.ai.api.business.skill.model.entity.SkillFile;
import com.xxl.ai.api.business.skill.service.SkillService;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Date;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Harness 技能层（SkillPathTool / SkillSyncTool / SkillToolFactory）单元测试
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class SkillHarnessTest {

    @TempDir
    Path tempDir;

    @Mock
    private SkillMapper skillMapper;
    @Mock
    private SkillFileMapper skillFileMapper;
    @Mock
    private SkillService skillService;

    private SkillPathTool pathTool;
    private SkillSyncTool syncTool;
    private SkillToolFactory toolFactory;

    @BeforeEach
    void setUp() {
        RuntimePathTool runtimePathTool = new RuntimePathTool();
        TestReflectSupport.setField(runtimePathTool, "runtimeRoot", tempDir.toString());

        pathTool = new SkillPathTool();
        TestReflectSupport.setField(pathTool, "runtimePathTool", runtimePathTool);

        syncTool = new SkillSyncTool();
        TestReflectSupport.setField(syncTool, "skillMapper", skillMapper);
        TestReflectSupport.setField(syncTool, "skillFileMapper", skillFileMapper);
        TestReflectSupport.setField(syncTool, "skillPathTool", pathTool);

        toolFactory = new SkillToolFactory();
        TestReflectSupport.setField(toolFactory, "skillService", skillService);
        TestReflectSupport.setField(toolFactory, "skillSyncTool", syncTool);
        TestReflectSupport.setField(toolFactory, "skillPathTool", pathTool);
    }

    /* SkillPathTool：校验 5 个技能目录路径契约 */
    @Test
    void skillPathToolBuildsExpectedPaths() {
        assertTrue(pathTool.skillsRoot(1L).endsWith(Path.of("space_1", "skills")));
        assertTrue(pathTool.skillDir(1L, 10L).endsWith(Path.of("skill_10")));
        assertTrue(pathTool.skillLock(1L, 10L).endsWith(Path.of(".locks", "skill_10.lock")));
        assertTrue(pathTool.skillTmpDir(1L, 10L).endsWith(Path.of("tmp", "skills", "10")));
        assertTrue(pathTool.skillUploadDir(1L).endsWith(Path.of("tmp", "skills", "upload")));
    }

    /* SkillSyncTool：300s 常量、指纹幂等跳过、更新重物化、evict 清理与 sanitize */
    @Test
    void skillSyncToolMaterializesSkipsSameFingerprintUpdatesAndEvicts() throws IOException {
        assertEquals(300L, (long) TestReflectSupport.staticField(SkillSyncTool.class, "SYNC_INTERVAL_SECONDS"));

        Skill skill = new Skill();
        skill.setId(10L);
        skill.setSpaceId(1L);
        skill.setStatus(0);
        skill.setUpdateTime(new Date(1000L));

        SkillFile main = new SkillFile();
        main.setId(1L);
        main.setParentId(0L);
        main.setName("SKILL.md");
        main.setType(1);
        main.setContent("---\nname: demo\ndescription: demo skill\n---\nbody");

        SkillFile dir = new SkillFile();
        dir.setId(2L);
        dir.setParentId(0L);
        dir.setName("scripts");
        dir.setType(0);

        when(skillFileMapper.listBySkill(10L)).thenReturn(List.of(main, dir));

        Skill crossSpace = new Skill();
        crossSpace.setId(20L);
        crossSpace.setSpaceId(2L);
        crossSpace.setStatus(0);

        syncTool.sync(1L, List.of(skill, crossSpace));
        Path skillDir = pathTool.skillDir(1L, 10L);
        assertTrue(Files.exists(skillDir.resolve("SKILL.md")));
        assertTrue(Files.isDirectory(skillDir.resolve("scripts")));
        assertTrue(Files.exists(skillDir.resolve(".fingerprint")));
        assertFalse(Files.exists(pathTool.skillDir(1L, 20L)));

        // 指纹未变更跳过重建（不再读取 skillFileMapper）
        clearInvocations(skillFileMapper);
        syncTool.sync(1L, List.of(skill));
        verify(skillFileMapper, never()).listBySkill(10L);

        // updateTime 变更触发重新物化（通过 syncAll 同步调用，不启动守护线程）
        skill.setUpdateTime(new Date(2000L));
        when(skillMapper.listByIds(List.of(10L))).thenReturn(List.of(skill));
        when(skillFileMapper.listBySkill(10L)).thenReturn(List.of(main));
        TestReflectSupport.invoke(syncTool, "syncAll");
        verify(skillFileMapper).listBySkill(10L);

        // evict 清理目录
        syncTool.evict(1L, 10L);
        assertFalse(Files.exists(skillDir));

        assertEquals("_", TestReflectSupport.invoke(syncTool, "sanitize", ""));
        assertEquals("a_b__c", TestReflectSupport.invoke(syncTool, "sanitize", "a/b\\..c"));
    }

    /* SkillToolFactory：空/跨空间返回 EMPTY；合法 YAML frontmatter 成功构建 SkillsTool；非法内容兜底 EMPTY */
    @Test
    void skillToolFactoryBuildsValidToolAndHandlesEmptyOrInvalid() throws IOException {
        Agent emptyAgent = new Agent();
        emptyAgent.setSpaceId(1L);
        assertNull(toolFactory.build(emptyAgent).tool());

        Agent agent = new Agent();
        agent.setSpaceId(1L);
        agent.setSkillIds("10");

        Skill valid = new Skill();
        valid.setId(10L);
        valid.setSpaceId(1L);
        valid.setStatus(0);
        valid.setUpdateTime(new Date(1000L));
        when(skillService.listByIds(List.of(10L))).thenReturn(List.of(valid));

        SkillFile main = new SkillFile();
        main.setId(1L);
        main.setParentId(0L);
        main.setName("SKILL.md");
        main.setType(1);
        main.setContent("---\nname: demo-skill\ndescription: valid demo skill\n---\nhello");
        when(skillFileMapper.listBySkill(10L)).thenReturn(List.of(main));

        SkillToolFactory.SkillToolSet set = toolFactory.build(agent);
        assertNotNull(set.tool());
        assertEquals(1, set.directories().size());

        // 非法 frontmatter 时 SkillsTool 抛异常并兜底返回 EMPTY
        Skill invalid = new Skill();
        invalid.setId(11L);
        invalid.setSpaceId(1L);
        invalid.setStatus(0);
        invalid.setUpdateTime(new Date(1000L));
        Agent badAgent = new Agent();
        badAgent.setSpaceId(1L);
        badAgent.setSkillIds("11");
        when(skillService.listByIds(List.of(11L))).thenReturn(List.of(invalid));
        Path badDir = pathTool.skillDir(1L, 11L);
        Files.createDirectories(badDir);
        Files.writeString(badDir.resolve("SKILL.md"), "no frontmatter", StandardCharsets.UTF_8);
        Files.writeString(badDir.resolve(".fingerprint"), "11:1000", StandardCharsets.UTF_8);

        assertNull(toolFactory.build(badAgent).tool());
    }

}
