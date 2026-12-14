package com.jcustom.backend.controller;

import com.jcustom.backend.dto.FolderSummaryDTO;
import com.jcustom.backend.entity.Folder;
import com.jcustom.backend.entity.StudySet;
import com.jcustom.backend.repository.FolderRepository;
import com.jcustom.backend.repository.StudySetRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/folders")
@RequiredArgsConstructor
@CrossOrigin(origins = "*")
@SuppressWarnings("null")
public class FolderController {

    private final FolderRepository folderRepository;
    private final StudySetRepository studySetRepository;

    @GetMapping
    public ResponseEntity<List<FolderSummaryDTO>> getAllFolders() {
        return ResponseEntity.ok(folderRepository.findAllSummary());
    }

    @PostMapping
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> createFolder(@RequestBody Map<String, String> body) {
        String name = body.get("name") != null ? body.get("name").trim() : "";
        if (name.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Folder name is required"));
        }
        String level = body.get("level") != null && !body.get("level").isBlank()
                ? body.get("level").trim().toUpperCase()
                : null;
        String description = body.get("description");

        Folder folder = Folder.builder()
                .name(name)
                .level(level)
                .description(description)
                .build();

        return ResponseEntity.ok(folderRepository.save(folder));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> updateFolder(@PathVariable Long id, @RequestBody Map<String, String> body) {
        return folderRepository.findById(id).map(existing -> {
            String newName = body.get("name");
            if (newName != null && !newName.isBlank()) {
                existing.setName(newName.trim());
            }
            if (body.containsKey("level")) {
                String lvl = body.get("level");
                existing.setLevel(lvl != null && !lvl.isBlank() ? lvl.trim().toUpperCase() : null);
            }
            if (body.containsKey("description")) {
                existing.setDescription(body.get("description"));
            }
            return ResponseEntity.ok(folderRepository.save(existing));
        }).orElse(ResponseEntity.notFound().build());
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public ResponseEntity<?> deleteFolder(@PathVariable Long id) {
        if (!folderRepository.existsById(id)) {
            return ResponseEntity.notFound().build();
        }
        // Detach study sets without deleting the lessons themselves
        List<StudySet> setsInFolder = studySetRepository.findByFolderId(id);
        for (StudySet set : setsInFolder) {
            set.setFolder(null);
        }
        studySetRepository.saveAll(setsInFolder);
        folderRepository.deleteById(id);
        return ResponseEntity.ok(Map.of("message", "Folder deleted successfully"));
    }

    @PutMapping("/{id}/study-sets")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public ResponseEntity<?> assignStudySetsToFolder(
            @PathVariable Long id,
            @RequestBody Map<String, List<Long>> body) {
        Folder folder = folderRepository.findById(id).orElse(null);
        if (folder == null) {
            return ResponseEntity.notFound().build();
        }
        List<Long> studySetIds = body.get("studySetIds");
        if (studySetIds == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "studySetIds is required"));
        }

        List<StudySet> sets = studySetRepository.findAllById(studySetIds);
        for (StudySet set : sets) {
            set.setFolder(folder);
        }
        studySetRepository.saveAll(sets);
        return ResponseEntity.ok(Map.of("updatedCount", sets.size()));
    }

    @DeleteMapping("/{id}/study-sets/{studySetId}")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public ResponseEntity<?> removeStudySetFromFolder(
            @PathVariable Long id,
            @PathVariable Long studySetId) {
        StudySet set = studySetRepository.findById(studySetId).orElse(null);
        if (set == null) {
            return ResponseEntity.notFound().build();
        }
        if (set.getFolder() != null && set.getFolder().getId().equals(id)) {
            set.setFolder(null);
            studySetRepository.save(set);
        }
        return ResponseEntity.ok(Map.of("message", "Removed study set from folder"));
    }
}
