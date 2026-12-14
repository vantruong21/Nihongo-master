package com.jcustom.backend.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class StudySetSummaryDTO {
    private Long id;
    private String title;
    private String description;
    private Integer cardCount;
    private Long folderId;
    private String folderName;
    private String folderLevel;

    // Custom constructor to match JPQL SELECT new expression safely
    public StudySetSummaryDTO(Long id, String title, String description, int cardCount,
                              Long folderId, String folderName, String folderLevel) {
        this.id = id;
        this.title = title;
        this.description = description;
        this.cardCount = cardCount;
        this.folderId = folderId;
        this.folderName = folderName;
        this.folderLevel = folderLevel;
    }
}
