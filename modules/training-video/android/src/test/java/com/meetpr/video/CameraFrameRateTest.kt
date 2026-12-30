package com.meetpr.video

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CameraFrameRateTest {
  @Test fun onlyFixedSixtyAtHdRequestsAFpsOverride() {
    assertEquals(60, cameraFrameRate(listOf(30..30, 60..60), 16_666_667L))
    assertEquals(60, cameraFrameRate(listOf(60..60), 16_683_333L))
    assertNull(cameraFrameRate(listOf(60..60), 33_333_333L))
    assertNull(cameraFrameRate(listOf(60..60), 0L))
    for (ranges in listOf(listOf(30..30), listOf(15..30), listOf(30..60), emptyList())) {
      assertNull(cameraFrameRate(ranges, 16_666_667L))
    }
  }
}
