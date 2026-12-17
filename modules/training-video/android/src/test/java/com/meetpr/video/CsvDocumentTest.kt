package com.meetpr.video

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream
import org.junit.Assert.*
import org.junit.Test

class CsvDocumentTest {
  @Test fun emptyOrPartialDestinationIsDeletedAndOriginalFailureSurvives() {
    val broken = object : OutputStream() {
      var bytes = 0
      override fun write(value: Int) {
        if (bytes++ > 0) throw IOException("out of space")
      }
    }
    var removed = 0
    assertThrows(IOException::class.java) {
      writeCsvDocument({ "abc".byteInputStream() }, { broken }) { removed++ }
    }
    assertThrows(IllegalStateException::class.java) {
      writeCsvDocument({ "".byteInputStream() }, { ByteArrayOutputStream() }) { removed++ }
    }
    assertThrows(IOException::class.java) {
      writeCsvDocument({ "abc".byteInputStream() }, { throw IOException("open") }) { removed++ }
    }
    assertEquals(3, removed)
  }

  @Test fun completedDestinationIsKept() {
    val output = ByteArrayOutputStream()
    writeCsvDocument({ "date,exercise".byteInputStream() }, { output }) { fail("saved file was deleted") }
    assertEquals("date,exercise", output.toString())
  }
}
