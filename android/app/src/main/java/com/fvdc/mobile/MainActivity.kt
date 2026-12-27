package com.fvdc.mobile

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.fvdc.mobile.data.ClientConfig
import com.fvdc.mobile.data.SecureTokenStore
import com.fvdc.mobile.ui.FvdcApp

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val config = ClientConfig.fromBuild()
        val tokenStore = SecureTokenStore(applicationContext)
        setContent {
            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    FvdcApp(config = config, tokenStore = tokenStore)
                }
            }
        }
    }
}
