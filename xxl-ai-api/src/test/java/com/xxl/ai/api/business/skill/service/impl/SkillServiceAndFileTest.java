package com.xxl.ai.api.business.skill.service.impl;

import com.xxl.ai.api.business.harness.skill.SkillPathTool;
import com.xxl.ai.api.business.harness.skill.SkillSyncTool;
import com.xxl.ai.api.business.skill.controller.SkillController;
import com.xxl.ai.api.business.skill.mapper.SkillFileMapper;
import com.xxl.ai.api.business.skill.mapper.SkillMapper;
import com.xxl.ai.api.business.skill.model.adaptor.SkillFileAdaptor;
import com.xxl.ai.api.business.skill.model.dto.SkillDTO;
import com.xxl.ai.api.business.skill.model.dto.SkillFileDTO;
import com.xxl.ai.api.business.skill.model.entity.Skill;
import com.xxl.ai.api.business.skill.model.entity.SkillFile;
import com.xxl.ai.api.business.space.model.SpaceContext;
import com.xxl.ai.api.business.space.service.SpaceService;
import com.xxl.ai.api.testsupport.ExpectedDefect;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import com.xxl.tool.response.Response;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * SkillServiceImpl / SkillFileServiceImpl / SkillController 单元测试（含 ARCH-C01 / DEFECT-C16 锁定）
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class SkillServiceAndFileTest {

    @TempDir
    Path tempDir;

    @Mock
    private SkillMapper skillMapper;
    @Mock
    private SkillFileMapper skillFileMapper;
    @Mock
    private SkillSyncTool skillSyncTool;
    @Mock
    private SkillPathTool skillPathTool;
    @Mock
    private SpaceService spaceService;

    private SkillServiceImpl skillService;
    private SkillFileServiceImpl skillFileService;
    private MockMvc skillMvc;

    @BeforeEach
    void setUp() {
        skillService = new SkillServiceImpl();
        TestReflectSupport.setField(skillService, "skillMapper", skillMapper);
        TestReflectSupport.setField(skillService, "skillFileMapper", skillFileMapper);
        TestReflectSupport.setField(skillService, "skillSyncTool", skillSyncTool);
        TestReflectSupport.setField(skillService, "skillPathTool", skillPathTool);

        skillFileService = new SkillFileServiceImpl();
        TestReflectSupport.setField(skillFileService, "skillMapper", skillMapper);
        TestReflectSupport.setField(skillFileService, "skillFileMapper", skillFileMapper);

        SkillController controller = new SkillController();
        TestReflectSupport.setField(controller, "skillService", skillService);
        TestReflectSupport.setField(controller, "spaceService", spaceService);
        skillMvc = MockMvcBuilders.standaloneSetup(controller).build();
    }

    /* SkillServiceImpl：20MB 常量、insert 播种 3 锁定节点、upload 拒绝非 zip 与包内/空间同名冲突 */
    @Test
    void skillInsertAndUploadWorkAndRejectInvalidArchives() throws IOException {
        assertEquals(20 * 1024 * 1024L, (long) TestReflectSupport.staticField(SkillServiceImpl.class, "UPLOAD_MAX_SIZE"));

        SkillDTO dto = new SkillDTO();
        dto.setName("demo-skill");
        when(skillMapper.countByName(1L, "demo-skill", 0L)).thenReturn(0);
        when(skillMapper.insert(any())).thenAnswer(inv -> {
            Skill s = inv.getArgument(0);
            s.setId(5L);
            return 1;
        });
        assertTrue(skillService.insert(1L, dto).isSuccess());
        // 播种 SKILL.md + scripts + reference
        verify(skillFileMapper, times(3)).insert(any());

        MockMultipartFile notZip = new MockMultipartFile("file", "bad.txt", "text/plain", "hi".getBytes(StandardCharsets.UTF_8));
        assertFalse(skillService.upload(1L, notZip).isSuccess());

        when(skillPathTool.skillUploadDir(1L)).thenReturn(tempDir.resolve("upload"));
        byte[] dupZipBytes = buildZip(
                "a/SKILL.md", "---\nname: Same-Name\n---\nbody",
                "b/SKILL.md", "---\nname: same-name\n---\nbody"
        );
        MockMultipartFile dupZip = new MockMultipartFile("file", "dup.zip", "application/zip", dupZipBytes);
        assertTrue(skillService.upload(1L, dupZip).getMsg().contains("同名"));

        byte[] okZipBytes = buildZip("SKILL.md", "---\nname: zip-ok\n---\nbody");
        MockMultipartFile okZip = new MockMultipartFile("file", "ok.zip", "application/zip", okZipBytes);
        when(skillMapper.countByName(1L, "zip-ok", 0L)).thenReturn(1);
        assertTrue(skillService.upload(1L, okZip).getMsg().contains("已存在"));

        when(skillMapper.countByName(1L, "zip-ok", 0L)).thenReturn(0);
        assertTrue(skillService.upload(1L, okZip).isSuccess());
    }

    /* SkillFileServiceImpl & SkillFileAdaptor：文件树构建、禁改 locked、移动防成环与 BFS 删除 */
    @Test
    void skillFileTreeCrudLockAndCycleGuardsWork() {
        SkillFile root = buildNode(1L, 10L, 0L, "scripts", 0, 1);
        SkillFile orphan = buildNode(2L, 10L, 999L, "orphan.txt", 1, 0);
        orphan.setContent("secret");
        List<SkillFileDTO> tree = SkillFileAdaptor.buildTree(List.of(root, orphan));
        assertEquals(2, tree.size());

        Skill skill = new Skill();
        skill.setId(10L);
        skill.setSpaceId(1L);
        when(skillMapper.load(10L)).thenReturn(skill);
        when(skillFileMapper.listBySkill(10L)).thenReturn(List.of(root, orphan));
        Response<List<SkillFileDTO>> treeResp = skillFileService.tree(1L, 10L);
        assertTrue(treeResp.isSuccess());
        // tree 响应必须清空 content
        assertTrue(treeResp.getData().stream().allMatch(n -> n.getContent() == null));

        // 锁定项禁止重命名与删除
        when(skillFileMapper.load(1L)).thenReturn(root);
        SkillFileDTO renameLocked = new SkillFileDTO();
        renameLocked.setId(1L);
        renameLocked.setName("new");
        assertFalse(skillFileService.rename(1L, renameLocked).isSuccess());
        assertFalse(skillFileService.delete(1L, 1L).isSuccess());

        // 普通目录移动到后代节点拦截
        SkillFile folder = buildNode(3L, 10L, 0L, "dir", 0, 0);
        SkillFile childDir = buildNode(4L, 10L, 3L, "sub", 0, 0);
        when(skillFileMapper.load(3L)).thenReturn(folder);
        when(skillFileMapper.load(4L)).thenReturn(childDir);
        when(skillFileMapper.listBySkill(10L)).thenReturn(List.of(folder, childDir));
        SkillFileDTO moveDto = new SkillFileDTO();
        moveDto.setId(3L);
        moveDto.setParentId(4L);
        assertFalse(skillFileService.move(1L, moveDto).isSuccess());

        // 新建文件默认 md 模板 & saveContent 禁目录
        SkillFileDTO mdDto = new SkillFileDTO();
        mdDto.setSkillId(10L);
        mdDto.setParentId(0L);
        mdDto.setName("note.md");
        when(skillFileMapper.countByName(10L, 0L, "note.md", 0L)).thenReturn(0);
        when(skillFileMapper.insert(any())).thenReturn(1);
        assertTrue(skillFileService.insertFile(1L, mdDto).isSuccess());
        verify(skillMapper).touch(10L);

        SkillFileDTO saveDir = new SkillFileDTO();
        saveDir.setId(3L);
        saveDir.setContent("x");
        assertFalse(skillFileService.saveContent(1L, saveDir).isSuccess());

        // BFS 删除非锁定目录及其子项
        SkillFile childFile = buildNode(5L, 10L, 4L, "a.txt", 1, 0);
        when(skillFileMapper.listBySkill(10L)).thenReturn(List.of(folder, childDir, childFile));
        when(skillFileMapper.deleteByIds(any())).thenReturn(3);
        assertTrue(skillFileService.delete(1L, 3L).isSuccess());
    }

    /* ARCH-C01：SkillController#delete / update 跨空间越权 */
    @Test
    @ExpectedDefect(value = "ARCH-C01",
            reason = "SkillController#delete 与 update 未将 spaceId 传入 Service，可跨空间删改技能")
    void skillDeleteShouldRejectCrossSpace() throws Exception {
        SpaceContext ctx = new SpaceContext();
        ctx.setUserId(10);
        ctx.setSpaceId(1L);
        when(spaceService.checkSpace(any(), eq(1))).thenReturn(Response.ofSuccess(ctx));

        Skill other = new Skill();
        other.setId(200L);
        other.setSpaceId(2L);
        when(skillMapper.listByIds(List.of(200L))).thenReturn(List.of(other));
        when(skillMapper.deleteByIds(List.of(200L))).thenReturn(1);

        MvcResult res = skillMvc.perform(post("/skill/delete")
                        .header("xxl-space-id", "1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("[200]"))
                .andExpect(status().isOk())
                .andReturn();
        assertFalse(res.getResponse().getContentAsString().contains("\"code\":200"));
    }

    /* DEFECT-C16：SkillFileServiceImpl#rename/move/saveContent 未判 dto == null，空请求体抛 NPE */
    @Test
    @ExpectedDefect(value = "DEFECT-C16",
            reason = "SkillFileController 标注 required=false，但 SkillFileServiceImpl#rename/move/saveContent 未判空直接 dto.getId()")
    void skillFileWriteMethodsShouldReturnFailOnNullDto() {
        Response<String> r = assertDoesNotThrow(() -> skillFileService.rename(1L, null), "空 DTO 不应抛 NPE");
        assertFalse(r.isSuccess());
    }

    private static SkillFile buildNode(long id, long skillId, long parentId, String name, int type, int locked) {
        SkillFile f = new SkillFile();
        f.setId(id);
        f.setSkillId(skillId);
        f.setParentId(parentId);
        f.setName(name);
        f.setType(type);
        f.setLocked(locked);
        f.setAddTime(new java.util.Date());
        f.setUpdateTime(new java.util.Date());
        return f;
    }

    private static byte[] buildZip(String... pairs) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(baos, StandardCharsets.UTF_8)) {
            for (int i = 0; i < pairs.length; i += 2) {
                zos.putNextEntry(new ZipEntry(pairs[i]));
                zos.write(pairs[i + 1].getBytes(StandardCharsets.UTF_8));
                zos.closeEntry();
            }
        }
        return baos.toByteArray();
    }

}
