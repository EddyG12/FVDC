package com.fvdc.mobile.data

import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AppConfigTest {
    @Test
    fun acceptsTheConfiguredFvdcSupabaseProject() {
        val config = ClientConfig(
            apiBaseUrl = "https://api.example.test",
            supabaseUrl = "https://bqwcrapgasppdbtktmlf.supabase.co",
            publishableKey = "test-publishable-key",
        )

        assertTrue(config.isConfigured)
        assertNull(config.configurationError)
    }

    @Test
    fun rejectsAnotherSupabaseProject() {
        val config = ClientConfig(
            apiBaseUrl = "https://api.example.test",
            supabaseUrl = "https://another-project.supabase.co",
            publishableKey = "test-publishable-key",
        )

        assertFalse(config.isConfigured)
        assertNotNull(config.configurationError)
    }

    @Test
    fun rejectsMissingPublishableKey() {
        val config = ClientConfig(
            apiBaseUrl = "https://api.example.test",
            supabaseUrl = "https://bqwcrapgasppdbtktmlf.supabase.co",
            publishableKey = "",
        )

        assertFalse(config.isConfigured)
    }
}
