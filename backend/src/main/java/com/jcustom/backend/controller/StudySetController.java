package com.jcustom.backend.controller;

import com.jcustom.backend.dto.ImportRequest;
import com.jcustom.backend.entity.Folder;
import com.jcustom.backend.entity.Question;
import com.jcustom.backend.entity.StudySet;
import com.jcustom.backend.service.StudySetService;
import com.jcustom.backend.repository.FolderRepository;
import com.jcustom.backend.repository.QuestionRepository;
import com.jcustom.backend.repository.StudySetRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/study-sets")
@RequiredArgsConstructor
@CrossOrigin(origins = "*") // Cho phép Frontend truy cập trong giai đoạn phát triển
@SuppressWarnings("null")
public class StudySetController {

    private final StudySetService studySetService;
    private final StudySetRepository studySetRepository;
    private final QuestionRepository questionRepository;
    private final FolderRepository folderRepository;

    @PostMapping("/import")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<StudySet> importStudySet(@RequestBody ImportRequest request) {
        System.out.println("Received import request for: " + request.getTitle());
        System.out.println("Number of cards: " + (request.getCards() != null ? request.getCards().size() : 0));
        try {
            StudySet saved = studySetService.importStudySet(request);
            System.out.println("Successfully saved StudySet with ID: " + saved.getId());
            return ResponseEntity.ok(saved);
        } catch (Exception e) {
            System.err.println("Error during import: " + e.getMessage());
            e.printStackTrace();
            throw e;
        }
    }

    @GetMapping
    public ResponseEntity<List<com.jcustom.backend.dto.StudySetSummaryDTO>> getAllStudySets() {
        return ResponseEntity.ok(studySetRepository.findAllSummary());
    }

    // Returns all KANJI-type cards in a single DB query for the Kanji Explorer page
    @GetMapping("/kanji-cards")
    public ResponseEntity<List<Question>> getAllKanjiCards() {
        return ResponseEntity.ok(questionRepository.findAllByTypeOrderById(Question.QuestionType.KANJI));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAnyRole('ADMIN', 'USER', 'GUEST')")
    @Transactional(readOnly = true)
    public ResponseEntity<StudySet> getStudySetById(@PathVariable Long id) {
        if (id == null) {
            return ResponseEntity.badRequest().build();
        }
        return studySetRepository.findById(id)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public ResponseEntity<?> updateStudySet(@PathVariable Long id, @RequestBody java.util.Map<String, Object> body) {
        if (id == null) {
            return ResponseEntity.badRequest().build();
        }
        return studySetRepository.findById(id).map(existing -> {
            Object titleObj = body.get("title");
            Object descObj = body.get("description");
            if (titleObj instanceof String newTitle && !newTitle.isBlank()) {
                existing.setTitle(newTitle);
            }
            if (descObj instanceof String newDescription) {
                existing.setDescription(newDescription);
            }
            if (body.containsKey("folderId")) {
                Object folderObj = body.get("folderId");
                if (folderObj == null || folderObj.toString().isBlank()) {
                    existing.setFolder(null);
                } else {
                    Long folderId = Long.valueOf(folderObj.toString());
                    Folder folder = folderRepository.findById(folderId).orElse(null);
                    existing.setFolder(folder);
                }
            }
            StudySet updated = studySetRepository.save(existing);
            return ResponseEntity.ok(updated);
        }).orElse(ResponseEntity.notFound().build());
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> deleteStudySet(@PathVariable Long id) {
        if (id == null) {
            return ResponseEntity.badRequest().build();
        }
        if (!studySetRepository.existsById(id)) {
            return ResponseEntity.notFound().build();
        }
        try {
            studySetService.deleteStudySet(id);
            return ResponseEntity.ok().body(java.util.Map.of("message", "Study set deleted successfully"));
        } catch (Exception e) {
            System.err.println("Error deleting study set: " + e.getMessage());
            e.printStackTrace();
            return ResponseEntity.internalServerError().body(java.util.Map.of("error", "Failed to delete study set"));
        }
    }
}
