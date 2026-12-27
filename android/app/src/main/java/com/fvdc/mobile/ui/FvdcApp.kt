package com.fvdc.mobile.ui

import android.graphics.BitmapFactory
import android.media.MediaPlayer
import android.widget.MediaController
import android.widget.VideoView
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.fvdc.mobile.data.ApprovalRequest
import com.fvdc.mobile.data.AuthRepository
import com.fvdc.mobile.data.ClientConfig
import com.fvdc.mobile.data.FvdcApi
import com.fvdc.mobile.data.Project
import com.fvdc.mobile.data.ScriptOutput
import com.fvdc.mobile.data.SecureTokenStore
import com.fvdc.mobile.data.VisualOutput
import com.fvdc.mobile.data.VoiceOutput
import com.fvdc.mobile.data.VideoOutput
import com.fvdc.mobile.data.WorkflowRun
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private enum class HomeTab { PROJECTS, WORKFLOWS }

@Composable
fun FvdcApp(config: ClientConfig, tokenStore: SecureTokenStore) {
    val auth = remember(config, tokenStore) { AuthRepository(config, tokenStore) }
    val api = remember(config, auth) { FvdcApi(config, auth) }
    val scope = rememberCoroutineScope()

    var signedIn by remember { mutableStateOf(auth.currentTokens() != null) }
    var loading by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var loginMessageIsError by remember { mutableStateOf(true) }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var tab by remember { mutableStateOf(HomeTab.PROJECTS) }
    var projects by remember { mutableStateOf<List<Project>>(emptyList()) }
    var workflows by remember { mutableStateOf<List<WorkflowRun>>(emptyList()) }
    var projectName by remember { mutableStateOf("") }
    var projectDescription by remember { mutableStateOf("") }
    var workflowProjectId by remember { mutableStateOf("") }
    var workflowBrief by remember { mutableStateOf("") }
    var selectedRun by remember { mutableStateOf<WorkflowRun?>(null) }
    var selectedScript by remember { mutableStateOf<ScriptOutput?>(null) }
    var selectedVoice by remember { mutableStateOf<VoiceOutput?>(null) }
    var selectedVisuals by remember { mutableStateOf<List<VisualOutput>>(emptyList()) }
    var selectedVideo by remember { mutableStateOf<VideoOutput?>(null) }
    var pendingVideoDownload by remember { mutableStateOf<VideoOutput?>(null) }
    var pendingVoiceDownload by remember { mutableStateOf<VoiceOutput?>(null) }
    var approvalType by remember { mutableStateOf("script") }
    var contentVersion by remember { mutableStateOf("") }
    var destination by remember { mutableStateOf("") }
    val context = LocalContext.current
    val voiceDownloadLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("audio/wav"),
    ) { uri ->
        val output = pendingVoiceDownload
        pendingVoiceDownload = null
        if (uri != null && output != null) {
            scope.launch {
                loading = true
                try {
                    withContext(Dispatchers.IO) {
                        val stream = context.contentResolver.openOutputStream(uri)
                            ?: throw IOException("No se pudo abrir el archivo de destino.")
                        stream.use { it.write(output.audioBytes) }
                    }
                    message = "Narración descargada correctamente."
                } catch (error: Exception) {
                    message = error.message ?: "No se pudo guardar la narración."
                } finally {
                    loading = false
                }
            }
        }
    }

    val videoDownloadLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("video/mp4"),
    ) { uri ->
        val output = pendingVideoDownload
        pendingVideoDownload = null
        if (uri != null && output != null) {
            scope.launch {
                loading = true
                try {
                    withContext(Dispatchers.IO) {
                        val stream = context.contentResolver.openOutputStream(uri)
                            ?: throw IOException("No se pudo abrir el archivo de destino.")
                        stream.use { it.write(output.videoBytes) }
                    }
                    message = "Video MP4 descargado correctamente."
                } catch (error: Exception) {
                    message = error.message ?: "No se pudo guardar el video."
                } finally { loading = false }
            }
        }
    }

    fun loadData() {
        scope.launch {
            loading = true
            message = ""
            try {
                projects = api.projects()
                workflows = api.workflows()
            } catch (error: Exception) {
                message = error.message ?: "No se pudieron cargar los datos."
            } finally {
                loading = false
            }
        }
    }

    LaunchedEffect(signedIn) {
        if (signedIn) {
            if (auth.currentTokens() != null) loadData() else signedIn = false
        }
    }

    if (!signedIn) {
        LoginScreen(
            config = config,
            email = email,
            password = password,
            message = message,
            messageIsError = loginMessageIsError,
            loading = loading,
            onEmailChange = { email = it },
            onPasswordChange = { password = it },
            onSignIn = {
                scope.launch {
                    loading = true
                    message = ""
                    loginMessageIsError = true
                    try {
                        auth.signIn(email.trim(), password)
                        signedIn = true
                        password = ""
                    } catch (error: Exception) {
                        message = error.message ?: "No se pudo iniciar sesión."
                    } finally {
                        loading = false
                    }
                }
            },
            onPasswordReset = {
                scope.launch {
                    loading = true
                    message = ""
                    loginMessageIsError = false
                    try {
                        auth.requestPasswordReset(email.trim())
                        message = "Si existe una cuenta con ese correo, recibirás instrucciones para recuperar el acceso."
                    } catch (error: Exception) {
                        loginMessageIsError = true
                        message = error.message ?: "No se pudo solicitar la recuperación."
                    } finally {
                        loading = false
                    }
                }
            },
        )
        return
    }

    Column(
        modifier = Modifier.fillMaxSize().padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column {
                Text("FVDC", style = MaterialTheme.typography.headlineMedium)
                Text("Fábrica Viral de Contenido", style = MaterialTheme.typography.bodySmall)
            }
            OutlinedButton(onClick = {
                scope.launch {
                    auth.signOut()
                    signedIn = false
                    projects = emptyList()
                    workflows = emptyList()
                    selectedRun = null
                    selectedScript = null
                    selectedVoice = null
                    selectedVisuals = emptyList()
                    message = "Sesión cerrada."
                }
            }) { Text("Salir") }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (tab == HomeTab.PROJECTS) Button(onClick = { tab = HomeTab.PROJECTS }) { Text("Proyectos") }
            else OutlinedButton(onClick = { tab = HomeTab.PROJECTS }) { Text("Proyectos") }
            if (tab == HomeTab.WORKFLOWS) Button(onClick = { tab = HomeTab.WORKFLOWS }) { Text("Producción") }
            else OutlinedButton(onClick = { tab = HomeTab.WORKFLOWS }) { Text("Producción") }
            OutlinedButton(onClick = { loadData() }) { Text("Actualizar") }
        }

        if (loading) CircularProgressIndicator()
        if (message.isNotBlank()) Text(message, color = MaterialTheme.colorScheme.error)

        if (tab == HomeTab.PROJECTS) {
            ProjectScreen(
                projects = projects,
                name = projectName,
                description = projectDescription,
                onNameChange = { projectName = it },
                onDescriptionChange = { projectDescription = it },
                onCreate = {
                    scope.launch {
                        loading = true
                        message = ""
                        try {
                            api.createProject(projectName.trim(), projectDescription.trim())
                            projectName = ""
                            projectDescription = ""
                            projects = api.projects()
                            message = "Proyecto creado."
                        } catch (error: Exception) {
                            message = error.message ?: "No se pudo crear el proyecto."
                        } finally {
                            loading = false
                        }
                    }
                },
            )
        } else {
            WorkflowScreen(
                projects = projects,
                workflows = workflows,
                loading = loading,
                projectId = workflowProjectId,
                brief = workflowBrief,
                selectedRun = selectedRun,
                scriptOutput = selectedScript,
                voiceOutput = selectedVoice,
                visualOutputs = selectedVisuals,
                finalVideo = selectedVideo,
                finalVideo = selectedVideo,
                approvalType = approvalType,
                contentVersion = contentVersion,
                destination = destination,
                onProjectIdChange = { workflowProjectId = it },
                onBriefChange = { workflowBrief = it },
                onSelectedRun = { run ->
                    selectedRun = run
                    selectedScript = null
                    selectedVoice = null
                    selectedVisuals = emptyList()
                    selectedVideo = null
                    contentVersion = ""
                    approvalType = "script"
                    scope.launch {
                        loading = true
                        try {
                            val output = api.scriptOutput(run.id)
                            if (selectedRun?.id == run.id) {
                                selectedScript = output
                                contentVersion = output?.contentVersion.orEmpty()
                            }
                            try {
                                val voice = api.voiceOutput(run.id)
                                if (selectedRun?.id == run.id) selectedVoice = voice
                            } catch (voiceError: Exception) {
                                if (selectedRun?.id == run.id) {
                                    message = voiceError.message ?: "No se pudo consultar la narración generada."
                                }
                            }
                            try {
                                val visuals = api.visualOutputs(run.id)
                                if (selectedRun?.id == run.id) selectedVisuals = visuals
                            } catch (visualError: Exception) {
                                if (selectedRun?.id == run.id) {
                                    message = visualError.message ?: "No se pudieron cargar las imágenes de escena."
                                }
                            }
                            try {
                                val video = api.videoOutput(run.id)
                                if (selectedRun?.id == run.id && video != null) {
                                    selectedVideo = video
                                    approvalType = "final_video"
                                    contentVersion = video.contentVersion
                                }
                            } catch (videoError: Exception) {
                                if (selectedRun?.id == run.id) {
                                    message = videoError.message ?: "No se pudo cargar el video final."
                                }
                            }
                        } catch (error: Exception) {
                            message = error.message ?: "No se pudo cargar el guion."
                        } finally {
                            loading = false
                        }
                    }
                },
                onApprovalTypeChange = { approvalType = it },
                onContentVersionChange = { contentVersion = it },
                onDestinationChange = { destination = it },
                onDownloadVoice = { output ->
                    pendingVoiceDownload = output
                    voiceDownloadLauncher.launch(safeVoiceFileName(output.fileName))
                },
                onDownloadVideo = { output ->
                    pendingVideoDownload = output
                    videoDownloadLauncher.launch("fvdc-video-final.mp4")
                },
                onDownloadVideo = { output ->
                    pendingVideoDownload = output
                    videoDownloadLauncher.launch("fvdc-video-final.mp4")
                },
                onCreateWorkflow = {
                    scope.launch {
                        loading = true
                        message = ""
                        try {
                            api.createWorkflow(workflowProjectId.trim(), UUID.randomUUID().toString(), listOf("script", "voice", "visuals", "assembly"), workflowBrief.trim())
                            workflows = api.workflows()
                            workflowBrief = ""
                            message = "Ejecución creada. El guion deberá generarse y aprobarse manualmente antes de continuar."
                        } catch (error: Exception) {
                            message = error.message ?: "No se pudo crear la ejecución."
                        } finally {
                            loading = false
                        }
                    }
                },
                onRequestScriptRevision = {
                    val run = selectedRun
                    if (run != null) {
                        scope.launch {
                            loading = true
                            message = ""
                            try {
                                api.requestScriptRevision(run.id)
                                workflows = api.workflows()
                                selectedRun = workflows.firstOrNull { it.id == run.id }
                                selectedScript = null
                                selectedVoice = null
                                selectedVisuals = emptyList()
                                contentVersion = ""
                                message = "Nueva versión solicitada. Deberá generarse y aprobarse manualmente."
                            } catch (error: Exception) {
                                message = error.message ?: "No se pudo solicitar una nueva versión del guion."
                            } finally {
                                loading = false
                            }
                        }
                    }
                },
                onSubmitApproval = { decision ->
                    val run = selectedRun
                    if (run != null) {
                        scope.launch {
                            loading = true
                            message = ""
                            try {
                                api.submitApproval(
                                    run.id,
                                    ApprovalRequest(
                                        approvalType = approvalType,
                                        contentVersion = contentVersion.trim(),
                                        decision = decision,
                                        destination = destination.trim().ifBlank { null },
                                    ),
                                )
                                selectedRun = null
                                contentVersion = ""
                                destination = ""
                                workflows = api.workflows()
                                message = "Decisión registrada. No se ha publicado contenido."
                            } catch (error: Exception) {
                                message = error.message ?: "No se pudo registrar la decisión."
                            } finally {
                                loading = false
                            }
                        }
                    }
                },
            )
        }
    }
}

