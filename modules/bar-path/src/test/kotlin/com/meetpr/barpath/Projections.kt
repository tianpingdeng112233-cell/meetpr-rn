package com.meetpr.barpath

import org.junit.Assert.*

// mobileRep: in the JS representation only a missing adjustment is omitted.
// Encode each projection independently of the source Measurement used by the assertions.
private fun mobileJson(projection: Any) = gson.toJsonTree(projection).asJsonObject.apply {
    for (rep in get("reps").asJsonArray) {
        val fields = rep.asJsonObject
        if (fields["concentricAdjustment"]?.isJsonNull == true) fields.remove("concentricAdjustment")
    }
}

// toAndroid / toIOS, compare complete key sets including nullable values.
fun assertProjections(result: Measurement) {
    val a = result.toAndroid()
    val i = result.toIOS()
    val source = gson.toJsonTree(result).asJsonObject
    val android = mobileJson(a)
    val ios = mobileJson(i)
    val shared = setOf("engineVersion", "metricVersion", "requiresReview", "count", "velocityLossPctThreshold")
    for (projection in listOf(android, ios)) {
        val extra = if (projection === android) "reason" else "doubts"
        assertEquals(shared + setOf("sameVideoOnly", "scale", "frames", "reps", extra), projection.keySet())
        for (key in shared) assertEquals(key, source[key], projection[key])
        assertTrue(projection["sameVideoOnly"].asBoolean)
        assertEquals(source["diagnostics"].asJsonObject["scale"], projection["scale"])
        assertEquals(result.reps.size, projection["reps"].asJsonArray.size())
        for (j in result.reps.indices) {
            val original = source["reps"].asJsonArray[j].asJsonObject
            val item = projection["reps"].asJsonArray[j].asJsonObject
            val common = setOf("start", "bottom", "top", "end", "meanThreshold", "thresholdStart", "thresholdEnd",
                "confidence", "confidenceScore", "confidenceReasons")
            val adjustment = "concentricAdjustment"
            val adjusted = result.reps[j].concentricAdjustment != null
            assertEquals("rep $j adjustment present", adjusted, item.has(adjustment))
            if (adjusted) assertEquals(original[adjustment], item[adjustment])
            val fields = if (projection === android) setOf("meanSpeed", "travelCm", "reason") else setOf("mean", "travelCM", "doubts")
            assertEquals(if (adjusted) common+fields+adjustment else common+fields, item.keySet())
            for (key in common) assertEquals("rep $j $key", original[key], item[key])
        }
    }
    for ((j, rep) in result.reps.withIndex()) {
        assertEquals(rep.mean, a.reps[j].meanSpeed, 0.0)
        assertEquals(rep.travelCM, a.reps[j].travelCm, 0.0)
        assertEquals(rep.mean, i.reps[j].mean, 0.0)
        assertEquals(rep.travelCM, i.reps[j].travelCM, 0.0)
        assertEquals(rep.doubts, i.reps[j].doubts)
        assertEquals(androidReason(rep.doubts), a.reps[j].reason)
    }
    assertEquals(androidReason(result.doubts), a.reason)
    assertEquals(result.doubts, i.doubts)
    for (projection in listOf(android, ios)) {
        val frames = projection["frames"].asJsonArray
        assertEquals(result.frames.size, frames.size())
        for ((j, frame) in result.frames.withIndex()) {
            val item = frames[j].asJsonObject
            val valid = frame.valid && listOf(frame.x, frame.y, frame.velocity).all { it != null && it.isFinite() }
            assertEquals("frame $j", setOf("time", "valid", "x", "y", "velocity"), item.keySet())
            assertEquals("frame $j time", gson.toJsonTree(frame.time), item["time"])
            assertEquals("frame $j valid", gson.toJsonTree(valid), item["valid"])
            assertEquals("frame $j x", gson.toJsonTree(if (valid) frame.x else 0.0), item["x"])
            assertEquals("frame $j y", gson.toJsonTree(if (valid) frame.y else 0.0), item["y"])
            assertEquals("frame $j velocity", gson.toJsonTree(if (valid) frame.velocity else 0.0), item["velocity"])
        }
    }
}

// toAndroid.reason
private fun androidReason(doubts: List<String>) =
    doubts.firstOrNull()?.let { mapOf("unstable" to "shake", "oblique" to "angle")[it] ?: it }
