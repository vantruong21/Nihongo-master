package com.jcustom.backend;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jcustom.backend.config.JwtAuthFilter;
import com.jcustom.backend.config.JwtUtil;
import com.jcustom.backend.config.SecurityConfig;
import com.jcustom.backend.controller.AuthController;
import com.jcustom.backend.controller.FolderController;
import com.jcustom.backend.controller.KanjiController;
import com.jcustom.backend.controller.QuizController;
import com.jcustom.backend.controller.StudySetController;
import com.jcustom.backend.dto.AuthRequest;
import com.jcustom.backend.entity.Folder;
import com.jcustom.backend.entity.QuizSession;
import com.jcustom.backend.entity.StudySet;
import com.jcustom.backend.entity.User;
import com.jcustom.backend.repository.FolderRepository;
import com.jcustom.backend.repository.QuestionRepository;
import com.jcustom.backend.repository.QuizDetailRepository;
import com.jcustom.backend.repository.QuizSessionRepository;
import com.jcustom.backend.repository.StudySetRepository;
import com.jcustom.backend.repository.UserRepository;
import com.jcustom.backend.service.KanjiLookupService;
import com.jcustom.backend.service.QuizService;
import com.jcustom.backend.service.StudySetService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(controllers = {
        AuthController.class,
        StudySetController.class,
        QuizController.class,
        FolderController.class,
        KanjiController.class
})
@Import({SecurityConfig.class, JwtAuthFilter.class, JwtUtil.class})
@TestPropertySource(properties = {
        "jwt.secret=JCustomDeck2026SecretKeyForJWTTokenGenerationMustBeLongEnough256Bits!!",
        "jwt.expiration=86400000",
        "app.cors.allowed-origins=http://localhost:5173"
})
@SuppressWarnings("null")
class AuthAndRbacTests {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JwtUtil jwtUtil;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @MockBean
    private UserRepository userRepository;

    @MockBean
    private StudySetRepository studySetRepository;

    @MockBean
    private FolderRepository folderRepository;

    @MockBean
    private QuestionRepository questionRepository;

    @MockBean
    private StudySetService studySetService;

    @MockBean
    private QuizService quizService;

    @MockBean
    private KanjiLookupService kanjiLookupService;

    @MockBean
    private QuizSessionRepository quizSessionRepository;

    @MockBean
    private QuizDetailRepository quizDetailRepository;

    private String userToken;
    private String adminToken;

    @BeforeEach
    void setUp() {
        User regularUser = User.builder()
                .id(1L)
                .username("student")
                .password(passwordEncoder.encode("pass123"))
                .email("student@example.com")
                .role("USER")
                .build();

        User adminUser = User.builder()
                .id(2L)
                .username("admin")
                .password(passwordEncoder.encode("admin123"))
                .email("admin@example.com")
                .role("ADMIN")
                .build();

        when(userRepository.findByUsername("student")).thenReturn(Optional.of(regularUser));
        when(userRepository.findByUsername("admin")).thenReturn(Optional.of(adminUser));

        userToken = jwtUtil.generateToken("student", "USER");
        adminToken = jwtUtil.generateToken("admin", "ADMIN");
    }