@Composable
private fun LoginScreen(
    config: ClientConfig,
    email: String,
    password: String,
    message: String,
    messageIsError: Boolean,
    loading: Boolean,
    onEmailChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onSignIn: () -> Unit,
    onPasswordReset: () -> Unit,
) {
    Column(
        modifier = Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        Text("FVDC", style = MaterialTheme.typography.headlineLarge)
        Text("Acceso seguro a tu fábrica de contenido.")
        Spacer(Modifier.height(20.dp))
        if (!config.isConfigured) {
            Text(
                "Falta configuración. Define FVDC_API_BASE_URL, SUPABASE_URL y SUPABASE_PUBLISHABLE_KEY en el entorno de compilación.",
                color = MaterialTheme.colorScheme.error,
            )
            Spacer(Modifier.height(12.dp))
        }
        OutlinedTextField(
            value = email,
            onValueChange = onEmailChange,
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Correo electrónico") },
            singleLine = true,
        )
        OutlinedTextField(
            value = password,
            onValueChange = onPasswordChange,
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Contraseña") },
            visualTransformation = PasswordVisualTransformation(),
            singleLine = true,
        )
        Spacer(Modifier.height(12.dp))
        Button(
            onClick = onSignIn,
            enabled = config.isConfigured && !loading && email.isNotBlank() && password.isNotBlank(),
            modifier = Modifier.fillMaxWidth(),
        ) {
            if (loading) CircularProgressIndicator()
            else Text("Iniciar sesión")
        }
        TextButton(
            onClick = onPasswordReset,
            enabled = config.isConfigured && !loading && email.isNotBlank(),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text("¿Olvidaste tu contraseña? Enviar recuperación")
        }
        if (message.isNotBlank()) {
            Text(
                message,
                color = if (messageIsError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
            )
        }
    }
}

@Composable
private fun ProjectScreen(
    projects: List<Project>,
    name: String,
    description: String,
    onNameChange: (String) -> Unit,
    onDescriptionChange: (String) -> Unit,
    onCreate: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("Proyectos", style = MaterialTheme.typography.titleLarge)
        OutlinedTextField(
            value = name,
            onValueChange = onNameChange,
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Nombre del proyecto") },
            singleLine = true,
        )
        OutlinedTextField(
            value = description,
            onValueChange = onDescriptionChange,
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Descripción") },
        )
        Button(onClick = onCreate, enabled = name.isNotBlank()) { Text("Crear proyecto") }
        HorizontalDivider()
        if (projects.isEmpty()) Text("Todavía no hay proyectos.")
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(projects, key = { it.id }) { project ->
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp)) {
                        Text(project.name, style = MaterialTheme.typography.titleMedium)
                        if (project.description.isNotBlank()) Text(project.description)
                        Text("Estado: ${project.status}", style = MaterialTheme.typography.bodySmall)
                        Text("ID: ${project.id}", style = MaterialTheme.typography.labelSmall)
                    }
                }
            }
        }
    }
}

