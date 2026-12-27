package com.fvdc.mobile.data

import android.util.Base64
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
            Base64.decode(encodedAudio, Base64.DEFAULT)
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
    private suspend fun postData(path: String, body: JSONObject): Any = execute(path, "POST", body)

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
