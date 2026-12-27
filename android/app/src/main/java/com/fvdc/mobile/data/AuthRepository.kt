package com.fvdc.mobile.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException

interface SessionTokenStorage {
    fun save(tokens: SessionTokens)
    fun read(): SessionTokens?
    fun clear()
}

class AuthRepository(
    private val config: ClientConfig,
    private val tokenStore: SessionTokenStorage,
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

    suspend fun requestPasswordReset(email: String) = withContext(Dispatchers.IO) {
        requireConfigured()
        require(email.isNotBlank()) { "Escribe tu correo electrónico para recuperar la contraseña." }
        request(
            path = "/auth/v1/recover",
            body = JSONObject().put("email", email),
        )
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
            "Falta configuración de FVDC o Supabase. Comprueba la configuración de compilación."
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

        try {
            http.newCall(request).execute().use { response ->
                val text = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    throw IOException(authenticationError(response.code, text))
                }
                return if (text.isBlank()) JSONObject() else JSONObject(text)
            }
        } catch (error: IOException) {
            if (error.message?.startsWith("No se pudo conectar con Supabase.") == true ||
                error.message?.startsWith("Correo o contraseña incorrectos.") == true ||
                error.message?.startsWith("El correo electrónico aún no está confirmado.") == true ||
                error.message?.startsWith("Demasiados intentos.") == true ||
                error.message?.startsWith("El servicio de autenticación no está disponible.") == true
            ) {
                throw error
            }
            throw IOException("No se pudo conectar con Supabase. Comprueba tu conexión e inténtalo de nuevo.", error)
        }
    }

    private fun authenticationError(status: Int, responseBody: String): String {
        val payload = runCatching { JSONObject(responseBody) }.getOrNull()
        val code = payload?.optString("error_code")
            ?.ifBlank { payload.optString("code") }
            ?.lowercase()
            .orEmpty()
        val description = payload?.optString("msg")
            ?.ifBlank { payload.optString("message") }
            ?.lowercase()
            .orEmpty()

        return when {
            code == "invalid_credentials" || description.contains("invalid login credentials") ->
                "Correo o contraseña incorrectos. Verifica los datos e inténtalo de nuevo."
            code == "email_not_confirmed" || description.contains("email not confirmed") ->
                "El correo electrónico aún no está confirmado. Revisa tu bandeja de entrada."
            status == 429 ->
                "Demasiados intentos. Espera un momento antes de volver a intentarlo."
            status >= 500 ->
                "El servicio de autenticación no está disponible temporalmente. Inténtalo más tarde."
            else ->
                "No se pudo completar la autenticación (HTTP $status). Revisa los datos e inténtalo de nuevo."
        }
    }

    private fun parseTokens(json: JSONObject): SessionTokens {
        val access = json.optString("access_token")
        val refresh = json.optString("refresh_token")
        if (access.isBlank() || refresh.isBlank()) throw IOException("Supabase no devolvió una sesión válida.")
        return SessionTokens(access, refresh)
    }
}
