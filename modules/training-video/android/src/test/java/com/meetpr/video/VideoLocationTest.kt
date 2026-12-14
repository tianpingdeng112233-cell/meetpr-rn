package com.meetpr.video

import java.io.File
import java.nio.ByteBuffer
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class VideoLocationTest {
  @get:Rule val temp = TemporaryFolder()

  private fun fixture(name: String) = temp.newFile(name).apply {
    VideoLocationTest::class.java.getResourceAsStream("/$name")!!.use { writeBytes(it.readBytes()) }
  }

  private fun mdat(bytes: ByteArray): ByteArray {
    val start = bytes.toString(Charsets.ISO_8859_1).indexOf("mdat") - 4
    require(start >= 0)
    return bytes.copyOfRange(start, start + ByteBuffer.wrap(bytes, start, 4).int)
  }

  private fun redact(file: File): ByteArray {
    val before = file.readBytes()
    assertTrue(stripVideoLocation(file)!!.isNotEmpty())
    val after = file.readBytes()
    assertEquals(before.size, after.size)
    assertArrayEquals(mdat(before), mdat(after))
    assertTrue(stripVideoLocation(file)!!.isEmpty())
    assertArrayEquals(after, file.readBytes())
    return after
  }

  @Test fun removesUserDataIncludingBinaryCoordinates() {
    val file = fixture("gps.mp4")
    val expected = file.readBytes()
    val index = expected.toString(Charsets.ISO_8859_1).indexOf("loci")
    "free".toByteArray().copyInto(expected, index)
    expected.fill(0, index + 4, index - 4 + ByteBuffer.wrap(expected, index - 4, 4).int)
    assertArrayEquals(expected, redact(file))
  }

  @Test fun removesQuickTimeKeyAndValueWithoutDroppingOtherMetadata() {
    val file = fixture("cam.mov")
    val after = redact(file).toString(Charsets.ISO_8859_1)
    assertFalse(after.contains("com.apple.quicktime.location"))
    assertFalse(after.contains("+30.2741"))
    assertFalse(after.contains("+120.1551"))
    assertTrue(after.contains("com.apple.quicktime.make"))
    assertTrue(after.contains("Apple"))
  }

  private fun box(type: String, payload: ByteArray) = ByteBuffer.allocate(8 + payload.size)
    .putInt(8 + payload.size).put(type.toByteArray(Charsets.ISO_8859_1)).put(payload).array()

  private val media = box("mdat", "video".toByteArray())

  @Test fun stripsTrackAndMovieLocationsAndOnlyGpsXmp() {
    val coords = "+30.2741+120.1551/".toByteArray()
    val xmp = ByteBuffer.allocate(16).putLong(0xbe7acfcb97a942e8UL.toLong()).putLong(0x9c71999491e3afacUL.toLong()).array()
    val safe = box("uuid", xmp + "<dc:title>Training</dc:title>".toByteArray())
    val sensitive = box("uuid", xmp + "<exif:GPSLatitude>30.2741</exif:GPSLatitude>".toByteArray())
    val userData = box("udta", box("©xyz", coords) + box("loci", coords))
    val movie = box("moov", userData + box("trak", userData + sensitive))
    val file = temp.newFile().apply { writeBytes(media + safe + sensitive + movie) }
    val after = redact(file)
    assertArrayEquals(media + safe, after.copyOf(media.size + safe.size))
    val text = after.toString(Charsets.ISO_8859_1)
    for (token in listOf("©xyz", "loci", "GPSLatitude", "30.2741")) assertFalse(text.contains(token))
    assertEquals(6, "free".toRegex().findAll(text).count())
  }

  @Test fun cleanInputsAreByteIdentical() {
    for (name in listOf("base.mp4", "base.mov")) {
      val file = fixture(name)
      val before = file.readBytes()
      assertTrue(stripVideoLocation(file)!!.isEmpty())
      assertArrayEquals(before, file.readBytes())
    }
  }

  @Test fun malformedInputsDoNotCommitEvenAnEarlierValidEdit() {
    val valid = fixture("gps.mp4").readBytes()
    val broken = listOf(valid.copyOf(valid.size - 1), valid + byteArrayOf(1, 2), "garbage data".toByteArray(),
      valid + box("meta", byteArrayOf(0, 0, 0, 0, 0, 0, 0, 7)))
    for (before in broken) {
      val file = temp.newFile().apply { writeBytes(before) }
      assertNull(stripVideoLocation(file))
      assertArrayEquals(before, file.readBytes())
    }
  }

  @Test fun stripsExtendedSizeAtomsAndQuickTimeTerminatedUserData() {
    val xyz = ByteBuffer.allocate(20).putInt(1).put("©xyz".toByteArray(Charsets.ISO_8859_1))
      .putLong(20).putInt(1234).array()
    val file = temp.newFile().apply { writeBytes(media + box("moov", box("udta", xyz + ByteArray(4)))) }
    val expected = ByteBuffer.allocate(20).putInt(1).put("free".toByteArray()).putLong(20).putInt(0).array()
    assertArrayEquals(media + box("moov", box("udta", expected + ByteArray(4))), redact(file))
  }

  @Test fun supportsFullBoxMetadataAndOtherLocationKeys() {
    val key = box("mdta", "com.apple.quicktime.location.name".toByteArray())
    val keys = box("keys", ByteBuffer.allocate(8).putInt(0).putInt(1).array() + key)
    val value = box("data", ByteArray(8) + "PrivateGym".toByteArray())
    val item = box("\u0000\u0000\u0000\u0001", value)
    val meta = box("meta", ByteArray(4) + keys + box("ilst", item))
    val file = temp.newFile().apply { writeBytes(media + box("moov", meta)) }
    val text = redact(file).toString(Charsets.ISO_8859_1)
    assertFalse(text.contains("PrivateGym"))
    assertFalse(text.contains("location.name"))
  }

  @Test fun inspectionReportsPendingEditsWithoutChangingTheResumeSource() {
    val file = fixture("cam.mov")
    val before = file.readBytes()
    assertTrue(stripVideoLocation(file, inspectOnly = true)!!.isNotEmpty())
    assertArrayEquals(before, file.readBytes())
    redact(file)
    assertTrue(stripVideoLocation(file, inspectOnly = true)!!.isEmpty())
  }
}
