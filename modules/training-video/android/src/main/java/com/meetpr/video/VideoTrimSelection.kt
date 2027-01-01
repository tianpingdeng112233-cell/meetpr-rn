package com.meetpr.video

internal fun validTrimRange(startMs: Double, endMs: Double?, maxDurationMs: Double): Boolean =
  startMs.isFinite() && startMs >= 0 && endMs != null && endMs.isFinite() &&
    endMs > startMs && maxDurationMs.isFinite() && endMs - startMs <= maxDurationMs