@Composable
private fun WorkflowScreen(
    projects: List<Project>,
    workflows: List<WorkflowRun>,
    loading: Boolean,
    projectId: String,
    brief: String,
    selectedRun: WorkflowRun?,
    scriptOutput: ScriptOutput?,
    voiceOutput: VoiceOutput?,
    visualOutputs: List<VisualOutput>,
    finalVideo: VideoOutput?,
    finalVideo: VideoOutput?,
    approvalType: String,
    contentVersion: String,
    destination: String,
    onProjectIdChange: (String) -> Unit,
    onBriefChange: (String) -> Unit,
    onSelectedRun: (WorkflowRun) -> Unit,
    onApprovalTypeChange: (String) -> Unit,
    onContentVersionChange: (String) -> Unit,
    onDestinationChange: (String) -> Unit,
    onDownloadVoice: (VoiceOutput) -> Unit,
    onDownloadVideo: (VideoOutput) -> Unit,
    onDownloadVideo: (VideoOutput) -> Unit,
    onCreateWorkflow: () -> Unit,
    onRequestScriptRevision: () -> Unit,
    onSubmitApproval: (String) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("Producción", style = MaterialTheme.typography.titleLarge)
        Text("Crear una ejecución con aprobación obligatoria del guion y del video final. Después del guion aprobado se generan la narración y las imágenes de cada escena.")
        OutlinedTextField(
            value = projectId,
            onValueChange = onProjectIdChange,
            modifier = Modifier.fillMaxWidth(),
            label = { Text("ID del proyecto") },
            singleLine = true,
        )
        OutlinedTextField(
            value = brief,
            onValueChange = onBriefChange,
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Idea e instrucciones para el guion") },
            minLines = 4,
            maxLines = 8,
        )
        Text("Describe el público, el tema, el objetivo y el tono. Entre 10 y 5000 caracteres.", style = MaterialTheme.typography.bodySmall)
        if (projects.isNotEmpty()) {
            Text("Proyectos disponibles: ${projects.joinToString { it.name + " (" + it.id + ")" }}", style = MaterialTheme.typography.bodySmall)
        }
        Button(onClick = onCreateWorkflow, enabled = projectId.isNotBlank() && brief.trim().length in 10..5000) {
            Text("Crear producción")
        }
        HorizontalDivider()
        Text("Ejecuciones", style = MaterialTheme.typography.titleMedium)
        LazyColumn(
            modifier = Modifier.weight(if (selectedRun == null) 1f else 0.65f),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            items(workflows, key = { it.id }) { run ->
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp)) {
                        Text("Estado: ${run.status}", style = MaterialTheme.typography.titleMedium)
                        Text("Proyecto: ${run.projectId}", style = MaterialTheme.typography.bodySmall)
                        Text("Ejecución: ${run.id}", style = MaterialTheme.typography.labelSmall)
                        OutlinedButton(onClick = { onSelectedRun(run) }) { Text("Revisar aprobación") }
                    }
                }
            }
        }
        if (selectedRun != null) {
            HorizontalDivider()
            Text("Registrar decisión humana", style = MaterialTheme.typography.titleMedium)
            Text("Ejecución: ${selectedRun.id}", style = MaterialTheme.typography.bodySmall)
            if (scriptOutput != null) {
                Text("Guion generado por ${scriptOutput.provider} · ${scriptOutput.model}", style = MaterialTheme.typography.bodySmall)
                Text(scriptOutput.content, style = MaterialTheme.typography.bodyMedium)
            } else {
                Text("El guion todavía no está disponible. Se mostrará aquí cuando el worker termine la generación.", style = MaterialTheme.typography.bodySmall)
            }
            if (voiceOutput != null) {
                VoiceOutputCard(output = voiceOutput, onDownload = { onDownloadVoice(voiceOutput) })
            }
            if (visualOutputs.isNotEmpty()) {
                Text("Imágenes de las escenas", style = MaterialTheme.typography.titleMedium)
                visualOutputs.forEach { output -> VisualOutputCard(output) }
            }
            if (finalVideo != null) FinalVideoCard(finalVideo) { onDownloadVideo(finalVideo) }
            if (finalVideo != null) FinalVideoCard(finalVideo) { onDownloadVideo(finalVideo) }
            if (selectedRun.status == "failed" && scriptOutput != null) {
                Text(
                    "El flujo está detenido. Si el guion fue rechazado, puedes solicitar una nueva versión; se exigirá otra aprobación manual.",
                    color = MaterialTheme.colorScheme.secondary,
                    style = MaterialTheme.typography.bodySmall,
                )
                OutlinedButton(
                    onClick = onRequestScriptRevision,
                    enabled = !loading,
                    modifier = Modifier.fillMaxWidth(),
                ) { Text("Solicitar nueva versión del guion") }
            }
            val approvalGateOpen = selectedRun.status == "waiting_approval" && when (approvalType) {
                "script" -> scriptOutput != null
                "final_video" -> finalVideo != null
                else -> false
            }
            Text("Estado actual: ${selectedRun.status}", style = MaterialTheme.typography.bodySmall)
            if (!approvalGateOpen) {
                Text("La aprobación no está disponible en este estado. El sistema habilitará la decisión cuando el contenido llegue a su etapa de revisión.", color = MaterialTheme.colorScheme.secondary, style = MaterialTheme.typography.bodySmall)
            }
            OutlinedTextField(
                value = approvalType,
                onValueChange = onApprovalTypeChange,
                modifier = Modifier.fillMaxWidth(),
                label = { Text("Tipo: script, final_video o publication") },
                singleLine = true,
            )
            OutlinedTextField(
                value = contentVersion,
                onValueChange = onContentVersionChange,
                modifier = Modifier.fillMaxWidth(),
                label = { Text("Versión exacta del contenido") },
                singleLine = true,
                readOnly = scriptOutput != null,
            )
            if (approvalType == "publication") {
                OutlinedTextField(
                    value = destination,
                    onValueChange = onDestinationChange,
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("Destino de publicación") },
                    singleLine = true,
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = { onSubmitApproval("approved") },
                    enabled = approvalGateOpen && contentVersion.isNotBlank(),
                ) { Text("Aprobar") }
                OutlinedButton(
                    onClick = { onSubmitApproval("rejected") },
                    enabled = approvalGateOpen && contentVersion.isNotBlank(),
                ) { Text("Rechazar") }
            }
            Text("Esta acción registra una decisión; no publica contenido.", style = MaterialTheme.typography.bodySmall)
        }
    }
}

