package com.meetpr.video

import java.io.FileNotFoundException
import java.io.IOException
import org.junit.Assert.assertEquals
import org.junit.Test

class GalleryVideoProbeTest {
  @Test fun openDescriptorIsEnough() {
    assertEquals("ready", probeGalleryVideo({ true }, { error("unexpected query") }))
  }

  @Test fun onlyConfirmedMissingRowsAreGone() {
    fun absent(): Boolean = throw FileNotFoundException()
    assertEquals("gone", probeGalleryVideo(::absent, { true }))
    assertEquals("retry", probeGalleryVideo(::absent, { false }))
    assertEquals("retry", probeGalleryVideo(::absent, { throw SecurityException() }))
  }

  @Test fun providerFailureOrDenialIsNotDeletion() {
    assertEquals("retry", probeGalleryVideo({ false }, { true }))
    assertEquals("retry", probeGalleryVideo({ throw IOException() }, { true }))
    assertEquals("retry", probeGalleryVideo({ throw SecurityException() }, { true }))
  }
}
