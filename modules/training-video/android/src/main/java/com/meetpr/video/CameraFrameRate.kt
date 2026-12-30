package com.meetpr.video

/** Null leaves the original CameraX configuration untouched, including variable 30–60 ranges. */
internal fun cameraFrameRate(ranges: Collection<IntRange>, hdMinFrameNs: Long): Int? =
  // Allow 59.94 fps timing. A zero duration means the stream limit is unknown.
  if (60..60 in ranges && hdMinFrameNs in 1L..16_683_334L) 60 else null