@Composable
private fun VisualOutputCard(output: VisualOutput) {
    val bitmap = remember(output.id) {
        BitmapFactory.decodeByteArray(output.imageBytes, 0, output.imageBytes.size)?.asImageBitmap()
    }
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier.padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text("Escena ${output.sceneNumber}: ${output.heading}", style = MaterialTheme.typography.titleMedium)
            if (bitmap != null) {
                Image(
                    bitmap = bitmap,
                    contentDescription = "Imagen generada para la escena ${output.sceneNumber}",
                    modifier = Modifier.fillMaxWidth().height(220.dp),
                    contentScale = ContentScale.Crop,
                )
            } else {
                Text("No se pudo decodificar la imagen de esta escena.", color = MaterialTheme.colorScheme.error)
            }
            Text("Versión del guion: ${output.sourceScriptVersion}", style = MaterialTheme.typography.bodySmall)
        }
    }
}

@Composable
private fun FinalVideoCard(output: VideoOutput, onDownload: () -> Unit) {
    val context = LocalContext.current
    var videoFile by remember(output.id) { mutableStateOf<File?>(null) }
    LaunchedEffect(output.id) {
        videoFile = withContext(Dispatchers.IO) {
            File(context.cacheDir, "fvdc-video-" + output.id + ".mp4").apply {
                writeBytes(output.videoBytes)
            }
        }
    }
    DisposableEffect(output.id, videoFile) {
        onDispose { videoFile?.delete() }
    }
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Video final · aprobación humana obligatoria", style = MaterialTheme.typography.titleMedium)
            Text("Duración: " + output.durationSeconds.toInt() + " segundos")
            Text("Versión: " + output.contentVersion, style = MaterialTheme.typography.bodySmall)
            val file = videoFile
            if (file != null) {
                AndroidView(
                    factory = { viewContext ->
                        VideoView(viewContext).apply {
                            setMediaController(MediaController(viewContext).also { it.setAnchorView(this) })
                            setVideoPath(file.absolutePath)
                        }
                    },
                    modifier = Modifier.fillMaxWidth().height(220.dp),
                )
            } else {
                Text("Preparando vista previa…", style = MaterialTheme.typography.bodySmall)
            }
            OutlinedButton(onClick = onDownload, modifier = Modifier.fillMaxWidth()) {
                Text("Descargar video MP4")
            }
        }
    }
}

