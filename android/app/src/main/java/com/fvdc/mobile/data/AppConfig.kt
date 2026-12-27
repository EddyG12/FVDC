package com.fvdc.mobile.data

import com.fvdc.mobile.BuildConfig
import java.net.URI

data class ClientConfig(
    val apiBaseUrl: String,
    val supabaseUrl: String,
    val publishableKey: String,
) {
    val configurationError: String?
        get() = when {
            apiBaseUrl.isBlank() || supabaseUrl.isBlank() || publishableKey.isBlank() ->
                "Falta configuración de FVDC o Supabase. Comprueba la configuración de compilación."
            !apiBaseUrl.startsWith("https://") ->
                "La API de FVDC debe usar HTTPS."
            !supabaseUrl.startsWith("https://") ->
                "Supabase debe usar HTTPS."
            supabaseHost() != EXPECTED_SUPABASE_HOST ->
                "La APK no está configurada para el proyecto Supabase de FVDC."
            else -> null
        }

    val isConfigured: Boolean
        get() = configurationError == null

    private fun supabaseHost(): String? =
        runCatching { URI(supabaseUrl).host?.lowercase() }.getOrNull()

    companion object {
        private const val EXPECTED_SUPABASE_HOST = "bqwcrapgasppdbtktmlf.supabase.co"

        fun fromBuild(): ClientConfig = ClientConfig(
            apiBaseUrl = BuildConfig.API_BASE_URL.trim().trimEnd('/'),
            supabaseUrl = BuildConfig.SUPABASE_URL.trim().trimEnd('/'),
            publishableKey = BuildConfig.SUPABASE_PUBLISHABLE_KEY.trim(),
        )
    }
}
