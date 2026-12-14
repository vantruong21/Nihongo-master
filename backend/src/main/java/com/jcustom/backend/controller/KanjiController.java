package com.jcustom.backend.controller;

import com.jcustom.backend.service.KanjiLookupService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/kanji")
@RequiredArgsConstructor
@CrossOrigin(origins = "*")
public class KanjiController {

    private final KanjiLookupService kanjiLookupService;

    @PostMapping("/lookup")
    public ResponseEntity<?> lookupPost(@RequestBody Map<String, String> body) {
        return performLookup(body != null ? body.get("query") : null);
    }

    @GetMapping("/lookup")
    public ResponseEntity<?> lookupGet(@RequestParam("q") String query) {
        return performLookup(query);
    }

    private ResponseEntity<?> performLookup(String query) {
        if (query == null || query.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Query is required"));
        }
        try {
            return ResponseEntity.ok(kanjiLookupService.lookup(query));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(502).body(Map.of("error", "Instant LLM lookup unavailable right now"));
        }
    }
}