@Composable
private fun FinalVideoCard(output: VideoOutput, onDownload: () -> Unit) {
    val context = LocalContext.current
    var videoFile by remember(output.id) { mutableStateOf<File?>(null) }
    LaunchedEffect(output.id) {
        videoFile = withContext(Dispatchers.IO) {
            File(context.cacheDir, "fvdc-video-" + output.id + ".mp4").apply {
                writeBytes(output.videoBytes)
            }
        }
    }
    DisposableEffect(output.id, videoFile) {
        onDispose { videoFile?.delete() }
    }
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Video final · aprobación humana obligatoria", style = MaterialTheme.typography.titleMedium)
            Text("Duración: " + output.durationSeconds.toInt() + " segundos")
            Text("Versión: " + output.contentVersion, style = MaterialTheme.typography.bodySmall)
            val file = videoFile
            if (file != null) {
                AndroidView(
                    factory = { viewContext ->
                        VideoView(viewContext).apply {
                            setMediaController(MediaController(viewContext).also { it.setAnchorView(this) })
                            setVideoPath(file.absolutePath)
                        }
                    },
                    modifier = Modifier.fillMaxWidth().height(220.dp),
                )
            } else {
                Text("Preparando vista previa…", style = MaterialTheme.typography.bodySmall)
            }
            OutlinedButton(onClick = onDownload, modifier = Modifier.fillMaxWidth()) {
                Text("Descargar video MP4")
            }
        }
    }
}

