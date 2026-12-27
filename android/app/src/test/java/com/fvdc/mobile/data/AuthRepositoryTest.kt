package com.fvdc.mobile.data

import kotlinx.coroutines.runBlocking
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.net.UnknownHostException

class AuthRepositoryTest {
    private val config = ClientConfig(
        apiBaseUrl = "https://api.example.test",
        supabaseUrl = "https://bqwcrapgasppdbtktmlf.supabase.co",
        publishableKey = "test-publishable-key",
    )

    @Test
    fun signInStoresSessionWhenSupabaseReturnsTokens() = runBlocking {
        val storage = FakeSessionTokenStorage()
        val repository = repository(storage, 200, """{"access_token":"access","refresh_token":"refresh"}""")

        repository.signIn("person@example.test", "password")

        assertEquals(SessionTokens("access", "refresh"), storage.read())
    }

    @Test
    fun signInSendsPublishableKeyInApikeyHeader() = runBlocking {
        var apiKeyHeader: String? = null
        var requestedUrl = ""
        val client = OkHttpClient.Builder()
            .addInterceptor { chain ->
                apiKeyHeader = chain.request().header("apikey")
                requestedUrl = chain.request().url.toString()
                successfulResponse(chain, """{"access_token":"access","refresh_token":"refresh"}""")
            }
            .build()
        val repository = AuthRepository(config, FakeSessionTokenStorage(), client)

        repository.signIn("person@example.test", "password")

        assertEquals(config.publishableKey, apiKeyHeader)
        assertEquals(
            "https://bqwcrapgasppdbtktmlf.supabase.co/auth/v1/token?grant_type=password",
            requestedUrl,
        )
    }

    @Test
    fun signInExplainsInvalidCredentialsWithoutExposingServerPayload() = runBlocking {
        val repository = repository(
            FakeSessionTokenStorage(),
            400,
            """{"error":"invalid_grant","error_code":"invalid_credentials","msg":"Invalid login credentials"}""",
        )

        val error = runCatching { repository.signIn("person@example.test", "wrong") }.exceptionOrNull()

        assertNotNull(error)
        assertEquals(
            "Correo o contraseña incorrectos. Verifica los datos e inténtalo de nuevo.",
            error?.message,
        )
    }

    @Test
    fun passwordRecoveryCallsSupabaseRecoveryEndpoint() = runBlocking {
        val storage = FakeSessionTokenStorage()
        var requestedPath = ""
        val client = OkHttpClient.Builder()
            .addInterceptor { chain ->
                requestedPath = chain.request().url.encodedPath
                successfulResponse(chain, "{}")
            }
            .build()
        val repository = AuthRepository(config, storage, client)

        repository.requestPasswordReset("person@example.test")

        assertEquals("/auth/v1/recover", requestedPath)
        assertTrue(storage.read() == null)
    }

    @Test
    fun rateLimitHasActionableMessage() = runBlocking {
        val repository = repository(FakeSessionTokenStorage(), 429, """{"message":"Too many requests"}""")

        val error = runCatching { repository.requestPasswordReset("person@example.test") }.exceptionOrNull()

        assertEquals(
            "Demasiados intentos. Espera un momento antes de volver a intentarlo.",
            error?.message,
        )
    }

    @Test
    fun networkFailureIsReportedAsConnectionProblem() = runBlocking {
        val client = OkHttpClient.Builder()
            .addInterceptor { throw IOException("socket unavailable") }
            .build()
        val repository = AuthRepository(config, FakeSessionTokenStorage(), client)

        val error = runCatching { repository.signIn("person@example.test", "password") }.exceptionOrNull()

        assertTrue(error?.message.orEmpty().startsWith("No se pudo conectar con Supabase."))
    }

    @Test
    fun dnsFailureHasSpecificDiagnostic() = runBlocking {
        val client = OkHttpClient.Builder()
            .addInterceptor { throw UnknownHostException("host unavailable") }
            .build()
        val repository = AuthRepository(config, FakeSessionTokenStorage(), client)

        val error = runCatching { repository.signIn("person@example.test", "password") }.exceptionOrNull()

        assertEquals(
            "No se pudo resolver la dirección de Supabase. Comprueba el DNS o la conexión del teléfono.",
            error?.message,
        )
    }

    private fun repository(storage: SessionTokenStorage, status: Int, body: String): AuthRepository {
        val client = OkHttpClient.Builder()
            .addInterceptor { chain -> response(chain, status, body) }
            .build()
        return AuthRepository(config, storage, client)
    }

    private fun response(chain: Interceptor.Chain, status: Int, body: String): Response =
        Response.Builder()
            .request(chain.request())
            .protocol(Protocol.HTTP_1_1)
            .code(status)
            .message(if (status in 200..299) "OK" else "Error")
            .body(body.toResponseBody("application/json".toMediaType()))
            .build()

    private fun successfulResponse(chain: Interceptor.Chain, body: String): Response =
        response(chain, 200, body)

    private class FakeSessionTokenStorage : SessionTokenStorage {
        private var tokens: SessionTokens? = null

        override fun save(tokens: SessionTokens) {
            this.tokens = tokens
        }

        override fun read(): SessionTokens? = tokens

        override fun clear() {
            tokens = null
        }
    }
}
