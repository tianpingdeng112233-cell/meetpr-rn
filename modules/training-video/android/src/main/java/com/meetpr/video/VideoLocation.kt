package com.meetpr.video

import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer

/** Empty means clean, null means unsupported. Validate the entire plan before the first write. */
internal fun stripVideoLocation(file: File, inspectOnly: Boolean = false): List<String>? {
  if (!file.isFile) return null
  return RandomAccessFile(file, if (inspectOnly) "r" else "rw").use { input ->
    val edits = try {
      LocationScanner { offset, size ->
        input.seek(offset)
        ByteArray(size).also { input.readFully(it) }
      }.scan(input.length())
    } catch (_: IllegalArgumentException) {
      return null
    }
    if (!inspectOnly) {
      for (edit in edits) {
        input.seek(edit.offset)
        input.write(edit.bytes)
      }
    }
    edits.map { it.box }.distinct()
  }
}

private data class Edit(val box: String, val offset: Long, val bytes: ByteArray)
private data class Box(val type: String, val start: Long, val body: Long, val end: Long)

// Read-only planner. Memory and work depend on metadata, never the length of mdat.
private class LocationScanner(private val read: (Long, Int) -> ByteArray) {
  private val edits = mutableListOf<Edit>()
  private var remainingBoxes = 100_000
  private var remainingBytes = 8 * 1024 * 1024

  private fun int(offset: Long) = ByteBuffer.wrap(read(offset, 4)).int
  private fun long(offset: Long) = ByteBuffer.wrap(read(offset, 8)).long

  private fun bytes(start: Long, end: Long): ByteArray {
    require(end - start in 0..remainingBytes.toLong())
    val size = (end - start).toInt()
    remainingBytes -= size
    return read(start, size)
  }

  // Skip media by offset, including extended-size mdat in large files.
  private fun boxes(start: Long, end: Long, userData: Boolean = false, visit: (Box) -> Unit) {
    var pos = start
    while (pos < end) {
      // QuickTime permits a four-byte zero terminator after the last udta child.
      if (userData && end - pos == 4L && int(pos) == 0) return
      require(--remainingBoxes >= 0 && end - pos >= 8)
      val size = int(pos).toLong() and 0xffffffffL
      val type = bytes(pos + 4, pos + 8).toString(Charsets.ISO_8859_1)
      val header = if (size == 1L) 16 else 8
      require(end - pos >= header)
      val length = when (size) {
        0L -> end - pos
        1L -> long(pos + 8)
        else -> size
      }
      require(length in header.toLong()..(end - pos))
      visit(Box(type, pos, pos + header, pos + length))
      pos += length
    }
  }

  private fun free(box: Box, payload: ByteArray = bytes(box.body, box.end)) {
    // Renaming alone leaves the raw coordinates recoverable.
    edits += Edit(box.type, box.body, payload.apply { fill(0) })
    edits += Edit(box.type, box.start + 4, "free".toByteArray())
  }

  private fun xmp(box: Box) {
    require(box.end - box.body >= 16)
    if (long(box.body) != 0xbe7acfcb97a942e8UL.toLong() ||
        long(box.body + 8) != 0x9c71999491e3afacUL.toLong()) return
    val payload = bytes(box.body, box.end)
    // XMP may be encoded as UTF-16/32. Tag names are ASCII.
    val text = payload.toString(Charsets.ISO_8859_1).replace("\u0000", "")
    if (text.contains("GPS", ignoreCase = true)) free(box, payload)
  }

  fun scan(length: Long): List<Edit> {
    var movie = false
    boxes(0, length) { root ->
      when (root.type) {
        "moov" -> {
          movie = true
          container(root)
        }
        "meta" -> metadata(root)
        "uuid" -> xmp(root)
      }
    }
    require(movie)
    return edits
  }

  private fun container(parent: Box) {
    boxes(parent.body, parent.end, userData = parent.type == "udta") { box ->
      when (box.type) {
        "trak" -> { require(parent.type == "moov"); container(box) }
        "udta" -> { require(parent.type != "udta"); container(box) }
        "©xyz", "loci" -> free(box)
        "meta" -> metadata(box)
        "uuid" -> xmp(box)
      }
    }
  }

  private fun metadata(meta: Box) {
    // ISO FullBox has version/flags, QuickTime starts directly with hdlr.
    require(meta.end - meta.body >= 8)
    val start = if (int(meta.body) == 0) meta.body + 4 else meta.body
    var keys: Box? = null
    var items: Box? = null
    boxes(start, meta.end) { box ->
      when (box.type) {
        "uuid" -> xmp(box)
        "keys" -> { require(keys == null); keys = box }
        "ilst" -> { require(items == null); items = box }
      }
    }
    val table = keys ?: return
    require(table.end - table.body >= 8 && int(table.body) == 0)
    val count = int(table.body + 4)
    val locations = mutableMapOf<Int, Edit>()
    var index = 0
    boxes(table.body + 8, table.end) { key ->
      index++
      if (key.type == "mdta") {
        val name = bytes(key.body, key.end)
        if (name.toString(Charsets.UTF_8).startsWith("com.apple.quicktime.location.")) {
          name.fill('_'.code.toByte()) // underscores, with a unique suffix for each key
          "redacted$index".toByteArray().copyInto(name)
          locations[index] = Edit("keys", key.body, name)
        }
      }
    }
    require(count == index)
    if (locations.isEmpty()) return
    val list = requireNotNull(items)
    val found = mutableSetOf<Int>()
    boxes(list.body, list.end) { item ->
      val id = int(item.start + 4)
      if (id in locations) {
        boxes(item.body, item.end) { value ->
          require(value.type == "data" && value.end - value.body >= 8)
          edits += Edit("ilst", value.body + 8, bytes(value.body + 8, value.end).apply { fill(0) })
          found += id
        }
      }
    }
    require(found == locations.keys)
    // Clear values before anonymising their keys, so an interrupted run can retry.
    edits += locations.values
  }
}
