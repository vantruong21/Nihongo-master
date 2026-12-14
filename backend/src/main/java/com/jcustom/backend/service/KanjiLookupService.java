package com.jcustom.backend.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.*;

@Service
public class KanjiLookupService {

    private static final int MAX_CACHE_SIZE = 500;

    private static final String SYSTEM_PROMPT =
            "You are an ultra-fast, accurate Japanese-Vietnamese Kanji & vocabulary dictionary API. " +
            "Given any query (Kanji, Japanese word, Kana, Romaji, Vietnamese, or English), return ONLY compact valid JSON with keys: " +
            "kanji (string, primary Kanji or Japanese word), " +
            "hanViet (string, strictly Sino-Vietnamese uppercase e.g. THỰC, THỦY, XUYÊN; empty string if kana-only), " +
            "onyomi (array of Katakana strings), " +
            "kunyomi (array of Hiragana strings), " +
            "meaningVi (string, concise accurate Vietnamese meaning), " +
            "jlpt (string strictly one of: N5, N4, N3, N2, N1), " +
            "strokes (integer), " +
            "mnemonic (string, brief memorization tip in Vietnamese), " +
            "examples (array of 3 objects {word, reading, meaningVi}), " +
            "related (array of up to 4 objects {kanji, hanViet, meaningVi} for matching or related Kanji).";

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;
    private final String apiKey;
    private final String apiUrl;
    private final String primaryModel;
    private final String fallbackModel;

    private final Map<String, Map<String, Object>> cache = Collections.synchronizedMap(
            new LinkedHashMap<>(256, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, Map<String, Object>> eldest) {
                    return size() > MAX_CACHE_SIZE;
                }
            }
    );

    public KanjiLookupService(
            ObjectMapper objectMapper,
            @Value("${groq.api.key:}") String apiKey,
            @Value("${groq.api.url:https://api.groq.com/openai/v1/chat/completions}") String apiUrl,
            @Value("${groq.api.model:qwen/qwen3.8-27b}") String primaryModel,
            @Value("${groq.api.fallback-model:openai/gpt-oss-20b}") String fallbackModel) {
        this.objectMapper = objectMapper;
        this.apiKey = apiKey;
        this.apiUrl = apiUrl;
        this.primaryModel = primaryModel;
        this.fallbackModel = fallbackModel;
        this.httpClient = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_2)
                .connectTimeout(Duration.ofSeconds(8))
                .build();
    }

    public Map<String, Object> lookup(String rawQuery) {
        String query = rawQuery != null ? rawQuery.trim() : "";
        if (query.isEmpty()) {
            throw new IllegalArgumentException("Query must not be empty");
        }
        if (apiKey == null || apiKey.isBlank()) {
            throw new IllegalStateException("Groq API key is not configured");
        }

        String cacheKey = query.toLowerCase(Locale.ROOT);
        Map<String, Object> cachedResult = cache.get(cacheKey);
        if (cachedResult != null) {
            Map<String, Object> response = new LinkedHashMap<>(cachedResult);
            response.put("cached", true);
            response.put("latencyMs", 0L);
            return response;
        }

        long startNs = System.nanoTime();
        Map<String, Object> result = queryWithFallback(query);
        long latencyMs = (System.nanoTime() - startNs) / 1_000_000L;

        cache.put(cacheKey, Collections.unmodifiableMap(new LinkedHashMap<>(result)));

        Map<String, Object> response = new LinkedHashMap<>(result);
        response.put("cached", false);
        response.put("latencyMs", latencyMs);
        return response;
    }

    private Map<String, Object> queryWithFallback(String query) {
        try {
            return callGroq(primaryModel, "none", query);
        } catch (Exception primaryError) {
            if (fallbackModel != null && !fallbackModel.isBlank() && !fallbackModel.equals(primaryModel)) {
                try {
                    return callGroq(fallbackModel, "low", query);
                } catch (Exception fallbackError) {
                    throw new RuntimeException("LLM lookup failed: " + fallbackError.getMessage(), fallbackError);
                }
            }
            throw new RuntimeException("LLM lookup failed: " + primaryError.getMessage(), primaryError);
        }
    }

    private Map<String, Object> callGroq(String model, String reasoningEffort, String query) throws Exception {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("model", model);
        payload.put("temperature", 0);
        payload.put("max_tokens", 500);
        payload.put("response_format", Map.of("type", "json_object"));
        if (reasoningEffort != null && !reasoningEffort.isBlank()) {
            payload.put("reasoning_effort", reasoningEffort);
        }
        payload.put("messages", List.of(
                Map.of("role", "system", "content", SYSTEM_PROMPT),
                Map.of("role", "user", "content", query)
        ));

        String requestBody = objectMapper.writeValueAsString(payload);

        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(apiUrl))
                .timeout(Duration.ofSeconds(12))
                .header("Authorization", "Bearer " + apiKey)
                .header("Content-Type", "application/json")
                .header("User-Agent", "JCustomDeck/1.0")
                .POST(HttpRequest.BodyPublishers.ofString(requestBody))
                .build();

        HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() < 200 || response.statusCode() >= 300) {
            throw new RuntimeException("HTTP " + response.statusCode() + ": " + response.body());
        }

        JsonNode root = objectMapper.readTree(response.body());
        String content = root.path("choices").path(0).path("message").path("content").asText("");
        if (content.isBlank()) {
            throw new RuntimeException("Empty response from LLM");
        }

        Map<String, Object> parsed = objectMapper.readValue(content, new TypeReference<>() {});
        return normalizeResponse(parsed);
    }

    private Map<String, Object> normalizeResponse(Map<String, Object> data) {
        if (data == null) return Map.of();
        Map<String, Object> normalized = new LinkedHashMap<>(data);
        Object jlptObj = normalized.get("jlpt");
        if (jlptObj != null) {
            String raw = jlptObj.toString().trim().toUpperCase(Locale.ROOT);
            if (raw.matches("[1-5]")) {
                normalized.put("jlpt", "N" + raw);
            } else if (!raw.isEmpty()) {
                normalized.put("jlpt", raw);
            }
        }
        return normalized;
    }
}
