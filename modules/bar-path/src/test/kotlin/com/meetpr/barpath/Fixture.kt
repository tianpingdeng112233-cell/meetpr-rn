package com.meetpr.barpath

import com.google.gson.*
import java.io.File
import java.math.BigDecimal
import java.math.RoundingMode
import java.util.zip.GZIPInputStream
import kotlin.math.abs
import org.junit.Assert.*

val gson = GsonBuilder().serializeNulls().create()
val tolerances = JsonParser.parseString("""{"exact":["count","doubts","confidenceReasons","confidence","error.code"],
    "boundarySeconds":0.02,"meanMps":0.005,"travelCM":0.3,"velocityLossPercentagePoints":0.5,"centerPx":0.5,"rimRadiusPct":0.5}""")

// export-golden.js cases
fun fixtures(): Sequence<Fixture> {
    val root = File(requireNotNull(Fixture::class.java.getResource("/fixtures/engine-golden/synthetic")).toURI())
    val dirs = requireNotNull(root.listFiles()).filter { it.isDirectory }.sortedBy { it.name }
    assertEquals(15, dirs.size)
    return dirs.asSequence().map(::Fixture)
}

// export-golden.js precision, encode. BigDecimal(Double) preserves the exact binary input.
fun fixed(key: String, value: Double): Double {
    val digits = when {
        key.matches(Regex("x|y|radius|(used|input)(X|Y|Radius)")) -> 5
        key == "aspect" || key == "r" || key.endsWith("Px") -> 3
        key.endsWith("CM") || "Pct" in key || "PercentagePoints" in key -> 2
        key.endsWith("Seconds") || key.endsWith("Time") || key.startsWith("dt") ||
            key.matches(Regex("times?|seconds|start|bottom|top|end|thresholdStart|thresholdEnd|at|d|velocity|mean|meanThreshold|meanMps|vOn|vOff|sigmaV|diameterM")) -> 4
        key.matches(Regex("shiftRatio|radiusRatio|rimSpread|dropRate|nominalFps|sigmaY|sgNoiseGain|qMin|metersPerPixel|deltaM|amp|asym|ROM|confidenceScore")) -> 8
        // The median window count can be fractional. Integer fields must already match.
        key == "sgNEquivalent" -> 0
        else -> return value
    }
    return BigDecimal(value).setScale(digits, RoundingMode.HALF_UP).toDouble()
}

class Fixture(private val dir: File) {
    val name = dir.name
    // processCase
    private fun read(file: String) = JsonParser.parseString(dir.resolve("$file.json").readText())
    val meta = read("meta").asJsonObject
    val width = meta["width"].asInt
    val height = meta["height"].asInt
    val request = read("request").asJsonObject
    val stages by lazy { read("stages").asJsonObject }
    val expected by lazy { read("expected").asJsonObject.also { assertEquals(tolerances, it["tolerances"]) } }
    val suggestion by lazy { read("suggestion") }

    // processCase
    fun frames(): (Int) -> ByteArray {
        val size = width * height
        val count = meta["count"].asInt
        assertEquals(count, meta["times"].asJsonArray.size())
        val bytes = GZIPInputStream(dir.resolve("frames.gray.gz").inputStream()).use { it.readNBytes(size * count + 1) }
        assertEquals(size * count, bytes.size)
        return { i -> bytes.copyOfRange(i * size, (i + 1) * size) }
    }

    // compare / allowance. Measure positive tolerances before rounding, in original units.
    fun compare(file: String, actual: JsonElement, reference: JsonElement = when (file) {
        "stages" -> stages
        "suggestion" -> suggestion
        else -> expected
    }): Map<String, Double> {
        val maxima = linkedMapOf<String, Double>()
        // compare
        fun walk(path: String, a: JsonElement, b: JsonElement, key: String = "", parent: String = "") {
            when {
                a.isJsonObject && b.isJsonObject -> {
                    assertEquals(path, a.asJsonObject.keySet(), b.asJsonObject.keySet())
                    for ((k, v) in a.asJsonObject.entrySet()) walk("$path.$k", v, b.asJsonObject[k], k, key)
                }
                a.isJsonArray && b.isJsonArray -> {
                    assertEquals(path, a.asJsonArray.size(), b.asJsonArray.size())
                    a.asJsonArray.forEachIndexed { i, v -> walk("$path[$i]", v, b.asJsonArray[i], key, parent) }
                }
                a.isJsonPrimitive && b.isJsonPrimitive && a.asJsonPrimitive.isNumber && b.asJsonPrimitive.isNumber -> {
                    val x = a.asDouble
                    val y = b.asDouble
                    val axis = if (key == "y") height else width
                    val (group, limit) = when {
                        file == "suggestion" && key in listOf("x", "y", "radius") -> key to 1.0 / axis
                        parent == "reps" && key in listOf("start", "bottom", "top", "end", "thresholdStart", "thresholdEnd", "startFrameTime", "endFrameTime") -> "s" to .02
                        parent == "reps" && key in listOf("mean", "meanThreshold") -> "mps" to .005
                        parent == "reps" && key == "travelCM" -> "cm" to .3
                        key in listOf("velocityLossPct", "velocityLossPctThreshold") -> "loss" to .5
                        parent == "samples" && key in listOf("x", "y") -> key to .5
                        parent == "frames" && key in listOf("x", "y") -> "px" to .5 / axis
                        key == "rimRadiusPx" -> "rim" to abs(x) * .5 / 100
                        else -> "" to 0.0
                    }
                    val full = key in listOf("gamma", "offAxisDeg") ||
                        parent == "samples" && key in listOf("x", "y", "r", "rimRadiusPx")
                    if (limit > 0) {
                        // Do not quantize a 1/height boundary to five digits before comparison.
                        val delta = abs(x - y)
                        assertTrue("$path $x vs $y, delta=$delta limit=$limit", delta <= limit + 1e-12)
                        val units = if (group == "px" || file == "suggestion") axis else 1
                        maxima[group] = maxOf(maxima[group] ?: 0.0, delta * units)
                    } else {
                        assertEquals(path, x, if (full) y else fixed(key, y), 0.0)
                    }
                }
                else -> assertEquals(path, a, b)
            }
        }
        walk("$name.$file", reference, actual)
        return maxima
    }
}

