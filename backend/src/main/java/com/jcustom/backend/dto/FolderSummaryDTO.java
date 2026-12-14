package com.jcustom.backend.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class FolderSummaryDTO {
    private Long id;
    private String name;
    private String level;
    private String description;
    private Long studySetCount;

    public FolderSummaryDTO(Long id, String name, String level, String description, long studySetCount) {
        this.id = id;
        this.name = name;
        this.level = level;
        this.description = description;
        this.studySetCount = studySetCount;
    }
}
