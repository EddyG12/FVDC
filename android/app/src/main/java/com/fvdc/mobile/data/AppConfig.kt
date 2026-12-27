package com.fvdc.mobile.data

import com.fvdc.mobile.BuildConfig

data class ClientConfig(
    val apiBaseUrl: String,
    val supabaseUrl: String,
    val publishableKey: String,
) {
    val isConfigured: Boolean
        get() = apiBaseUrl.isNotBlank() &&
            supabaseUrl.isNotBlank() &&
            publishableKey.isNotBlank()

    companion object {
        fun fromBuild(): ClientConfig = ClientConfig(
            apiBaseUrl = BuildConfig.API_BASE_URL.trim().trimEnd('/'),
            supabaseUrl = BuildConfig.SUPABASE_URL.trim().trimEnd('/'),
            publishableKey = BuildConfig.SUPABASE_PUBLISHABLE_KEY.trim(),
        )
    }
}
