package com.meetpr.video

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.audio.ChannelMixingAudioProcessor
import androidx.media3.common.audio.ChannelMixingMatrix
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.GlObjectsProvider
import androidx.media3.common.GlTextureInfo
import androidx.media3.effect.GlEffect
import androidx.media3.effect.PassthroughShaderProgram
import androidx.media3.transformer.AudioEncoderSettings
import androidx.media3.transformer.Codec
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import java.io.File

/** Keep the first decoded frame in each 1/30 s interval, including non-integer ratios like 50 → 30. */
@UnstableApi
private fun thirtyFramesPerSecond() = GlEffect { _, _ ->
  object : PassthroughShaderProgram() {
    var origin: Long? = null
    var lastSlot = -1L
    override fun queueInputFrame(provider: GlObjectsProvider, texture: GlTextureInfo, presentationTimeUs: Long) {
      val first = origin ?: presentationTimeUs.also { origin = it }
      val slot = ((presentationTimeUs - first) * 30 + 15) / 1_000_000
      if (slot > lastSlot) {
        lastSlot = slot
        super.queueInputFrame(provider, texture, first + (slot * 1_000_000 + 15) / 30)
      } else {
        inputListener.onInputFrameProcessed(texture)
        inputListener.onReadyToAcceptInputFrame()
      }
    }
    override fun flush() {
      origin = null
      lastSlot = -1L
      super.flush()
    }
  }
}

/** Main-looper owned. JS publishes the private output only after inspecting its actual tracks. */
@UnstableApi
internal class LowVideoExporter {
  private val handler = Handler(Looper.getMainLooper())
  private val jobs = mutableMapOf<String, Runnable>()

  fun export(context: Context, uri: String, destination: String, fps: Double, videoRate: Int,
             audioRate: Int, sourceChannels: Int, complete: (Exception?) -> Unit) {
    val output = File(requireNotNull(android.net.Uri.parse(destination).path))
    val delegate = DefaultEncoderFactory.Builder(context).setEnableFallback(false)
      .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(videoRate).build())
      .setRequestedAudioEncoderSettings(AudioEncoderSettings.Builder().setBitrate(audioRate).build())
      .build()
    val encoder = object : Codec.EncoderFactory by delegate {
      override fun videoNeedsEncoding() = true
      override fun audioNeedsEncoding() = true
    }
    val mixer = ChannelMixingAudioProcessor()
    if (sourceChannels > 1) {
      mixer.putChannelMixingMatrix(ChannelMixingMatrix(sourceChannels, 1, FloatArray(sourceChannels) { 1f / sourceChannels }))
    }
    val effects = Effects(if (sourceChannels > 1) listOf(mixer) else emptyList(),
      if (fps > 30) listOf(thirtyFramesPerSecond()) else emptyList())
    val edited = EditedMediaItem.Builder(MediaItem.fromUri(uri)).setEffects(effects).build()

    fun finish(error: Exception?) {
      val deadline = jobs.remove(destination) ?: return
      handler.removeCallbacks(deadline)
      if (error != null) output.delete()
      complete(error)
    }
    val transformer = Transformer.Builder(context).setEncoderFactory(encoder)
      .setVideoMimeType(MimeTypes.VIDEO_H264).setAudioMimeType(MimeTypes.AUDIO_AAC)
      .addListener(object : Transformer.Listener {
        override fun onCompleted(composition: Composition, exportResult: ExportResult) = finish(null)
        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) = finish(exportException)
      }).build()
    val cancel = Runnable {
      try { transformer.cancel() } finally { finish(IllegalStateException("Low export interrupted")) }
    }
    jobs[destination] = cancel
    handler.postDelayed(cancel, 8 * 60_000L)
    try { transformer.start(edited, output.absolutePath) } catch (error: Exception) { finish(error) }
  }

  fun cancel(destination: String) { jobs[destination]?.run() }
  fun close() { handler.post { jobs.values.toList().forEach { it.run() } } }
}
