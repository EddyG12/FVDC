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
                "https://bqwcrapgasppdbtktmlf.supabase.co",
                "publishable",
            ).isConfigured,
        )
        assertFalse(ClientConfig("", "https://bqwcrapgasppdbtktmlf.supabase.co", "publishable").isConfigured)
        assertFalse(ClientConfig("https://api.example.com", "", "publishable").isConfigured)
        assertFalse(
            ClientConfig(
                "https://api.example.com",
                "https://bqwcrapgasppdbtktmlf.supabase.co",
                "",
            ).isConfigured,
        )
    }
}
