package com.fvdc.mobile.data

import java.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException

class FvdcApi(
    private val config: ClientConfig,
    private val auth: AuthRepository,
    private val http: OkHttpClient = OkHttpClient(),
) {
    suspend fun projects(): List<Project> = withContext(Dispatchers.IO) {
        val array = getData("/projects") as? JSONArray ?: JSONArray()
        (0 until array.length()).map { index ->
            val item = array.getJSONObject(index)
            Project(item.optString("id"), item.optString("name"), item.optString("description"), item.optString("status"))
        }
    }

    suspend fun createProject(name: String, description: String): Project = withContext(Dispatchers.IO) {
        val item = postData("/projects", JSONObject().put("name", name).put("description", description)) as JSONObject
        Project(item.optString("id"), item.optString("name"), item.optString("description"), item.optString("status"))
    }

    suspend fun workflows(): List<WorkflowRun> = withContext(Dispatchers.IO) {
        val array = getData("/workflows") as? JSONArray ?: JSONArray()
        (0 until array.length()).map { index ->
            val item = array.getJSONObject(index)
            WorkflowRun(item.optString("id"), item.optString("project_id"), item.optString("status"), item.optString("correlation_id"))
        }
    }

    suspend fun workflowProgress(runId: String): WorkflowProgress = withContext(Dispatchers.IO) {
        val root = getData("/workflow-runs/$runId/status") as? JSONObject
            ?: throw IOException("La API devolvió un estado de producción inválido.")
        val run = root.optJSONObject("run")
            ?: throw IOException("No se encontró la ejecución de FVDC.")
        val taskArray = root.optJSONArray("tasks") ?: JSONArray()
        val tasks = (0 until taskArray.length()).map { index ->
            val item = taskArray.getJSONObject(index)
            WorkflowTaskProgress(
                taskType = item.optString("task_type"),
                position = item.optInt("position"),
                status = item.optString("status"),
                attemptCount = item.optInt("attempt_count"),
                maxAttempts = item.optInt("max_attempts"),
                lastError = item.optString("last_error").takeIf { value -> value.isNotBlank() && value != "null" },
            )
        }
        WorkflowProgress(
            runId = run.optString("id"),
            status = run.optString("status"),
            tasks = tasks,
        )
    }

    suspend fun scriptOutput(runId: String): ScriptOutput? = withContext(Dispatchers.IO) {
        val item = getData("/workflow-runs/$runId/script") as? JSONObject ?: return@withContext null
        if (item.isNull("id")) return@withContext null
        ScriptOutput(
            item.optString("id"),
            item.optString("content"),
            item.optString("content_version"),
            item.optString("provider"),
            item.optString("model"),
        )
    }

    suspend fun voiceOutput(runId: String): VoiceOutput? = withContext(Dispatchers.IO) {
        val item = getData("/workflow-runs/$runId/voice") as? JSONObject
            ?: return@withContext null
        if (item.isNull("id")) return@withContext null

        val encodedAudio = item.optString("audio_base64")
        if (encodedAudio.isBlank()) throw IOException("La narración guardada no contiene audio.")
        val audioBytes = try {
            Base64.getDecoder().decode(encodedAudio)
        } catch (_: IllegalArgumentException) {
            throw IOException("La narración recibida no tiene un formato válido.")
        }
        val isWave = audioBytes.size >= 44 &&
            audioBytes.size <= 8 * 1024 * 1024 &&
            String(audioBytes, 0, 4, Charsets.US_ASCII) == "RIFF" &&
            String(audioBytes, 8, 4, Charsets.US_ASCII) == "WAVE"
        if (!isWave) throw IOException("El archivo de narración WAV no es válido.")

        VoiceOutput(
            id = item.optString("id"),
            runId = item.optString("run_id"),
            sourceScriptVersion = item.optString("source_script_version"),
            contentType = item.optString("content_type", "audio/wav"),
            fileName = item.optString("file_name", "fvdc-narracion.wav"),
            durationSeconds = item.optDouble("duration_seconds", 0.0),
            audioBytes = audioBytes,
        )
    }

    suspend fun visualOutputs(runId: String): List<VisualOutput> = withContext(Dispatchers.IO) {
        val array = getData("/workflow-runs/$runId/visuals") as? JSONArray ?: JSONArray()
        (0 until array.length()).map { index ->
            val item = array.getJSONObject(index)
            val sceneNumber = item.optInt("scene_number")
            if (sceneNumber !in 1..8) throw IOException("La referencia de escena visual no es válida.")
            val imageBytes = getBytes("/workflow-runs/$runId/visuals/$sceneNumber/image")
            val pngSignature = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
            if (imageBytes.size < 24 || imageBytes.size > 5 * 1024 * 1024 ||
                !imageBytes.copyOfRange(0, 8).contentEquals(pngSignature)) {
                throw IOException("La imagen de escena recibida no es válida.")
            }
            VisualOutput(
                id = item.optString("id"),
                runId = item.optString("run_id", runId),
                sourceScriptVersion = item.optString("source_script_version"),
                sceneNumber = sceneNumber,
                heading = item.optString("heading"),
                contentType = item.optString("content_type", "image/png"),
                fileName = item.optString("file_name", "fvdc-escena-$sceneNumber.png"),
                fileSizeBytes = item.optInt("file_size_bytes"),
                imageBytes = imageBytes,
            )
        }
    }

    suspend fun videoOutput(runId: String): VideoOutput? = withContext(Dispatchers.IO) {
        val item = getData("/workflow-runs/$runId/video") as? JSONObject ?: return@withContext null
        if (item.isNull("id")) return@withContext null
        val fileSize = item.optInt("file_size_bytes")
        val contentVersion = item.optString("content_version")
        if (item.optString("content_type") != "video/mp4" || contentVersion.length != 64
            || fileSize !in 1024..(100 * 1024 * 1024)) {
            throw IOException("Los metadatos del video final no son válidos.")
        }
        val bytes = getBytes("/workflow-runs/$runId/video/file", "video/mp4", 100 * 1024 * 1024)
        if (bytes.size != fileSize || bytes.size < 1024
            || String(bytes, 4, 4, Charsets.US_ASCII) != "ftyp") {
            throw IOException("El archivo MP4 recibido no es válido.")
        }
        VideoOutput(
            id = item.optString("id"),
            runId = item.optString("run_id"),
            sourceScriptVersion = item.optString("source_script_version"),
            contentVersion = contentVersion,
            contentType = item.optString("content_type"),
            fileName = item.optString("file_name", "fvdc-video-final.mp4"),
            fileSizeBytes = fileSize,
            durationSeconds = item.optDouble("duration_seconds"),
            videoBytes = bytes,
        )
    }

    suspend fun createWorkflow(
        projectId: String,
        idempotencyKey: String,
        stages: List<String>,
        brief: String,
    ) = withContext(Dispatchers.IO) {
        postData(
            "/workflows",
            JSONObject()
                .put("project_id", projectId)
                .put("idempotency_key", idempotencyKey)
                .put("stages", JSONArray(stages))
                .put("brief", brief.trim()),
        )
    }

    suspend fun requestScriptRevision(runId: String) = withContext(Dispatchers.IO) {
        postData("/workflow-runs/$runId/script/revisions", JSONObject())
    }

    suspend fun submitApproval(runId: String, approval: ApprovalRequest) = withContext(Dispatchers.IO) {
        val body = JSONObject()
            .put("approval_type", approval.approvalType)
            .put("content_version", approval.contentVersion)
            .put("decision", approval.decision)
        if (!approval.destination.isNullOrBlank()) body.put("destination", approval.destination)
        postData("/workflow-runs/$runId/approvals", body)
    }

    private suspend fun getData(path: String): Any = execute(path, "GET", null)
    private suspend fun getBytes(path: String, accept: String = "image/png", maxBytes: Int = 5 * 1024 * 1024): ByteArray = withContext(Dispatchers.IO) {
        check(config.apiBaseUrl.startsWith("https://")) { "Configura una URL HTTPS para la API de FVDC." }
        val firstToken = auth.currentTokens()?.accessToken
            ?: throw IOException("La sesión ha caducado. Inicia sesión nuevamente.")
        var response = performBytes(path, firstToken, accept, maxBytes)
        if (response.first == 401 && auth.refreshSession()) {
            val refreshed = auth.currentTokens()?.accessToken
                ?: throw IOException("No se pudo renovar la sesión.")
            response = performBytes(path, refreshed, accept, maxBytes)
        }
        val (status, bytes) = response
        if (status !in 200..299) throw IOException("La API no pudo recuperar el archivo multimedia (HTTP $status).")
        bytes
    }
    private suspend fun postData(path: String, body: JSONObject): Any = execute(path, "POST", body)

    private fun performBytes(path: String, accessToken: String, accept: String, maxBytes: Int): Pair<Int, ByteArray> {
        val request = Request.Builder()
            .url("${config.apiBaseUrl}$path")
            .header("Authorization", "Bearer $accessToken")
            .header("Accept", accept)
            .get()
            .build()
        http.newCall(request).execute().use { response ->
            val bytes = response.body?.bytes() ?: ByteArray(0)
            if (response.isSuccessful && response.header("Content-Type")?.substringBefore(";") != accept) {
                throw IOException("La API devolvió un formato multimedia inesperado.")
            }
            if (bytes.size > maxBytes) throw IOException("El archivo multimedia supera el tamaño permitido.")
            return response.code to bytes
        }
    }

    private suspend fun execute(path: String, method: String, body: JSONObject?): Any {
        check(config.apiBaseUrl.startsWith("https://")) { "Configura una URL HTTPS para la API de FVDC." }
        val firstToken = auth.currentTokens()?.accessToken
            ?: throw IOException("La sesión ha caducado. Inicia sesión nuevamente.")
        var response = perform(path, method, body, firstToken)
        if (response.first == 401 && auth.refreshSession()) {
            val refreshed = auth.currentTokens()?.accessToken
                ?: throw IOException("No se pudo renovar la sesión.")
            response = perform(path, method, body, refreshed)
        }
        val (status, text) = response
        if (status !in 200..299) {
            val message = runCatching { JSONObject(text).optString("error") }.getOrNull().orEmpty()
            throw IOException(message.ifBlank { "La API respondió con error HTTP $status." })
        }
        val root = if (text.isBlank()) JSONObject() else JSONObject(text)
        return root.opt("data") ?: root
    }

    private fun perform(path: String, method: String, body: JSONObject?, accessToken: String): Pair<Int, String> {
        val builder = Request.Builder()
            .url("${config.apiBaseUrl}$path")
            .header("Authorization", "Bearer $accessToken")
            .header("Accept", "application/json")
        if (body != null) {
            builder.method(method, body.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
        } else {
            builder.method(method, null)
        }
        http.newCall(builder.build()).execute().use { response ->
            return response.code to response.body?.string().orEmpty()
        }
    }
}