// timeline / prepare
fun Fixture.source() = Source(width, height, meta["times"].asJsonArray.map { it.asDouble }.toDoubleArray())
fun Fixture.params() = gson.fromJson(request, Request::class.java)

// replayAnalysis: no frame provider, no scale/seed/reps from the trace.
internal fun Fixture.replay(
    c: Controls = Controls(), transform: (Tracked) -> Tracked = { it }
): Measurement {
    val s = stages
    if (s.has("trackingError")) c.reject(s["trackingError"].asString)
    val p = prepare(source(), params(), c)
    val n = p.times.size
    for (key in listOf("samples", "gamma", "dark", "partialCircle")) assertEquals(n, s[key].asJsonArray.size())
    val samples = s["samples"].asJsonArray.mapIndexed { i, v ->
        val sample = gson.fromJson(v, Sample::class.java)
        assertEquals(sample.time, p.times[i], 0.0)
        sample.copy(time=p.times[i], gamma=s["gamma"].asJsonArray[i].asDouble,
            partialCircle=s["partialCircle"].asJsonArray[i].asInt == 1)
    }
    return analyze(p, transform(Tracked(samples, IntArray(n) { s["dark"].asJsonArray[it].asInt },
        s["offAxisDeg"].takeUnless { it.isJsonNull }?.asDouble, s["trackLost"].asBoolean,
        s["compressed"].asBoolean, s["cameraUnstable"].asBoolean)))
}

// export-golden.js measure / encode
fun Fixture.verify(layer: String, run: () -> Measurement) {
    val measurement = try {
        run()
    } catch (e: MeasurementError) {
        val refusal = gson.toJsonTree(mapOf("error" to mapOf("code" to e.code))).asJsonObject
        refusal.add("tolerances", tolerances)
        println("$layer $name ${compare("expected", refusal)}")
        if (layer == "measure") assertEquals(0, stages["reps"].asJsonArray.size())
        return
    }
    val result = gson.toJsonTree(measurement).asJsonObject
    // vbt-engine.analyze spreads these properties only when present.
    measurement.reps.forEachIndexed { i, rep ->
        val item = result["reps"].asJsonArray[i].asJsonObject
        if (rep.concentricAdjustment == null) item.remove("concentricAdjustment")
        if (rep.lockoutTailTrimmed == null && rep.lockoutTailSeconds == null) {
            item.remove("lockoutTailTrimmed")
            item.remove("lockoutTailSeconds")
        }
    }
    result.add("tolerances", tolerances)
    println("$layer $name ${compare("expected", result)}")
    if (layer == "measure") compareTraceReps(measurement)
}

// export-golden.measure.nearestFrame uses original PTS, with ties resolved to the earlier frame.
private fun Fixture.compareTraceReps(result: Measurement) {
    val first = params().startSeconds
    val times = result.frames.map { it.time+first }
    fun nearestFrame(boundary: Double) = times.minBy { abs(it-(boundary+first)) }
    val reps = result.reps.map { rep ->
        mapOf("start" to rep.start, "bottom" to rep.bottom, "top" to rep.top, "end" to rep.end,
            "startFrameTime" to nearestFrame(rep.start), "endFrameTime" to nearestFrame(rep.end))
    }
    val expected = JsonObject().apply { add("reps", stages["reps"]) }
    compare("stages", gson.toJsonTree(mapOf("reps" to reps)), expected)
}
