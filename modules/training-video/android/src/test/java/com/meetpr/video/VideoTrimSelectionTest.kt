package com.meetpr.video

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class VideoTrimSelectionTest {
  @Test fun validatesDurationRelativeToTheStartUsingTheSuppliedLimit() {
    assertTrue(validTrimRange(4000.0, 1804000.0, 1800000.0))
    assertFalse(validTrimRange(4000.0, 1804001.0, 1800000.0))
    assertFalse(validTrimRange(0.0, 2001.0, 2000.0))
    assertFalse(validTrimRange(-1.0, 100.0, 2000.0))
    assertFalse(validTrimRange(0.0, 0.0, 2000.0))
    assertFalse(validTrimRange(0.0, null, 2000.0))
    assertFalse(validTrimRange(0.0, Double.NaN, 2000.0))
    assertFalse(validTrimRange(0.0, 100.0, Double.POSITIVE_INFINITY))
  }
}
