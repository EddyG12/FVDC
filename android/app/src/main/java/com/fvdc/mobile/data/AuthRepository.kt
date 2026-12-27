package com.fvdc.mobile.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException

class AuthRepository(
    private val config: ClientConfig,
    private val tokenStore: SecureTokenStore,
    private val http: OkHttpClient = OkHttpClient(),
) {
    suspend fun signIn(email: String, password: String) = withContext(Dispatchers.IO) {
        requireConfigured()
        val response = request(
            path = "/auth/v1/token?grant_type=password",
            body = JSONObject().put("email", email).put("password", password),
        )
        tokenStore.save(parseTokens(response))
    }

    suspend fun refreshSession(): Boolean = withContext(Dispatchers.IO) {
        val current = tokenStore.read() ?: return@withContext false
        try {
            val response = request(
                path = "/auth/v1/token?grant_type=refresh_token",
                body = JSONObject().put("refresh_token", current.refreshToken),
            )
            tokenStore.save(parseTokens(response))
            true
        } catch (_: Exception) {
            tokenStore.clear()
            false
        }
    }

    suspend fun signOut() = withContext(Dispatchers.IO) {
        val current = tokenStore.read()
        if (current != null && config.isConfigured) {
            runCatching {
                val request = Request.Builder()
                    .url("${config.supabaseUrl}/auth/v1/logout")
                    .header("apikey", config.publishableKey)
                    .header("Authorization", "Bearer ${current.accessToken}")
                    .post(ByteArray(0).toRequestBody())
                    .build()
                http.newCall(request).execute().use { }
            }
        }
        tokenStore.clear()
    }

    fun currentTokens(): SessionTokens? = tokenStore.read()

    private fun requireConfigured() {
        check(config.isConfigured) {
            "Configura FVDC_API_BASE_URL, SUPABASE_URL y SUPABASE_PUBLISHABLE_KEY para iniciar sesión."
        }
        require(config.apiBaseUrl.startsWith("https://")) { "La API de FVDC debe usar HTTPS." }
        require(config.supabaseUrl.startsWith("https://")) { "Supabase debe usar HTTPS." }
    }

    private fun request(path: String, body: JSONObject): JSONObject {
        val request = Request.Builder()
            .url("${config.supabaseUrl}$path")
            .header("apikey", config.publishableKey)
            .header("Content-Type", "application/json")
            .post(body.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
            .build()

        http.newCall(request).execute().use { response ->
            val text = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val message = runCatching { JSONObject(text).optString("msg").ifBlank { JSONObject(text).optString("message") } }
                    .getOrNull().orEmpty()
                throw IOException(message.ifBlank { "Error de autenticación (${response.code})." })
            }
            return JSONObject(text)
        }
    }

    private fun parseTokens(json: JSONObject): SessionTokens {
        val access = json.optString("access_token")
        val refresh = json.optString("refresh_token")
        if (access.isBlank() || refresh.isBlank()) throw IOException("Supabase no devolvió una sesión válida.")
        return SessionTokens(access, refresh)
    }
}
