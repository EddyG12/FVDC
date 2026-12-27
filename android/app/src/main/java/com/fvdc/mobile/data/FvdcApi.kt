package com.fvdc.mobile.data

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
        val data = getData("/projects")
        val array = data as? JSONArray ?: JSONArray()
        (0 until array.length()).map { index ->
            val item = array.getJSONObject(index)
            Project(
                id = item.optString("id"),
                name = item.optString("name"),
                description = item.optString("description"),
                status = item.optString("status"),
            )
        }
    }

    suspend fun createProject(name: String, description: String): Project = withContext(Dispatchers.IO) {
        val data = postData(
            "/projects",
            JSONObject().put("name", name).put("description", description),
        ) as JSONObject
        val item = data
        Project(
            id = item.optString("id"),
            name = item.optString("name"),
            description = item.optString("description"),
            status = item.optString("status"),
        )
    }

    suspend fun workflows(): List<WorkflowRun> = withContext(Dispatchers.IO) {
        val data = getData("/workflows")
        val array = data as? JSONArray ?: JSONArray()
        (0 until array.length()).map { index ->
            val item = array.getJSONObject(index)
            WorkflowRun(
                id = item.optString("id"),
                projectId = item.optString("project_id"),
                status = item.optString("status"),
                correlationId = item.optString("correlation_id"),
            )
        }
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
        check(config.apiBaseUrl.startsWith("https://")) {
            "Configura una URL HTTPS para la API de FVDC."
        }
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

    private fun perform(
        path: String,
        method: String,
        body: JSONObject?,
        accessToken: String,
    ): Pair<Int, String> {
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
