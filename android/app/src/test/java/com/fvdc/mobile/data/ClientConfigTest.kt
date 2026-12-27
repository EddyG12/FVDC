package com.fvdc.mobile.data

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ClientConfigTest {
    @Test
    fun configuredRequiresAllThreeEndpointsAndKeys() {
        assertTrue(
            ClientConfig(
                "https://api.example.com",
                "https://opcotqfcycuhdhtcrhar.supabase.co",
                "publishable",
            ).isConfigured,
        )
        assertFalse(ClientConfig("", "https://opcotqfcycuhdhtcrhar.supabase.co", "publishable").isConfigured)
        assertFalse(ClientConfig("https://api.example.com", "", "publishable").isConfigured)
        assertFalse(
            ClientConfig(
                "https://api.example.com",
                "https://opcotqfcycuhdhtcrhar.supabase.co",
                "",
            ).isConfigured,
        )
    }

    @Test
    fun rejectsApiAndSupabaseUrlsWithoutHttps() {
        assertFalse(
            ClientConfig(
                "http://api.example.com",
                "https://opcotqfcycuhdhtcrhar.supabase.co",
                "publishable",
            ).isConfigured,
        )
        assertFalse(
            ClientConfig(
                "https://api.example.com",
                "http://opcotqfcycuhdhtcrhar.supabase.co",
                "publishable",
            ).isConfigured,
        )
    }
}
