package com.jcustom.backend.repository;

import com.jcustom.backend.dto.FolderSummaryDTO;
import com.jcustom.backend.entity.Folder;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface FolderRepository extends JpaRepository<Folder, Long> {

    @Query("SELECT new com.jcustom.backend.dto.FolderSummaryDTO(" +
           "f.id, f.name, f.level, f.description, COUNT(s.id)) " +
           "FROM Folder f LEFT JOIN StudySet s ON s.folder.id = f.id " +
           "GROUP BY f.id, f.name, f.level, f.description " +
           "ORDER BY f.id ASC")
    List<FolderSummaryDTO> findAllSummary();
}