    @Test
    void firstRegisteredUserReceivesUserRoleNotAdmin() throws Exception {
        when(userRepository.count()).thenReturn(0L);
        when(userRepository.existsByUsername("firstuser")).thenReturn(false);
        when(userRepository.existsByEmail("first@example.com")).thenReturn(false);
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        AuthRequest request = new AuthRequest();
        request.setUsername("firstuser");
        request.setEmail("first@example.com");
        request.setPassword("secret");

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("firstuser"))
                .andExpect(jsonPath("$.role").value("USER"));
    }

    @Test
    void publicEndpointsAreAccessibleWithoutLogin() throws Exception {
        when(studySetRepository.findAllSummary()).thenReturn(List.of());
        when(folderRepository.findAllSummary()).thenReturn(List.of());
        when(questionRepository.findAllByTypeOrderById(any())).thenReturn(List.of());
        when(quizSessionRepository.getStatsSummary()).thenReturn(List.of());
        when(quizSessionRepository.findRecentStartTimes(any())).thenReturn(List.of());
        when(kanjiLookupService.lookup("食")).thenReturn(Map.of(
                "kanji", "食",
                "hanViet", "THỰC",
                "meaningVi", "ăn"
        ));

        mockMvc.perform(get("/api/study-sets")).andExpect(status().isOk());
        mockMvc.perform(get("/api/folders")).andExpect(status().isOk());
        mockMvc.perform(get("/api/study-sets/kanji-cards")).andExpect(status().isOk());
        mockMvc.perform(get("/api/quiz/stats")).andExpect(status().isOk());
        mockMvc.perform(post("/api/kanji/lookup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"query\":\"食\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.kanji").value("食"))
                .andExpect(jsonPath("$.hanViet").value("THỰC"));
    }

    @Test
    void studyModeEndpointsRequireAuthentication() throws Exception {
        mockMvc.perform(get("/api/study-sets/1")).andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/quiz/session")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void regularUserCanStudyButCannotPerformAdminActions() throws Exception {
        StudySet set = StudySet.builder().id(1L).title("N5").description("Desc").questions(List.of()).build();
        when(studySetRepository.findById(1L)).thenReturn(Optional.of(set));
        when(quizService.saveSession(any(QuizSession.class))).thenAnswer(inv -> inv.getArgument(0));

        // Allowed for USER
        mockMvc.perform(get("/api/study-sets/1")
                        .header("Authorization", "Bearer " + userToken))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/quiz/session")
                        .header("Authorization", "Bearer " + userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mode\":\"TYPING\",\"score\":1,\"totalQuestions\":1}"))
                .andExpect(status().isOk());

        // Forbidden for USER (study sets & folders)
        mockMvc.perform(post("/api/study-sets/import")
                        .header("Authorization", "Bearer " + userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Test\",\"cards\":[]}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(put("/api/study-sets/1")
                        .header("Authorization", "Bearer " + userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Updated\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(delete("/api/study-sets/1")
                        .header("Authorization", "Bearer " + userToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/folders")
                        .header("Authorization", "Bearer " + userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"N5\",\"level\":\"N5\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(put("/api/folders/1/study-sets")
                        .header("Authorization", "Bearer " + userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"studySetIds\":[1]}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(delete("/api/folders/1")
                        .header("Authorization", "Bearer " + userToken))
                .andExpect(status().isForbidden());
    }

    @Test
    void adminCanManageStudySetsAndFolders() throws Exception {
        StudySet set = StudySet.builder().id(1L).title("N5").description("Desc").questions(List.of()).build();
        Folder folder = Folder.builder().id(10L).name("N5").level("N5").build();

        when(studySetService.importStudySet(any())).thenReturn(set);
        when(studySetRepository.findById(1L)).thenReturn(Optional.of(set));
        when(studySetRepository.save(any(StudySet.class))).thenReturn(set);
        when(studySetRepository.existsById(1L)).thenReturn(true);
        when(studySetRepository.findAllById(List.of(1L))).thenReturn(List.of(set));
        when(studySetRepository.findByFolderId(10L)).thenReturn(List.of(set));

        when(folderRepository.save(any(Folder.class))).thenReturn(folder);
        when(folderRepository.findById(10L)).thenReturn(Optional.of(folder));
        when(folderRepository.existsById(10L)).thenReturn(true);

        mockMvc.perform(post("/api/study-sets/import")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"N5\",\"cards\":[]}"))
                .andExpect(status().isOk());

        mockMvc.perform(put("/api/study-sets/1")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Updated\",\"folderId\":10}"))
                .andExpect(status().isOk());

        mockMvc.perform(delete("/api/study-sets/1")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/folders")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"N5\",\"level\":\"N5\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("N5"));

        mockMvc.perform(put("/api/folders/10/study-sets")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"studySetIds\":[1]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.updatedCount").value(1));

        mockMvc.perform(delete("/api/folders/10")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk());
    }
}
