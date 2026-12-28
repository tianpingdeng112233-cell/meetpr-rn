package com.meetpr.video

import android.content.ContentResolver
import android.net.Uri
import android.os.Environment
import android.provider.MediaStore
import java.io.FileNotFoundException

internal fun probeGalleryVideo(resolver: ContentResolver, address: String): String {
  val uri = Uri.parse(address)
  if (uri.scheme != "content" || uri.authority != MediaStore.AUTHORITY) return "retry"
  return probeGalleryVideo(
    open = { resolver.openFileDescriptor(uri, "r")?.use { true } == true },
    missing = {
      val storage = Environment.getExternalStorageState()
      (storage == Environment.MEDIA_MOUNTED || storage == Environment.MEDIA_MOUNTED_READ_ONLY) &&
        resolver.query(uri, arrayOf(MediaStore.MediaColumns._ID), null, null, null)?.use { it.count == 0 } == true
    },
  )
}

// Providers can also throw FileNotFoundException for a row that still exists but cannot be opened.
internal fun probeGalleryVideo(open: () -> Boolean, missing: () -> Boolean): String {
  return try {
    if (open()) "ready" else "retry"
  } catch (_: FileNotFoundException) {
    if (runCatching(missing).getOrDefault(false)) "gone" else "retry"
  } catch (_: Exception) {
    "retry"
  }
}
