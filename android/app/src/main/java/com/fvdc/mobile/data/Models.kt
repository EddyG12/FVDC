package com.fvdc.mobile.data

data class Project(
    val id: String,
    val name: String,
    val description: String,
    val status: String,
)

data class WorkflowRun(
    val id: String,
    val projectId: String,
    val status: String,
    val correlationId: String,
)

data class ScriptOutput(
    val id: String,
    val content: String,
    val contentVersion: String,
    val provider: String,
    val model: String,
)

data class ApprovalRequest(
    val approvalType: String,
    val contentVersion: String,
    val decision: String,
    val destination: String? = null,
)

data class VoiceOutput(
    val id: String,
    val runId: String,
    val sourceScriptVersion: String,
    val contentType: String,
    val fileName: String,
    val durationSeconds: Double,
    val audioBytes: ByteArray,
)

data class VisualOutput(
    val id: String,
    val runId: String,
    val sourceScriptVersion: String,
    val sceneNumber: Int,
    val heading: String,
    val contentType: String,
    val fileName: String,
    val fileSizeBytes: Int,
    val imageBytes: ByteArray,
)

data class VideoOutput(
    val id: String,
    val runId: String,
    val sourceScriptVersion: String,
    val contentVersion: String,
    val contentType: String,
    val fileName: String,
    val fileSizeBytes: Int,
    val durationSeconds: Double,
    val videoBytes: ByteArray,
)

data class WorkflowTaskProgress(
    val taskType: String,
    val position: Int,
    val status: String,
    val attemptCount: Int,
    val maxAttempts: Int,
    val lastError: String?,
)

data class WorkflowProgress(
    val runId: String,
    val status: String,
    val tasks: List<WorkflowTaskProgress>,
)