private data class VoicePlaybackSession(
    val file: File,
    val player: MediaPlayer,
)

@Composable
private fun VoiceOutputCard(
    output: VoiceOutput,
    onDownload: () -> Unit,
) {
    val context = LocalContext.current
    var session by remember(output.id) { mutableStateOf<VoicePlaybackSession?>(null) }
    var prepared by remember(output.id) { mutableStateOf(false) }
    var playing by remember(output.id) { mutableStateOf(false) }
    var playbackError by remember(output.id) { mutableStateOf("") }

    LaunchedEffect(output.id) {
        var audioFile: File? = null
        var player: MediaPlayer? = null
        try {
            val file = withContext(Dispatchers.IO) {
                File(context.cacheDir, "fvdc-" + output.id + ".wav").apply {
                    writeBytes(output.audioBytes)
                }
            }
            audioFile = file
            val createdPlayer = MediaPlayer().apply {
                setOnPreparedListener { prepared = true }
                setOnCompletionListener {
                    playing = false
                    seekTo(0)
                }
                setOnErrorListener { _, _, _ ->
                    playbackError = "No se pudo reproducir este archivo de narración."
                    playing = false
                    prepared = false
                    true
                }
                setDataSource(file.absolutePath)
            }
            player = createdPlayer
            session = VoicePlaybackSession(file, createdPlayer)
            createdPlayer.prepareAsync()
        } catch (error: Exception) {
            player?.release()
            audioFile?.delete()
            playbackError = error.message ?: "No se pudo preparar el reproductor."
        }
    }

    DisposableEffect(output.id, session) {
        onDispose {
            session?.player?.release()
            session?.file?.delete()
        }
    }

    Card(modifier = Modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier.padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text("Narración generada", style = MaterialTheme.typography.titleMedium)
            Text(
                "Versión del guion: " + output.sourceScriptVersion,
                style = MaterialTheme.typography.bodySmall,
            )
            if (output.durationSeconds > 0) {
                Text(
                    "Duración: " + output.durationSeconds.toInt() + " segundos",
                    style = MaterialTheme.typography.bodySmall,
                )
            }
            if (playbackError.isNotBlank()) {
                Text(playbackError, color = MaterialTheme.colorScheme.error)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = {
                        val player = session?.player ?: return@Button
                        runCatching {
                            if (playing) {
                                player.pause()
                                playing = false
                            } else if (prepared) {
                                player.start()
                                playing = true
                            }
                        }.onFailure {
                            playbackError = it.message ?: "No se pudo controlar la reproducción."
                        }
                    },
                    enabled = prepared && session != null,
                ) {
                    Text(if (playing) "Pausar" else "Reproducir")
                }
                OutlinedButton(onClick = onDownload) {
                    Text("Descargar WAV")
                }
            }
            if (!prepared && playbackError.isBlank()) {
                Text("Preparando audio…", style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

private fun safeVoiceFileName(fileName: String): String {
    val candidate = fileName.substringAfterLast('/').substringAfterLast('\\')
        .replace(Regex("[^A-Za-z0-9._-]"), "_")
        .take(100)
    return if (candidate.endsWith(".wav", ignoreCase = true)) candidate else "fvdc-narracion.wav"
}
